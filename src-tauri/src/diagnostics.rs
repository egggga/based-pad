//! Диагностика окружения и поддержка. Никакие пользовательские исходники
//! сюда не попадают: наружу отдаются только версии, ОС и статус прошивок.

use serde::Serialize;
use tauri::AppHandle;

use crate::firmware;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsSnapshot {
    pub app_version: String,
    pub webview_version: String,
    pub os: String,
    pub arch: String,
    pub firmware: Option<firmware::FirmwareIntegrity>,
    pub firmware_error: Option<String>,
}

#[tauri::command]
pub fn diagnostics_snapshot(app: AppHandle) -> Result<DiagnosticsSnapshot, String> {
    let webview_version = tauri::webview_version().unwrap_or_else(|_| "unknown".to_string());
    let (firmware, firmware_error) = match firmware::verify_embedded_firmware(&app) {
        Ok(report) => (Some(report), None),
        Err(err) => (None, Some(err)),
    };

    Ok(DiagnosticsSnapshot {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        webview_version,
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        firmware,
        firmware_error,
    })
}
