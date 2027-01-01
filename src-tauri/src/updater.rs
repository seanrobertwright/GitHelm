use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const RELEASES_PAGE_URL: &str = "https://github.com/seanrobertwright/GitHelm/releases";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub release_notes: String,
    pub in_app_updater_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateProgressEvent {
    pub status: String, // "checking" | "downloading" | "installing" | "restarting" | "error"
    pub downloaded: u64,
    pub total: Option<u64>,
    pub percent: Option<u8>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallUpdateResult {
    pub installed: bool,
    pub version: Option<String>,
    pub fallback_url: Option<String>,
    pub message: String,
}

pub fn is_in_app_updater_configured(pubkey: Option<&str>) -> bool {
    pubkey
        .map(|k| !k.trim().is_empty())
        .unwrap_or(false)
}

pub fn compute_download_percent(downloaded: u64, total: Option<u64>) -> Option<u8> {
    let total_bytes = total.filter(|&t| t > 0)?;
    let pct = ((downloaded as f64 / total_bytes as f64) * 100.0).round();
    Some(pct.clamp(0.0, 100.0) as u8)
}

pub fn parse_semver_tuple(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    let core = trimmed.split(['-', '+']).next()?;
    let parts: Vec<&str> = core.split('.').collect();
    if parts.len() < 3 {
        return None;
    }
    Some((
        parts[0].parse().ok()?,
        parts[1].parse().ok()?,
        parts[2].parse().ok()?,
    ))
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver_tuple(current), parse_semver_tuple(latest)) {
        (Some(c), Some(l)) => l > c,
        _ => false,
    }
}

fn configured_pubkey(app: &AppHandle) -> Option<String> {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|v| v.get("pubkey"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

pub async fn check_latest_release(
    token: Option<&str>,
    in_app_ready: bool,
) -> Result<UpdateCheckResult, String> {
    if let Some(res) =
        crate::blood_engine::check_latest_release_with_blood(CURRENT_VERSION, token, in_app_ready)
            .await
    {
        return res;
    }
    let client = Client::builder()
        .user_agent(format!("GitHelm/{CURRENT_VERSION}"))
        .build()
        .map_err(|e| e.to_string())?;

    let mut req = client
        .get("https://api.github.com/repos/seanrobertwright/GitHelm/releases/latest")
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");

    if let Some(tok) = token {
        if !tok.trim().is_empty() {
            req = req.bearer_auth(tok.trim());
        }
    }

    let res = req.send().await.map_err(|e| e.to_string())?;
    if res.status().as_u16() == 404 {
        return Ok(UpdateCheckResult {
            current_version: CURRENT_VERSION.to_string(),
            latest_version: CURRENT_VERSION.to_string(),
            update_available: false,
            release_url: RELEASES_PAGE_URL.to_string(),
            release_notes: "You are running the latest build (no public release tagged yet)."
                .to_string(),
            in_app_updater_ready: in_app_ready,
        });
    }
    if !res.status().is_success() {
        return Err(format!("Release check returned HTTP {}", res.status()));
    }

    let body: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
    let latest_tag = body["tag_name"]
        .as_str()
        .unwrap_or(CURRENT_VERSION)
        .to_string();
    let release_url = body["html_url"]
        .as_str()
        .unwrap_or(RELEASES_PAGE_URL)
        .to_string();
    let release_notes = body["body"].as_str().unwrap_or("").to_string();

    let update_available =
        crate::blood_engine::is_newer_semver_with_blood(CURRENT_VERSION, &latest_tag)
            .await
            .unwrap_or_else(|| is_newer_version(CURRENT_VERSION, &latest_tag));

    Ok(UpdateCheckResult {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: latest_tag.trim_start_matches(['v', 'V']).to_string(),
        update_available,
        release_url,
        release_notes,
        in_app_updater_ready: in_app_ready,
    })
}

pub fn app_has_updater_pubkey(app: &AppHandle) -> bool {
    let key = configured_pubkey(app);
    is_in_app_updater_configured(key.as_deref())
}

pub async fn install_in_app_update(app: &AppHandle) -> Result<InstallUpdateResult, String> {
    if !app_has_updater_pubkey(app) {
        return Ok(InstallUpdateResult {
            installed: false,
            version: None,
            fallback_url: Some(format!("{RELEASES_PAGE_URL}/latest")),
            message: "In-app signed updates are not enabled on this build yet (signing pubkey not configured). Opening GitHub Releases instead.".to_string(),
        });
    }

    let _ = app.emit(
        "githelm://update-progress",
        UpdateProgressEvent {
            status: "checking".to_string(),
            downloaded: 0,
            total: None,
            percent: None,
            message: "Checking signed update manifest…".to_string(),
        },
    );

    let updater = app
        .updater()
        .map_err(|e| format!("Failed to initialize updater: {e}"))?;

    let maybe_update = match updater.check().await {
        Ok(u) => u,
        Err(e) => {
            let _ = app.emit(
                "githelm://update-progress",
                UpdateProgressEvent {
                    status: "error".to_string(),
                    downloaded: 0,
                    total: None,
                    percent: None,
                    message: format!("Signed manifest unavailable: {e}"),
                },
            );
            return Ok(InstallUpdateResult {
                installed: false,
                version: None,
                fallback_url: Some(format!("{RELEASES_PAGE_URL}/latest")),
                message: format!(
                    "Could not fetch signed update manifest ({e}). Download the installer from GitHub Releases."
                ),
            });
        }
    };

    let Some(update) = maybe_update else {
        return Ok(InstallUpdateResult {
            installed: false,
            version: Some(CURRENT_VERSION.to_string()),
            fallback_url: None,
            message: format!("GitHelm v{CURRENT_VERSION} is already up to date."),
        });
    };

    let target_version = update.version.clone();
    let downloaded_acc = Arc::new(AtomicU64::new(0));
    let app_chunk = app.clone();
    let acc_chunk = Arc::clone(&downloaded_acc);
    let version_chunk = target_version.clone();

    let app_done = app.clone();
    let version_done = target_version.clone();

    update
        .download_and_install(
            move |chunk_len, content_length| {
                let total_dl = acc_chunk.fetch_add(chunk_len as u64, Ordering::Relaxed)
                    + chunk_len as u64;
                let pct = compute_download_percent(total_dl, content_length);
                let _ = app_chunk.emit(
                    "githelm://update-progress",
                    UpdateProgressEvent {
                        status: "downloading".to_string(),
                        downloaded: total_dl,
                        total: content_length,
                        percent: pct,
                        message: match pct {
                            Some(p) => format!("Downloading GitHelm v{version_chunk} ({p}%)…"),
                            None => format!("Downloading GitHelm v{version_chunk}…"),
                        },
                    },
                );
            },
            move || {
                let _ = app_done.emit(
                    "githelm://update-progress",
                    UpdateProgressEvent {
                        status: "installing".to_string(),
                        downloaded: 0,
                        total: None,
                        percent: Some(100),
                        message: format!("Installing GitHelm v{version_done}…"),
                    },
                );
            },
        )
        .await
        .map_err(|e| format!("Update installation failed: {e}"))?;

    let _ = app.emit(
        "githelm://update-progress",
        UpdateProgressEvent {
            status: "restarting".to_string(),
            downloaded: 0,
            total: None,
            percent: Some(100),
            message: format!("Installed v{target_version} — restarting GitHelm…"),
        },
    );

    app.restart();
}
