use axum::{
    extract::{State, Json},
    http::StatusCode,
    routing::{get, post},
    Router,
};
use bcrypt::{hash, verify, DEFAULT_COST};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};

use crate::encryption;

// --- Модели данных ---

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Client {
    pub id: String,
    pub name: Option<String>,
    pub password_hash: String,
    pub created_at: String,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodeVersion {
    pub id: String,
    pub client_id: String,
    pub version: String,
    pub code_hash: String,
    pub python_code: Option<String>,
    pub created_at: String,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LogEntry {
    pub id: String,
    pub client_id: String,
    pub message: String,
    pub level: String,
    pub timestamp: String,
}

#[derive(Debug, Clone)]
pub struct AppState {
    pub clients: Arc<Mutex<Vec<Client>>>,
    pub code_versions: Arc<Mutex<Vec<CodeVersion>>>,
    #[allow(dead_code)]
    pub logs: Arc<Mutex<Vec<LogEntry>>>,
}

// --- Request/Response модели ---

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub client_id: String,
    pub password: String,
}

#[derive(Debug, Serialize)]
pub struct LoginResponse {
    pub success: bool,
    pub token: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateClientRequest {
    pub name: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct CreateClientResponse {
    pub success: bool,
    pub client_id: String,
    pub password: String,
    pub name: String,
    pub message: String,
}

#[derive(Debug, Deserialize)]
pub struct PublishRequest {
    pub client_id: String,
    pub version: String,
    pub python_code: String,
}

#[derive(Debug, Serialize)]
pub struct PublishResponse {
    pub success: bool,
    pub message: String,
}

// --- Утилиты ---

fn generate_token(client_id: &str) -> String {
    use rand::Rng;
    let mut rng = rand::thread_rng();
    let random_part: String = (0..32)
        .map(|_| {
            let chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
            chars.chars().nth(rng.gen_range(0..chars.len())).unwrap()
        })
        .collect();
    format!("{}:{}", client_id, random_part)
}

#[allow(dead_code)]
fn verify_token(token: &str) -> Option<String> {
    let parts: Vec<&str> = token.split(':').collect();
    if parts.len() != 2 {
        return None;
    }
    let client_id = parts[0];
    Some(client_id.to_string())
}

fn generate_credentials() -> (String, String) {
    use rand::Rng;
    let mut rng = rand::thread_rng();
    let chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    let random_part: String = (0..5)
        .map(|_| chars.chars().nth(rng.gen_range(0..chars.len())).unwrap())
        .collect();
    let client_id = format!("client_{}", random_part);

    let password_chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#";
    let password: String = (0..12)
        .map(|_| {
            password_chars
                .chars()
                .nth(rng.gen_range(0..password_chars.len()))
                .unwrap()
        })
        .collect();

    (client_id, password)
}

// --- API Endpoints ---

async fn health() -> &'static str {
    "ok"
}

async fn login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> (StatusCode, Json<LoginResponse>) {
    let clients = state.clients.lock().unwrap();
    let client = clients.iter().find(|c| c.id == req.client_id);

    match client {
        Some(c) => {
            if verify(req.password.as_bytes(), &c.password_hash).unwrap_or(false) {
                let token = generate_token(&c.id);
                (
                    StatusCode::OK,
                    Json(LoginResponse {
                        success: true,
                        token: Some(token),
                        message: None,
                    }),
                )
            } else {
                (
                    StatusCode::UNAUTHORIZED,
                    Json(LoginResponse {
                        success: false,
                        token: None,
                        message: Some("Неверный ID или пароль".to_string()),
                    }),
                )
            }
        }
        None => (
            StatusCode::UNAUTHORIZED,
            Json(LoginResponse {
                success: false,
                token: None,
                message: Some("Неверный ID или пароль".to_string()),
            }),
        ),
    }
}

async fn get_code(
    State(state): State<AppState>,
    client_id: String,
) -> (StatusCode, Json<Option<CodeVersion>>) {
    let versions = state.code_versions.lock().unwrap();
    let latest = versions
        .iter()
        .filter(|v| v.client_id == client_id && v.is_active)
        .max_by_key(|v| v.created_at.clone());

    match latest {
        Some(v) => {
            // Дешифруем код перед отправкой
            let mut version = v.clone();
            if let Some(encrypted_code) = &v.python_code {
                match encryption::decrypt(encrypted_code) {
                    Ok(decrypted) => version.python_code = Some(decrypted),
                    Err(e) => eprintln!("Ошибка дешифрования: {}", e),
                }
            }
            (StatusCode::OK, Json(Some(version)))
        }
        None => (StatusCode::NOT_FOUND, Json(None)),
    }
}

async fn create_client(
    State(state): State<AppState>,
    Json(req): Json<CreateClientRequest>,
) -> (StatusCode, Json<CreateClientResponse>) {
    let (client_id, password) = generate_credentials();
    let name = req.name.clone().unwrap_or_else(|| client_id.clone());
    let password_hash = hash(password.as_bytes(), DEFAULT_COST).unwrap();

    let mut clients = state.clients.lock().unwrap();
    if clients.iter().any(|c| c.id == client_id) {
        return (
            StatusCode::BAD_REQUEST,
            Json(CreateClientResponse {
                success: false,
                client_id: client_id.clone(),
                password: password.clone(),
                name: name.clone(),
                message: "Client ID already exists".to_string(),
            }),
        );
    }

    clients.push(Client {
        id: client_id.clone(),
        name: Some(name.clone()),
        password_hash,
        created_at: chrono::Utc::now().to_rfc3339(),
        is_active: true,
    });

    (
        StatusCode::OK,
        Json(CreateClientResponse {
            success: true,
            client_id: client_id.clone(),
            password: password.clone(),
            name: name.clone(),
            message: format!("Клиент {} создан. Сохраните эти данные!", name),
        }),
    )
}

async fn publish_code(
    State(state): State<AppState>,
    Json(req): Json<PublishRequest>,
) -> (StatusCode, Json<PublishResponse>) {
    let clients = state.clients.lock().unwrap();
    if !clients.iter().any(|c| c.id == req.client_id) {
        return (
            StatusCode::NOT_FOUND,
            Json(PublishResponse {
                success: false,
                message: "Client not found".to_string(),
            }),
        );
    }

    let mut versions = state.code_versions.lock().unwrap();
    for v in versions.iter_mut() {
        if v.client_id == req.client_id && v.is_active {
            v.is_active = false;
        }
    }

    use sha2::{Sha256, Digest};
    let mut hasher = Sha256::new();
    hasher.update(req.python_code.as_bytes());
    let code_hash = format!("{:x}", hasher.finalize());

    // Шифруем код перед сохранением
    let encrypted_code = match encryption::encrypt(&req.python_code) {
        Ok(encrypted) => encrypted,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(PublishResponse {
                    success: false,
                    message: format!("Ошибка шифрования: {}", e),
                }),
            )
        }
    };

    versions.push(CodeVersion {
        id: uuid::Uuid::new_v4().to_string(),
        client_id: req.client_id.clone(),
        version: req.version.clone(),
        code_hash,
        python_code: Some(encrypted_code),
        created_at: chrono::Utc::now().to_rfc3339(),
        is_active: true,
    });

    (
        StatusCode::OK,
        Json(PublishResponse {
            success: true,
            message: format!("Код опубликован для {}", req.client_id),
        }),
    )
}

async fn list_clients(State(state): State<AppState>) -> Json<Vec<Client>> {
    let clients = state.clients.lock().unwrap();
    Json(clients.clone())
}

async fn get_versions(
    State(state): State<AppState>,
    client_id: String,
) -> Json<Vec<CodeVersion>> {
    let versions = state.code_versions.lock().unwrap();
    Json(
        versions
            .iter()
            .filter(|v| v.client_id == client_id)
            .cloned()
            .collect(),
    )
}

// --- Инициализация сервера ---

pub fn create_router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/api/login", post(login))
        .route("/api/code/{client_id}", get(get_code))
        .route("/api/admin/create-client", post(create_client))
        .route("/api/admin/publish", post(publish_code))
        .route("/api/admin/clients", get(list_clients))
        .route("/api/admin/versions/{client_id}", get(get_versions))
        .with_state(state)
}

pub async fn run_server(state: AppState, port: u16) -> Result<(), Box<dyn std::error::Error>> {
    let app = create_router(state);
    let addr = format!("127.0.0.1:{}", port);
    println!("Server running on http://{}", addr);
    
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    axum::serve(listener, app).await?;
    
    Ok(())
}
