mod compile;
mod diagnostics;
mod files;
mod firmware;
mod hub;

use hub::HubState;

#[tauri::command]
async fn compile_code(code: String) -> Result<String, String> {
    compile::check_python(&code)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(HubState::default())
        .invoke_handler(tauri::generate_handler![
            hub::scan_hubs,
            hub::connect_hub,
            hub::connect_hub_address,
            hub::hub_details,
            hub::disconnect_hub,
            compile_code,
            hub::upload_code,
            hub::inspect_mpy_file,
            hub::run_mpy_file,
            hub::run_python_code,
            hub::stop_program,
            hub::get_telemetry,
            hub::repl_command,
            files::read_python_files,
            files::write_python_file,
            files::write_text_file,
            firmware::list_embedded_firmware,
            firmware::firmware_license,
            firmware::flash_embedded_firmware,
            diagnostics::diagnostics_snapshot,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri process");
}
