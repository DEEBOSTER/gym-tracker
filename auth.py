"""
Authentication helpers for GymTracker.

Two ways a request can prove who it is:
  1. X-Telegram-Init-Data header: the signed initData string Telegram gives a Mini App.
     Verified with the bot token (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app).
  2. A session token (X-Auth-Token header, or ?token= / "token" for webhooks such as Apple Shortcuts).
     Format: "<user_id>.<signature>", signed by the server. Issued only to a user who has
     already proven themselves via (1), or put into links the bot sends to that user's own chat.

AUTH_REQUIRED=0 in the environment turns enforcement off (old behaviour) as an emergency switch.
"""
import hashlib
import hmac
import json
import os
import time
import urllib.parse
from typing import Optional

INIT_DATA_MAX_AGE_SECONDS = 7 * 24 * 3600
_BASE_DIR = os.path.dirname(os.path.abspath(__file__))


def get_bot_token() -> str:
    token = (os.environ.get("BOT_TOKEN") or "").strip()
    if token:
        return token
    path = os.path.join(_BASE_DIR, "bot_token.txt")
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return f.read().strip()
        except Exception:
            pass
    return ""


def auth_required() -> bool:
    return os.environ.get("AUTH_REQUIRED", "1").strip() not in ("0", "false", "no", "off")


def _session_secret() -> bytes:
    explicit = (os.environ.get("AUTH_SECRET") or "").strip()
    if explicit:
        return explicit.encode("utf-8")
    bot_token = get_bot_token()
    if not bot_token:
        return b""
    return hmac.new(b"gymtracker-session-v1", bot_token.encode("utf-8"), hashlib.sha256).digest()


def validate_init_data(init_data: str) -> Optional[dict]:
    """Returns the Telegram user dict if initData is authentic and fresh, else None."""
    bot_token = get_bot_token()
    if not init_data or not bot_token:
        return None
    try:
        pairs = urllib.parse.parse_qsl(init_data, keep_blank_values=True, strict_parsing=True)
    except ValueError:
        return None
    data = dict(pairs)
    received_hash = data.pop("hash", None)
    if not received_hash:
        return None

    check_string = "\n".join(f"{k}={v}" for k, v in sorted(data.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    expected_hash = hmac.new(secret_key, check_string.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected_hash, received_hash):
        return None

    try:
        auth_date = int(data.get("auth_date", "0"))
    except ValueError:
        return None
    if time.time() - auth_date > INIT_DATA_MAX_AGE_SECONDS:
        return None

    try:
        user = json.loads(data.get("user", "{}"))
    except ValueError:
        return None
    if not isinstance(user, dict) or not user.get("id"):
        return None
    return user


def user_id_from_telegram_id(telegram_id) -> str:
    return f"tg_{int(telegram_id)}"


def _sign(user_id: str) -> str:
    secret = _session_secret()
    return hmac.new(secret, user_id.encode("utf-8"), hashlib.sha256).hexdigest()[:40]


def make_session_token(user_id: str) -> str:
    if not _session_secret():
        return ""
    return f"{user_id}.{_sign(user_id)}"


def make_session_token_for_chat(chat_id) -> str:
    try:
        return make_session_token(user_id_from_telegram_id(chat_id))
    except (TypeError, ValueError):
        return ""


def verify_session_token(token: str) -> Optional[str]:
    if not token or "." not in token or not _session_secret():
        return None
    user_id, _, signature = token.strip().rpartition(".")
    if not user_id or not hmac.compare_digest(_sign(user_id), signature):
        return None
    return user_id
