// windows_subsystem removed to show errors in console on Windows

mod server;
mod encryption;

use std::process::Command;
use std::fs;
use tauri::Manager;
use btleplug::api::{Central, Manager as BtManager, ScanFilter, Peripheral as _, CharPropFlags};
use btleplug::platform::Manager as BtPlatformManager;
use std::time::Duration;
use tokio::time::sleep;
use tauri_plugin_dialog::DialogExt;
use futures::StreamExt;
use std::sync::Mutex;
use tokio::sync::Mutex as AsyncMutex;

use server::{AppState, Client};

// --- Инициализация базы данных ---

fn init_database(state: &AppState) {
    // Инициализируем шифрование (master password можно изменить)
    encryption::init_encryption("pybricks_master_key_2026");
    
    // Создаём тестового клиента, если база пустая
    let clients = state.clients.lock().unwrap();
    if clients.is_empty() {
        use bcrypt::{hash, DEFAULT_COST};
        let password_hash = hash("test123", DEFAULT_COST).unwrap();
        state.clients.lock().unwrap().push(Client {
            id: "client_test".to_string(),
            name: Some("Тестовый клиент".to_string()),
            password_hash,
            created_at: chrono::Utc::now().to_rfc3339(),
            is_active: true,
        });
        println!("Создан тестовый клиент: client_test / test123");
    }
}

// --- Кроссплатформенный запуск pybricksdev ---

// Получение пути к Python (встроенный на Windows, системный на macOS/Linux)
fn get_python_path() -> String {
    #[cfg(windows)]
    {
        std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent().map(|p| p.to_path_buf()))
            .and_then(|app_dir| {
                // Проверяем resources/python/Scripts/python.exe (venv структура)
                let resources_python = app_dir.join("resources").join("python").join("Scripts").join("python.exe");
                if resources_python.exists() {
                    return Some(resources_python.to_string_lossy().to_string());
                }
                // Проверяем resources/python/python.exe (embeddable структура)
                let embeddable_python = app_dir.join("resources").join("python").join("python.exe");
                if embeddable_python.exists() {
                    return Some(embeddable_python.to_string_lossy().to_string());
                }
                // Fallback: python/python.exe (старая структура)
                let old_python = app_dir.join("python").join("Scripts").join("python.exe");
                if old_python.exists() {
                    return Some(old_python.to_string_lossy().to_string());
                }
                None
            })
            .unwrap_or_else(|| {
                eprintln!("ERROR: Python not found in app directory!");
                "python".to_string()
            })
    }
    #[cfg(not(windows))]
    {
        "python3".to_string()
    }
}

// Получение пути к pybricksdev package (для PYTHONPATH)
fn get_pybricksdev_path() -> Option<String> {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|p| p.to_path_buf()))
        .and_then(|app_dir| {
            // Проверяем resources/pybricksdev
            let resources_pybricksdev = app_dir.join("resources").join("pybricksdev");
            if resources_pybricksdev.exists() {
                return Some(resources_pybricksdev.to_string_lossy().to_string());
            }
            // Fallback: pybricksdev (старая структура)
            let old_pybricksdev = app_dir.join("pybricksdev");
            if old_pybricksdev.exists() {
                return Some(old_pybricksdev.to_string_lossy().to_string());
            }
            None
        })
}

// Проверка, установлен ли pybricksdev
fn check_pybricksdev_installed() -> bool {
    let python = get_python_path();
    let pybricksdev = match get_pybricksdev_path() {
        Some(p) => p,
        None => return false,
    };

    let mut cmd = Command::new(&python);
    cmd.args(&["-m", "pybricksdev", "--version"])
       .env("PYTHONPATH", &pybricksdev)
       .current_dir(&pybricksdev);

    let output = cmd.output();
    match output {
        Ok(out) => out.status.success(),
        Err(_) => false,
    }
}

// Установка pybricksdev через pip (если встроенный Python есть)
#[tauri::command]
async fn install_pybricksdev(_app: tauri::AppHandle) -> Result<String, String> {
    let python = get_python_path();
    let pybricksdev = get_pybricksdev_path().ok_or("pybricksdev не найден во встроенных ресурсах")?;

    #[cfg(windows)]
    let output = Command::new("cmd")
        .args(&["/c", &format!("\"{}\" -m pip install pybricksdev", python)])
        .current_dir(&pybricksdev)
        .output();
    
    #[cfg(not(windows))]
    let output = Command::new("sh")
        .args(&["-c", &format!("\"{}\" -m pip install pybricksdev", python)])
        .current_dir(&pybricksdev)
        .output();

    match output {
        Ok(out) => {
            if out.status.success() {
                Ok("pybricksdev успешно установлен!".to_string())
            } else {
                Err(format!("Ошибка установки: {}", String::from_utf8_lossy(&out.stderr)))
            }
        }
        Err(e) => Err(format!("pip не найден: {}", e)),
    }
}

// Проверка всех зависимостей
#[tauri::command]
async fn check_dependencies(_app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let python = get_python_path();
    let pybricksdev_path = get_pybricksdev_path();
    
    // На macOS/Linux python3 — системный, всегда доступен
    // На Windows — встроенный python.exe рядом с приложением
    let has_python = if cfg!(windows) {
        python.ends_with("python.exe")
    } else {
        python == "python3"
    };
    
    let has_pybricksdev = check_pybricksdev_installed();

    let status = serde_json::json!({
        "python_path": python,
        "python_installed": has_python,
        "pybricksdev_path": pybricksdev_path.unwrap_or_default(),
        "pybricksdev_installed": has_pybricksdev,
        "ready": has_python && has_pybricksdev
    });

    Ok(status)
}

fn run_pybricksdev(args: &[&str]) -> std::io::Result<std::process::Output> {
    let python = get_python_path();
    let pybricksdev = get_pybricksdev_path().ok_or_else(|| {
        std::io::Error::new(std::io::ErrorKind::NotFound, "pybricksdev не найден")
    })?;

    eprintln!("DEBUG: Running pybricksdev: python={}, args={:?}", python, args);
    eprintln!("DEBUG: pybricksdev dir exists: {}", std::path::Path::new(&pybricksdev).exists());

    let mut cmd = Command::new(&python);
    cmd.args(&["-m", "pybricksdev"])
       .args(args)
       .env("PYTHONPATH", &pybricksdev)
       .current_dir(&pybricksdev);

    let output = cmd.output()?;
    
    if !output.status.success() {
        eprintln!("DEBUG: pybricksdev stderr: {}", String::from_utf8_lossy(&output.stderr));
        eprintln!("DEBUG: pybricksdev stdout: {}", String::from_utf8_lossy(&output.stdout));
    }

    Ok(output)
}

// --- Глобальное состояние телеметрии ---
static LAST_TELEMETRY: Mutex<Option<serde_json::Value>> = Mutex::new(None);
static HUB_CONNECTION: AsyncMutex<Option<HubConnection>> = AsyncMutex::const_new(None);

struct HubConnection {
    peripheral: btleplug::platform::Peripheral,
    notification_stream: futures::stream::BoxStream<'static, btleplug::api::ValueNotification>,
}

#[tauri::command]
async fn compile_code(code: String) -> Result<String, String> {
    let tmp_dir = std::env::temp_dir().join("pybricks_build");
    fs::create_dir_all(&tmp_dir).map_err(|e| format!("Ошибка создания temp dir: {}", e))?;
    
    let py_path = tmp_dir.join("main.py");
    
    if let Err(e) = fs::write(&py_path, &code) { return Err(format!("Save error: {}", e)); }
    
    let py_path_str = py_path.to_string_lossy().to_string();
    let output = run_pybricksdev(&["compile", &py_path_str])
        .map_err(|e| format!("pybricksdev not found: {}", e))?;
    
    if output.status.success() {
        Ok("Compilation successful".into())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

#[tauri::command]
async fn upload_code() -> Result<String, String> {
    let tmp_dir = std::env::temp_dir().join("pybricks_build");
    let py_path = tmp_dir.join("main.py");
    let py_path_str = py_path.to_string_lossy().to_string();
    
    let output = run_pybricksdev(&["run", "ble", &py_path_str])
        .map_err(|e| format!("Upload error: {}", e))?;
    
    if output.status.success() {
        Ok("Upload successful!".into())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

#[tauri::command]
async fn compile_and_save_mpy(app: tauri::AppHandle, code: String, default_name: String) -> Result<String, String> {
    let tmp_dir = std::env::temp_dir().join("pybricks_build");
    fs::create_dir_all(&tmp_dir).map_err(|e| format!("Ошибка создания temp dir: {}", e))?;
    
    let py_path = tmp_dir.join("main.py");
    fs::write(&py_path, &code).map_err(|e| format!("Ошибка записи кода: {}", e))?;
    
    // Компилируем: pybricksdev compile --bin main.py (stdout = main.mpy)
    let py_str = py_path.to_string_lossy().to_string();
    
    let output = run_pybricksdev(&["compile", "--bin", &py_str])
        .map_err(|e| format!("pybricksdev not found: {}", e))?;
    
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    
    let mpy_content = output.stdout;
    
    if mpy_content.is_empty() {
        return Err("Результат компиляции пуст. Проверьте код.".to_string());
    }
    
    let app_clone = app.clone();
    let default_name_clone = default_name.clone();
    let path_result = tokio::task::spawn_blocking(move || {
        app_clone.dialog().file()
            .set_file_name(&default_name_clone)
            .add_filter("Compiled Python", &["mpy"])
            .blocking_save_file()
    })
    .await
    .map_err(|e| format!("Dialog thread error: {}", e))?;
    
    match path_result {
        Some(path) => {
            let path_str = path.as_path().ok_or("Invalid path")?;
            fs::write(path_str, &mpy_content).map_err(|e| format!("Ошибка записи: {}", e))?;
            Ok(format!("Сохранено в: {}", path_str.display()))
        }
        None => Err("Отменено".into()),
    }
}

#[tauri::command]
async fn scan_hubs() -> Result<Vec<String>, String> {
    let manager = BtPlatformManager::new().await.map_err(|e| e.to_string())?;
    let adapters = manager.adapters().await.map_err(|e| e.to_string())?;
    if adapters.is_empty() { return Err("Bluetooth OFF".into()); }
    let central = &adapters[0]; central.start_scan(ScanFilter::default()).await.map_err(|e| e.to_string())?;
    sleep(Duration::from_secs(3)).await;
    let mut found_hubs = Vec::new(); let peripherals = central.peripherals().await.map_err(|e| e.to_string())?;
    for p in peripherals { if let Ok(Some(properties)) = p.properties().await { let name = properties.local_name.unwrap_or_else(|| "Unknown".to_string()); if name.contains("Hub") || name.contains("Pybricks") { found_hubs.push(name); } } }
    central.stop_scan().await.map_err(|e| e.to_string())?; Ok(found_hubs)
}

#[tauri::command]
async fn connect_telemetry(hub_name: String) -> Result<(), String> {
    let manager = BtPlatformManager::new().await.map_err(|e| e.to_string())?;
    let adapters = manager.adapters().await.map_err(|e| e.to_string())?;
    if adapters.is_empty() { return Err("Bluetooth OFF".into()); }

    let central = &adapters[0];
    central.start_scan(ScanFilter::default()).await.map_err(|e| e.to_string())?;
    sleep(Duration::from_secs(3)).await;
    central.stop_scan().await.map_err(|e| e.to_string())?;

    let peripherals = central.peripherals().await.map_err(|e| e.to_string())?;
    
    let mut target = None;
    for p in peripherals {
        if let Ok(Some(props)) = p.properties().await {
            if let Some(name) = props.local_name {
                if name.contains(&hub_name) {
                    target = Some(p);
                    break;
                }
            }
        }
    }
    let target = target.ok_or("Hub not found")?;

    target.connect().await.map_err(|e| e.to_string())?;
    target.discover_services().await.map_err(|e| e.to_string())?;

    let characteristics = target.characteristics();
    let notify_char = characteristics.iter()
        .find(|c| c.properties.contains(CharPropFlags::NOTIFY))
        .ok_or("No notify characteristic found")?;

    target.subscribe(notify_char).await.map_err(|e| e.to_string())?;
    let stream = target.notifications().await.map_err(|e| e.to_string())?;

    let mut conn = HUB_CONNECTION.lock().await;
    *conn = Some(HubConnection {
        peripheral: target,
        notification_stream: stream,
    });

    tokio::spawn(async move {
        let mut conn_guard = HUB_CONNECTION.lock().await;
        if let Some(conn) = conn_guard.as_mut() {
            while let Some(notification) = conn.notification_stream.next().await {
                if let Ok(json) = serde_json::from_slice::<serde_json::Value>(&notification.value) {
                    *LAST_TELEMETRY.lock().unwrap() = Some(json);
                }
            }
        }
    });

    Ok(())
}

#[tauri::command]
async fn get_telemetry() -> Result<Option<serde_json::Value>, String> {
    Ok(LAST_TELEMETRY.lock().unwrap().clone())
}

#[tauri::command]
async fn disconnect_telemetry() -> Result<(), String> {
    let mut conn = HUB_CONNECTION.lock().await;
    if let Some(c) = conn.take() { c.peripheral.disconnect().await.map_err(|e| e.to_string())?; }
    *LAST_TELEMETRY.lock().unwrap() = None;
    Ok(())
}

#[tauri::command]
async fn save_file_dialog(app: tauri::AppHandle, content: String, default_name: String) -> Result<String, String> {
    let file_path = app.dialog().file().set_file_name(&default_name).add_filter("Data/Code", &["py", "mpy", "csv"]).blocking_save_file();
    if let Some(path) = file_path {
        let path = path.as_path().ok_or("Invalid path")?;
        if let Err(e) = fs::write(path, content) { return Err(format!("Ошибка записи: {}", e)); }
        Ok(format!("Сохранено: {}", path.display()))
    } else { Err("Отменено".into()) }
}

#[tauri::command]
async fn open_mpy_dialog(app: tauri::AppHandle) -> Result<String, String> {
    let file_path = app.dialog().file().add_filter("Compiled Python", &["mpy"]).blocking_pick_file();
    if let Some(path) = file_path { Ok(path.to_string()) } else { Err("Отменено".into()) }
}

#[tauri::command]
async fn upload_mpy_file(path: String) -> Result<String, String> {
    let output = run_pybricksdev(&["run", "ble", &path])
        .map_err(|e| format!("Upload error: {}", e))?;
    if output.status.success() {
        Ok("MPY Upload successful!".into())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

// --- Команды для работы с прошивкой ---

#[tauri::command]
async fn flash_pybricks_firmware(path: String) -> Result<(), String> {
    let output = run_pybricksdev(&["flash", &path])
        .map_err(|e| format!("Ошибка запуска pybricksdev: {}", e))?;
    if output.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

#[tauri::command]
async fn backup_firmware(app: tauri::AppHandle) -> Result<String, String> {
    // Бэкап оригинальной прошивки через dfu-util
    let file_path = app.dialog().file().set_file_name("original_firmware.bin").add_filter("Binary", &["bin"]).blocking_save_file();
    if let Some(path) = file_path {
        let path_str = path.to_string();
        // ВАЖНО: пользователю нужен установленный dfu-util (brew install dfu-util / pip install dfu-util)
        let output = Command::new("dfu-util")
            .args(&["-U", &path_str])
            .output();
        match output {
            Ok(out) => if out.status.success() { Ok(path_str) } else { Err(String::from_utf8_lossy(&out.stderr).to_string()) },
            Err(e) => Err(format!("Ошибка запуска dfu-util (убедитесь, что он установлен): {}", e)),
        }
    } else {
        Err("Отменено".into())
    }
}

#[tauri::command]
async fn restore_firmware(app: tauri::AppHandle, path: String) -> Result<(), String> {
    // Восстановление оригинальной прошивки через dfu-util
    // Если путь не передан, даем выбрать
    let target_path = if path.is_empty() {
        let file_path = app.dialog().file().add_filter("Binary", &["bin"]).blocking_pick_file();
        if let Some(p) = file_path { p.to_string() } else { return Err("Отменено".into()); }
    } else {
        path
    };

    let output = Command::new("dfu-util")
        .args(&["-D", &target_path])
        .output();
    match output {
        Ok(out) => if out.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&out.stderr).to_string()) },
        Err(e) => Err(format!("Ошибка запуска dfu-util (убедитесь, что он установлен): {}", e)),
    }
}

fn main() {
    eprintln!("DEBUG: Application starting...");
    eprintln!("DEBUG: current_exe: {:?}", std::env::current_exe());
    
    // Инициализируем состояние сервера
    let state = AppState {
        clients: std::sync::Arc::new(std::sync::Mutex::new(Vec::new())),
        code_versions: std::sync::Arc::new(std::sync::Mutex::new(Vec::new())),
        logs: std::sync::Arc::new(std::sync::Mutex::new(Vec::new())),
    };

    // Инициализируем базу данных
    init_database(&state);

    // Запускаем сервер в отдельном потоке
    let state_clone = state.clone();
    std::thread::spawn(move || {
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            // Запускаем сервер на порту 8000
            if let Err(e) = server::run_server(state_clone, 8000).await {
                eprintln!("Server error: {}", e);
            }
        });
    });

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            compile_code, upload_code, compile_and_save_mpy, scan_hubs,
            connect_telemetry, get_telemetry, disconnect_telemetry,
            save_file_dialog, open_mpy_dialog, upload_mpy_file,
            flash_pybricks_firmware, backup_firmware, restore_firmware,
            install_pybricksdev, check_dependencies
        ])
        .setup(|app| {
            eprintln!("DEBUG: Setup called");
            let windows = app.webview_windows();
            eprintln!("DEBUG: Windows: {:?}", windows.keys().collect::<Vec<_>>());
            
            for (name, window) in windows {
                eprintln!("DEBUG: Showing window: {}", name);
                window.show().unwrap();
                window.set_focus().unwrap();
                window.set_always_on_top(true).unwrap();
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    eprintln!("DEBUG: Close requested");
                    api.prevent_close();
                    window.hide().unwrap();
                }
                tauri::WindowEvent::Focused(focused) => {
                    eprintln!("DEBUG: Window focused: {}", focused);
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
