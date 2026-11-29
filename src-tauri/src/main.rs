#![cfg(not(target_os = "ios"))]
// Без этого Windows-сборка показывает чёрное окно консоли позади приложения.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    based_pad_lib::run();
}
