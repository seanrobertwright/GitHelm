use crate::blood_engine;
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
    db_path: PathBuf,
    session_id: u64,
    fallback: Mutex<CacheDisk>,
}

impl OfflineCache {
    pub fn load_default() -> Self {
        let dir = dirs::data_local_dir()
            .unwrap_or_else(std::env::temp_dir)
            .join("GitHelm");
        let _ = std::fs::create_dir_all(&dir);
        let db_path = dir.join("githelm.db");
        let legacy_path = dir.join("offline-cache-v1.json");
        let db_str = db_path.to_string_lossy().to_string();

        let session_id = blood_engine::store_open_with_blood(&db_str, 512).unwrap_or(0);

        let legacy_disk = std::fs::read_to_string(&legacy_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<CacheDisk>(&raw).ok());

        // One-time migration from legacy whole-file offline-cache-v1.json into Blood SQLite
        if session_id > 0 {
            if let Some(ref disk) = legacy_disk {
                let already_migrated = blood_engine::store_meta_get_with_blood(
                    &db_str,
                    session_id,
                    "legacy_cache_migrated",
                )
                .is_some();
                if !already_migrated {
                    for (k, entry) in &disk.entries {
                        let _ = blood_engine::store_put_with_blood(
                            &db_str,
                            session_id,
                            k,
                            &entry.json,
                            "",
                            &entry.updated_at,
                        );
                    }
                    let _ = blood_engine::store_meta_put_with_blood(
                        &db_str,
                        session_id,
                        "legacy_cache_migrated",
                        "true",
                        &chrono::Utc::now().to_rfc3339(),
                    );
                }
            }
        }

        Self {
            db_path,
            session_id,
            fallback: Mutex::new(legacy_disk.unwrap_or_default()),
        }
    }

    pub fn db_path_str(&self) -> String {
        self.db_path.to_string_lossy().to_string()
    }

    pub fn session_id(&self) -> u64 {
        self.session_id
    }

    pub fn put<T: Serialize>(&self, key: &str, val: &T) {
        if let Ok(json) = serde_json::to_string(val) {
            let now = chrono::Utc::now().to_rfc3339();
            if blood_engine::store_put_with_blood(
                &self.db_path_str(),
                self.session_id,
                key,
                &json,
                "",
                &now,
            ) {
                return;
            }
            if let Ok(mut guard) = self.fallback.lock() {
                guard.entries.insert(
                    key.to_string(),
                    CacheEntry {
                        updated_at: now.clone(),
                        json,
                    },
                );
                guard.last_synced = Some(now);
            }
        }
    }

    pub fn get<T: DeserializeOwned>(&self, key: &str) -> Option<T> {
        if let Some(json) =
            blood_engine::store_get_with_blood(&self.db_path_str(), self.session_id, key)
        {
            return serde_json::from_str::<T>(&json).ok();
        }
        let guard = self.fallback.lock().ok()?;
        let entry = guard.entries.get(key)?;
        serde_json::from_str::<T>(&entry.json).ok()
    }

    pub fn put_meta(&self, key: &str, value_json: &str) -> bool {
        let now = chrono::Utc::now().to_rfc3339();
        blood_engine::store_meta_put_with_blood(
            &self.db_path_str(),
            self.session_id,
            key,
            value_json,
            &now,
        )
    }

    pub fn get_meta(&self, key: &str) -> Option<String> {
        blood_engine::store_meta_get_with_blood(&self.db_path_str(), self.session_id, key)
    }

    pub fn stats(&self) -> (usize, Option<String>) {
        if let Some((entries, last_synced)) =
            blood_engine::store_stats_with_blood(&self.db_path_str(), self.session_id)
        {
            return (entries as usize, last_synced);
        }
        if let Ok(guard) = self.fallback.lock() {
            (guard.entries.len(), guard.last_synced.clone())
        } else {
            (0, None)
        }
    }
}
