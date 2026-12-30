use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct CacheDisk {
    entries: HashMap<String, CacheEntry>,
    last_synced: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CacheEntry {
    updated_at: String,
    json: String,
}

pub struct OfflineCache {
    path: PathBuf,
    inner: Mutex<CacheDisk>,
}

impl OfflineCache {
    pub fn load_default() -> Self {
        let dir = dirs::data_local_dir()
            .unwrap_or_else(std::env::temp_dir)
            .join("GitHelm");
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join("offline-cache-v1.json");
        let disk = std::fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<CacheDisk>(&raw).ok())
            .unwrap_or_default();
        Self {
            path,
            inner: Mutex::new(disk),
        }
    }

    pub fn put<T: Serialize>(&self, key: &str, val: &T) {
        if let Ok(json) = serde_json::to_string(val) {
            let now = chrono::Utc::now().to_rfc3339();
            if let Ok(mut guard) = self.inner.lock() {
                guard.entries.insert(
                    key.to_string(),
                    CacheEntry {
                        updated_at: now.clone(),
                        json,
                    },
                );
                guard.last_synced = Some(now);
                if let Ok(serialized) = serde_json::to_string(&*guard) {
                    let _ = std::fs::write(&self.path, serialized);
                }
            }
        }
    }

    pub fn get<T: DeserializeOwned>(&self, key: &str) -> Option<T> {
        let guard = self.inner.lock().ok()?;
        let entry = guard.entries.get(key)?;
        serde_json::from_str::<T>(&entry.json).ok()
    }

    pub fn stats(&self) -> (usize, Option<String>) {
        if let Ok(guard) = self.inner.lock() {
            (guard.entries.len(), guard.last_synced.clone())
        } else {
            (0, None)
        }
    }
}
