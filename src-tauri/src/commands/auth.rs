use crate::models::{
    AccountPublic, AppSettings, DeviceFlowStart, EngineTelemetry, LocalAuthDetection,
};
use crate::{ai, auth, blood_engine, AppState};
use tauri::State;

#[tauri::command]
pub async fn get_bootstrap_state(
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    state.refresh_gh_cli_token_if_needed().await;
    let active = state.active_login.lock().map_err(|e| e.to_string())?.clone();
    let accounts_pub = {
        let accs = state.accounts.lock().map_err(|e| e.to_string())?;
        auth::to_public_accounts(&active, &accs)
    };
    let settings = state.settings.lock().map_err(|e| e.to_string())?.clone();
    let local_auth = auth::detect_local_auth().await;
    let has_tok = state.active_token().is_some();
    let ai_providers = ai::detect_ai_providers(has_tok, !settings.ai_api_key.trim().is_empty()).await;
    let active_ai = ai_providers
        .iter()
        .find(|p| p.available)
        .map(|p| p.label.clone())
        .unwrap_or_else(|| "Standby".to_string());
    if let Ok(mut lbl) = state.active_ai_label.lock() {
        *lbl = active_ai;
    }

    Ok(serde_json::json!({
        "accounts": accounts_pub,
        "active_login": active,
        "settings": settings,
        "local_auth": local_auth,
        "ai_providers": ai_providers,
        "blood_available": blood_engine::is_blood_cdylib_loaded()
            || blood_engine::locate_blood_engine_binary().is_some(),
    }))
}

#[tauri::command]
pub async fn get_telemetry(state: State<'_, AppState>) -> Result<EngineTelemetry, String> {
    let (cache_entries, last_synced) = state.cache.stats();
    let search_ms = *state.last_search_ms.lock().map_err(|e| e.to_string())?;
    let scan_ms = *state.last_scan_ms.lock().map_err(|e| e.to_string())?;
    let active_ai = state
        .active_ai_label
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "Auto".to_string());
    let health = blood_engine::get_engine_health().await;
    let blood_ok = health.is_some()
        || blood_engine::is_blood_cdylib_loaded()
        || blood_engine::locate_blood_engine_binary().is_some();
    let blood_version = match health {
        Some(h) => blood_engine::format_engine_version_label(&h.engine),
        None if blood_ok => "Blood 0.0.29".to_string(),
        None => "Rust Fallback".to_string(),
    };

    Ok(EngineTelemetry {
        blood_available: blood_ok,
        blood_version,
        last_search_ms: search_ms,
        last_scan_ms: scan_ms,
        offline_cache_entries: cache_entries,
        offline_last_synced: last_synced,
        rate_limit: state.github.current_rate_limit(),
        active_ai_provider: active_ai,
    })
}

#[tauri::command]
pub async fn detect_local_credentials() -> Result<LocalAuthDetection, String> {
    Ok(auth::detect_local_auth().await)
}

#[tauri::command]
pub async fn connect_gh_cli(state: State<'_, AppState>) -> Result<Vec<AccountPublic>, String> {
    let (tok, _) = auth::probe_gh_cli_token()
        .await
        .ok_or_else(|| "GitHub CLI (`gh`) is not currently signed in on this computer.".to_string())?;
    let mut acc = auth::verify_token_user(&tok).await?;
    acc.auth_source = "gh_cli".to_string();
    state.upsert_account(acc)
}

#[tauri::command]
pub async fn connect_git_it_local(state: State<'_, AppState>) -> Result<Vec<AccountPublic>, String> {
    let (owner, repo, tok_opt) = auth::read_windows_git_it_config()
        .ok_or_else(|| "No local Git-It settings found in %APPDATA%\\GitIt.".to_string())?;
    let tok = tok_opt.ok_or_else(|| "Could not decrypt %APPDATA%\\GitIt\\token.bin.".to_string())?;
    let mut acc = auth::verify_token_user(&tok).await?;
    acc.auth_source = "git_it".to_string();

    if let Ok(mut s) = state.settings.lock() {
        if !owner.is_empty() {
            s.git_it_owner = owner;
        }
        if !repo.is_empty() {
            s.git_it_repo = repo;
        }
        let _ = auth::save_settings(&s);
    }

    state.upsert_account(acc)
}

#[tauri::command]
pub async fn login_with_pat(
    token: String,
    state: State<'_, AppState>,
) -> Result<Vec<AccountPublic>, String> {
    let acc = auth::verify_token_user(&token).await?;
    state.upsert_account(acc)
}

#[tauri::command]
pub async fn begin_oauth_device_flow(state: State<'_, AppState>) -> Result<DeviceFlowStart, String> {
    let cid = state
        .settings
        .lock()
        .map_err(|e| e.to_string())?
        .oauth_client_id
        .clone();
    auth::start_device_flow(&cid).await
}

#[tauri::command]
pub async fn complete_oauth_device_flow(
    device_code: String,
    state: State<'_, AppState>,
) -> Result<Option<Vec<AccountPublic>>, String> {
    let cid = state
        .settings
        .lock()
        .map_err(|e| e.to_string())?
        .oauth_client_id
        .clone();
    if let Some(acc) = auth::poll_device_flow(&cid, &device_code).await? {
        let updated = state.upsert_account(acc)?;
        Ok(Some(updated))
    } else {
        Ok(None)
    }
}

#[tauri::command]
pub async fn switch_active_account(
    login: String,
    state: State<'_, AppState>,
) -> Result<Vec<AccountPublic>, String> {
    let accounts = state.accounts.lock().map_err(|e| e.to_string())?;
    let mut active = state.active_login.lock().map_err(|e| e.to_string())?;
    if accounts.iter().any(|a| a.login == login) {
        *active = Some(login);
        auth::save_accounts(&active, &accounts)?;
    }
    Ok(auth::to_public_accounts(&active, &accounts))
}

#[tauri::command]
pub async fn logout_account(
    login: String,
    state: State<'_, AppState>,
) -> Result<Vec<AccountPublic>, String> {
    let mut accounts = state.accounts.lock().map_err(|e| e.to_string())?;
    let mut active = state.active_login.lock().map_err(|e| e.to_string())?;
    accounts.retain(|a| a.login != login);
    if active.as_deref() == Some(login.as_str()) {
        *active = accounts.first().map(|a| a.login.clone());
    }
    auth::save_accounts(&active, &accounts)?;
    Ok(auth::to_public_accounts(&active, &accounts))
}

#[tauri::command]
pub async fn update_settings(
    settings: AppSettings,
    state: State<'_, AppState>,
) -> Result<AppSettings, String> {
    auth::save_settings(&settings)?;
    if let Ok(mut g) = state.settings.lock() {
        *g = settings.clone();
    }
    Ok(settings)
}

#[tauri::command]
pub async fn get_widget_layout(state: State<'_, AppState>) -> Result<Option<String>, String> {
    Ok(state.cache.get_meta("widgets"))
}

#[tauri::command]
pub async fn save_widget_layout(
    layout_json: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _ = state.cache.put_meta("widgets", &layout_json);
    Ok(())
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct McpAgentStatus {
    pub id: String,
    pub label: String,
    pub config_path: String,
    pub registered: bool,
    pub binary_path: String,
}

fn mcp_config_path_for(target: &str) -> Result<std::path::PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "Could not determine home directory".to_string())?;
    match target {
        "claude" => Ok(home.join(".claude.json")),
        "codex" => Ok(home.join(".codex").join("config.toml")),
        "agy" => Ok(home.join(".gemini").join("antigravity").join("mcp_config.json")),
        _ => Err(format!("Unsupported MCP target '{target}'")),
    }
}

fn is_mcp_registered(target: &str, path: &std::path::Path) -> bool {
    let Ok(text) = std::fs::read_to_string(path) else {
        return false;
    };
    if target == "codex" {
        return text.contains("[mcp_servers.githelm]");
    }
    serde_json::from_str::<serde_json::Value>(&text)
        .ok()
        .and_then(|v| v.get("mcpServers")?.get("githelm").cloned())
        .is_some()
}

#[tauri::command]
pub async fn get_mcp_agent_status() -> Result<Vec<McpAgentStatus>, String> {
    let bin = blood_engine::locate_blood_engine_binary()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| "githelm-engine".to_string());
    let targets = [
        ("claude", "Claude Code"),
        ("codex", "OpenAI Codex"),
        ("agy", "Google Antigravity"),
    ];
    let mut out = Vec::new();
    for (id, label) in targets {
        let path = mcp_config_path_for(id)?;
        out.push(McpAgentStatus {
            id: id.to_string(),
            label: label.to_string(),
            config_path: path.to_string_lossy().to_string(),
            registered: is_mcp_registered(id, &path),
            binary_path: bin.clone(),
        });
    }
    Ok(out)
}

#[tauri::command]
pub async fn register_mcp_agent(target: String) -> Result<McpAgentStatus, String> {
    let path = mcp_config_path_for(&target)?;
    let bin = blood_engine::locate_blood_engine_binary()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| "githelm-engine".to_string());
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Failed creating config dir: {e}"))?;
    }

    if target == "codex" {
        let existing = std::fs::read_to_string(&path).unwrap_or_default();
        let escaped_bin = bin.replace('\\', "\\\\").replace('"', "\\\"");
        let block = format!(
            "\n[mcp_servers.githelm]\ncommand = \"{escaped_bin}\"\nargs = [\"mcp\"]\n"
        );
        let updated = if let Some(start) = existing.find("[mcp_servers.githelm]") {
            let after_header = start + "[mcp_servers.githelm]".len();
            let next_section = existing[after_header..]
                .find("\n[")
                .map(|rel| after_header + rel)
                .unwrap_or(existing.len());
            format!(
                "{}{}{}",
                existing[..start].trim_end(),
                block,
                existing[next_section..].trim_start_matches('\n')
            )
        } else {
            format!("{}{}", existing.trim_end(), block)
        };
        std::fs::write(&path, updated).map_err(|e| format!("Failed writing {}: {e}", path.display()))?;
    } else {
        let mut root: serde_json::Value = std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| serde_json::json!({}));
        if !root.is_object() {
            root = serde_json::json!({});
        }
        let servers = root
            .as_object_mut()
            .unwrap()
            .entry("mcpServers".to_string())
            .or_insert_with(|| serde_json::json!({}));
        if !servers.is_object() {
            *servers = serde_json::json!({});
        }
        servers.as_object_mut().unwrap().insert(
            "githelm".to_string(),
            serde_json::json!({
                "command": bin,
                "args": ["mcp"]
            }),
        );
        let formatted = serde_json::to_string_pretty(&root)
            .map_err(|e| format!("Failed serializing MCP config: {e}"))?;
        std::fs::write(&path, formatted)
            .map_err(|e| format!("Failed writing {}: {e}", path.display()))?;
    }

    let label = match target.as_str() {
        "claude" => "Claude Code".to_string(),
        "codex" => "OpenAI Codex".to_string(),
        "agy" => "Google Antigravity".to_string(),
        _ => target.clone(),
    };
    Ok(McpAgentStatus {
        id: target,
        label,
        config_path: path.to_string_lossy().to_string(),
        registered: true,
        binary_path: bin,
    })
}
