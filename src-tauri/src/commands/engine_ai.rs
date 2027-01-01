use crate::models::{
    AiProviderStatus, LocalCodeSearchResponse, LocalSymbolSearchResponse, SearchCandidate,
    SearchResponse,
};
use crate::{ai, blood_engine, updater, AppState};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_notification::NotificationExt;

#[tauri::command]
pub async fn blood_fuzzy_search(
    query: String,
    limit: u64,
    items: Vec<SearchCandidate>,
    state: State<'_, AppState>,
) -> Result<SearchResponse, String> {
    let (res, ms) = blood_engine::run_fuzzy_search(&query, limit, &items).await;
    if let Ok(mut g) = state.last_search_ms.lock() {
        *g = ms;
    }
    Ok(res)
}

#[tauri::command]
pub async fn blood_palette_sync(
    items: Vec<SearchCandidate>,
    state: State<'_, AppState>,
) -> Result<u64, String> {
    let db_path = state.cache.db_path_str();
    let session_id = state.cache.session_id();
    blood_engine::palette_sync_with_blood(&db_path, session_id, &items).await
}

#[tauri::command]
pub async fn blood_palette_query(
    query: String,
    limit: u64,
    state: State<'_, AppState>,
) -> Result<SearchResponse, String> {
    let db_path = state.cache.db_path_str();
    let session_id = state.cache.session_id();
    if let Some((res, ms)) =
        blood_engine::palette_query_with_blood(&db_path, session_id, &query, limit).await
    {
        if let Ok(mut g) = state.last_search_ms.lock() {
            *g = ms;
        }
        return Ok(res);
    }
    Ok(SearchResponse {
        ok: true,
        engine: "rust-fallback".to_string(),
        total_scanned: 0,
        matches: Vec::new(),
        elapsed_ms: 0.0,
    })
}

#[tauri::command]
pub async fn blood_local_code_search(
    query: String,
    repo_path: Option<String>,
    case_sensitive: Option<bool>,
    limit: Option<u64>,
    state: State<'_, AppState>,
) -> Result<LocalCodeSearchResponse, String> {
    let roots = if let Some(rp) = repo_path.filter(|s| !s.trim().is_empty()) {
        vec![rp]
    } else {
        state
            .settings
            .lock()
            .map_err(|e| e.to_string())?
            .workspace_roots
            .clone()
    };
    let (res, ms) = blood_engine::run_local_code_search(
        &query,
        &roots,
        case_sensitive.unwrap_or(false),
        limit.unwrap_or(50),
    )
    .await;
    if let Ok(mut g) = state.last_search_ms.lock() {
        *g = ms;
    }
    Ok(res)
}

#[tauri::command]
pub async fn blood_symbol_search(
    query: String,
    repo_path: Option<String>,
    limit: Option<u64>,
    state: State<'_, AppState>,
) -> Result<LocalSymbolSearchResponse, String> {
    let roots = if let Some(rp) = repo_path.filter(|s| !s.trim().is_empty()) {
        vec![rp]
    } else {
        state
            .settings
            .lock()
            .map_err(|e| e.to_string())?
            .workspace_roots
            .clone()
    };
    let (res, ms) =
        blood_engine::run_symbol_search(&query, &roots, limit.unwrap_or(40)).await;
    if let Ok(mut g) = state.last_search_ms.lock() {
        *g = ms;
    }
    Ok(res)
}

#[tauri::command]
pub async fn blood_highlight_code(
    code: String,
    filename: Option<String>,
    lang: Option<String>,
) -> Result<serde_json::Value, String> {
    blood_engine::highlight_code_with_blood(
        &code,
        filename.as_deref().unwrap_or(""),
        lang.as_deref().unwrap_or(""),
    )
    .await
}

#[tauri::command]
pub async fn blood_render_side_by_side_diff(
    patch: String,
    filename: Option<String>,
) -> Result<serde_json::Value, String> {
    blood_engine::render_side_by_side_diff_with_blood(&patch, filename.as_deref().unwrap_or(""))
        .await
}

#[tauri::command]
pub async fn blood_parse_conflict_blocks(text: String) -> Result<serde_json::Value, String> {
    blood_engine::parse_conflict_blocks_with_blood(&text).await
}

#[tauri::command]
pub async fn blood_render_markdown(
    content: String,
    owner: Option<String>,
    repo: Option<String>,
    branch: Option<String>,
    file_path: Option<String>,
) -> Result<serde_json::Value, String> {
    blood_engine::render_markdown_with_blood(
        &content,
        owner.as_deref().unwrap_or(""),
        repo.as_deref().unwrap_or(""),
        branch.as_deref().unwrap_or("HEAD"),
        file_path.as_deref().unwrap_or(""),
    )
    .await
}

#[tauri::command]
pub async fn blood_tokenize_ansi_log(raw_log: String) -> Result<serde_json::Value, String> {
    blood_engine::tokenize_ansi_log_with_blood(&raw_log).await
}

#[tauri::command]
pub async fn list_ai_providers(state: State<'_, AppState>) -> Result<Vec<AiProviderStatus>, String> {
    let has_tok = state.active_token().is_some();
    let has_key = !state
        .settings
        .lock()
        .map_err(|e| e.to_string())?
        .ai_api_key
        .trim()
        .is_empty();
    Ok(ai::detect_ai_providers(has_tok, has_key).await)
}

#[tauri::command]
pub async fn ask_githelm_ai(
    prompt: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let (preferred, custom_key) = {
        let s = state.settings.lock().map_err(|e| e.to_string())?;
        (s.preferred_ai_provider.clone(), s.ai_api_key.clone())
    };
    let tok = state.active_token();
    let (answer, provider_label) =
        ai::run_plain_english_ai(&preferred, &prompt, tok.as_deref(), &custom_key).await?;
    if let Ok(mut lbl) = state.active_ai_label.lock() {
        *lbl = provider_label.clone();
    }
    Ok(serde_json::json!({
        "answer": answer,
        "provider": provider_label,
    }))
}

#[tauri::command]
pub async fn diagnose_ci_failure(
    owner: String,
    repo: String,
    workflow_name: String,
    branch: String,
    job_name: String,
    failed_steps: Vec<String>,
    log_excerpt: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let (preferred, custom_key) = {
        let s = state.settings.lock().map_err(|e| e.to_string())?;
        (s.preferred_ai_provider.clone(), s.ai_api_key.clone())
    };
    let tok = state.active_token();
    let clipped_log: String = log_excerpt.chars().take(6000).collect();
    let steps_block = if failed_steps.is_empty() {
        "None reported".to_string()
    } else {
        failed_steps.join("\n")
    };
    let prompt = format!(
        "Diagnose this failed GitHub Actions CI job in {owner}/{repo}.\n\
Workflow: {workflow_name}\n\
Branch: {branch}\n\
Job: {job_name}\n\
Failed steps:\n{steps_block}\n\n\
Return:\n\
1. **Root Cause** (1-2 sentences citing the exact failing error/file/command from the log)\n\
2. **Exact Fix** (concrete code/config/command change)\n\
3. **Verify Locally** (single command to confirm the fix)\n\n\
Failing log excerpt:\n```\n{clipped_log}\n```"
    );
    let (answer, provider_label) =
        ai::run_plain_english_ai(&preferred, &prompt, tok.as_deref(), &custom_key).await?;
    if let Ok(mut lbl) = state.active_ai_label.lock() {
        *lbl = provider_label.clone();
    }
    Ok(serde_json::json!({
        "answer": answer,
        "provider": provider_label,
    }))
}

#[tauri::command]
pub async fn send_desktop_toast(
    title: String,
    body: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let enabled = state
        .settings
        .lock()
        .map(|s| s.desktop_notifications)
        .unwrap_or(true);
    if !enabled {
        return Ok(());
    }
    let _ = app.notification().builder().title(title).body(body).show();
    Ok(())
}

#[tauri::command]
pub async fn check_for_updates(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<updater::UpdateCheckResult, String> {
    let tok = state.active_token();
    let in_app_ready = updater::app_has_updater_pubkey(&app);
    updater::check_latest_release(tok.as_deref(), in_app_ready).await
}

#[tauri::command]
pub async fn install_app_update(app: AppHandle) -> Result<updater::InstallUpdateResult, String> {
    updater::install_in_app_update(&app).await
}

#[tauri::command]
pub async fn open_repo_from_tray(full_name: String, app: AppHandle) -> Result<(), String> {
    if let Some(popup) = app.get_webview_window("tray-popup") {
        let _ = popup.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.set_focus();
        let _ = main.emit("githelm://open-repo", full_name);
    }
    Ok(())
}

#[tauri::command]
pub async fn hide_tray_popup(app: AppHandle) -> Result<(), String> {
    if let Some(popup) = app.get_webview_window("tray-popup") {
        let _ = popup.hide();
    }
    Ok(())
}

#[tauri::command]
pub async fn open_main_from_tray(room: Option<String>, app: AppHandle) -> Result<(), String> {
    if let Some(popup) = app.get_webview_window("tray-popup") {
        let _ = popup.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.set_focus();
        if let Some(r) = room {
            let _ = main.emit("githelm://navigate", r);
        }
    }
    Ok(())
}
