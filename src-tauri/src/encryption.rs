use aes_gcm::{Aes256Gcm, KeyInit, aead::{Aead, OsRng}, Key, Nonce};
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

// Шифрование текста с случайным nonce
pub fn encrypt(plaintext: &str) -> Result<String, String> {
    let key_store = ENCRYPTION_KEY.lock().unwrap();
    let cipher = key_store.as_ref()
        .ok_or("Шифрование не инициализировано")?;
    
    // Генерируем случайный nonce для каждого шифрования
    let mut nonce = Nonce::default();
    OsRng.fill_bytes(&mut nonce);
    
    match cipher.encrypt(&nonce, plaintext.as_bytes()) {
        Ok(ciphertext) => {
            // Возвращаем nonce + ciphertext в base64
            let mut data = Vec::new();
            data.extend_from_slice(nonce.as_ref());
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
    
    let nonce = Nonce::from_slice(&data[..12]);
    let ciphertext = &data[12..];
    
    match cipher.decrypt(nonce, ciphertext) {
        Ok(plaintext) => {
            String::from_utf8(plaintext)
                .map_err(|e| format!("Ошибка UTF-8: {}", e))
        }
        Err(e) => Err(format!("Ошибка дешифрования: {}", e))
    }
}
