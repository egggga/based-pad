import sqlite3
import bcrypt
from datetime import datetime
from typing import Optional, List, Dict, Any

class Database:
    def __init__(self, db_path: str = "pybricks.db"):
        self.db_path = db_path
        self.conn = sqlite3.connect(db_path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self._create_tables()
    
    def _create_tables(self):
        cursor = self.conn.cursor()
        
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
        
        self.conn.commit()
        
    # --- Аутентификация ---
    def create_client(self, client_id: str, name: str, password: str) -> bool:
        password_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
        try:
            cursor = self.conn.cursor()
            cursor.execute(
                "INSERT INTO clients (client_id, name, password_hash) VALUES (?, ?, ?)",
                (client_id, name, password_hash)
            )
            self.conn.commit()
            return True
        except sqlite3.IntegrityError:
            return False
    
    def authenticate(self, client_id: str, password: str) -> bool:
        cursor = self.conn.cursor()
        cursor.execute("SELECT password_hash FROM clients WHERE client_id = ?", (client_id,))
        row = cursor.fetchone()
        if row:
            return bcrypt.checkpw(password.encode(), row['password_hash'].encode())
        return False
    
    def get_client(self, client_id: str) -> Optional[Dict[str, Any]]:
        cursor = self.conn.cursor()
        cursor.execute("SELECT * FROM clients WHERE client_id = ?", (client_id,))
        row = cursor.fetchone()
        return dict(row) if row else None
    
    # --- Код ---
    def publish_code(self, client_id: str, version: str, python_code: str) -> bool:
        import hashlib
        code_hash = hashlib.sha256(python_code.encode()).hexdigest()
        
        cursor = self.conn.cursor()
        
        # Деактивируем старую версию
        cursor.execute(
            "UPDATE code_versions SET is_active = 0 WHERE client_id = ? AND is_active = 1",
            (client_id,)
        )
        
        # Добавляем новую версию
        cursor.execute(
            """INSERT INTO code_versions 
               (client_id, version, code_hash, python_code, created_at) 
               VALUES (?, ?, ?, ?, ?)""",
            (client_id, version, code_hash, python_code, datetime.now())
        )
        self.conn.commit()
        return True
    
    def get_latest_code(self, client_id: str) -> Optional[Dict[str, Any]]:
        cursor = self.conn.cursor()
        cursor.execute(
            """SELECT * FROM code_versions 
               WHERE client_id = ? AND is_active = 1 
               ORDER BY created_at DESC LIMIT 1""",
            (client_id,)
        )
        row = cursor.fetchone()
        return dict(row) if row else None
    
    def get_version_history(self, client_id: str) -> List[Dict[str, Any]]:
        cursor = self.conn.cursor()
        cursor.execute(
            "SELECT * FROM code_versions WHERE client_id = ? ORDER BY created_at DESC",
            (client_id,)
        )
        return [dict(row) for row in cursor.fetchall()]
    
    # --- Логи ---
    def save_log(self, client_id: str, message: str, level: str = "info"):
        cursor = self.conn.cursor()
        cursor.execute(
            "INSERT INTO logs (client_id, message, level) VALUES (?, ?, ?)",
            (client_id, message, level)
        )
        self.conn.commit()
    
    def get_client_logs(self, client_id: str, limit: int = 50) -> List[Dict[str, Any]]:
        cursor = self.conn.cursor()
        cursor.execute(
            "SELECT * FROM logs WHERE client_id = ? ORDER BY timestamp DESC LIMIT ?",
            (client_id, limit)
        )
        return [dict(row) for row in cursor.fetchall()]
    
    def close(self):
        self.conn.close()
