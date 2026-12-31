use crate::models::LocalRepoStatus;
use crate::{local_git, AppState};
use tauri::State;

#[tauri::command]
pub async fn scan_local_workspace(
    state: State<'_, AppState>,
) -> Result<Vec<LocalRepoStatus>, String> {
    let roots = state
        .settings
        .lock()
        .map_err(|e| e.to_string())?
        .workspace_roots
        .clone();
    let (repos, scan_ms, _) = local_git::scan_local_repositories(&roots).await;
    if let Ok(mut g) = state.last_scan_ms.lock() {
        *g = scan_ms;
    }
    Ok(repos)
}

#[tauri::command]
pub async fn get_local_repo_diff(
    repo_path: String,
    file_path: Option<String>,
) -> Result<String, String> {
    local_git::get_local_diff(&repo_path, file_path.as_deref()).await
}

#[tauri::command]
pub async fn local_save_snapshot(repo_path: String, summary: String) -> Result<String, String> {
    local_git::save_snapshot(&repo_path, &summary).await
}

#[tauri::command]
pub async fn local_sync_github(repo_path: String) -> Result<String, String> {
    local_git::sync_with_github(&repo_path).await
}

#[tauri::command]
pub async fn local_undo_last_save(repo_path: String) -> Result<String, String> {
    local_git::undo_last_save(&repo_path).await
}

#[tauri::command]
pub async fn local_create_branch(
    repo_path: String,
    branch_name: String,
) -> Result<String, String> {
    local_git::create_safe_branch(&repo_path, &branch_name).await
}

#[tauri::command]
pub async fn local_list_branches(repo_path: String) -> Result<Vec<String>, String> {
    local_git::list_branches(&repo_path).await
}

#[tauri::command]
pub async fn local_switch_branch(
    repo_path: String,
    branch_name: String,
) -> Result<String, String> {
    local_git::switch_branch(&repo_path, &branch_name).await
}

#[tauri::command]
pub async fn local_discard_file(
    repo_path: String,
    file_path: String,
) -> Result<String, String> {
    local_git::discard_file_changes(&repo_path, &file_path).await
}

#[tauri::command]
pub async fn local_clone_repo(clone_url: String, parent_dir: String) -> Result<String, String> {
    local_git::clone_repository(&clone_url, &parent_dir).await
}

#[tauri::command]
pub async fn local_open_in_tool(repo_path: String, tool: String) -> Result<(), String> {
    local_git::open_in_external_tool(&repo_path, &tool).await
}
