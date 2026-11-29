use rustpython_parser::{ast::Suite, Parse};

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
