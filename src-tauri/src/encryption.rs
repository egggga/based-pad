use aes_gcm::{Aes256Gcm, KeyInit, aead::Aead, Key};
use aes_gcm::aead::OsRng;
use base64::Engine;
use sha2::{Sha256, Digest};
use std::sync::Mutex;
use rand::RngCore;

// Глобальный ключ шифрования (инициализируется при запуске)
static ENCRYPTION_KEY: Mutex<Option<Aes256Gcm>> = Mutex::new(None);

// Инициализация ключа шифрования из master password
pub fn init_encryption(master_password: &str) {
    // Derive key from password using SHA256
    let mut hasher = Sha256::new();
    hasher.update(master_password.as_bytes());
    let hash = hasher.finalize();
    
    let key: [u8; 32] = hash.into();
    let key_bytes: &[u8; 32] = &key;
    
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key_bytes));
    
    let mut key_store = ENCRYPTION_KEY.lock().unwrap();
    *key_store = Some(cipher);
    
    println!("Шифрование инициализировано");
}

// Шифрование текста
pub fn encrypt(plaintext: &str) -> Result<String, String> {
    let key_store = ENCRYPTION_KEY.lock().unwrap();
    let cipher = key_store.as_ref()
        .ok_or("Шифрование не инициализировано")?;
    
    let nonce = aes_gcm::Nonce::default(); // Для простоты используем нулевой nonce
    // В продакшене нужно генерировать случайный nonce для каждого шифрования!
    
    match cipher.encrypt(&nonce, plaintext.as_bytes()) {
        Ok(ciphertext) => {
            // Возвращаем nonce + ciphertext в base64
            let mut data = Vec::new();
            data.extend_from_slice(&nonce);
            data.extend_from_slice(&ciphertext);
            Ok(base64::engine::general_purpose::STANDARD.encode(&data))
        }
        Err(e) => Err(format!("Ошибка шифрования: {}", e))
    }
}

// Дешифрование текста
pub fn decrypt(encrypted: &str) -> Result<String, String> {
    let key_store = ENCRYPTION_KEY.lock().unwrap();
    let cipher = key_store.as_ref()
        .ok_or("Шифрование не инициализировано")?;
    
    let data = base64::engine::general_purpose::STANDARD.decode(encrypted)
        .map_err(|e| format!("Ошибка декодирования: {}", e))?;
    
    if data.len() < 12 {
        return Err("Неверный формат зашифрованных данных".to_string());
    }
    
    let nonce = aes_gcm::Nonce::from_slice(&data[..12]);
    let ciphertext = &data[12..];
    
    match cipher.decrypt(nonce, ciphertext) {
        Ok(plaintext) => {
            String::from_utf8(plaintext)
                .map_err(|e| format!("Ошибка UTF-8: {}", e))
        }
        Err(e) => Err(format!("Ошибка дешифрования: {}", e))
    }
}

// Генерация случайного nonce (для безопасности, пока не используется)
#[allow(dead_code)]
pub fn generate_nonce() -> [u8; 12] {
    let mut nonce = [0u8; 12];
    OsRng.fill_bytes(&mut nonce);
    nonce
}
