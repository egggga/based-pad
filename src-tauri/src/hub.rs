use btleplug::api::{Central, CharPropFlags, Manager as _, Peripheral as _, ScanFilter, WriteType};
use btleplug::platform::{Manager, Peripheral};
use futures::StreamExt;
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::State;
use tokio::time;
use uuid::Uuid;

const PYBRICKS_SERVICE_UUID: Uuid = Uuid::from_u128(0xc5f50001_8280_46da_89f4_6d8051e4aeef);
const PYBRICKS_COMMAND_UUID: Uuid = Uuid::from_u128(0xc5f50002_8280_46da_89f4_6d8051e4aeef);
const PYBRICKS_CAPS_UUID: Uuid = Uuid::from_u128(0xc5f50003_8280_46da_89f4_6d8051e4aeef);

// Device Information Service (0x180A).
const DI_SERVICE_UUID: Uuid = Uuid::from_u128(0x0000180a_0000_1000_8000_00805f9b34fb);
const FW_REV_UUID: Uuid = Uuid::from_u128(0x00002a26_0000_1000_8000_00805f9b34fb);
const SW_REV_UUID: Uuid = Uuid::from_u128(0x00002a28_0000_1000_8000_00805f9b34fb);
const PNP_ID_UUID: Uuid = Uuid::from_u128(0x00002a50_0000_1000_8000_00805f9b34fb);

// Команды протокола Pybricks (см. pybricksdev/ble/pybricks.py и protocol.ts).
const CMD_STOP_USER_PROGRAM: u8 = 0;
const CMD_START_USER_PROGRAM: u8 = 1;
const CMD_START_REPL: u8 = 2;
const CMD_WRITE_USER_PROGRAM_META: u8 = 3;
const CMD_WRITE_USER_RAM: u8 = 4;
const PROGRAM_ID_REPL: u8 = 128;
const CMD_WRITE_STDIN: u8 = 6;
// События протокола Pybricks (pybricks-ble-profile.md).
const EVENT_WRITE_STDOUT: u8 = 1;
const EVENT_WRITE_APP_DATA: u8 = 2;
const CAP_HAS_REPL: u32 = 1 << 0;
const CAP_MULTI_MPY6: u32 = 1 << 1;
const CAP_MULTI_MPY6_NATIVE: u32 = 1 << 2;

const SCAN_SECONDS: u64 = 2;
// WinRT может бесконечно ждать подключение, если хаб уже занят другим приложением.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const STDOUT_LIMIT: usize = 16 * 1024;
const APP_DATA_LIMIT: usize = 64 * 1024;

#[derive(Default)]
pub struct HubState {
    pub peripheral: Arc<Mutex<Option<Peripheral>>>,
    pub name: Arc<Mutex<Option<String>>>,
    pub hub_type_id: Arc<Mutex<Option<String>>>,
    pub protocol: Arc<Mutex<(u32, u32)>>,
    pub firmware_revision: Arc<Mutex<Option<String>>>,
    pub stdout: Arc<Mutex<VecDeque<u8>>>,
    /// Данные от события `WRITE_APP_DATA` (0x02) — отдельный канал от stdout.
    pub app_data: Arc<Mutex<VecDeque<u8>>>,
    pub max_write: Arc<Mutex<usize>>,
    /// Максимальный размер пользовательской программы из capabilities (байт).
    pub max_user_program_size: Arc<Mutex<usize>>,
    /// Флаги возможностей хаба из характеристики capabilities.
    pub capabilities: Arc<Mutex<u32>>,
    pub has_repl: Arc<Mutex<bool>>,
    pub repl_started: Arc<Mutex<bool>>,
    /// Хабы, найденные последним сканированием: id -> (Peripheral, HubInfo).
    pub discovered: Arc<Mutex<HashMap<String, (Peripheral, HubInfo)>>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HubInfo {
    /// Стабильный идентификатор (адрес BLE) — используется для подключения.
    pub id: String,
    pub name: String,
    pub hub_type: String,
    pub hub_type_id: String,
    pub rssi: Option<i16>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HubDetails {
    pub name: String,
    pub hub_type: String,
    pub protocol: String,
    pub firmware: String,
    pub has_repl: bool,
}

fn lock<T>(value: &Mutex<T>) -> Result<std::sync::MutexGuard<'_, T>, String> {
    value
        .lock()
        .map_err(|_| "Блокировка состояния хаба нарушена".to_string())
}

/// Идентификатор типа хаба по имени из advertisement data.
fn hub_type_from_name(name: &str) -> &'static str {
    let lower = name.to_lowercase();
    if lower.contains("essential") {
        "essentialhub"
    } else if lower.contains("inventor") || lower.contains("mindstorms") {
        "inventorhub"
    } else if lower.contains("prime") || lower.contains("spike") {
        "primehub"
    } else if lower.contains("technic") {
        "technichub"
    } else if lower.contains("city") {
        "cityhub"
    } else if lower.contains("move") || lower.contains("boost") {
        "movehub"
    } else if lower.contains("ev3") {
        "ev3"
    } else {
        "unknown"
    }
}

/// Точное определение типа по PnP ID из Device Information Service.
/// productId/productVersion из pybricks-code hubPicker + technical-info/assigned-numbers.
fn hub_type_from_pnp(data: &[u8]) -> Option<&'static str> {
    if data.len() < 7 {
        return None;
    }
    let product_id = u16::from_le_bytes([data[3], data[4]]);
    let product_version = u16::from_le_bytes([data[5], data[6]]);
    match (product_id, product_version) {
        (0x40, _) => Some("movehub"),
        (0x41, _) => Some("cityhub"),
        (0x80, _) => Some("technichub"),
        (0x81, 0) => Some("primehub"),
        (0x81, _) => Some("inventorhub"),
        (0x83, _) => Some("essentialhub"),
        (0xe2, _) => Some("ev3"),
        _ => None,
    }
}

fn hub_type_label(id: &str) -> &'static str {
    match id {
        "movehub" => "BOOST Move Hub",
        "cityhub" => "City Hub",
        "technichub" => "Technic Hub",
        "primehub" => "SPIKE Prime Hub",
        "essentialhub" => "SPIKE Essential Hub",
        "inventorhub" => "MINDSTORMS Robot Inventor Hub",
        "ev3" => "MINDSTORMS EV3",
        _ => "Pybricks-совместимый хаб",
    }
}

/// Разбирает строку Software Revision (например, "1.5.0") в (major, minor).
fn parse_version(value: &str) -> (u32, u32) {
    let parts: Vec<u32> = value
        .trim()
        .split('.')
        .take(2)
        .filter_map(|part| part.parse().ok())
        .collect();
    match parts.as_slice() {
        [major, minor] => (*major, *minor),
        [major] => (*major, 0),
        _ => (1, 0),
    }
}

/// Все хабы с прошивкой Pybricks advertise один и тот же сервис — этого достаточно,
/// чтобы поддержать любую модель без списка имён.
fn is_pybricks(name: &str, services: &[Uuid]) -> bool {
    if services.contains(&PYBRICKS_SERVICE_UUID) {
        return true;
    }
    // fallback на macOS, где UUID сервисов не всегда есть в advertisement data
    let lower = name.to_lowercase();
    lower.contains("pybricks")
        || [
            "technic hub",
            "city hub",
            "boost hub",
            "prime hub",
            "inventor hub",
            "essential hub",
            "spike",
            "mindstorms",
        ]
        .iter()
        .any(|part| lower.contains(part))
}

/// Разбор характеристики capabilities: max write size (u16), флаги (u32),
/// максимальный размер пользовательской программы (u32, с v1.2.0).
fn parse_capabilities(data: &[u8]) -> (usize, u32, usize) {
    if data.len() < 6 {
        return (20, 0, 0);
    }
    let max_write = u16::from_le_bytes([data[0], data[1]]) as usize;
    let flags = u32::from_le_bytes([data[2], data[3], data[4], data[5]]);
    let max_program = if data.len() >= 10 {
        u32::from_le_bytes([data[6], data[7], data[8], data[9]]) as usize
    } else {
        0
    };
    (
        if max_write > 1 { max_write } else { 20 },
        flags,
        max_program,
    )
}

/// Сведения о `.mpy`-файле, понятные пользователю до загрузки на хаб.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MpyInfo {
    pub size: usize,
    pub format: String,
    pub abi: u8,
    pub modules: Vec<String>,
    /// Эвристика: в байткоде встречаются `AppData` и `write_json`/`write_bytes`.
    pub app_data_hint: bool,
}

fn mpy_abi(bytes: &[u8]) -> Option<u8> {
    if bytes.len() >= 2 && bytes[0] == b'M' && (bytes[1] == 5 || bytes[1] == 6) {
        Some(bytes[1])
    } else {
        None
    }
}

/// Проверяет формат, который понимает Pybricks: один `.mpy` или multi-mpy6
/// (`<u32 size><name>\0<mpy>` для каждого модуля).
fn inspect_mpy_bytes(program: &[u8]) -> Result<MpyInfo, String> {
    if program.len() < 4 {
        return Err("Файл .mpy слишком маленький".to_string());
    }

    let mut modules = Vec::new();
    let mut offset = 0;
    let mut abi = 0;
    while offset + 4 <= program.len() {
        let size = u32::from_le_bytes([
            program[offset],
            program[offset + 1],
            program[offset + 2],
            program[offset + 3],
        ]) as usize;
        if size == 0 || size > program.len() {
            break;
        }
        let name_start = offset + 4;
        let Some(name_len) = program[name_start..].iter().position(|byte| *byte == 0) else {
            break;
        };
        let Ok(name) = std::str::from_utf8(&program[name_start..name_start + name_len]) else {
            break;
        };
        let data_start = name_start + name_len + 1;
        if name.is_empty() || data_start + size > program.len() {
            break;
        }
        let Some(module_abi) = mpy_abi(&program[data_start..data_start + size]) else {
            break;
        };
        modules.push(name.to_string());
        if abi == 0 {
            abi = module_abi;
        }
        offset = data_start + size;
    }

    let format = if !modules.is_empty() && offset == program.len() {
        if abi == 6 {
            "multi-mpy6"
        } else {
            "multi-mpy5"
        }
    } else if let Some(single_abi) = mpy_abi(program) {
        modules.push("__main__".to_string());
        abi = single_abi;
        if abi == 6 {
            "mpy6"
        } else {
            "mpy5"
        }
    } else {
        return Err("Это не .mpy-файл Pybricks: ожидается MPY v6 или multi-mpy6".to_string());
    };

    let text: Vec<u8> = program.to_vec();
    let has_name = text.windows(7).any(|window| window == b"AppData");
    let has_write = text.windows(10).any(|window| window == b"write_json")
        || text.windows(11).any(|window| window == b"write_bytes")
        || text.windows(9).any(|window| window == b"configure");

    Ok(MpyInfo {
        size: program.len(),
        format: format.to_string(),
        abi,
        modules,
        app_data_hint: has_name && has_write,
    })
}

async fn find_adapter() -> Result<btleplug::platform::Adapter, String> {
    let manager = Manager::new().await.map_err(|err| err.to_string())?;
    let adapters = manager.adapters().await.map_err(|err| err.to_string())?;
    adapters
        .into_iter()
        .next()
        .ok_or_else(|| "Bluetooth-адаптер не найден".to_string())
}

async fn discover(state: &HubState) -> Result<Vec<HubInfo>, String> {
    let adapter = find_adapter().await?;
    adapter
        .start_scan(ScanFilter::default())
        .await
        .map_err(|err| format!("Не удалось начать сканирование: {err}"))?;
    time::sleep(Duration::from_secs(SCAN_SECONDS)).await;

    let mut cache = HashMap::new();
    let peripherals = adapter.peripherals().await;
    let _ = adapter.stop_scan().await;

    let peripherals =
        peripherals.map_err(|err| format!("Не удалось получить список устройств: {err}"))?;
    for peripheral in peripherals {
        let Ok(Some(props)) = peripheral.properties().await else {
            continue;
        };
        let name = props
            .local_name
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| "Pybricks Hub".to_string());
        if !is_pybricks(&name, &props.services) {
            continue;
        }
        let id = props.address.to_string();
        let type_id = hub_type_from_name(&name);
        let info = HubInfo {
            id: id.clone(),
            hub_type: hub_type_label(type_id).to_string(),
            hub_type_id: type_id.to_string(),
            name,
            rssi: props.rssi,
        };
        cache.insert(id, (peripheral, info));
    }

    // Windows BLE может отдать один адрес дважды (устаревшая и свежая записи с разными
    // именами). Сортировка по имени разносит такие записи, и dedup_by их не убирает —
    // поэтому уникальность определяем по адресу, а не по соседству в списке.
    let found = unique_hubs(cache.values().map(|(_, info)| info.clone()));
    *lock(&state.discovered)? = cache;
    Ok(found)
}

/// Оставляет по одной записи на BLE-адрес и возвращает стабильный порядок для UI.
fn unique_hubs(entries: impl IntoIterator<Item = HubInfo>) -> Vec<HubInfo> {
    let mut by_id: HashMap<String, HubInfo> = HashMap::new();
    for info in entries {
        by_id.entry(info.id.clone()).or_insert(info);
    }
    let mut found: Vec<HubInfo> = by_id.into_values().collect();
    found.sort_by(|a, b| a.name.cmp(&b.name).then_with(|| a.id.cmp(&b.id)));
    found
}

#[tauri::command]
pub async fn scan_hubs(state: State<'_, HubState>) -> Result<Vec<HubInfo>, String> {
    discover(&state).await
}

fn cached_hub(state: &HubState, id: &str) -> Result<(Peripheral, HubInfo), String> {
    lock(&state.discovered)?
        .get(id)
        .cloned()
        .ok_or_else(|| "Хаб не найден. Повторите сканирование.".to_string())
}

async fn connect_and_discover(peripheral: &Peripheral) -> Result<(), String> {
    time::timeout(CONNECT_TIMEOUT, peripheral.connect())
        .await
        .map_err(|_| "хаб не ответил на подключение (таймаут)".to_string())?
        .map_err(|err| err.to_string())?;
    time::timeout(CONNECT_TIMEOUT, peripheral.discover_services())
        .await
        .map_err(|_| "хаб не ответил на запрос сервисов (таймаут)".to_string())?
        .map_err(|err| err.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn connect_hub(hub_id: String, state: State<'_, HubState>) -> Result<(), String> {
    // Если список устарел — пересканируем.
    if lock(&state.discovered)?.get(&hub_id).is_none() {
        discover(&state).await?;
    }
    let (peripheral, hub_info) = cached_hub(&state, &hub_id)?;

    // Windows/WinRT иногда отклоняет первую попытку сразу после сканирования.
    // Повтор с короткой паузой и сбросом состояния решает это без участия пользователя.
    let connect_result = match connect_and_discover(&peripheral).await {
        Ok(()) => Ok(()),
        Err(first) => {
            time::sleep(Duration::from_millis(500)).await;
            let _ = peripheral.disconnect().await;
            time::sleep(Duration::from_millis(200)).await;
            connect_and_discover(&peripheral).await.map_err(|_| first)
        }
    };
    connect_result.map_err(|err| {
        format!(
            "Не удалось подключиться к {}: {err}. Закройте Pybricks Code и перезапустите хаб",
            hub_info.name
        )
    })?;

    let command_char = peripheral
        .characteristics()
        .into_iter()
        .find(|char| char.uuid == PYBRICKS_COMMAND_UUID)
        .ok_or(
            "Хаб не предоставляет сервис команд Pybricks. Проверьте, что на нём установлена прошивка Pybricks и он не подключён к другому приложению",
        )?;
    time::timeout(CONNECT_TIMEOUT, peripheral.subscribe(&command_char))
        .await
        .map_err(|_| "Не удалось подписаться на события хаба: таймаут".to_string())?
        .map_err(|err| format!("Не удалось подписаться на события хаба: {err}"))?;

    let caps_char = peripheral
        .characteristics()
        .into_iter()
        .find(|char| char.uuid == PYBRICKS_CAPS_UUID);
    let mut max_write = 20;
    let mut max_user_program_size = 0;
    let mut capabilities = 0;
    let mut has_repl = false;
    if let Some(char) = caps_char {
        if let Ok(bytes) = peripheral.read(&char).await {
            let parsed = parse_capabilities(&bytes);
            max_write = parsed.0;
            capabilities = parsed.1;
            has_repl = parsed.1 & CAP_HAS_REPL != 0;
            max_user_program_size = parsed.2;
        }
    }

    // Device Information Service: версия протокола и PnP ID позволяют определить модель
    // точнее, чем имя из advertisement data.
    let characteristics = peripheral.characteristics();
    let has_device_info = peripheral
        .services()
        .iter()
        .any(|service| service.uuid == DI_SERVICE_UUID);
    let mut protocol = (1, 0);
    let mut firmware = String::new();
    let mut type_id = hub_type_from_name(&hub_info.name).to_string();
    if has_device_info {
        if let Some(char) = characteristics.iter().find(|char| char.uuid == SW_REV_UUID) {
            if let Ok(bytes) = peripheral.read(char).await {
                let version = String::from_utf8_lossy(&bytes).trim().to_string();
                protocol = parse_version(&version);
            }
        }
        if let Some(char) = characteristics.iter().find(|char| char.uuid == FW_REV_UUID) {
            if let Ok(bytes) = peripheral.read(char).await {
                firmware = String::from_utf8_lossy(&bytes).trim().to_string();
            }
        }
        if let Some(char) = characteristics.iter().find(|char| char.uuid == PNP_ID_UUID) {
            if let Ok(bytes) = peripheral.read(char).await {
                if let Some(found) = hub_type_from_pnp(&bytes) {
                    type_id = found.to_string();
                }
            }
        }
    }

    *lock(&state.name)? = Some(hub_info.name);
    *lock(&state.hub_type_id)? = Some(type_id);
    *lock(&state.protocol)? = protocol;
    *lock(&state.firmware_revision)? = Some(firmware);
    *lock(&state.max_write)? = max_write;
    *lock(&state.max_user_program_size)? = max_user_program_size;
    *lock(&state.capabilities)? = capabilities;
    *lock(&state.has_repl)? = has_repl;
    *lock(&state.repl_started)? = false;
    lock(&state.stdout)?.clear();
    lock(&state.app_data)?.clear();
    *lock(&state.peripheral)? = Some(peripheral.clone());

    let stdout = state.stdout.clone();
    let app_data = state.app_data.clone();
    tokio::spawn(async move {
        let Ok(mut stream) = peripheral.notifications().await else {
            return;
        };
        while let Some(notification) = stream.next().await {
            if notification.uuid != PYBRICKS_COMMAND_UUID {
                continue;
            }
            let Some(event_type) = notification.value.first().copied() else {
                continue;
            };
            match event_type {
                EVENT_WRITE_STDOUT => {
                    let mut buffer = stdout.lock().unwrap();
                    buffer.extend(notification.value[1..].iter().copied());
                    while buffer.len() > STDOUT_LIMIT {
                        buffer.pop_front();
                    }
                }
                EVENT_WRITE_APP_DATA => {
                    let mut buffer = app_data.lock().unwrap();
                    buffer.extend(notification.value[1..].iter().copied());
                    while buffer.len() > APP_DATA_LIMIT {
                        buffer.pop_front();
                    }
                }
                _ => {}
            }
        }
    });

    Ok(())
}

#[tauri::command]
pub async fn disconnect_hub(state: State<'_, HubState>) -> Result<(), String> {
    let peripheral = lock(&state.peripheral)?.take();
    if let Some(peripheral) = peripheral {
        peripheral
            .disconnect()
            .await
            .map_err(|err| format!("Не удалось отключиться: {err}"))?;
    }
    *lock(&state.name)? = None;
    *lock(&state.hub_type_id)? = None;
    *lock(&state.protocol)? = (1, 0);
    *lock(&state.firmware_revision)? = None;
    *lock(&state.has_repl)? = false;
    *lock(&state.repl_started)? = false;
    lock(&state.stdout)?.clear();
    Ok(())
}

fn command_characteristic(
    peripheral: &Peripheral,
) -> Result<btleplug::api::Characteristic, String> {
    peripheral
        .characteristics()
        .into_iter()
        .find(|char| {
            char.uuid == PYBRICKS_COMMAND_UUID && char.properties.contains(CharPropFlags::WRITE)
        })
        .ok_or_else(|| "Хаб не поддерживает запись команд Pybricks".to_string())
}

async fn write_stdin(
    peripheral: &Peripheral,
    payload: &[u8],
    max_write: usize,
) -> Result<(), String> {
    let characteristic = command_characteristic(peripheral)?;
    let chunk_size = max_write.saturating_sub(1).max(1);
    for chunk in payload.chunks(chunk_size) {
        let mut packet = Vec::with_capacity(chunk.len() + 1);
        packet.push(CMD_WRITE_STDIN);
        packet.extend_from_slice(chunk);
        peripheral
            .write(&characteristic, &packet, WriteType::WithResponse)
            .await
            .map_err(|err| format!("Ошибка записи в хаб: {err}"))?;
    }
    Ok(())
}

async fn ensure_repl(peripheral: &Peripheral, state: &HubState) -> Result<(), String> {
    if !*lock(&state.has_repl)? {
        return Err(
            "Этот хаб не поддерживает REPL. Обновите прошивку Pybricks до версии с REPL."
                .to_string(),
        );
    }
    let characteristic = command_characteristic(peripheral)?;
    // В протоколе 1.4+ REPL — это встроенная программа с ID 128.
    // В старых версиях использовалась отдельная команда START_REPL.
    let protocol = *lock(&state.protocol)?;
    let command: &[u8] = if protocol >= (1, 4) {
        &[CMD_START_USER_PROGRAM, PROGRAM_ID_REPL]
    } else {
        &[CMD_START_REPL]
    };
    peripheral
        .write(&characteristic, command, WriteType::WithResponse)
        .await
        .map_err(|err| format!("Не удалось запустить REPL хаба: {err}"))
}

fn connected_peripheral(state: &HubState) -> Result<Peripheral, String> {
    lock(&state.peripheral)?
        .clone()
        .ok_or_else(|| "Хаб не подключён".to_string())
}

async fn collect_stdout(state: &HubState, before: usize, timeout: Duration) -> String {
    let deadline = Instant::now() + timeout;
    let mut last_len = before;
    let mut stable_since: Option<Instant> = None;

    while Instant::now() < deadline {
        time::sleep(Duration::from_millis(50)).await;
        let len = lock(&state.stdout)
            .map(|buffer| buffer.len())
            .unwrap_or(before);
        if len <= before {
            continue;
        }
        if len != last_len {
            last_len = len;
            stable_since = Some(Instant::now());
        } else if stable_since
            .map(|moment| moment.elapsed() >= Duration::from_millis(200))
            .unwrap_or(false)
        {
            break;
        }
    }

    match lock(&state.stdout) {
        Ok(buffer) => {
            String::from_utf8_lossy(&buffer.iter().skip(before).copied().collect::<Vec<u8>>())
                .into_owned()
        }
        Err(_) => String::new(),
    }
}

#[tauri::command]
pub async fn repl_command(code: String, state: State<'_, HubState>) -> Result<String, String> {
    if code.trim().is_empty() {
        return Ok(String::new());
    }
    let peripheral = connected_peripheral(&state)?;
    let max_write = *lock(&state.max_write)?;

    if !*lock(&state.repl_started)? {
        ensure_repl(&peripheral, &state).await?;
        *lock(&state.repl_started)? = true;
    }

    let before = lock(&state.stdout)?.len();
    let mut payload = code.trim_end().as_bytes().to_vec();
    payload.push(b'\n');
    write_stdin(&peripheral, &payload, max_write).await?;

    Ok(collect_stdout(&state, before, Duration::from_secs(3)).await)
}

#[tauri::command]
pub async fn upload_code(code: String, state: State<'_, HubState>) -> Result<String, String> {
    crate::compile::check_python(&code)?;
    let peripheral = connected_peripheral(&state)?;
    let max_write = *lock(&state.max_write)?;

    if !*lock(&state.repl_started)? {
        ensure_repl(&peripheral, &state).await?;
        *lock(&state.repl_started)? = true;
    }

    let before = lock(&state.stdout)?.len();
    for line in code.lines() {
        let mut payload = line.as_bytes().to_vec();
        payload.push(b'\n');
        write_stdin(&peripheral, &payload, max_write).await?;
        time::sleep(Duration::from_millis(15)).await;
    }
    // Пустая строка завершает выполнение блока в REPL.
    write_stdin(&peripheral, b"\n", max_write).await?;

    let output = collect_stdout(&state, before, Duration::from_secs(3)).await;
    Ok(format!(
        "Код отправлен в REPL хаба (без сохранения в flash).\n{output}"
    ))
}

fn load_mpy(path: &str) -> Result<(String, Vec<u8>), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Путь к .mpy-файлу пустой".to_string());
    }
    let target = Path::new(trimmed);
    let name = target
        .file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_else(|| "program.mpy".to_string());
    let bytes = std::fs::read(target)
        .map_err(|err| format!("Не удалось прочитать {:?}: {err}", target.file_name()))?;
    Ok((name, bytes))
}

/// Проверяет файл до подключения к хабу — чтобы сразу показать формат и ABI.
#[tauri::command]
pub fn inspect_mpy_file(path: String) -> Result<MpyInfo, String> {
    let (_, bytes) = load_mpy(&path)?;
    inspect_mpy_bytes(&bytes)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MpyRunResult {
    pub message: String,
    pub info: MpyInfo,
}

async fn write_program_meta(
    peripheral: &Peripheral,
    characteristic: &btleplug::api::Characteristic,
    size: usize,
) -> Result<(), String> {
    let mut payload = Vec::with_capacity(5);
    payload.push(CMD_WRITE_USER_PROGRAM_META);
    payload.extend_from_slice(&(size as u32).to_le_bytes());
    peripheral
        .write(characteristic, &payload, WriteType::WithResponse)
        .await
        .map_err(|err| format!("Не удалось записать метаданные программы: {err}"))
}

/// Загружает `.mpy` в оперативную память хаба и запускает его.
/// Файл не сохраняется во flash: после перезагрузки программы не будет.
#[tauri::command]
pub async fn run_mpy_file(
    path: String,
    state: State<'_, HubState>,
) -> Result<MpyRunResult, String> {
    let (name, bytes) = load_mpy(&path)?;
    let info = inspect_mpy_bytes(&bytes)?;
    let peripheral = connected_peripheral(&state)?;
    let protocol = *lock(&state.protocol)?;
    if protocol < (1, 2) {
        return Err("Загрузка .mpy требует Pybricks Profile 1.2 или новее".to_string());
    }
    let capabilities = *lock(&state.capabilities)?;
    if capabilities & (CAP_MULTI_MPY6 | CAP_MULTI_MPY6_NATIVE) == 0 {
        return Err(
            "Этот хаб не поддерживает формат multi-mpy6. Обновите прошивку Pybricks.".to_string(),
        );
    }
    let max_program = *lock(&state.max_user_program_size)?;
    if max_program > 0 && bytes.len() > max_program {
        return Err(format!(
            "Программа слишком большая: {} байт, хаб допускает {} байт",
            bytes.len(),
            max_program
        ));
    }
    if info.abi != 6 {
        return Err(format!(
            "Файл скомпилирован для MPY v{}, хаб ожидает MPY v6",
            info.abi
        ));
    }

    let characteristic = command_characteristic(&peripheral)?;
    let max_write = *lock(&state.max_write)?;
    // STOP_USER_PROGRAM может вернуть ошибку, если программа не запущена — это нормально.
    let _ = peripheral
        .write(
            &characteristic,
            &[CMD_STOP_USER_PROGRAM],
            WriteType::WithResponse,
        )
        .await;
    *lock(&state.repl_started)? = false;
    lock(&state.stdout)?.clear();
    lock(&state.app_data)?.clear();

    // Процедура загрузки из pybricksdev: meta(0) → user RAM → meta(size) → start.
    write_program_meta(&peripheral, &characteristic, 0).await?;
    let payload_size = max_write.saturating_sub(5).max(1);
    for (index, chunk) in bytes.chunks(payload_size).enumerate() {
        let mut packet = Vec::with_capacity(5 + chunk.len());
        packet.push(CMD_WRITE_USER_RAM);
        packet.extend_from_slice(&((index * payload_size) as u32).to_le_bytes());
        packet.extend_from_slice(chunk);
        peripheral
            .write(&characteristic, &packet, WriteType::WithResponse)
            .await
            .map_err(|err| format!("Не удалось загрузить программу в хаб: {err}"))?;
    }
    write_program_meta(&peripheral, &characteristic, bytes.len()).await?;
    peripheral
        .write(
            &characteristic,
            &[CMD_START_USER_PROGRAM],
            WriteType::WithResponse,
        )
        .await
        .map_err(|err| format!("Не удалось запустить программу на хабе: {err}"))?;

    Ok(MpyRunResult {
        message: format!(
            "Запущен .mpy из RAM: {} ({} байт, {}).",
            name,
            info.size,
            info.modules.join(", ")
        ),
        info,
    })
}

#[tauri::command]
pub fn hub_details(state: State<'_, HubState>) -> Result<HubDetails, String> {
    let name = lock(&state.name)?
        .clone()
        .ok_or_else(|| "Хаб не подключён".to_string())?;
    let type_id = lock(&state.hub_type_id)?
        .clone()
        .unwrap_or_else(|| "unknown".into());
    let (major, minor) = *lock(&state.protocol)?;
    Ok(HubDetails {
        name,
        hub_type: hub_type_label(&type_id).to_string(),
        protocol: format!("{major}.{minor}"),
        firmware: lock(&state.firmware_revision)?
            .clone()
            .unwrap_or_else(|| "неизвестно".to_string()),
        has_repl: *lock(&state.has_repl)?,
    })
}

#[tauri::command]
pub async fn stop_program(state: State<'_, HubState>) -> Result<String, String> {
    let peripheral = connected_peripheral(&state)?;
    let characteristic = command_characteristic(&peripheral)?;
    peripheral
        .write(
            &characteristic,
            &[CMD_STOP_USER_PROGRAM],
            WriteType::WithResponse,
        )
        .await
        .map_err(|err| format!("Не удалось остановить программу: {err}"))?;
    *lock(&state.repl_started)? = false;
    Ok("Команда остановки отправлена на хаб".to_string())
}

/// Ищет последний JSON-объект в буфере. Сначала пробуем весь буфер целиком
/// (так приходят сообщения `WRITE_APP_DATA`), затем строки (как в stdout).
fn last_json(bytes: &[u8]) -> Option<serde_json::Value> {
    let text = String::from_utf8_lossy(bytes);
    let trimmed = text.trim();
    if trimmed.starts_with('{') {
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(trimmed) {
            return Some(value);
        }
    }
    for line in text
        .lines()
        .rev()
        .filter(|line| line.trim_start().starts_with('{'))
    {
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(line.trim()) {
            return Some(value);
        }
    }
    None
}

/// Возвращает последний JSON, который хаб отправил через `WRITE_APP_DATA`
/// (`AppData().write_bytes(...)`) или напечатал в stdout, не подменяя его демо-данными.
/// Официального метода `write_json()` в API Pybricks нет: он возможен только как
/// пользовательская обёртка, которая в итоге пишет в один из этих каналов.
/// Приведение полей к типам делается на фронтенде — так поддерживаются новые метрики
/// без изменения протокола.
#[tauri::command]
pub async fn get_telemetry(
    state: State<'_, HubState>,
) -> Result<Option<serde_json::Value>, String> {
    if lock(&state.peripheral)?.is_none() {
        return Ok(None);
    }

    let app_bytes: Vec<u8> = lock(&state.app_data)?.iter().copied().collect();
    if let Some(value) = last_json(&app_bytes) {
        return Ok(Some(value));
    }

    let stdout_bytes: Vec<u8> = lock(&state.stdout)?.iter().copied().collect();
    Ok(last_json(&stdout_bytes))
}

#[cfg(test)]
mod tests {
    use super::{
        hub_type_from_name, hub_type_from_pnp, inspect_mpy_bytes, last_json, parse_capabilities,
        parse_version, unique_hubs, HubInfo, CAP_HAS_REPL, CAP_MULTI_MPY6,
    };

    #[test]
    fn deduplicates_one_hub_reported_twice_with_different_names() {
        let hub = |id: &str, name: &str| HubInfo {
            id: id.to_string(),
            name: name.to_string(),
            hub_type: "Boost Hub".to_string(),
            hub_type_id: "boosthub".to_string(),
            rssi: None,
        };
        let found = unique_hubs([
            hub("AA:BB", "BOOST Move Hub"),
            hub("AA:BB", "Pybricks Hub"), // устаревшая запись того же адреса
            hub("CC:DD", "Technic Hub"),
        ]);
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].name, "BOOST Move Hub");
        assert_eq!(found[1].id, "CC:DD");
    }

    #[test]
    fn classifies_known_hubs() {
        assert_eq!(hub_type_from_name("Technic Hub"), "technichub");
        assert_eq!(hub_type_from_name("SPIKE Prime Hub"), "primehub");
        assert_eq!(hub_type_from_name("Unknown thing"), "unknown");
    }

    #[test]
    fn classifies_pnp_id() {
        // BT, LEGO VID 0x0397, product 0x81, version 1 -> Inventor Hub
        let pnp = [1u8, 0x97, 0x03, 0x81, 0x00, 0x01, 0x00];
        assert_eq!(hub_type_from_pnp(&pnp), Some("inventorhub"));
        let pnp = [1u8, 0x97, 0x03, 0x80, 0x00, 0x00, 0x00];
        assert_eq!(hub_type_from_pnp(&pnp), Some("technichub"));
        assert_eq!(hub_type_from_pnp(&[0, 1]), None);
    }

    #[test]
    fn parses_last_json_from_app_data_and_stdout() {
        let app_data = br#"{"speed":123,"pitch":1.5}"#;
        let value = last_json(app_data).expect("JSON must parse");
        assert_eq!(value["speed"], 123);

        let stdout = b"first line\n{\"speed\":1}\n{\"speed\":2}\n";
        let value = last_json(stdout).expect("JSON must parse");
        assert_eq!(value["speed"], 2);

        assert!(last_json(b"no json here").is_none());
    }

    #[test]
    fn parses_protocol_version() {
        assert_eq!(parse_version("1.5.0"), (1, 5));
        assert_eq!(parse_version("1.4"), (1, 4));
        assert_eq!(parse_version(""), (1, 0));
    }

    #[test]
    fn parses_capabilities() {
        // max_char_size = 100, HAS_REPL + MULTI_MPY6, max_user_prog_size = 32768
        let data = [100u8, 0, 3, 0, 0, 0, 0, 128, 0, 0];
        let (max_write, flags, max_program) = parse_capabilities(&data);
        assert_eq!(max_write, 100);
        assert_eq!(flags & CAP_HAS_REPL, CAP_HAS_REPL);
        assert_eq!(flags & CAP_MULTI_MPY6, CAP_MULTI_MPY6);
        assert_eq!(max_program, 32768);
    }

    #[test]
    fn capabilities_fallback() {
        let (max_write, flags, max_program) = parse_capabilities(&[1, 0]);
        assert_eq!(max_write, 20);
        assert_eq!(flags, 0);
        assert_eq!(max_program, 0);
    }

    #[test]
    fn inspects_single_and_multi_mpy() {
        let single = inspect_mpy_bytes(b"M\x06AppData write_json").expect("valid mpy6");
        assert_eq!(single.format, "mpy6");
        assert_eq!(single.abi, 6);
        assert!(single.app_data_hint);

        let mut multi = Vec::new();
        multi.extend_from_slice(&4u32.to_le_bytes());
        multi.extend_from_slice(b"__main__\0M\x06ab");
        let info = inspect_mpy_bytes(&multi).expect("valid multi-mpy6");
        assert_eq!(info.format, "multi-mpy6");
        assert_eq!(info.modules, vec!["__main__"]);

        assert!(inspect_mpy_bytes(b"not an mpy file").is_err());
    }
}
