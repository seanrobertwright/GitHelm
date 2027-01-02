use crate::blood_engine;
use crate::models::{Account, AccountPublic, AppSettings, DeviceFlowStart, LocalAuthDetection};
use std::path::PathBuf;

fn config_dir() -> PathBuf {
    let dir = dirs::data_local_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("GitHelm");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

fn default_db_path_str() -> String {
    config_dir().join("githelm.db").to_string_lossy().to_string()
}

pub fn load_settings() -> AppSettings {
    let db_path = default_db_path_str();
    let legacy_path = config_dir().join("settings.json");

    let mut settings: AppSettings = blood_engine::store_meta_get_with_blood(&db_path, 0, "settings")
        .and_then(|raw| serde_json::from_str::<AppSettings>(&raw).ok())
        .or_else(|| {
            let legacy = std::fs::read_to_string(&legacy_path)
                .ok()
                .and_then(|s| serde_json::from_str::<AppSettings>(&s).ok());
            if let Some(ref s) = legacy {
                if let Ok(json) = serde_json::to_string(s) {
                    let _ = blood_engine::store_meta_put_with_blood(
                        &db_path,
                        0,
                        "settings",
                        &json,
                        &blood_engine::utc_rfc3339_now(),
                    );
                }
            }
            legacy
        })
        .unwrap_or_default();

    if settings.git_it_owner.is_empty() {
        if let Some((owner, repo, _)) = read_windows_git_it_config() {
            settings.git_it_owner = owner;
            if !repo.is_empty() {
                settings.git_it_repo = repo;
            }
        }
    }
    settings
}

pub fn save_settings(settings: &AppSettings) -> Result<(), String> {
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    let db_path = default_db_path_str();
    let _ = blood_engine::store_meta_put_with_blood(
        &db_path,
        0,
        "settings",
        &json,
        &blood_engine::utc_rfc3339_now(),
    );
    let path = config_dir().join("settings.json");
    write_private_file(&path, json.as_bytes())
}

pub fn load_accounts() -> (Option<String>, Vec<Account>) {
    let path_str = config_dir()
        .join("accounts.json")
        .to_string_lossy()
        .to_string();
    blood_engine::vault_load_accounts_with_blood(&path_str).unwrap_or((None, Vec::new()))
}

pub fn save_accounts(active_login: &Option<String>, accounts: &[Account]) -> Result<(), String> {
    let path = config_dir().join("accounts.json");
    let path_str = path.to_string_lossy().to_string();
    let res = blood_engine::vault_save_accounts_with_blood(&path_str, active_login, accounts)
        .unwrap_or_else(|| Err("Blood engine unavailable for credential vault.".to_string()));
    #[cfg(unix)]
    if res.is_ok() {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    res
}

pub fn to_public_accounts(
    active_login: &Option<String>,
    accounts: &[Account],
) -> Vec<AccountPublic> {
    accounts
        .iter()
        .map(|a| AccountPublic {
            login: a.login.clone(),
            name: a.name.clone(),
            avatar_url: a.avatar_url.clone(),
            html_url: a.html_url.clone(),
            auth_source: a.auth_source.clone(),
            active: active_login.as_deref() == Some(a.login.as_str()),
        })
        .collect()
}

pub async fn detect_local_auth() -> LocalAuthDetection {
    let (gh_cli_available, gh_cli_login) = match probe_gh_cli_token().await {
        Some((token, login_hint)) => {
            let login = if let Some(l) = login_hint {
                Some(l)
            } else {
                verify_token_user(&token).await.ok().map(|a| a.login)
            };
            (true, login)
        }
        None => (false, None),
    };

    let (git_it_available, git_it_owner, git_it_repo) = match read_windows_git_it_config() {
        Some((owner, repo, token_opt)) => (token_opt.is_some(), Some(owner), Some(repo)),
        None => (false, None, None),
    };

    LocalAuthDetection {
        gh_cli_available,
        gh_cli_login,
        git_it_available,
        git_it_owner,
        git_it_repo,
    }
}

pub async fn probe_gh_cli_token() -> Option<(String, Option<String>)> {
    blood_engine::vault_probe_gh_cli_with_blood()
        .await
        .flatten()
}

pub fn read_windows_git_it_config() -> Option<(String, String, Option<String>)> {
    let appdata = dirs::config_dir()?;
    let appdata_str = appdata.to_string_lossy().to_string();
    blood_engine::vault_read_git_it_local_with_blood(&appdata_str).flatten()
}

pub async fn verify_token_user(token: &str) -> Result<Account, String> {
    blood_engine::verify_token_user_with_blood(token)
        .await
        .unwrap_or_else(|| Err("Blood engine unavailable for token verification.".to_string()))
}

pub async fn start_device_flow(client_id: &str) -> Result<DeviceFlowStart, String> {
    blood_engine::start_device_flow_with_blood(client_id)
        .await
        .unwrap_or_else(|| Err("Blood engine unavailable for OAuth device flow.".to_string()))
}

pub async fn poll_device_flow(
    client_id: &str,
    device_code: &str,
) -> Result<Option<Account>, String> {
    blood_engine::poll_device_flow_with_blood(client_id, device_code)
        .await
        .unwrap_or_else(|| Err("Blood engine unavailable for OAuth device poll.".to_string()))
}

fn write_private_file(path: &PathBuf, bytes: &[u8]) -> Result<(), String> {
    std::fs::write(path, bytes).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}
