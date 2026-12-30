use crate::models::{Account, AccountPublic, AppSettings, DeviceFlowStart, LocalAuthDetection};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Stdio;
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PersistedAuth {
    pub active_login: Option<String>,
    pub accounts: Vec<StoredAccountRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredAccountRecord {
    pub login: String,
    pub name: String,
    pub avatar_url: String,
    pub html_url: String,
    pub auth_source: String,
    pub protected_token_b64: String,
}

fn config_dir() -> PathBuf {
    let dir = dirs::data_local_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("GitHelm");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub fn load_settings() -> AppSettings {
    let path = config_dir().join("settings.json");
    let mut settings: AppSettings = std::fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    // Auto-hydrate Git-It repo name from %APPDATA%\GitIt\settings.json if unset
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
    let path = config_dir().join("settings.json");
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    write_private_file(&path, json.as_bytes())
}

pub fn load_accounts() -> (Option<String>, Vec<Account>) {
    let path = config_dir().join("accounts.json");
    let persisted: PersistedAuth = std::fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    let mut out = Vec::new();
    for rec in persisted.accounts {
        if let Some(tok) = unprotect_token(&rec.protected_token_b64) {
            out.push(Account {
                login: rec.login,
                name: rec.name,
                avatar_url: rec.avatar_url,
                html_url: rec.html_url,
                auth_source: rec.auth_source,
                token: tok,
            });
        }
    }
    (persisted.active_login, out)
}

pub fn save_accounts(active_login: &Option<String>, accounts: &[Account]) -> Result<(), String> {
    let mut records = Vec::with_capacity(accounts.len());
    for acc in accounts {
        let protected = protect_token(&acc.token)?;
        records.push(StoredAccountRecord {
            login: acc.login.clone(),
            name: acc.name.clone(),
            avatar_url: acc.avatar_url.clone(),
            html_url: acc.html_url.clone(),
            auth_source: acc.auth_source.clone(),
            protected_token_b64: protected,
        });
    }
    let payload = PersistedAuth {
        active_login: active_login.clone(),
        accounts: records,
    };
    let json = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
    write_private_file(&config_dir().join("accounts.json"), json.as_bytes())
}

pub fn to_public_accounts(active_login: &Option<String>, accounts: &[Account]) -> Vec<AccountPublic> {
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
    let mut cmd = Command::new("gh");
    cmd.args(["auth", "token"])
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);

    let out = cmd.output().await.ok()?;
    if !out.status.success() {
        return None;
    }
    let tok = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if tok.is_empty() {
        return None;
    }

    let mut ucmd = Command::new("gh");
    ucmd.args(["api", "user", "--jq", ".login"])
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    ucmd.creation_flags(0x08000000);
    let login = ucmd.output().await.ok().and_then(|o| {
        if o.status.success() {
            let s = String::from_utf8_lossy(&o.stdout).trim().to_string();
            if s.is_empty() { None } else { Some(s) }
        } else {
            None
        }
    });

    Some((tok, login))
}

pub fn read_windows_git_it_config() -> Option<(String, String, Option<String>)> {
    let appdata = dirs::config_dir()?; // %APPDATA% on Windows
    let dir = appdata.join("GitIt");
    let settings_raw = std::fs::read_to_string(dir.join("settings.json")).ok()?;
    let val: serde_json::Value = serde_json::from_str(&settings_raw).ok()?;
    let owner = val
        .get("Owner")
        .or_else(|| val.get("owner"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let repo = val
        .get("Repo")
        .or_else(|| val.get("repo"))
        .and_then(|v| v.as_str())
        .unwrap_or("my-gits")
        .to_string();

    let token_bytes = std::fs::read(dir.join("token.bin")).ok();
    let token = token_bytes.and_then(|b| dpapi_unprotect_git_it(&b));
    Some((owner, repo, token))
}

pub async fn verify_token_user(token: &str) -> Result<Account, String> {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Err("Token cannot be empty.".to_string());
    }
    let client = Client::builder()
        .user_agent("GitHelm/0.1.0")
        .build()
        .map_err(|e| e.to_string())?;

    let res = client
        .get("https://api.github.com/user")
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .bearer_auth(trimmed)
        .send()
        .await
        .map_err(|e| format!("Could not reach GitHub: {e}"))?;

    if !res.status().is_success() {
        return Err(format!("GitHub rejected the token (HTTP {}).", res.status()));
    }

    let body: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
    let login = body["login"]
        .as_str()
        .ok_or_else(|| "Missing login in GitHub user response".to_string())?
        .to_string();
    let name = body["name"].as_str().unwrap_or(&login).to_string();
    let avatar_url = body["avatar_url"].as_str().unwrap_or("").to_string();
    let html_url = body["html_url"]
        .as_str()
        .unwrap_or(&format!("https://github.com/{login}"))
        .to_string();

    Ok(Account {
        login,
        name,
        avatar_url,
        html_url,
        auth_source: "pat".to_string(),
        token: trimmed.to_string(),
    })
}

pub async fn start_device_flow(client_id: &str) -> Result<DeviceFlowStart, String> {
    let cid = client_id.trim();
    if cid.is_empty() {
        return Err("Set an OAuth App Client ID in Settings first.".to_string());
    }
    let client = Client::builder()
        .user_agent("GitHelm/0.1.0")
        .build()
        .map_err(|e| e.to_string())?;

    let res = client
        .post("https://github.com/login/device/code")
        .header("Accept", "application/json")
        .form(&[
            ("client_id", cid),
            ("scope", "repo read:org gist workflow notifications"),
        ])
        .send()
        .await
        .map_err(|e| format!("Failed to start GitHub Device Flow: {e}"))?;

    if !res.status().is_success() {
        return Err(format!("GitHub Device Flow returned HTTP {}", res.status()));
    }
    let val: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
    if let Some(err) = val.get("error_description").and_then(|v| v.as_str()) {
        return Err(err.to_string());
    }
    Ok(DeviceFlowStart {
        device_code: val["device_code"].as_str().unwrap_or("").to_string(),
        user_code: val["user_code"].as_str().unwrap_or("").to_string(),
        verification_uri: val["verification_uri"]
            .as_str()
            .unwrap_or("https://github.com/login/device")
            .to_string(),
        expires_in: val["expires_in"].as_u64().unwrap_or(900),
        interval: val["interval"].as_u64().unwrap_or(5),
    })
}

pub async fn poll_device_flow(client_id: &str, device_code: &str) -> Result<Option<Account>, String> {
    let client = Client::builder()
        .user_agent("GitHelm/0.1.0")
        .build()
        .map_err(|e| e.to_string())?;

    let res = client
        .post("https://github.com/login/oauth/access_token")
        .header("Accept", "application/json")
        .form(&[
            ("client_id", client_id.trim()),
            ("device_code", device_code.trim()),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let val: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
    if let Some(tok) = val.get("access_token").and_then(|v| v.as_str()) {
        let mut acc = verify_token_user(tok).await?;
        acc.auth_source = "oauth_device".to_string();
        return Ok(Some(acc));
    }
    match val.get("error").and_then(|v| v.as_str()).unwrap_or("") {
        "authorization_pending" | "slow_down" => Ok(None),
        other => Err(val
            .get("error_description")
            .and_then(|v| v.as_str())
            .unwrap_or(other)
            .to_string()),
    }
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

#[cfg(windows)]
fn protect_token(plain: &str) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use std::ptr::null_mut;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let entropy = b"GitHelm:github-token";
    let mut in_bytes = plain.as_bytes().to_vec();
    let mut ent_bytes = entropy.to_vec();
    let in_blob = CRYPT_INTEGER_BLOB {
        cbData: in_bytes.len() as u32,
        pbData: in_bytes.as_mut_ptr(),
    };
    let ent_blob = CRYPT_INTEGER_BLOB {
        cbData: ent_bytes.len() as u32,
        pbData: ent_bytes.as_mut_ptr(),
    };
    let mut out_blob = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };

    let ok = unsafe {
        CryptProtectData(
            &in_blob,
            std::ptr::null(),
            &ent_blob,
            null_mut(),
            null_mut(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        )
    };
    if ok == 0 || out_blob.pbData.is_null() {
        return Err("Windows DPAPI token encryption failed".to_string());
    }
    let slice = unsafe { std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize) };
    let encoded = STANDARD.encode(slice);
    unsafe {
        LocalFree(out_blob.pbData as _);
    }
    Ok(encoded)
}

#[cfg(not(windows))]
fn protect_token(plain: &str) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    Ok(STANDARD.encode(plain.as_bytes()))
}

#[cfg(windows)]
fn unprotect_token(b64: &str) -> Option<String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let raw = STANDARD.decode(b64).ok()?;
    dpapi_unprotect_with_entropy(&raw, b"GitHelm:github-token", 0)
}

#[cfg(not(windows))]
fn unprotect_token(b64: &str) -> Option<String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let raw = STANDARD.decode(b64).ok()?;
    String::from_utf8(raw).ok()
}

#[cfg(windows)]
fn dpapi_unprotect_git_it(blob: &[u8]) -> Option<String> {
    use windows_sys::Win32::Security::Cryptography::CRYPTPROTECT_LOCAL_MACHINE;
    dpapi_unprotect_with_entropy(blob, b"GitIt.Tray:github-token", CRYPTPROTECT_LOCAL_MACHINE)
}

#[cfg(not(windows))]
fn dpapi_unprotect_git_it(_blob: &[u8]) -> Option<String> {
    None
}

#[cfg(windows)]
fn dpapi_unprotect_with_entropy(blob: &[u8], entropy: &[u8], extra_flags: u32) -> Option<String> {
    use std::ptr::null_mut;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    if blob.is_empty() {
        return None;
    }
    let mut in_vec = blob.to_vec();
    let mut ent_vec = entropy.to_vec();
    let in_blob = CRYPT_INTEGER_BLOB {
        cbData: in_vec.len() as u32,
        pbData: in_vec.as_mut_ptr(),
    };
    let ent_blob = CRYPT_INTEGER_BLOB {
        cbData: ent_vec.len() as u32,
        pbData: ent_vec.as_mut_ptr(),
    };
    let mut out_blob = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };

    let ok = unsafe {
        CryptUnprotectData(
            &in_blob,
            null_mut(),
            &ent_blob,
            null_mut(),
            null_mut(),
            CRYPTPROTECT_UI_FORBIDDEN | extra_flags,
            &mut out_blob,
        )
    };
    if ok == 0 || out_blob.pbData.is_null() {
        return None;
    }
    let slice = unsafe { std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize) };
    let text = String::from_utf8(slice.to_vec()).ok();
    unsafe {
        LocalFree(out_blob.pbData as _);
    }
    text.filter(|s| !s.trim().is_empty())
}
