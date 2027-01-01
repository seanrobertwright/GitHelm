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
