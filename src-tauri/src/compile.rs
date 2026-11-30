use rustpython_parser::{ast::Suite, Parse};
use std::path::{Path, PathBuf};
use std::process::Command;

/// Проверяет синтаксис Python без запуска кода.
///
/// Используется полноценный парсер RustPython, поэтому ловятся реальные
/// синтаксические ошибки, а не только дисбаланс скобок.
pub fn check_python(code: &str) -> Result<String, String> {
    if code.trim().is_empty() {
        return Err("Код пустой".to_string());
    }

    Suite::parse(code, "<editor>").map_err(|err| format!("Ошибка синтаксиса Python: {err}"))?;

    Ok(format!(
        "Синтаксис корректен: {} строк",
        code.lines().count()
    ))
}

fn bundled_mpy_cross_name() -> &'static str {
    if cfg!(windows) {
        "mpy-cross.exe"
    } else {
        "mpy-cross"
    }
}

fn mpy_cross_candidates(app: &tauri::AppHandle) -> Vec<PathBuf> {
    use tauri::Manager;
    let mut candidates = Vec::new();
    let name = bundled_mpy_cross_name();

    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("tools").join(name));
        candidates.push(resource_dir.join(name));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join(name));
            candidates.push(dir.join("tools").join(name));
        }
    }
    // Для `tauri dev` на macOS/локальной машине используем системный mpy-cross.
    candidates.push(PathBuf::from(name));
    candidates
}

fn find_mpy_cross(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    for candidate in mpy_cross_candidates(app) {
        if candidate.is_file() {
            return Ok(candidate);
        }
        if candidate.file_name().and_then(|v| v.to_str()) == Some(bundled_mpy_cross_name())
            && !candidate.is_absolute()
        {
            if let Ok(path) = which_like(&candidate) {
                return Ok(path);
            }
        }
    }
    Err(
        "Компилятор mpy-cross не найден. Для запуска Python-кода на этом хабе нужен скомпилированный .mpy."
            .to_string(),
    )
}

fn which_like(name: &Path) -> Result<PathBuf, String> {
    let path_var = std::env::var_os("PATH").ok_or_else(|| "PATH не задан".to_string())?;
    for dir in std::env::split_paths(&path_var) {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Ok(candidate);
        }
    }
    Err("not found".to_string())
}

pub fn compile_to_mpy(app: &tauri::AppHandle, code: &str) -> Result<Vec<u8>, String> {
    check_python(code)?;
    let mpy_cross = find_mpy_cross(app)?;

    let dir = std::env::temp_dir().join(format!("based-pad-mpy-{}", std::process::id()));
    std::fs::create_dir_all(&dir)
        .map_err(|err| format!("Не удалось создать временную папку: {err}"))?;
    let src = dir.join("main.py");
    let out = dir.join("main.mpy");
    std::fs::write(&src, code).map_err(|err| format!("Не удалось записать main.py: {err}"))?;

    let output = Command::new(&mpy_cross)
        .arg("-mno-unicode")
        .arg("-o")
        .arg(&out)
        .arg(&src)
        .output()
        .map_err(|err| format!("Не удалось запустить mpy-cross: {err}"))?;

    let _ = std::fs::remove_file(&src);
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let _ = std::fs::remove_file(&out);
        let _ = std::fs::remove_dir(&dir);
        let details = [stderr.trim(), stdout.trim()]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("\n");
        return Err(if details.is_empty() {
            "mpy-cross не смог скомпилировать файл".to_string()
        } else {
            format!("Ошибка компиляции mpy-cross: {details}")
        });
    }

    let bytes =
        std::fs::read(&out).map_err(|err| format!("Не удалось прочитать main.mpy: {err}"))?;
    let _ = std::fs::remove_file(&out);
    let _ = std::fs::remove_dir(&dir);
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::check_python;

    #[test]
    fn accepts_valid_code() {
        assert!(check_python("print('hello')\n").is_ok());
    }

    #[test]
    fn rejects_syntax_error() {
        assert!(check_python("def broken(:\n").is_err());
    }

    #[test]
    fn rejects_empty_code() {
        assert!(check_python("   \n").is_err());
    }
}
