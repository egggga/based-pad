"""
Pybricks Code Server
Сервер для управления кодом клиентов
"""
import os
import sys
import sqlite3
import secrets
import string
from datetime import datetime
from typing import Optional, List
from fastapi import FastAPI, HTTPException, Depends, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import bcrypt

# Добавляем текущую директорию в путь
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# --- Конфигурация ---
DB_PATH = os.getenv("DB_PATH", "pybricks.db")
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "admin")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "admin123")

# --- Инициализация ---
app = FastAPI(title="Pybricks Code Server", version="1.0.0")

# CORS для Tauri
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- БД ---
def get_db():
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db()
    cursor = conn.cursor()
    
    # Таблица клиентов
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS clients (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            client_id TEXT UNIQUE NOT NULL,
            name TEXT,
            password_hash TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            is_active INTEGER DEFAULT 1
        )
    """)
    
    # Таблица версий кода
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS code_versions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            client_id TEXT NOT NULL,
            version TEXT NOT NULL,
            code_hash TEXT NOT NULL,
            python_code TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            is_active INTEGER DEFAULT 1,
            FOREIGN KEY (client_id) REFERENCES clients(client_id)
        )
    """)
    
    # Таблица логов
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            client_id TEXT NOT NULL,
            message TEXT,
            level TEXT DEFAULT 'info',
            timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    
    conn.commit()
    conn.close()

init_db()

# --- Модели ---
class LoginRequest(BaseModel):
    client_id: str
    password: str

class LoginResponse(BaseModel):
    success: bool
    token: Optional[str] = None
    message: Optional[str] = None

class CreateClientRequest(BaseModel):
    name: Optional[str] = None

class PublishRequest(BaseModel):
    client_id: str
    version: str
    python_code: str

class ClientInfo(BaseModel):
    id: int
    client_id: str
    name: Optional[str] = None
    created_at: str
    is_active: bool

# --- Утилиты ---
def generate_credentials():
    """Генерирует уникальный ID и пароль"""
    # ID: client_XXXXX (5 случайных символов)
    chars = string.ascii_lowercase + string.digits
    random_part = ''.join(secrets.choice(chars) for _ in range(5))
    client_id = f"client_{random_part}"
    
    # Пароль: 12 случайных символов
    password_chars = string.ascii_letters + string.digits + "!@#"
    password = ''.join(secrets.choice(password_chars) for _ in range(12))
    
    return client_id, password

def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()

def verify_password(password: str, password_hash: str) -> bool:
    return bcrypt.checkpw(password.encode(), password_hash.encode())

def generate_token(client_id: str) -> str:
    """Генерирует простой токен"""
    token = secrets.token_urlsafe(32)
    return f"{client_id}:{token}"

def verify_token(token: str) -> Optional[str]:
    """Проверяет токен и возвращает client_id"""
    try:
        parts = token.split(":")
        if len(parts) != 2:
            return None
        client_id, token_part = parts
        # Проверяем что клиент существует
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT id FROM clients WHERE client_id = ?", (client_id,))
        result = cursor.fetchone()
        conn.close()
        return client_id if result else None
    except:
        return None

def admin_required(request: Request):
    """Проверяет админские креденшиалы"""
    auth = request.headers.get("Authorization")
    if not auth:
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    try:
        import base64
        credentials = base64.b64decode(auth.replace("Basic ", "")).decode()
        username, password = credentials.split(":", 1)
        if username == ADMIN_USERNAME and password == ADMIN_PASSWORD:
            return True
    except:
        pass
    raise HTTPException(status_code=401, detail="Invalid credentials")

# --- Клиентские endpoints ---
@app.post("/api/login", response_model=LoginResponse)
async def login(req: LoginRequest):
    """Авторизация клиента"""
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT password_hash FROM clients WHERE client_id = ?", (req.client_id,))
    row = cursor.fetchone()
    conn.close()
    
    if row and verify_password(req.password, row['password_hash']):
        token = generate_token(req.client_id)
        return LoginResponse(success=True, token=token)
    else:
        return LoginResponse(success=False, message="Неверный ID или пароль")

@app.get("/api/code/{client_id}")
async def get_code(client_id: str, request: Request):
    """Получить последнюю версию кода для клиента"""
    auth = request.headers.get("Authorization")
    if auth:
        token = auth.replace("Bearer ", "")
        verified_id = verify_token(token)
        if not verified_id or verified_id != client_id:
            raise HTTPException(status_code=403, detail="Invalid token")
    
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT * FROM code_versions WHERE client_id = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 1",
        (client_id,)
    )
    row = cursor.fetchone()
    conn.close()
    
    if not row:
        raise HTTPException(status_code=404, detail="Code not found")
    
    return {
        "version": row["version"],
        "python_code": row["python_code"],
        "created_at": row["created_at"],
        "code_hash": row["code_hash"]
    }

@app.get("/api/status/{client_id}")
async def get_status(client_id: str):
    """Получить статус клиента"""
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM clients WHERE client_id = ?", (client_id,))
    row = cursor.fetchone()
    
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Client not found")
    
    cursor.execute(
        "SELECT version, created_at FROM code_versions WHERE client_id = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 1",
        (client_id,)
    )
    code_row = cursor.fetchone()
    conn.close()
    
    return {
        "client_id": row["client_id"],
        "name": row["name"],
        "is_active": bool(row["is_active"]),
        "latest_version": code_row["version"] if code_row else None,
        "created_at": row["created_at"]
    }

# --- Админские endpoints ---
@app.post("/api/admin/create-client")
async def create_client(req: CreateClientRequest, request: Request):
    """Создать нового клиента с автогенерацией ID и пароля"""
    admin_required(request)
    
    # Генерируем ID и пароль
    client_id, password = generate_credentials()
    
    # Создаём клиента
    password_hash = hash_password(password)
    name = req.name or client_id
    
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "INSERT INTO clients (client_id, name, password_hash) VALUES (?, ?, ?)",
            (client_id, name, password_hash)
        )
        conn.commit()
    except sqlite3.IntegrityError:
        conn.close()
        raise HTTPException(status_code=400, detail="Client ID already exists")
    
    conn.close()
    
    # Возвращаем credentials
    return {
        "success": True,
        "client_id": client_id,
        "password": password,
        "name": name,
        "message": f"Клиент {name} создан. Сохраните эти данные!"
    }

@app.post("/api/admin/create-client-custom")
async def create_client_custom(req: CreateClientRequest, request: Request):
    """Создать клиента с указанным именем (ID генерируется)"""
    admin_required(request)
    
    client_id, password = generate_credentials()
    password_hash = hash_password(password)
    name = req.name or client_id
    
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "INSERT INTO clients (client_id, name, password_hash) VALUES (?, ?, ?)",
            (client_id, name, password_hash)
        )
        conn.commit()
    except sqlite3.IntegrityError:
        conn.close()
        raise HTTPException(status_code=400, detail="Client ID already exists")
    
    conn.close()
    
    return {
        "success": True,
        "client_id": client_id,
        "password": password,
        "name": name
    }

@app.get("/api/admin/clients")
async def list_clients(request: Request):
    """Получить список всех клиентов"""
    admin_required(request)
    
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM clients ORDER BY created_at DESC")
    rows = cursor.fetchall()
    conn.close()
    
    clients = []
    for row in rows:
        clients.append({
            "id": row["id"],
            "client_id": row["client_id"],
            "name": row["name"],
            "created_at": row["created_at"],
            "is_active": bool(row["is_active"])
        })
    
    return clients

@app.post("/api/admin/publish")
async def publish_code(req: PublishRequest, request: Request):
    """Опубликовать новый код для клиента"""
    admin_required(request)
    
    conn = get_db()
    cursor = conn.cursor()
    
    # Проверяем что клиент существует
    cursor.execute("SELECT id FROM clients WHERE client_id = ?", (req.client_id,))
    if not cursor.fetchone():
        conn.close()
        raise HTTPException(status_code=404, detail="Client not found")
    
    import hashlib
    code_hash = hashlib.sha256(req.python_code.encode()).hexdigest()
    
    # Деактивируем старую версию
    cursor.execute(
        "UPDATE code_versions SET is_active = 0 WHERE client_id = ? AND is_active = 1",
        (req.client_id,)
    )
    
    # Добавляем новую версию
    cursor.execute(
        """INSERT INTO code_versions 
           (client_id, version, code_hash, python_code, created_at) 
           VALUES (?, ?, ?, ?, ?)""",
        (req.client_id, req.version, code_hash, req.python_code, datetime.now().isoformat())
    )
    conn.commit()
    conn.close()
    
    return {"success": True, "message": f"Код опубликован для {req.client_id}"}

@app.delete("/api/admin/client/{client_id}")
async def delete_client(client_id: str, request: Request):
    """Удалить клиента"""
    admin_required(request)
    
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM clients WHERE client_id = ?", (client_id,))
    conn.commit()
    deleted = cursor.rowcount
    conn.close()
    
    if deleted == 0:
        raise HTTPException(status_code=404, detail="Client not found")
    
    return {"success": True, "message": f"Клиент {client_id} удалён"}

# --- Health check ---
@app.get("/health")
async def health():
    return {"status": "ok", "version": "1.0.0"}

# --- Запуск ---
if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
