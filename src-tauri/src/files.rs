use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HubFile {
    pub name: String,
    pub path: String,
    pub content: String,
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "untitled.py".to_string())
}

fn read_utf8(path: &Path) -> Result<String, String> {
    let bytes = std::fs::read(path)
        .map_err(|err| format!("Не удалось прочитать {:?}: {err}", path.file_name()))?;
    String::from_utf8(bytes).map_err(|err| format!("Файл не в UTF-8: {err}"))
}

fn checked_path(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Путь файла пустой".to_string());
    }
    Ok(PathBuf::from(trimmed))
}

/// Читает файлы, выбранные в нативном диалоге на стороне фронтенда.
#[tauri::command]
pub fn read_python_files(paths: Vec<String>) -> Result<Vec<HubFile>, String> {
    let mut files = Vec::with_capacity(paths.len());
    for raw in paths {
        let path = checked_path(&raw)?;
        files.push(HubFile {
            name: file_name(&path),
            path: path.to_string_lossy().into_owned(),
            content: read_utf8(&path)?,
        });
    }
    Ok(files)
}

#[tauri::command]
pub fn write_python_file(path: String, content: String) -> Result<String, String> {
    let target = checked_path(&path)?;
    std::fs::write(&target, content)
        .map_err(|err| format!("Не удалось сохранить {:?}: {err}", target.file_name()))?;
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn write_text_file(path: String, content: String) -> Result<String, String> {
    let target = checked_path(&path)?;
    std::fs::write(&target, content)
        .map_err(|err| format!("Не удалось сохранить {:?}: {err}", target.file_name()))?;
    Ok(target.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::file_name;
    use std::path::Path;

    #[test]
    fn extracts_file_name() {
        assert_eq!(file_name(Path::new("/tmp/main.py")), "main.py");
        assert_eq!(file_name(Path::new("robot.py")), "robot.py");
    }

    #[test]
    fn fallback_name() {
        assert_eq!(file_name(Path::new("/")), "untitled.py");
    }
}
