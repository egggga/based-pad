use btleplug::api::{Central, CharPropFlags, Manager as _, Peripheral as _, ScanFilter, WriteType};
use btleplug::platform::{Manager, Peripheral};
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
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
// USER_PROG_FORMAT_MULTI_MPY_V6_3_NATIVE, Pybricks protocol v1.5+.
const CAP_MULTI_MPY_V6_3_NATIVE: u32 = 1 << 5;

const SCAN_SECONDS: u64 = 5;
// WinRT может бесконечно ждать подключение, если хаб уже занят другим приложением.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const AGGRESSIVE_CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const STDOUT_LIMIT: usize = 16 * 1024;
const APP_DATA_LIMIT: usize = 64 * 1024;

/// Как сканировать эфир. `wide` намеренно показывает все BLE-устройства —
/// это диагностический режим, который отвечает на вопрос «видит ли Windows хаб».
#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum ScanMode {
    #[default]
    Strict,
    Wide,
}

/// Стратегия подключения. Выбирается кнопками в UI: если одна не сработала,
/// пользователь может попробовать другую без пересборки приложения.
#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum ConnectMode {
    #[default]
    Normal,
    Aggressive,
    Address,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanRejection {
    pub address: String,
    pub name: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanReport {
    pub mode: ScanMode,
    pub adapter: String,
    pub elapsed_ms: u64,
    pub raw_count: usize,
    pub accepted_count: usize,
    pub hubs: Vec<HubInfo>,
    pub rejected: Vec<ScanRejection>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectStep {
    pub stage: String,
    pub attempt: u8,
    pub ok: bool,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectReport {
    pub ok: bool,
    pub mode: ConnectMode,
    pub hub_id: String,
    pub steps: Vec<ConnectStep>,
    pub error: Option<String>,
}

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
    /// Число слотов пользовательских программ из capabilities v1.5+.
    pub num_slots: Arc<Mutex<u8>>,
    pub has_repl: Arc<Mutex<bool>>,
    pub repl_started: Arc<Mutex<bool>>,
    /// Поколение фонового task notifications: инкремент отменяет старый task.
    pub notification_generation: Arc<Mutex<u64>>,
    /// Хабы, найденные последним сканированием: normalised id -> (Peripheral, HubInfo).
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
    /// advertise- UUID сервисов в шестнадцатеричном виде.
    pub services: Vec<String>,
    pub has_pybricks_service: bool,
    /// Прошёл ли кандидат строгую проверку Pybricks.
    pub accepted: bool,
    /// Почему принят или отсеян. Без путей и исходников пользователя.
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HubDetails {
    pub name: String,
    pub hub_type: String,
    pub protocol: String,
    pub firmware: String,
    pub has_repl: bool,
    pub num_slots: u8,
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
        .map(|part| part.parse().unwrap_or(0))
        .collect();
    match parts.as_slice() {
        [major, minor] => (*major, *minor),
        [major] => (*major, 0),
        _ => (0, 0),
    }
}

fn has_pybricks_service(services: &[Uuid]) -> bool {
    services.contains(&PYBRICKS_SERVICE_UUID)
}

/// fallback только для диагностики: в строгом режиме одного имени недостаточно.
fn looks_like_pybricks_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.contains("pybricks")
        || [
            "boost move hub",
            "move hub",
            "boost hub",
            "technic hub",
            "city hub",
            "prime hub",
            "inventor hub",
            "essential hub",
            "spike",
            "mindstorms",
        ]
        .iter()
        .any(|part| lower.contains(part))
}

/// Сервис `c5f50001-…` уникален для Pybricks, поэтому его достаточно.
/// На Windows `local_name` часто приходит позже, в SCAN_RSP: требование
/// одновременно имени отсекало реальный хаб в строгом режиме.
fn evaluate_candidate(raw_name: Option<&str>, services: &[Uuid]) -> (bool, String) {
    let service = has_pybricks_service(services);
    let name = raw_name.unwrap_or("").trim();
    let by_name = !name.is_empty() && looks_like_pybricks_name(name);

    if service {
        let reason = if name.is_empty() {
            "service UUID Pybricks (local_name придёт в SCAN_RSP)"
        } else {
            "service UUID + local_name"
        };
        (true, reason.to_string())
    } else if by_name {
        (
            false,
            "имя похоже на Pybricks, но service UUID в advertisement отсутствует".to_string(),
        )
    } else {
        (
            false,
            "нет service UUID, имя не похоже на Pybricks".to_string(),
        )
    }
}

/// WinRT иногда отдаёт один адрес в разных строковых форматах.
fn normalize_id(address: &str) -> String {
    address
        .chars()
        .filter(|c| !matches!(c, ':' | '-' | ' '))
        .collect::<String>()
        .to_uppercase()
}

/// Чем «лучше» запись для одного физического хаба, тем приоритетнее она в UI.
fn hub_score(info: &HubInfo) -> (u8, u8, i16) {
    (
        u8::from(info.has_pybricks_service),
        u8::from(info.name != "Pybricks Hub"),
        info.rssi.unwrap_or(i16::MIN),
    )
}

/// Разбор capabilities v1.2 (10 bytes) и v1.5+ (11 bytes с num_slots).
fn parse_capabilities(data: &[u8]) -> (usize, u32, usize, u8) {
    if data.len() < 6 {
        return (20, 0, 0, 0);
    }
    let max_write = u16::from_le_bytes([data[0], data[1]]) as usize;
    let flags = u32::from_le_bytes([data[2], data[3], data[4], data[5]]);
    let max_program = if data.len() >= 10 {
        u32::from_le_bytes([data[6], data[7], data[8], data[9]]) as usize
    } else {
        0
    };
    let num_slots = if data.len() >= 11 { data[10] } else { 0 };
    (
        if max_write > 1 { max_write } else { 20 },
        flags,
        max_program,
        num_slots,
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
    let manager = Manager::new().await.map_err(|err| match err {
        btleplug::Error::PermissionDenied => {
            "Доступ к Bluetooth запрещён в настройках конфиденциальности macOS. Разрешите доступ для приложения и перезапустите его.".to_string()
        }
        other => other.to_string(),
    })?;
    let adapters = manager.adapters().await.map_err(|err| err.to_string())?;
    adapters
        .into_iter()
        .next()
        .ok_or_else(|| "Bluetooth-адаптер не найден".to_string())
}

async fn discover(mode: ScanMode, state: &HubState) -> Result<ScanReport, String> {
    let started = Instant::now();
    let adapter = find_adapter().await?;
    let adapter_label = adapter
        .adapter_info()
        .await
        .unwrap_or_else(|_| "unknown".to_string());
    let filter = match mode {
        // Как в pybricksdev: фильтр уходит в сам сканер, а не применяется постфактум.
        ScanMode::Strict => ScanFilter {
            services: vec![PYBRICKS_SERVICE_UUID],
        },
        ScanMode::Wide => ScanFilter::default(),
    };
    adapter
        .start_scan(filter)
        .await
        .map_err(|err| format!("Не удалось начать сканирование: {err}"))?;
    time::sleep(Duration::from_secs(SCAN_SECONDS)).await;

    let peripherals = adapter.peripherals().await;
    let _ = adapter.stop_scan().await;
    let peripherals =
        peripherals.map_err(|err| format!("Не удалось получить список устройств: {err}"))?;

    let mut cache: HashMap<String, (Peripheral, HubInfo)> = HashMap::new();
    let mut rejected: Vec<ScanRejection> = Vec::new();
    let mut raw_count = 0usize;

    for peripheral in peripherals {
        let Ok(Some(props)) = peripheral.properties().await else {
            continue;
        };
        raw_count += 1;
        let address = props.address.to_string();
        let key = normalize_id(&address);
        let raw_name = props.local_name.clone().unwrap_or_default();
        let raw_name_ref = if raw_name.trim().is_empty() {
            None
        } else {
            Some(raw_name.as_str())
        };
        let (accepted, reason) = evaluate_candidate(raw_name_ref, &props.services);

        if !accepted && mode == ScanMode::Strict {
            rejected.push(ScanRejection {
                address,
                name: raw_name,
                reason,
            });
            continue;
        }

        let display_name = if raw_name.trim().is_empty() {
            "Pybricks Hub".to_string()
        } else {
            raw_name.clone()
        };
        let type_id = if accepted {
            hub_type_from_name(&display_name)
        } else {
            "unknown"
        };
        let info = HubInfo {
            id: address.clone(),
            hub_type: hub_type_label(type_id).to_string(),
            hub_type_id: type_id.to_string(),
            name: display_name,
            rssi: props.rssi,
            services: props.services.iter().map(Uuid::to_string).collect(),
            has_pybricks_service: has_pybricks_service(&props.services),
            accepted,
            reason,
        };

        match cache.get(&key) {
            Some((_, existing)) if hub_score(existing) >= hub_score(&info) => {
                rejected.push(ScanRejection {
                    address,
                    name: raw_name,
                    reason: "дубликат адреса, сохранена лучшая запись".to_string(),
                });
            }
            _ => {
                cache.insert(key, (peripheral, info));
            }
        }
    }

    let mut hubs: Vec<HubInfo> = cache.values().map(|(_, info)| info.clone()).collect();
    hubs.sort_by(|a, b| match hub_score(b).cmp(&hub_score(a)) {
        Ordering::Equal => a.name.cmp(&b.name).then_with(|| a.id.cmp(&b.id)),
        other => other,
    });
    let accepted_count = hubs.iter().filter(|hub| hub.accepted).count();
    *lock(&state.discovered)? = cache;

    Ok(ScanReport {
        mode,
        adapter: adapter_label,
        elapsed_ms: started.elapsed().as_millis() as u64,
        raw_count,
        accepted_count,
        hubs,
        rejected,
    })
}

#[tauri::command]
pub async fn scan_hubs(mode: ScanMode, state: State<'_, HubState>) -> Result<ScanReport, String> {
    discover(mode, &state).await
}

fn cached_hub(state: &HubState, id: &str) -> Result<(Peripheral, HubInfo), String> {
    let key = normalize_id(id);
    lock(&state.discovered)?
        .get(&key)
        .cloned()
        .ok_or_else(|| "Хаб не найден. Повторите сканирование.".to_string())
}

async fn connect_and_discover(peripheral: &Peripheral, timeout: Duration) -> Result<(), String> {
    time::timeout(timeout, peripheral.connect())
        .await
        .map_err(|_| "хаб не ответил на подключение (таймаут)".to_string())?
        .map_err(|err| err.to_string())?;
    time::timeout(timeout, peripheral.discover_services())
        .await
        .map_err(|_| "хаб не ответил на запрос сервисов (таймаут)".to_string())?
        .map_err(|err| err.to_string())?;
    Ok(())
}

fn step(stage: &str, attempt: u8, ok: bool, detail: impl Into<String>) -> ConnectStep {
    ConnectStep {
        stage: stage.to_string(),
        attempt,
        ok,
        detail: detail.into(),
    }
}

fn failed_report(
    mode: ConnectMode,
    hub_id: String,
    steps: Vec<ConnectStep>,
    error: String,
) -> Result<ConnectReport, String> {
    Ok(ConnectReport {
        ok: false,
        mode,
        hub_id,
        steps,
        error: Some(error),
    })
}

async fn connect_hub_internal(
    hub_id: String,
    mode: ConnectMode,
    state: &HubState,
) -> Result<ConnectReport, String> {
    let mut steps: Vec<ConnectStep> = Vec::new();
    let attempts: u8 = match mode {
        ConnectMode::Normal => 2,
        ConnectMode::Aggressive => 3,
        ConnectMode::Address => 2,
    };
    let timeout = if mode == ConnectMode::Aggressive {
        AGGRESSIVE_CONNECT_TIMEOUT
    } else {
        CONNECT_TIMEOUT
    };
    let mut connected: Option<(Peripheral, HubInfo)> = None;

    for attempt in 1..=attempts {
        // Каждая попытка использует свежий Peripheral из нового скана. Это важно
        // на WinRT: объект после неудачного connect может остаться в плохом состоянии.
        if cached_hub(state, &hub_id).is_err() {
            let scan_mode = if mode == ConnectMode::Address {
                ScanMode::Wide
            } else {
                ScanMode::Strict
            };
            match discover(scan_mode, state).await {
                Ok(report) => steps.push(step(
                    "rescan",
                    attempt,
                    true,
                    format!(
                        "raw={} accepted={}",
                        report.raw_count, report.accepted_count
                    ),
                )),
                Err(err) => {
                    steps.push(step("rescan", attempt, false, err.clone()));
                    return failed_report(mode, hub_id, steps, err);
                }
            }
        }

        let (peripheral, hub_info) = match cached_hub(state, &hub_id) {
            Ok(value) => value,
            Err(err) => {
                steps.push(step("lookup", attempt, false, err.clone()));
                return failed_report(mode, hub_id, steps, err);
            }
        };

        if mode == ConnectMode::Aggressive && attempt > 1 {
            let _ = peripheral.disconnect().await;
        }

        match connect_and_discover(&peripheral, timeout).await {
            Ok(()) => {
                steps.push(step("connect", attempt, true, hub_info.name.clone()));
                connected = Some((peripheral, hub_info));
                break;
            }
            Err(err) => {
                steps.push(step("connect", attempt, false, err.clone()));
                let _ = peripheral.disconnect().await;
                let key = normalize_id(&hub_id);
                if let Ok(mut discovered) = lock(&state.discovered) {
                    discovered.remove(&key);
                }
                if attempt == attempts {
                    let detail = format!(
                        "Не удалось подключиться к {}: {err}. Закройте Pybricks Code и перезапустите хаб",
                        hub_info.name
                    );
                    return failed_report(mode, hub_id, steps, detail);
                }
                time::sleep(Duration::from_millis(if mode == ConnectMode::Aggressive {
                    300
                } else {
                    500
                }))
                .await;
            }
        }
    }

    let Some((peripheral, hub_info)) = connected else {
        return failed_report(mode, hub_id, steps, "Подключение прервано".to_string());
    };

    let command_char = match peripheral
        .characteristics()
        .into_iter()
        .find(|char| char.uuid == PYBRICKS_COMMAND_UUID)
    {
        Some(char) => {
            steps.push(step("commandCharacteristic", 1, true, "c5f50002"));
            char
        }
        None => {
            let err = "Хаб не предоставляет сервис команд Pybricks. Проверьте, что на нём установлена прошивка Pybricks и он не подключён к другому приложению".to_string();
            steps.push(step("commandCharacteristic", 1, false, err.clone()));
            return failed_report(mode, hub_id, steps, err);
        }
    };

    match time::timeout(timeout, peripheral.subscribe(&command_char)).await {
        Ok(Ok(())) => steps.push(step("subscribe", 1, true, "notifications")),
        Ok(Err(err)) => {
            let err = format!("Не удалось подписаться на события хаба: {err}");
            steps.push(step("subscribe", 1, false, err.clone()));
            return failed_report(mode, hub_id, steps, err);
        }
        Err(_) => {
            let err = "Не удалось подписаться на события хаба: таймаут".to_string();
            steps.push(step("subscribe", 1, false, err.clone()));
            return failed_report(mode, hub_id, steps, err);
        }
    }

    let mut max_write = 20;
    let mut max_user_program_size = 0;
    let mut capabilities = 0;
    let mut num_slots = 0;
    let mut has_repl = false;
    let caps_char = peripheral
        .characteristics()
        .into_iter()
        .find(|char| char.uuid == PYBRICKS_CAPS_UUID);
    match caps_char {
        Some(char) => match peripheral.read(&char).await {
            Ok(bytes) => {
                let parsed = parse_capabilities(&bytes);
                max_write = parsed.0;
                capabilities = parsed.1;
                max_user_program_size = parsed.2;
                num_slots = parsed.3;
                has_repl = parsed.1 & CAP_HAS_REPL != 0;
                steps.push(step(
                    "capabilities",
                    1,
                    true,
                    format!(
                        "maxWrite={max_write} flags={capabilities:#x} maxProgram={max_user_program_size} slots={num_slots}"
                    ),
                ));
            }
            Err(err) => {
                let detail = format!("Не удалось прочитать capabilities: {err}");
                steps.push(step("capabilities", 1, false, detail.clone()));
                // Агрессивный режим сознательно продолжает с консервативным maxWrite=20.
                if mode != ConnectMode::Aggressive {
                    return failed_report(mode, hub_id, steps, detail);
                }
            }
        },
        None => {
            let detail = "Характеристика capabilities не найдена".to_string();
            steps.push(step("capabilities", 1, false, detail.clone()));
            if mode != ConnectMode::Aggressive {
                return failed_report(mode, hub_id, steps, detail);
            }
        }
    }

    let characteristics = peripheral.characteristics();
    let has_device_info = peripheral
        .services()
        .iter()
        .any(|service| service.uuid == DI_SERVICE_UUID);
    let mut protocol = (1, 0);
    let mut firmware = String::new();
    let mut type_id = hub_type_from_name(&hub_info.name).to_string();

    if !has_device_info {
        let detail = "Device Information Service не найден".to_string();
        steps.push(step("deviceInfo", 1, false, detail.clone()));
        if mode != ConnectMode::Aggressive {
            return failed_report(mode, hub_id, steps, detail);
        }
    } else {
        if let Some(char) = characteristics.iter().find(|char| char.uuid == SW_REV_UUID) {
            match peripheral.read(char).await {
                Ok(bytes) => {
                    let version = String::from_utf8_lossy(&bytes).trim().to_string();
                    protocol = parse_version(&version);
                    steps.push(step("swRevision", 1, true, version));
                }
                Err(err) => {
                    let detail = format!("Не удалось прочитать SW_REV: {err}");
                    steps.push(step("swRevision", 1, false, detail.clone()));
                    if mode != ConnectMode::Aggressive {
                        return failed_report(mode, hub_id, steps, detail);
                    }
                }
            }
        }
        if let Some(char) = characteristics.iter().find(|char| char.uuid == FW_REV_UUID) {
            match peripheral.read(char).await {
                Ok(bytes) => {
                    firmware = String::from_utf8_lossy(&bytes).trim().to_string();
                    steps.push(step("fwRevision", 1, true, firmware.clone()));
                }
                Err(err) => {
                    let detail = format!("Не удалось прочитать FW_REV: {err}");
                    steps.push(step("fwRevision", 1, false, detail.clone()));
                    if mode != ConnectMode::Aggressive {
                        return failed_report(mode, hub_id, steps, detail);
                    }
                }
            }
        }
        if let Some(char) = characteristics.iter().find(|char| char.uuid == PNP_ID_UUID) {
            match peripheral.read(char).await {
                Ok(bytes) => {
                    if let Some(found) = hub_type_from_pnp(&bytes) {
                        type_id = found.to_string();
                    }
                    steps.push(step("pnpId", 1, true, type_id.clone()));
                }
                Err(err) => {
                    let detail = format!("Не удалось прочитать PNP_ID: {err}");
                    steps.push(step("pnpId", 1, false, detail.clone()));
                    if mode != ConnectMode::Aggressive {
                        return failed_report(mode, hub_id, steps, detail);
                    }
                }
            }
        }
    }

    let protocol_range_ok = protocol >= (1, 1) && protocol.0 == 1;
    if !protocol_range_ok {
        let detail = format!(
            "Неподдерживаемая версия протокола {}.{}. Требуется Pybricks Profile >= 1.1",
            protocol.0, protocol.1
        );
        steps.push(step("protocol", 1, false, detail.clone()));
        return failed_report(mode, hub_id, steps, detail);
    }
    let has_repl = has_repl && protocol >= (1, 4);
    *lock(&state.name)? = Some(hub_info.name);
    *lock(&state.hub_type_id)? = Some(type_id);
    *lock(&state.protocol)? = protocol;
    *lock(&state.firmware_revision)? = Some(firmware);
    *lock(&state.max_write)? = max_write;
    *lock(&state.max_user_program_size)? = max_user_program_size;
    *lock(&state.capabilities)? = capabilities;
    *lock(&state.num_slots)? = num_slots;
    *lock(&state.has_repl)? = has_repl;
    *lock(&state.repl_started)? = false;
    lock(&state.stdout)?.clear();
    lock(&state.app_data)?.clear();
    *lock(&state.peripheral)? = Some(peripheral.clone());

    let generation = {
        let mut current = lock(&state.notification_generation)?;
        *current = current.wrapping_add(1);
        *current
    };

    let stdout = state.stdout.clone();
    let app_data = state.app_data.clone();
    let generations = state.notification_generation.clone();
    tokio::spawn(async move {
        let Ok(mut stream) = peripheral.notifications().await else {
            return;
        };
        while let Some(notification) = stream.next().await {
            if generations.lock().map(|value| *value).unwrap_or(0) != generation {
                break;
            }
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
    steps.push(step("notifications", 1, true, "поток событий запущен"));

    Ok(ConnectReport {
        ok: true,
        mode,
        hub_id,
        steps,
        error: None,
    })
}

#[tauri::command]
pub async fn connect_hub(
    hub_id: String,
    mode: ConnectMode,
    state: State<'_, HubState>,
) -> Result<ConnectReport, String> {
    connect_hub_internal(hub_id, mode, &state).await
}

/// Подключение по адресу из диагностики. На Windows btleplug не умеет создавать
/// Peripheral purely по адресу, поэтому сначала делается широкий скан.
#[tauri::command]
pub async fn connect_hub_address(
    address: String,
    state: State<'_, HubState>,
) -> Result<ConnectReport, String> {
    let target = normalize_id(&address);
    let scan = discover(ScanMode::Wide, &state).await?;
    let hub = scan
        .hubs
        .iter()
        .find(|hub| normalize_id(&hub.id) == target)
        .cloned()
        .ok_or_else(|| "Адрес не найден в результатах сканирования".to_string())?;
    let mut report = connect_hub_internal(hub.id.clone(), ConnectMode::Address, &state).await?;
    report.steps.insert(
        0,
        step(
            "addressScan",
            1,
            true,
            format!("raw={} shown={}", scan.raw_count, scan.hubs.len()),
        ),
    );
    Ok(report)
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
    {
        let mut generation = lock(&state.notification_generation)?;
        *generation = generation.wrapping_add(1);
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
            "Этот хаб не поддерживает REPL. Запустите скомпилированный .mpy-файл через вкладку «.mpy»."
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

fn wrap_single_mpy_as_multi(program: &[u8]) -> Vec<u8> {
    let name = b"__main__\0";
    let mut wrapped = Vec::with_capacity(4 + name.len() + program.len());
    wrapped.extend_from_slice(&(program.len() as u32).to_le_bytes());
    wrapped.extend_from_slice(name);
    wrapped.extend_from_slice(program);
    wrapped
}

async fn run_mpy_bytes(bytes: &[u8], name: &str, state: &HubState) -> Result<MpyRunResult, String> {
    let info = inspect_mpy_bytes(bytes)?;
    let program = if info.format == "mpy6" {
        wrap_single_mpy_as_multi(bytes)
    } else {
        bytes.to_vec()
    };
    let peripheral = connected_peripheral(state)?;
    let protocol = *lock(&state.protocol)?;
    if protocol < (1, 2) {
        return Err("Загрузка .mpy требует Pybricks Profile 1.2 или новее".to_string());
    }
    let capabilities = *lock(&state.capabilities)?;
    if capabilities & (CAP_MULTI_MPY6 | CAP_MULTI_MPY6_NATIVE | CAP_MULTI_MPY_V6_3_NATIVE) == 0 {
        return Err(
            "Этот хаб не поддерживает формат multi-mpy6. Обновите прошивку Pybricks.".to_string(),
        );
    }
    let max_program = *lock(&state.max_user_program_size)?;
    if max_program > 0 && program.len() > max_program {
        return Err(format!(
            "Программа слишком большая: {} байт, хаб допускает {} байт",
            program.len(),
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
    for (index, chunk) in program.chunks(payload_size).enumerate() {
        let mut packet = Vec::with_capacity(5 + chunk.len());
        packet.push(CMD_WRITE_USER_RAM);
        packet.extend_from_slice(&((index * payload_size) as u32).to_le_bytes());
        packet.extend_from_slice(chunk);
        peripheral
            .write(&characteristic, &packet, WriteType::WithResponse)
            .await
            .map_err(|err| format!("Не удалось загрузить программу в хаб: {err}"))?;
    }
    write_program_meta(&peripheral, &characteristic, program.len()).await?;
    let num_slots = *lock(&state.num_slots)?;
    let start_packet = if num_slots > 0 {
        vec![CMD_START_USER_PROGRAM, 0]
    } else {
        vec![CMD_START_USER_PROGRAM]
    };
    peripheral
        .write(&characteristic, &start_packet, WriteType::WithResponse)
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

/// Загружает `.mpy` в оперативную память хаба и запускает его.
/// Файл не сохраняется во flash: после перезагрузки программы не будет.
#[tauri::command]
pub async fn run_mpy_file(
    path: String,
    state: State<'_, HubState>,
) -> Result<MpyRunResult, String> {
    let (name, bytes) = load_mpy(&path)?;
    run_mpy_bytes(&bytes, &name, &state).await
}

/// Компилирует Python в `.mpy` (mpy-cross v6) и запускает из RAM.
/// Используется для хабов без REPL, например BOOST Move Hub.
#[tauri::command]
pub async fn run_python_code(
    app: tauri::AppHandle,
    code: String,
    state: State<'_, HubState>,
) -> Result<MpyRunResult, String> {
    let bytes = crate::compile::compile_to_mpy(&app, &code)?;
    run_mpy_bytes(&bytes, "main.mpy", &state).await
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
        num_slots: *lock(&state.num_slots)?,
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
        evaluate_candidate, hub_score, hub_type_from_name, hub_type_from_pnp, inspect_mpy_bytes,
        last_json, normalize_id, parse_capabilities, parse_version, HubInfo, CAP_HAS_REPL,
        CAP_MULTI_MPY6,
    };

    #[test]
    fn normalizes_windows_bluetooth_addresses() {
        assert_eq!(normalize_id("aa:bb:cc:dd:ee:ff"), "AABBCCDDEEFF");
        assert_eq!(normalize_id("AA-BB-CC-DD-EE-FF"), "AABBCCDDEEFF");
        assert_eq!(normalize_id("AA BB CC DD EE FF"), "AABBCCDDEEFF");
    }

    #[test]
    fn prefers_named_hub_with_pybricks_service() {
        let hub = |name: &str, has_service: bool| HubInfo {
            id: "AA:BB".to_string(),
            name: name.to_string(),
            hub_type: "Boost Hub".to_string(),
            hub_type_id: "boosthub".to_string(),
            rssi: None,
            services: vec![],
            has_pybricks_service: has_service,
            accepted: true,
            reason: "service UUID + local_name".to_string(),
        };
        assert!(hub_score(&hub("BOOST Move Hub", true)) > hub_score(&hub("Pybricks Hub", true)));
        assert!(hub_score(&hub("Pybricks Hub", true)) > hub_score(&hub("BOOST Move Hub", false)));
    }

    #[test]
    fn strict_candidate_accepts_service_without_local_name() {
        use uuid::Uuid;

        let service = Uuid::parse_str("c5f50001-8280-46da-89f4-6d8051e4aeef").unwrap();
        assert!(evaluate_candidate(Some("BOOST Move Hub"), &[service]).0);
        assert!(evaluate_candidate(None, &[service]).0);
        assert!(!evaluate_candidate(Some("Razer Stereo"), &[]).0);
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
        assert_eq!(parse_version(""), (0, 0));
    }

    #[test]
    fn parses_capabilities() {
        // max_char_size = 100, HAS_REPL + MULTI_MPY6, max_user_prog_size = 32768
        let data = [100u8, 0, 3, 0, 0, 0, 0, 128, 0, 0];
        let (max_write, flags, max_program, num_slots) = parse_capabilities(&data);
        assert_eq!(max_write, 100);
        assert_eq!(flags & CAP_HAS_REPL, CAP_HAS_REPL);
        assert_eq!(flags & CAP_MULTI_MPY6, CAP_MULTI_MPY6);
        assert_eq!(max_program, 32768);
        assert_eq!(num_slots, 0);

        // Pybricks protocol v1.5+: 11 bytes, last byte is num_slots.
        let data = [100u8, 0, 3, 0, 0, 0, 0, 128, 0, 0, 4];
        let (_, _, _, num_slots) = parse_capabilities(&data);
        assert_eq!(num_slots, 4);
    }

    #[test]
    fn capabilities_fallback() {
        let (max_write, flags, max_program, num_slots) = parse_capabilities(&[1, 0]);
        assert_eq!(max_write, 20);
        assert_eq!(flags, 0);
        assert_eq!(max_program, 0);
        assert_eq!(num_slots, 0);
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

    #[test]
    fn wraps_single_mpy_as_multimpy() {
        let single = b"M\x06\x01\x02\x03\x04";
        let wrapped = super::wrap_single_mpy_as_multi(single);
        let info = inspect_mpy_bytes(&wrapped).expect("wrapped mpy");
        assert_eq!(info.format, "multi-mpy6");
        assert_eq!(info.modules, vec!["__main__"]);
        assert_eq!(&wrapped[4..13], b"__main__\0");
        assert_eq!(&wrapped[13..], single);
    }
}
