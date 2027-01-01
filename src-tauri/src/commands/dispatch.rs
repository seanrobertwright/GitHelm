use crate::models::{AppSettings, GitItHit, SearchCandidate};
use crate::{blood_engine, commands, AppState};
use serde_json::{json, Value};
use tauri::{AppHandle, State};

fn arg_str(params: &Value, camel: &str, snake: &str) -> String {
    params
        .get(camel)
        .or_else(|| params.get(snake))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string()
}

fn arg_opt_str(params: &Value, camel: &str, snake: &str) -> Option<String> {
    params
        .get(camel)
        .or_else(|| params.get(snake))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

fn arg_u64(params: &Value, camel: &str, snake: &str, default: u64) -> u64 {
    params
        .get(camel)
        .or_else(|| params.get(snake))
        .and_then(|v| v.as_u64())
        .unwrap_or(default)
}

fn arg_opt_u64(params: &Value, camel: &str, snake: &str) -> Option<u64> {
    params
        .get(camel)
        .or_else(|| params.get(snake))
        .and_then(|v| v.as_u64())
}

fn arg_opt_bool(params: &Value, camel: &str, snake: &str) -> Option<bool> {
    params
        .get(camel)
        .or_else(|| params.get(snake))
        .and_then(|v| v.as_bool())
}

/// Unified JSON-RPC 2.0 command bridge (`blood_dispatch`) routing frontend RPC calls
/// directly to Blood's `pkg/jsonrpc` router or state-hydrated Blood handlers.
#[tauri::command]
pub async fn blood_dispatch(
    method: String,
    params: Option<Value>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let p = params.unwrap_or_else(|| json!({}));

    if let Some(raw_method) = method.strip_prefix("blood:") {
        return blood_engine::dispatch_jsonrpc_with_blood(raw_method, &p).await;
    }

    match method.as_str() {
        "blood_highlight_code" => {
            commands::engine_ai::blood_highlight_code(
                arg_str(&p, "code", "code"),
                arg_opt_str(&p, "filename", "filename"),
                arg_opt_str(&p, "lang", "lang"),
            )
            .await
        }
        "blood_render_side_by_side_diff" => {
            commands::engine_ai::blood_render_side_by_side_diff(
                arg_str(&p, "patch", "patch"),
                arg_opt_str(&p, "filename", "filename"),
            )
            .await
        }
        "blood_parse_conflict_blocks" => {
            commands::engine_ai::blood_parse_conflict_blocks(arg_str(&p, "text", "text")).await
        }
        "blood_render_markdown" => {
            commands::engine_ai::blood_render_markdown(
                arg_str(&p, "content", "content"),
                arg_opt_str(&p, "owner", "owner"),
                arg_opt_str(&p, "repo", "repo"),
                arg_opt_str(&p, "branch", "branch"),
                arg_opt_str(&p, "filePath", "file_path"),
            )
            .await
        }
        "blood_tokenize_ansi_log" => {
            commands::engine_ai::blood_tokenize_ansi_log(arg_str(&p, "rawLog", "raw_log")).await
        }
        "blood_fuzzy_search" => {
            let items: Vec<SearchCandidate> = p
                .get("items")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or_default();
            let res = commands::engine_ai::blood_fuzzy_search(
                arg_str(&p, "query", "query"),
                arg_u64(&p, "limit", "limit", 20),
                items,
                state,
            )
            .await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "blood_palette_sync" => {
            let items: Vec<SearchCandidate> = p
                .get("items")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or_default();
            let n = commands::engine_ai::blood_palette_sync(items, state).await?;
            Ok(json!(n))
        }
        "blood_palette_query" => {
            let res = commands::engine_ai::blood_palette_query(
                arg_str(&p, "query", "query"),
                arg_u64(&p, "limit", "limit", 20),
                state,
            )
            .await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "blood_local_code_search" => {
            let res = commands::engine_ai::blood_local_code_search(
                arg_str(&p, "query", "query"),
                arg_opt_str(&p, "repoPath", "repo_path"),
                arg_opt_bool(&p, "caseSensitive", "case_sensitive"),
                arg_opt_u64(&p, "limit", "limit"),
                state,
            )
            .await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "blood_symbol_search" => {
            let res = commands::engine_ai::blood_symbol_search(
                arg_str(&p, "query", "query"),
                arg_opt_str(&p, "repoPath", "repo_path"),
                arg_opt_u64(&p, "limit", "limit"),
                state,
            )
            .await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "list_ai_providers" => {
            let res = commands::engine_ai::list_ai_providers(state).await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "ask_githelm_ai" => {
            commands::engine_ai::ask_githelm_ai(arg_str(&p, "prompt", "prompt"), state).await
        }
        "diagnose_ci_failure" => {
            let failed_steps: Vec<String> = p
                .get("failedSteps")
                .or_else(|| p.get("failed_steps"))
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or_default();
            commands::engine_ai::diagnose_ci_failure(
                arg_str(&p, "owner", "owner"),
                arg_str(&p, "repo", "repo"),
                arg_str(&p, "workflowName", "workflow_name"),
                arg_str(&p, "branch", "branch"),
                arg_str(&p, "jobName", "job_name"),
                failed_steps,
                arg_str(&p, "logExcerpt", "log_excerpt"),
                state,
            )
            .await
        }
        "get_widget_layout" => {
            let res = commands::auth::get_widget_layout(state).await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "save_widget_layout" => {
            commands::auth::save_widget_layout(
                arg_str(&p, "layoutJson", "layout_json"),
                state,
            )
            .await?;
            Ok(Value::Null)
        }
        "get_bootstrap_state" => commands::auth::get_bootstrap_state(state).await,
        "get_telemetry" => {
            let res = commands::auth::get_telemetry(state).await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "detect_local_credentials" => {
            let res = commands::auth::detect_local_credentials().await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "update_settings" => {
            let settings: AppSettings = p
                .get("settings")
                .ok_or_else(|| "missing settings param".to_string())
                .and_then(|v| serde_json::from_value(v.clone()).map_err(|e| e.to_string()))?;
            let res = commands::auth::update_settings(settings, state).await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "get_git_it_hits" => {
            let res = commands::git_it::get_git_it_hits(state).await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "save_git_it_hit" => {
            let hit: GitItHit = p
                .get("hit")
                .ok_or_else(|| "missing hit param".to_string())
                .and_then(|v| serde_json::from_value(v.clone()).map_err(|e| e.to_string()))?;
            let res = commands::git_it::save_git_it_hit(hit, state).await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "delete_git_it_hit" => {
            let res = commands::git_it::delete_git_it_hit(
                arg_str(&p, "fullName", "full_name"),
                state,
            )
            .await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "check_for_updates" => {
            let res = commands::engine_ai::check_for_updates(app, state).await?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        other => blood_engine::dispatch_jsonrpc_with_blood(other, &p).await,
    }
}
