use crate::models::{
    BatchRepoOpResult, LocalCommitItem, LocalFileHunksResponse, LocalRebaseState, LocalRemoteItem,
    LocalRepoStatus, LocalStashEntry, LocalTagItem, LocalWorktreeItem, RebasePlanEntry,
};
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

#[tauri::command]
pub async fn local_stage_file(repo_path: String, file_path: String) -> Result<String, String> {
    local_git::stage_file(&repo_path, &file_path).await
}

#[tauri::command]
pub async fn local_unstage_file(repo_path: String, file_path: String) -> Result<String, String> {
    local_git::unstage_file(&repo_path, &file_path).await
}

#[tauri::command]
pub async fn local_stage_all(repo_path: String) -> Result<String, String> {
    local_git::stage_all(&repo_path).await
}

#[tauri::command]
pub async fn local_unstage_all(repo_path: String) -> Result<String, String> {
    local_git::unstage_all(&repo_path).await
}

#[tauri::command]
pub async fn local_commit_staged(
    repo_path: String,
    summary: String,
    amend: bool,
) -> Result<String, String> {
    local_git::commit_staged(&repo_path, &summary, amend).await
}

#[tauri::command]
pub async fn local_list_stashes(repo_path: String) -> Result<Vec<LocalStashEntry>, String> {
    local_git::list_stashes(&repo_path).await
}

#[tauri::command]
pub async fn local_create_stash(
    repo_path: String,
    message: String,
    include_untracked: bool,
) -> Result<String, String> {
    local_git::create_stash(&repo_path, &message, include_untracked).await
}

#[tauri::command]
pub async fn local_apply_stash(repo_path: String, stash_ref: String) -> Result<String, String> {
    local_git::apply_stash(&repo_path, &stash_ref).await
}

#[tauri::command]
pub async fn local_pop_stash(repo_path: String, stash_ref: String) -> Result<String, String> {
    local_git::pop_stash(&repo_path, &stash_ref).await
}

#[tauri::command]
pub async fn local_drop_stash(repo_path: String, stash_ref: String) -> Result<String, String> {
    local_git::drop_stash(&repo_path, &stash_ref).await
}

#[tauri::command]
pub async fn local_list_commits(
    repo_path: String,
    limit: Option<u64>,
) -> Result<Vec<LocalCommitItem>, String> {
    local_git::list_local_commits(&repo_path, limit.unwrap_or(40)).await
}

#[tauri::command]
pub async fn local_get_commit_diff(repo_path: String, sha: String) -> Result<String, String> {
    local_git::get_local_commit_diff(&repo_path, &sha).await
}

#[tauri::command]
pub async fn local_cherry_pick(repo_path: String, sha: String) -> Result<String, String> {
    local_git::cherry_pick_commit(&repo_path, &sha).await
}

#[tauri::command]
pub async fn local_resolve_conflict(
    repo_path: String,
    file_path: String,
    strategy: String,
) -> Result<String, String> {
    local_git::resolve_conflict(&repo_path, &file_path, &strategy).await
}

#[tauri::command]
pub async fn local_list_tags(repo_path: String) -> Result<Vec<LocalTagItem>, String> {
    local_git::list_local_tags(&repo_path).await
}

#[tauri::command]
pub async fn local_create_tag(
    repo_path: String,
    tag_name: String,
    message: Option<String>,
) -> Result<String, String> {
    local_git::create_local_tag(&repo_path, &tag_name, message.as_deref()).await
}

#[tauri::command]
pub async fn local_push_tag(repo_path: String, tag_name: String) -> Result<String, String> {
    local_git::push_local_tag(&repo_path, &tag_name).await
}

#[tauri::command]
pub async fn local_delete_tag(repo_path: String, tag_name: String) -> Result<String, String> {
    local_git::delete_local_tag(&repo_path, &tag_name).await
}

#[tauri::command]
pub async fn local_list_worktrees(repo_path: String) -> Result<Vec<LocalWorktreeItem>, String> {
    local_git::list_worktrees(&repo_path).await
}

#[tauri::command]
pub async fn local_add_worktree(
    repo_path: String,
    target_path: String,
    branch: String,
    create_branch: bool,
) -> Result<String, String> {
    local_git::add_worktree(&repo_path, &target_path, &branch, create_branch).await
}

#[tauri::command]
pub async fn local_remove_worktree(
    repo_path: String,
    worktree_path: String,
    force: bool,
) -> Result<String, String> {
    local_git::remove_worktree(&repo_path, &worktree_path, force).await
}

#[tauri::command]
pub async fn local_prune_worktrees(repo_path: String) -> Result<String, String> {
    local_git::prune_worktrees(&repo_path).await
}

#[tauri::command]
pub async fn local_list_remotes(repo_path: String) -> Result<Vec<LocalRemoteItem>, String> {
    local_git::list_remotes(&repo_path).await
}

#[tauri::command]
pub async fn local_add_remote(
    repo_path: String,
    name: String,
    url: String,
) -> Result<String, String> {
    local_git::add_remote(&repo_path, &name, &url).await
}

#[tauri::command]
pub async fn local_remove_remote(repo_path: String, name: String) -> Result<String, String> {
    local_git::remove_remote(&repo_path, &name).await
}

#[tauri::command]
pub async fn local_fetch_all(repo_path: String) -> Result<String, String> {
    local_git::fetch_all_remotes(&repo_path).await
}

#[tauri::command]
pub async fn local_pull_strategy(
    repo_path: String,
    remote: String,
    rebase: bool,
) -> Result<String, String> {
    local_git::pull_with_strategy(&repo_path, &remote, rebase).await
}

#[tauri::command]
pub async fn local_get_file_hunks(
    repo_path: String,
    file_path: String,
) -> Result<LocalFileHunksResponse, String> {
    local_git::get_local_file_hunks(&repo_path, &file_path).await
}

#[tauri::command]
pub async fn local_apply_hunk(
    repo_path: String,
    patch: String,
    mode: String,
) -> Result<String, String> {
    local_git::apply_local_hunk(&repo_path, &patch, &mode).await
}

#[tauri::command]
pub async fn local_get_rebase_state(
    repo_path: String,
    limit: Option<usize>,
) -> Result<LocalRebaseState, String> {
    local_git::get_rebase_state(&repo_path, limit).await
}

#[tauri::command]
pub async fn local_start_interactive_rebase(
    repo_path: String,
    base_commit: Option<String>,
    entries: Vec<RebasePlanEntry>,
) -> Result<String, String> {
    local_git::start_interactive_rebase(&repo_path, base_commit.as_deref(), &entries).await
}

#[tauri::command]
pub async fn local_continue_rebase(repo_path: String) -> Result<String, String> {
    local_git::continue_rebase(&repo_path).await
}

#[tauri::command]
pub async fn local_abort_rebase(repo_path: String) -> Result<String, String> {
    local_git::abort_rebase(&repo_path).await
}

#[tauri::command]
pub async fn local_skip_rebase(repo_path: String) -> Result<String, String> {
    local_git::skip_rebase(&repo_path).await
}

#[tauri::command]
pub async fn local_batch_fetch(repo_paths: Vec<String>) -> Result<Vec<BatchRepoOpResult>, String> {
    Ok(local_git::batch_fetch_repos(&repo_paths).await)
}
