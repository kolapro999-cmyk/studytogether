"""
StudyTogether — «Платформа для совместного изучения».

Бэкенд: Python 3 + FastAPI + SQLite (структура таблиц совпадает с PostgreSQL-схемой
из schema.sql). Запуск:  python main.py  или  uvicorn main:app --reload

Роли:
  • student   — обычные студенты, входят без пароля (демо);
  • moderator — администратор/создатель комнаты «Юлин Николай», вход только с паролем,
                который передаётся в заголовке X-Admin-Token (получается через /api/auth/admin).
"""
from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
import sqlite3
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "studytogether.db"
UPLOAD_DIR = BASE_DIR / "uploads"
STATIC_DIR = BASE_DIR / "static"
STUDENTS_FILE = BASE_DIR / "students.json"

MAX_FILE_SIZE = 26_214_400  # 25 МиБ
MAX_TITLE_LEN = 200
MIN_TITLE_LEN = 3
MAX_COMMENT_LEN = 2000

# Администратор / модератор комнаты (единственный).
ADMIN_NAME = "Юлин Николай"
ADMIN_EMAIL = "kolapro999@gmail.com"
ADMIN_PASSWORD = "kola2000"
ADMIN_PASSWORD_HASH = "pbkdf2_sha256$120000$"  # соль и хеш добавляются при инициализации

# Расширение -> (канонический тип, набор допустимых MIME-типов)
ALLOWED_FILE_TYPES: dict[str, tuple[str, set[str]]] = {
    "pdf": ("pdf", {"application/pdf"}),
    "docx": (
        "docx",
        {"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
         "application/zip", "application/octet-stream"},
    ),
    "png": ("png", {"image/png"}),
    "jpg": ("jpg", {"image/jpeg", "image/jpg", "image/pjpeg"}),
    "jpeg": ("jpg", {"image/jpeg", "image/jpg", "image/pjpeg"}),
}
ALLOWED_EXTENSIONS_LABEL = "PDF, DOCX, PNG, JPG"

app = FastAPI(title="StudyTogether", version="2.0.0")


# ---------------------------------------------------------------------------
#  Работа с БД
# ---------------------------------------------------------------------------
def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def normalize(text: str | None) -> str:
    """Убирает пробелы по краям и приводит строку к нижнему регистру (Unicode-safe)."""
    return unicodedata.normalize("NFC", (text or "").strip()).casefold()


def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode(), 120_000)
    return f"pbkdf2_sha256$120000${salt}${digest.hex()}"


def check_password(password: str, stored: str) -> bool:
    try:
        _, iterations, salt, digest = stored.split("$")
        calc = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode(), int(iterations))
        return hmac.compare_digest(calc.hex(), digest)
    except (ValueError, AttributeError):
        return False


def make_invite_code(conn: sqlite3.Connection) -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:
        code = "".join(secrets.choice(alphabet) for _ in range(8))
        if not conn.execute("SELECT 1 FROM Rooms WHERE invite_code = ?", (code,)).fetchone():
            return code


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS Users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name     VARCHAR(120) NOT NULL,
    email         VARCHAR(160) NOT NULL UNIQUE,
    role          VARCHAR(20)  NOT NULL DEFAULT 'student'
                  CHECK (role IN ('student', 'moderator')),
    password_hash VARCHAR(200),
    created_at    TIMESTAMP    NOT NULL
);

CREATE TABLE IF NOT EXISTS Rooms (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    title       VARCHAR(160) NOT NULL,
    description TEXT         NOT NULL DEFAULT '',
    subject     VARCHAR(120) NOT NULL DEFAULT '',
    invite_code VARCHAR(16)  NOT NULL UNIQUE,
    owner_id    INTEGER      NOT NULL REFERENCES Users (id) ON DELETE RESTRICT,
    created_at  TIMESTAMP    NOT NULL
);

CREATE TABLE IF NOT EXISTS RoomMembers (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id     INTEGER      NOT NULL REFERENCES Rooms (id) ON DELETE CASCADE,
    user_id     INTEGER      NOT NULL REFERENCES Users (id) ON DELETE CASCADE,
    role        VARCHAR(20)  NOT NULL DEFAULT 'student'
                CHECK (role IN ('student', 'moderator')),
    joined_at   TIMESTAMP    NOT NULL,
    UNIQUE (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS Topics (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id     INTEGER      NOT NULL REFERENCES Rooms (id) ON DELETE CASCADE,
    title       VARCHAR(160) NOT NULL,
    description TEXT         NOT NULL DEFAULT '',
    position    INTEGER      NOT NULL DEFAULT 0,
    created_at  TIMESTAMP    NOT NULL
);

CREATE TABLE IF NOT EXISTS Materials (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_id    INTEGER      NOT NULL REFERENCES Topics (id) ON DELETE CASCADE,
    author_id   INTEGER      NOT NULL REFERENCES Users (id) ON DELETE RESTRICT,
    title       VARCHAR(200) NOT NULL,
    content     TEXT         NOT NULL DEFAULT '',
    file_path   VARCHAR(500),
    file_type   VARCHAR(20),
    file_size   INTEGER      CHECK (file_size IS NULL OR file_size <= 26214400),
    is_verified BOOLEAN      NOT NULL DEFAULT 0,
    verified_by INTEGER      REFERENCES Users (id) ON DELETE SET NULL,
    verified_at TIMESTAMP,
    created_at  TIMESTAMP    NOT NULL
);

CREATE TABLE IF NOT EXISTS Flashcards (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_id    INTEGER      NOT NULL REFERENCES Topics (id) ON DELETE CASCADE,
    question    TEXT         NOT NULL,
    answer      TEXT         NOT NULL,
    created_by  INTEGER      REFERENCES Users (id) ON DELETE SET NULL,
    created_at  TIMESTAMP    NOT NULL
);

CREATE TABLE IF NOT EXISTS UserProgress (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER      NOT NULL REFERENCES Users (id) ON DELETE CASCADE,
    topic_id     INTEGER      NOT NULL REFERENCES Topics (id) ON DELETE CASCADE,
    is_completed BOOLEAN      NOT NULL DEFAULT 0,
    completed_at TIMESTAMP,
    updated_at   TIMESTAMP    NOT NULL,
    UNIQUE (user_id, topic_id)
);

CREATE TABLE IF NOT EXISTS Comments (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    material_id INTEGER      NOT NULL REFERENCES Materials (id) ON DELETE CASCADE,
    topic_id    INTEGER      NOT NULL REFERENCES Topics (id) ON DELETE CASCADE,
    author_id   INTEGER      NOT NULL REFERENCES Users (id) ON DELETE CASCADE,
    parent_id   INTEGER      REFERENCES Comments (id) ON DELETE CASCADE,
    body        TEXT         NOT NULL,
    created_at  TIMESTAMP    NOT NULL
);
"""


def init_db() -> None:
    UPLOAD_DIR.mkdir(exist_ok=True)
    conn = get_db()
    try:
        conn.executescript(SCHEMA_SQL)
        count = conn.execute("SELECT COUNT(*) AS c FROM Users").fetchone()["c"]
        if count == 0:
            seed_db(conn)
        conn.commit()
    finally:
        conn.close()


def seed_db(conn: sqlite3.Connection) -> None:
    """Демонстрационные данные при первом запуске."""
    ts = now_iso()
    students: list[dict] = json.loads(STUDENTS_FILE.read_text(encoding="utf-8"))

    admin_id = conn.execute(
        "INSERT INTO Users (full_name, email, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
        (ADMIN_NAME, ADMIN_EMAIL, "moderator", hash_password(ADMIN_PASSWORD), ts),
    ).lastrowid

    student_ids: list[int] = []
    for s in students:
        student_ids.append(
            conn.execute(
                "INSERT INTO Users (full_name, email, role, password_hash, created_at) "
                "VALUES (?, ?, 'student', NULL, ?)",
                (s["full_name"], s["email"], ts),
            ).lastrowid
        )

    room_id = conn.execute(
        """INSERT INTO Rooms (title, description, subject, invite_code, owner_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?)""",
        (
            "Базы данных - Экзамен",
            "Общая подготовка к экзамену по базам данных: конспекты, нормальные формы и SQL.",
            "Базы данных",
            make_invite_code(conn),
            admin_id,
            ts,
        ),
    ).lastrowid

    # В комнате — администратор и все 23 студента
    conn.execute(
        "INSERT INTO RoomMembers (room_id, user_id, role, joined_at) VALUES (?, ?, 'moderator', ?)",
        (room_id, admin_id, ts),
    )
    conn.executemany(
        "INSERT INTO RoomMembers (room_id, user_id, role, joined_at) VALUES (?, ?, 'student', ?)",
        [(room_id, sid, ts) for sid in student_ids],
    )

    def sid(name: str) -> int:
        idx = next(i for i, s in enumerate(students) if s["full_name"] == name)
        return student_ids[idx]

    topics = [
        ("Реляционная модель данных",
         "Отношения, кортежи, атрибуты, ключи. Целостность сущностей и ссылочная целостность."),
        ("SQL: запросы и соединения",
         "SELECT, WHERE, GROUP BY, HAVING, INNER и OUTER JOIN, подзапросы."),
        ("Нормальные формы",
         "1НФ, 2НФ, 3НФ, BCNF. Устранение избыточности и аномалий обновления."),
        ("Индексы и оптимизация",
         "B-деревья, хеш-индексы, планы выполнения, EXPLAIN, стоимость запросов."),
    ]
    topic_ids: list[int] = []
    for position, (title, description) in enumerate(topics, start=1):
        topic_ids.append(
            conn.execute(
                """INSERT INTO Topics (room_id, title, description, position, created_at)
                   VALUES (?, ?, ?, ?, ?)""",
                (room_id, title, description, position, ts),
            ).lastrowid
        )

    materials = [
        (topic_ids[0], sid("Айдобаев Кирилл"),
         "Конспект: первичные и внешние ключи",
         "Первичный ключ однозначно идентифицирует кортеж и не может быть NULL. "
         "Внешний ключ ссылается на первичный ключ другой таблицы и обеспечивает "
         "ссылочную целостность. Нарушение внешнего ключа ловится при вставке и удалении.",
         1),
        (topic_ids[0], sid("Бережная Кира"),
         "Схема связей и кардинальность",
         "Один к одному (1:1), один ко многим (1:N), многие ко многим (M:N) — "
         "последняя реализуется через связующую таблицу.",
         1),
        (topic_ids[1], sid("Головко Дана"),
         "Шпаргалка по JOIN",
         "INNER JOIN оставляет только совпавшие строки. LEFT JOIN — все строки левой таблицы "
         "и совпадения справа. RIGHT и FULL JOIN — зеркальные и полные соединения.",
         0),
    ]
    material_ids: list[int] = []
    for topic_id, author_id, title, content, verified in materials:
        material_ids.append(
            conn.execute(
                """INSERT INTO Materials (topic_id, author_id, title, content, is_verified,
                                          verified_by, verified_at, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (topic_id, author_id, title, content, verified,
                 admin_id if verified else None, ts if verified else None, ts),
            ).lastrowid
        )

    conn.executemany(
        """INSERT INTO Flashcards (topic_id, question, answer, created_by, created_at)
           VALUES (?, ?, ?, ?, ?)""",
        [
            (topic_ids[0], "Чем первичный ключ отличается от уникального индекса?",
             "Первичный ключ создаёт ограничение уникальности и NOT NULL и обычно "
             "является кластеризованным; уникальный индекс тоже запрещает дубли, "
             "но допускает NULL, если не задан явно NOT NULL.",
             sid("Макеева Анна"), ts),
            (topic_ids[1], "В чём разница между WHERE и HAVING?",
             "WHERE фильтрует строки до группировки, HAVING — сгруппированные "
             "результаты после GROUP BY и может опираться на агрегаты.",
             sid("Воронов Александр"), ts),
            (topic_ids[2], "Что означает, что таблица находится в 3НФ?",
             "Таблица во 2НФ, и все неключевые атрибуты не зависят транзитивно "
             "от первичного ключа — каждый неключевой атрибут зависит только от ключа.",
             sid("Цепин Ярослав"), ts),
        ],
    )

    # Отметки прогресса у разных студентов
    progress = [
        ("Айдобаев Кирилл", 0),
        ("Айдобаев Кирилл", 1),
        ("Бережная Кира", 0),
        ("Головко Дана", 0),
        ("Макеева Анна", 0),
        ("Макеева Анна", 2),
        ("Цепин Ярослав", 2),
        ("Пушкин Илья", 1),
        ("Яновский Андрей", 0),
        ("Яновский Андрей", 1),
        ("Яновский Андрей", 2),
    ]
    conn.executemany(
        """INSERT OR IGNORE INTO UserProgress (user_id, topic_id, is_completed, completed_at, updated_at)
           VALUES (?, ?, 1, ?, ?)""",
        [(sid(name), topic_ids[idx], ts, ts) for name, idx in progress],
    )

    conn.executemany(
        """INSERT INTO Comments (material_id, topic_id, author_id, parent_id, body, created_at)
           VALUES (?, ?, ?, NULL, ?, ?)""",
        [
            (material_ids[0], topic_ids[0], sid("Кузнецов Никита"),
             "Спасибо! Очень помог пример с нарушением внешнего ключа на экзамене.", ts),
            (material_ids[0], topic_ids[0], sid("Лобанова Ирина"),
             "Добавьте, пожалуйста, про составной первичный ключ.", ts),
            (material_ids[2], topic_ids[1], sid("Нескуба Данила"),
             "Можно ли приложить скриншот плана выполнения для FULL JOIN?", ts),
        ],
    )


# ---------------------------------------------------------------------------
#  Авторизация и валидация
# ---------------------------------------------------------------------------
def require_user(conn: sqlite3.Connection, user_id: int) -> sqlite3.Row:
    user = conn.execute("SELECT * FROM Users WHERE id = ?", (user_id,)).fetchone()
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден.")
    return user


def require_admin(conn: sqlite3.Connection, token: str | None) -> sqlite3.Row:
    """Проверяет пароль администратора. Возвращает администратора или 401."""
    if not token:
        raise HTTPException(
            status_code=401,
            detail="Для этого действия войдите как администратор «Юлин Николай».",
        )
    admin = conn.execute("SELECT * FROM Users WHERE role = 'moderator' LIMIT 1").fetchone()
    if not admin or not admin["password_hash"] or not check_password(token, admin["password_hash"]):
        raise HTTPException(status_code=401, detail="Неверный пароль администратора")
    return admin


def require_topic(conn: sqlite3.Connection, topic_id: int) -> sqlite3.Row:
    topic = conn.execute("SELECT * FROM Topics WHERE id = ?", (topic_id,)).fetchone()
    if not topic:
        raise HTTPException(status_code=404, detail="Тема не найдена.")
    return topic


def require_room(conn: sqlite3.Connection, room_id: int) -> sqlite3.Row:
    room = conn.execute("SELECT * FROM Rooms WHERE id = ?", (room_id,)).fetchone()
    if not room:
        raise HTTPException(status_code=404, detail="Комната не найдена.")
    return room


def member_role(conn: sqlite3.Connection, room_id: int, user_id: int) -> str | None:
    row = conn.execute(
        "SELECT role FROM RoomMembers WHERE room_id = ? AND user_id = ?", (room_id, user_id)
    ).fetchone()
    return row["role"] if row else None


def can_moderate(conn: sqlite3.Connection, room_id: int, token: str | None) -> bool:
    try:
        require_admin(conn, token)
        return True
    except HTTPException:
        return False


def validate_title(title: str) -> str:
    title = (title or "").strip()
    if len(title) < MIN_TITLE_LEN:
        raise HTTPException(
            status_code=400,
            detail=f"Заголовок должен содержать от {MIN_TITLE_LEN} до {MAX_TITLE_LEN} символов.",
        )
    if len(title) > MAX_TITLE_LEN:
        raise HTTPException(
            status_code=400,
            detail=f"Заголовок слишком длинный: максимум {MAX_TITLE_LEN} символов.",
        )
    return title


def validate_upload(filename: str | None, content_type: str | None, data: bytes) -> str:
    """Проверяет загружаемый файл. Возвращает канонический тип ('pdf', 'docx', 'png', 'jpg')."""
    if not filename:
        raise HTTPException(status_code=400, detail="Не выбран файл для загрузки.")

    ext = Path(filename).suffix.lower().lstrip(".")
    if not ext:
        raise HTTPException(
            status_code=400,
            detail=f"Не удалось определить формат файла. Разрешены только {ALLOWED_EXTENSIONS_LABEL}.",
        )
    if ext not in ALLOWED_FILE_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Формат «.{ext}» не поддерживается. Разрешены только {ALLOWED_EXTENSIONS_LABEL}.",
        )

    size = len(data)
    if size > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=413,
            detail=(
                f"Файл слишком большой: {size / 1024 / 1024:.1f} МБ. "
                f"Максимальный размер — 25 МБ (26 214 400 байт)."
            ),
        )
    if size == 0:
        raise HTTPException(status_code=400, detail="Файл пустой. Загрузите корректный документ.")

    canonical, allowed_mimes = ALLOWED_FILE_TYPES[ext]
    ctype = (content_type or "").split(";")[0].strip().lower()
    if ctype and ctype not in allowed_mimes:
        raise HTTPException(
            status_code=400,
            detail=f"Содержимое файла не похоже на {canonical.upper()}. Проверьте формат файла.",
        )

    signatures = {
        "pdf": lambda b: b.startswith(b"%PDF-"),
        "png": lambda b: b.startswith(b"\x89PNG\r\n\x1a\n"),
        "jpg": lambda b: b.startswith(b"\xff\xd8\xff"),
        "docx": lambda b: b.startswith(b"PK\x03\x04"),
    }
    if not signatures[canonical](data):
        raise HTTPException(
            status_code=400,
            detail=f"Файл повреждён или не является документом {canonical.upper()}. "
                   f"Разрешены только {ALLOWED_EXTENSIONS_LABEL}.",
        )
    return canonical


def safe_filename(original: str, canonical: str) -> str:
    stem = Path(original).stem
    translit = unicodedata.normalize("NFKD", stem).encode("ascii", "ignore").decode()
    translit = re.sub(r"[^A-Za-z0-9_-]+", "-", translit).strip("-").lower() or "file"
    translit = translit[:60]
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S%f")
    return f"{stamp}_{translit}.{canonical}"


def delete_upload(file_path: str | None) -> None:
    if not file_path:
        return
    path = (BASE_DIR / file_path).resolve()
    if UPLOAD_DIR.resolve() in path.parents and path.is_file():
        try:
            path.unlink()
        except OSError:
            pass


def progress_payload(conn: sqlite3.Connection, room_id: int, user_id: int) -> dict:
    topics = conn.execute("SELECT id FROM Topics WHERE room_id = ?", (room_id,)).fetchall()
    topic_ids = [t["id"] for t in topics]
    total = len(topic_ids)  # защита от деления на ноль — ниже
    members = conn.execute(
        "SELECT user_id FROM RoomMembers WHERE room_id = ?", (room_id,)
    ).fetchall()
    member_ids = [m["user_id"] for m in members]

    if total == 0:
        return {
            "total_topics": 0, "user_completed": 0, "user_percent": 0,
            "group_completed": 0, "group_possible": 0, "group_percent": 0,
        }

    placeholders = ",".join("?" * total)
    user_completed = conn.execute(
        f"SELECT COUNT(*) AS c FROM UserProgress "
        f"WHERE user_id = ? AND is_completed = 1 AND topic_id IN ({placeholders})",
        (user_id, *topic_ids),
    ).fetchone()["c"]

    group_completed = 0
    if member_ids:
        m_ph = ",".join("?" * len(member_ids))
        group_completed = conn.execute(
            f"SELECT COUNT(*) AS c FROM UserProgress "
            f"WHERE is_completed = 1 AND user_id IN ({m_ph}) AND topic_id IN ({placeholders})",
            (*member_ids, *topic_ids),
        ).fetchone()["c"]

    possible = total * len(member_ids)
    return {
        "total_topics": total,
        "user_completed": user_completed,
        "user_percent": round(user_completed * 100 / total),
        "group_completed": group_completed,
        "group_possible": possible,
        "group_percent": round(group_completed * 100 / possible) if possible else 0,
    }


# ---------------------------------------------------------------------------
#  API: авторизация и пользователи
# ---------------------------------------------------------------------------
@app.post("/api/auth/admin")
def login_admin(email: str = Form(""), password: str = Form("")):
    conn = get_db()
    try:
        admin = conn.execute("SELECT * FROM Users WHERE role = 'moderator' LIMIT 1").fetchone()
    finally:
        conn.close()
    if not admin or normalize(email) != normalize(admin["email"]) or not check_password(password, admin["password_hash"]):
        raise HTTPException(status_code=401, detail="Неверный пароль администратора")
    return {"token": password, "user": {"id": admin["id"], "full_name": admin["full_name"], "email": admin["email"]}}


@app.get("/api/users")
def list_users():
    """Обычные студенты. Администратор в список студентов не попадает."""
    conn = get_db()
    try:
        rows = conn.execute(
            """SELECT u.id, u.full_name, u.email, u.role,
                      (SELECT COUNT(*) FROM RoomMembers rm WHERE rm.user_id = u.id) AS rooms_count
               FROM Users u WHERE u.role = 'student' ORDER BY u.full_name"""
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


# ---------------------------------------------------------------------------
#  API: комнаты
# ---------------------------------------------------------------------------
@app.get("/api/rooms")
def list_rooms():
    conn = get_db()
    try:
        rows = conn.execute(
            """SELECT r.id, r.title, r.description, r.subject, r.invite_code, r.owner_id, r.created_at,
                      u.full_name AS owner_name,
                      (SELECT COUNT(*) FROM RoomMembers rm WHERE rm.room_id = r.id) AS members_count,
                      (SELECT COUNT(*) FROM Topics t WHERE t.room_id = r.id) AS topics_count,
                      (SELECT COUNT(*) FROM Materials m JOIN Topics t2 ON t2.id = m.topic_id
                       WHERE t2.room_id = r.id) AS materials_count
               FROM Rooms r JOIN Users u ON u.id = r.owner_id
               ORDER BY r.created_at DESC, r.id DESC"""
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@app.post("/api/rooms", status_code=201)
def create_room(
    title: str = Form(...),
    description: str = Form(""),
    subject: str = Form(""),
    x_admin_token: str | None = Header(default=None),
):
    title = (title or "").strip()
    if len(title) < 3:
        raise HTTPException(status_code=400, detail="Название комнаты должно содержать минимум 3 символа.")
    if len(title) > 160:
        raise HTTPException(status_code=400, detail="Название комнаты слишком длинное: максимум 160 символов.")
    subject = (subject or "").strip()[:120]
    description = (description or "").strip()

    conn = get_db()
    try:
        admin = require_admin(conn, x_admin_token)
        ts = now_iso()
        code = make_invite_code(conn)
        room_id = conn.execute(
            """INSERT INTO Rooms (title, description, subject, invite_code, owner_id, created_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (title, description, subject, code, admin["id"], ts),
        ).lastrowid
        conn.execute(
            "INSERT INTO RoomMembers (room_id, user_id, role, joined_at) VALUES (?, ?, 'moderator', ?)",
            (room_id, admin["id"], ts),
        )
        # Все студенты автоматически вступают участниками группы
        students = conn.execute("SELECT id FROM Users WHERE role = 'student'").fetchall()
        conn.executemany(
            "INSERT OR IGNORE INTO RoomMembers (room_id, user_id, role, joined_at) VALUES (?, ?, 'student', ?)",
            [(room_id, s["id"], ts) for s in students],
        )
        conn.commit()
        return {"id": room_id, "title": title, "invite_code": code}
    finally:
        conn.close()


@app.get("/api/rooms/{room_id}")
def get_room(room_id: int, user_id: int, x_admin_token: str | None = Header(default=None)):
    conn = get_db()
    try:
        room = require_room(conn, room_id)
        user = require_user(conn, user_id)
        is_admin = can_moderate(conn, room_id, x_admin_token)
        role = "moderator" if is_admin else "student"
        if not is_admin:
            conn.execute(
                "INSERT OR IGNORE INTO RoomMembers (room_id, user_id, role, joined_at) VALUES (?, ?, 'student', ?)",
                (room_id, user_id, now_iso()),
            )
            conn.commit()
        return {
            "id": room["id"],
            "title": room["title"],
            "description": room["description"],
            "subject": room["subject"],
            "invite_code": room["invite_code"],
            "owner_id": room["owner_id"],
            "created_at": room["created_at"],
            "current_user": {"id": user["id"], "full_name": user["full_name"]},
            "current_role": role,
            "can_moderate": is_admin,
        }
    finally:
        conn.close()


@app.get("/api/rooms/{room_id}/members")
def list_members(room_id: int):
    conn = get_db()
    try:
        require_room(conn, room_id)
        rows = conn.execute(
            """SELECT u.id, u.full_name, rm.role,
                      (SELECT COUNT(*) FROM UserProgress up JOIN Topics t ON t.id = up.topic_id
                       WHERE t.room_id = rm.room_id AND up.user_id = u.id AND up.is_completed = 1) AS completed
               FROM RoomMembers rm JOIN Users u ON u.id = rm.user_id
               WHERE rm.room_id = ?
               ORDER BY CASE rm.role WHEN 'moderator' THEN 0 ELSE 1 END, u.full_name""",
            (room_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@app.get("/api/rooms/{room_id}/stats")
def room_stats(room_id: int, user_id: int):
    conn = get_db()
    try:
        require_room(conn, room_id)
        topics = conn.execute("SELECT COUNT(*) AS c FROM Topics WHERE room_id = ?", (room_id,)).fetchone()["c"]
        materials = conn.execute(
            "SELECT COUNT(*) AS c FROM Materials m JOIN Topics t ON t.id = m.topic_id WHERE t.room_id = ?",
            (room_id,),
        ).fetchone()["c"]
        cards = conn.execute(
            "SELECT COUNT(*) AS c FROM Flashcards f JOIN Topics t ON t.id = f.topic_id WHERE t.room_id = ?",
            (room_id,),
        ).fetchone()["c"]
        progress = progress_payload(conn, room_id, user_id)
        return {
            "topics": topics,
            "materials": materials,
            "flashcards": cards,
            "group_percent": progress["group_percent"],
            "group_completed": progress["group_completed"],
            "group_possible": progress["group_possible"],
        }
    finally:
        conn.close()


@app.get("/api/rooms/{room_id}/topics")
def list_topics(room_id: int, user_id: int):
    conn = get_db()
    try:
        require_room(conn, room_id)
        topics = conn.execute(
            """SELECT t.id, t.title, t.description, t.position,
                      COALESCE((SELECT UP.is_completed FROM UserProgress UP
                                WHERE UP.topic_id = t.id AND UP.user_id = ?), 0) AS is_completed,
                      (SELECT COUNT(*) FROM Materials m WHERE m.topic_id = t.id) AS materials_count
               FROM Topics t WHERE t.room_id = ?
               ORDER BY t.position, t.id""",
            (user_id, room_id),
        ).fetchall()
        return [dict(r) for r in topics]
    finally:
        conn.close()


@app.post("/api/rooms/{room_id}/topics", status_code=201)
def create_topic(
    room_id: int,
    title: str = Form(...),
    description: str = Form(""),
    x_admin_token: str | None = Header(default=None),
):
    title = (title or "").strip()
    if len(title) < 3:
        raise HTTPException(status_code=400, detail="Название темы должно содержать минимум 3 символа.")
    if len(title) > 160:
        raise HTTPException(status_code=400, detail="Название темы слишком длинное: максимум 160 символов.")
    conn = get_db()
    try:
        require_room(conn, room_id)
        require_admin(conn, x_admin_token)
        pos = conn.execute(
            "SELECT COALESCE(MAX(position), 0) + 1 AS p FROM Topics WHERE room_id = ?", (room_id,)
        ).fetchone()["p"]
        topic_id = conn.execute(
            "INSERT INTO Topics (room_id, title, description, position, created_at) VALUES (?, ?, ?, ?, ?)",
            (room_id, title, (description or "").strip(), pos, now_iso()),
        ).lastrowid
        conn.commit()
        return {"id": topic_id, "title": title, "position": pos}
    finally:
        conn.close()


@app.get("/api/rooms/{room_id}/progress")
def get_progress(room_id: int, user_id: int):
    conn = get_db()
    try:
        require_room(conn, room_id)
        require_user(conn, user_id)
        return progress_payload(conn, room_id, user_id)
    finally:
        conn.close()


# ---------------------------------------------------------------------------
#  API: материалы
# ---------------------------------------------------------------------------
@app.get("/api/topics/{topic_id}/materials")
def list_materials(topic_id: int, q: str = "", verified_only: bool = False, sort: str = "new"):
    conn = get_db()
    try:
        require_topic(conn, topic_id)
        rows = conn.execute(
            """SELECT m.id, m.topic_id, m.title, m.content, m.file_path, m.file_type,
                      m.file_size, m.is_verified, m.created_at,
                      u.full_name AS author_name,
                      (SELECT COUNT(*) FROM Comments c WHERE c.material_id = m.id) AS comments_count
               FROM Materials m JOIN Users u ON u.id = m.author_id
               WHERE m.topic_id = ?""",
            (topic_id,),
        ).fetchall()

        needle = normalize(q)
        items = [dict(r) for r in rows]
        if needle:
            items = [m for m in items if needle in normalize(m["title"]) or needle in normalize(m["content"])]
        if verified_only:
            items = [m for m in items if m["is_verified"]]

        if sort == "title":
            items.sort(key=lambda m: (normalize(m["title"]), m["id"]))
        else:
            items.sort(key=lambda m: (m["created_at"], m["id"]), reverse=True)

        for m in items:
            m["file_url"] = f"/api/materials/{m['id']}/file" if m["file_path"] else None
            m["file_name"] = Path(m["file_path"]).name.split("_", 1)[-1] if m["file_path"] else None
        return items
    finally:
        conn.close()


@app.post("/api/topics/{topic_id}/materials", status_code=201)
async def create_material(
    topic_id: int,
    author_id: int = Form(...),
    title: str = Form(...),
    content: str = Form(""),
    file: UploadFile | None = File(None),
):
    title = validate_title(title)

    data = b""
    canonical: str | None = None
    if file is not None and (file.filename or "").strip():
        data = await file.read(MAX_FILE_SIZE + 1)
        canonical = validate_upload(file.filename, file.content_type, data)

    conn = get_db()
    try:
        require_topic(conn, topic_id)
        author = require_user(conn, author_id)
        if author["role"] == "moderator":
            raise HTTPException(status_code=400, detail="Администратор не добавляет конспекты от своего имени.")
        saved_path: str | None = None
        if canonical:
            name = safe_filename(file.filename, canonical)  # type: ignore[union-attr]
            (UPLOAD_DIR / name).write_bytes(data)
            saved_path = f"uploads/{name}"

        material_id = conn.execute(
            """INSERT INTO Materials (topic_id, author_id, title, content, file_path,
                                      file_type, file_size, is_verified, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)""",
            (topic_id, author_id, title, (content or "").strip(), saved_path,
             canonical, len(data) if canonical else None, now_iso()),
        ).lastrowid
        conn.commit()
        return {"id": material_id}
    finally:
        conn.close()


@app.post("/api/materials/{material_id}/verify")
def verify_material(material_id: int, x_admin_token: str | None = Header(default=None)):
    conn = get_db()
    try:
        admin = require_admin(conn, x_admin_token)
        material = conn.execute("SELECT * FROM Materials WHERE id = ?", (material_id,)).fetchone()
        if not material:
            raise HTTPException(status_code=404, detail="Конспект не найден.")
        conn.execute(
            "UPDATE Materials SET is_verified = 1, verified_by = ?, verified_at = ? WHERE id = ?",
            (admin["id"], now_iso(), material_id),
        )
        conn.commit()
        return {"id": material_id, "is_verified": True}
    finally:
        conn.close()


@app.delete("/api/materials/{material_id}")
def delete_material(material_id: int, x_admin_token: str | None = Header(default=None)):
    conn = get_db()
    try:
        require_admin(conn, x_admin_token)
        material = conn.execute("SELECT file_path FROM Materials WHERE id = ?", (material_id,)).fetchone()
        if not material:
            raise HTTPException(status_code=404, detail="Конспект не найден.")
        conn.execute("DELETE FROM Materials WHERE id = ?", (material_id,))
        conn.commit()
        delete_upload(material["file_path"])
        return {"id": material_id, "deleted": True}
    finally:
        conn.close()


@app.get("/api/materials/{material_id}/file")
def download_material(material_id: int):
    conn = get_db()
    try:
        material = conn.execute("SELECT file_path FROM Materials WHERE id = ?", (material_id,)).fetchone()
    finally:
        conn.close()
    if not material or not material["file_path"]:
        raise HTTPException(status_code=404, detail="Файл не прикреплён.")

    path = (BASE_DIR / material["file_path"]).resolve()
    if UPLOAD_DIR.resolve() not in path.parents or not path.is_file():
        raise HTTPException(status_code=404, detail="Файл не найден на сервере.")
    return FileResponse(path)


# ---------------------------------------------------------------------------
#  API: комментарии к конспектам
# ---------------------------------------------------------------------------
@app.get("/api/materials/{material_id}/comments")
def list_comments(material_id: int):
    conn = get_db()
    try:
        if not conn.execute("SELECT 1 FROM Materials WHERE id = ?", (material_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Конспект не найден.")
        rows = conn.execute(
            """SELECT c.id, c.material_id, c.body, c.created_at,
                      u.id AS author_id, u.full_name AS author_name, u.role AS author_role
               FROM Comments c JOIN Users u ON u.id = c.author_id
               WHERE c.material_id = ? ORDER BY c.created_at, c.id""",
            (material_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@app.post("/api/materials/{material_id}/comments", status_code=201)
def create_comment(
    material_id: int,
    user_id: int = Form(...),
    body: str = Form(...),
    x_admin_token: str | None = Header(default=None),
):
    body = (body or "").strip()
    if not body:
        raise HTTPException(status_code=400, detail="Комментарий не может быть пустым.")
    if len(body) > MAX_COMMENT_LEN:
        raise HTTPException(status_code=400, detail=f"Комментарий слишком длинный: максимум {MAX_COMMENT_LEN} символов.")

    conn = get_db()
    try:
        material = conn.execute("SELECT topic_id FROM Materials WHERE id = ?", (material_id,)).fetchone()
        if not material:
            raise HTTPException(status_code=404, detail="Конспект не найден.")
        admin = None
        if x_admin_token:
            admin = require_admin(conn, x_admin_token)
        author_id = admin["id"] if admin else require_user(conn, user_id)["id"]
        comment_id = conn.execute(
            "INSERT INTO Comments (material_id, topic_id, author_id, parent_id, body, created_at) "
            "VALUES (?, ?, ?, NULL, ?, ?)",
            (material_id, material["topic_id"], author_id, body, now_iso()),
        ).lastrowid
        conn.commit()
        return {"id": comment_id, "body": body}
    finally:
        conn.close()


# ---------------------------------------------------------------------------
#  API: прогресс и карточки
# ---------------------------------------------------------------------------
@app.post("/api/topics/{topic_id}/progress")
def toggle_progress(topic_id: int, user_id: int = Form(...), is_completed: bool = Form(...)):
    conn = get_db()
    try:
        topic = require_topic(conn, topic_id)
        require_user(conn, user_id)
        ts = now_iso()
        conn.execute(
            """INSERT INTO UserProgress (user_id, topic_id, is_completed, completed_at, updated_at)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT (user_id, topic_id) DO UPDATE SET
                   is_completed = excluded.is_completed,
                   completed_at = excluded.completed_at,
                   updated_at = excluded.updated_at""",
            (user_id, topic_id, 1 if is_completed else 0, ts if is_completed else None, ts),
        )
        conn.commit()
        payload = progress_payload(conn, topic["room_id"], user_id)
        payload["topic_id"] = topic_id
        payload["is_completed"] = is_completed
        return payload
    finally:
        conn.close()


@app.get("/api/topics/{topic_id}/flashcards")
def list_flashcards(topic_id: int):
    conn = get_db()
    try:
        require_topic(conn, topic_id)
        rows = conn.execute(
            """SELECT f.id, f.question, f.answer, f.created_at, u.full_name AS author_name
               FROM Flashcards f LEFT JOIN Users u ON u.id = f.created_by
               WHERE f.topic_id = ? ORDER BY f.id""",
            (topic_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@app.post("/api/topics/{topic_id}/flashcards", status_code=201)
def create_flashcard(
    topic_id: int,
    question: str = Form(...),
    answer: str = Form(...),
    user_id: int = Form(...),
    x_admin_token: str | None = Header(default=None),
):
    question = (question or "").strip()
    answer = (answer or "").strip()
    if len(question) < 3:
        raise HTTPException(status_code=400, detail="Вопрос должен содержать минимум 3 символа.")
    if len(question) > 500:
        raise HTTPException(status_code=400, detail="Вопрос слишком длинный: максимум 500 символов.")
    if not answer:
        raise HTTPException(status_code=400, detail="Ответ не может быть пустым.")
    if len(answer) > 2000:
        raise HTTPException(status_code=400, detail="Ответ слишком длинный: максимум 2000 символов.")

    conn = get_db()
    try:
        require_topic(conn, topic_id)
        admin = require_admin(conn, x_admin_token) if x_admin_token else None
        author_id = admin["id"] if admin else require_user(conn, user_id)["id"]
        card_id = conn.execute(
            """INSERT INTO Flashcards (topic_id, question, answer, created_by, created_at)
               VALUES (?, ?, ?, ?, ?)""",
            (topic_id, question, answer, author_id, now_iso()),
        ).lastrowid
        conn.commit()
        return {"id": card_id, "question": question, "answer": answer}
    finally:
        conn.close()


# ---------------------------------------------------------------------------
#  Обработчики ошибок и статика
# ---------------------------------------------------------------------------
@app.exception_handler(HTTPException)
async def http_error_handler(request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail, "message": exc.detail},
    )


@app.exception_handler(Exception)
async def unhandled_error_handler(request, exc: Exception):
    # Сервер не должен «падать»: возвращаем понятную ошибку на русском языке.
    print(f"[StudyTogether] Необработанная ошибка: {exc!r}")
    return JSONResponse(
        status_code=500,
        content={"detail": "Внутренняя ошибка сервера. Попробуйте повторить действие позже.",
                 "message": "Внутренняя ошибка сервера. Попробуйте повторить действие позже."},
    )


init_db()
app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")


if __name__ == "__main__":
    import threading
    import webbrowser

    import uvicorn

    threading.Timer(1.2, lambda: webbrowser.open("http://127.0.0.1:8000/")).start()
    uvicorn.run(app, host="127.0.0.1", port=8000)
