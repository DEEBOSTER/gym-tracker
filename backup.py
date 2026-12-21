"""
Telegram-backed persistence for the SQLite database.

Render's free tier has no persistent disk: every deploy or restart starts from the workouts.db in git.
To survive that, the server sends a gzipped copy of the database to the owner's chat with the bot and
pins it. On startup on Render it downloads the pinned backup and restores it.

Backups are sent: after a finished workout, every BACKUP_INTERVAL_HOURS if the DB changed,
and on shutdown (Render stops the old instance on every deploy).

Env:
  BACKUP_CHAT_ID         chat that stores backups (default: the owner's Telegram id)
  BACKUP_ENABLED=0/1     force backups off/on (default: on only on Render, where RENDER is set)
  RESTORE_ON_STARTUP=1   force restore outside Render (default: only when RENDER is set)
"""
import gzip
import hashlib
import io
import json
import os
import sqlite3
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime

from auth import get_bot_token
from database import DB_PATH

DEFAULT_OWNER_CHAT_ID = "591306946"
BACKUP_MARKER = "#gymtracker_backup"
TELEGRAM_API = os.environ.get("TELEGRAM_API_BASE", "https://api.telegram.org").rstrip("/")
BACKUP_INTERVAL_HOURS = float(os.environ.get("BACKUP_INTERVAL_HOURS", "6"))

_lock = threading.Lock()
_last_sent_hash = None
# Set to False if a restore was attempted and failed: then this instance must not overwrite the good backup.
_backups_allowed = True


def _chat_id() -> str:
    return (os.environ.get("BACKUP_CHAT_ID") or DEFAULT_OWNER_CHAT_ID).strip()


def _enabled() -> bool:
    """On by default only on Render, so a local run (start.bat) never overwrites the production backup."""
    flag = os.environ.get("BACKUP_ENABLED", "").strip().lower()
    if flag in ("0", "false", "no", "off"):
        return False
    on = flag in ("1", "true", "yes", "on") or bool(os.environ.get("RENDER"))
    return on and bool(get_bot_token())


def _api(method: str, payload: dict, timeout: int = 20) -> dict:
    req = urllib.request.Request(
        f"{TELEGRAM_API}/bot{get_bot_token()}/{method}",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def _snapshot_bytes() -> bytes:
    """Consistent copy of the live DB via SQLite's backup API (safe while the app is writing)."""
    fd, tmp = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    try:
        src = sqlite3.connect(DB_PATH)
        dst = sqlite3.connect(tmp)
        with dst:
            src.backup(dst)
        src.close()
        dst.close()
        with open(tmp, "rb") as f:
            return f.read()
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass


def _db_summary(path_or_bytes) -> str:
    if isinstance(path_or_bytes, bytes):
        fd, tmp = tempfile.mkstemp(suffix=".db")
        with os.fdopen(fd, "wb") as f:
            f.write(path_or_bytes)
        path = tmp
    else:
        path, tmp = path_or_bytes, None
    try:
        conn = sqlite3.connect(path)
        workouts = conn.execute("SELECT COUNT(*) FROM workouts").fetchone()[0]
        sets = conn.execute("SELECT COUNT(*) FROM workout_sets").fetchone()[0]
        last = conn.execute("SELECT MAX(start_time) FROM workouts").fetchone()[0]
        conn.close()
        return f"{workouts} тренировок, {sets} подходов, последняя {str(last)[:10]}"
    finally:
        if tmp:
            os.remove(tmp)


def send_backup(reason: str = "manual", force: bool = False) -> bool:
    """Sends the DB to the backup chat and pins it. Skips if nothing changed since the last send."""
    global _last_sent_hash
    if not _enabled() or not _backups_allowed:
        return False
    with _lock:
        try:
            raw = _snapshot_bytes()
            digest = hashlib.sha256(raw).hexdigest()
            if not force and digest == _last_sent_hash:
                return False
            packed = gzip.compress(raw)
            # No time in the caption: the server runs in UTC, and Telegram already shows the message time
            caption = f"💾 Бэкап базы GymTracker ({reason})\n{_db_summary(raw)}\n{BACKUP_MARKER}"

            boundary = uuid.uuid4().hex
            parts = []
            for name, value in (("chat_id", _chat_id()), ("caption", caption), ("disable_notification", "true")):
                parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode("utf-8"))
            filename = f"gymtracker_{datetime.now().strftime('%Y%m%d_%H%M')}.db.gz"
            parts.append(
                f'--{boundary}\r\nContent-Disposition: form-data; name="document"; filename="{filename}"\r\n'
                f"Content-Type: application/gzip\r\n\r\n".encode("utf-8") + packed + b"\r\n"
            )
            parts.append(f"--{boundary}--\r\n".encode("utf-8"))
            req = urllib.request.Request(
                f"{TELEGRAM_API}/bot{get_bot_token()}/sendDocument",
                data=b"".join(parts),
                headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
            )
            with urllib.request.urlopen(req, timeout=30) as r:
                res = json.loads(r.read().decode("utf-8"))
            if not res.get("ok"):
                print(f"[Backup] sendDocument failed: {res.get('description')}")
                return False
            new_msg_id = res["result"]["message_id"]

            previous = _pinned_backup_message()
            _api("pinChatMessage", {"chat_id": _chat_id(), "message_id": new_msg_id, "disable_notification": True})
            if previous and previous.get("message_id") != new_msg_id:
                # Keep the chat tidy: drop the superseded backup (fails harmlessly if older than 48h)
                try:
                    _api("deleteMessage", {"chat_id": _chat_id(), "message_id": previous["message_id"]})
                except Exception:
                    pass
            _last_sent_hash = digest
            print(f"[Backup] Sent and pinned ({reason}), {len(packed)} bytes")
            return True
        except Exception as e:
            print(f"[Backup] Failed ({reason}): {e}")
            return False


def send_backup_async(reason: str):
    threading.Thread(target=send_backup, args=(reason,), daemon=True).start()


_debounce_timer = None
_debounce_lock = threading.Lock()


def schedule_backup_after_change(delay_seconds: float = 180):
    """Called after every data change; sends one backup once changes have been quiet for `delay_seconds`."""
    global _debounce_timer
    if not _enabled():
        return
    with _debounce_lock:
        if _debounce_timer:
            _debounce_timer.cancel()
        _debounce_timer = threading.Timer(delay_seconds, send_backup, args=("после изменений",))
        _debounce_timer.daemon = True
        _debounce_timer.start()


def _pinned_backup_message():
    res = _api("getChat", {"chat_id": _chat_id()})
    msg = (res.get("result") or {}).get("pinned_message")
    if msg and msg.get("document") and BACKUP_MARKER in (msg.get("caption") or ""):
        return msg
    return None


def _should_restore() -> bool:
    if os.environ.get("RESTORE_ON_STARTUP", "").strip() in ("1", "true", "yes"):
        return True
    return bool(os.environ.get("RENDER"))


def restore_from_telegram() -> str:
    """On Render: replace the git-snapshot DB with the latest pinned backup. Returns a status string."""
    global _backups_allowed, _last_sent_hash
    if not _enabled() or not _should_restore():
        return "skipped"
    try:
        msg = _pinned_backup_message()
        if not msg:
            return "no backup pinned yet"
        file_info = _api("getFile", {"file_id": msg["document"]["file_id"]})
        file_path = file_info["result"]["file_path"]
        with urllib.request.urlopen(f"{TELEGRAM_API}/file/bot{get_bot_token()}/{file_path}", timeout=30) as r:
            raw = gzip.decompress(r.read())

        fd, tmp = tempfile.mkstemp(suffix=".db", dir=os.path.dirname(DB_PATH))
        with os.fdopen(fd, "wb") as f:
            f.write(raw)
        conn = sqlite3.connect(tmp)
        ok = conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        has_tables = conn.execute("SELECT COUNT(*) FROM sqlite_master WHERE name IN ('workouts','workout_sets')").fetchone()[0] == 2
        conn.close()
        if not (ok and has_tables):
            os.remove(tmp)
            _backups_allowed = False
            return "pinned backup is corrupt, backups paused for this instance"

        os.replace(tmp, DB_PATH)
        _last_sent_hash = hashlib.sha256(raw).hexdigest()
        return f"restored: {_db_summary(DB_PATH)}"
    except Exception as e:
        # Could not read the backup: never let this instance overwrite it with the stale git snapshot
        _backups_allowed = False
        return f"restore failed ({e}), backups paused for this instance"


def start_periodic_backups():
    def loop():
        while True:
            time.sleep(BACKUP_INTERVAL_HOURS * 3600)
            send_backup("по расписанию")
    threading.Thread(target=loop, daemon=True).start()
