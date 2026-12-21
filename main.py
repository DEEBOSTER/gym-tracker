import os
import sys
import copy
import json
import threading
import asyncio
import html
from contextlib import asynccontextmanager
from typing import List, Optional, Dict, Any, Union
from datetime import datetime

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')


def _load_dotenv():
    """Loads KEY=VALUE pairs from .env next to this file (does not override real env vars)."""
    env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
    if not os.path.exists(env_path):
        return
    with open(env_path, "r", encoding="utf-8-sig") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key, value = key.strip(), value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value


_load_dotenv()

from fastapi import FastAPI, HTTPException, status, Header, Depends, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
import urllib.parse
import urllib.request
import urllib.error
import time

from auth import (
    auth_required, validate_init_data, user_id_from_telegram_id,
    make_session_token, make_session_token_for_chat, verify_session_token,
)


def resolve_authenticated_user_id(request: Request) -> Optional[str]:
    """User id proven by Telegram initData or a server-signed session token; None otherwise."""
    init_data = request.headers.get("x-telegram-init-data")
    if init_data:
        tg_user = validate_init_data(init_data)
        if tg_user:
            return user_id_from_telegram_id(tg_user["id"])
    token = request.headers.get("x-auth-token") or request.query_params.get("token")
    if token:
        uid = verify_session_token(token)
        if uid:
            return uid
    return None


def get_current_user_id(
    request: Request,
    x_telegram_user_id: Optional[str] = Header(None)
) -> str:
    uid = resolve_authenticated_user_id(request)
    if uid:
        return uid
    if auth_required():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Требуется вход через Telegram-бота"
        )
    # Legacy (AUTH_REQUIRED=0): trust the client-supplied header
    if x_telegram_user_id and str(x_telegram_user_id).strip() and str(x_telegram_user_id).strip() != "null" and str(x_telegram_user_id).strip() != "undefined":
        return str(x_telegram_user_id).strip()
    return "default"


def _alias_ids(user_id: str) -> List[str]:
    """The app historically stored the same Telegram user as both 'tg_123' and '123'."""
    if user_id.startswith("tg_"):
        return [user_id, user_id[3:]]
    return [user_id, f"tg_{user_id}"]


def ensure_workout_owner(cursor, workout_id: int, user_id: str):
    cursor.execute("SELECT user_id FROM workouts WHERE id = ?;", (workout_id,))
    row = cursor.fetchone()
    if not row or (auth_required() and row["user_id"] not in _alias_ids(user_id)):
        raise HTTPException(status_code=404, detail="Тренировка не найдена")
    return row

def get_current_user_name(
    x_telegram_user_name: Optional[str] = Header(None)
) -> str:
    if x_telegram_user_name and str(x_telegram_user_name).strip() and str(x_telegram_user_name).strip() != "null":
        try:
            return urllib.parse.unquote(str(x_telegram_user_name).strip())
        except Exception:
            return str(x_telegram_user_name).strip()
    return "Атлет"

from pydantic import BaseModel
from database import (
    init_database, get_db, calculate_user_gamification, sync_all_users_gamification_stats,
    upsert_health_metrics, get_health_metrics_for_date, get_health_history
)
from init_db import seed_exercises, seed_sample_history_if_empty, seed_real_user_history
import backup
from models import (
    ExerciseResponse, ExerciseCreate,
    WorkoutStart, WorkoutFinish,
    WorkoutDetailResponse, WorkoutSummaryResponse,
    WorkoutSetCreate, WorkoutSetUpdate, WorkoutSetResponse,
    AnalyticsResponse, AnalyticsDataPoint,
    UserProfileModel, UserProfileUpdate
)

def _background_sync_telegram():
    """Syncs Telegram WebApp Menu Button in background without blocking server startup."""
    try:
        render_url = os.environ.get("RENDER_EXTERNAL_URL") or os.environ.get("WEBAPP_URL")
        bot_token = os.environ.get("BOT_TOKEN")
        base_dir = os.path.dirname(os.path.abspath(__file__))
        if not bot_token and os.path.exists(os.path.join(base_dir, "bot_token.txt")):
            try:
                with open(os.path.join(base_dir, "bot_token.txt"), "r", encoding="utf-8") as f:
                    bot_token = f.read().strip()
            except Exception:
                pass

        if render_url and bot_token:
            import urllib.request
            payload = json.dumps({
                "menu_button": {
                    "type": "web_app",
                    "text": "Тренировки 💪",
                    "web_app": {"url": render_url}
                }
            }).encode("utf-8")
            req = urllib.request.Request(
                f"https://api.telegram.org/bot{bot_token}/setChatMenuButton",
                data=payload,
                headers={"Content-Type": "application/json"}
            )
            with urllib.request.urlopen(req, timeout=8) as r:
                pass
            print(f"[Telegram] WebApp button updated to: {render_url}")
    except Exception as e:
        print(f"[Telegram] Menu button sync note: {e}")

@asynccontextmanager
async def lifespan(app: FastAPI):
    # On Render the disk is reset on every deploy: bring back the latest backup from Telegram first
    print(f"[Backup] Startup restore: {backup.restore_from_telegram()}")

    # Auto-initialize database and pre-seed on launch
    try:
        init_database()
        seed_exercises()
        seed_sample_history_if_empty()
        seed_real_user_history()
    except Exception as e:
        print(f"[DB Init] Note: {e}")

    # Start Telegram sync non-blockingly
    threading.Thread(target=_background_sync_telegram, daemon=True).start()

    backup.send_backup_async("запуск сервера")  # no-op if nothing changed since the restored backup
    backup.start_periodic_backups()

    yield

    # Render stops the old instance on every deploy: save the latest state before it goes away
    backup.send_backup("остановка сервера")

app = FastAPI(
    title="GymTracker PWA API",
    description="API для отслеживания силовых тренировок и прогресса весов",
    version="1.0.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def backup_after_writes(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/static/build/") and response.status_code == 200:
        # File names carry a content hash, so they can be cached forever
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    if (request.method in ("POST", "PUT", "DELETE", "PATCH")
            and request.url.path.startswith("/api/")
            and response.status_code < 400):
        backup.schedule_backup_after_change()
    return response

# --- EXERCISES ENDPOINTS ---

@app.get("/api/auth/token")
def get_auth_token(user_id: str = Depends(get_current_user_id)):
    """Personal session token for an already-authenticated user (PWA link, Apple Shortcuts webhook)."""
    return {"user_id": user_id, "token": make_session_token(user_id)}


@app.get("/api/exercises", response_model=List[ExerciseResponse])
def get_exercises():
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT id, name, category, created_at FROM exercises ORDER BY name ASC;")
        rows = cursor.fetchall()
        return [dict(r) for r in rows]

@app.post("/api/exercises", response_model=ExerciseResponse, status_code=status.HTTP_201_CREATED)
def create_exercise(exercise: ExerciseCreate, user_id: str = Depends(get_current_user_id)):
    name = exercise.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Название упражнения не может быть пустым")
    with get_db() as conn:
        cursor = conn.cursor()
        try:
            cursor.execute(
                "INSERT INTO exercises (name, category) VALUES (?, ?);",
                (name, exercise.category or "Пользовательские")
            )
            ex_id = cursor.lastrowid
            cursor.execute("SELECT id, name, category, created_at FROM exercises WHERE id = ?;", (ex_id,))
            return dict(cursor.fetchone())
        except Exception:
            raise HTTPException(status_code=400, detail="Упражнение с таким названием уже существует")

GUIDES_FILE_PATH = os.path.join(os.path.dirname(__file__), "static", "exercise_guides.json")
GUIDES_CACHE = {}
if os.path.exists(GUIDES_FILE_PATH):
    try:
        with open(GUIDES_FILE_PATH, "r", encoding="utf-8") as _gf:
            GUIDES_CACHE = json.load(_gf)
    except Exception as _ge:
        print(f"Error loading GUIDES_CACHE: {_ge}")

@app.get("/api/exercises/guides")
def get_exercise_guides():
    if os.path.exists(GUIDES_FILE_PATH):
        try:
            with open(GUIDES_FILE_PATH, "r", encoding="utf-8") as f:
                content = json.load(f)
                return JSONResponse(content=content, headers={"Cache-Control": "no-cache, no-store, must-revalidate"})
        except Exception as _e:
            print(f"Error reading exercise guides: {_e}")
    content = GUIDES_CACHE if GUIDES_CACHE else {}
    return JSONResponse(content=content, headers={"Cache-Control": "no-cache, no-store, must-revalidate"})

# --- COACH & PROGRESSIVE OVERLOAD DEFINITIONS ---

PPL_PROGRAMS = {
    "push_a": {
        "type": "push",
        "variant": "a",
        "variant_title": "Вариант А (Базовый силовой)",
        "title": "День 1: Push (Толкай) — Вариант А",
        "focus": "Грудь, жим на плечи, махи дельт, трицепс",
        "exercises": [
            {
                "name": "Жим гантелей на наклонной скамье нейтральным хватом (30°)",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Нейтральный хват (ладони друг на друга). Жесткий контроль с 1-го сета: мост, лопатки сведены, мертвая хватка без залома кисти",
                "alternatives": ["Жим в Хаммере", "Жим гантелей на горизонтальной скамье", "Сведение рук в кроссовере"]
            },
            {
                "name": "Жим в Хаммере",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Сходящаяся дуга Хаммера: максимальная защита локтей, мощное пиковое сжатие без щелчка в суставе",
                "alternatives": ["Сведение рук в кроссовере", "Жим гантелей на горизонтальной скамье"]
            },
            {
                "name": "Жим гантелей сидя на плечи",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Локти на 30° вперед в плоскости лопаток, не соударять гантели вверху",
                "alternatives": ["Жим на плечи в тренажере", "Армейский жим штанги стоя", "Жим Арнольда"]
            },
            {
                "name": "Махи гантелями через стороны",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Движение начинается от локтей, без читинга корпусом",
                "alternatives": ["Тяга штанги к подбородку широким хватом"]
            },
            {
                "name": "Французский жим со штангой лежа",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Опускай гриф чуть за макушку головы, локти строго параллельны",
                "alternatives": ["Французский жим с гантелью из-за головы", "Отжимания на брусьях / гравитрон"]
            },
            {
                "name": "Разгибания рук на верхнем блоке с канатом",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Разводи канат внизу, локти прижаты к бокам",
                "alternatives": ["Разгибания рук на блоке с V-рукоятью", "Французский жим с гантелью из-за головы"]
            },
            {
                "name": "Разгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Разгибатели предплечья уравновешивают хват после жимов и берегут локоть от «локтя теннисиста»; лёгкий вес, медленный негатив",
                "alternatives": ["Сгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "push_b": {
        "type": "push",
        "variant": "b",
        "variant_title": "Вариант Б (Смена углов & гипертрофия)",
        "title": "День 1: Push (Толкай) — Вариант Б",
        "focus": "Верх груди, кроссовер, армейский жим, брусья",
        "exercises": [
            {
                "name": "Жим штанги на наклонной скамье",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Скамья 30°, штанга опускается на верхний обрез груди",
                "alternatives": ["Жим гантелей на наклонной скамье (30°)"]
            },
            {
                "name": "Сведение рук в кроссовере",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Слегка согнутые локти зафиксированы, пиковое сжатие груди 1 сек",
                "alternatives": ["Жим гантелей на горизонтальной скамье", "Жим в Хаммере"]
            },
            {
                "name": "Армейский жим штанги стоя",
                "target_sets": 3,
                "target_reps": "6–8",
                "tip": "Пресс и ягодицы зажаты, штанга движется строго вертикально",
                "alternatives": ["Жим на плечи в тренажере", "Жим гантелей сидя на плечи", "Жим Арнольда"]
            },
            {
                "name": "Тяга штанги к подбородку широким хватом",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Хват шире плеч, тяни локтями в стороны",
                "alternatives": ["Махи гантелями через стороны", "Жим Арнольда"]
            },
            {
                "name": "Отжимания на брусьях / гравитрон",
                "target_sets": 3,
                "target_reps": "6–8",
                "tip": "Корпус слегка вперед, опускание до 90° в локтях",
                "alternatives": ["Французский жим со штангой лежа", "Французский жим с гантелью из-за головы"]
            },
            {
                "name": "Разгибания рук на блоке с V-рукоятью",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Угловая рукоять жестко изолирует латеральную головку",
                "alternatives": ["Разгибания рук на верхнем блоке с канатом"]
            },
            {
                "name": "Разгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Разгибатели предплечья уравновешивают хват после жимов и берегут локоть от «локтя теннисиста»; лёгкий вес, медленный негатив",
                "alternatives": ["Сгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "pull_a": {
        "type": "pull",
        "variant": "a",
        "variant_title": "Вариант А (Базовый силовой)",
        "title": "День 2: Pull (Тяни) — Вариант А",
        "focus": "Подтягивания, тяга штанги в наклоне, руки, поясница",
        "exercises": [
            {
                "name": "Подтягивания (турник / резина)",
                "target_sets": 3,
                "target_reps": "6–8",
                "tip": "Используй резинку для объема, тяни лопатками",
                "alternatives": ["Тяга верхнего блока к груди", "Тяга верхнего блока параллельным хватом"]
            },
            {
                "name": "Тяга штанги в наклоне",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Спина прямая, тяни гриф локтями назад к низу живота",
                "alternatives": ["Тяга Т-грифа с упором в грудь", "Тяга гантели в наклоне одной рукой"]
            },
            {
                "name": "Горизонтальная тяга блока (V-хват)",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Тяга к низу живота, сведение лопаток на 1 сек",
                "alternatives": ["Тяга гантели в наклоне одной рукой"]
            },
            {
                "name": "Peck-Deck на заднюю дельту",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Локти на высоте плеч, медленный подконтрольный возврат",
                "alternatives": ["Тяга каната к лицу (Face pulls)"]
            },
            {
                "name": "Сгибания рук с EZ-грифом на бицепс стоя",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Медленное опускание на 2-3 счета, локти на месте",
                "alternatives": ["Сгибания на скамье Скотта", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Нейтральный хват, защита кистей и локтей, мощная плечелучевая мышца",
                "alternatives": ["Сгибания запястий с гантелями на скамье", "Разгибания запястий с гантелями на скамье", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Сгибания рук с гантелями на наклонной скамье (45°)",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Специализация бицепса: глубокое растяжение длинной головки на наклонной скамье, локти не уходят вперед",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Концентрированные сгибания на бицепс"]
            }
        ]
    },
    "pull_b": {
        "type": "pull",
        "variant": "b",
        "variant_title": "Вариант Б (Смена углов & гипертрофия)",
        "title": "День 2: Pull (Тяни) — Вариант Б",
        "focus": "V-тяга спины, пуловер в тренажере, скамья Скотта, пик бицепса",
        "exercises": [
            {
                "name": "Тяга верхнего блока параллельным хватом",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Нейтральная рукоять максимально бережет локти и плечи",
                "alternatives": ["Тяга верхнего блока к груди", "Подтягивания (турник / резина)"]
            },
            {
                "name": "Тяга гантели в наклоне одной рукой",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Начинай со слабой руки, локоть скользит к поясу",
                "alternatives": ["Тяга Т-грифа с упором в грудь", "Тяга штанги в наклоне"]
            },
            {
                "name": "Пуловер в тренажере",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Упритесь локтями в подушки, плавно опускайте рычаг вниз усилием широчайших",
                "alternatives": ["Пуловер с гантелью на скамье", "Тяга верхнего блока прямыми руками (Straight-arm)"]
            },
            {
                "name": "Тяга каната к лицу (Face pulls)",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Тяни канат к переносице, разводя кулаки наружу",
                "alternatives": ["Peck-Deck на заднюю дельту"]
            },
            {
                "name": "Сгибания на скамье Скотта",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Полная изоляция бицепса без раскачки спиной",
                "alternatives": ["Сгибания рук с EZ-грифом на бицепс стоя"]
            },
            {
                "name": "Концентрированные сгибания на бицепс",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Локоть уперт в бедро, секундная фиксация пика бицепса",
                "alternatives": ["Молотки с гантелями", "Сгибания запястий с гантелями на скамье"]
            },
            {
                "name": "Сгибания рук на нижнем блоке с канатом",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Постоянное натяжение троса и нейтральный хват — безопасная добивка брахиалиса и длинной головки бицепса",
                "alternatives": ["Молотки с гантелями", "Сгибания рук с гантелями на наклонной скамье (45°)"]
            },
            {
                "name": "Сгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Укрепление локтей и предплечий: сгибатели стабилизируют кисть и защищают локтевые сухожилия",
                "alternatives": ["Разгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "legs_a": {
        "type": "legs",
        "variant": "a",
        "variant_title": "Вариант А (Базовый силовой)",
        "title": "День 3: Legs (Ноги & Пресс) — Вариант А",
        "focus": "Присед со штангой, румынская тяга, выпады, икры",
        "exercises": [
            {
                "name": "Приседания со штангой на плечах",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Колени в стороны носков, грудь колесом, пятки не отрывать",
                "alternatives": ["Жим ногами в тренажере", "Приседания в Гакк-тренажере"]
            },
            {
                "name": "Румынская тяга",
                "target_sets": 4,
                "target_reps": "10–12",
                "tip": "Таз далеко назад, растяжение задней поверхности бедра",
                "alternatives": ["Сгибание ног сидя", "Сгибания ног в тренажере лежа"]
            },
            {
                "name": "Выпады вперед",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Обратные выпады шаг назад, толчок пяткой передней ноги",
                "alternatives": ["Болгарские сплит-приседания"]
            },
            {
                "name": "Сгибание ног сидя",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Секундная фиксация внизу, медленный возврат",
                "alternatives": ["Сгибания ног в тренажере лежа"]
            },
            {
                "name": "Разгибания ног в тренажере",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Пиковое сокращение вверху, жжение в квадрицепсе",
                "alternatives": ["Жим ногами в тренажере"]
            },
            {
                "name": "Подъем на носки стоя",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Максимальная растяжка внизу, пауза на носках",
                "alternatives": ["Подъем на носки в тренажере"]
            },
            {
                "name": "Скручивания на пресс в тренажере",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Скручивание на резком выдохе, руками не тянуть",
                "alternatives": ["Подъем ног в висе"]
            },
            {
                "name": "Сгибания рук на нижнем блоке с канатом",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Свежий памп-стимул бицепса в конце дня ног: без нагрузки на поясницу и локти",
                "alternatives": ["Сгибания рук с гантелями на наклонной скамье (45°)", "Молотки с гантелями"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Нейтральный хват, локти прижаты: плечевая и плечелучевая мышцы, заодно укрепляет предплечья",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Сгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Укрепление локтей и предплечий: сгибатели стабилизируют кисть и защищают локтевые сухожилия",
                "alternatives": ["Разгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "legs_b": {
        "type": "legs",
        "variant": "b",
        "variant_title": "Вариант Б (Гакк-присед & Ягодичный мост)",
        "title": "День 3: Legs (Ноги & Пресс) — Вариант Б",
        "focus": "Гакк-присед, ягодичный мостик, сплит-приседы",
        "exercises": [
            {
                "name": "Приседания в Гакк-тренажере",
                "target_sets": 4,
                "target_reps": "10–12",
                "tip": "Поясница прижата, мощный акцент на переднюю поверхность бедра",
                "alternatives": ["Жим ногами в тренажере", "Гоблет-приседания", "Приседания со штангой на плечах"]
            },
            {
                "name": "Ягодичный мостик со штангой",
                "target_sets": 4,
                "target_reps": "10–12",
                "tip": "Взгляд перед собой, мощное сжатие ягодиц на 1-2 сек в верхней точке",
                "alternatives": ["Румынская тяга", "Гиперэкстензия"]
            },
            {
                "name": "Болгарские сплит-приседания",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Задняя нога на скамье, упор строго в пятку передней ноги",
                "alternatives": ["Выпады вперед", "Гоблет-приседания"]
            },
            {
                "name": "Сгибания ног в тренажере лежа",
                "target_sets": 4,
                "target_reps": "10–12",
                "tip": "Таз прижат к скамье, мощное сокращение бицепса бедра",
                "alternatives": ["Сгибание ног сидя"]
            },
            {
                "name": "Разгибания ног в тренажере",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Работа в верхней половине амплитуды на максимальный памп",
                "alternatives": ["Жим ногами в тренажере"]
            },
            {
                "name": "Подъем на носки в тренажере",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "20 чистых повторений с секундной фиксацией вверху",
                "alternatives": ["Подъем на носки стоя"]
            },
            {
                "name": "Подъем ног в висе",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Подкручивай таз к ребрам, не раскачивайся",
                "alternatives": ["Скручивания на пресс в тренажере"]
            },
            {
                "name": "Сгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Укрепление локтей и предплечий: сгибатели стабилизируют кисть и защищают локтевые сухожилия",
                "alternatives": ["Разгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "push_c_1": {
        "type": "push",
        "variant": "c",
        "periodization_week": 1,
        "load_type": "light",
        "periodization_badge": "🟢 Неделя 1 (Лёгкая)",
        "variant_title": "Вариант В (3-недельная периодизация)",
        "title": "День 1: Push (Толкай) — Неделя 1 (Лёгкая)",
        "focus": "Втягивание & Памп: жим, наклонный жим, плечи, трицепс (RIR 3-4)",
        "exercises": [
            {
                "name": "Жим гантелей на наклонной скамье нейтральным хватом (30°)",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Лёгкая неделя: нейтральный хват (ладони друг на друга), темп 2-0-1, контроль лопаток и мертвая хватка (RIR 3-4)",
                "alternatives": ["Жим в Хаммере", "Жим гантелей на горизонтальной скамье", "Сведение рук в кроссовере"]
            },
            {
                "name": "Жим в Хаммере",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Сходящаяся дуга Хаммера: максимальный пампинг груди и разгрузка суставов (RIR 3)",
                "alternatives": ["Сведение рук в кроссовере", "Жим штанги на наклонной скамье"]
            },
            {
                "name": "Жим гантелей сидя на плечи",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Четкая траектория в плоскости лопаток, контроль плечевых суставов",
                "alternatives": ["Жим на плечи в тренажере", "Армейский жим штанги стоя"]
            },
            {
                "name": "Махи гантелями через стороны",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Пампинг средней дельты, пиковое сокращение 1 сек вверху",
                "alternatives": ["Тяга штанги к подбородку широким хватом"]
            },
            {
                "name": "Французский жим со штангой лежа",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Комфортный вес, бережем локти, максимальная растяжка трицепса",
                "alternatives": ["Французский жим с гантелью из-за головы"]
            },
            {
                "name": "Разгибания рук на верхнем блоке с канатом",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Разводи канат внизу, жжение в латеральной головке",
                "alternatives": ["Разгибания рук на блоке с V-рукоятью"]
            },
            {
                "name": "Разгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Разгибатели предплечья уравновешивают хват после жимов и берегут локоть от «локтя теннисиста»; лёгкий вес, медленный негатив",
                "alternatives": ["Сгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "push_c_2": {
        "type": "push",
        "variant": "c",
        "periodization_week": 2,
        "load_type": "medium",
        "periodization_badge": "🟡 Неделя 2 (Средняя)",
        "variant_title": "Вариант В (3-недельная периодизация)",
        "title": "День 1: Push (Толкай) — Неделя 2 (Средняя)",
        "focus": "Рабочий объём: жим, наклонный жим, армейский жим, трицепс (RIR 2)",
        "exercises": [
            {
                "name": "Жим гантелей на наклонной скамье нейтральным хватом (30°)",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Средняя неделя: нейтральный хват (ладони друг на друга), рабочий гипертрофийный вес, мертвая хватка (RIR 2)",
                "alternatives": ["Жим в Хаммере", "Жим гантелей на горизонтальной скамье", "Сведение рук в кроссовере"]
            },
            {
                "name": "Жим в Хаммере",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Сходящаяся дуга Хаммера: мощный приток крови к груди без боли в локтях",
                "alternatives": ["Жим штанги на наклонной скамье", "Сведение рук в кроссовере"]
            },
            {
                "name": "Армейский жим штанги стоя",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Корпус как струна, штанга движется строго вверх",
                "alternatives": ["Жим на плечи в тренажере", "Жим гантелей сидя на плечи"]
            },
            {
                "name": "Махи гантелями через стороны",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Движение от локтей, без раскачки корпусом",
                "alternatives": ["Тяга штанги к подбородку широким хватом"]
            },
            {
                "name": "Французский жим со штангой лежа",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Локти параллельны, контроль негативной фазы",
                "alternatives": ["Французский жим с гантелью из-за головы"]
            },
            {
                "name": "Разгибания рук на блоке с V-рукоятью",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Изоляция трицепса, фиксация локтей по бокам",
                "alternatives": ["Разгибания рук на верхнем блоке с канатом"]
            },
            {
                "name": "Разгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Разгибатели предплечья уравновешивают хват после жимов и берегут локоть от «локтя теннисиста»; лёгкий вес, медленный негатив",
                "alternatives": ["Сгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "push_c_3": {
        "type": "push",
        "variant": "c",
        "periodization_week": 3,
        "load_type": "heavy",
        "periodization_badge": "🔴 Неделя 3 (Тяжёлая)",
        "variant_title": "Вариант В (3-недельная периодизация)",
        "title": "День 1: Push (Толкай) — Неделя 3 (Тяжёлая)",
        "focus": "Пиковая сила: околомаксимальные веса, брусья, дельты (RIR 0-1)",
        "exercises": [
            {
                "name": "Жим гантелей на наклонной скамье нейтральным хватом (30°)",
                "target_sets": 4,
                "target_reps": "6–8",
                "tip": "Тяжёлая неделя: околомаксимальная сила в нейтральном хвате (~85% 1RM), жесткий мост, мягкие локти в пике (RIR 0-1)",
                "alternatives": ["Жим в Хаммере", "Жим гантелей на горизонтальной скамье"]
            },
            {
                "name": "Жим в Хаммере",
                "target_sets": 4,
                "target_reps": "6–8",
                "tip": "Предельное механическое напряжение в безопасной сходящейся дуге",
                "alternatives": ["Жим штанги на наклонной скамье"]
            },
            {
                "name": "Армейский жим штанги стоя",
                "target_sets": 4,
                "target_reps": "5–6",
                "tip": "Тяжелый силовой жим над головой, предельная жесткость кора",
                "alternatives": ["Жим на плечи в тренажере", "Жим гантелей сидя на плечи"]
            },
            {
                "name": "Махи гантелями через стороны",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Максимальный подконтрольный вес гантелей",
                "alternatives": ["Тяга штанги к подбородку широким хватом"]
            },
            {
                "name": "Отжимания на брусьях / гравитрон",
                "target_sets": 3,
                "target_reps": "6–8",
                "tip": "Глубокий силовой нажим, наклон корпуса вперед",
                "alternatives": ["Французский жим со штангой лежа"]
            },
            {
                "name": "Разгибания рук на верхнем блоке с канатом",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Финальная догрузка трицепса с акцемтом на фиксацию",
                "alternatives": ["Разгибания рук на блоке с V-рукоятью"]
            },
            {
                "name": "Разгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Разгибатели предплечья уравновешивают хват после жимов и берегут локоть от «локтя теннисиста»; лёгкий вес, медленный негатив",
                "alternatives": ["Сгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "pull_c_1": {
        "type": "pull",
        "variant": "c",
        "periodization_week": 1,
        "load_type": "light",
        "periodization_badge": "🟢 Неделя 1 (Лёгкая)",
        "variant_title": "Вариант В (3-недельная периодизация)",
        "title": "День 2: Pull (Тяни) — Неделя 1 (Лёгкая)",
        "focus": "Втягивание & Памп: верхний блок, горизонтальная тяга, пуловер, бицепс (RIR 3-4)",
        "exercises": [
            {
                "name": "Тяга верхнего блока к груди",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Лёгкая неделя: тяга широким хватом к ключицам, сведение лопаток, RIR 3-4",
                "alternatives": ["Подтягивания (турник / резина)", "Тяга верхнего блока параллельным хватом"]
            },
            {
                "name": "Горизонтальная тяга блока (V-хват)",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Плавное движение к низу живота, памп широчайших",
                "alternatives": ["Тяга гантели в наклоне одной рукой"]
            },
            {
                "name": "Пуловер в тренажере",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Растяжение широчайших по полной дуге, локти в подушки",
                "alternatives": ["Тяга верхнего блока к груди"]
            },
            {
                "name": "Peck-Deck на заднюю дельту",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Легкий памп задних пучков дельт, без инерции",
                "alternatives": ["Тяга каната к лицу (Face pulls)"]
            },
            {
                "name": "Сгибания рук с EZ-грифом на бицепс стоя",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Чистая изоляция двуглавой мышцы, темп 2-0-1",
                "alternatives": ["Сгибания на скамье Скотта", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Нейтральный хват, акцент на брахиалис и предплечья",
                "alternatives": ["Сгибания запястий с гантелями на скамье", "Разгибания запястий с гантелями на скамье", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Сгибания рук на нижнем блоке с канатом",
                "target_sets": 3,
                "target_reps": "15",
                "tip": "Лёгкий памп и приток крови в бицепс и сухожилия без ударной нагрузки",
                "alternatives": ["Сгибания рук с гантелями на наклонной скамье (45°)", "Концентрированные сгибания на бицепс"]
            }
        ]
    },
    "pull_c_2": {
        "type": "pull",
        "variant": "c",
        "periodization_week": 2,
        "load_type": "medium",
        "periodization_badge": "🟡 Неделя 2 (Средняя)",
        "variant_title": "Вариант В (3-недельная периодизация)",
        "title": "День 2: Pull (Тяни) — Неделя 2 (Средняя)",
        "focus": "Рабочий объём: тяга штанги, V-рукоять, гантель к поясу, бицепс (RIR 2)",
        "exercises": [
            {
                "name": "Тяга штанги в наклоне",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Средняя неделя: угол наклона 45°, тяга к поясу, RIR 2",
                "alternatives": ["Тяга Т-грифа с упором в грудь", "Тяга гантели в наклоне одной рукой"]
            },
            {
                "name": "Тяга верхнего блока параллельным хватом",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Мощное включение низа широчайших, пауза внизу 1 сек",
                "alternatives": ["Тяга верхнего блока к груди", "Подтягивания (турник / резина)"]
            },
            {
                "name": "Тяга гантели в наклоне одной рукой",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Растягивай широчайшую внизу, локоть уходит к бедру",
                "alternatives": ["Тяга Т-грифа с упором в грудь"]
            },
            {
                "name": "Тяга каната к лицу (Face pulls)",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Разведение кулаков наружу, укрепление ротаторной манжеты",
                "alternatives": ["Peck-Deck на заднюю дельту"]
            },
            {
                "name": "Сгибания на скамье Скотта",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Полная изоляция бицепса, без отрыва локтей",
                "alternatives": ["Сгибания рук с EZ-грифом на бицепс стоя"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Рабочий гипертрофийный вес, контроль опускания",
                "alternatives": ["Сгибания запястий с гантелями на скамье", "Разгибания запястий с гантелями на скамье", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Сгибания рук с гантелями на наклонной скамье (45°)",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Растянутая позиция длинной головки бицепса для максимального пика и объема",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Концентрированные сгибания на бицепс"]
            }
        ]
    },
    "pull_c_3": {
        "type": "pull",
        "variant": "c",
        "periodization_week": 3,
        "load_type": "heavy",
        "periodization_badge": "🔴 Неделя 3 (Тяжёлая)",
        "variant_title": "Вариант В (3-недельная периодизация)",
        "title": "День 2: Pull (Тяни) — Неделя 3 (Тяжёлая)",
        "focus": "Пиковая сила: тяжелая штанга, турник с отягощением, Т-гриф, руки (RIR 0-1)",
        "exercises": [
            {
                "name": "Тяга штанги в наклоне",
                "target_sets": 4,
                "target_reps": "5–6",
                "tip": "Тяжёлая неделя: силовой рабочий вес (~85% 1RM), жесткий замок спины, RIR 0-1",
                "alternatives": ["Тяга Т-грифа с упором в грудь", "Тяга гантели в наклоне одной рукой"]
            },
            {
                "name": "Подтягивания (турник / резина)",
                "target_sets": 4,
                "target_reps": "5–6",
                "tip": "Подтягивания с собственным весом или доп. отягощением до груди",
                "alternatives": ["Тяга верхнего блока к груди", "Тяга верхнего блока параллельным хватом"]
            },
            {
                "name": "Тяга Т-грифа с упором в грудь",
                "target_sets": 3,
                "target_reps": "6–8",
                "tip": "Мощная плотность середины спины, упор в грудь защищает поясницу",
                "alternatives": ["Тяга штанги в наклоне", "Тяга гантели в наклоне одной рукой"]
            },
            {
                "name": "Peck-Deck на заднюю дельту",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Силовая задняя дельта, строгий контроль",
                "alternatives": ["Тяга каната к лицу (Face pulls)"]
            },
            {
                "name": "Сгибания рук с EZ-грифом на бицепс стоя",
                "target_sets": 4,
                "target_reps": "6–8",
                "tip": "Тяжелый подъем на бицепс без читинга корпусом",
                "alternatives": ["Сгибания на скамье Скотта"]
            },
            {
                "name": "Сгибания на скамье Скотта",
                "target_sets": 3,
                "target_reps": "6–8",
                "tip": "Пиковое механическое напряжение бицепса",
                "alternatives": ["Молотки с гантелями", "Сгибания запястий с гантелями на скамье"]
            },
            {
                "name": "Сгибания рук на нижнем блоке с канатом",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Добивка брахиалиса и предплечий под постоянным натяжением без перегрузки локтя",
                "alternatives": ["Молотки с гантелями", "Сгибания рук с гантелями на наклонной скамье (45°)"]
            }
        ]
    },
    "legs_c_1": {
        "type": "legs",
        "variant": "c",
        "periodization_week": 1,
        "load_type": "light",
        "periodization_badge": "🟢 Неделя 1 (Лёгкая)",
        "variant_title": "Вариант В (3-недельная периодизация)",
        "title": "День 3: Legs (Ноги & Пресс) — Неделя 1 (Лёгкая)",
        "focus": "Втягивание & Памп: жим ногами, румынская тяга, памп квадрицепсов (RIR 3-4)",
        "exercises": [
            {
                "name": "Жим ногами в тренажере",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Лёгкая неделя: колени не выпрямлять до конца, памп квадрицепсов, RIR 3-4",
                "alternatives": ["Приседания со штангой на плечах", "Приседания в Гакк-тренажере"]
            },
            {
                "name": "Румынская тяга",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Лёгкий вес, акцент на растяжение задней поверхности бедра",
                "alternatives": ["Сгибание ног сидя", "Сгибания ног в тренажере лежа"]
            },
            {
                "name": "Разгибания ног в тренажере",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Статическое удержание на 1 сек в пике сокращения",
                "alternatives": ["Жим ногами в тренажере"]
            },
            {
                "name": "Сгибание ног сидя",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Контролируемое движение, приток крови в бицепс бедра",
                "alternatives": ["Сгибания ног в тренажере лежа"]
            },
            {
                "name": "Подъем на носки стоя",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Полная амплитуда, растяжка икроножных",
                "alternatives": ["Подъем на носки в тренажере"]
            },
            {
                "name": "Скручивания на пресс в тренажере",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Выдох при скручивании, жжение пресса",
                "alternatives": ["Подъем ног в висе"]
            },
            {
                "name": "Сгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Укрепление локтей и предплечий: сгибатели стабилизируют кисть и защищают локтевые сухожилия",
                "alternatives": ["Разгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "legs_c_2": {
        "type": "legs",
        "variant": "c",
        "periodization_week": 2,
        "load_type": "medium",
        "periodization_badge": "🟡 Неделя 2 (Средняя)",
        "variant_title": "Вариант В (3-недельная периодизация)",
        "title": "День 3: Legs (Ноги & Пресс) — Неделя 2 (Средняя)",
        "focus": "Рабочий объём: присед со штангой, румынская тяга, сплит-приседы (RIR 2)",
        "exercises": [
            {
                "name": "Приседания со штангой на плечах",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Средняя неделя: параллель бедра, плотный кор, RIR 2",
                "alternatives": ["Жим ногами в тренажере", "Приседания в Гакк-тренажере"]
            },
            {
                "name": "Румынская тяга",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Штанга скользит вдоль голеней, отведение таза назад",
                "alternatives": ["Сгибание ног сидя", "Сгибания ног в тренажере лежа"]
            },
            {
                "name": "Болгарские сплит-приседания",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Упор в переднюю пятку, стабилизация колена",
                "alternatives": ["Выпады вперед"]
            },
            {
                "name": "Сгибания ног в тренажере лежа",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Таз прижат к скамье, мощное сгибание",
                "alternatives": ["Сгибание ног сидя"]
            },
            {
                "name": "Разгибания ног в тренажере",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Рабочий гипертрофийный диапазон",
                "alternatives": ["Жим ногами в тренажере"]
            },
            {
                "name": "Подъем на носки в тренажере",
                "target_sets": 3,
                "target_reps": "15",
                "tip": "Пауза в верхней точке на 2 счета",
                "alternatives": ["Подъем на носки стоя"]
            },
            {
                "name": "Подъем ног в висе",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Подкручивание таза, без махов",
                "alternatives": ["Скручивания на пресс в тренажере"]
            },
            {
                "name": "Сгибания рук с гантелями на наклонной скамье (45°)",
                "target_sets": 3,
                "target_reps": "12",
                "tip": "Свежий стимул длинной головки бицепса в день ног для ускоренного роста отстающей группы",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Молотки с гантелями"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Нейтральный хват, локти прижаты: плечевая и плечелучевая мышцы, заодно укрепляет предплечья",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Сгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Укрепление локтей и предплечий: сгибатели стабилизируют кисть и защищают локтевые сухожилия",
                "alternatives": ["Разгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "legs_c_3": {
        "type": "legs",
        "variant": "c",
        "periodization_week": 3,
        "load_type": "heavy",
        "periodization_badge": "🔴 Неделя 3 (Тяжёлая)",
        "variant_title": "Вариант В (3-недельная периодизация)",
        "title": "День 3: Legs (Ноги & Пресс) — Неделя 3 (Тяжёлая)",
        "focus": "Пиковая сила: тяжелый присед со штангой, Гакк, мост, сила ног (RIR 0-1)",
        "exercises": [
            {
                "name": "Приседания со штангой на плечах",
                "target_sets": 4,
                "target_reps": "5–6",
                "tip": "Тяжёлая неделя: силовые тяжелые приседания (~85% 1RM), RIR 0-1",
                "alternatives": ["Жим ногами в тренажере", "Приседания в Гакк-тренажере"]
            },
            {
                "name": "Приседания в Гакк-тренажере",
                "target_sets": 3,
                "target_reps": "6–8",
                "tip": "Глубокий сед под контролем, максимальное напряжение квадрицепса",
                "alternatives": ["Жим ногами в тренажере"]
            },
            {
                "name": "Ягодичный мостик со штангой",
                "target_sets": 4,
                "target_reps": "6–8",
                "tip": "Тяжелый мост, фиксация ягодиц в верхней точке",
                "alternatives": ["Румынская тяга"]
            },
            {
                "name": "Сгибания ног в тренажере лежа",
                "target_sets": 4,
                "target_reps": "6–8",
                "tip": "Предельное усилие бицепса бедра, опускание 3 сек",
                "alternatives": ["Сгибание ног сидя"]
            },
            {
                "name": "Разгибания ног в тренажере",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Силовое разгибание с фиксацией",
                "alternatives": ["Жим ногами в тренажере"]
            },
            {
                "name": "Подъем на носки стоя",
                "target_sets": 4,
                "target_reps": "10–12",
                "tip": "Силовой подъем с отягощением",
                "alternatives": ["Подъем на носки в тренажере"]
            },
            {
                "name": "Скручивания на пресс в тренажере",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Увеличенное сопротивление, акцент на силу кора",
                "alternatives": ["Подъем ног в висе"]
            },
            {
                "name": "Сгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Укрепление локтей и предплечий: сгибатели стабилизируют кисть и защищают локтевые сухожилия",
                "alternatives": ["Разгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
# --- ONLYFITS SUITE ---
    "fullbody_1": {
        "key": "fullbody_1",
        "program_id": "fullbody",
        "program_title": "Onlyfits FullBody 3x",
        "difficulty": "enthusiast",
        "difficulty_badge": "🐥 Enthusiast",
        "day_num": 1,
        "type": "fullbody",
        "variant": "a",
        "title": "День 1: FullBody A (Базовый баланс)",
        "focus": "Квадрицепс, грудь, спина в ширину, средняя дельта, пресс",
        "exercises": [
            {
                "name": "Приседания со штангой на плечах",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Базовый квадрицепс: колени по направлению носков, ровная спина",
                "alternatives": ["Жим ногами в тренажере", "Приседания в Гакк-тренажере"]
            },
            {
                "name": "Жим гантелей на наклонной скамье нейтральным хватом (30°)",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Нейтральный хват (ладони друг на друга): идеальная изоляция верха груди без скручивающего момента в локтях",
                "alternatives": ["Жим в Хаммере", "Жим гантелей на горизонтальной скамье"]
            },
            {
                "name": "Тяга верхнего блока к груди",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Вертикальная тяга: локти вниз к ребрам, раскрытие груди",
                "alternatives": ["Подтягивания (турник / резина)", "Тяга верхнего блока параллельным хватом"]
            },
            {
                "name": "Махи гантелями через стороны",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Изоляция средней дельты: подъем от локтей, секундная фиксация",
                "alternatives": ["Тяга штанги к подбородку широким хватом"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Акцент на брахиалис и толщину руки, нейтральный хват бережет локти",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Сгибания рук с EZ-грифом на бицепс стоя"]
            },
            {
                "name": "Сгибания рук с гантелями на наклонной скамье (45°)",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Глубокое растяжение длинной головки бицепса, локти не уходят вперёд",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Разгибания рук на блоке с V-рукоятью",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Локти прижаты к корпусу и неподвижны, плечи опущены: трицепс без нагрузки на плечевой сустав",
                "alternatives": ["Разгибания рук на верхнем блоке с канатом", "Отжимания на брусьях / гравитрон"]
            },
            {
                "name": "Скручивания на пресс в тренажере",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Выдох на скручивании, округление грудного отдела без рывков",
                "alternatives": ["Подъем ног в висе"]
            },
            {
                "name": "Разгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Разгибатели предплечья уравновешивают хват после жимов и берегут локоть от «локтя теннисиста»; лёгкий вес, медленный негатив",
                "alternatives": ["Сгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "fullbody_2": {
        "key": "fullbody_2",
        "program_id": "fullbody",
        "program_title": "Onlyfits FullBody 3x",
        "difficulty": "enthusiast",
        "difficulty_badge": "🐥 Enthusiast",
        "day_num": 2,
        "type": "fullbody",
        "variant": "b",
        "title": "День 2: FullBody B (Задняя линия & Руки)",
        "focus": "Бицепс бедра, верх груди, широчайшие к поясу, руки",
        "exercises": [
            {
                "name": "Румынская тяга",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Таз отводится назад, гриф скользит по ногам, растяжение задней поверхности",
                "alternatives": ["Сгибание ног сидя", "Сгибания ног в тренажере лежа"]
            },
            {
                "name": "Жим гантелей на наклонной скамье (30°)",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Акцент на верхний пучок груди: локти под 45 градусов",
                "alternatives": ["Жим штанги на наклонной скамье"]
            },
            {
                "name": "Горизонтальная тяга блока (V-хват)",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Тяга к поясу: сведение лопаток в пике, спина прямая",
                "alternatives": ["Тяга гантели в наклоне одной рукой"]
            },
            {
                "name": "Сгибания рук с EZ-грифом на бицепс стоя",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Локти зафиксированы у корпуса, подконтрольное опускание 2-3 сек",
                "alternatives": ["Сгибания на скамье Скотта", "Молотки с гантелями"]
            },
            {
                "name": "Сгибания рук на нижнем блоке с канатом",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Постоянное натяжение троса, добивка брахиалиса и предплечий без стресса для локтя",
                "alternatives": ["Молотки с гантелями", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Разгибания рук на верхнем блоке с канатом",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Разведение каната внизу, фиксация латеральной головки трицепса",
                "alternatives": ["Разгибания рук на блоке с V-рукоятью", "Французский жим со штангой лежа"]
            },
            {
                "name": "Сгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Защита суставов: укрепление предплечий для стабильности кисти при жимах и тягах",
                "alternatives": ["Разгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "fullbody_3": {
        "key": "fullbody_3",
        "program_id": "fullbody",
        "program_title": "Onlyfits FullBody 3x",
        "difficulty": "enthusiast",
        "difficulty_badge": "🐥 Enthusiast",
        "day_num": 3,
        "type": "fullbody",
        "variant": "c",
        "title": "День 3: FullBody C (Углы, Плечи & Кор)",
        "focus": "Унилатеральные ноги, жим на плечи, подтягивания, икры, кор",
        "exercises": [
            {
                "name": "Болгарские сплит-приседания",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Опора на пятку передней ноги, наклон корпуса вперед для ягодиц",
                "alternatives": ["Выпады вперед", "Гоблет-приседания"]
            },
            {
                "name": "Жим гантелей сидя на плечи",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Локти чуть вперед в плоскости лопаток, мощный жим вверх",
                "alternatives": ["Армейский жим штанги стоя", "Жим на плечи в тренажере"]
            },
            {
                "name": "Подтягивания (турник / резина)",
                "target_sets": 3,
                "target_reps": "6–8",
                "tip": "Тяни грудью к перекладине, сводя лопатки",
                "alternatives": ["Тяга верхнего блока параллельным хватом", "Тяга верхнего блока к груди"]
            },
            {
                "name": "Сгибания рук с гантелями на наклонной скамье (45°)",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Растяжение длинной головки бицепса — 3-я стимуляция бицепса за неделю под новым углом",
                "alternatives": ["Сгибания на скамье Скотта", "Молотки с гантелями"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Нейтральный хват, локти прижаты: плечевая и плечелучевая мышцы, заодно укрепляет предплечья",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Разгибания рук на верхнем блоке с канатом",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Разводи канат внизу и дожимай 1 сек, локти у боков: щадяще для плеч и локтей",
                "alternatives": ["Разгибания рук на блоке с V-рукоятью", "Отжимания на брусьях / гравитрон"]
            },
            {
                "name": "Подъем на носки стоя",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Полная растяжка в нижней точке, 1 сек пауза на носках",
                "alternatives": ["Подъем на носки в тренажере"]
            },
            {
                "name": "Подъем ног в висе",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Подкручивание таза вверх, без махов и раскачки",
                "alternatives": ["Скручивания на пресс в тренажере"]
            },
            {
                "name": "Сгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Укрепление локтей и предплечий: сгибатели стабилизируют кисть и защищают локтевые сухожилия",
                "alternatives": ["Разгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "upper_1": {
        "key": "upper_1",
        "program_id": "upper_lower",
        "program_title": "Onlyfits Upper / Lower 4x",
        "difficulty": "intermediate",
        "difficulty_badge": "🐣 Intermediate",
        "day_num": 1,
        "type": "upper",
        "variant": "a",
        "title": "День 1: Верх A (Силовой жим & тяга)",
        "focus": "Тяжелый горизонтальный жим, тяга штанги, плечи, руки",
        "exercises": [
            {
                "name": "Жим гантелей на наклонной скамье нейтральным хватом (30°)",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Базовый жим верха тела: нейтральный хват (ладони друг на друга), жесткий мост и сведение лопаток с 1-го сета",
                "alternatives": ["Жим в Хаммере", "Жим гантелей на горизонтальной скамье"]
            },
            {
                "name": "Тяга штанги в наклоне",
                "target_sets": 4,
                "target_reps": "6–8",
                "tip": "Наклон корпуса 45°, тяга к низу живота",
                "alternatives": ["Тяга Т-грифа с упором в грудь", "Тяга гантели в наклоне одной рукой"]
            },
            {
                "name": "Армейский жим штанги стоя",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Корпус как струна, штанга движется строго вверх",
                "alternatives": ["Жим гантелей сидя на плечи"]
            },
            {
                "name": "Французский жим со штангой лежа",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Опускай гриф чуть за макушку головы, локти параллельны",
                "alternatives": ["Разгибания рук на верхнем блоке с канатом"]
            },
            {
                "name": "Сгибания рук с EZ-грифом на бицепс стоя",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Чистая изоляция двуглавой мышцы, темп 2-0-1",
                "alternatives": ["Сгибания на скамье Скотта"]
            },
            {
                "name": "Сгибания рук с гантелями на наклонной скамье (45°)",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Растянутая позиция длинной головки бицепса для пика и объема рук",
                "alternatives": ["Концентрированные сгибания на бицепс", "Сгибания рук на нижнем блоке с канатом"]
            },
            {
                "name": "Сгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Укрепление локтей: мощные сгибатели предплечья стабилизируют кисть и гасят нагрузку на сустав",
                "alternatives": ["Разгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "lower_1": {
        "key": "lower_1",
        "program_id": "upper_lower",
        "program_title": "Onlyfits Upper / Lower 4x",
        "difficulty": "intermediate",
        "difficulty_badge": "🐣 Intermediate",
        "day_num": 2,
        "type": "lower",
        "variant": "a",
        "title": "День 2: Низ A (Квадрицепс & Пресс)",
        "focus": "Присед со штангой, румынская тяга, выпады, икры, кор",
        "exercises": [
            {
                "name": "Приседания со штангой на плечах",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Глубина в параллель, пятки прижаты",
                "alternatives": ["Жим ногами в тренажере"]
            },
            {
                "name": "Румынская тяга",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Таз назад, мощная растяжка задней поверхности",
                "alternatives": ["Сгибание ног сидя"]
            },
            {
                "name": "Выпады вперед",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Шаг назад, толчок пяткой опорной ноги",
                "alternatives": ["Болгарские сплит-приседания"]
            },
            {
                "name": "Подъем на носки в тренажере",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Пауза в верхней точке на 2 счета",
                "alternatives": ["Подъем на носки стоя"]
            },
            {
                "name": "Скручивания на пресс в тренажере",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Мощный выдох при сокращении пресса",
                "alternatives": ["Подъем ног в висе"]
            },
            {
                "name": "Сгибания рук на нижнем блоке с канатом",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Лёгкий памп-финишер на свежий бицепс в день ног — повышает частоту стимуляции до 3 раз в неделю",
                "alternatives": ["Концентрированные сгибания на бицепс", "Молотки с гантелями"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Нейтральный хват, локти прижаты: плечевая и плечелучевая мышцы, заодно укрепляет предплечья",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Концентрированные сгибания на бицепс"]
            }
        ]
    },
    "upper_2": {
        "key": "upper_2",
        "program_id": "upper_lower",
        "program_title": "Onlyfits Upper / Lower 4x",
        "difficulty": "intermediate",
        "difficulty_badge": "🐣 Intermediate",
        "day_num": 3,
        "type": "upper",
        "variant": "b",
        "title": "День 3: Верх B (Гипертрофия & Дельты)",
        "focus": "Верх груди, вертикальная тяга, кроссовер, средняя дельта, руки",
        "exercises": [
            {
                "name": "Жим гантелей на наклонной скамье (30°)",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Скамья 30°, мощное сокращение верха груди",
                "alternatives": ["Жим штанги на наклонной скамье"]
            },
            {
                "name": "Тяга верхнего блока параллельным хватом",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Нейтральный хват бережет плечи, локти к талии",
                "alternatives": ["Тяга верхнего блока к груди"]
            },
            {
                "name": "Сведение рук в кроссовере",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Пиковое сжатие грудных мышц на 1 сек",
                "alternatives": ["Жим гантелей на горизонтальной скамье"]
            },
            {
                "name": "Махи гантелями через стороны",
                "target_sets": 4,
                "target_reps": "12–15",
                "tip": "Строгая изоляция средней дельты без читинга",
                "alternatives": ["Тяга штанги к подбородку широким хватом"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Нейтральный хват развивает брахиалис и толщину руки",
                "alternatives": ["Сгибания на скамье Скотта", "Разгибания запястий с гантелями на скамье"]
            },
            {
                "name": "Сгибания на скамье Скотта",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Изоляция короткой головки бицепса без раскачки спиной",
                "alternatives": ["Концентрированные сгибания на бицепс", "Сгибания рук с EZ-грифом на бицепс стоя"]
            },
            {
                "name": "Разгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Укрепление локтей: тренировка разгибателей предплечья для баланса мышц и защиты сухожилий локтя",
                "alternatives": ["Сгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "lower_2": {
        "key": "lower_2",
        "program_id": "upper_lower",
        "program_title": "Onlyfits Upper / Lower 4x",
        "difficulty": "intermediate",
        "difficulty_badge": "🐣 Intermediate",
        "day_num": 4,
        "type": "lower",
        "variant": "b",
        "title": "День 4: Низ B (Ягодичный мост & Гакк)",
        "focus": "Ягодичный мостик, Гакк-присед, сгибания лежа, разгибания",
        "exercises": [
            {
                "name": "Ягодичный мостик со штангой",
                "target_sets": 4,
                "target_reps": "10–12",
                "tip": "Взгляд вперед, мощное сжатие ягодиц на 1-2 сек в верхней точке",
                "alternatives": ["Румынская тяга", "Гиперэкстензия"]
            },
            {
                "name": "Приседания в Гакк-тренажере",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Спина прижата к спинке, глубокий контролируемый сед",
                "alternatives": ["Жим ногами в тренажере"]
            },
            {
                "name": "Сгибания ног в тренажере лежа",
                "target_sets": 4,
                "target_reps": "10–12",
                "tip": "Таз прижат к скамье, мощное сокращение бицепса бедра",
                "alternatives": ["Сгибание ног сидя"]
            },
            {
                "name": "Разгибания ног в тренажере",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Пиковое сокращение квадрицепса вверху",
                "alternatives": ["Жим ногами в тренажере"]
            },
            {
                "name": "Подъем ног в висе",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Подкручивание таза, мощный акцент на прямую мышцу живота",
                "alternatives": ["Скручивания на пресс в тренажере"]
            }
        ]
    },
    "push_ppl": {
        "key": "push_ppl",
        "program_id": "ppl",
        "program_title": "Onlyfits Push / Pull / Legs",
        "difficulty": "advance",
        "difficulty_badge": "🦅 Advance",
        "day_num": 1,
        "type": "push",
        "variant": "a",
        "title": "День 1: Push (Толкай) — Силовой стимул",
        "focus": "Грудь, жим под углом, армейский жим, махи, трицепс",
        "exercises": [
            {
                "name": "Жим гантелей на наклонной скамье нейтральным хватом (30°)",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Толкающий стимул: нейтральный хват (ладони друг на друга) бережет локтевые надмыщелки, мертвая хватка с 1-го сета",
                "alternatives": ["Жим в Хаммере", "Жим гантелей на горизонтальной скамье"]
            },
            {
                "name": "Жим в Хаммере",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Сходящаяся дуга Хаммера для максимальной накачки груди и защиты локтей",
                "alternatives": ["Сведение рук в кроссовере", "Жим гантелей на наклонной скамье (30°)"]
            },
            {
                "name": "Армейский жим штанги стоя",
                "target_sets": 3,
                "target_reps": "6–8",
                "tip": "Тяжелый жим над головой для силы плечевого пояса",
                "alternatives": ["Жим гантелей сидя на плечи"]
            },
            {
                "name": "Махи гантелями через стороны",
                "target_sets": 4,
                "target_reps": "12–15",
                "tip": "Движение начинается от локтей",
                "alternatives": ["Тяга штанги к подбородку широким хватом"]
            },
            {
                "name": "Французский жим со штангой лежа",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Опускание за макушку, максимальная растяжка",
                "alternatives": ["Разгибания рук на верхнем блоке с канатом"]
            },
            {
                "name": "Разгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Разгибатели предплечья уравновешивают хват после жимов и берегут локоть от «локтя теннисиста»; лёгкий вес, медленный негатив",
                "alternatives": ["Сгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "pull_ppl": {
        "key": "pull_ppl",
        "program_id": "ppl",
        "program_title": "Onlyfits Push / Pull / Legs",
        "difficulty": "advance",
        "difficulty_badge": "🦅 Advance",
        "day_num": 2,
        "type": "pull",
        "variant": "a",
        "title": "День 2: Pull (Тяни) — Ширина & Толщина спины",
        "focus": "Подтягивания, тяга штанги в наклоне, V-блок, задняя дельта, бицепс",
        "exercises": [
            {
                "name": "Подтягивания (турник / резина)",
                "target_sets": 4,
                "target_reps": "6–8",
                "tip": "Подтягивания с чистой амплитудой до подбородка",
                "alternatives": ["Тяга верхнего блока к груди"]
            },
            {
                "name": "Тяга штанги в наклоне",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Спина ровная, тяни локтями назад к талии",
                "alternatives": ["Тяга Т-грифа с упором в грудь"]
            },
            {
                "name": "Горизонтальная тяга блока (V-хват)",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Фиксация лопаток на 1 сек в пике сокращения",
                "alternatives": ["Тяга гантели в наклоне одной рукой"]
            },
            {
                "name": "Peck-Deck на заднюю дельту",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Изоляция задней дельты без включения трапеций",
                "alternatives": ["Тяга каната к лицу (Face pulls)"]
            },
            {
                "name": "Сгибания рук с EZ-грифом на бицепс стоя",
                "target_sets": 3,
                "target_reps": "8–10",
                "tip": "Темп 2-0-1, без раскачки поясницей",
                "alternatives": ["Сгибания на скамье Скотта", "Молотки с гантелями"]
            },
            {
                "name": "Сгибания рук с гантелями на наклонной скамье (45°)",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Глубокое растяжение длинной головки бицепса для пика и объема",
                "alternatives": ["Концентрированные сгибания на бицепс", "Сгибания рук на нижнем блоке с канатом"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Нейтральный хват, акцент на брахиалис и толщину руки",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Сгибания запястий с гантелями на скамье"]
            },
            {
                "name": "Сгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Укрепление локтей: тренировка сгибателей предплечья для надежной фиксации кистей и защиты локтей",
                "alternatives": ["Разгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "legs_ppl": {
        "key": "legs_ppl",
        "program_id": "ppl",
        "program_title": "Onlyfits Push / Pull / Legs",
        "difficulty": "advance",
        "difficulty_badge": "🦅 Advance",
        "day_num": 3,
        "type": "legs",
        "variant": "a",
        "title": "День 3: Legs (Ноги & Пресс) — Базовая мощь",
        "focus": "Присед, румынская тяга, выпады, икры, кор",
        "exercises": [
            {
                "name": "Приседания со штангой на плечах",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Параллель бедра, колени смотрят в стороны носков",
                "alternatives": ["Жим ногами в тренажере"]
            },
            {
                "name": "Румынская тяга",
                "target_sets": 4,
                "target_reps": "8–10",
                "tip": "Растяжение задней поверхности, спина прямая",
                "alternatives": ["Сгибание ног сидя"]
            },
            {
                "name": "Выпады вперед",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Обратные выпады шаг назад, опора в пятку",
                "alternatives": ["Болгарские сплит-приседания"]
            },
            {
                "name": "Подъем на носки стоя",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Глубокая растяжка голени внизу",
                "alternatives": ["Подъем на носки в тренажере"]
            },
            {
                "name": "Скручивания на пресс в тренажере",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Скручивание корпуса на резком выдохе",
                "alternatives": ["Подъем ног в висе"]
            },
            {
                "name": "Сгибания рук на нижнем блоке с канатом",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Вторая стимуляция бицепса в неделю на свежие руки — безопасно для локтей",
                "alternatives": ["Молотки с гантелями", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Нейтральный хват, локти прижаты: плечевая и плечелучевая мышцы, заодно укрепляет предплечья",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Сгибания запястий с гантелями на скамье",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Укрепление локтей и предплечий: сгибатели стабилизируют кисть и защищают локтевые сухожилия",
                "alternatives": ["Разгибания запястий с гантелями на скамье", "Молотки с гантелями"]
            }
        ]
    },
    "glutes_1": {
        "key": "glutes_1",
        "program_id": "glutes_focus",
        "program_title": "Onlyfits Glutes & Shape",
        "difficulty": "enthusiast",
        "difficulty_badge": "🐥 Enthusiast",
        "day_num": 1,
        "type": "glutes",
        "variant": "a",
        "title": "День 1: Ягодицы & Бицепс бедра",
        "focus": "Ягодичный мост, румынская тяга, сгибания лежа, гиперэкстензия",
        "exercises": [
            {
                "name": "Ягодичный мостик со штангой",
                "target_sets": 4,
                "target_reps": "10–12",
                "tip": "Максимальное напряжение ягодиц в верхней точке, взгляд вперед",
                "alternatives": ["Румынская тяга"]
            },
            {
                "name": "Румынская тяга",
                "target_sets": 4,
                "target_reps": "10–12",
                "tip": "Таз назад, штанга скользит вдоль голеней",
                "alternatives": ["Сгибание ног сидя"]
            },
            {
                "name": "Сгибания ног в тренажере лежа",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Таз прижат к подушке, сгибание усилием бицепса бедра",
                "alternatives": ["Сгибание ног сидя"]
            },
            {
                "name": "Гиперэкстензия",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Округлая спина и подъем только за счет сжатия ягодиц",
                "alternatives": ["Подъем ног в висе"]
            }
        ]
    },
    "glutes_2": {
        "key": "glutes_2",
        "program_id": "glutes_focus",
        "program_title": "Onlyfits Glutes & Shape",
        "difficulty": "enthusiast",
        "difficulty_badge": "🐥 Enthusiast",
        "day_num": 2,
        "type": "glutes",
        "variant": "b",
        "title": "День 2: Верх, Осанка & Узкая талия",
        "focus": "Спина в ширину, дельты для V-силуэта, верх груди, кор",
        "exercises": [
            {
                "name": "Тяга верхнего блока к груди",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Раскрытие груди, сведение лопаток для ровной осанки",
                "alternatives": ["Тяга верхнего блока параллельным хватом"]
            },
            {
                "name": "Жим гантелей на наклонной скамье (30°)",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Тонус верха грудных мышц и декольте",
                "alternatives": ["Жим гантелей на горизонтальной скамье"]
            },
            {
                "name": "Махи гантелями через стороны",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Округлые плечи визуально делают талию уже",
                "alternatives": ["Тяга штанги к подбородку широким хватом"]
            },
            {
                "name": "Тяга каната к лицу (Face pulls)",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Укрепление задней дельты и ротаторов плеча для идеальной осанки",
                "alternatives": ["Peck-Deck на заднюю дельту"]
            },
            {
                "name": "Скручивания на пресс в тренажере",
                "target_sets": 3,
                "target_reps": "15",
                "tip": "Акцент на прямую мышцу живота без перенапряжения поясницы",
                "alternatives": ["Подъем ног в висе"]
            }
        ]
    },
    "glutes_3": {
        "key": "glutes_3",
        "program_id": "glutes_focus",
        "program_title": "Onlyfits Glutes & Shape",
        "difficulty": "enthusiast",
        "difficulty_badge": "🐥 Enthusiast",
        "day_num": 3,
        "type": "glutes",
        "variant": "c",
        "title": "День 3: Ягодицы & Квадрицепс",
        "focus": "Гакк-присед, болгарские сплит-приседы, разгибания, пресс",
        "exercises": [
            {
                "name": "Приседания в Гакк-тренажере",
                "target_sets": 4,
                "target_reps": "10–12",
                "tip": "Постановка стоп ближе к верхнему краю платформы для ягодиц",
                "alternatives": ["Жим ногами в тренажере"]
            },
            {
                "name": "Болгарские сплит-приседания",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Глубокий наклон корпуса вперед, упор в пятку передней ноги",
                "alternatives": ["Выпады вперед"]
            },
            {
                "name": "Разгибания ног в тренажере",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Памп квадрицепса с фиксацией вверху 1 сек",
                "alternatives": ["Жим ногами в тренажере"]
            },
            {
                "name": "Подъем на носки стоя",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Тонус икроножных мышц",
                "alternatives": ["Подъем на носки в тренажере"]
            },
            {
                "name": "Подъем ног в висе",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Подкручивание таза, без раскачивания",
                "alternatives": ["Скручивания на пресс в тренажере"]
            }
        ]
    },
    "home_1": {
        "key": "home_1",
        "program_id": "home",
        "program_title": "Onlyfits Home",
        "difficulty": "beginner",
        "difficulty_badge": "🪺 Beginner",
        "day_num": 1,
        "type": "home",
        "variant": "a",
        "title": "День 1: Home FullBody A (Базовый)",
        "focus": "Гоблет-присед, жим гантелей, тяга гантели, пресс",
        "exercises": [
            {
                "name": "Гоблет-приседания",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Гантель у груди, глубокий сед с прямой спиной",
                "alternatives": ["Выпады вперед"]
            },
            {
                "name": "Жим гантелей на горизонтальной скамье",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Жим на полу или скамье с контролем опускания",
                "alternatives": ["Отжимания на брусьях / гравитрон"]
            },
            {
                "name": "Тяга гантели в наклоне одной рукой",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Опора на скамью или колено, тяни гантель к поясу",
                "alternatives": ["Тяга штанги в наклоне"]
            },
            {
                "name": "Концентрированные сгибания на бицепс",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Изоляция бицепса с упором локтя в бедро, пиковая фиксация 1 сек",
                "alternatives": ["Молотки с гантелями", "Сгибания рук с гантелями на наклонной скамье (45°)"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Нейтральный хват, локти прижаты: плечевая и плечелучевая мышцы, заодно укрепляет предплечья",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Скручивания на пресс в тренажере",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Скручивания на коврике на резком выдохе",
                "alternatives": ["Подъем ног в висе"]
            }
        ]
    },
    "home_2": {
        "key": "home_2",
        "program_id": "home",
        "program_title": "Onlyfits Home",
        "difficulty": "beginner",
        "difficulty_badge": "🪺 Beginner",
        "day_num": 2,
        "type": "home",
        "variant": "b",
        "title": "День 2: Home FullBody B (Ягодицы & Плечи)",
        "focus": "Румынская тяга с гантелями, жим на плечи, махи, руки",
        "exercises": [
            {
                "name": "Румынская тяга",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Отводи таз назад, растягивая заднюю поверхность бедра",
                "alternatives": ["Гоблет-приседания"]
            },
            {
                "name": "Жим гантелей сидя на плечи",
                "target_sets": 3,
                "target_reps": "10–12",
                "tip": "Жим гантелей сидя на стуле с прямой спиной",
                "alternatives": ["Армейский жим штанги стоя"]
            },
            {
                "name": "Махи гантелями через стороны",
                "target_sets": 3,
                "target_reps": "15–20",
                "tip": "Легкие гантели, подъем до параллели с полом",
                "alternatives": ["Тяга штанги к подбородку широким хватом"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Нейтральный хват, локти прижаты к бокам",
                "alternatives": ["Сгибания рук с EZ-грифом на бицепс стоя"]
            },
            {
                "name": "Концентрированные сгибания на бицепс",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Локоть упёрт в бедро, секундная фиксация пика бицепса",
                "alternatives": ["Молотки с гантелями", "Сгибания рук с гантелями на наклонной скамье (45°)"]
            }
        ]
    },
    "home_3": {
        "key": "home_3",
        "program_id": "home",
        "program_title": "Onlyfits Home",
        "difficulty": "beginner",
        "difficulty_badge": "🪺 Beginner",
        "day_num": 3,
        "type": "home",
        "variant": "c",
        "title": "День 3: Home FullBody C (Выпады & Кор)",
        "focus": "Выпады с гантелями, французский жим, бицепс, пресс",
        "exercises": [
            {
                "name": "Выпады вперед",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Чередуй ноги, опускай колено задней ноги близко к полу",
                "alternatives": ["Болгарские сплит-приседания"]
            },
            {
                "name": "Французский жим с гантелью из-за головы",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Локти направлены вверх, растяжение длинной головки трицепса",
                "alternatives": ["Французский жим со штангой лежа"]
            },
            {
                "name": "Сгибания рук с EZ-грифом на бицепс стоя",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "С гантелями или бутылками с водой, чистый подъем",
                "alternatives": ["Молотки с гантелями", "Сгибания запястий с гантелями на скамье"]
            },
            {
                "name": "Молотки с гантелями",
                "target_sets": 3,
                "target_reps": "12–15",
                "tip": "Нейтральный хват, локти прижаты: плечевая и плечелучевая мышцы, заодно укрепляет предплечья",
                "alternatives": ["Сгибания рук на нижнем блоке с канатом", "Концентрированные сгибания на бицепс"]
            },
            {
                "name": "Подъем ног в висе",
                "target_sets": 3,
                "target_reps": "15",
                "tip": "Подъем прямых ног или коленей лежа на коврике",
                "alternatives": ["Скручивания на пресс в тренажере"]
            }
        ]
    }
}

ONLYFITS_PROGRAMS_META = [
    {
        "id": "fullbody",
        "title": "Onlyfits FullBody 3x",
        "subtitle": "Флагманская программа Onlyfits",
        "description": "Сбалансированная нагрузка на все тело 3 раза в неделю. Оптимально для гипертрофии и восстановления.",
        "difficulty": "enthusiast",
        "difficulty_badge": "🐥 Enthusiast",
        "days_count": 3,
        "days_label": "3 дня в неделю",
        "focus": "Balanced",
        "focus_label": "Все тело",
        "image": "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main/videos/0025-a1.gif",
        "days": [
            {"key": "fullbody_1", "day_num": 1, "title": "День 1: FullBody A (Базовый баланс)", "sub": "Квадрицепс · Грудь · Спина · Руки"},
            {"key": "fullbody_2", "day_num": 2, "title": "День 2: FullBody B (Задняя линия & Руки)", "sub": "Бицепс бедра · Грудь · Руки & Предплечья"},
            {"key": "fullbody_3", "day_num": 3, "title": "День 3: FullBody C (Углы & Плечи)", "sub": "Выпады · Дельты · Подтягивания · Руки"}
        ]
    },
    {
        "id": "upper_lower",
        "title": "Onlyfits Upper / Lower 4x",
        "subtitle": "Сила и объем без перетренированности",
        "description": "Классический сплит верх/низ: максимальный синтез белка при частоте 2 раза в неделю на каждую мышечную группу.",
        "difficulty": "intermediate",
        "difficulty_badge": "🐣 Intermediate",
        "days_count": 4,
        "days_label": "4 дня в неделю",
        "focus": "Balanced",
        "focus_label": "Верх / Низ",
        "image": "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main/videos/0047-a1.gif",
        "days": [
            {"key": "upper_1", "day_num": 1, "title": "День 1: Верх A (Силовой жим & тяга)", "sub": "Грудь · Спина · Плечи & Руки"},
            {"key": "lower_1", "day_num": 2, "title": "День 2: Низ A (Квадрицепс & Пресс)", "sub": "Присед · Румынская тяга"},
            {"key": "upper_2", "day_num": 3, "title": "День 3: Верх B (Гипертрофия & Дельты)", "sub": "Наклонный жим · Блок · Предплечья"},
            {"key": "lower_2", "day_num": 4, "title": "День 4: Низ B (Ягодицы & Бицепс бедра)", "sub": "Ягодичный мост · Гакк"}
        ]
    },
    {
        "id": "ppl",
        "title": "Onlyfits Push / Pull / Legs",
        "subtitle": "Классика тренажерного зала",
        "description": "Проверенное разделение по биомеханическим векторам: жимовые мышцы, тяговые мышцы и ноги.",
        "difficulty": "advance",
        "difficulty_badge": "🦅 Advance",
        "days_count": 3,
        "days_label": "3–6 дней в неделю",
        "focus": "Delts",
        "focus_label": "Грудь / Спина / Ноги",
        "image": "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main/videos/0025-a1.gif",
        "days": [
            {"key": "push_ppl", "day_num": 1, "title": "День 1: Push (Толкай)", "sub": "Грудь · Передняя дельта · Трицепс"},
            {"key": "pull_ppl", "day_num": 2, "title": "День 2: Pull (Тяни)", "sub": "Спина · Задняя дельта · Предплечья"},
            {"key": "legs_ppl", "day_num": 3, "title": "День 3: Legs (Ноги & Пресс)", "sub": "Квадрицепс · Ягодицы · Пресс"}
        ]
    },
    {
        "id": "glutes_focus",
        "title": "Onlyfits Glutes & Shape",
        "subtitle": "Акцент на ягодицы и узкую талию",
        "description": "Специализация на нижнюю часть тела с сохранением тонкой талии и красивой осанки.",
        "difficulty": "enthusiast",
        "difficulty_badge": "🐥 Enthusiast",
        "days_count": 3,
        "days_label": "3 дня в неделю",
        "focus": "Glutes",
        "focus_label": "Ягодичный фокус",
        "image": "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main/videos/0043-a1.gif",
        "days": [
            {"key": "glutes_1", "day_num": 1, "title": "День 1: Ягодицы & Бицепс бедра", "sub": "Мост · Румынская тяга"},
            {"key": "glutes_2", "day_num": 2, "title": "День 2: Верх & Осанка / Талия", "sub": "Спина · Дельты · Кор"},
            {"key": "glutes_3", "day_num": 3, "title": "День 3: Ягодицы & Квадрицепс", "sub": "Гакк-присед · Выпады"}
        ]
    },
    {
        "id": "home",
        "title": "Onlyfits Home",
        "subtitle": "Домашние тренировки с гантелями",
        "description": "Эффективная программа для дома или путешествий с минимальным инвентарем.",
        "difficulty": "beginner",
        "difficulty_badge": "🪺 Beginner",
        "days_count": 3,
        "days_label": "3 дня в неделю",
        "focus": "Balanced",
        "focus_label": "Домашний тренинг",
        "image": "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main/videos/0025-a1.gif",
        "days": [
            {"key": "home_1", "day_num": 1, "title": "День 1: Home FullBody A", "sub": "Приседания · Отжимания · Кор"},
            {"key": "home_2", "day_num": 2, "title": "День 2: Home FullBody B", "sub": "Тяга гантелей · Плечи · Пресс"},
            {"key": "home_3", "day_num": 3, "title": "День 3: Home FullBody C", "sub": "Выпады · Руки · Планка"}
        ]
    }
]


def get_user_profile_dict(cursor, user_id: str = "default", user_name: str = "Атлет") -> dict:
    try:
        cursor.execute("SELECT * FROM user_profiles WHERE user_id = ?;", (user_id,))
        row = cursor.fetchone()
        if row:
            d = dict(row)
            d["user_id"] = user_id
            try:
                g = calculate_user_gamification(cursor.connection, user_id)
                d.update(g)
            except Exception:
                pass
            return d

        # Check if other non-default users exist
        cursor.execute("SELECT COUNT(*) as c FROM user_profiles WHERE user_id != 'default';")
        other_users_count = cursor.fetchone()["c"]

        cursor.execute("SELECT * FROM user_profiles WHERE user_id = 'default';")
        default_row = cursor.fetchone()

        # If this is the FIRST telegram user and there are default workouts/profile, migrate workouts
        if other_users_count == 0 and default_row and user_id != "default":
            clean_uid = user_id.replace("tg_", "")
            cursor.execute("""
                INSERT OR REPLACE INTO user_profiles (user_id, name, gender, age, height, weight, experience_level, fitness_goal, injuries, equipment, onboarding_completed, telegram_chat_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?);
            """, (
                user_id,
                user_name if user_name != "Атлет" else (default_row["name"] or "Атлет"),
                default_row["gender"] or "male",
                default_row["age"] or 26,
                default_row["height"] or 178.0,
                default_row["weight"] or 75.0,
                default_row["experience_level"] or "beginner",
                default_row["fitness_goal"] or "hypertrophy",
                default_row["injuries"] or "",
                default_row["equipment"] or "gym",
                int(clean_uid) if clean_uid.isdigit() else None
            ))
            cursor.execute("UPDATE workouts SET user_id = ? WHERE user_id = 'default';", (user_id,))
            cursor.execute("SELECT * FROM user_profiles WHERE user_id = ?;", (user_id,))
            migrated_row = cursor.fetchone()
            if migrated_row:
                d = dict(migrated_row)
                d["user_id"] = user_id
                try:
                    g = calculate_user_gamification(cursor.connection, user_id)
                    d.update(g)
                except Exception:
                    pass
                return d

        # New user: onboarding_completed MUST ALWAYS be 0!
        clean_uid = user_id.replace("tg_", "")
        cursor.execute("""
            INSERT OR REPLACE INTO user_profiles (user_id, name, gender, age, height, weight, experience_level, fitness_goal, injuries, equipment, onboarding_completed, telegram_chat_id)
            VALUES (?, ?, 'male', 26, 178.0, 75.0, 'beginner', 'hypertrophy', '', 'gym', 0, ?);
        """, (user_id, user_name or "Атлет", int(clean_uid) if clean_uid.isdigit() else None))

        cursor.execute("SELECT * FROM user_profiles WHERE user_id = ?;", (user_id,))
        new_row = cursor.fetchone()
        if new_row:
            d = dict(new_row)
            d["user_id"] = user_id
            try:
                g = calculate_user_gamification(cursor.connection, user_id)
                d.update(g)
            except Exception:
                pass
            return d
    except Exception as e:
        print(f"Error in get_user_profile_dict: {e}")

    return {
        "user_id": user_id,
        "name": user_name or "Атлет",
        "gender": "male",
        "age": 26,
        "height": 178.0,
        "weight": 75.0,
        "experience_level": "beginner",
        "fitness_goal": "hypertrophy",
        "injuries": "",
        "equipment": "gym",
        "onboarding_completed": 0,
        "xp": 0,
        "fitpoints": 0,
        "tier": "Bronze",
        "level": 1,
        "streak_days": 0,
        "total_volume_kg": 0.0,
        "total_workouts": 0,
        "total_sets": 0,
        "personal_records_count": 0,
        "xp_current_level": 0,
        "xp_needed_for_level": 150,
        "xp_to_next_level": 150,
        "next_tier": "Silver",
        "xp_to_next_tier": 1000
    }

def enrich_exercise_item(ex, cursor, profile=None, user_id: str = "default", load_type: Optional[str] = None):
    if profile is None:
        profile = get_user_profile_dict(cursor, user_id=user_id)

    uid = profile.get("user_id") or user_id
    user_weight = float(profile.get("weight") or 80.0)
    user_goal = profile.get("fitness_goal") or "hypertrophy"
    user_level = profile.get("experience_level") or "intermediate"
    injuries = (profile.get("injuries") or "").lower()

    ex_name = ex["name"]
    cursor.execute("SELECT id FROM exercises WHERE name = ?;", (ex_name,))
    ex_row = cursor.fetchone()
    
    last_weight = 0.0
    last_reps = 0
    last_sets_summary = []
    rec_reps = ex.get("target_reps", "8–10")
    target_sets = ex.get("target_sets", 3)
    tip = ex.get("tip", "")

    actual_load_type = load_type or ex.get("load_type")

    # 1. ADAPTIVE REPS BASED ON USER GOAL (when not explicitly locked by periodization):
    if not actual_load_type:
        is_compound = any(w in ex_name.lower() for w in ["штанги", "ногами", "станов", "брусья", "присед", "подтягивания", "тяга штанги"])
        if user_goal == "strength" and is_compound:
            rec_reps = "5–7"
        elif user_goal == "fat_loss":
            rec_reps = "10–14" if is_compound else "12–15"

    # Parse target reps
    target_str = str(rec_reps).replace(" ", "")
    parts = target_str.replace("–", "-").split("-")
    try:
        target_min = int(parts[0])
        target_max = int(parts[1]) if len(parts) > 1 else target_min
    except Exception:
        target_min, target_max = 8, 10

    # 2. INJURY PREVENTION WARNINGS FROM PROFILE:
    injury_notes = []
    if "плеч" in injuries:
        if any(w in ex_name.lower() for w in ["жим", "брусья", "плеч", "дельт", "арнольд"]):
            injury_notes.append("🛡️ Профиль: берегите плечи (угол локтей 45°, нейтральный хват)")
    if "поясниц" in injuries or "спин" in injuries:
        if any(w in ex_name.lower() for w in ["станов", "наклон", "присед", "тяга штанги"]):
            injury_notes.append("🛡️ Профиль: берегите поясницу (жесткий кор, не округлять спину)")
    if "колен" in injuries:
        if any(w in ex_name.lower() for w in ["ног", "присед", "выпад", "разгибан"]):
            injury_notes.append("🛡️ Профиль: берегите колени (не блокировать сустав в замок)")
    if "локт" in injuries or "локот" in injuries:
        if any(w in ex_name.lower() for w in ["жим", "брусья"]):
            injury_notes.append("⚡ Реабилитация локтя: 1) Точечная разминка перед жимом: 2×15–20 на трицепс с канатом + 2×15 эксцентрики предплечья (2–4 кг); 2) Строго нейтральный хват (ладони друг на друга); 3) Жесткий контроль с 1-го сета разминки: мост, сведение лопаток и мертвая хватка без залома кисти!")
        elif any(w in ex_name.lower() for w in ["французск", "разгибан"]):
            injury_notes.append("🛡️ Профиль: защита локтей (не выпрямлять до щелчка, мягкие локти)")
        elif any(w in ex_name.lower() for w in ["запяст", "предплеч"]):
            injury_notes.append("🛡️ Терапия локтей: предплечья укрепляют надмыщелки и стабилизируют сустав (12–15 повт., пауза в пике)")
    if "кист" in injuries:
        if any(w in ex_name.lower() for w in ["жим", "бицепс", "французск"]):
            injury_notes.append("🛡️ Профиль: используйте нейтральный хват или бинты")

    if injury_notes:
        tip = f"{' | '.join(injury_notes)}. {tip}".strip()

    rec_weight = 20.0
    rec_note = "Начните с разминочного сета"
    progression_status = "START"
    progression_badge = "Стартовый"
    pr_weight = 0.0
    pr_e1rm = 0.0
    total_sessions = 0
    days_ago = None
    warmup_pyramid = []

    if ex_row:
        ex_id = ex_row["id"]
        # 1. All-time PR weight, Estimated 1RM, and total historical sessions
        cursor.execute("""
            SELECT MAX(s.weight) as pr_weight, 
                   MAX(s.weight * (1.0 + s.reps / 30.0)) as pr_e1rm,
                   COUNT(DISTINCT s.workout_id) as total_sessions
            FROM workout_sets s
            JOIN workouts w ON s.workout_id = w.id
            WHERE s.exercise_id = ? AND w.user_id = ? AND (s.set_type IS NULL OR s.set_type != 'warmup');
        """, (ex_id, uid))
        pr_row = cursor.fetchone()
        if pr_row:
            pr_weight = float(pr_row["pr_weight"] or 0.0)
            pr_e1rm = round(float(pr_row["pr_e1rm"] or 0.0), 1)
            total_sessions = int(pr_row["total_sessions"] or 0)

        # 2. Days elapsed since last session of this exercise
        cursor.execute("""
            SELECT w.start_time 
            FROM workouts w 
            JOIN workout_sets s ON s.workout_id = w.id
            WHERE s.exercise_id = ? AND w.user_id = ?
            ORDER BY w.id DESC LIMIT 1;
        """, (ex_id, uid))
        last_w_row = cursor.fetchone()
        if last_w_row and last_w_row["start_time"]:
            try:
                from datetime import datetime, timezone
                raw_time = last_w_row["start_time"].replace('Z', '+00:00')
                if '+' in raw_time or '-' in raw_time[10:]:
                    last_dt = datetime.fromisoformat(raw_time)
                else:
                    last_dt = datetime.fromisoformat(raw_time).replace(tzinfo=timezone.utc)
                now_dt = datetime.now(timezone.utc)
                days_ago = max(0, (now_dt - last_dt).days)
            except Exception:
                days_ago = None

        # 3. Retrieve sets for progression analysis
        # Prioritize completed workouts (w.end_time IS NOT NULL) so in-progress warmups don't distort baseline
        cursor.execute("""
            SELECT s.weight, s.reps, s.workout_id, COALESCE(s.set_type, 'normal') as set_type, s.created_at 
            FROM workout_sets s
            JOIN workouts w ON s.workout_id = w.id
            WHERE s.exercise_id = ? AND w.user_id = ? AND w.end_time IS NOT NULL
            ORDER BY w.id DESC, s.set_number ASC;
        """, (ex_id, uid))
        sets = cursor.fetchall()
        if not sets:
            # Fallback to any workouts if no completed ones exist yet
            cursor.execute("""
                SELECT s.weight, s.reps, s.workout_id, COALESCE(s.set_type, 'normal') as set_type, s.created_at 
                FROM workout_sets s
                JOIN workouts w ON s.workout_id = w.id
                WHERE s.exercise_id = ? AND w.user_id = ?
                ORDER BY w.id DESC, s.set_number ASC;
            """, (ex_id, uid))
            sets = cursor.fetchall()

        if sets:
            last_wid = sets[0]["workout_id"]
            recent_sets = [s for s in sets if s["workout_id"] == last_wid]
            
            def format_set_badge(s):
                st = s["set_type"] or "normal"
                w_str = f"{s['weight']} кг × {s['reps']}"
                if st == "warmup":
                    return f"W: {w_str}"
                elif st == "drop":
                    return f"D: {w_str}"
                elif st == "failure":
                    return f"F: {w_str}"
                return w_str

            last_sets_summary = [format_set_badge(s) for s in recent_sets]
            
            # Use working sets for progression (strictly exclude warmups)
            working_sets = [s for s in recent_sets if s["set_type"] != "warmup"]
            eval_sets = working_sets
            if not eval_sets:
                # If latest workout had only warmups, search for previous workout with working sets
                other_sets = [s for s in sets if s["set_type"] != "warmup"]
                if other_sets:
                    old_wid = other_sets[0]["workout_id"]
                    eval_sets = [s for s in other_sets if s["workout_id"] == old_wid]

        if sets and eval_sets:
            max_w = max(s["weight"] for s in eval_sets)
            avg_reps = sum(s["reps"] for s in eval_sets) / len(eval_sets)
            last_weight = max_w

            # 4. PROGRESSIVE OVERLOAD ADAPTED TO EXPERIENCE LEVEL:
            if user_level == "beginner":
                step = 2.5 if max_w >= 50 else 1.25 if max_w >= 10 else 1.0
            elif user_level == "advanced":
                step = 2.5 if max_w >= 90 else 1.25 if max_w >= 20 else 1.0
            else: # intermediate
                step = 5.0 if max_w >= 80 else 2.5 if max_w >= 20 else 1.0

            # Plateau detection across last 3 distinct workouts
            cursor.execute("""
                SELECT w.id as wid, MAX(s.weight) as max_w, AVG(s.reps) as avg_r
                FROM workout_sets s
                JOIN workouts w ON s.workout_id = w.id
                WHERE s.exercise_id = ? AND w.user_id = ? AND (s.set_type IS NULL OR s.set_type != 'warmup')
                GROUP BY w.id
                ORDER BY w.id DESC LIMIT 3;
            """, (ex_id, uid))
            recent_sessions = cursor.fetchall()

            is_plateau = len(recent_sessions) >= 3 and len(set(r["max_w"] for r in recent_sessions)) == 1

            is_bodyweight = any(w in ex_name.lower() for w in ["брусь", "подтягиван", "турник", "висе", "отжимания"])
            if is_bodyweight and max_w == 0.0:
                rec_weight = 0.0
                if avg_reps >= target_max:
                    progression_status = "MAINTAIN"
                    progression_badge = "Свой вес (закрыт) 🎯"
                    rec_note = f"🎯 Свой вес (0 кг) закрыт ({round(avg_reps, 1)} повт. из {target_max})! Закрепляйте свой вес или при желании добавьте +1.25–2.5 кг."
                elif avg_reps >= target_min:
                    progression_status = "MAINTAIN"
                    progression_badge = "Свой вес"
                    rec_note = f"💪 Свой вес: {round(avg_reps, 1)} повт. Закрепляем до {target_max} повторений."
                else:
                    progression_status = "STABILIZE"
                    progression_badge = "Свой вес"
                    rec_note = f"🛡️ Свой вес: {round(avg_reps, 1)} повт. Работаем над чистой амплитудой."
            elif avg_reps >= target_max:
                rec_weight = round(max_w + step, 1)
                progression_status = "INCREASE"
                progression_badge = f"+{step} кг Прогрессия"
                rec_note = f"🚀 Прогрессия веса! Прошлый вес {max_w} кг закрыт ({round(avg_reps, 1)} повт.). Новый целевой вес: {rec_weight} кг."
            elif avg_reps >= target_min:
                rec_weight = max_w
                progression_status = "MAINTAIN"
                progression_badge = "Закрепление"
                rec_note = f"🎯 Закрепление: держим {max_w} кг ({round(avg_reps, 1)} повт.). Цель — закрыть {target_max} во всех сетах."
            else:
                rec_weight = max_w
                progression_status = "STABILIZE"
                progression_badge = "Стабилизация"
                rec_note = f"🛡️ Стабилизация: повторяем {max_w} кг с чистой техникой и контролем."

            # Contextual Recovery & Detraining intelligence
            if days_ago is not None:
                if days_ago >= 12:
                    rec_weight = max(10.0, round(rec_weight * 0.88 / 2.5) * 2.5)
                    rec_note = f"⚠️ Перерыв {days_ago} дн. Мышцы и связки адаптировались к отдыху. Рекомендуется комфортный вес {rec_weight} кг (-12%) во избежание микронадрывов."
                elif 2 <= days_ago <= 4:
                    rec_note += f" ⚡ Идеальное окно суперкомпенсации ({days_ago} дн. отдыха)."

            if is_plateau and progression_status != "INCREASE":
                rec_note += " 💡 Плато 3 сессии: используйте дроп-сет в финале или измените темп (3 сек опускание)."
        else:
            # 5. INITIAL WEIGHT CALCULATED FROM USER BODYWEIGHT:
            is_female = profile.get("gender") == "female"
            mult = 0.6 if is_female else 1.0
            name_low = ex_name.lower()
            if any(w in name_low for w in ["подтягиван", "брусь", "гиперэкстенз", "подъем ног", "скручиван"]):
                rec_weight = 0.0
                rec_note = f"Свой вес ({user_weight} кг)"
            elif "ногами" in name_low:
                rec_weight = round(user_weight * 1.1 * mult, 1)
                rec_note = f"Расчет от веса тела ({user_weight} кг): {rec_weight} кг"
            elif any(w in name_low for w in ["приседания со штангой", "гакк"]):
                rec_weight = round(user_weight * 0.6 * mult, 1)
                rec_note = f"Расчет от веса тела ({user_weight} кг): {rec_weight} кг"
            elif any(w in name_low for w in ["мостик", "румынск"]):
                rec_weight = round(user_weight * 0.55 * mult, 1)
                rec_note = f"Расчет от веса тела ({user_weight} кг): {rec_weight} кг"
            elif any(w in name_low for w in ["штанги лежа", "штанги на наклонной"]):
                rec_weight = round(user_weight * 0.5 * mult, 1)
                rec_note = f"Расчет от веса тела ({user_weight} кг): {rec_weight} кг"
            elif any(w in name_low for w in ["армейский", "штанги в наклоне"]):
                rec_weight = round(user_weight * 0.42 * mult, 1)
                rec_note = f"Расчет от веса тела ({user_weight} кг): {rec_weight} кг"
            elif any(w in name_low for w in ["запяст", "предплеч"]):
                rec_weight = round(max(4.0, user_weight * 0.08 * mult), 1)
                rec_note = f"Гантели для предплечий ({user_weight} кг): по ~{rec_weight} кг"
            elif any(w in name_low for w in ["плечи", "арнольд"]) and "гантел" in name_low:
                rec_weight = round(user_weight * 0.16 * mult, 1)
                rec_note = f"Расчет от веса тела ({user_weight} кг): гантели по {rec_weight} кг"
            elif "кроссовер" in name_low:
                rec_weight = round(user_weight * 0.15 * mult, 1)
                rec_note = f"Блоки кроссовера ({user_weight} кг): по ~{rec_weight} кг"
            elif "гантел" in name_low:
                rec_weight = round(user_weight * 0.18 * mult, 1)
                rec_note = f"Расчет от веса тела ({user_weight} кг): гантели по {rec_weight} кг"
            elif "пуловер" in name_low:
                rec_weight = round(user_weight * 0.35 * mult, 1)
                rec_note = f"Тренажер пуловер ({user_weight} кг): ~{rec_weight} кг"
            elif "блок" in name_low or "тяга" in name_low:
                rec_weight = round(user_weight * 0.45 * mult, 1)
                rec_note = f"Расчет от веса тела ({user_weight} кг): ~{rec_weight} кг"
            else:
                rec_weight = round(user_weight * 0.25 * mult, 1)
                rec_note = f"Стартовый вес от веса тела: {rec_weight} кг"
    else:
        rec_weight = round(user_weight * 0.25, 1)

    # 5.5 Periodization load adjustment (when explicit load_type is provided: light, medium, heavy)
    if actual_load_type == "light":
        if rec_weight >= 20.0:
            rec_weight = round((rec_weight * 0.80) / 2.5) * 2.5
        elif rec_weight > 0.0:
            rec_weight = max(1.0, round((rec_weight * 0.80) / 1.0) * 1.0)
        progression_status = "PERIODIZATION_LIGHT"
        progression_badge = "🟢 Нед. 1: Лёгкая"
        rec_note = f"🟢 Лёгкая неделя (Втягивание & Памп): комфортный вес {rec_weight} кг (~65% 1RM), {rec_reps} повт., запас RIR 3–4. Фокус на темп и разгрузку суставов."
    elif actual_load_type == "heavy":
        if rec_weight >= 40.0:
            rec_weight = round((rec_weight * 1.06) / 2.5) * 2.5
        elif rec_weight >= 10.0:
            rec_weight = round((rec_weight * 1.06) / 1.25) * 1.25
        progression_status = "PERIODIZATION_HEAVY"
        progression_badge = "🔴 Нед. 3: Тяжёлая"
        rec_note = f"🔴 Тяжёлая неделя (Пиковая сила): околомаксимальный вес {rec_weight} кг (~85% 1RM), {rec_reps} повт., запас RIR 0–1. Фокус на силу и предельное напряжение."
    elif actual_load_type == "medium":
        progression_status = "PERIODIZATION_MEDIUM"
        progression_badge = "🟡 Нед. 2: Средняя"
        rec_note = f"🟡 Средняя неделя (Рабочий объём): гипертрофийный вес {rec_weight} кг (~75% 1RM), {rec_reps} повт., запас RIR 2. Базовый гипертрофийный объём."

    # 6. Scientific Warmup Pyramid Protocol (Brzycki / Poliquin method & Elbow Rehabilitation)
    is_elbow_press = (
        ("локт" in injuries or "локот" in injuries) and any(w in ex_name.lower() for w in ["жим", "грудь"])
    ) or ("нейтральн" in ex_name.lower() and "жим" in ex_name.lower()) or ("хаммер" in ex_name.lower())
    if is_elbow_press:
        warmup_pyramid = [
            {"code": "P1", "weight": 5.0, "reps": 20, "stage": "🔥 Преактивация: разгибания на блоке с канатом", "target": "Разогрев сухожилия трицепса, стимуляция синовиальной жидкости"},
            {"code": "P2", "weight": 3.0, "reps": 15, "stage": "🔥 Эксцентрика предплечья (гантель 2–4 кг, опускание 3 сек)", "target": "Включение стабилизаторов кисти до рабочего веса"},
            {"code": "W1", "weight": max(6.0, round((rec_weight * 0.4) / 2.0) * 2.0), "reps": 10, "stage": "Нейтральный жим (разминка)", "target": "Контроль «моста», сведение лопаток и мертвая хватка"},
            {"code": "W2", "weight": max(10.0, round((rec_weight * 0.7) / 2.0) * 2.0), "reps": 5, "stage": "Подводящий к рабочему весу", "target": "Подготовка ЦНС к рабочему сету"}
        ]
    elif rec_weight >= 25.0:
        warmup_pyramid = [
            {"code": "W1", "weight": max(15.0, round((rec_weight * 0.4) / 2.5) * 2.5), "reps": 10, "stage": "Суставная разминка"},
            {"code": "W2", "weight": max(20.0, round((rec_weight * 0.6) / 2.5) * 2.5), "reps": 5, "stage": "Нейромышечная активация"},
            {"code": "W3", "weight": max(22.5, round((rec_weight * 0.8) / 2.5) * 2.5), "reps": 2, "stage": "Подводящий темповый"}
        ]
    elif rec_weight >= 12.0:
        warmup_pyramid = [
            {"code": "W1", "weight": max(6.0, round((rec_weight * 0.5) / 1.0) * 1.0), "reps": 10, "stage": "Легкая разминка"},
            {"code": "W2", "weight": max(8.0, round((rec_weight * 0.75) / 1.0) * 1.0), "reps": 5, "stage": "Подводящий сет"}
        ]

    estimated_1rm = round(rec_weight * (1.0 + (target_max / 30.0)), 1) if rec_weight > 0 else 0.0

    guide_info = GUIDES_CACHE.get(ex_name, {})
    raw_img = guide_info.get("local_video") or guide_info.get("remote_video") or ""
    image_url = f"{raw_img}?v=76" if raw_img and raw_img.startswith("/static/videos/") else raw_img
    primary_muscle = guide_info.get("primary_muscle") or ""

    return {
        "name": ex_name,
        "target_sets": target_sets,
        "target_reps": rec_reps,
        "tip": tip,
        "alternatives": ex.get("alternatives", []),
        "last_weight": last_weight,
        "last_sets_summary": last_sets_summary,
        "recommended_weight": rec_weight,
        "progression_status": progression_status,
        "progression_badge": progression_badge,
        "recommendation_note": rec_note,
        "pr_weight": pr_weight,
        "pr_e1rm": pr_e1rm,
        "estimated_1rm": estimated_1rm,
        "total_sessions": total_sessions,
        "days_ago": days_ago,
        "warmup_pyramid": warmup_pyramid,
        "image_url": image_url,
        "primary_muscle": primary_muscle
    }

def enrich_single_plan(plan_template, cursor, profile=None, user_id: str = "default"):
    if profile is None:
        profile = get_user_profile_dict(cursor, user_id=user_id)

    plan_load_type = plan_template.get("load_type")
    enriched_exercises = []
    for ex in plan_template["exercises"]:
        enriched_exercises.append(enrich_exercise_item(ex, cursor, profile=profile, user_id=user_id, load_type=plan_load_type))

    return {
        "key": plan_template.get("key"),
        "program_id": plan_template.get("program_id", "ppl"),
        "program_title": plan_template.get("program_title", "Onlyfits PPL"),
        "difficulty": plan_template.get("difficulty", "intermediate"),
        "difficulty_badge": plan_template.get("difficulty_badge", "🐣 Intermediate"),
        "day_num": plan_template.get("day_num", 1),
        "type": plan_template["type"],
        "variant": plan_template.get("variant", "a"),
        "variant_title": plan_template.get("variant_title", ""),
        "periodization_week": plan_template.get("periodization_week"),
        "load_type": plan_template.get("load_type"),
        "periodization_badge": plan_template.get("periodization_badge", ""),
        "title": plan_template["title"],
        "focus": plan_template["focus"],
        "user_profile": profile,
        "exercises": enriched_exercises
    }

# --- WORKOUTS ENDPOINTS ---

@app.get("/api/workouts/active", response_model=Optional[WorkoutDetailResponse])
def get_active_workout(
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT id, title, start_time, end_time, notes 
            FROM workouts 
            WHERE user_id = ? AND end_time IS NULL 
            ORDER BY id DESC LIMIT 1;
        """, (user_id,))
        w_row = cursor.fetchone()
        if not w_row:
            return None
        
        w_id = w_row["id"]
        cursor.execute("""
            SELECT s.id, s.workout_id, s.exercise_id, e.name as exercise_name,
                   s.set_number, COALESCE(s.set_type, 'normal') as set_type, s.weight, s.reps, s.created_at
            FROM workout_sets s
            JOIN exercises e ON s.exercise_id = e.id
            WHERE s.workout_id = ?
            ORDER BY s.id ASC;
        """, (w_id,))
        sets = [dict(s) for s in cursor.fetchall()]

        notes_str = w_row["notes"] or ""
        day_type = None
        variant = "a"
        planned_exercises = None
        
        day_key = None
        if "day_key:" in notes_str:
            try:
                day_key = notes_str.split("day_key:")[1].split("|")[0].strip()
            except Exception:
                pass
        
        if "day_type:" in notes_str:
            try:
                day_type = notes_str.split("day_type:")[1].split("|")[0].strip()
            except Exception:
                pass
        elif "push" in w_row["title"].lower():
            day_type = "push"
        elif "pull" in w_row["title"].lower():
            day_type = "pull"
        elif "legs" in w_row["title"].lower() or "ноги" in w_row["title"].lower():
            day_type = "legs"

        if "variant:b" in notes_str or "вариант б" in w_row["title"].lower():
            variant = "b"
        elif "variant:c" in notes_str or "вариант в" in w_row["title"].lower() or "вариант c" in w_row["title"].lower():
            variant = "c"

        week = 1
        for part in notes_str.split("|"):
            if part.startswith("week:"):
                try:
                    week = int(part.split(":")[1])
                except Exception:
                    week = 1
        if "неделя 2" in w_row["title"].lower():
            week = 2
        elif "неделя 3" in w_row["title"].lower():
            week = 3
        elif "неделя 1" in w_row["title"].lower():
            week = 1

        target_template = None
        if day_key and day_key in PPL_PROGRAMS:
            target_template = PPL_PROGRAMS[day_key]
            day_type = target_template.get("type", day_type)
        elif day_type:
            if variant == "c":
                prog_key = f"{day_type}_c_{week}"
            else:
                prog_key = f"{day_type}_{variant}"
            target_template = PPL_PROGRAMS.get(prog_key) or PPL_PROGRAMS.get(f"{day_type}_a")

        if target_template:
            template_copy = copy.deepcopy(target_template)
            for part in notes_str.split("|"):
                if part.startswith("swap:"):
                    swap_content = part[5:]
                    if "->" in swap_content:
                        old_name, new_name = swap_content.split("->", 1)
                        for ex in template_copy["exercises"]:
                            if ex["name"].strip().lower() == old_name.strip().lower():
                                ex["name"] = new_name.strip()
                                ex["tip"] = f"Замена на альтернативу: {new_name.strip()}"
            profile = get_user_profile_dict(cursor, user_id=user_id, user_name=user_name)
            planned_exercises = enrich_single_plan(template_copy, cursor, profile=profile, user_id=user_id)["exercises"]

        # Auto-migrate any pullover in planned exercises if present
        if planned_exercises:
            for p_ex in planned_exercises:
                if "пуловер" in p_ex.get("name", "").lower():
                    p_ex["name"] = "Пуловер в тренажере"
                    p_ex["tip"] = "Упритесь локтями в подушки, плавно опускайте рычаг вниз усилием широчайших"

        for s in sets:
            if "пуловер с гантелью" in s.get("exercise_name", "").lower():
                s["exercise_name"] = "Пуловер в тренажере"

        try:
            cursor.execute("UPDATE workout_sets SET exercise_name = 'Пуловер в тренажере' WHERE workout_id = ? AND exercise_name LIKE '%пуловер с гантелью%';", (w_row["id"],))
            cursor.execute("UPDATE workouts SET notes = REPLACE(notes, 'Пуловер с гантелью на скамье', 'Пуловер в тренажере') WHERE id = ?;", (w_row["id"],))
        except Exception:
            pass

        start_time_val = w_row["start_time"]
        if start_time_val and not start_time_val.endswith("Z"):
            start_time_val = start_time_val.replace(" ", "T") + "Z"

        return {
            "id": w_row["id"],
            "title": w_row["title"],
            "start_time": start_time_val,
            "end_time": w_row["end_time"],
            "notes": w_row["notes"] or "",
            "is_active": True,
            "day_type": day_type,
            "planned_exercises": planned_exercises,
            "sets": sets
        }

@app.post("/api/workouts/start", response_model=WorkoutDetailResponse)
def start_workout(
    payload: WorkoutStart,
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    with get_db() as conn:
        cursor = conn.cursor()
        # Check if active already exists for this user
        cursor.execute("SELECT id FROM workouts WHERE user_id = ? AND end_time IS NULL ORDER BY id DESC LIMIT 1;", (user_id,))
        active = cursor.fetchone()
        if active:
            # Return currently active workout instead of creating orphan duplicate
            return get_active_workout(user_id=user_id, user_name=user_name)

        now_str = datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
        cursor.execute(
            "INSERT INTO workouts (user_id, title, start_time, notes) VALUES (?, ?, ?, ?);",
            (user_id, payload.title or "Силовая тренировка", now_str, payload.notes or "")
        )
    return get_active_workout(user_id=user_id, user_name=user_name)

def send_telegram_workout_summary(cursor, workout_id: int, chat_id: Optional[int] = None, gamification_info: Optional[dict] = None):
    """Sends a rich summary of the completed workout with volume, PRs, and tip to the user's Telegram."""
    try:
        base_dir = os.path.dirname(os.path.abspath(__file__))
        token_file = os.path.join(base_dir, "bot_token.txt")
        if not os.path.exists(token_file):
            return
        with open(token_file, "r", encoding="utf-8") as f:
            bot_token = f.read().strip()
        if not bot_token:
            return

        # Fetch workout details
        cursor.execute("SELECT id, user_id, title, start_time, end_time, notes FROM workouts WHERE id = ?;", (workout_id,))
        w_row = cursor.fetchone()
        if not w_row:
            return

        w_user_id = str(w_row["user_id"] or "default")

        # Determine target chat ID
        target_chat_id = chat_id
        if not target_chat_id:
            if w_user_id.isdigit():
                target_chat_id = int(w_user_id)
            elif w_user_id.startswith("tg_") and w_user_id[3:].isdigit():
                target_chat_id = int(w_user_id[3:])
            else:
                cursor.execute("SELECT telegram_chat_id FROM user_profiles WHERE user_id = ?;", (w_user_id,))
                p_row = cursor.fetchone()
                if p_row and p_row["telegram_chat_id"]:
                    target_chat_id = p_row["telegram_chat_id"]

        if not target_chat_id:
            chat_id_file = os.path.join(base_dir, "telegram_chat_id.txt")
            if os.path.exists(chat_id_file):
                with open(chat_id_file, "r", encoding="utf-8") as f:
                    val = f.read().strip()
                    if val.isdigit():
                        target_chat_id = int(val)

        if not target_chat_id:
            try:
                import urllib.request
                with urllib.request.urlopen(f"https://api.telegram.org/bot{bot_token}/getUpdates", timeout=4) as r:
                    upd_data = json.loads(r.read().decode())
                    results = upd_data.get("result", [])
                    if results:
                        last_msg = results[-1].get("message", {})
                        if last_msg.get("chat", {}).get("id"):
                            target_chat_id = last_msg["chat"]["id"]
            except Exception:
                pass

        if not target_chat_id:
            print("⚠️ [Telegram Report] Не найден chat_id для отправки отчета")
            return

        w_title = w_row["title"] or "Силовая тренировка"
        start_time = w_row["start_time"]
        end_time = w_row["end_time"] or datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        duration_mins = 45
        try:
            st = datetime.strptime(start_time, "%Y-%m-%d %H:%M:%S")
            et = datetime.strptime(end_time, "%Y-%m-%d %H:%M:%S")
            duration_mins = max(1, int((et - st).total_seconds() / 60))
        except Exception:
            pass

        # Fetch all sets
        cursor.execute("""
            SELECT s.id, s.exercise_id, e.name as ex_name, s.weight, s.reps, COALESCE(s.set_type, 'normal') as set_type
            FROM workout_sets s
            JOIN exercises e ON s.exercise_id = e.id
            WHERE s.workout_id = ?
            ORDER BY s.id ASC;
        """, (workout_id,))
        all_sets = cursor.fetchall()
        if not all_sets:
            return

        # Group by exercise
        exercises_map = {}
        for s in all_sets:
            ex_name = s["ex_name"]
            if ex_name not in exercises_map:
                exercises_map[ex_name] = []
            exercises_map[ex_name].append(s)

        working_sets = [s for s in all_sets if s["set_type"] != 'warmup']
        warmup_sets = [s for s in all_sets if s["set_type"] == 'warmup']
        drop_sets = [s for s in all_sets if s["set_type"] == 'drop']
        failure_sets = [s for s in all_sets if s["set_type"] == 'failure']
        total_tonnage = sum(s["weight"] * s["reps"] for s in all_sets)

        # Detect PRs for this user
        records = []
        for ex_name, s_list in exercises_map.items():
            working = [s for s in s_list if s["set_type"] != 'warmup']
            if not working:
                continue
            ex_id = working[0]["exercise_id"]
            curr_max_w = max(s["weight"] for s in working)
            curr_max_1rm = max(s["weight"] * (1.0 + s["reps"] / 30.0) for s in working)

            cursor.execute("""
                SELECT MAX(s.weight) as prev_max_w, MAX(s.weight * (1.0 + s.reps / 30.0)) as prev_max_1rm
                FROM workout_sets s
                JOIN workouts w ON s.workout_id = w.id
                WHERE s.exercise_id = ? AND s.workout_id != ? AND w.user_id = ? AND w.end_time IS NOT NULL AND s.set_type != 'warmup';
            """, (ex_id, workout_id, w_user_id))
            prev = cursor.fetchone()
            prev_max_w = prev["prev_max_w"] if prev and prev["prev_max_w"] is not None else 0
            prev_max_1rm = prev["prev_max_1rm"] if prev and prev["prev_max_1rm"] is not None else 0

            if prev_max_w > 0 and curr_max_w > prev_max_w:
                diff = curr_max_w - prev_max_w
                records.append(f"🏆 *{ex_name}*: рабочий вес *{curr_max_w:.1f} кг* (+{diff:.1f} кг к рекорду!)")
            elif prev_max_1rm > 0 and curr_max_1rm > prev_max_1rm + 1.5:
                records.append(f"🔥 *{ex_name}*: расчетный 1ПМ *{curr_max_1rm:.1f} кг* (новый пик силы!)")

        # Date formatting in Russian
        months = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]
        try:
            dt = datetime.strptime(end_time, "%Y-%m-%d %H:%M:%S")
            date_text = f"{dt.day} {months[dt.month - 1]}, {dt.strftime('%H:%M')}"
        except Exception:
            date_text = end_time

        tonnage_str = f"{int(total_tonnage):,}".replace(",", " ")

        lines = [
            "💪 *ТРЕНИРОВКА ЗАВЕРШЕНА!*",
            "━━━━━━━━━━━━━━━━━━━━",
            f"🎯 *{w_title}*",
            f"📅 *{date_text}*  •  ⏱ *{duration_mins} мин*",
            f"🏋️‍♂️ Поднятый тоннаж: *{tonnage_str} кг*",
            f"🔢 Выполнено подходов: *{len(all_sets)}* (рабочих: {len(working_sets)})",
        ]

        if warmup_sets or drop_sets or failure_sets:
            spec = []
            if warmup_sets: spec.append(f"{len(warmup_sets)} разм.")
            if drop_sets: spec.append(f"{len(drop_sets)} дроп.")
            if failure_sets: spec.append(f"{len(failure_sets)} отказ")
            lines.append(f"🏷️ _Спец-сеты: {', '.join(spec)}_")

        lines.append("")
        lines.append("📋 *Выполненные упражнения:*")
        for ex_name, s_list in exercises_map.items():
            best_s = max(s_list, key=lambda x: x["weight"])
            lines.append(f"• *{ex_name}*: {len(s_list)} подход. (макс. *{best_s['weight']} кг* × {best_s['reps']})")

        if records:
            lines.append("")
            lines.append("🎉 *ЛИЧНЫЕ РЕКОРДЫ (PR):*")
            for r in records:
                lines.append(r)

        if gamification_info:
            lines.append("")
            lines.append("⚡ *НАГРАДЫ И ПРОГРЕСС:*")
            xp_e = gamification_info.get("xp_earned", 0)
            fp_e = gamification_info.get("fitpoints_earned", 0)
            t_val = gamification_info.get("tier", "Bronze")
            l_val = gamification_info.get("level", 1)
            total_xp = gamification_info.get("xp", 0)
            lines.append(f"• Начислено: *+{xp_e} XP*  |  *+{fp_e} FitPoints*")
            lines.append(f"• Ранг: *{t_val}* • Уровень *{l_val}* (Всего: *{total_xp}* XP)")

        # Smart recovery tip
        title_lower = w_title.lower()
        if "push" in title_lower or "грудь" in title_lower or "жим" in title_lower:
            tip = "Грудные мышцы и трицепсы получили отличный стимул. Обеспечьте 25–35г белка и дайте плечевому поясу 48 часов отдыха."
        elif "pull" in title_lower or "спина" in title_lower or "тяга" in title_lower:
            tip = "Широчайшие и бицепсы качественно отработали. Растяжка спины и хороший 8-часовой сон ускорят анаболический отклик."
        elif "legs" in title_lower or "ноги" in title_lower or "присед" in title_lower:
            tip = "День ног дал максимальный выброс гормонов! Пейте больше воды, чтобы снизить крепатуру завтра."
        else:
            tip = "Отличная силовая сессия! Мышцы растут во время отдыха и сна. Закройте белковое окно и восстанавливайтесь."

        lines.append("")
        lines.append(f"💡 *Совет тренера:* {tip}")
        lines.append("━━━━━━━━━━━━━━━━━━━━")

        msg_text = "\n".join(lines)

        webapp_url = os.environ.get("RENDER_EXTERNAL_URL") or os.environ.get("WEBAPP_URL") or "https://feed-condense-afloat.ngrok-free.dev"
        url_file = os.path.join(base_dir, "current_tunnel_url.txt")
        if not os.environ.get("RENDER_EXTERNAL_URL") and os.path.exists(url_file):
            with open(url_file, "r", encoding="utf-8") as f:
                u = f.read().strip()
                if u.startswith("http"):
                    webapp_url = u

        import urllib.request
        pwa_url = f"{webapp_url.rstrip('/')}/?auth={make_session_token_for_chat(target_chat_id)}"
        send_payload = json.dumps({
            "chat_id": target_chat_id,
            "text": msg_text,
            "parse_mode": "Markdown",
            "reply_markup": {
                "inline_keyboard": [
                    [
                        {"text": "📊 В Telegram Mini App", "web_app": {"url": webapp_url}},
                        {"text": "🌐 В браузере (PWA)", "url": pwa_url}
                    ]
                ]
            }
        }).encode("utf-8")

        req = urllib.request.Request(
            f"https://api.telegram.org/bot{bot_token}/sendMessage",
            data=send_payload,
            headers={"Content-Type": "application/json"}
        )
        with urllib.request.urlopen(req, timeout=8) as r:
            pass
        print(f"✅ [Telegram Report] Отчет о тренировке успешно отправлен в chat {target_chat_id}!")
    except Exception as e:
        print(f"⚠️ [Telegram Report] Ошибка отправки отчета: {e}")

@app.post("/api/workouts/{workout_id}/finish", response_model=WorkoutSummaryResponse)
def finish_workout(
    workout_id: int,
    payload: WorkoutFinish,
    user_id: str = Depends(get_current_user_id)
):
    with get_db() as conn:
        cursor = conn.cursor()
        ensure_workout_owner(cursor, workout_id, user_id)
        cursor.execute("SELECT id, user_id, title, start_time, notes FROM workouts WHERE id = ?;", (workout_id,))
        row = cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Тренировка не найдена")

        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        new_notes = payload.notes if payload.notes is not None else row["notes"]
        cursor.execute(
            "UPDATE workouts SET end_time = ?, notes = ? WHERE id = ?;",
            (now_str, new_notes, workout_id)
        )

        # If payload.sets is provided, ensure all sets are safely saved into workout_sets
        if payload.sets and len(payload.sets) > 0:
            cursor.execute("SELECT COUNT(*) FROM workout_sets WHERE workout_id = ?;", (workout_id,))
            current_count = cursor.fetchone()[0]
            if current_count == 0 or current_count < len(payload.sets):
                if current_count > 0:
                    cursor.execute("DELETE FROM workout_sets WHERE workout_id = ?;", (workout_id,))
                cursor.execute("SELECT id, name FROM exercises;")
                ex_map = {r["name"].lower(): r["id"] for r in cursor.fetchall()}
                set_num = 1
                for s in payload.sets:
                    s_dict = s if isinstance(s, dict) else (s.dict() if hasattr(s, "dict") else dict(s))
                    ex_name = str(s_dict.get("exercise_name") or s_dict.get("name") or "Упражнение").strip()
                    ex_id = s_dict.get("exercise_id") or ex_map.get(ex_name.lower())
                    if not ex_id:
                        cursor.execute("INSERT OR IGNORE INTO exercises (name, category) VALUES (?, ?);", (ex_name, "Базовые"))
                        cursor.execute("SELECT id FROM exercises WHERE name = ?;", (ex_name,))
                        ex_row = cursor.fetchone()
                        ex_id = ex_row["id"] if ex_row else 1
                        ex_map[ex_name.lower()] = ex_id

                    w_val = float(s_dict.get("weight") or 0.0)
                    r_val = int(s_dict.get("reps") or 0)
                    st_val = str(s_dict.get("set_type") or "normal")
                    sn_val = s_dict.get("set_number") or set_num
                    created_time = str(s_dict.get("created_at") or row["start_time"] or now_str)
                    cursor.execute("""
                        INSERT INTO workout_sets (workout_id, exercise_id, set_number, set_type, weight, reps, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?);
                    """, (workout_id, ex_id, sn_val, st_val, w_val, r_val, created_time))
                    set_num += 1

        cursor.execute("""
            SELECT COUNT(*) as total_sets, COALESCE(SUM(weight * reps), 0) as total_volume
            FROM workout_sets WHERE workout_id = ?;
        """, (workout_id,))
        stats = cursor.fetchone()

        target_uid = row["user_id"] or user_id

        # Compute personal records broken in this workout
        cursor.execute("""
            SELECT s.exercise_id, e.name as ex_name, s.weight, s.reps
            FROM workout_sets s
            JOIN exercises e ON s.exercise_id = e.id
            WHERE s.workout_id = ?
            ORDER BY s.id ASC;
        """, (workout_id,))
        current_sets = cursor.fetchall()
        new_prs = []
        seen_ex = set()
        for s in current_sets:
            ex_id = s["exercise_id"]
            ex_name = s["ex_name"]
            w = float(s["weight"] or 0)
            if w > 0 and ex_id not in seen_ex:
                cursor.execute("""
                    SELECT MAX(ws.weight) as prev_max
                    FROM workout_sets ws
                    JOIN workouts w ON ws.workout_id = w.id
                    WHERE ws.exercise_id = ? AND w.user_id = ? AND ws.workout_id != ?;
                """, (ex_id, target_uid, workout_id))
                p_row = cursor.fetchone()
                prev_max = float(p_row["prev_max"] or 0) if (p_row and p_row["prev_max"] is not None) else 0.0

                curr_max = max(float(x["weight"] or 0) for x in current_sets if x["exercise_id"] == ex_id)
                if curr_max > prev_max:
                    seen_ex.add(ex_id)
                    new_prs.append({
                        "exercise_id": ex_id,
                        "exercise_name": ex_name,
                        "weight": curr_max,
                        "previous_weight": prev_max,
                        "delta": round(curr_max - prev_max, 1)
                    })

        session_sets = stats["total_sets"]
        session_volume = float(stats["total_volume"])
        xp_earned = 100 + (session_sets * 10) + int(session_volume * 0.015) + (len(new_prs) * 25)
        fitpoints_earned = 50 + int(session_volume * 0.005) + (len(new_prs) * 10)

        # Recalculate user gamification stats
        user_gamification = calculate_user_gamification(conn, target_uid)

        gamification_payload = {
            "xp_earned": xp_earned,
            "fitpoints_earned": fitpoints_earned,
            "xp": user_gamification["xp"],
            "fitpoints": user_gamification["fitpoints"],
            "level": user_gamification["level"],
            "tier": user_gamification["tier"]
        }

        # Send Telegram Summary Report
        send_telegram_workout_summary(cursor, workout_id, payload.telegram_chat_id, gamification_info=gamification_payload)

        # Persist telegram_chat_id if provided
        if payload.telegram_chat_id and target_uid:
            try:
                base_dir = os.path.dirname(os.path.abspath(__file__))
                with open(os.path.join(base_dir, "telegram_chat_id.txt"), "w", encoding="utf-8") as f:
                    f.write(str(payload.telegram_chat_id))
                cursor.execute("UPDATE user_profiles SET telegram_chat_id = ? WHERE user_id = ?;", (payload.telegram_chat_id, target_uid))
            except Exception:
                pass

        return {
            "id": row["id"],
            "title": row["title"],
            "start_time": row["start_time"],
            "end_time": now_str,
            "notes": new_notes,
            "is_active": False,
            "total_sets": stats["total_sets"],
            "total_volume": float(stats["total_volume"]),
            "xp_earned": xp_earned,
            "fitpoints_earned": fitpoints_earned,
            "new_prs": new_prs,
            "user_gamification": user_gamification
        }

class SwapExerciseRequest(BaseModel):
    old_exercise_name: str
    new_exercise_name: str

@app.post("/api/workouts/{workout_id}/swap-exercise", response_model=WorkoutDetailResponse)
def swap_workout_exercise(
    workout_id: int,
    payload: SwapExerciseRequest,
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    with get_db() as conn:
        cursor = conn.cursor()
        ensure_workout_owner(cursor, workout_id, user_id)
        cursor.execute("SELECT id, notes FROM workouts WHERE id = ? AND end_time IS NULL;", (workout_id,))
        row = cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Активная тренировка не найдена")
        
        notes = row["notes"] or ""
        swap_tag = f"swap:{payload.old_exercise_name.strip()}->{payload.new_exercise_name.strip()}"
        new_notes = f"{notes}|{swap_tag}"
        cursor.execute("UPDATE workouts SET notes = ? WHERE id = ?;", (new_notes, workout_id))
    return get_active_workout(user_id=user_id, user_name=user_name)

@app.get("/api/workouts", response_model=List[WorkoutSummaryResponse])
def list_workouts(
    limit: int = 50,
    user_id: str = Depends(get_current_user_id)
):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT w.id, w.title, w.start_time, w.end_time, w.notes,
                   COUNT(s.id) as total_sets,
                   COALESCE(SUM(s.weight * s.reps), 0) as total_volume
            FROM workouts w
            LEFT JOIN workout_sets s ON w.id = s.workout_id
            WHERE w.user_id = ?
            GROUP BY w.id
            ORDER BY w.id DESC
            LIMIT ?;
        """, (user_id, limit))
        rows = cursor.fetchall()
        result = []
        for r in rows:
            result.append({
                "id": r["id"],
                "title": r["title"],
                "start_time": r["start_time"],
                "end_time": r["end_time"],
                "notes": r["notes"] or "",
                "is_active": r["end_time"] is None,
                "total_sets": r["total_sets"],
                "total_volume": float(r["total_volume"])
            })
        return result

class SyncSetItem(BaseModel):
    exercise_name: Optional[str] = "Базовое упражнение"
    exercise_id: Optional[int] = None
    weight: Optional[float] = 0.0
    reps: Optional[int] = 0
    set_type: Optional[str] = "normal"
    set_number: Optional[int] = None

    class Config:
        extra = "allow"

class SyncWorkoutItem(BaseModel):
    id: Optional[Union[int, str]] = None
    title: Optional[str] = "Силовая тренировка"
    start_time: str
    end_time: Optional[str] = None
    notes: Optional[str] = ""
    total_sets: Optional[int] = 0
    total_volume: Optional[float] = 0.0
    sets: Optional[List[Union[SyncSetItem, dict]]] = []

    class Config:
        extra = "allow"

class SyncWorkoutsRequest(BaseModel):
    workouts: List[SyncWorkoutItem]

    class Config:
        extra = "allow"

@app.post("/api/workouts/sync")
def sync_workouts(
    payload: SyncWorkoutsRequest,
    user_id: str = Depends(get_current_user_id)
):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT id, name FROM exercises;")
        ex_map = {row["name"].lower(): row["id"] for row in cursor.fetchall()}

        synced_count = 0
        for w in payload.workouts:
            if not w.start_time:
                continue

            existing = None
            # 1. Match by numeric ID if provided and belongs to user
            if w.id:
                try:
                    num_id = int(str(w.id).replace("w_", ""))
                    cursor.execute("SELECT id FROM workouts WHERE id = ? AND user_id = ?;", (num_id, user_id))
                    existing = cursor.fetchone()
                except Exception:
                    pass

            # 2. Match by exact user_id and start_time
            if not existing:
                cursor.execute(
                    "SELECT id FROM workouts WHERE user_id = ? AND start_time = ?;",
                    (user_id, w.start_time)
                )
                existing = cursor.fetchone()

            # 3. Match by normalized start_time (T/Z and space differences)
            if not existing:
                clean_time = w.start_time.replace("T", " ").replace("Z", "")[:19]
                cursor.execute("""
                    SELECT id FROM workouts 
                    WHERE user_id = ? AND REPLACE(REPLACE(start_time, 'T', ' '), 'Z', '') LIKE ?;
                """, (user_id, clean_time + "%"))
                existing = cursor.fetchone()

            if existing:
                workout_id = existing["id"]
                # Update title/notes/end_time if provided
                cursor.execute(
                    "UPDATE workouts SET title = COALESCE(?, title), notes = COALESCE(?, notes), end_time = COALESCE(?, end_time) WHERE id = ?;",
                    (w.title, w.notes, w.end_time, workout_id)
                )
                if w.sets and len(w.sets) > 0:
                    cursor.execute("DELETE FROM workout_sets WHERE workout_id = ?;", (workout_id,))
                else:
                    synced_count += 1
                    continue
            else:
                cursor.execute(
                    "INSERT INTO workouts (user_id, title, start_time, end_time, notes) VALUES (?, ?, ?, ?, ?);",
                    (user_id, w.title or "Силовая тренировка", w.start_time, w.end_time or w.start_time, w.notes or "")
                )
                workout_id = cursor.lastrowid

            set_num = 1
            for s in (w.sets or []):
                s_dict = s if isinstance(s, dict) else (s.dict() if hasattr(s, "dict") else dict(s))
                ex_name = str(s_dict.get("exercise_name") or s_dict.get("name") or "Базовое упражнение").strip()
                ex_id = s_dict.get("exercise_id") or ex_map.get(ex_name.lower())
                if not ex_id:
                    cursor.execute("INSERT OR IGNORE INTO exercises (name, category) VALUES (?, ?);", (ex_name, "Базовые"))
                    cursor.execute("SELECT id FROM exercises WHERE name = ?;", (ex_name,))
                    ex_row = cursor.fetchone()
                    ex_id = ex_row["id"] if ex_row else 1
                    ex_map[ex_name.lower()] = ex_id

                w_val = float(s_dict.get("weight") or 0.0)
                r_val = int(s_dict.get("reps") or 0)
                st_val = str(s_dict.get("set_type") or "normal")
                sn_val = s_dict.get("set_number") or set_num
                created_t = str(s_dict.get("created_at") or w.start_time)
                cursor.execute("""
                    INSERT INTO workout_sets (workout_id, exercise_id, set_number, set_type, weight, reps, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?);
                """, (workout_id, ex_id, sn_val, st_val, w_val, r_val, created_t))
                set_num += 1

            synced_count += 1

        print(f"🔄 [Sync] Synced {synced_count} workouts from client for user={user_id}")
        return {"status": "ok", "synced_count": synced_count}

@app.get("/api/workouts/{workout_id}", response_model=WorkoutDetailResponse)
def get_workout_detail(workout_id: int, user_id: str = Depends(get_current_user_id)):
    with get_db() as conn:
        cursor = conn.cursor()
        ensure_workout_owner(cursor, workout_id, user_id)
        cursor.execute("SELECT id, title, start_time, end_time, notes FROM workouts WHERE id = ?;", (workout_id,))
        w_row = cursor.fetchone()
        if not row_exists(w_row):
            raise HTTPException(status_code=404, detail="Тренировка не найдена")

        cursor.execute("""
            SELECT s.id, s.workout_id, s.exercise_id, e.name as exercise_name,
                   s.set_number, COALESCE(s.set_type, 'normal') as set_type, s.weight, s.reps, s.created_at
            FROM workout_sets s
            JOIN exercises e ON s.exercise_id = e.id
            WHERE s.workout_id = ?
            ORDER BY s.id ASC;
        """, (workout_id,))
        sets = [dict(s) for s in cursor.fetchall()]

        return {
            "id": w_row["id"],
            "title": w_row["title"],
            "start_time": w_row["start_time"],
            "end_time": w_row["end_time"],
            "notes": w_row["notes"] or "",
            "is_active": w_row["end_time"] is None,
            "sets": sets
        }

def row_exists(row):
    return row is not None

# --- SETS ENDPOINTS ---

@app.post("/api/workouts/{workout_id}/sets", response_model=WorkoutSetResponse, status_code=status.HTTP_201_CREATED)
def add_workout_set(workout_id: int, payload: WorkoutSetCreate, user_id: str = Depends(get_current_user_id)):
    with get_db() as conn:
        cursor = conn.cursor()
        ensure_workout_owner(cursor, workout_id, user_id)

        cursor.execute("SELECT name FROM exercises WHERE id = ?;", (payload.exercise_id,))
        ex_row = cursor.fetchone()
        if not ex_row:
            raise HTTPException(status_code=404, detail="Упражнение не найдено")

        # Determine set_number for this exercise in this workout
        if payload.set_number is not None:
            set_num = payload.set_number
        else:
            cursor.execute("""
                SELECT COALESCE(MAX(set_number), 0) + 1 
                FROM workout_sets 
                WHERE workout_id = ? AND exercise_id = ?;
            """, (workout_id, payload.exercise_id))
            set_num = cursor.fetchone()[0]

        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        set_type = payload.set_type or "normal"
        cursor.execute("""
            INSERT INTO workout_sets (workout_id, exercise_id, set_number, set_type, weight, reps, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?);
        """, (workout_id, payload.exercise_id, set_num, set_type, payload.weight, payload.reps, now_str))
        set_id = cursor.lastrowid

        return {
            "id": set_id,
            "workout_id": workout_id,
            "exercise_id": payload.exercise_id,
            "exercise_name": ex_row["name"],
            "set_number": set_num,
            "set_type": set_type,
            "weight": payload.weight,
            "reps": payload.reps,
            "created_at": now_str
        }

@app.put("/api/sets/{set_id}", response_model=WorkoutSetResponse)
def update_workout_set(set_id: int, payload: WorkoutSetUpdate, user_id: str = Depends(get_current_user_id)):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT s.id, s.workout_id, s.exercise_id, s.set_number, COALESCE(s.set_type, 'normal') as set_type,
                   s.weight, s.reps, s.created_at, e.name as exercise_name
            FROM workout_sets s
            JOIN exercises e ON e.id = s.exercise_id
            WHERE s.id = ?;
        """, (set_id,))
        row = cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Подход не найден")
        ensure_workout_owner(cursor, row["workout_id"], user_id)

        new_weight = payload.weight if payload.weight is not None else row["weight"]
        new_reps = payload.reps if payload.reps is not None else row["reps"]
        new_type = payload.set_type if payload.set_type is not None else row["set_type"]
        new_set_num = payload.set_number if payload.set_number is not None else row["set_number"]

        cursor.execute("""
            UPDATE workout_sets
            SET weight = ?, reps = ?, set_type = ?, set_number = ?
            WHERE id = ?;
        """, (new_weight, new_reps, new_type, new_set_num, set_id))

        return {
            "id": row["id"],
            "workout_id": row["workout_id"],
            "exercise_id": row["exercise_id"],
            "exercise_name": row["exercise_name"],
            "set_number": new_set_num,
            "set_type": new_type,
            "weight": new_weight,
            "reps": new_reps,
            "created_at": row["created_at"]
        }

@app.delete("/api/sets/{set_id}")
def delete_workout_set(set_id: int, user_id: str = Depends(get_current_user_id)):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT workout_id FROM workout_sets WHERE id = ?;", (set_id,))
        set_row = cursor.fetchone()
        if not set_row:
            raise HTTPException(status_code=404, detail="Подход не найден")
        ensure_workout_owner(cursor, set_row["workout_id"], user_id)
        cursor.execute("DELETE FROM workout_sets WHERE id = ?;", (set_id,))
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Подход не найден")
        return {"status": "ok", "deleted_id": set_id}

@app.delete("/api/workouts/{workout_id}")
def delete_workout(
    workout_id: int,
    user_id: str = Depends(get_current_user_id)
):
    """Permanently deletes a workout and its sets, and records in deleted_workouts to prevent auto-re-seeding."""
    with get_db() as conn:
        cursor = conn.cursor()
        ensure_workout_owner(cursor, workout_id, user_id)
        cursor.execute("SELECT id, user_id, start_time FROM workouts WHERE id = ?;", (workout_id,))
        row = cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Тренировка не найдена")

        w_uid = row["user_id"] or user_id
        start_time = row["start_time"]

        # Prevent automatic re-seeding on fresh server boot
        if start_time:
            try:
                cursor.execute("""
                    CREATE TABLE IF NOT EXISTS deleted_workouts (
                        user_id TEXT NOT NULL,
                        start_time TEXT NOT NULL,
                        deleted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        PRIMARY KEY (user_id, start_time)
                    );
                """)
                cursor.execute(
                    "INSERT OR REPLACE INTO deleted_workouts (user_id, start_time) VALUES (?, ?);",
                    (w_uid, start_time)
                )
                if user_id != w_uid:
                    cursor.execute(
                        "INSERT OR REPLACE INTO deleted_workouts (user_id, start_time) VALUES (?, ?);",
                        (user_id, start_time)
                    )
            except Exception as e:
                print(f"⚠️ Note on deleted_workouts recording: {e}")

        # Delete all sets for this workout
        cursor.execute("DELETE FROM workout_sets WHERE workout_id = ?;", (workout_id,))
        # Delete workout
        cursor.execute("DELETE FROM workouts WHERE id = ?;", (workout_id,))

        return {"status": "ok", "deleted_id": workout_id}

# ==========================================
# ⏱️ TELEGRAM BOT REST TIMER PUSH SCHEDULER
# ==========================================

_active_rest_timers: Dict[str, Any] = {}

class ScheduleTimerRequest(BaseModel):
    duration_seconds: int
    exercise_name: Optional[str] = "Следующий подход"
    next_set_num: Optional[int] = 1
    target_sets: Optional[int] = 3
    rec_weight: Optional[float] = None
    rec_reps: Optional[int] = None
    telegram_chat_id: Optional[int] = None

class CancelTimerRequest(BaseModel):
    telegram_chat_id: Optional[int] = None

def _send_telegram_rest_push_sync(chat_id: int, duration_seconds: int, exercise_name: str, next_set_num: int, target_sets: int, rec_weight: Optional[float], rec_reps: Optional[int]):
    """Sends a high-priority push message to Telegram user chat with audible sound and vibration."""
    try:
        base_dir = os.path.dirname(os.path.abspath(__file__))
        bot_token = os.environ.get("BOT_TOKEN")
        if not bot_token and os.path.exists(os.path.join(base_dir, "bot_token.txt")):
            try:
                with open(os.path.join(base_dir, "bot_token.txt"), "r", encoding="utf-8") as f:
                    bot_token = f.read().strip()
            except Exception:
                pass
        
        if not bot_token or not chat_id:
            return

        mins = duration_seconds // 60
        secs = duration_seconds % 60
        time_str = f"{mins} мин" if secs == 0 else (f"{secs} сек" if mins == 0 else f"{mins}м {secs}с")

        weight_str = f" — <b>{rec_weight} кг</b>" if (rec_weight is not None and rec_weight > 0) else ""
        reps_str = f" × <b>{rec_reps} повт.</b>" if (rec_reps is not None and rec_reps > 0) else ""
        safe_ex_name = html.escape(str(exercise_name or "Следующее упражнение"))

        msg_html = (
            f"⏱️ <b>Время отдыха вышло! ({time_str})</b>\n\n"
            f"💪 Пора на подход <b>{next_set_num}</b> из <b>{target_sets}</b>:\n"
            f"🏋️ <b>{safe_ex_name}</b>{weight_str}{reps_str}\n\n"
            f"<i>Заходи в приложение и запиши результат! 🔥</i>"
        )

        webapp_url = os.environ.get("RENDER_EXTERNAL_URL") or os.environ.get("WEBAPP_URL")
        url_file = os.path.join(base_dir, "current_tunnel_url.txt")
        if not webapp_url and os.path.exists(url_file):
            try:
                with open(url_file, "r", encoding="utf-8") as f:
                    u = f.read().strip()
                    if u.startswith("http"):
                        webapp_url = u
            except Exception:
                pass

        payload = {
            "chat_id": chat_id,
            "text": msg_html,
            "parse_mode": "HTML",
            "disable_notification": False  # Triggers native loud ringtone & vibration on phone!
        }

        if webapp_url:
            clean_url = webapp_url.rstrip("/")
            pwa_url = f"{clean_url}/?auth={make_session_token_for_chat(chat_id)}"
            payload["reply_markup"] = {
                "inline_keyboard": [
                    [
                        {"text": "⚡ В Telegram Mini App", "web_app": {"url": webapp_url}},
                        {"text": "🌐 В браузере (PWA)", "url": pwa_url}
                    ]
                ]
            }

        req = urllib.request.Request(
            f"https://api.telegram.org/bot{bot_token}/sendMessage",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"}
        )
        with urllib.request.urlopen(req, timeout=8) as r:
            pass
        print(f"🔔 [RestTimer] Push notification successfully sent to chat {chat_id}!")
    except Exception as e:
        print(f"⚠️ [RestTimer] Push notification note: {e}")

async def _rest_timer_worker(user_key: str, chat_id: int, duration_seconds: int, exercise_name: str, next_set_num: int, target_sets: int, rec_weight: Optional[float], rec_reps: Optional[int]):
    try:
        await asyncio.sleep(duration_seconds)
        # Verify this task wasn't cancelled or superseded
        current_info = _active_rest_timers.get(user_key)
        if current_info and current_info.get("task") == asyncio.current_task():
            _active_rest_timers.pop(user_key, None)
            await asyncio.to_thread(
                _send_telegram_rest_push_sync,
                chat_id, duration_seconds, exercise_name, next_set_num, target_sets, rec_weight, rec_reps
            )
    except asyncio.CancelledError:
        pass
    except Exception as e:
        print(f"⚠️ [RestTimer Worker] Error: {e}")

@app.post("/api/timer/schedule")
async def schedule_rest_timer(
    payload: ScheduleTimerRequest,
    user_id: str = Depends(get_current_user_id)
):
    base_dir = os.path.dirname(os.path.abspath(__file__))
    target_chat_id = payload.telegram_chat_id
    if not target_chat_id:
        if user_id.startswith("tg_") and user_id[3:].isdigit():
            target_chat_id = int(user_id[3:])
        elif user_id.isdigit():
            target_chat_id = int(user_id)

    if not target_chat_id:
        try:
            with get_db() as conn:
                cursor = conn.cursor()
                cursor.execute("SELECT telegram_chat_id FROM user_profiles WHERE user_id = ?;", (user_id,))
                p = cursor.fetchone()
                if p and p["telegram_chat_id"]:
                    target_chat_id = p["telegram_chat_id"]
                
                # Check if ANY user profile has a telegram_chat_id
                if not target_chat_id:
                    cursor.execute("SELECT telegram_chat_id FROM user_profiles WHERE telegram_chat_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1;")
                    p_any = cursor.fetchone()
                    if p_any and p_any["telegram_chat_id"]:
                        target_chat_id = p_any["telegram_chat_id"]
        except Exception:
            pass

    # Check telegram_chat_id.txt fallback file
    if not target_chat_id:
        chat_id_file = os.path.join(base_dir, "telegram_chat_id.txt")
        if os.path.exists(chat_id_file):
            try:
                with open(chat_id_file, "r", encoding="utf-8") as f:
                    v = f.read().strip()
                    if v.isdigit():
                        target_chat_id = int(v)
            except Exception:
                pass

    # Check telegram bot getUpdates fallback
    if not target_chat_id:
        try:
            bot_token = os.environ.get("BOT_TOKEN")
            if not bot_token and os.path.exists(os.path.join(base_dir, "bot_token.txt")):
                with open(os.path.join(base_dir, "bot_token.txt"), "r", encoding="utf-8") as f:
                    bot_token = f.read().strip()
            if bot_token:
                req = urllib.request.Request(f"https://api.telegram.org/bot{bot_token}/getUpdates", timeout=4)
                with urllib.request.urlopen(req) as r:
                    upd_data = json.loads(r.read().decode())
                    results = upd_data.get("result", [])
                    if results:
                        last_msg = results[-1].get("message", {})
                        if last_msg.get("chat", {}).get("id"):
                            target_chat_id = last_msg["chat"]["id"]
        except Exception:
            pass

    # Ultimate fallback for standalone web application
    if not target_chat_id:
        target_chat_id = 591306946

    # If resolved, cache it in user_profiles and telegram_chat_id.txt for future speed
    if target_chat_id:
        try:
            with open(os.path.join(base_dir, "telegram_chat_id.txt"), "w", encoding="utf-8") as f:
                f.write(str(target_chat_id))
            with get_db() as conn:
                conn.cursor().execute("UPDATE user_profiles SET telegram_chat_id = ? WHERE user_id = ?;", (target_chat_id, user_id))
        except Exception:
            pass

    user_key = f"{user_id}_{target_chat_id}"
    
    # Cancel previous timer if still running
    if user_key in _active_rest_timers:
        old_task = _active_rest_timers[user_key].get("task")
        if old_task and not old_task.done():
            old_task.cancel()
        _active_rest_timers.pop(user_key, None)

    if not target_chat_id or payload.duration_seconds <= 0:
        return {"status": "skipped", "reason": "no_chat_id_or_duration_zero"}

    task = asyncio.create_task(_rest_timer_worker(
        user_key=user_key,
        chat_id=target_chat_id,
        duration_seconds=payload.duration_seconds,
        exercise_name=payload.exercise_name or "Следующее упражнение",
        next_set_num=payload.next_set_num or 1,
        target_sets=payload.target_sets or 3,
        rec_weight=payload.rec_weight,
        rec_reps=payload.rec_reps
    ))

    _active_rest_timers[user_key] = {
        "task": task,
        "chat_id": target_chat_id,
        "duration": payload.duration_seconds
    }

    return {"status": "scheduled", "duration_seconds": payload.duration_seconds, "chat_id": target_chat_id}

@app.post("/api/timer/cancel")
async def cancel_rest_timer(
    payload: Optional[CancelTimerRequest] = None,
    user_id: str = Depends(get_current_user_id)
):
    base_dir = os.path.dirname(os.path.abspath(__file__))
    target_chat_id = payload.telegram_chat_id if payload else None
    if not target_chat_id:
        if user_id.startswith("tg_") and user_id[3:].isdigit():
            target_chat_id = int(user_id[3:])
        elif user_id.isdigit():
            target_chat_id = int(user_id)

    if not target_chat_id:
        chat_id_file = os.path.join(base_dir, "telegram_chat_id.txt")
        if os.path.exists(chat_id_file):
            try:
                with open(chat_id_file, "r", encoding="utf-8") as f:
                    v = f.read().strip()
                    if v.isdigit():
                        target_chat_id = int(v)
            except Exception:
                pass

    user_key = f"{user_id}_{target_chat_id}"
    cancelled = False
    if user_key in _active_rest_timers:
        old_task = _active_rest_timers[user_key].get("task")
        if old_task and not old_task.done():
            old_task.cancel()
        _active_rest_timers.pop(user_key, None)
        cancelled = True

    for k in list(_active_rest_timers.keys()):
        if k.startswith(f"{user_id}_"):
            t = _active_rest_timers[k].get("task")
            if t and not t.done():
                t.cancel()
            _active_rest_timers.pop(k, None)
            cancelled = True

    return {"status": "cancelled" if cancelled else "not_found"}

# --- ANALYTICS ENDPOINT ---

@app.get("/api/analytics/{exercise_id}", response_model=AnalyticsResponse)
def get_exercise_analytics(
    exercise_id: int,
    user_id: str = Depends(get_current_user_id)
):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT id, name FROM exercises WHERE id = ?;", (exercise_id,))
        ex = cursor.fetchone()
        if not ex:
            raise HTTPException(status_code=404, detail="Упражнение не найдено")

        # Query aggregate progress per workout over time for this user
        cursor.execute("""
            SELECT 
                w.id as workout_id,
                DATE(w.start_time) as workout_date,
                MAX(s.weight) as max_weight,
                SUM(s.weight * s.reps) as total_volume,
                MAX(s.weight * (1.0 + s.reps / 30.0)) as est_1rm,
                COUNT(s.id) as sets_count
            FROM workout_sets s
            JOIN workouts w ON s.workout_id = w.id
            WHERE s.exercise_id = ? AND w.user_id = ?
            GROUP BY w.id
            ORDER BY w.start_time ASC;
        """, (exercise_id, user_id))
        rows = cursor.fetchall()

        history: List[AnalyticsDataPoint] = []
        pr_weight = 0.0
        pr_volume = 0.0

        for r in rows:
            mw = float(r["max_weight"])
            tv = float(r["total_volume"])
            e1 = round(float(r["est_1rm"]), 1)
            if mw > pr_weight:
                pr_weight = mw
            if tv > pr_volume:
                pr_volume = tv

            history.append(AnalyticsDataPoint(
                date=r["workout_date"],
                workout_id=r["workout_id"],
                max_weight=mw,
                total_volume=tv,
                estimated_1rm=e1,
                sets_count=r["sets_count"]
            ))

        return AnalyticsResponse(
            exercise_id=ex["id"],
            exercise_name=ex["name"],
            history=history,
            personal_record_weight=pr_weight,
            personal_record_volume=pr_volume
        )

# --- COACH & PROGRESSIVE OVERLOAD ENDPOINTS ---

@app.get("/api/coach/programs")
def get_coach_programs():
    """Returns Onlyfits program suite metadata."""
    return ONLYFITS_PROGRAMS_META

@app.get("/api/coach/days")
def get_all_coach_days(
    variant: Optional[str] = None,
    program_id: Optional[str] = None,
    difficulty: Optional[str] = None,
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT id, title, notes FROM workouts WHERE user_id = ? AND end_time IS NOT NULL ORDER BY id DESC LIMIT 20;", (user_id,))
        recent = cursor.fetchall()

        # 1. Determine recommended next day type (push -> pull -> legs -> push)
        rec_day = "push"
        for r in recent:
            t = (r["title"] or "").lower()
            n = (r["notes"] or "").lower()
            if "push" in t or "толкай" in t or "day_type:push" in n:
                rec_day = "pull"
                break
            elif "pull" in t or "тяни" in t or "day_type:pull" in n:
                rec_day = "legs"
                break
            elif "legs" in t or "ноги" in t or "day_type:legs" in n:
                rec_day = "push"
                break

        # 2. Determine recommended variant for EACH day type (alternate A and B to vary stimulus!)
        variant_recommendations = {"push": "a", "pull": "a", "legs": "a"}
        for d in ["push", "pull", "legs"]:
            for r in recent:
                t = (r["title"] or "").lower()
                n = (r["notes"] or "").lower()
                if d in t or f"day_type:{d}" in n:
                    if "variant:a" in n or "вариант а" in t:
                        variant_recommendations[d] = "b"
                    elif "variant:b" in n or "вариант б" in t:
                        variant_recommendations[d] = "a"
                    break

        # 3. Determine recommended periodization week for variant c (wave progression 1 -> 2 -> 3 -> 1)
        rec_periodization_week = 1
        for r in recent:
            t = (r["title"] or "").lower()
            n = (r["notes"] or "").lower()
            if "variant:c" in n or "вариант в" in t or "вариант c" in t:
                w = 1
                if "week:3" in n or "неделя 3" in t:
                    w = 3
                elif "week:2" in n or "неделя 2" in t:
                    w = 2
                elif "week:1" in n or "неделя 1" in t:
                    w = 1
                is_legs = "legs" in t or "ноги" in t or "day_type:legs" in n
                if is_legs:
                    rec_periodization_week = (w % 3) + 1
                else:
                    rec_periodization_week = w
                break

        profile = get_user_profile_dict(cursor, user_id=user_id, user_name=user_name)
        days_result = []
        for key, template in PPL_PROGRAMS.items():
            if program_id and template.get("program_id") != program_id:
                continue
            if difficulty and template.get("difficulty") != difficulty:
                continue
            if variant and variant.lower() in ["a", "b", "c"] and template.get("variant") != variant.lower():
                continue
            day_data = enrich_single_plan(template, cursor, profile=profile, user_id=user_id)
            if template.get("variant") == "c":
                is_rec = (template["type"] == rec_day and template.get("periodization_week") == rec_periodization_week)
            else:
                is_rec = (template["type"] == rec_day and template.get("variant") == variant_recommendations.get(rec_day, "a"))
            day_data["is_recommended"] = is_rec
            day_data["is_day_recommended"] = (template["type"] == rec_day)
            day_data["recommended_variant_for_day"] = variant_recommendations.get(template["type"], "a")
            day_data["recommended_periodization_week"] = rec_periodization_week
            days_result.append(day_data)

        return days_result

@app.get("/api/coach/next-workout")
def get_next_workout_plan(
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    days = get_all_coach_days(variant=None, user_id=user_id, user_name=user_name)
    for d in days:
        if d.get("is_recommended"):
            return d
    return days[0] if days else None

class StartDayRequest(BaseModel):
    day_type: Optional[str] = "push" # 'push' | 'pull' | 'legs' | 'fullbody' | 'upper' | 'lower' | 'glutes' | 'home'
    variant: Optional[str] = "a" # 'a' | 'b' | 'c'
    week: Optional[int] = 1 # 1 | 2 | 3 for variant c
    day_key: Optional[str] = None # e.g. "fullbody_1", "upper_1", "push_ppl"
    program_id: Optional[str] = None # e.g. "fullbody", "upper_lower"

@app.post("/api/coach/start-day")
def start_day_workout(
    payload: StartDayRequest,
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    target_template = None
    if payload.day_key and payload.day_key in PPL_PROGRAMS:
        target_template = PPL_PROGRAMS[payload.day_key]
    else:
        var = (payload.variant or "a").lower()
        week_num = payload.week or 1
        day_type = (payload.day_type or "push").lower()
        if var == "c":
            prog_key = f"{day_type}_c_{week_num}"
            target_template = PPL_PROGRAMS.get(prog_key) or PPL_PROGRAMS.get(f"{day_type}_c_1")
        else:
            prog_key = f"{day_type}_{var}"
            target_template = PPL_PROGRAMS.get(prog_key) or PPL_PROGRAMS.get(f"{day_type}_a")
            
    if not target_template:
        target_template = PPL_PROGRAMS.get("fullbody_1") or PPL_PROGRAMS["push_a"]

    title = target_template["title"]
    day_key = target_template.get("key") or f"{target_template['type']}_{target_template.get('variant', 'a')}"
    prog_id = target_template.get("program_id", "ppl")
    week_part = f"|week:{payload.week or 1}" if target_template.get("variant") == "c" else ""
    notes = f"day_key:{day_key}|program:{prog_id}|day_type:{target_template['type']}|variant:{target_template.get('variant', 'a')}{week_part}|{target_template.get('focus', '')}"
    return start_workout(WorkoutStart(title=title, notes=notes), user_id=user_id, user_name=user_name)

@app.post("/api/coach/start-planned")
def start_planned_workout(
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    plan = get_next_workout_plan(user_id=user_id, user_name=user_name)
    if not plan:
        return start_workout(WorkoutStart(title="Силовая тренировка", notes=""), user_id=user_id, user_name=user_name)
    title = plan["title"]
    day_key = plan.get("key") or f"{plan['type']}_{plan.get('variant', 'a')}"
    prog_id = plan.get("program_id", "ppl")
    week_part = f"|week:{plan.get('periodization_week', 1)}" if plan.get("variant") == "c" else ""
    notes = f"day_key:{day_key}|program:{prog_id}|day_type:{plan['type']}|variant:{plan.get('variant', 'a')}{week_part}|{plan['focus']}"
    return start_workout(WorkoutStart(title=title, notes=notes), user_id=user_id, user_name=user_name)

# --- USER PROFILE ENDPOINTS ---

@app.get("/api/profile", response_model=UserProfileModel)
def get_user_profile(
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    with get_db() as conn:
        cursor = conn.cursor()
        return get_user_profile_dict(cursor, user_id=user_id, user_name=user_name)

@app.put("/api/profile", response_model=UserProfileModel)
def update_user_profile(
    payload: UserProfileUpdate,
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    with get_db() as conn:
        cursor = conn.cursor()
        current = get_user_profile_dict(cursor, user_id=user_id, user_name=user_name)

        updates = payload.dict(exclude_unset=True)
        for k, v in updates.items():
            if v is not None:
                current[k] = v

        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        cursor.execute("""
            UPDATE user_profiles 
            SET name = ?, gender = ?, age = ?, height = ?, weight = ?,
                experience_level = ?, fitness_goal = ?, injuries = ?, equipment = ?,
                onboarding_completed = ?, updated_at = ?
            WHERE user_id = ?;
        """, (
            current.get("name", "Атлет"),
            current.get("gender", "male"),
            int(current.get("age", 28)),
            float(current.get("height", 180.0)),
            float(current.get("weight", 80.0)),
            current.get("experience_level", "intermediate"),
            current.get("fitness_goal", "hypertrophy"),
            current.get("injuries", ""),
            current.get("equipment", "gym"),
            int(current.get("onboarding_completed", 1)),
            now_str,
            user_id
        ))
        current["updated_at"] = now_str
        return current

@app.get("/api/gamification/summary")
def get_gamification_summary(
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    with get_db() as conn:
        profile = get_user_profile_dict(conn.cursor(), user_id=user_id, user_name=user_name)
        return {
            "xp": profile.get("xp", 0),
            "fitpoints": profile.get("fitpoints", 0),
            "tier": profile.get("tier", "Bronze"),
            "level": profile.get("level", 1),
            "streak_days": profile.get("streak_days", 0),
            "total_volume_kg": profile.get("total_volume_kg", 0.0),
            "total_workouts": profile.get("total_workouts", 0),
            "total_sets": profile.get("total_sets", 0),
            "personal_records_count": profile.get("personal_records_count", 0),
            "xp_current_level": profile.get("xp_current_level", 0),
            "xp_needed_for_level": profile.get("xp_needed_for_level", 150),
            "xp_to_next_level": profile.get("xp_to_next_level", 150),
            "next_tier": profile.get("next_tier", "Silver"),
            "xp_to_next_tier": profile.get("xp_to_next_tier", 1000)
        }

# ==========================================
# 🥗 NUTRITION, KBJU & PHOTO MEAL ANALYZER
# ==========================================

def parse_ingredients_field(raw) -> list:
    if not raw:
        return []
    if isinstance(raw, list):
        return raw
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else []
    except Exception:
        return [{"name": s.strip()} for s in str(raw).split(",") if s.strip()]

def serialize_ingredients_field(val) -> str:
    if not val:
        return "[]"
    if isinstance(val, str):
        try:
            parsed = json.loads(val)
            return json.dumps(parsed, ensure_ascii=False)
        except Exception:
            return json.dumps([{"name": s.strip()} for s in val.split(",") if s.strip()], ensure_ascii=False)
    if isinstance(val, list):
        clean_list = []
        for item in val:
            if isinstance(item, str):
                if item.strip():
                    clean_list.append({"name": item.strip()})
            elif isinstance(item, dict):
                clean_list.append(item)
        return json.dumps(clean_list, ensure_ascii=False)
    return "[]"

class MealLogCreate(BaseModel):
    date: Optional[str] = None
    meal_name: str
    calories: float
    protein: float
    fat: float
    carbs: float
    portion_grams: Optional[float] = 0.0
    image_url: Optional[str] = ""
    ingredients: Optional[List[Any]] = None

class MealLogUpdate(BaseModel):
    meal_name: Optional[str] = None
    calories: Optional[float] = None
    protein: Optional[float] = None
    fat: Optional[float] = None
    carbs: Optional[float] = None
    portion_grams: Optional[float] = None
    ingredients: Optional[List[Any]] = None

class SyncMealItem(BaseModel):
    id: Optional[Union[int, str]] = None
    date: Optional[str] = None
    meal_name: str
    calories: float
    protein: float
    fat: float
    carbs: float
    portion_grams: Optional[float] = 0.0
    image_url: Optional[str] = ""
    ingredients: Optional[List[Any]] = None
    created_at: Optional[str] = None

class SyncMealsRequest(BaseModel):
    meals: List[SyncMealItem]

class PhotoAnalysisRequest(BaseModel):
    image_data: Optional[str] = None
    filename: Optional[str] = None
    hint: Optional[str] = None
    api_key: Optional[str] = None

class TextMealEstimateRequest(BaseModel):
    text: str
    client_api_key: Optional[str] = None

FITNESS_FOOD_DATABASE = [
    {
        "id": "tuna_canned",
        "name": "Тунец консервированный в собственном соку",
        "keywords": ["тунец", "тунц", "тунце", "консерв", "рыбн", "рыба", "tuna"],
        "serving_default_g": 130,
        "cal_per_100g": 116,
        "protein_per_100g": 26.0,
        "fat_per_100g": 1.0,
        "carbs_per_100g": 0.0,
        "category": "Рыба и морепродукты"
    },
    {
        "id": "white_rice",
        "name": "Рис белый отварной",
        "keywords": ["рис", "рисовая каша", "rice"],
        "serving_default_g": 200,
        "cal_per_100g": 130,
        "protein_per_100g": 2.7,
        "fat_per_100g": 0.3,
        "carbs_per_100g": 28.2,
        "category": "Гарниры"
    },
    {
        "id": "buckwheat_boiled",
        "name": "Гречка отварная",
        "keywords": ["гречка", "гречневая", "греча", "buckwheat"],
        "serving_default_g": 200,
        "cal_per_100g": 110,
        "protein_per_100g": 4.2,
        "fat_per_100g": 1.1,
        "carbs_per_100g": 21.3,
        "category": "Гарниры"
    },
    {
        "id": "pasta_boiled",
        "name": "Макароны отварные из твердых сортов",
        "keywords": ["макароны", "паста", "спагетти", "pasta"],
        "serving_default_g": 200,
        "cal_per_100g": 158,
        "protein_per_100g": 5.8,
        "fat_per_100g": 0.9,
        "carbs_per_100g": 30.9,
        "category": "Гарниры"
    },
    {
        "id": "potato_boiled",
        "name": "Картофель отварной / запеченный",
        "keywords": ["картофель", "картошка", "пюре", "potato"],
        "serving_default_g": 200,
        "cal_per_100g": 82,
        "protein_per_100g": 2.0,
        "fat_per_100g": 0.1,
        "carbs_per_100g": 18.0,
        "category": "Гарниры"
    },
    {
        "id": "chicken_breast_cooked",
        "name": "Куриное филе запеченное / на пару",
        "keywords": ["курица", "грудка", "филе", "куриное", "цыпленок", "chicken"],
        "serving_default_g": 150,
        "cal_per_100g": 165,
        "protein_per_100g": 31.0,
        "fat_per_100g": 3.6,
        "carbs_per_100g": 0.0,
        "category": "Птица и мясо"
    },
    {
        "id": "turkey_breast",
        "name": "Филе индейки запеченное",
        "keywords": ["индейка", "филе индейки", "turkey"],
        "serving_default_g": 150,
        "cal_per_100g": 135,
        "protein_per_100g": 29.0,
        "fat_per_100g": 1.7,
        "carbs_per_100g": 0.0,
        "category": "Птица и мясо"
    },
    {
        "id": "beef_lean",
        "name": "Говядина нежирная тушеная / стейк",
        "keywords": ["говядина", "стейк", "мясо", "гуляш", "beef"],
        "serving_default_g": 150,
        "cal_per_100g": 185,
        "protein_per_100g": 26.0,
        "fat_per_100g": 9.0,
        "carbs_per_100g": 0.0,
        "category": "Птица и мясо"
    },
    {
        "id": "cucumber_fresh",
        "name": "Огурец свежий",
        "keywords": ["огур", "огурец", "cucumber"],
        "serving_default_g": 100,
        "cal_per_100g": 15,
        "protein_per_100g": 0.8,
        "fat_per_100g": 0.1,
        "carbs_per_100g": 2.8,
        "category": "Овощи"
    },
    {
        "id": "tomato_fresh",
        "name": "Помидор свежий",
        "keywords": ["помидор", "томат", "черри", "tomato"],
        "serving_default_g": 150,
        "cal_per_100g": 18,
        "protein_per_100g": 0.9,
        "fat_per_100g": 0.2,
        "carbs_per_100g": 3.8,
        "category": "Овощи"
    },
    {
        "id": "banana_fresh",
        "name": "Банан свежий",
        "keywords": ["банан", "banana"],
        "serving_default_g": 130,
        "cal_per_100g": 89,
        "protein_per_100g": 1.1,
        "fat_per_100g": 0.3,
        "carbs_per_100g": 21.8,
        "category": "Фрукты"
    },
    {
        "id": "apple_fresh",
        "name": "Яблоко свежее",
        "keywords": ["яблок", "яблоко", "apple"],
        "serving_default_g": 180,
        "cal_per_100g": 52,
        "protein_per_100g": 0.3,
        "fat_per_100g": 0.2,
        "carbs_per_100g": 13.8,
        "category": "Фрукты"
    },
    {
        "id": "boiled_eggs",
        "name": "Яйца вареные (2 шт)",
        "keywords": ["яйц", "яйцо", "яичниц", "egg"],
        "serving_default_g": 110,
        "cal_per_100g": 155,
        "protein_per_100g": 12.6,
        "fat_per_100g": 10.6,
        "carbs_per_100g": 1.1,
        "category": "Завтрак"
    },
    {
        "id": "fried_eggs_2",
        "name": "Яичница из 2 яиц",
        "keywords": ["яичница", "глазунья", "омлет", "яйца"],
        "serving_default_g": 110,
        "cal_per_100g": 190,
        "protein_per_100g": 13.0,
        "fat_per_100g": 15.0,
        "carbs_per_100g": 0.8,
        "category": "Завтрак"
    },
    {
        "id": "chicken_breast_rice",
        "name": "Куриное филе с рисом и овощами",
        "keywords": ["куриц", "грудк", "филе", "рис", "брокколи", "мясо"],
        "serving_default_g": 300,
        "cal_per_100g": 125,
        "protein_per_100g": 14.5,
        "fat_per_100g": 1.8,
        "carbs_per_100g": 15.0,
        "category": "Обед / Ужин"
    },
    {
        "id": "beef_buckwheat",
        "name": "Гречка с постной говядиной",
        "keywords": ["гречк", "говядин", "гуляш", "стейк", "мясо"],
        "serving_default_g": 300,
        "cal_per_100g": 140,
        "protein_per_100g": 13.0,
        "fat_per_100g": 3.8,
        "carbs_per_100g": 14.5,
        "category": "Обед / Ужин"
    },
    {
        "id": "oatmeal_banana_protein",
        "name": "Овсянка с бананом и протеином",
        "keywords": ["овсян", "каш", "банан", "геркулес", "ягод", "завтрак"],
        "serving_default_g": 300,
        "cal_per_100g": 120,
        "protein_per_100g": 9.5,
        "fat_per_100g": 2.2,
        "carbs_per_100g": 17.5,
        "category": "Завтрак"
    },
    {
        "id": "cottage_cheese_clean",
        "name": "Творог 5% классический",
        "keywords": ["творог", "творожок", "cottage"],
        "serving_default_g": 200,
        "cal_per_100g": 121,
        "protein_per_100g": 17.0,
        "fat_per_100g": 5.0,
        "carbs_per_100g": 3.0,
        "category": "Молочные продукты"
    },
    {
        "id": "greek_yogurt",
        "name": "Греческий йогурт без сахара",
        "keywords": ["йогурт", "греческий", "yogurt"],
        "serving_default_g": 150,
        "cal_per_100g": 67,
        "protein_per_100g": 9.0,
        "fat_per_100g": 2.0,
        "carbs_per_100g": 3.5,
        "category": "Молочные продукты"
    },
    {
        "id": "protein_bar",
        "name": "Протеиновый батончик (60г)",
        "keywords": ["батончик", "протеиновый батончик", "снек", "protein bar"],
        "serving_default_g": 60,
        "cal_per_100g": 350,
        "protein_per_100g": 33.0,
        "fat_per_100g": 11.0,
        "carbs_per_100g": 25.0,
        "category": "Спортпит"
    },
    {
        "id": "nuts_mix",
        "name": "Орехи (миндаль / грецкие / арахис)",
        "keywords": ["орехи", "миндаль", "арахис", "фундук", "грецкий орех", "nuts"],
        "serving_default_g": 40,
        "cal_per_100g": 610,
        "protein_per_100g": 18.0,
        "fat_per_100g": 54.0,
        "carbs_per_100g": 13.0,
        "category": "Перекус"
    },
    {
        "id": "avocado_fresh",
        "name": "Авокадо свежее",
        "keywords": ["авокадо", "avocado"],
        "serving_default_g": 100,
        "cal_per_100g": 160,
        "protein_per_100g": 2.0,
        "fat_per_100g": 14.7,
        "carbs_per_100g": 8.5,
        "category": "Овощи и фрукты"
    },
    {
        "id": "bread_wholegrain",
        "name": "Хлеб цельнозерновой / ржаной",
        "keywords": ["хлеб", "тост", "батон", "ржаной", "хлебец", "bread"],
        "serving_default_g": 40,
        "cal_per_100g": 215,
        "protein_per_100g": 7.5,
        "fat_per_100g": 1.5,
        "carbs_per_100g": 43.0,
        "category": "Хлеб и выпечка"
    },
    {
        "id": "cottage_cheese_berries",
        "name": "Творог 5% с ягодами и медом",
        "keywords": ["творог", "ягод", "сырник", "десерт", "малин", "клубник"],
        "serving_default_g": 200,
        "cal_per_100g": 135,
        "protein_per_100g": 16.0,
        "fat_per_100g": 4.5,
        "carbs_per_100g": 8.0,
        "category": "Перекус / Ужин"
    },
    {
        "id": "eggs_toast_avocado",
        "name": "Яичница из 3 яиц с авокадо и тостом",
        "keywords": ["яичниц", "яйц", "омлет", "тост", "авокадо", "хлеб"],
        "serving_default_g": 250,
        "cal_per_100g": 165,
        "protein_per_100g": 9.5,
        "fat_per_100g": 11.0,
        "carbs_per_100g": 8.0,
        "category": "Завтрак"
    },
    {
        "id": "salmon_veggies",
        "name": "Стейк из лосося с запеченными овощами",
        "keywords": ["лосос", "семг", "рыб", "стейк", "овощ", "спарж"],
        "serving_default_g": 280,
        "cal_per_100g": 155,
        "protein_per_100g": 14.0,
        "fat_per_100g": 9.5,
        "carbs_per_100g": 4.0,
        "category": "Ужин"
    },
    {
        "id": "protein_shake",
        "name": "Сывороточный протеин на молоке (1 порция)",
        "keywords": ["протеин", "шейк", "коктейл", "молок", "гейнер"],
        "serving_default_g": 350,
        "cal_per_100g": 65,
        "protein_per_100g": 8.8,
        "fat_per_100g": 1.2,
        "carbs_per_100g": 4.5,
        "category": "Спортпит"
    },
    {
        "id": "pasta_tuna",
        "name": "Паста из твердых сортов с тунцом",
        "keywords": ["паст", "макарон", "тунец", "спагетт"],
        "serving_default_g": 320,
        "cal_per_100g": 138,
        "protein_per_100g": 11.5,
        "fat_per_100g": 2.5,
        "carbs_per_100g": 18.0,
        "category": "Обед"
    },
    {
        "id": "turkey_quinoa",
        "name": "Филе индейки на гриле с киноа",
        "keywords": ["индейк", "киноа", "гриль"],
        "serving_default_g": 300,
        "cal_per_100g": 130,
        "protein_per_100g": 13.5,
        "fat_per_100g": 3.0,
        "carbs_per_100g": 13.0,
        "category": "Обед / Ужин"
    },
    {
        "id": "cottage_cheese_pancakes",
        "name": "Сырники запеченные из творога",
        "keywords": ["сырник", "творожн"],
        "serving_default_g": 200,
        "cal_per_100g": 170,
        "protein_per_100g": 15.0,
        "fat_per_100g": 5.0,
        "carbs_per_100g": 16.0,
        "category": "Завтрак / Перекус"
    },
    {
        "id": "salad_fresh",
        "name": "Свежий овощной салат с зеленью",
        "keywords": ["салат", "зелень", "овощ"],
        "serving_default_g": 200,
        "cal_per_100g": 35,
        "protein_per_100g": 1.2,
        "fat_per_100g": 1.5,
        "carbs_per_100g": 4.5,
        "category": "Овощи"
    },
    {
        "id": "coffee_latte",
        "name": "Кофе капучино / латте (250 мл)",
        "keywords": ["кофе", "капуч", "латте", "coffee"],
        "serving_default_g": 250,
        "cal_per_100g": 38,
        "protein_per_100g": 1.9,
        "fat_per_100g": 1.8,
        "carbs_per_100g": 3.6,
        "category": "Напитки"
    }
]

# 🥗 ONLYFITS RECIPES DATABASE & INTEGRATION
from recipes_data import ONLYFITS_RECIPES_DATABASE

for _recipe in ONLYFITS_RECIPES_DATABASE:
    _g = float(_recipe.get("portion_grams") or 100)
    _mult = 100.0 / _g if _g > 0 else 1.0
    FITNESS_FOOD_DATABASE.append({
        "id": _recipe["id"],
        "name": _recipe["name"],
        "keywords": _recipe.get("keywords", []) + [_recipe["name"].lower()],
        "serving_default_g": _recipe["portion_grams"],
        "cal_per_100g": round(_recipe["calories"] * _mult),
        "protein_per_100g": round(_recipe["protein"] * _mult, 1),
        "fat_per_100g": round(_recipe["fat"] * _mult, 1),
        "carbs_per_100g": round(_recipe["carbs"] * _mult, 1),
        "category": _recipe.get("category_label", "Рецепты Onlyfits"),
        "ingredients": _recipe.get("ingredients", [])
    })

def calculate_daily_macro_targets(profile: dict) -> dict:
    weight = float(profile.get("weight") or 78.0)
    height = float(profile.get("height") or 178.0)
    age = int(profile.get("age") or 26)
    gender = profile.get("gender") or "male"
    goal = profile.get("fitness_goal") or "hypertrophy"

    if gender == "female":
        bmr = 10 * weight + 6.25 * height - 5 * age - 161
    else:
        bmr = 10 * weight + 6.25 * height - 5 * age + 5

    tdee = bmr * 1.45

    if goal == "fat_loss":
        target_kcal = round(max(1400.0, tdee - 450.0))
        target_protein = round(weight * 2.2, 1)
        target_fat = round(weight * 0.8, 1)
    elif goal == "strength":
        target_kcal = round(tdee + 200.0)
        target_protein = round(weight * 1.9, 1)
        target_fat = round(weight * 1.0, 1)
    else: # hypertrophy
        target_kcal = round(tdee + 350.0)
        target_protein = round(weight * 2.0, 1)
        target_fat = round(weight * 1.0, 1)

    target_carbs = round(max(50.0, (target_kcal - (target_protein * 4.0 + target_fat * 9.0)) / 4.0), 1)
    target_water_ml = max(2000, round((weight * 35) / 250) * 250)

    return {
        "target_calories": target_kcal,
        "target_protein": target_protein,
        "target_fat": target_fat,
        "target_carbs": target_carbs,
        "target_water_ml": target_water_ml
    }

@app.get("/api/nutrition/today")
def get_today_nutrition(
    date: Optional[str] = None,
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    target_date = date or datetime.utcnow().strftime("%Y-%m-%d")
    with get_db() as conn:
        cursor = conn.cursor()
        profile = get_user_profile_dict(cursor, user_id=user_id, user_name=user_name)
        targets = calculate_daily_macro_targets(profile)

        alt_user_id = user_id.replace("tg_", "") if user_id.startswith("tg_") else f"tg_{user_id}"
        cursor.execute("""
            SELECT id, date, meal_name, calories, protein, fat, carbs, portion_grams, image_url, ingredients, created_at
            FROM nutrition_logs
            WHERE (user_id IN (?, ?, 'default') OR ? = 'default') AND date = ?
            ORDER BY id ASC;
        """, (user_id, alt_user_id, user_id, target_date))
        meals = [dict(r) for r in cursor.fetchall()]
        for m in meals:
            m["ingredients"] = parse_ingredients_field(m.get("ingredients"))

        consumed_kcal = round(sum(m["calories"] for m in meals), 1)
        consumed_protein = round(sum(m["protein"] for m in meals), 1)
        consumed_fat = round(sum(m["fat"] for m in meals), 1)
        consumed_carbs = round(sum(m["carbs"] for m in meals), 1)

        return {
            "date": target_date,
            "targets": targets,
            "consumed": {
                "calories": consumed_kcal,
                "protein": consumed_protein,
                "fat": consumed_fat,
                "carbs": consumed_carbs
            },
            "meals": meals
        }

@app.post("/api/nutrition/meals")
def log_meal_entry(
    payload: MealLogCreate,
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    target_date = payload.date or datetime.utcnow().strftime("%Y-%m-%d")
    ingredients_str = serialize_ingredients_field(payload.ingredients)
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO nutrition_logs (user_id, date, meal_name, calories, protein, fat, carbs, portion_grams, image_url, ingredients)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        """, (
            user_id,
            target_date,
            payload.meal_name,
            round(payload.calories, 1),
            round(payload.protein, 1),
            round(payload.fat, 1),
            round(payload.carbs, 1),
            round(float(payload.portion_grams) if payload.portion_grams is not None else 0.0, 1),
            "",  # In history and logs do NOT store photo to save space and respect user privacy
            ingredients_str
        ))
        meal_id = cursor.lastrowid
        cursor.execute("SELECT id, date, meal_name, calories, protein, fat, carbs, portion_grams, ingredients, created_at FROM nutrition_logs WHERE id = ?;", (meal_id,))
        row = dict(cursor.fetchone())
        row["ingredients"] = parse_ingredients_field(row.get("ingredients"))
        return row

@app.put("/api/nutrition/meals/{meal_id}")
def update_meal_entry(
    meal_id: str,
    payload: MealLogUpdate,
    user_id: str = Depends(get_current_user_id)
):
    try:
        numeric_id = int(meal_id)
    except ValueError:
        return {"status": "skipped_local_id", "id": meal_id}

    alt_user_id = user_id.replace("tg_", "") if user_id.startswith("tg_") else f"tg_{user_id}"
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT id, user_id, date, meal_name, calories, protein, fat, carbs, portion_grams, ingredients, created_at
            FROM nutrition_logs
            WHERE id = ? AND (user_id IN (?, ?, 'default') OR ? = 'default');
        """, (numeric_id, user_id, alt_user_id, user_id))
        row = cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Запись приема пищи не найдена")

        current = dict(row)
        new_name = payload.meal_name.strip() if payload.meal_name is not None and payload.meal_name.strip() else current["meal_name"]
        new_cals = round(payload.calories, 1) if payload.calories is not None else current["calories"]
        new_prot = round(payload.protein, 1) if payload.protein is not None else current["protein"]
        new_fat = round(payload.fat, 1) if payload.fat is not None else current["fat"]
        new_carbs = round(payload.carbs, 1) if payload.carbs is not None else current["carbs"]
        new_portion = round(float(payload.portion_grams), 1) if payload.portion_grams is not None else current["portion_grams"]
        new_ingredients = serialize_ingredients_field(payload.ingredients) if payload.ingredients is not None else current.get("ingredients", "[]")

        cursor.execute("""
            UPDATE nutrition_logs
            SET meal_name = ?, calories = ?, protein = ?, fat = ?, carbs = ?, portion_grams = ?, ingredients = ?
            WHERE id = ?;
        """, (new_name, new_cals, new_prot, new_fat, new_carbs, new_portion, new_ingredients, numeric_id))

        cursor.execute("SELECT id, date, meal_name, calories, protein, fat, carbs, portion_grams, ingredients, created_at FROM nutrition_logs WHERE id = ?;", (numeric_id,))
        updated = dict(cursor.fetchone())
        updated["ingredients"] = parse_ingredients_field(updated.get("ingredients"))
        return updated

@app.delete("/api/nutrition/meals/{meal_id}")
def delete_meal_entry(
    meal_id: str,
    user_id: str = Depends(get_current_user_id)
):
    try:
        numeric_id = int(meal_id)
    except ValueError:
        return {"status": "skipped_local_id", "deleted_id": meal_id}

    alt_user_id = user_id.replace("tg_", "") if user_id.startswith("tg_") else f"tg_{user_id}"
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM nutrition_logs WHERE id = ? AND (user_id IN (?, ?, 'default') OR ? = 'default');", (numeric_id, user_id, alt_user_id, user_id))
        return {"status": "ok", "deleted_id": numeric_id}

@app.get("/api/nutrition/history")
def get_nutrition_history(
    days_limit: int = 30,
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    """
    Returns full history of logged meals grouped by day with daily macros,
    completely excluding photos.
    """
    with get_db() as conn:
        cursor = conn.cursor()
        profile = get_user_profile_dict(cursor, user_id=user_id, user_name=user_name)
        targets = calculate_daily_macro_targets(profile)

        alt_user_id = user_id.replace("tg_", "") if user_id.startswith("tg_") else f"tg_{user_id}"
        # Do NOT select image_url: history does not store/return photos
        cursor.execute("""
            SELECT id, date, meal_name, calories, protein, fat, carbs, portion_grams, ingredients, created_at
            FROM nutrition_logs
            WHERE user_id IN (?, ?, 'default') OR ? = 'default'
            ORDER BY date DESC, id DESC;
        """, (user_id, alt_user_id, user_id))
        rows = [dict(r) for r in cursor.fetchall()]

        days_map = {}
        for r in rows:
            d = r["date"]
            r["ingredients"] = parse_ingredients_field(r.get("ingredients"))
            if d not in days_map:
                days_map[d] = {
                    "date": d,
                    "calories": 0.0,
                    "protein": 0.0,
                    "fat": 0.0,
                    "carbs": 0.0,
                    "meals": []
                }
            days_map[d]["calories"] = round(days_map[d]["calories"] + float(r["calories"] or 0), 1)
            days_map[d]["protein"] = round(days_map[d]["protein"] + float(r["protein"] or 0), 1)
            days_map[d]["fat"] = round(days_map[d]["fat"] + float(r["fat"] or 0), 1)
            days_map[d]["carbs"] = round(days_map[d]["carbs"] + float(r["carbs"] or 0), 1)
            days_map[d]["meals"].append(r)

        return {
            "targets": targets,
            "days": list(days_map.values())[:days_limit],
            "total_logged_meals": len(rows)
        }

@app.post("/api/nutrition/sync")
def sync_nutrition_meals(
    payload: SyncMealsRequest,
    user_id: str = Depends(get_current_user_id),
    user_name: str = Depends(get_current_user_name)
):
    alt_user_id = user_id.replace("tg_", "") if user_id.startswith("tg_") else f"tg_{user_id}"
    with get_db() as conn:
        cursor = conn.cursor()
        
        cursor.execute("""
            SELECT id, date, meal_name, calories, protein, fat, carbs, portion_grams, ingredients, created_at
            FROM nutrition_logs
            WHERE user_id IN (?, ?, 'default') OR ? = 'default';
        """, (user_id, alt_user_id, user_id))
        existing_rows = [dict(r) for r in cursor.fetchall()]

        existing_signatures = set()
        for r in existing_rows:
            sig = (r["date"], str(r["meal_name"]).strip().lower(), round(float(r["calories"] or 0)))
            existing_signatures.add(sig)

        synced_count = 0
        for m in payload.meals:
            if not m.meal_name:
                continue
            m_date = m.date or datetime.utcnow().strftime("%Y-%m-%d")
            sig = (m_date, str(m.meal_name).strip().lower(), round(float(m.calories or 0)))
            
            if sig not in existing_signatures:
                ing_str = serialize_ingredients_field(m.ingredients)
                cursor.execute("""
                    INSERT INTO nutrition_logs (user_id, date, meal_name, calories, protein, fat, carbs, portion_grams, image_url, ingredients)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """, (
                    user_id,
                    m_date,
                    m.meal_name,
                    round(m.calories, 1),
                    round(m.protein, 1),
                    round(m.fat, 1),
                    round(m.carbs, 1),
                    round(float(m.portion_grams) if m.portion_grams is not None else 0.0, 1),
                    "",
                    ing_str
                ))
                existing_signatures.add(sig)
                synced_count += 1

        cursor.execute("""
            SELECT id, date, meal_name, calories, protein, fat, carbs, portion_grams, ingredients, created_at
            FROM nutrition_logs
            WHERE user_id IN (?, ?, 'default') OR ? = 'default'
            ORDER BY date DESC, id DESC;
        """, (user_id, alt_user_id, user_id))
        all_rows = [dict(r) for r in cursor.fetchall()]
        for r in all_rows:
            r["ingredients"] = parse_ingredients_field(r.get("ingredients"))

        profile = get_user_profile_dict(cursor, user_id=user_id, user_name=user_name)
        targets = calculate_daily_macro_targets(profile)

        days_map = {}
        for r in all_rows:
            d = r["date"]
            if d not in days_map:
                days_map[d] = {
                    "date": d,
                    "calories": 0.0,
                    "protein": 0.0,
                    "fat": 0.0,
                    "carbs": 0.0,
                    "meals": []
                }
            days_map[d]["calories"] = round(days_map[d]["calories"] + float(r["calories"] or 0), 1)
            days_map[d]["protein"] = round(days_map[d]["protein"] + float(r["protein"] or 0), 1)
            days_map[d]["fat"] = round(days_map[d]["fat"] + float(r["fat"] or 0), 1)
            days_map[d]["carbs"] = round(days_map[d]["carbs"] + float(r["carbs"] or 0), 1)
            days_map[d]["meals"].append(r)

        return {
            "status": "ok",
            "synced_count": synced_count,
            "targets": targets,
            "days": list(days_map.values())[:45],
            "total_logged_meals": len(all_rows),
            "all_meals": all_rows
        }

def analyze_food_image_with_gemini(image_data: str, hint: str = "", client_api_key: str = "") -> Optional[dict]:
    keys_to_try = []
    if (client_api_key or "").strip():
        keys_to_try.append(client_api_key.strip())
    if os.environ.get("GEMINI_API_KEY", "").strip():
        keys_to_try.append(os.environ.get("GEMINI_API_KEY", "").strip())
    if os.environ.get("GOOGLE_API_KEY", "").strip():
        keys_to_try.append(os.environ.get("GOOGLE_API_KEY", "").strip())

    if not keys_to_try or not image_data:
        return None

    # Parse base64
    mime_type = "image/jpeg"
    b64_str = image_data
    if "," in image_data:
        header, b64_str = image_data.split(",", 1)
        if ":" in header and ";" in header:
            mime_type = header.split(":")[1].split(";")[0]

    prompt = (
        "Ты профессиональный спортивный диетолог и нутрициолог с идеальным компьютерным зрением. "
        "Внимательно изучи прикрепленное фото еды или продукта. "
        "Определи, что именно находится на переднем плане или на тарелке/в банке/в чашке.\n"
        f"{'Пользователь добавил уточнение: ' + hint if hint else ''}\n"
        "Особое внимание:\n"
        "- Обращай пристальное внимание на текст, этикетки и надписи на упаковках, банках и контейнерах (например: консервированный тунец, рыбные консервы, йогурт, творог, соус, пачка протеина). Используй надписи и визуальный вид содержимого для максимально точной идентификации!\n"
        "- Если открыта консервная банка с рыбой или мясом (например, тунец) — точно идентифицируй как 'Консервированный тунец' (или тунец в собственном соку / в масле).\n"
        "Правила:\n"
        "1. Точное название блюда, продукта или напитка на русском языке.\n"
        "   - Если это продукт/блюдо (тунец консервированный, куриное филе, огурец, гречка, творог, стейк, яблоко) — укажи конкретное название.\n"
        "   - Если в чашке/стакане напиток (кофе, чай, вода, сок, протеиновый шейк) — определи тип напитка (например: 'Кофе американо', 'Чай черный', 'Вода питьевая', 'Капучино').\n"
        "   - Если на фото пустая посуда без еды и без напитка (пустая кружка, пустая тарелка) — укажи 'Пустая кружка / нет еды' и 0 ккал.\n"
        "2. Реалистично оцени вес порции на фото в граммах (например: стандартная банка тунца ~130-185г, половинка огурца ~50-80г, порция горячего ~250-350г, напиток в чашке ~200-300г/мл).\n"
        "3. Рассчитай пищевую ценность: калории (ккал), белки (г), жиры (г), углеводы (г) на 100 грамм продукта и суммарно на всю порцию на фото.\n"
        "4. Предложи 2-4 похожих или альтернативных продукта/блюда/напитка с примерными КБЖУ.\n"
        "5. Если блюдо составное (суп, салат, рагу, паста, сэндвич, второе блюдо с гарниром и соусом и т.д.) — обязательно перечисли его ингредиенты/состав в поле 'ingredients' (список объектов с полями name и weight_g, например: [{'name': 'Куриное филе', 'weight_g': 80}, {'name': 'Бульон', 'weight_g': 200}, {'name': 'Лапша', 'weight_g': 50}]). Если продукт простой — укажи 1 ингредиент.\n"
        "Ответь СТРОГО в формате JSON без markdown кодовых блоков (без ```json):\n"
        "{\n"
        '  "detected_dish": "Название",\n'
        '  "category": "Рыба и морепродукты",\n'
        '  "confidence": 0.98,\n'
        '  "portion_grams": 130,\n'
        '  "per_100g": {"calories": 116, "protein": 26.0, "fat": 1.0, "carbs": 0.0},\n'
        '  "total": {"calories": 151, "protein": 33.8, "fat": 1.3, "carbs": 0.0},\n'
        '  "breakdown": ["Тунец консервированный"],\n'
        '  "ingredients": [\n'
        '    {"name": "Тунец консервированный", "weight_g": 130}\n'
        '  ],\n'
        '  "alternatives": [\n'
        '    {"name": "Куриная грудка отварная", "portion_grams": 150, "calories": 248, "protein": 46.5, "fat": 5.4, "carbs": 0.0}\n'
        '  ]\n'
        "}"
    )

    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {
                        "inline_data": {
                            "mime_type": mime_type,
                            "data": b64_str
                        }
                    }
                ]
            }
        ],
        "generationConfig": {
            "response_mime_type": "application/json",
            "temperature": 0.1
        }
    }

    models = [
        "gemini-3.1-flash-lite-preview",
        "gemini-3-flash-preview",
        "gemini-3.5-flash",
        "gemini-3.6-flash",
        "gemini-3.8-flash"
    ]
    req_body = json.dumps(payload).encode("utf-8")

    for api_key in keys_to_try:
        for model in models:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
            req = urllib.request.Request(
                url,
                data=req_body,
                headers={"Content-Type": "application/json"}
            )
            for attempt in range(2):
                try:
                    with urllib.request.urlopen(req, timeout=18) as res:
                        if res.status == 200:
                            raw_data = json.loads(res.read().decode("utf-8"))
                            text = raw_data.get("candidates", [{}])[0].get("content", {}).get("parts", [{}])[0].get("text", "")
                            text = text.strip()
                            if text.startswith("```json"):
                                text = text[7:]
                            if text.startswith("```"):
                                text = text[3:]
                            if text.endswith("```"):
                                text = text[:-3]
                            parsed = json.loads(text.strip())
                            if "detected_dish" in parsed:
                                return parsed
                except urllib.error.HTTPError as he:
                    print(f"[Vision AI] Key {api_key[:6]}... Model {model} attempt {attempt} HTTP {he.code}: {he.reason}", file=sys.stderr)
                    if he.code in (400, 403):
                        break
                    if he.code == 503 and attempt == 0:
                        time.sleep(1.0)
                        continue
                    break
                except Exception as e:
                    print(f"[Vision AI] Model {model} attempt {attempt} error: {e}", file=sys.stderr)
                    break

    return None

def estimate_meal_from_text_with_gemini(text: str, client_api_key: str = "") -> Optional[dict]:
    keys_to_try = []
    if (client_api_key or "").strip():
        keys_to_try.append(client_api_key.strip())
    if os.environ.get("GEMINI_API_KEY", "").strip():
        keys_to_try.append(os.environ.get("GEMINI_API_KEY", "").strip())
    if os.environ.get("GOOGLE_API_KEY", "").strip():
        keys_to_try.append(os.environ.get("GOOGLE_API_KEY", "").strip())

    if not keys_to_try or not text:
        return None

    prompt = (
        "Ты профессиональный спортивный диетолог и нутрициолог. "
        "Пользователь вручную ввел описание блюда, продукта или своего приема пищи.\n"
        f"Текст пользователя: '{text}'\n"
        "Твоя задача:\n"
        "1. Сформулируй чистое, красивое название блюда на русском языке (например: 'Овсяная каша с бананом', 'Куриное филе с рисом', 'Творог 5% со сметаной').\n"
        "2. Реалистично оцени общий вес всей порции в граммах (если пользователь сам написал граммы, например '200г' или '2 штуки', используй его вес).\n"
        "3. Точно рассчитай макронутриенты: калории (ккал), белки (г), жиры (г), углеводы (г) суммарно на всю порцию и на 100 грамм.\n"
        "4. Предложи 2-4 похожих альтернативы.\n"
        "Ответь СТРОГО в формате JSON без markdown блоков (без ```json):\n"
        "{\n"
        '  "detected_dish": "Название блюда",\n'
        '  "portion_grams": 250,\n'
        '  "per_100g": {"calories": 130, "protein": 12.0, "fat": 3.0, "carbs": 14.0},\n'
        '  "total": {"calories": 325, "protein": 30.0, "fat": 7.5, "carbs": 35.0},\n'
        '  "confidence": 0.95,\n'
        '  "alternatives": [\n'
        '    {"name": "Другое блюдо", "portion_grams": 200, "calories": 250, "protein": 20.0, "fat": 5.0, "carbs": 25.0}\n'
        '  ]\n'
        "}"
    )

    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt}
                ]
            }
        ],
        "generationConfig": {
            "response_mime_type": "application/json",
            "temperature": 0.1
        }
    }

    models = [
        "gemini-2.5-flash",
        "gemini-3.1-flash-lite-preview",
        "gemini-3-flash-preview",
        "gemini-2.5-flash-preview-09-2025"
    ]
    req_body = json.dumps(payload).encode("utf-8")

    for api_key in keys_to_try:
        for model in models:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
            req = urllib.request.Request(
                url,
                data=req_body,
                headers={"Content-Type": "application/json"}
            )
            for attempt in range(2):
                try:
                    with urllib.request.urlopen(req, timeout=12) as res:
                        if res.status == 200:
                            raw_data = json.loads(res.read().decode("utf-8"))
                            resp_text = raw_data.get("candidates", [{}])[0].get("content", {}).get("parts", [{}])[0].get("text", "")
                            resp_text = resp_text.strip()
                            if resp_text.startswith("```json"):
                                resp_text = resp_text[7:]
                            if resp_text.startswith("```"):
                                resp_text = resp_text[3:]
                            if resp_text.endswith("```"):
                                resp_text = resp_text[:-3]
                            parsed = json.loads(resp_text.strip())
                            if "detected_dish" in parsed:
                                return parsed
                except urllib.error.HTTPError as he:
                    if he.code in (400, 403):
                        break
                    if he.code == 503 and attempt == 0:
                        time.sleep(1.0)
                        continue
                    break
                except Exception as e:
                    break

    return None

@app.post("/api/nutrition/analyze-photo")
def analyze_meal_photo(
    payload: PhotoAnalysisRequest,
    user_id: str = Depends(get_current_user_id)
):
    """
    Intelligent Food Recognition Analyzer powered by real Vision AI (Google Gemini Vision)
    with local culinary database fallback.
    """
    hint = (payload.hint or "").strip()
    filename = (payload.filename or "").strip()

    # 1. Real Vision AI with Google Gemini
    if payload.image_data:
        try:
            ai_result = analyze_food_image_with_gemini(
                image_data=payload.image_data,
                hint=hint,
                client_api_key=payload.api_key or ""
            )
            if ai_result and ai_result.get("detected_dish"):
                dish_name = ai_result.get("detected_dish")
                portion_g = float(ai_result.get("portion_grams") or 150)
                per_100 = ai_result.get("per_100g") or {"calories": 100, "protein": 5, "fat": 2, "carbs": 15}
                total = ai_result.get("total") or {
                    "calories": round(per_100.get("calories", 100) * (portion_g / 100.0)),
                    "protein": round(per_100.get("protein", 5) * (portion_g / 100.0), 1),
                    "fat": round(per_100.get("fat", 2) * (portion_g / 100.0), 1),
                    "carbs": round(per_100.get("carbs", 15) * (portion_g / 100.0), 1)
                }
                alternatives = []
                for alt in ai_result.get("alternatives") or []:
                    alt_g = float(alt.get("portion_grams") or portion_g)
                    alternatives.append({
                        "id": "alt_" + str(abs(hash(alt.get("name", ""))))[:8],
                        "name": alt.get("name", "Похожее блюдо"),
                        "portion_grams": alt_g,
                        "calories": round(float(alt.get("calories") or 0)),
                        "protein": round(float(alt.get("protein") or 0), 1),
                        "fat": round(float(alt.get("fat") or 0), 1),
                        "carbs": round(float(alt.get("carbs") or 0), 1)
                    })

                raw_ings = ai_result.get("ingredients") or []
                if not raw_ings:
                    raw_ings = [{"name": b} for b in ai_result.get("breakdown", [dish_name]) if b]
                clean_ings = []
                for item in raw_ings:
                    if isinstance(item, str) and item.strip():
                        clean_ings.append({"name": item.strip()})
                    elif isinstance(item, dict) and item.get("name"):
                        clean_ings.append(item)
                if not clean_ings:
                    clean_ings = [{"name": dish_name}]

                return {
                    "status": "success",
                    "source": "gemini_vision",
                    "detected_dish": dish_name,
                    "category": ai_result.get("category", "Питание"),
                    "confidence": float(ai_result.get("confidence") or 0.96),
                    "portion_grams": portion_g,
                    "per_100g": per_100,
                    "total": total,
                    "breakdown": ai_result.get("breakdown", [dish_name]),
                    "ingredients": clean_ings,
                    "alternatives": alternatives
                }
        except Exception as e:
            print(f"[Vision AI] Unexpected error: {e}", file=sys.stderr)

    # 2. Heuristic fallback matching against fitness culinary catalog
    hint_lower = hint.lower()
    filename_lower = filename.lower()
    matched_food = None
    for item in FITNESS_FOOD_DATABASE:
        if any(kw in hint_lower or kw in filename_lower for kw in item["keywords"]):
            matched_food = item
            break

    if not matched_food:
        dish_title = hint if hint else ("Блюдо с фото (уточните)" if payload.image_data else "Не определено")
        return {
            "status": "success",
            "source": "manual_prompt",
            "detected_dish": dish_title,
            "category": "Основное",
            "confidence": 0.5,
            "portion_grams": 150,
            "per_100g": {
                "calories": 130,
                "protein": 15.0,
                "fat": 5.0,
                "carbs": 6.0
            },
            "total": {
                "calories": 195,
                "protein": 22.5,
                "fat": 7.5,
                "carbs": 9.0
            },
            "breakdown": [dish_title],
            "ingredients": [{"name": dish_title}],
            "alternatives": [
                {
                    "id": "tuna_alt",
                    "name": "Тунец консервированный (130г)",
                    "portion_grams": 130,
                    "calories": 151,
                    "protein": 33.8,
                    "fat": 1.3,
                    "carbs": 0.0
                },
                {
                    "id": "chicken_alt",
                    "name": "Куриное филе с рисом (250г)",
                    "portion_grams": 250,
                    "calories": 312,
                    "protein": 36.2,
                    "fat": 4.5,
                    "carbs": 37.5
                },
                {
                    "id": "cottage_alt",
                    "name": "Творог 5% (150г)",
                    "portion_grams": 150,
                    "calories": 182,
                    "protein": 25.5,
                    "fat": 7.5,
                    "carbs": 4.5
                },
                {
                    "id": "eggs_alt",
                    "name": "Яйца вареные (2 шт)",
                    "portion_grams": 110,
                    "calories": 155,
                    "protein": 12.6,
                    "fat": 10.6,
                    "carbs": 1.1
                }
            ]
        }

    serving_g = matched_food["serving_default_g"]
    mult = serving_g / 100.0
    calc_kcal = round(matched_food["cal_per_100g"] * mult)
    calc_protein = round(matched_food["protein_per_100g"] * mult, 1)
    calc_fat = round(matched_food["fat_per_100g"] * mult, 1)
    calc_carbs = round(matched_food["carbs_per_100g"] * mult, 1)

    alternatives = [f for f in FITNESS_FOOD_DATABASE if f["id"] != matched_food["id"]][:4]

    return {
        "status": "success",
        "source": "database_fallback",
        "detected_dish": matched_food["name"],
        "category": matched_food["category"],
        "confidence": 0.94 if hint else 0.88,
        "portion_grams": serving_g,
        "per_100g": {
            "calories": matched_food["cal_per_100g"],
            "protein": matched_food["protein_per_100g"],
            "fat": matched_food["fat_per_100g"],
            "carbs": matched_food["carbs_per_100g"]
        },
        "total": {
            "calories": calc_kcal,
            "protein": calc_protein,
            "fat": calc_fat,
            "carbs": calc_carbs
        },
        "ingredients": [{"name": matched_food["name"]}],
        "alternatives": [
            {
                "id": a["id"],
                "name": a["name"],
                "portion_grams": a["serving_default_g"],
                "calories": round(a["cal_per_100g"] * (a["serving_default_g"] / 100.0)),
                "protein": round(a["protein_per_100g"] * (a["serving_default_g"] / 100.0), 1),
                "fat": round(a["fat_per_100g"] * (a["serving_default_g"] / 100.0), 1),
                "carbs": round(a["carbs_per_100g"] * (a["serving_default_g"] / 100.0), 1)
            }
            for a in alternatives
        ]
    }

@app.get("/api/nutrition/recipes")
def get_onlyfits_recipes(category: Optional[str] = None, q: Optional[str] = None):
    """
    Returns pre-calculated Onlyfits fitness recipes with category and query filtering.
    """
    results = ONLYFITS_RECIPES_DATABASE
    if category and category.lower() not in ["all", "все"]:
        cat = category.lower().strip()
        results = [r for r in results if r.get("category", "").lower() == cat or cat in r.get("category_label", "").lower()]
    
    if q and q.strip():
        query = q.strip().lower()
        matched = []
        for r in results:
            if query in r["name"].lower():
                matched.append(r)
            elif any(query in kw or kw in query for kw in r.get("keywords", [])):
                matched.append(r)
            elif any(query in ing.lower() for ing in r.get("ingredients", [])):
                matched.append(r)
        results = matched

    return results

@app.get("/api/nutrition/foods")
def get_nutrition_foods_catalog(q: Optional[str] = None):
    """
    Returns search matches from the fitness food database for fast manual autocomplete.
    """
    if not q or not q.strip():
        return FITNESS_FOOD_DATABASE[:30]

    query = q.strip().lower()
    matches = []
    for item in FITNESS_FOOD_DATABASE:
        if query in item["name"].lower():
            matches.append(item)
        elif any(kw in query or query in kw for kw in item.get("keywords", [])):
            matches.append(item)
        elif query in item.get("category", "").lower():
            matches.append(item)
    return matches[:25]

@app.post("/api/nutrition/estimate-text")
def estimate_meal_text(payload: TextMealEstimateRequest, user_id: str = Depends(get_current_user_id)):
    """
    Estimates KBJU and portion size from a natural language meal description
    using Gemini AI with fallback to database matching.
    """
    text = (payload.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Текст блюда не может быть пустым")

    # 1. Try Gemini Text AI
    try:
        ai_res = estimate_meal_from_text_with_gemini(text, payload.client_api_key or "")
        if ai_res and ai_res.get("detected_dish"):
            ai_res["source"] = "gemini_text_ai"
            raw_ings = ai_res.get("ingredients") or ai_res.get("breakdown") or [ai_res.get("detected_dish")]
            clean_ings = []
            for item in raw_ings:
                if isinstance(item, str) and item.strip():
                    clean_ings.append({"name": item.strip()})
                elif isinstance(item, dict) and item.get("name"):
                    clean_ings.append(item)
            ai_res["ingredients"] = clean_ings or [{"name": ai_res.get("detected_dish")}]
            return ai_res
    except Exception as e:
        print(f"[Text AI] error: {e}", file=sys.stderr)

    # 2. Fallback to FITNESS_FOOD_DATABASE matching
    text_lower = text.lower()
    matched_food = None
    for item in FITNESS_FOOD_DATABASE:
        if any(kw in text_lower for kw in item.get("keywords", [])) or item["name"].lower() in text_lower or text_lower in item["name"].lower():
            matched_food = item
            break

    # Extract user grams if mentioned (e.g. "200г", "150 г", "250g")
    user_portion = None
    import re
    match = re.search(r"(\d{2,4})\s*(?:г|g|грамм)", text_lower)
    if match:
        user_portion = float(match.group(1))

    if matched_food:
        portion = user_portion or float(matched_food.get("serving_default_g", 150))
        mult = portion / 100.0
        cal_100 = float(matched_food.get("cal_per_100g", 120))
        p_100 = float(matched_food.get("protein_per_100g", 10))
        f_100 = float(matched_food.get("fat_per_100g", 3))
        c_100 = float(matched_food.get("carbs_per_100g", 15))
        return {
            "status": "success",
            "source": "database_match",
            "detected_dish": matched_food["name"],
            "portion_grams": round(portion),
            "per_100g": {"calories": cal_100, "protein": p_100, "fat": f_100, "carbs": c_100},
            "total": {
                "calories": round(cal_100 * mult),
                "protein": round(p_100 * mult, 1),
                "fat": round(f_100 * mult, 1),
                "carbs": round(c_100 * mult, 1)
            },
            "alternatives": [
                {
                    "id": a["id"],
                    "name": a["name"],
                    "portion_grams": a["serving_default_g"],
                    "calories": round(a["cal_per_100g"] * (a["serving_default_g"] / 100.0)),
                    "protein": round(a["protein_per_100g"] * (a["serving_default_g"] / 100.0), 1),
                    "fat": round(a["fat_per_100g"] * (a["serving_default_g"] / 100.0), 1),
                    "carbs": round(a["carbs_per_100g"] * (a["serving_default_g"] / 100.0), 1)
                }
                for a in [f for f in FITNESS_FOOD_DATABASE if f["id"] != matched_food["id"]][:3]
            ]
        }

    # Generic sports meal fallback
    portion = user_portion or 200.0
    mult = portion / 100.0
    return {
        "status": "success",
        "source": "generic_fallback",
        "detected_dish": text.capitalize(),
        "portion_grams": round(portion),
        "per_100g": {"calories": 140, "protein": 12.0, "fat": 4.0, "carbs": 14.0},
        "total": {
            "calories": round(140 * mult),
            "protein": round(12.0 * mult, 1),
            "fat": round(4.0 * mult, 1),
            "carbs": round(14.0 * mult, 1)
        },
        "ingredients": [{"name": text.capitalize()}],
        "alternatives": [
            {
                "id": a["id"],
                "name": a["name"],
                "portion_grams": a["serving_default_g"],
                "calories": round(a["cal_per_100g"] * (a["serving_default_g"] / 100.0)),
                "protein": round(a["protein_per_100g"] * (a["serving_default_g"] / 100.0), 1),
                "fat": round(a["fat_per_100g"] * (a["serving_default_g"] / 100.0), 1),
                "carbs": round(a["carbs_per_100g"] * (a["serving_default_g"] / 100.0), 1)
            }
            for a in FITNESS_FOOD_DATABASE[:3]
        ]
    }


# ==========================================
# 🍎 APPLE HEALTH / DAILY METRICS API
# ==========================================

class HealthSyncRequest(BaseModel):
    user_id: Optional[str] = None
    token: Optional[str] = None
    steps: Optional[Union[int, float, str]] = None
    sleep_hours: Optional[Union[int, float, str]] = None
    sleep: Optional[Union[int, float, str]] = None
    active_calories: Optional[Union[int, float, str]] = None
    calories: Optional[Union[int, float, str]] = None
    kcal: Optional[Union[int, float, str]] = None
    steps_target: Optional[Union[int, str]] = None
    sleep_target: Optional[Union[float, str]] = None
    active_calories_target: Optional[Union[int, str]] = None
    date: Optional[str] = None
    source: Optional[str] = "apple_health"
    notify: Optional[Union[bool, int, str]] = False


@app.get("/api/health/sync")
@app.post("/api/health/sync")
async def sync_health_metrics(
    request: Request,
    payload: Optional[HealthSyncRequest] = None,
    user_id: Optional[str] = None,
    steps: Optional[Union[int, str]] = None,
    sleep: Optional[Union[float, str]] = None,
    calories: Optional[Union[int, str]] = None,
    notify: Optional[Union[bool, int, str]] = False
):
    """
    Accepts health metrics from Apple Shortcuts, WebApp, or external webhooks.
    Works seamlessly with JSON body, query params, or URL-encoded form data.
    """
    body_data = {}
    if payload:
        body_data = payload.dict(exclude_unset=True)
    else:
        try:
            raw_json = await request.json()
            if isinstance(raw_json, dict):
                body_data = raw_json
        except Exception:
            pass

    _safe_params = {k: v for k, v in request.query_params.items() if k != "token"}
    _safe_body = {k: v for k, v in body_data.items() if k != "token"}
    print(f"[HEALTH SYNC] From {request.client.host if request.client else 'unknown'}: params={_safe_params}, body={_safe_body}")

    # Resolve user_id: proven identity (initData / session token, incl. "token" in body) first
    uid = resolve_authenticated_user_id(request)
    if not uid and body_data.get("token"):
        uid = verify_session_token(str(body_data.get("token")))
    if not uid:
        if auth_required():
            raise HTTPException(status_code=401, detail="Нужен token: скопируйте ссылку для Shortcuts в приложении")
        uid = (
            body_data.get("user_id") or
            user_id or
            request.headers.get("x-telegram-user-id") or
            "591306946"
        )
    uid = str(uid).strip()

    # Resolve target date
    req_date = body_data.get("date") or request.query_params.get("date")
    if not req_date:
        req_date = datetime.now().strftime("%Y-%m-%d")

    # Resolve steps
    raw_steps = body_data.get("steps") if body_data.get("steps") is not None else (
        steps if steps is not None else request.query_params.get("steps")
    )
    final_steps = None
    if raw_steps is not None and str(raw_steps).strip():
        try:
            clean_str = str(raw_steps).replace(",", ".").replace(" ", "").strip()
            final_steps = int(round(float(clean_str)))
        except Exception:
            final_steps = None

    # Resolve sleep (hours)
    raw_sleep = (
        body_data.get("sleep_hours") if body_data.get("sleep_hours") is not None else (
            body_data.get("sleep") if body_data.get("sleep") is not None else (
                sleep if sleep is not None else request.query_params.get("sleep")
            )
        )
    )
    final_sleep = None
    if raw_sleep is not None and str(raw_sleep).strip():
        try:
            clean_sleep = float(str(raw_sleep).replace(",", ".").strip())
            # Convert minutes to hours if value > 24
            if clean_sleep > 24.0:
                clean_sleep = round(clean_sleep / 60.0, 1)
            final_sleep = round(clean_sleep, 2)
        except Exception:
            final_sleep = None

    # Resolve active calories
    raw_cal = (
        body_data.get("active_calories") if body_data.get("active_calories") is not None else (
            body_data.get("calories") if body_data.get("calories") is not None else (
                body_data.get("kcal") if body_data.get("kcal") is not None else (
                    calories if calories is not None else request.query_params.get("calories")
                )
            )
        )
    )
    final_cal = None
    if raw_cal is not None and str(raw_cal).strip():
        try:
            clean_cal = str(raw_cal).replace(",", ".").replace(" ", "").strip()
            final_cal = int(round(float(clean_cal)))
        except Exception:
            final_cal = None

    source = body_data.get("source") or request.query_params.get("source") or "apple_health"
    steps_tgt = body_data.get("steps_target") or request.query_params.get("steps_target")
    sleep_tgt = body_data.get("sleep_target") or request.query_params.get("sleep_target")
    cal_tgt = body_data.get("active_calories_target") or request.query_params.get("active_calories_target")

    with get_db() as conn:
        res = upsert_health_metrics(
            conn,
            user_id=uid,
            date=req_date,
            steps=final_steps,
            sleep_hours=final_sleep,
            active_calories=final_cal,
            steps_target=steps_tgt,
            sleep_target=sleep_tgt,
            active_calories_target=cal_tgt,
            source=source
        )

    # Optional Telegram push notification
    notify_flag = (
        body_data.get("notify") or 
        notify or 
        request.query_params.get("notify")
    )
    should_notify = str(notify_flag).lower() in ["1", "true", "yes"]
    if should_notify:
        try:
            token_path = os.path.join(os.path.dirname(__file__), "bot_token.txt")
            if os.path.exists(token_path):
                with open(token_path, "r", encoding="utf-8") as f:
                    bot_tok = f.read().strip()
                if bot_tok:
                    chat_id = int(uid.replace("tg_", "")) if uid.replace("tg_", "").isdigit() else None
                    if chat_id:
                        msg_text = (
                            f"🍏 *Apple Health синхронизировано!*\n\n"
                            f"👟 Шаги: *{res.get('steps', 0):,}* / {res.get('steps_target', 10000):,}\n"
                            f"🌙 Сон: *{res.get('sleep_hours', 0.0)} ч* / {res.get('sleep_target', 8.0)} ч\n"
                            f"🔥 Калории: *{res.get('active_calories', 0)}* / {res.get('active_calories_target', 600)} ккал"
                        )
                        import urllib.request, json
                        pld = json.dumps({"chat_id": chat_id, "text": msg_text, "parse_mode": "Markdown"}).encode("utf-8")
                        r = urllib.request.Request(f"https://api.telegram.org/bot{bot_tok}/sendMessage", data=pld, headers={"Content-Type": "application/json"})
                        urllib.request.urlopen(r, timeout=4)
        except Exception:
            pass

    return {
        "ok": True,
        "message": "Health metrics synced successfully",
        "data": res
    }


@app.get("/api/health/today")
def get_today_health_metrics(
    user_id: Optional[str] = None,
    date: Optional[str] = None,
    header_uid: str = Depends(get_current_user_id)
):
    uid = user_id or header_uid or "591306946"
    target_date = date or datetime.now().strftime("%Y-%m-%d")
    with get_db() as conn:
        metrics = get_health_metrics_for_date(conn, uid, target_date)
        if metrics:
            return {
                "ok": True,
                "is_synced": True,
                **metrics
            }
        return {
            "ok": True,
            "is_synced": False,
            "user_id": uid,
            "date": target_date,
            "steps": 0,
            "steps_target": 10000,
            "sleep_hours": 0.0,
            "sleep_target": 8.0,
            "active_calories": 0,
            "active_calories_target": 600,
            "source": "manual",
            "updated_at": None
        }


@app.get("/api/health/history")
def get_health_metrics_history(
    user_id: Optional[str] = None,
    days: int = 30,
    header_uid: str = Depends(get_current_user_id)
):
    uid = user_id or header_uid or "591306946"
    with get_db() as conn:
        return get_health_history(conn, uid, limit=days)


STATIC_DIR = os.path.join(os.path.dirname(__file__), "static")
os.makedirs(STATIC_DIR, exist_ok=True)

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

_frontend_build_cache = {"key": None, "build": None}


def _frontend_source_hashes():
    """Must match build_frontend.py's source_hashes()."""
    import hashlib
    import re as _re
    with open(os.path.join(STATIC_DIR, "app.js"), "rb") as f:
        app_js = f.read().replace(b"\r\n", b"\n")
    with open(os.path.join(STATIC_DIR, "index.html"), "rb") as f:
        index_html = _re.sub(rb"\?v=\d+", b"", f.read().replace(b"\r\n", b"\n"))
    return hashlib.sha256(app_js).hexdigest(), hashlib.sha256(app_js + b"\0" + index_html).hexdigest()


def _current_frontend_build() -> Optional[dict]:
    """The prebuilt JS/CSS from build_frontend.py, but only if they match the current sources."""
    paths = [os.path.join(STATIC_DIR, p) for p in ("app.js", "index.html", os.path.join("build", "build.json"))]
    try:
        key = tuple(os.path.getmtime(p) for p in paths)
    except OSError:
        return None
    if _frontend_build_cache["key"] == key:
        return _frontend_build_cache["build"]
    build = None
    try:
        with open(paths[2], "r", encoding="utf-8") as f:
            info = json.load(f)
        js_sha, css_sha = _frontend_source_hashes()
        files_exist = all(os.path.exists(os.path.join(STATIC_DIR, "build", info[k])) for k in ("js", "css"))
        if files_exist and info.get("app_js_sha256") == js_sha:
            build = {"js": info["js"], "css": info["css"] if info.get("css_sources_sha256") == css_sha else None}
        elif files_exist:
            print("[Frontend] build is stale (app.js changed): run `python build_frontend.py`. Using in-browser Babel.")
    except Exception as e:
        print(f"[Frontend] no usable build ({e}), using in-browser Babel")
    _frontend_build_cache.update(key=key, build=build)
    return build


def _render_index_html(auth: Optional[str]) -> str:
    import re as _re
    with open(os.path.join(STATIC_DIR, "index.html"), "r", encoding="utf-8") as f:
        page = f.read()
    build = _current_frontend_build()
    if build:
        page = _re.sub(r"<!-- BUILD:BABEL -->.*?<!-- /BUILD:BABEL -->", "", page, count=1, flags=_re.S)
        page = _re.sub(r"<!-- BUILD:APP -->.*?<!-- /BUILD:APP -->",
                       f'<script src="/static/build/{build["js"]}"></script>', page, count=1, flags=_re.S)
        if build["css"]:
            page = _re.sub(r"<!-- BUILD:TAILWIND-CDN -->.*?<!-- /BUILD:TAILWIND-CDN -->",
                           f'<link rel="stylesheet" href="/static/build/{build["css"]}">', page, count=1, flags=_re.S)
    if auth and verify_session_token(auth):
        # iOS reads the manifest once, at page load: link the personal one (start_url carries the token)
        # right in the HTML so "Add to Home Screen" creates an app that is already signed in.
        personal = "/manifest.json?auth=" + urllib.parse.quote(auth, safe="")
        page = page.replace('<link rel="manifest" href="/manifest.json">', f'<link rel="manifest" href="{personal}">', 1)
    return page


@app.get("/")
def serve_index(auth: Optional[str] = None):
    from fastapi.responses import HTMLResponse
    no_cache = {
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0"
    }
    if os.path.exists(os.path.join(STATIC_DIR, "index.html")):
        return HTMLResponse(_render_index_html(auth), headers=no_cache)
    return {"message": "GymTracker PWA Backend Running"}

@app.get("/manifest.json")
def serve_manifest(auth: Optional[str] = None):
    manifest_path = os.path.join(STATIC_DIR, "manifest.json")
    if not auth or not verify_session_token(auth):
        return FileResponse(manifest_path, media_type="application/manifest+json")
    # Personal manifest: the installed home-screen app starts already signed in
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)
    manifest["start_url"] = "/?auth=" + urllib.parse.quote(auth, safe="")
    manifest["id"] = "/"
    return JSONResponse(manifest, media_type="application/manifest+json", headers={"Cache-Control": "no-store"})

@app.get("/sw.js")
def serve_sw():
    return FileResponse(
        os.path.join(STATIC_DIR, "sw.js"),
        media_type="application/javascript",
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0"
        }
    )

@app.get("/healthz")
def healthz():
    return {"status": "ok"}

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run(app, host="0.0.0.0", port=port)

