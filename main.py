import hashlib
import json
import os
import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "studytogether.db"
UPLOAD_DIR = BASE_DIR / "uploads"
STATIC_DIR = BASE_DIR / "static"
STUDENTS_FILE = BASE_DIR / "students.json"

MAX_FILE_SIZE = 26_214_400
ALLOWED_EXT = {"pdf": "pdf", "docx": "docx", "png": "png", "jpg": "jpg", "jpeg": "jpg"}
ADMIN_EMAIL = "kolapro999@gmail.com"
ADMIN_PASS = "admin1234"

app = FastAPI()

def db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn

def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")

def make_hash(pwd: str) -> str:
    return hashlib.pbkdf2_hmac("sha256", pwd.encode(), b"salt2026", 100000).hex()

def init_db():
    UPLOAD_DIR.mkdir(exist_ok=True)
    with db() as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS Users (id INTEGER PRIMARY KEY AUTOINCREMENT, full_name TEXT, email TEXT UNIQUE, role TEXT DEFAULT 'student', password_hash TEXT, created_at TEXT);
        CREATE TABLE IF NOT EXISTS Rooms (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, description TEXT, subject TEXT, invite_code TEXT UNIQUE, owner_id INTEGER, created_at TEXT);
        CREATE TABLE IF NOT EXISTS RoomMembers (id INTEGER PRIMARY KEY AUTOINCREMENT, room_id INTEGER, user_id INTEGER, role TEXT DEFAULT 'student', joined_at TEXT, UNIQUE(room_id, user_id));
        CREATE TABLE IF NOT EXISTS Topics (id INTEGER PRIMARY KEY AUTOINCREMENT, room_id INTEGER, title TEXT, description TEXT, position INTEGER DEFAULT 0, created_at TEXT);
        CREATE TABLE IF NOT EXISTS Materials (id INTEGER PRIMARY KEY AUTOINCREMENT, topic_id INTEGER, author_id INTEGER, title TEXT, content TEXT, file_path TEXT, file_type TEXT, file_size INTEGER, is_verified INTEGER DEFAULT 0, verified_by INTEGER, verified_at TEXT, created_at TEXT);
        CREATE TABLE IF NOT EXISTS Flashcards (id INTEGER PRIMARY KEY AUTOINCREMENT, topic_id INTEGER, question TEXT, answer TEXT, created_by INTEGER, created_at TEXT);
        CREATE TABLE IF NOT EXISTS UserProgress (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER, is_completed INTEGER DEFAULT 0, completed_at TEXT, updated_at TEXT, UNIQUE(user_id, topic_id));
        CREATE TABLE IF NOT EXISTS Comments (id INTEGER PRIMARY KEY AUTOINCREMENT, material_id INTEGER, topic_id INTEGER, author_id INTEGER, parent_id INTEGER, body TEXT, created_at TEXT);
        """)
        if c.execute("SELECT COUNT(*) FROM Users").fetchone()[0] == 0:
            ts = now()
            adm_id = c.execute("INSERT INTO Users (full_name, email, role, password_hash, created_at) VALUES (?, ?, 'moderator', ?, ?)", ("Юлин Николай", ADMIN_EMAIL, make_hash(ADMIN_PASS), ts)).lastrowid
            students = json.loads(STUDENTS_FILE.read_text(encoding="utf-8"))
            s_ids = {s["full_name"]: c.execute("INSERT INTO Users (full_name, email, role, created_at) VALUES (?, ?, 'student', ?)", (s["full_name"], s["email"], ts)).lastrowid for s in students}
            rid = c.execute("INSERT INTO Rooms (title, description, subject, invite_code, owner_id, created_at) VALUES (?, ?, ?, 'CLQ93DDF', ?, ?)", ("Базы данных - Экзамен", "Общая подготовка к экзамену по базам данных: конспекты, нормальные формы и SQL.", "Базы данных", adm_id, ts)).lastrowid
            c.execute("INSERT INTO RoomMembers (room_id, user_id, role, joined_at) VALUES (?, ?, 'moderator', ?)", (rid, adm_id, ts))
            for uid in s_ids.values():
                c.execute("INSERT INTO RoomMembers (room_id, user_id, role, joined_at) VALUES (?, ?, 'student', ?)", (rid, uid, ts))
            t1 = c.execute("INSERT INTO Topics (room_id, title, description, position, created_at) VALUES (?, 'Реляционная модель данных', 'Отношения, кортежи, атрибуты, ключи.', 1, ?)", (rid, ts)).lastrowid
            t2 = c.execute("INSERT INTO Topics (room_id, title, description, position, created_at) VALUES (?, 'SQL: запросы и соединения', 'SELECT, WHERE, GROUP BY, JOIN.', 2, ?)", (rid, ts)).lastrowid
            c.execute("INSERT INTO Topics (room_id, title, description, position, created_at) VALUES (?, 'Нормальные формы', '1НФ, 2НФ, 3НФ, BCNF.', 3, ?)", (rid, ts))
            c.execute("INSERT INTO Topics (room_id, title, description, position, created_at) VALUES (?, 'Индексы и оптимизация', 'B-деревья, планы выполнения.', 4, ?)", (rid, ts))
            m1 = c.execute("INSERT INTO Materials (topic_id, author_id, title, content, is_verified, verified_by, verified_at, created_at) VALUES (?, ?, 'Конспект: первичные и внешние ключи', 'Первичный ключ однозначно идентифицирует кортеж и не может быть NULL.', 1, ?, ?, ?)", (t1, s_ids["Айдобаев Кирилл"], adm_id, ts, ts)).lastrowid
            c.execute("INSERT INTO Materials (topic_id, author_id, title, content, is_verified, created_at) VALUES (?, ?, 'Шпаргалка по JOIN', 'INNER JOIN оставляет совпавшие строки, LEFT JOIN — все строки слева.', 0, ?)", (t2, s_ids["Головко Дана"], ts))
            c.execute("INSERT INTO Flashcards (topic_id, question, answer, created_by, created_at) VALUES (?, 'Чем первичный ключ отличается от уникального индекса?', 'Первичный ключ не допускает NULL.', ?, ?)", (t1, s_ids["Макеева Анна"], ts))
            c.execute("INSERT INTO Comments (material_id, topic_id, author_id, body, created_at) VALUES (?, ?, ?, 'Спасибо, отличный конспект!', ?)", (m1, t1, s_ids["Кузнецов Никита"], ts))

def check_admin(c, token: str | None):
    adm = c.execute("SELECT * FROM Users WHERE role = 'moderator' LIMIT 1").fetchone()
    if not token or not adm or make_hash(token) != adm["password_hash"]:
        raise HTTPException(status_code=401, detail="Неверный пароль администратора")
    return adm

def get_prog(c, rid: int, uid: int):
    t_ids = [r[0] for r in c.execute("SELECT id FROM Topics WHERE room_id = ?", (rid,)).fetchall()]
    m_cnt = c.execute("SELECT COUNT(*) FROM RoomMembers WHERE room_id = ?", (rid,)).fetchone()[0]
    total = len(t_ids)
    if total == 0 or m_cnt == 0:
        return {"total_topics": 0, "user_completed": 0, "user_percent": 0, "group_completed": 0, "group_possible": 0, "group_percent": 0}
    ph = ",".join("?" * total)
    u_done = c.execute(f"SELECT COUNT(*) FROM UserProgress WHERE user_id = ? AND is_completed = 1 AND topic_id IN ({ph})", (uid, *t_ids)).fetchone()[0]
    g_done = c.execute(f"SELECT COUNT(*) FROM UserProgress WHERE is_completed = 1 AND topic_id IN ({ph})", t_ids).fetchone()[0]
    poss = total * m_cnt
    return {"total_topics": total, "user_completed": u_done, "user_percent": round(u_done * 100 / total), "group_completed": g_done, "group_possible": poss, "group_percent": round(g_done * 100 / poss)}

@app.post("/api/auth/admin")
def login_admin(email: str = Form(""), password: str = Form("")):
    with db() as c:
        adm = check_admin(c, password)
        if email.strip().lower() != adm["email"].lower():
            raise HTTPException(status_code=401, detail="Неверный пароль администратора")
        return {"token": password, "user": {"id": adm["id"], "full_name": adm["full_name"], "email": adm["email"]}}

@app.get("/api/users")
def users():
    with db() as c:
        return [dict(r) for r in c.execute("SELECT id, full_name, email, role FROM Users WHERE role = 'student' ORDER BY full_name").fetchall()]

@app.get("/api/rooms")
def rooms():
    with db() as c:
        return [dict(r) for r in c.execute("SELECT r.*, u.full_name AS owner_name, (SELECT COUNT(*) FROM RoomMembers WHERE room_id=r.id) AS members_count, (SELECT COUNT(*) FROM Topics WHERE room_id=r.id) AS topics_count, (SELECT COUNT(*) FROM Materials m JOIN Topics t ON t.id=m.topic_id WHERE t.room_id=r.id) AS materials_count FROM Rooms r JOIN Users u ON u.id=r.owner_id ORDER BY r.id DESC").fetchall()]

@app.post("/api/rooms", status_code=201)
def create_room(title: str = Form(...), description: str = Form(""), subject: str = Form(""), x_admin_token: str | None = Header(default=None)):
    with db() as c:
        adm = check_admin(c, x_admin_token)
        ts = now()
        rid = c.execute("INSERT INTO Rooms (title, description, subject, invite_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?)", (title.strip(), description.strip(), subject.strip(), secrets.token_hex(4).upper(), adm["id"], ts)).lastrowid
        c.execute("INSERT INTO RoomMembers (room_id, user_id, role, joined_at) VALUES (?, ?, 'moderator', ?)", (rid, adm["id"], ts))
        for s in c.execute("SELECT id FROM Users WHERE role = 'student'").fetchall():
            c.execute("INSERT INTO RoomMembers (room_id, user_id, role, joined_at) VALUES (?, ?, 'student', ?)", (rid, s[0], ts))
        return {"id": rid}

@app.get("/api/rooms/{rid}")
def get_room(rid: int, user_id: int, x_admin_token: str | None = Header(default=None)):
    with db() as c:
        room = dict(c.execute("SELECT * FROM Rooms WHERE id = ?", (rid,)).fetchone())
        is_adm = bool(x_admin_token and make_hash(x_admin_token) == c.execute("SELECT password_hash FROM Users WHERE role='moderator'").fetchone()[0])
        return {**room, "current_role": "moderator" if is_adm else "student", "can_moderate": is_adm}

@app.get("/api/rooms/{rid}/members")
def members(rid: int):
    with db() as c:
        return [dict(r) for r in c.execute("SELECT u.id, u.full_name, rm.role, (SELECT COUNT(*) FROM UserProgress up JOIN Topics t ON t.id=up.topic_id WHERE t.room_id=rm.room_id AND up.user_id=u.id AND up.is_completed=1) AS completed FROM RoomMembers rm JOIN Users u ON u.id=rm.user_id WHERE rm.room_id=? ORDER BY CASE rm.role WHEN 'moderator' THEN 0 ELSE 1 END, u.full_name", (rid,)).fetchall()]

@app.get("/api/rooms/{rid}/stats")
def stats(rid: int, user_id: int):
    with db() as c:
        t = c.execute("SELECT COUNT(*) FROM Topics WHERE room_id=?", (rid,)).fetchone()[0]
        m = c.execute("SELECT COUNT(*) FROM Materials m JOIN Topics t ON t.id=m.topic_id WHERE t.room_id=?", (rid,)).fetchone()[0]
        f = c.execute("SELECT COUNT(*) FROM Flashcards f JOIN Topics t ON t.id=f.topic_id WHERE t.room_id=?", (rid,)).fetchone()[0]
        return {"topics": t, "materials": m, "flashcards": f, **get_prog(c, rid, user_id)}

@app.get("/api/rooms/{rid}/topics")
def topics(rid: int, user_id: int):
    with db() as c:
        return [dict(r) for r in c.execute("SELECT t.*, COALESCE((SELECT is_completed FROM UserProgress WHERE topic_id=t.id AND user_id=?), 0) AS is_completed FROM Topics t WHERE t.room_id=? ORDER BY t.position, t.id", (user_id, rid)).fetchall()]

@app.post("/api/rooms/{rid}/topics", status_code=201)
def add_topic(rid: int, title: str = Form(...), description: str = Form(""), x_admin_token: str | None = Header(default=None)):
    with db() as c:
        check_admin(c, x_admin_token)
        tid = c.execute("INSERT INTO Topics (room_id, title, description, created_at) VALUES (?, ?, ?, ?)", (rid, title.strip(), description.strip(), now())).lastrowid
        return {"id": tid}

@app.get("/api/rooms/{rid}/progress")
def progress(rid: int, user_id: int):
    with db() as c:
        return get_prog(c, rid, user_id)

@app.get("/api/topics/{tid}/materials")
def materials(tid: int, q: str = "", verified_only: bool = False, sort: str = "new"):
    with db() as c:
        items = [dict(r) for r in c.execute("SELECT m.*, u.full_name AS author_name, (SELECT COUNT(*) FROM Comments WHERE material_id=m.id) AS comments_count FROM Materials m JOIN Users u ON u.id=m.author_id WHERE m.topic_id=?", (tid,)).fetchall()]
        if q.strip():
            items = [m for m in items if q.strip().lower() in m["title"].lower() or q.strip().lower() in m["content"].lower()]
        if verified_only:
            items = [m for m in items if m["is_verified"]]
        items.sort(key=(lambda m: m["title"].lower()) if sort == "title" else (lambda m: m["id"]), reverse=(sort != "title"))
        for m in items:
            m["file_url"] = f"/api/materials/{m['id']}/file" if m["file_path"] else None
        return items

@app.post("/api/topics/{tid}/materials", status_code=201)
async def add_material(tid: int, author_id: int = Form(...), title: str = Form(...), content: str = Form(""), file: UploadFile | None = File(None)):
    if not (3 <= len(title.strip()) <= 200):
        raise HTTPException(status_code=400, detail="Заголовок от 3 до 200 символов")
    path, ftype, fsize = None, None, None
    if file and file.filename:
        ext = Path(file.filename).suffix.lower().lstrip(".")
        if ext not in ALLOWED_EXT:
            raise HTTPException(status_code=400, detail="Разрешены только PDF, DOCX, PNG, JPG")
        data = await file.read()
        if len(data) > MAX_FILE_SIZE:
            raise HTTPException(status_code=413, detail="Файл больше 25 МБ")
        ftype, fsize = ALLOWED_EXT[ext], len(data)
        fname = f"{secrets.token_hex(8)}.{ftype}"
        (UPLOAD_DIR / fname).write_bytes(data)
        path = f"uploads/{fname}"
    with db() as c:
        mid = c.execute("INSERT INTO Materials (topic_id, author_id, title, content, file_path, file_type, file_size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (tid, author_id, title.strip(), content.strip(), path, ftype, fsize, now())).lastrowid
        return {"id": mid}

@app.post("/api/materials/{mid}/verify")
def verify(mid: int, x_admin_token: str | None = Header(default=None)):
    with db() as c:
        adm = check_admin(c, x_admin_token)
        c.execute("UPDATE Materials SET is_verified=1, verified_by=?, verified_at=? WHERE id=?", (adm["id"], now(), mid))
        return {"id": mid, "is_verified": True}

@app.delete("/api/materials/{mid}")
def delete_mat(mid: int, x_admin_token: str | None = Header(default=None)):
    with db() as c:
        check_admin(c, x_admin_token)
        row = c.execute("SELECT file_path FROM Materials WHERE id=?", (mid,)).fetchone()
        c.execute("DELETE FROM Materials WHERE id=?", (mid,))
        if row and row[0] and (BASE_DIR / row[0]).exists():
            (BASE_DIR / row[0]).unlink()
        return {"id": mid, "deleted": True}

@app.get("/api/materials/{mid}/file")
def get_file(mid: int):
    with db() as c:
        row = c.execute("SELECT file_path FROM Materials WHERE id=?", (mid,)).fetchone()
    if not row or not row[0] or not (BASE_DIR / row[0]).exists():
        raise HTTPException(status_code=404, detail="Файл не найден")
    return FileResponse(BASE_DIR / row[0])

@app.get("/api/materials/{mid}/comments")
def comments(mid: int):
    with db() as c:
        return [dict(r) for r in c.execute("SELECT c.*, u.full_name AS author_name, u.role AS author_role FROM Comments c JOIN Users u ON u.id=c.author_id WHERE c.material_id=? ORDER BY c.id", (mid,)).fetchall()]

@app.post("/api/materials/{mid}/comments", status_code=201)
def add_comment(mid: int, user_id: int = Form(...), body: str = Form(...)):
    with db() as c:
        tid = c.execute("SELECT topic_id FROM Materials WHERE id=?", (mid,)).fetchone()[0]
        cid = c.execute("INSERT INTO Comments (material_id, topic_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)", (mid, tid, user_id, body.strip(), now())).lastrowid
        return {"id": cid}

@app.post("/api/topics/{tid}/progress")
def set_prog(tid: int, user_id: int = Form(...), is_completed: bool = Form(...)):
    with db() as c:
        rid = c.execute("SELECT room_id FROM Topics WHERE id=?", (tid,)).fetchone()[0]
        c.execute("INSERT INTO UserProgress (user_id, topic_id, is_completed, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, topic_id) DO UPDATE SET is_completed=excluded.is_completed", (user_id, tid, 1 if is_completed else 0, now()))
        return get_prog(c, rid, user_id)

@app.get("/api/topics/{tid}/flashcards")
def flashcards(tid: int):
    with db() as c:
        return [dict(r) for r in c.execute("SELECT * FROM Flashcards WHERE topic_id=? ORDER BY id", (tid,)).fetchall()]

@app.post("/api/topics/{tid}/flashcards", status_code=201)
def add_card(tid: int, question: str = Form(...), answer: str = Form(...), user_id: int = Form(...)):
    with db() as c:
        cid = c.execute("INSERT INTO Flashcards (topic_id, question, answer, created_by, created_at) VALUES (?, ?, ?, ?, ?)", (tid, question.strip(), answer.strip(), user_id, now())).lastrowid
        return {"id": cid}

init_db()
app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", 8000)))
