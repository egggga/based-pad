//! Встроенные официальные прошивки Pybricks v4.1.3.
//!
//! Архивы лежат в `resources/firmware` и копируются в bundle Tauri. Никаких
//! загрузок из сети во время прошивки нет. Протоколы основаны на официальных
//! инструментах Pybricks v4.1.3 (`tools/flash/*`).

use btleplug::api::{
    Central, CharPropFlags, Characteristic, Manager as _, Peripheral as _, ScanFilter, WriteType,
};
use btleplug::platform::{Adapter, Manager, Peripheral};
use futures::StreamExt;
use nusb::transfer::{
    Buffer, ControlIn, ControlOut, ControlType, Direction as UsbDirection, In, Interrupt, Out,
    Recipient,
};
use nusb::MaybeFuture;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, VecDeque};
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager as TauriManager};
use tokio::task::JoinHandle;
use tokio::time;
use zip::ZipArchive;

const LEGO_USB_VID: u16 = 0x0694;
const DFU_PID_PRIME: u16 = 0x0008;
const DFU_PID_ESSENTIAL: u16 = 0x000C;
const DFU_PID_INVENTOR: u16 = 0x0011;
const EV3_BOOTLOADER_PID: u16 = 0x0006;
const SAMBA_VID: u16 = 0x03EB;
const SAMBA_PID: u16 = 0x6124;

const FLASH_BASE_ADDRESS: u32 = 0x0800_0000;
const BOOTLOADER_SIZE_32K: usize = 32 * 1024;
const BOOTLOADER_SIZE_64K: usize = 64 * 1024;
const FLASH_H5_PAGE_SIZE: usize = 8 * 1024;
const FLASH_H5_WRITE_SIZE: usize = 16;
const DFU_TIMEOUT: Duration = Duration::from_millis(4000);

const BOOTLOADER_SERVICE_UUID: uuid::Uuid =
    uuid::Uuid::from_u128(0x0000_1625_1212_efde_1623_785f_eabc_d123);
const BOOTLOADER_CHAR_UUID: uuid::Uuid =
    uuid::Uuid::from_u128(0x0000_1626_1212_efde_1623_785f_eabc_d123);
const LEGO_CID: u16 = 0x0397;

const CMD_ERASE_FLASH: u8 = 0x11;
const CMD_PROGRAM_FLASH: u8 = 0x22;
const CMD_START_APP: u8 = 0x33;
const CMD_INIT_LOADER: u8 = 0x44;
const CMD_GET_INFO: u8 = 0x55;
const CMD_GET_CHECKSUM: u8 = 0x66;
const LE_BLE_HUB_IDS: [u8; 3] = [0x40, 0x41, 0x80];
const MAX_BLE_WRITE: usize = 20;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddedFirmware {
    pub key: String,
    pub label: String,
    pub version: String,
    pub method: String,
    pub device_id: u8,
    pub variants: Vec<String>,
    pub supported: bool,
    pub sha256: String,
    pub file_name: String,
}

#[derive(Debug, Clone, Deserialize)]
struct IndexEntry {
    key: String,
    file: String,
    sha256: String,
    #[serde(rename = "deviceId")]
    device_id: u8,
    method: String,
    label: String,
    variants: Vec<String>,
    supported: bool,
}

#[derive(Debug, Clone, Deserialize)]
struct IndexExtra {
    file: String,
    sha256: String,
}

#[derive(Debug, Clone, Deserialize)]
struct FirmwareIndex {
    version: String,
    entries: Vec<IndexEntry>,
    #[serde(default)]
    extra: Vec<IndexExtra>,
}

#[derive(Debug, Clone, Deserialize)]
struct MetadataVariant {
    platform: String,
    firmware: String,
    #[serde(rename = "checksum-type")]
    checksum_type: String,
    #[serde(rename = "checksum-size")]
    checksum_size: usize,
}

#[derive(Debug, Clone, Deserialize)]
struct FirmwareMetadata {
    #[serde(rename = "device-id")]
    device_id: u8,
    #[serde(rename = "firmware-version")]
    firmware_version: String,
    variants: Vec<MetadataVariant>,
}

struct FirmwarePackage {
    version: String,
    blobs: HashMap<String, Vec<u8>>,
}

fn io_err(context: impl std::fmt::Display, err: impl std::fmt::Display) -> String {
    format!("{context}: {err}")
}

fn firmware_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .resource_dir()
        .map_err(|err| io_err("Не удалось найти каталог ресурсов", err))?;
    let candidates = [
        base.join("firmware"),
        base.join("resources").join("firmware"),
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/firmware"),
    ];
    for candidate in candidates {
        if candidate.join("firmware-index.json").is_file() {
            return Ok(candidate);
        }
    }
    Err("Встроенные прошивки не найдены в ресурсах приложения".to_string())
}

fn read_index(dir: &Path) -> Result<FirmwareIndex, String> {
    let raw = std::fs::read_to_string(dir.join("firmware-index.json"))
        .map_err(|err| io_err("Не удалось прочитать индекс прошивок", err))?;
    serde_json::from_str(&raw).map_err(|err| io_err("Некорректный индекс прошивок", err))
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|err| io_err("Не удалось открыть файл", err))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|err| io_err("Ошибка чтения", err))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

fn verify_resource(dir: &Path, file: &str, expected: &str) -> Result<Vec<u8>, String> {
    let path = dir.join(file);
    let bytes =
        std::fs::read(&path).map_err(|err| io_err(format!("Не найден ресурс {file}"), err))?;
    let actual = sha256_file(&path)?;
    if actual != expected {
        return Err(format!(
            "Контрольная сумма {file} не совпала. Файл прошивки повреждён."
        ));
    }
    Ok(bytes)
}

fn progress(app: &AppHandle, stage: &str, percent: u8, message: &str) {
    let _ = app.emit(
        "firmware-progress",
        serde_json::json!({
            "stage": stage,
            "percent": percent,
            "message": message,
        }),
    );
}

fn stm32_crc32(data: &[u8]) -> u32 {
    const TABLE: [u32; 16] = [
        0x0000_0000,
        0x04C1_1DB7,
        0x0982_3B6E,
        0x0D43_26D9,
        0x1304_76DC,
        0x17C5_6B6B,
        0x1A86_4DB2,
        0x1E47_5005,
        0x2608_EDB8,
        0x22C9_F00F,
        0x2F8A_D6D6,
        0x2B4B_CB61,
        0x350C_9B64,
        0x31CD_86D3,
        0x3C8E_A00A,
        0x384F_BDBD,
    ];
    let mut crc = 0xFFFF_FFFFu32;
    for chunk in data.as_chunks::<4>().0 {
        let word = u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
        crc ^= word;
        for _ in 0..8 {
            crc = (crc << 4) ^ TABLE[(crc >> 28) as usize];
        }
    }
    crc
}

fn sum_complement(data: &[u8], max_size: usize) -> Result<u32, String> {
    if !data.len().is_multiple_of(4) {
        return Err("Размер прошивки должен быть кратен 4 байтам".to_string());
    }
    if data.len() + 4 > max_size {
        return Err("Прошивка не помещается в отведённую область".to_string());
    }
    let mut sum = 0u64;
    for chunk in data.as_chunks::<4>().0 {
        sum += u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]) as u64;
    }
    for offset in (data.len()..max_size.saturating_sub(4)).step_by(4) {
        let _ = offset;
        sum += 0xFFFF_FFFF;
    }
    let sum = sum as u32;
    Ok(if sum == 0 { 0 } else { u32::MAX - sum + 1 })
}

fn zlib_crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for byte in data {
        crc ^= *byte as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn load_package(dir: &Path, entry: &IndexEntry) -> Result<FirmwarePackage, String> {
    let bytes = verify_resource(dir, &entry.file, &entry.sha256)?;
    let mut archive = ZipArchive::new(std::io::Cursor::new(bytes))
        .map_err(|err| io_err("Не удалось открыть архив прошивки", err))?;

    let mut metadata_raw = String::new();
    archive
        .by_name("firmware.metadata.json")
        .map_err(|err| io_err("В архиве нет firmware.metadata.json", err))?
        .read_to_string(&mut metadata_raw)
        .map_err(|err| io_err("Не удалось прочитать метаданные", err))?;
    let metadata: FirmwareMetadata = serde_json::from_str(&metadata_raw)
        .map_err(|err| io_err("Некорректные метаданные прошивки", err))?;

    if metadata.device_id != entry.device_id {
        return Err(format!(
            "Метаданные прошивки не соответствуют модели {} (device-id {} != {})",
            entry.label, metadata.device_id, entry.device_id
        ));
    }

    let mut blobs = HashMap::new();
    for variant in &metadata.variants {
        let mut base = Vec::new();
        archive
            .by_name(&variant.firmware)
            .map_err(|err| io_err(format!("Нет файла {}", variant.firmware), err))?
            .read_to_end(&mut base)
            .map_err(|err| io_err("Ошибка чтения бинарника прошивки", err))?;

        let checksum = match variant.checksum_type.as_str() {
            "none" => None,
            "sum" => Some(sum_complement(&base, variant.checksum_size)?),
            "crc32" => Some(stm32_crc32(&base)),
            other => return Err(format!("Неизвестный тип контрольной суммы: {other}")),
        };
        if let Some(checksum) = checksum {
            base.extend_from_slice(&checksum.to_le_bytes());
        }
        blobs.insert(variant.platform.clone(), base);
    }

    Ok(FirmwarePackage {
        version: metadata.firmware_version,
        blobs,
    })
}

#[tauri::command]
pub fn list_embedded_firmware(app: AppHandle) -> Result<Vec<EmbeddedFirmware>, String> {
    let dir = firmware_dir(&app)?;
    let index = read_index(&dir)?;
    let mut result = Vec::new();
    for entry in index.entries {
        let path = dir.join(&entry.file);
        let size = std::fs::metadata(&path)
            .map(|meta| meta.len())
            .unwrap_or_default();
        let _ = size;
        result.push(EmbeddedFirmware {
            key: entry.key,
            label: entry.label,
            version: index.version.clone(),
            method: entry.method,
            device_id: entry.device_id,
            variants: entry.variants,
            supported: entry.supported,
            sha256: entry.sha256,
            file_name: entry.file,
        });
    }
    Ok(result)
}

#[tauri::command]
pub fn firmware_license(app: AppHandle) -> Result<String, String> {
    let dir = firmware_dir(&app)?;
    let license = std::fs::read_to_string(dir.join("LICENSE.txt"))
        .map_err(|err| io_err("Не удалось прочитать лицензию Pybricks", err))?;
    let notice = std::fs::read_to_string(dir.join("NOTICE.md")).unwrap_or_default();
    Ok(format!(
        "=== Pybricks MIT LICENSE ===\n\n{license}\n=== THIRD-PARTY NOTICE ===\n\n{notice}"
    ))
}

/// Сводка целостности встроенных прошивок для диагностического экрана.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FirmwareIntegrity {
    pub version: String,
    pub index_ok: bool,
    pub files_checked: usize,
    pub files_ok: usize,
}

pub fn verify_embedded_firmware(app: &AppHandle) -> Result<FirmwareIntegrity, String> {
    let dir = firmware_dir(app)?;
    let index = read_index(&dir)?;
    let mut files_checked = 0;
    let mut files_ok = 0;

    let mut check = |file: &str, expected: &str| {
        files_checked += 1;
        if sha256_file(&dir.join(file))
            .map(|actual| actual == expected)
            .unwrap_or(false)
        {
            files_ok += 1;
        }
    };
    for entry in &index.entries {
        check(&entry.file, &entry.sha256);
    }
    for extra in &index.extra {
        check(&extra.file, &extra.sha256);
    }

    Ok(FirmwareIntegrity {
        version: index.version,
        index_ok: true,
        files_checked,
        files_ok,
    })
}

// ---------------------------------------------------------------------------
// BLE LWP3 bootloader
// ---------------------------------------------------------------------------

struct BleBootloader {
    peripheral: Peripheral,
    characteristic: Characteristic,
    replies: Arc<Mutex<VecDeque<Vec<u8>>>>,
    notifications: JoinHandle<()>,
    ignore_erase_reply: bool,
}

impl Drop for BleBootloader {
    fn drop(&mut self) {
        self.notifications.abort();
    }
}

fn is_lego_bootloader(services: &[uuid::Uuid], manufacturer: &HashMap<u16, Vec<u8>>) -> bool {
    if services.contains(&BOOTLOADER_SERVICE_UUID) {
        return true;
    }
    manufacturer
        .get(&LEGO_CID)
        .is_some_and(|data| data.len() >= 5 && LE_BLE_HUB_IDS.contains(&data[4]))
}

async fn discover_bootloader(expected: Option<u8>) -> Result<(Adapter, Peripheral), String> {
    let manager = Manager::new()
        .await
        .map_err(|err| io_err("Не удалось инициализировать Bluetooth", err))?;
    let adapters = manager
        .adapters()
        .await
        .map_err(|err| io_err("Не найден Bluetooth-адаптер", err))?;
    let central = adapters
        .into_iter()
        .next()
        .ok_or_else(|| "Bluetooth-адаптер не найден".to_string())?;
    central
        .start_scan(ScanFilter {
            services: vec![BOOTLOADER_SERVICE_UUID],
        })
        .await
        .map_err(|err| io_err("Не удалось начать сканирование Bluetooth", err))?;

    let deadline = Instant::now() + Duration::from_secs(15);
    let mut found = None;
    while Instant::now() < deadline {
        for peripheral in central
            .peripherals()
            .await
            .map_err(|err| io_err("Ошибка сканирования Bluetooth", err))?
        {
            let Ok(Some(properties)) = peripheral.properties().await else {
                continue;
            };
            let manufacturer_ok =
                is_lego_bootloader(&properties.services, &properties.manufacturer_data);
            let type_ok = if let Some(id) = expected {
                properties
                    .manufacturer_data
                    .get(&LEGO_CID)
                    .is_some_and(|data| data.len() >= 5 && data[4] == id)
                    || properties.services.contains(&BOOTLOADER_SERVICE_UUID)
            } else {
                manufacturer_ok
            };
            if manufacturer_ok && type_ok {
                found = Some(peripheral);
                break;
            }
        }
        if found.is_some() {
            break;
        }
        time::sleep(Duration::from_millis(250)).await;
    }
    let _ = central.stop_scan().await;
    let peripheral = found.ok_or_else(|| {
        "Хаб в режиме обновления не найден. Выключите хаб, зажмите кнопку и включите его снова."
            .to_string()
    })?;
    Ok((central, peripheral))
}

async fn connect_bootloader(peripheral: Peripheral) -> Result<BleBootloader, String> {
    peripheral
        .connect()
        .await
        .map_err(|err| io_err("Не удалось подключиться к загрузчику", err))?;
    peripheral
        .discover_services()
        .await
        .map_err(|err| io_err("Не удалось прочитать сервисы загрузчика", err))?;
    let characteristic = peripheral
        .characteristics()
        .into_iter()
        .find(|char| {
            char.uuid == BOOTLOADER_CHAR_UUID
                && char.properties.contains(CharPropFlags::NOTIFY)
                && (char.properties.contains(CharPropFlags::WRITE)
                    || char
                        .properties
                        .contains(CharPropFlags::WRITE_WITHOUT_RESPONSE))
        })
        .ok_or_else(|| "У загрузчика нет характеристик записи/уведомлений".to_string())?;

    let replies = Arc::new(Mutex::new(VecDeque::<Vec<u8>>::new()));
    let task_replies = replies.clone();
    let task_peripheral = peripheral.clone();
    let notifications = tokio::spawn(async move {
        let Ok(mut stream) = task_peripheral.notifications().await else {
            return;
        };
        while let Some(notification) = stream.next().await {
            if notification.uuid == BOOTLOADER_CHAR_UUID {
                task_replies
                    .lock()
                    .unwrap()
                    .push_back(notification.value.clone());
            }
        }
    });

    peripheral
        .subscribe(&characteristic)
        .await
        .map_err(|err| io_err("Не удалось подписаться на ответы загрузчика", err))?;

    Ok(BleBootloader {
        peripheral,
        characteristic,
        replies,
        notifications,
        ignore_erase_reply: false,
    })
}

impl BleBootloader {
    async fn write(&self, data: &[u8], with_response: bool) -> Result<(), String> {
        let write_type = if with_response {
            WriteType::WithResponse
        } else {
            WriteType::WithoutResponse
        };
        for chunk in data.chunks(MAX_BLE_WRITE) {
            self.peripheral
                .write(&self.characteristic, chunk, write_type)
                .await
                .map_err(|err| io_err("Ошибка записи в загрузчик", err))?;
        }
        Ok(())
    }

    async fn request(
        &mut self,
        command: u8,
        payload: &[u8],
        expected_len: usize,
        with_response: bool,
        timeout: Duration,
    ) -> Result<Vec<u8>, String> {
        self.replies.lock().unwrap().clear();
        let mut data = Vec::with_capacity(payload.len() + 1);
        data.push(command);
        data.extend_from_slice(payload);
        self.write(&data, with_response).await?;
        if expected_len == 0 {
            return Ok(Vec::new());
        }

        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            let reply = {
                let mut queue = self.replies.lock().unwrap();
                queue.pop_front()
            };
            if let Some(reply) = reply {
                if self.ignore_erase_reply && reply.first() == Some(&CMD_ERASE_FLASH) {
                    continue;
                }
                if reply.len() >= expected_len {
                    return Ok(reply);
                }
                continue;
            }
            time::sleep(Duration::from_millis(10)).await;
        }
        Err(format!(
            "Загрузчик не ответил на команду 0x{command:02X}. Проверьте, что хаб в режиме обновления."
        ))
    }

    async fn get_info(&mut self) -> Result<(u8, u32), String> {
        let reply = self
            .request(CMD_GET_INFO, &[], 14, true, Duration::from_secs(5))
            .await?;
        if reply.first() != Some(&CMD_GET_INFO) || reply.len() < 14 {
            return Err("Не удалось получить информацию о хабе".to_string());
        }
        let start = u32::from_le_bytes([reply[5], reply[6], reply[7], reply[8]]);
        Ok((reply[13], start))
    }
}

fn ble_payload_size(device_id: u8) -> Result<usize, String> {
    match device_id {
        0x40 => Ok(14),
        0x41 | 0x80 => Ok(32),
        _ => Err(format!(
            "Эта модель хаба не поддерживает прошивку по Bluetooth (device-id 0x{device_id:02X})"
        )),
    }
}

async fn flash_ble_connection(
    conn: &mut BleBootloader,
    expected_id: u8,
    firmware: &[u8],
    app: &AppHandle,
) -> Result<(), String> {
    progress(app, "info", 5, "Проверяем тип хаба…");
    let (device_id, start_address) = conn.get_info().await?;
    if device_id != expected_id {
        return Err(format!(
            "Выбрана прошивка для device-id {expected_id}, а подключён хаб с device-id {device_id}."
        ));
    }
    let max_payload = ble_payload_size(device_id)?;

    progress(app, "erase", 12, "Стираем старую прошивку…");
    let erase_with_response = device_id == 0x41 && !cfg!(windows);
    match conn
        .request(
            CMD_ERASE_FLASH,
            &[],
            2,
            erase_with_response,
            Duration::from_secs(5),
        )
        .await
    {
        Ok(reply) if reply.get(1) != Some(&0) => {
            return Err("Хаб отказался стереть прошивку".to_string());
        }
        Ok(_) => {}
        Err(_) => {
            // На Windows ответ erase иногда теряется или приходит позже.
            conn.ignore_erase_reply = true;
        }
    }

    progress(app, "init", 18, "Подготавливаем запись…");
    let size = firmware.len() as u32;
    let init = conn
        .request(
            CMD_INIT_LOADER,
            &size.to_le_bytes(),
            2,
            true,
            Duration::from_secs(10),
        )
        .await?;
    if init.get(1) != Some(&0) {
        return Err("Хаб отказался начать обновление".to_string());
    }

    let total = firmware.len();
    let chunks = firmware.chunks(max_payload);
    let chunk_count = total.div_ceil(max_payload);
    for (index, payload) in chunks.enumerate() {
        if index % 10 == 9 {
            let _ = conn
                .request(CMD_GET_CHECKSUM, &[], 2, true, Duration::from_millis(1500))
                .await?;
        }
        let is_final = index + 1 == chunk_count;
        let mut data = Vec::with_capacity(payload.len() + 5);
        data.push(CMD_PROGRAM_FLASH);
        data.push((payload.len() + 4) as u8);
        data.extend_from_slice(&(start_address + (index * max_payload) as u32).to_le_bytes());
        data.extend_from_slice(payload);
        let expect = if is_final { 6 } else { 0 };
        conn.request(
            CMD_PROGRAM_FLASH,
            &data[1..],
            expect,
            false,
            Duration::from_secs(10),
        )
        .await?;
        let percent = 18 + (((index + 1) as u32 * 78 / chunk_count as u32) as u8);
        if index % 4 == 0 || is_final {
            progress(app, "write", percent, "Записываем прошивку…");
        }
    }

    progress(app, "start", 98, "Перезапускаем хаб…");
    conn.request(CMD_START_APP, &[], 0, false, Duration::from_secs(2))
        .await?;
    conn.ignore_erase_reply = false;
    Ok(())
}

fn firmware_for_ble_id(device_id: u8) -> Option<&'static str> {
    match device_id {
        0x40 => Some("movehub"),
        0x41 => Some("cityhub"),
        0x80 => Some("technichub"),
        _ => None,
    }
}

async fn flash_ble(
    app: &AppHandle,
    dir: &Path,
    index: &FirmwareIndex,
    key: &str,
) -> Result<String, String> {
    let auto = key == "auto";
    let entry = if auto {
        None
    } else {
        Some(
            index
                .entries
                .iter()
                .find(|entry| entry.key == key)
                .ok_or_else(|| format!("Неизвестная модель хаба: {key}"))?,
        )
    };

    progress(app, "scan", 2, "Ищем хаб в режиме обновления…");
    let (central, peripheral) = discover_bootloader(entry.map(|entry| entry.device_id)).await?;
    let mut conn = connect_bootloader(peripheral).await?;

    let result = async {
        let (expected_id, _) = conn.get_info().await?;
        let selected = if auto {
            let auto_key = firmware_for_ble_id(expected_id).ok_or_else(|| {
                format!(
                    "Обнаружен хаб 0x{expected_id:02X}, но автоопределение поддерживает только Move/City/Technic"
                )
            })?;
            index
                .entries
                .iter()
                .find(|entry| entry.key == auto_key)
                .ok_or_else(|| "Не найдена прошивка для обнаруженного хаба".to_string())?
        } else {
            entry.unwrap()
        };
        let package = load_package(dir, selected)?;
        let platform = match expected_id {
            0x40 => "move_hub",
            0x41 => "city_hub",
            0x80 => "technic_hub",
            _ => "",
        };
        let firmware = package.blobs.get(platform).ok_or_else(|| {
            format!("В архиве нет прошивки для платформы {platform}")
        })?;
        flash_ble_connection(&mut conn, selected.device_id, firmware, app).await?;
        Ok::<_, String>(format!(
            "{}: прошивка Pybricks {} установлена (Bluetooth).",
            selected.label, package.version
        ))
    }
    .await;

    let _ = conn.peripheral.disconnect().await;
    drop(central);
    progress(app, "done", 100, "Готово.");
    result
}

// ---------------------------------------------------------------------------
// USB DFU (SPIKE Prime / Inventor / Essential)
// ---------------------------------------------------------------------------

struct DfuDevice {
    interface: nusb::Interface,
    transfer_size: usize,
    mcu: &'static str,
}

fn find_dfu_device(expected_pids: &[u16]) -> Result<(nusb::Device, u16, u16, String), String> {
    let devices = nusb::list_devices()
        .wait()
        .map_err(|err| io_err("Не удалось перечислить USB-устройства", err))?;
    let matches: Vec<_> = devices
        .filter(|device| {
            device.vendor_id() == LEGO_USB_VID && expected_pids.contains(&device.product_id())
        })
        .collect();
    if matches.is_empty() {
        return Err(
            "Хаб в режиме DFU не найден. Подключите хаб по USB и переведите его в режим обновления."
                .to_string(),
        );
    }
    if matches.len() > 1 {
        return Err("Подключено несколько хабов в режиме DFU. Оставьте один.".to_string());
    }
    let info = &matches[0];
    let pid = info.product_id();
    let bcd = info.device_version();
    let serial = info
        .get_serial_number_string()
        .wait()
        .ok()
        .flatten()
        .unwrap_or_default();
    let device = info
        .open()
        .wait()
        .map_err(|err| io_err("Не удалось открыть USB-устройство", err))?;
    Ok((device, pid, bcd, serial))
}

fn read_usb_string(device: &nusb::Device, index: u8) -> String {
    if index == 0 {
        return String::new();
    }
    let Ok(raw) = device
        .get_descriptor(0x03, index, 0x0409, Duration::from_secs(2))
        .wait()
    else {
        return String::new();
    };
    let units: Vec<u16> = raw[2..]
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
        .collect();
    String::from_utf16_lossy(&units)
}

impl DfuDevice {
    fn open(device: nusb::Device) -> Result<Self, String> {
        let active = device
            .active_configuration()
            .map_err(|err| io_err("Не удалось прочитать конфигурацию DFU", err))?;
        let bytes = active.as_bytes();
        let mut transfer_size = 64usize;
        let mut i = bytes[0] as usize;
        while i + 2 <= bytes.len() {
            let len = bytes[i] as usize;
            if len < 2 {
                break;
            }
            if bytes[i + 1] == 0x21 && len >= 9 {
                transfer_size = u16::from_le_bytes([bytes[i + 5], bytes[i + 6]]) as usize;
                break;
            }
            i += len;
        }
        let interface = device
            .claim_interface(0)
            .wait()
            .map_err(|err| io_err("Не удалось захватить интерфейс DFU", err))?;
        let dfu = DfuDevice {
            interface,
            transfer_size: if transfer_size == 0 {
                64
            } else {
                transfer_size
            },
            mcu: "f4",
        };
        for _ in 0..4 {
            let (state, _) = dfu.get_status()?;
            if state == 0x02 {
                break;
            }
            if state == 0x05 || state == 0x09 {
                dfu.control_out(0x06, 0, &[])?;
            } else {
                dfu.control_out(0x04, 0, &[])?;
            }
        }
        Ok(dfu)
    }

    fn control_out(&self, request: u8, value: u16, data: &[u8]) -> Result<(), String> {
        self.interface
            .control_out(
                ControlOut {
                    control_type: ControlType::Class,
                    recipient: Recipient::Device,
                    request,
                    value,
                    index: 0,
                    data,
                },
                DFU_TIMEOUT,
            )
            .wait()
            .map_err(|err| io_err("Ошибка DFU-запроса", err))
    }

    fn control_in(&self, request: u8, length: usize) -> Result<Vec<u8>, String> {
        self.interface
            .control_in(
                ControlIn {
                    control_type: ControlType::Class,
                    recipient: Recipient::Device,
                    request,
                    value: 0,
                    index: 0,
                    length: length as u16,
                },
                Duration::from_secs(20),
            )
            .wait()
            .map_err(|err| io_err("Ошибка DFU-ответа", err))
    }

    fn get_status(&self) -> Result<(u8, u32), String> {
        let status = self.control_in(0x03, 6)?;
        if status.len() < 6 {
            return Err("Короткий ответ DFU GETSTATUS".to_string());
        }
        let poll = status[1] as u32 | ((status[2] as u32) << 8) | ((status[3] as u32) << 16);
        Ok((status[4], poll))
    }

    fn wait_download_idle(&self, stage: &str) -> Result<(), String> {
        let (mut state, mut poll) = self.get_status()?;
        while state == 0x04 {
            if poll > 0 {
                std::thread::sleep(Duration::from_millis(poll as u64));
            }
            (state, poll) = self.get_status()?;
        }
        if state != 0x05 {
            return Err(format!("DFU: {stage} не удалось (состояние 0x{state:02X})"));
        }
        Ok(())
    }

    fn set_address(&self, address: u32) -> Result<(), String> {
        let mut payload = vec![0x21];
        payload.extend_from_slice(&address.to_le_bytes());
        self.control_out(0x01, 0, &payload)?;
        self.wait_download_idle("установка адреса")
    }

    fn page_erase(&self, address: u32) -> Result<(), String> {
        let mut payload = vec![0x41];
        payload.extend_from_slice(&address.to_le_bytes());
        self.control_out(0x01, 0, &payload)?;
        self.wait_download_idle("стирание страницы")
    }

    fn sector_layout(&self) -> Vec<(u32, usize)> {
        if self.mcu == "h5" {
            (0..128)
                .map(|i| {
                    (
                        FLASH_BASE_ADDRESS + i * FLASH_H5_PAGE_SIZE as u32,
                        FLASH_H5_PAGE_SIZE,
                    )
                })
                .collect()
        } else {
            let sizes = [16, 16, 16, 16, 64, 128, 128, 128, 128, 128, 128, 128];
            let mut address = FLASH_BASE_ADDRESS;
            let mut sectors = Vec::new();
            for size_kb in sizes {
                sectors.push((address, size_kb * 1024));
                address += (size_kb * 1024) as u32;
            }
            sectors
        }
    }

    fn erase_range(&self, start: u32, end: u32) -> Result<(), String> {
        for (address, size) in self.sector_layout() {
            if address + size as u32 <= start || address >= end {
                continue;
            }
            self.page_erase(address)?;
        }
        Ok(())
    }

    fn write_memory(&self, address: u32, data: &[u8]) -> Result<(), String> {
        let mut written = 0usize;
        while written < data.len() {
            self.set_address(address + written as u32)?;
            let chunk = self.transfer_size.min(data.len() - written);
            self.control_out(0x01, 2, &data[written..written + chunk])?;
            self.wait_download_idle("запись памяти")?;
            written += chunk;
        }
        Ok(())
    }

    fn exit(&self) -> Result<(), String> {
        self.set_address(FLASH_BASE_ADDRESS)?;
        self.control_out(0x01, 0, &[])?;
        Ok(())
    }
}

fn determine_dfu_platform(
    pid: u16,
    bcd: u16,
    flash_layout: &str,
) -> Result<(&'static str, &'static str), String> {
    if pid == DFU_PID_ESSENTIAL {
        return Ok(("f4", "essential_hub"));
    }
    if pid != DFU_PID_PRIME && pid != DFU_PID_INVENTOR {
        return Err(format!("Неизвестный DFU-устройство PID 0x{pid:04X}"));
    }
    if bcd == 0x0100 {
        return Ok(("f4", "prime_hub"));
    }
    if bcd != 0x0300 {
        return Err(format!("Неизвестная версия DFU-загрузчика 0x{bcd:04X}"));
    }
    if flash_layout.contains("064Kg") && flash_layout.contains("128Kg") {
        return Ok(("f4", "prime_hub_f4"));
    }
    if flash_layout.contains("08Kg") {
        return Ok(("h5", "prime_hub_h5"));
    }
    Err("Не удалось определить тип микроконтроллера хаба".to_string())
}

fn flash_dfu_sync(
    dir: &Path,
    key: &str,
    package: &FirmwarePackage,
    app: &AppHandle,
) -> Result<String, String> {
    let pids: &[u16] = if key == "essentialhub" {
        &[DFU_PID_ESSENTIAL]
    } else {
        &[DFU_PID_PRIME, DFU_PID_INVENTOR]
    };
    let (device, pid, bcd, _serial) = find_dfu_device(pids)?;
    let flash_layout = {
        let active = device
            .active_configuration()
            .map_err(|err| io_err("Не удалось прочитать DFU-дескриптор", err))?;
        let bytes = active.as_bytes();
        let mut index = bytes[0] as usize;
        let mut string_index = 0u8;
        while index + 9 <= bytes.len() {
            let len = bytes[index] as usize;
            if len < 2 {
                break;
            }
            if bytes[index + 1] == 0x04 && bytes[index + 3] == 0 {
                string_index = bytes[index + 8];
                break;
            }
            index += len;
        }
        read_usb_string(&device, string_index)
    };

    let (mcu, attached) = determine_dfu_platform(pid, bcd, &flash_layout)?;
    let mut dfu = DfuDevice::open(device)?;
    dfu.mcu = mcu;

    if attached == "essential_hub" {
        let firmware = package
            .blobs
            .get("essential_hub")
            .ok_or_else(|| "В архиве нет прошивки Essential Hub".to_string())?;
        progress(app, "erase", 25, "Стираем память хаба…");
        let address = FLASH_BASE_ADDRESS + BOOTLOADER_SIZE_32K as u32;
        dfu.erase_range(address, address + firmware.len() as u32)?;
        progress(app, "write", 55, "Записываем прошивку…");
        dfu.write_memory(address, firmware)?;
        dfu.exit()?;
        progress(app, "done", 100, "Готово.");
        return Ok(format!(
            "SPIKE Essential Hub: прошивка Pybricks {} установлена (USB DFU).",
            package.version
        ));
    }

    if attached == "prime_hub_h5" {
        let firmware = package
            .blobs
            .get("prime_hub_h5")
            .ok_or_else(|| "В архиве нет прошивки Prime H5".to_string())?;
        if firmware.get(0x264).copied().unwrap_or(0xFF) >= 0x0F {
            return Err("Эта прошивка несовместима с загрузчиком H5".to_string());
        }
        let address = FLASH_BASE_ADDRESS + BOOTLOADER_SIZE_64K as u32;
        let critical = (0x264 / FLASH_H5_WRITE_SIZE) * FLASH_H5_WRITE_SIZE;
        progress(app, "erase", 25, "Стираем память хаба…");
        dfu.erase_range(address, address + FLASH_H5_PAGE_SIZE as u32)?;
        progress(app, "write", 45, "Записываем прошивку…");
        dfu.write_memory(
            address + critical as u32,
            &firmware[critical..critical + FLASH_H5_WRITE_SIZE],
        )?;
        dfu.erase_range(
            address + FLASH_H5_PAGE_SIZE as u32,
            address + firmware.len() as u32,
        )?;
        dfu.write_memory(
            address + critical as u32 + FLASH_H5_WRITE_SIZE as u32,
            &firmware[critical + FLASH_H5_WRITE_SIZE..],
        )?;
        dfu.write_memory(
            address + FLASH_H5_WRITE_SIZE as u32,
            &firmware[FLASH_H5_WRITE_SIZE..critical],
        )?;
        dfu.write_memory(address, &firmware[..FLASH_H5_WRITE_SIZE])?;
        dfu.exit()?;
        progress(app, "done", 100, "Готово.");
        return Ok(format!(
            "SPIKE Prime / Inventor (H5): прошивка Pybricks {} установлена (USB DFU).",
            package.version
        ));
    }

    let firmware = package
        .blobs
        .get("prime_hub_f4")
        .ok_or_else(|| "В архиве нет прошивки Prime F4".to_string())?;
    if firmware.get(0x1F0).copied().unwrap_or(0xFF) >= 0x0F {
        return Err("Эта прошивка несовместима с загрузчиком F4".to_string());
    }

    let (mut image, address, header_offset) = if attached == "prime_hub_f4" {
        (
            firmware.clone(),
            FLASH_BASE_ADDRESS + BOOTLOADER_SIZE_64K as u32,
            0usize,
        )
    } else if attached == "prime_hub" {
        let mboot = verify_resource(dir, "extra/mboot.bin", &index_mboot_hash(dir)?)?;
        if mboot.len() != BOOTLOADER_SIZE_32K {
            return Err("Неожиданный размер mboot.bin".to_string());
        }
        let mut combined = mboot;
        combined.extend_from_slice(firmware);
        (
            combined,
            FLASH_BASE_ADDRESS + BOOTLOADER_SIZE_32K as u32,
            BOOTLOADER_SIZE_32K,
        )
    } else {
        return Err(format!("Неподдерживаемая конфигурация DFU: {attached}"));
    };

    progress(app, "erase", 25, "Стираем память хаба…");
    dfu.erase_range(address, address + image.len() as u32)?;
    let header = image[header_offset..header_offset + 4].to_vec();
    image[header_offset..header_offset + 4].fill(0xFF);
    progress(app, "write", 55, "Записываем прошивку…");
    dfu.write_memory(address, &image)?;
    dfu.write_memory(FLASH_BASE_ADDRESS + BOOTLOADER_SIZE_64K as u32, &header)?;
    dfu.exit()?;
    progress(app, "done", 100, "Готово.");
    Ok(format!(
        "SPIKE Prime / Inventor (F4): прошивка Pybricks {} установлена (USB DFU).",
        package.version
    ))
}

fn index_mboot_hash(dir: &Path) -> Result<String, String> {
    let index = read_index(dir)?;
    index
        .extra
        .iter()
        .find(|extra| extra.file == "extra/mboot.bin")
        .map(|extra| extra.sha256.clone())
        .ok_or_else(|| "В индексе нет контрольной суммы mboot.bin".to_string())
}

// ---------------------------------------------------------------------------
// EV3 (USB HID bootloader)
// ---------------------------------------------------------------------------

struct Ev3Bootloader {
    out: nusb::Endpoint<Interrupt, Out>,
    input: nusb::Endpoint<Interrupt, In>,
    message_number: u16,
}

impl Ev3Bootloader {
    fn open() -> Result<Self, String> {
        let devices = nusb::list_devices()
            .wait()
            .map_err(|err| io_err("Не удалось перечислить USB-устройства", err))?;
        let mut matches = devices.filter(|device| {
            device.vendor_id() == LEGO_USB_VID && device.product_id() == EV3_BOOTLOADER_PID
        });
        let info = matches
            .next()
            .ok_or_else(|| "EV3 в режиме обновления не найден.".to_string())?;
        if matches.next().is_some() {
            return Err("Подключено несколько EV3 в режиме обновления.".to_string());
        }
        let device = info
            .open()
            .wait()
            .map_err(|err| io_err("Не удалось открыть EV3", err))?;
        let active = device
            .active_configuration()
            .map_err(|err| io_err("Не удалось прочитать конфигурацию EV3", err))?;
        let alt = active
            .interface_alt_settings()
            .find(|alt| alt.class() == 0x03)
            .ok_or_else(|| "У EV3 нет HID-интерфейса".to_string())?;
        let interface = device
            .claim_interface(alt.interface_number())
            .wait()
            .map_err(|err| io_err("Не удалось захватить HID-интерфейс EV3", err))?;
        let out_address = alt
            .endpoints()
            .find(|ep| {
                ep.direction() == UsbDirection::Out
                    && ep.transfer_type() == nusb::descriptors::TransferType::Interrupt
            })
            .map(|ep| ep.address())
            .ok_or_else(|| "У EV3 нет HID-конечной точки для записи".to_string())?;
        let in_address = alt
            .endpoints()
            .find(|ep| {
                ep.direction() == UsbDirection::In
                    && ep.transfer_type() == nusb::descriptors::TransferType::Interrupt
            })
            .map(|ep| ep.address())
            .ok_or_else(|| "У EV3 нет HID-конечной точки для чтения".to_string())?;
        let out = interface
            .endpoint::<Interrupt, Out>(out_address)
            .map_err(|err| io_err("Не удалось открыть endpoint записи EV3", err))?;
        let input = interface
            .endpoint::<Interrupt, In>(in_address)
            .map_err(|err| io_err("Не удалось открыть endpoint чтения EV3", err))?;
        Ok(Ev3Bootloader {
            out,
            input,
            message_number: 0,
        })
    }

    fn send(&mut self, command: u8, payload: &[u8]) -> Result<u16, String> {
        let length = 4 + payload.len();
        let number = self.message_number;
        self.message_number = self.message_number.wrapping_add(1);
        let mut message = Vec::with_capacity(length + 5);
        message.push(0); // report id for Windows
        message.extend_from_slice(&(length as u16).to_le_bytes());
        message.extend_from_slice(&number.to_le_bytes());
        message.push(0x01); // SYSTEM_COMMAND_REPLY
        message.push(command);
        message.extend_from_slice(payload);
        let mut buffer = Buffer::new(message.len());
        buffer.extend_from_slice(&message);
        let completion = self.out.transfer_blocking(buffer, Duration::from_secs(30));
        completion
            .into_result()
            .map_err(|err| io_err("Не удалось отправить команду EV3", err))?;
        Ok(number)
    }

    fn receive(&mut self, expected_number: u16, force_length: usize) -> Result<Vec<u8>, String> {
        let mut buffer = Buffer::new(64);
        buffer.set_requested_len(64);
        let completion = self
            .input
            .transfer_blocking(buffer, Duration::from_secs(30));
        let buffer = completion
            .into_result()
            .map_err(|err| io_err("Не удалось получить ответ EV3", err))?;
        let raw = &buffer[..buffer.len()];
        let reply = if raw.first() == Some(&0) && raw.len() > 1 {
            &raw[1..]
        } else {
            raw
        };
        if reply.len() < 7 {
            return Err("Слишком короткий ответ EV3".to_string());
        }
        let length = u16::from_le_bytes([reply[0], reply[1]]) as usize;
        let number = u16::from_le_bytes([reply[2], reply[3]]);
        if number != expected_number {
            return Err(format!(
                "Несовпадение номера сообщения EV3: {number} != {expected_number}"
            ));
        }
        let message_type = reply[4];
        if message_type == 0x05 {
            return Err(format!("EV3 вернул ошибку 0x{:02X}", reply[6]));
        }
        if message_type != 0x03 {
            if force_length > 0 && reply.len() >= force_length + 2 {
                return Ok(reply[7..force_length + 2].to_vec());
            }
            return Err(format!("Неожиданный тип ответа EV3 0x{message_type:02X}"));
        }
        let end = (length + 2).min(reply.len());
        Ok(reply[7..end].to_vec())
    }

    fn command(&mut self, command: u8, payload: &[u8]) -> Result<Vec<u8>, String> {
        let number = self.send(command, payload)?;
        self.receive(number, 0)
    }
}

fn flash_ev3_sync(package: &FirmwarePackage, app: &AppHandle) -> Result<String, String> {
    let firmware = package
        .blobs
        .get("ev3")
        .ok_or_else(|| "В архиве нет прошивки EV3".to_string())?;
    let mut bootloader = Ev3Bootloader::open()?;
    let version = bootloader.command(0xF6, &[]).unwrap_or_default();
    if version.len() >= 8 {
        let fw = u32::from_le_bytes(version[0..4].try_into().unwrap());
        let hw = u32::from_le_bytes(version[4..8].try_into().unwrap());
        log::info!("EV3 bootloader fw={fw} hw={hw}");
    }
    progress(app, "erase", 25, "Стираем память EV3…");
    let mut erase = Vec::with_capacity(8);
    erase.extend_from_slice(&0u32.to_le_bytes());
    erase.extend_from_slice(&(firmware.len() as u32).to_le_bytes());
    bootloader.command(0xF0, &erase)?;

    progress(app, "write", 40, "Записываем прошивку EV3…");
    let total = firmware.len();
    let mut completed = 0usize;
    for chunk in firmware.chunks(1018) {
        let number = bootloader.send(0xF2, chunk)?;
        completed += chunk.len();
        if let Err(err) = bootloader.receive(number, 0) {
            if completed != total {
                return Err(err);
            }
            log::warn!("EV3 не прислал подтверждение последнего блока: {err}");
        }
        let percent = 40 + (completed * 50 / total) as u8;
        progress(app, "write", percent, "Записываем прошивку EV3…");
    }

    progress(app, "verify", 92, "Проверяем контрольную сумму…");
    let mut checksum_request = Vec::with_capacity(8);
    checksum_request.extend_from_slice(&0u32.to_le_bytes());
    checksum_request.extend_from_slice(&(firmware.len() as u32).to_le_bytes());
    let reply = bootloader.command(0xF5, &checksum_request)?;
    if reply.len() < 4 {
        return Err("EV3 вернул короткую контрольную сумму".to_string());
    }
    let actual = u32::from_le_bytes([reply[0], reply[1], reply[2], reply[3]]);
    let expected = zlib_crc32(firmware);
    if actual != expected {
        return Err(format!(
            "Контрольная сумма EV3 не совпала: {actual:08X} != {expected:08X}"
        ));
    }
    bootloader.command(0xF4, &[])?;
    progress(app, "done", 100, "Готово.");
    Ok(format!(
        "MINDSTORMS EV3: прошивка Pybricks {} установлена (USB HID).",
        package.version
    ))
}

// ---------------------------------------------------------------------------
// NXT (SAM-BA через COM-порт)
// ---------------------------------------------------------------------------

struct SambaBrick {
    port: Box<dyn serialport::SerialPort>,
}

impl SambaBrick {
    fn open() -> Result<Self, String> {
        let ports = serialport::available_ports()
            .map_err(|err| io_err("Не удалось перечислить COM-порты", err))?;
        let matches: Vec<_> = ports
            .into_iter()
            .filter(|port| match &port.port_type {
                serialport::SerialPortType::UsbPort(info) => {
                    info.vid == SAMBA_VID && info.pid == SAMBA_PID
                }
                _ => false,
            })
            .collect();
        if matches.is_empty() {
            return Err("NXT в режиме SAM-BA не найден.".to_string());
        }
        if matches.len() > 1 {
            return Err("Подключено несколько NXT в режиме SAM-BA.".to_string());
        }
        let port = serialport::new(&matches[0].port_name, 9600)
            .timeout(Duration::from_secs(5))
            .open()
            .map_err(|err| io_err("Не удалось открыть COM-порт NXT", err))?;
        std::thread::sleep(Duration::from_millis(100));
        let _ = port.clear(serialport::ClearBuffer::All);
        let mut brick = SambaBrick { port };
        brick.write(b"N#")?;
        let handshake = brick.read_exact(2)?;
        if handshake.as_slice() != b"\n\r" {
            return Err("NXT не ответил на SAM-BA handshake".to_string());
        }
        Ok(brick)
    }

    fn write(&mut self, data: &[u8]) -> Result<(), String> {
        self.port
            .write_all(data)
            .and_then(|_| self.port.flush())
            .map_err(|err| io_err("Ошибка записи в NXT", err))
    }

    fn read_exact(&mut self, length: usize) -> Result<Vec<u8>, String> {
        let mut buffer = vec![0u8; length];
        let mut filled = 0usize;
        while filled < length {
            let read = self
                .port
                .read(&mut buffer[filled..])
                .map_err(|err| io_err("Ошибка чтения из NXT", err))?;
            if read == 0 {
                return Err("Тайм-аут при чтении ответа NXT".to_string());
            }
            filled += read;
        }
        Ok(buffer)
    }

    fn command(&mut self, code: char, address: u32, value: Option<u32>) -> Result<(), String> {
        let text = match value {
            Some(value) => format!("{code}{address:08X},{value:08X}#"),
            None => format!("{code}{address:08X}#"),
        };
        self.write(text.as_bytes())
    }

    fn read_word(&mut self, address: u32) -> Result<u32, String> {
        self.command('w', address, Some(4))?;
        let raw = self.read_exact(4)?;
        Ok(u32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]))
    }

    fn write_word(&mut self, address: u32, value: u32) -> Result<(), String> {
        self.command('W', address, Some(value))
    }

    fn write_buffer(&mut self, address: u32, data: &[u8]) -> Result<(), String> {
        self.command('S', address, Some(data.len() as u32))?;
        self.write(data)
    }

    fn jump(&mut self, address: u32) -> Result<(), String> {
        self.command('G', address, None)
    }
}

const NXT_PMC_MCKR: u32 = 0xFFFF_FC30;
const NXT_MC_FMR: u32 = 0xFFFF_FF60;
const NXT_MC_FCR: u32 = 0xFFFF_FF64;
const NXT_MC_FSR: u32 = 0xFFFF_FF68;
const NXT_DRIVER_ADDR: u32 = 0x0020_2000;
const NXT_BLOCK_NUM_ADDR: u32 = 0x0020_2300;
const NXT_BLOCK_DATA_ADDR: u32 = 0x0020_2100;
const NXT_PAGE_SIZE: usize = 256;
const NXT_FIRMWARE_PAGES: usize = 240 * 1024 / NXT_PAGE_SIZE;

fn flash_nxt_sync(
    dir: &Path,
    package: &FirmwarePackage,
    app: &AppHandle,
) -> Result<String, String> {
    let firmware = package
        .blobs
        .get("nxt")
        .ok_or_else(|| "В архиве нет прошивки NXT".to_string())?;
    let driver = {
        let index = read_index(dir)?;
        let hash = index
            .extra
            .iter()
            .find(|extra| extra.file == "extra/flash_driver.bin")
            .map(|extra| extra.sha256.clone())
            .ok_or_else(|| "В индексе нет контрольной суммы flash_driver.bin".to_string())?;
        verify_resource(dir, "extra/flash_driver.bin", &hash)?
    };
    let pages = firmware.len().div_ceil(NXT_PAGE_SIZE);
    if pages > NXT_FIRMWARE_PAGES {
        return Err("Прошивка NXT слишком большая".to_string());
    }
    let mut brick = SambaBrick::open()?;
    progress(app, "init", 20, "Подготавливаемflash-драйвер NXT…");

    let wait_flash = |brick: &mut SambaBrick| -> Result<(), String> {
        loop {
            if brick.read_word(NXT_MC_FSR)? & 1 != 0 {
                return Ok(());
            }
        }
    };

    brick.write_word(NXT_PMC_MCKR, 0x7)?;
    brick.write_word(NXT_MC_FMR, (0x34 << 16) | (0x1 << 8))?;
    let status = brick.read_word(NXT_MC_FSR)?;
    if status & 0xFFFF_0000 != 0 {
        brick.write_word(NXT_MC_FMR, (0x5 << 16) | (0x1 << 8))?;
        for region in 0..16 {
            if status & (1 << (16 + region)) == 0 {
                continue;
            }
            let command = (0x5A << 24) | 0x04 | ((64 * region) << 8);
            brick.write_word(NXT_MC_FCR, command)?;
            wait_flash(&mut brick)?;
        }
        brick.write_word(NXT_MC_FMR, (0x34 << 16) | (0x1 << 8))?;
    }
    brick.write_buffer(NXT_DRIVER_ADDR, &driver)?;

    for page in 0..pages {
        brick.write_word(NXT_BLOCK_NUM_ADDR, page as u32)?;
        let start = page * NXT_PAGE_SIZE;
        let end = (start + NXT_PAGE_SIZE).min(firmware.len());
        brick.write_buffer(NXT_BLOCK_DATA_ADDR, &firmware[start..end])?;
        brick.jump(NXT_DRIVER_ADDR)?;
        if page % 20 == 0 || page + 1 == pages {
            let percent = 30 + ((page + 1) * 60 / pages) as u8;
            progress(app, "write", percent, "Записываем прошивку NXT…");
        }
    }
    wait_flash(&mut brick)?;
    brick.jump(0x10_0000)?;
    progress(app, "done", 100, "Готово.");
    Ok(format!(
        "MINDSTORMS NXT: прошивка Pybricks {} установлена (SAM-BA).",
        package.version
    ))
}

// ---------------------------------------------------------------------------
// Команды
// ---------------------------------------------------------------------------

fn detect_usb_key() -> Result<String, String> {
    let mut keys = Vec::new();
    let devices = nusb::list_devices()
        .wait()
        .map_err(|err| io_err("Не удалось перечислить USB-устройства", err))?;
    for device in devices {
        if device.vendor_id() != LEGO_USB_VID {
            continue;
        }
        match device.product_id() {
            EV3_BOOTLOADER_PID => keys.push("ev3"),
            DFU_PID_PRIME | DFU_PID_INVENTOR => keys.push("primehub"),
            DFU_PID_ESSENTIAL => keys.push("essentialhub"),
            _ => {}
        }
    }
    if let Ok(ports) = serialport::available_ports() {
        for port in ports {
            if let serialport::SerialPortType::UsbPort(info) = port.port_type {
                if info.vid == SAMBA_VID && info.pid == SAMBA_PID {
                    keys.push("nxt");
                }
            }
        }
    }
    keys.dedup();
    match keys.as_slice() {
        [] => Err(
            "Не удалось определить модель хаба. Выберите модель вручную или включите HAL/Bluetooth-режим обновления."
                .to_string(),
        ),
        [key] => Ok((*key).to_string()),
        _ => Err("Подключено несколько хабов. Отключите лишние.".to_string()),
    }
}

#[tauri::command]
pub async fn flash_embedded_firmware(app: AppHandle, key: String) -> Result<String, String> {
    let dir = firmware_dir(&app)?;
    let index = read_index(&dir)?;
    let mut selected = key;

    if selected == "auto" {
        // Сначала пробуем Bluetooth — это покрывает Move/City/Technic.
        let ble_error = match flash_ble(&app, &dir, &index, "auto").await {
            Ok(message) => return Ok(message),
            Err(err) => err,
        };
        selected = detect_usb_key()
            .map_err(|err| format!("Не удалось найти хаб. USB: {err}. Bluetooth: {ble_error}"))?;
    }

    let entry = index
        .entries
        .iter()
        .find(|entry| entry.key == selected)
        .cloned()
        .ok_or_else(|| format!("Неизвестная модель хаба: {selected}"))?;
    if !entry.supported {
        return Err(format!("Модель {} пока не поддерживается", entry.label));
    }
    let package = load_package(&dir, &entry)?;
    progress(&app, "prepare", 1, "Проверяем встроенную прошивку…");

    match entry.method.as_str() {
        "ble-lwp3" => flash_ble(&app, &dir, &index, &selected).await,
        "usb-dfu" => {
            let dir = dir.clone();
            let app2 = app.clone();
            tokio::task::spawn_blocking(move || flash_dfu_sync(&dir, &selected, &package, &app2))
                .await
                .map_err(|err| io_err("Ошибка фоновой задачи прошивки", err))?
        }
        "usb-ev3" => {
            let app2 = app.clone();
            tokio::task::spawn_blocking(move || flash_ev3_sync(&package, &app2))
                .await
                .map_err(|err| io_err("Ошибка фоновой задачи прошивки", err))?
        }
        "usb-samba" => {
            let dir = dir.clone();
            let app2 = app.clone();
            tokio::task::spawn_blocking(move || flash_nxt_sync(&dir, &package, &app2))
                .await
                .map_err(|err| io_err("Ошибка фоновой задачи прошивки", err))?
        }
        other => Err(format!("Неизвестный способ прошивки: {other}")),
    }
}
