use reqwest::Client;
use serde::{Deserialize, Serialize};

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub release_notes: String,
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

pub async fn check_latest_release(token: Option<&str>) -> Result<UpdateCheckResult, String> {
    let client = Client::builder()
        .user_agent("GitHelm/0.1.0")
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
            release_url: "https://github.com/seanrobertwright/GitHelm/releases".to_string(),
            release_notes: "You are running the latest build (no public release tagged yet).".to_string(),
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
        .unwrap_or("https://github.com/seanrobertwright/GitHelm/releases")
        .to_string();
    let release_notes = body["body"].as_str().unwrap_or("").to_string();

    Ok(UpdateCheckResult {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: latest_tag.trim_start_matches(['v', 'V']).to_string(),
        update_available: is_newer_version(CURRENT_VERSION, &latest_tag),
        release_url,
        release_notes,
    })
}
