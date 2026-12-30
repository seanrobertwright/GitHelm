pub mod ai;
pub mod auth;
pub mod blood_engine;
pub mod cache;
pub mod git_it;
pub mod github;
pub mod local_git;
pub mod models;
pub mod updater;

use crate::cache::OfflineCache;
use crate::github::GitHubApi;
use crate::models::{
    Account, AccountPublic, AiProviderStatus, AppSettings, CloudFileContent, CodeSearchHit,
    CommentItem, CommitDetail, CommitSummary, DeviceFlowStart, DiscussionComment, DiscussionItem,
    DiscussionsBundle, EngineTelemetry, FileEntry, GistItem, GitItDocument, GitItHit, IssueItem,
    LabelInfo, LocalAuthDetection, LocalRepoStatus, MilestoneInfo, NotificationItem, ReleaseItem,
    RepoInsightsBundle, RepoRefItem, RepoSocialState, RepoSummary, SearchCandidate, SearchResponse,
    UserProfileBundle, WikiPage, WorkflowJobItem, WorkflowRunItem,
};
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_notification::NotificationExt;

pub struct AppState {
    pub active_login: Mutex<Option<String>>,
    pub accounts: Mutex<Vec<Account>>,
    pub settings: Mutex<AppSettings>,
    pub github: GitHubApi,
    pub cache: OfflineCache,
    pub last_search_ms: Mutex<f64>,
    pub last_scan_ms: Mutex<f64>,
    pub active_ai_label: Mutex<String>,
}

impl AppState {
    pub fn new() -> Self {
        let settings = auth::load_settings();
        let (active_login, accounts) = auth::load_accounts();
        Self {
            active_login: Mutex::new(active_login),
            accounts: Mutex::new(accounts),
            settings: Mutex::new(settings),
            github: GitHubApi::new(),
            cache: OfflineCache::load_default(),
            last_search_ms: Mutex::new(0.0),
            last_scan_ms: Mutex::new(0.0),
            active_ai_label: Mutex::new("Auto".to_string()),
        }
    }

    pub fn active_token(&self) -> Option<String> {
        let login = self.active_login.lock().ok()?.clone()?;
        let accounts = self.accounts.lock().ok()?;
        accounts
            .iter()
            .find(|a| a.login == login)
            .map(|a| a.token.clone())
    }

    pub fn active_account(&self) -> Option<Account> {
        let login = self.active_login.lock().ok()?.clone()?;
        let accounts = self.accounts.lock().ok()?;
        accounts.iter().find(|a| a.login == login).cloned()
    }

    pub fn upsert_account(&self, acc: Account) -> Result<Vec<AccountPublic>, String> {
        let mut accounts = self.accounts.lock().map_err(|e| e.to_string())?;
        let mut active = self.active_login.lock().map_err(|e| e.to_string())?;

        if let Some(existing) = accounts.iter_mut().find(|a| a.login == acc.login) {
            *existing = acc.clone();
        } else {
            accounts.push(acc.clone());
        }
        *active = Some(acc.login.clone());

        if let Ok(mut s) = self.settings.lock() {
            if s.git_it_owner.is_empty() {
                s.git_it_owner = acc.login;
                let _ = auth::save_settings(&s);
            }
        }

        auth::save_accounts(&active, &accounts)?;
        Ok(auth::to_public_accounts(&active, &accounts))
    }

    async fn refresh_gh_cli_token_if_needed(&self) {
        let needs_refresh = {
            let active = self.active_login.lock().ok().and_then(|g| g.clone());
            let accs = match self.accounts.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            accs.iter().any(|a| {
                a.auth_source == "gh_cli"
                    && (active.as_deref() == Some(a.login.as_str()) || active.is_none())
            })
        };
        if !needs_refresh {
            return;
        }
        if let Some((fresh_tok, login_hint)) = auth::probe_gh_cli_token().await {
            let mut changed = false;
            let (active_snapshot, accounts_snapshot) = {
                let active = self.active_login.lock().ok().and_then(|g| g.clone());
                let mut accs = match self.accounts.lock() {
                    Ok(g) => g,
                    Err(_) => return,
                };
                for acc in accs.iter_mut() {
                    if acc.auth_source == "gh_cli" {
                        let matches_hint = login_hint
                            .as_deref()
                            .map(|h| h.eq_ignore_ascii_case(&acc.login))
                            .unwrap_or(true);
                        if matches_hint && acc.token != fresh_tok {
                            acc.token = fresh_tok.clone();
                            changed = true;
                        }
                    }
                }
                (active, accs.clone())
            };
            if changed {
                let _ = auth::save_accounts(&active_snapshot, &accounts_snapshot);
            }
        }
    }
}

#[tauri::command]
async fn get_bootstrap_state(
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
        "blood_available": blood_engine::locate_blood_engine_binary().is_some(),
    }))
}

#[tauri::command]
async fn get_telemetry(state: State<'_, AppState>) -> Result<EngineTelemetry, String> {
    let (cache_entries, last_synced) = state.cache.stats();
    let search_ms = *state.last_search_ms.lock().map_err(|e| e.to_string())?;
    let scan_ms = *state.last_scan_ms.lock().map_err(|e| e.to_string())?;
    let active_ai = state
        .active_ai_label
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "Auto".to_string());
    let blood_ok = blood_engine::locate_blood_engine_binary().is_some();

    Ok(EngineTelemetry {
        blood_available: blood_ok,
        blood_version: if blood_ok {
            "Blood 0.0.26".to_string()
        } else {
            "Rust Fallback".to_string()
        },
        last_search_ms: search_ms,
        last_scan_ms: scan_ms,
        offline_cache_entries: cache_entries,
        offline_last_synced: last_synced,
        rate_limit: state.github.current_rate_limit(),
        active_ai_provider: active_ai,
    })
}

#[tauri::command]
async fn detect_local_credentials() -> Result<LocalAuthDetection, String> {
    Ok(auth::detect_local_auth().await)
}

#[tauri::command]
async fn connect_gh_cli(state: State<'_, AppState>) -> Result<Vec<AccountPublic>, String> {
    let (tok, _) = auth::probe_gh_cli_token()
        .await
        .ok_or_else(|| "GitHub CLI (`gh`) is not currently signed in on this computer.".to_string())?;
    let mut acc = auth::verify_token_user(&tok).await?;
    acc.auth_source = "gh_cli".to_string();
    state.upsert_account(acc)
}

#[tauri::command]
async fn connect_git_it_local(state: State<'_, AppState>) -> Result<Vec<AccountPublic>, String> {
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
async fn login_with_pat(
    token: String,
    state: State<'_, AppState>,
) -> Result<Vec<AccountPublic>, String> {
    let acc = auth::verify_token_user(&token).await?;
    state.upsert_account(acc)
}

#[tauri::command]
async fn begin_oauth_device_flow(state: State<'_, AppState>) -> Result<DeviceFlowStart, String> {
    let cid = state
        .settings
        .lock()
        .map_err(|e| e.to_string())?
        .oauth_client_id
        .clone();
    auth::start_device_flow(&cid).await
}

#[tauri::command]
async fn complete_oauth_device_flow(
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
async fn switch_active_account(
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
async fn logout_account(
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
async fn update_settings(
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
async fn get_my_repos(state: State<'_, AppState>) -> Result<Vec<RepoSummary>, String> {
    let Some(tok) = state.active_token() else {
        return Ok(Vec::new());
    };
    let key = format!(
        "my_repos:{}",
        state
            .active_account()
            .map(|a| a.login)
            .unwrap_or_default()
    );
    match state.github.list_my_repos(&tok).await {
        Ok(repos) => {
            state.cache.put(&key, &repos);
            Ok(repos)
        }
        Err(e) => state.cache.get(&key).ok_or(e),
    }
}

#[tauri::command]
async fn search_github_repos(
    query: String,
    state: State<'_, AppState>,
) -> Result<Vec<RepoSummary>, String> {
    let tok = state.active_token();
    state.github.search_repos(&query, tok.as_deref()).await
}

#[tauri::command]
async fn get_trending_repos(
    language: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<RepoSummary>, String> {
    let tok = state.active_token();
    let key = format!(
        "trending:{}",
        language.clone().unwrap_or_else(|| "all".to_string())
    );
    match state
        .github
        .fetch_trending_repos(language.as_deref(), tok.as_deref())
        .await
    {
        Ok(repos) => {
            state.cache.put(&key, &repos);
            Ok(repos)
        }
        Err(e) => state.cache.get(&key).ok_or(e),
    }
}

#[tauri::command]
async fn get_repo_overview(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<RepoSummary, String> {
    let tok = state.active_token();
    let key = format!("repo:{owner}/{repo}");
    match state.github.get_repo(&owner, &repo, tok.as_deref()).await {
        Ok(r) => {
            state.cache.put(&key, &r);
            Ok(r)
        }
        Err(e) => state.cache.get(&key).ok_or(e),
    }
}

#[tauri::command]
async fn list_repo_files(
    owner: String,
    repo: String,
    path: String,
    git_ref: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<FileEntry>, String> {
    let tok = state.active_token();
    state
        .github
        .list_repo_contents(&owner, &repo, &path, git_ref.as_deref(), tok.as_deref())
        .await
}

#[tauri::command]
async fn read_cloud_file(
    owner: String,
    repo: String,
    path: String,
    git_ref: Option<String>,
    state: State<'_, AppState>,
) -> Result<CloudFileContent, String> {
    let tok = state.active_token();
    state
        .github
        .get_cloud_file(&owner, &repo, &path, git_ref.as_deref(), tok.as_deref())
        .await
}

#[tauri::command]
async fn save_cloud_file_edit(
    owner: String,
    repo: String,
    path: String,
    content: String,
    sha: Option<String>,
    commit_message: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to GitHub to edit files in the cloud.".to_string())?;
    state
        .github
        .save_cloud_file(
            &owner,
            &repo,
            &path,
            &content,
            sha.as_deref(),
            &commit_message,
            &tok,
        )
        .await
}

#[tauri::command]
async fn create_github_repo(
    name: String,
    description: String,
    private: bool,
    state: State<'_, AppState>,
) -> Result<RepoSummary, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to create a repository.".to_string())?;
    state
        .github
        .create_repo(&name, &description, private, &tok)
        .await
}

#[tauri::command]
async fn fork_github_repo(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<RepoSummary, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to fork a repository.".to_string())?;
    state.github.fork_repo(&owner, &repo, &tok).await
}

#[tauri::command]
async fn update_github_repo(
    owner: String,
    repo: String,
    new_name: Option<String>,
    description: Option<String>,
    private: Option<bool>,
    state: State<'_, AppState>,
) -> Result<RepoSummary, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to update repository settings.".to_string())?;
    state
        .github
        .update_repo_settings(
            &owner,
            &repo,
            new_name.as_deref(),
            description.as_deref(),
            private,
            &tok,
        )
        .await
}

#[tauri::command]
async fn delete_github_repo(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to delete a repository.".to_string())?;
    state.github.delete_repo(&owner, &repo, &tok).await
}

#[tauri::command]
async fn list_issues(
    owner: String,
    repo: String,
    state_filter: String,
    state: State<'_, AppState>,
) -> Result<Vec<IssueItem>, String> {
    let tok = state.active_token();
    let key = format!("issues:{owner}/{repo}:{state_filter}");
    match state
        .github
        .list_repo_issues(&owner, &repo, &state_filter, false, tok.as_deref())
        .await
    {
        Ok(list) => {
            state.cache.put(&key, &list);
            Ok(list)
        }
        Err(e) => state.cache.get(&key).ok_or(e),
    }
}

#[tauri::command]
async fn get_attention_items(state: State<'_, AppState>) -> Result<Vec<IssueItem>, String> {
    let Some(acc) = state.active_account() else {
        return Ok(Vec::new());
    };
    let key = format!("attention:{}", acc.login);
    match state
        .github
        .list_my_attention_items(&acc.login, &acc.token)
        .await
    {
        Ok(items) => {
            state.cache.put(&key, &items);
            Ok(items)
        }
        Err(e) => state.cache.get(&key).ok_or(e),
    }
}

#[tauri::command]
async fn get_issue_thread(
    owner: String,
    repo: String,
    number: u64,
    state: State<'_, AppState>,
) -> Result<Vec<CommentItem>, String> {
    let tok = state.active_token();
    state
        .github
        .get_issue_comments(&owner, &repo, number, tok.as_deref())
        .await
}

#[tauri::command]
async fn create_new_issue(
    owner: String,
    repo: String,
    title: String,
    body: String,
    labels: Vec<String>,
    state: State<'_, AppState>,
) -> Result<IssueItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to open an issue.".to_string())?;
    state
        .github
        .create_issue(&owner, &repo, &title, &body, &labels, &tok)
        .await
}

#[tauri::command]
async fn post_issue_comment(
    owner: String,
    repo: String,
    number: u64,
    body: String,
    state: State<'_, AppState>,
) -> Result<CommentItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to comment.".to_string())?;
    state
        .github
        .add_issue_comment(&owner, &repo, number, &body, &tok)
        .await
}

#[tauri::command]
async fn toggle_issue_state(
    owner: String,
    repo: String,
    number: u64,
    new_state: String,
    state: State<'_, AppState>,
) -> Result<IssueItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to update issue state.".to_string())?;
    state
        .github
        .set_issue_state(&owner, &repo, number, &new_state, &tok)
        .await
}

#[tauri::command]
async fn list_repo_labels(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<LabelInfo>, String> {
    let tok = state.active_token();
    state
        .github
        .list_repo_labels(&owner, &repo, tok.as_deref())
        .await
}

#[tauri::command]
async fn update_issue_labels(
    owner: String,
    repo: String,
    number: u64,
    labels: Vec<String>,
    state: State<'_, AppState>,
) -> Result<IssueItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to update issue labels.".to_string())?;
    state
        .github
        .set_issue_labels(&owner, &repo, number, &labels, &tok)
        .await
}

#[tauri::command]
async fn send_desktop_toast(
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
async fn check_for_updates(state: State<'_, AppState>) -> Result<updater::UpdateCheckResult, String> {
    let tok = state.active_token();
    updater::check_latest_release(tok.as_deref()).await
}

#[tauri::command]
async fn list_repo_refs(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<RepoRefItem>, String> {
    let tok = state.active_token();
    state
        .github
        .list_repo_refs(&owner, &repo, tok.as_deref())
        .await
}

#[tauri::command]
async fn list_repo_commits(
    owner: String,
    repo: String,
    git_ref: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<CommitSummary>, String> {
    let tok = state.active_token();
    state
        .github
        .list_repo_commits(&owner, &repo, git_ref.as_deref(), tok.as_deref())
        .await
}

#[tauri::command]
async fn get_commit_detail(
    owner: String,
    repo: String,
    sha: String,
    state: State<'_, AppState>,
) -> Result<CommitDetail, String> {
    let tok = state.active_token();
    state
        .github
        .get_commit_detail(&owner, &repo, &sha, tok.as_deref())
        .await
}

#[tauri::command]
async fn get_repo_social_state(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<RepoSocialState, String> {
    let Some(tok) = state.active_token() else {
        return Ok(RepoSocialState {
            starred: false,
            watching: false,
        });
    };
    state
        .github
        .get_repo_social_state(&owner, &repo, &tok)
        .await
}

#[tauri::command]
async fn set_repo_starred(
    owner: String,
    repo: String,
    starred: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to star or unstar repositories.".to_string())?;
    state
        .github
        .set_repo_starred(&owner, &repo, starred, &tok)
        .await
}

#[tauri::command]
async fn set_repo_watching(
    owner: String,
    repo: String,
    watching: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to watch or unwatch repositories.".to_string())?;
    state
        .github
        .set_repo_watching(&owner, &repo, watching, &tok)
        .await
}

#[tauri::command]
async fn add_issue_reaction(
    owner: String,
    repo: String,
    number: u64,
    content: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to react.".to_string())?;
    state
        .github
        .add_issue_reaction(&owner, &repo, number, &content, &tok)
        .await
}

#[tauri::command]
async fn add_comment_reaction(
    owner: String,
    repo: String,
    comment_id: u64,
    content: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to react.".to_string())?;
    state
        .github
        .add_comment_reaction(&owner, &repo, comment_id, &content, &tok)
        .await
}

#[tauri::command]
async fn edit_issue_comment(
    owner: String,
    repo: String,
    comment_id: u64,
    body: String,
    state: State<'_, AppState>,
) -> Result<CommentItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to edit comments.".to_string())?;
    state
        .github
        .edit_issue_comment(&owner, &repo, comment_id, &body, &tok)
        .await
}

#[tauri::command]
async fn delete_issue_comment(
    owner: String,
    repo: String,
    comment_id: u64,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to delete comments.".to_string())?;
    state
        .github
        .delete_issue_comment(&owner, &repo, comment_id, &tok)
        .await
}

#[tauri::command]
async fn list_repo_milestones(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<MilestoneInfo>, String> {
    let tok = state.active_token();
    state
        .github
        .list_repo_milestones(&owner, &repo, tok.as_deref())
        .await
}

#[tauri::command]
async fn list_repo_assignees(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let tok = state.active_token();
    state
        .github
        .list_repo_assignees(&owner, &repo, tok.as_deref())
        .await
}

#[tauri::command]
async fn update_issue_metadata(
    owner: String,
    repo: String,
    number: u64,
    assignees: Option<Vec<String>>,
    milestone: Option<u64>,
    clear_milestone: Option<bool>,
    state: State<'_, AppState>,
) -> Result<IssueItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to update issue assignees or milestone.".to_string())?;
    let milestone_opt = if clear_milestone.unwrap_or(false) {
        Some(None)
    } else {
        milestone.map(Some)
    };
    state
        .github
        .update_issue_metadata(&owner, &repo, number, assignees, milestone_opt, &tok)
        .await
}

#[tauri::command]
async fn get_user_profile(
    username: String,
    state: State<'_, AppState>,
) -> Result<UserProfileBundle, String> {
    let tok = state.active_token();
    state
        .github
        .get_user_profile_bundle(&username, tok.as_deref())
        .await
}

#[tauri::command]
async fn search_github_code(
    query: String,
    state: State<'_, AppState>,
) -> Result<Vec<CodeSearchHit>, String> {
    let tok = state.active_token();
    state.github.search_code(&query, tok.as_deref()).await
}

#[tauri::command]
async fn list_repo_discussions(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<DiscussionsBundle, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to browse GitHub Discussions (GitHub GraphQL requires auth).".to_string())?;
    state
        .github
        .list_repo_discussions(&owner, &repo, &tok)
        .await
}

#[tauri::command]
async fn get_discussion_comments(
    owner: String,
    repo: String,
    number: u64,
    state: State<'_, AppState>,
) -> Result<Vec<DiscussionComment>, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to read discussion replies.".to_string())?;
    state
        .github
        .get_discussion_comments(&owner, &repo, number, &tok)
        .await
}

#[tauri::command]
async fn create_repo_discussion(
    repo_node_id: String,
    category_id: String,
    title: String,
    body: String,
    state: State<'_, AppState>,
) -> Result<DiscussionItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to start a discussion.".to_string())?;
    state
        .github
        .create_discussion(&repo_node_id, &category_id, &title, &body, &tok)
        .await
}

#[tauri::command]
async fn reply_to_discussion(
    discussion_id: String,
    body: String,
    state: State<'_, AppState>,
) -> Result<DiscussionComment, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to reply to a discussion.".to_string())?;
    state
        .github
        .add_discussion_comment(&discussion_id, &body, &tok)
        .await
}

#[tauri::command]
async fn get_repo_insights(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<RepoInsightsBundle, String> {
    let tok = state.active_token();
    state
        .github
        .get_repo_insights(&owner, &repo, tok.as_deref())
        .await
}

#[tauri::command]
async fn list_wiki_pages(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<WikiPage>, String> {
    state.github.fetch_wiki_pages(&owner, &repo).await
}

#[tauri::command]
async fn list_pull_requests(
    owner: String,
    repo: String,
    state_filter: String,
    state: State<'_, AppState>,
) -> Result<Vec<IssueItem>, String> {
    let tok = state.active_token();
    let key = format!("prs:{owner}/{repo}:{state_filter}");
    match state
        .github
        .list_repo_prs(&owner, &repo, &state_filter, tok.as_deref())
        .await
    {
        Ok(list) => {
            state.cache.put(&key, &list);
            Ok(list)
        }
        Err(e) => state.cache.get(&key).ok_or(e),
    }
}

#[tauri::command]
async fn get_pull_request_bundle(
    owner: String,
    repo: String,
    number: u64,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let tok = state.active_token();
    let (detail, files, review_comments, issue_comments) = tokio::try_join!(
        state
            .github
            .get_pr_detail(&owner, &repo, number, tok.as_deref()),
        state
            .github
            .list_pr_files(&owner, &repo, number, tok.as_deref()),
        state
            .github
            .list_pr_review_comments(&owner, &repo, number, tok.as_deref()),
        state
            .github
            .get_issue_comments(&owner, &repo, number, tok.as_deref()),
    )?;

    let combined_patch: String = files
        .iter()
        .map(|f| format!("diff --git a/{0} b/{0}\n{1}\n", f.filename, f.patch))
        .collect();
    let (diff_stats, check_runs_res) = tokio::join!(
        blood_engine::analyze_diff_with_blood(&combined_patch),
        state
            .github
            .list_commit_check_runs(&owner, &repo, &detail.head_sha, tok.as_deref()),
    );
    let check_runs = check_runs_res.unwrap_or_default();

    Ok(serde_json::json!({
        "detail": detail,
        "files": files,
        "review_comments": review_comments,
        "issue_comments": issue_comments,
        "diff_stats": diff_stats,
        "check_runs": check_runs,
    }))
}

#[tauri::command]
async fn review_pull_request(
    owner: String,
    repo: String,
    number: u64,
    event: String,
    body: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to submit a PR review.".to_string())?;
    state
        .github
        .submit_pr_review(&owner, &repo, number, &event, &body, &tok)
        .await
}

#[tauri::command]
async fn comment_on_pr_line(
    owner: String,
    repo: String,
    number: u64,
    path: String,
    line: u64,
    body: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to add inline diff comments.".to_string())?;
    state
        .github
        .add_pr_line_comment(&owner, &repo, number, &path, line, &body, &tok)
        .await
}

#[tauri::command]
async fn merge_pull_request(
    owner: String,
    repo: String,
    number: u64,
    merge_method: String,
    commit_title: Option<String>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to merge pull requests.".to_string())?;
    state
        .github
        .merge_pr(
            &owner,
            &repo,
            number,
            &merge_method,
            commit_title.as_deref(),
            &tok,
        )
        .await
}

#[tauri::command]
async fn create_pull_request(
    owner: String,
    repo: String,
    title: String,
    body: String,
    head: String,
    base: String,
    draft: bool,
    state: State<'_, AppState>,
) -> Result<IssueItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to open a Pull Request.".to_string())?;
    state
        .github
        .create_pr(&owner, &repo, &title, &body, &head, &base, draft, &tok)
        .await
}

#[tauri::command]
async fn open_repo_from_tray(full_name: String, app: AppHandle) -> Result<(), String> {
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
async fn hide_tray_popup(app: AppHandle) -> Result<(), String> {
    if let Some(popup) = app.get_webview_window("tray-popup") {
        let _ = popup.hide();
    }
    Ok(())
}

#[tauri::command]
async fn open_main_from_tray(room: Option<String>, app: AppHandle) -> Result<(), String> {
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

#[tauri::command]
async fn list_actions_runs(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<WorkflowRunItem>, String> {
    let tok = state.active_token();
    state
        .github
        .list_workflow_runs(&owner, &repo, tok.as_deref())
        .await
}

#[tauri::command]
async fn get_actions_jobs(
    owner: String,
    repo: String,
    run_id: u64,
    state: State<'_, AppState>,
) -> Result<Vec<WorkflowJobItem>, String> {
    let tok = state.active_token();
    state
        .github
        .list_workflow_jobs(&owner, &repo, run_id, tok.as_deref())
        .await
}

#[tauri::command]
async fn rerun_actions_workflow(
    owner: String,
    repo: String,
    run_id: u64,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to re-run automated checks.".to_string())?;
    state.github.rerun_workflow(&owner, &repo, run_id, &tok).await
}

#[tauri::command]
async fn get_inbox_notifications(
    state: State<'_, AppState>,
) -> Result<Vec<NotificationItem>, String> {
    let Some(tok) = state.active_token() else {
        return Ok(Vec::new());
    };
    let key = "notifications".to_string();
    match state.github.list_notifications(&tok).await {
        Ok(list) => {
            state.cache.put(&key, &list);
            Ok(list)
        }
        Err(e) => state.cache.get(&key).ok_or(e),
    }
}

#[tauri::command]
async fn archive_notification(
    thread_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to archive notifications.".to_string())?;
    state.github.mark_notification_done(&thread_id, &tok).await
}

#[tauri::command]
async fn get_repo_releases(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<ReleaseItem>, String> {
    let tok = state.active_token();
    state
        .github
        .list_releases(&owner, &repo, tok.as_deref())
        .await
}

#[tauri::command]
async fn get_my_gists(state: State<'_, AppState>) -> Result<Vec<GistItem>, String> {
    let Some(tok) = state.active_token() else {
        return Ok(Vec::new());
    };
    match state.github.list_gists(&tok).await {
        Ok(g) => {
            state.cache.put("gists", &g);
            Ok(g)
        }
        Err(e) => state.cache.get("gists").ok_or(e),
    }
}

#[tauri::command]
async fn create_new_gist(
    filename: String,
    description: String,
    content: String,
    public: bool,
    state: State<'_, AppState>,
) -> Result<GistItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to create a Gist.".to_string())?;
    state
        .github
        .create_gist(&filename, &description, &content, public, &tok)
        .await
}

#[tauri::command]
async fn get_git_it_hits(state: State<'_, AppState>) -> Result<GitItDocument, String> {
    let (owner, repo) = {
        let s = state.settings.lock().map_err(|e| e.to_string())?;
        let eff_owner = if !s.git_it_owner.trim().is_empty() {
            s.git_it_owner.clone()
        } else {
            state
                .active_account()
                .map(|a| a.login)
                .unwrap_or_default()
        };
        (eff_owner, s.git_it_repo.clone())
    };
    let Some(tok) = state.active_token() else {
        return Ok(state
            .cache
            .get("git_it_hits")
            .unwrap_or(GitItDocument {
                version: 1,
                hits: Vec::new(),
            }));
    };

    match git_it::fetch_hits(&owner, &repo, &tok).await {
        Ok((doc, _)) => {
            state.cache.put("git_it_hits", &doc);
            Ok(doc)
        }
        Err(e) => state.cache.get("git_it_hits").ok_or(e),
    }
}

#[tauri::command]
async fn save_git_it_hit(
    hit: GitItHit,
    state: State<'_, AppState>,
) -> Result<GitItDocument, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to save Git-It bookmarks.".to_string())?;
    let (owner, repo) = {
        let s = state.settings.lock().map_err(|e| e.to_string())?;
        let eff_owner = if !s.git_it_owner.trim().is_empty() {
            s.git_it_owner.clone()
        } else {
            state
                .active_account()
                .map(|a| a.login)
                .unwrap_or_default()
        };
        (eff_owner, s.git_it_repo.clone())
    };
    let doc = git_it::upsert_hit(&owner, &repo, &tok, hit).await?;
    state.cache.put("git_it_hits", &doc);
    Ok(doc)
}

#[tauri::command]
async fn delete_git_it_hit(
    full_name: String,
    state: State<'_, AppState>,
) -> Result<GitItDocument, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to remove Git-It bookmarks.".to_string())?;
    let (owner, repo) = {
        let s = state.settings.lock().map_err(|e| e.to_string())?;
        let eff_owner = if !s.git_it_owner.trim().is_empty() {
            s.git_it_owner.clone()
        } else {
            state
                .active_account()
                .map(|a| a.login)
                .unwrap_or_default()
        };
        (eff_owner, s.git_it_repo.clone())
    };
    let doc = git_it::remove_hit(&owner, &repo, &tok, &full_name).await?;
    state.cache.put("git_it_hits", &doc);
    Ok(doc)
}

#[tauri::command]
async fn scan_local_workspace(state: State<'_, AppState>) -> Result<Vec<LocalRepoStatus>, String> {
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
async fn get_local_repo_diff(
    repo_path: String,
    file_path: Option<String>,
) -> Result<String, String> {
    local_git::get_local_diff(&repo_path, file_path.as_deref()).await
}

#[tauri::command]
async fn local_save_snapshot(repo_path: String, summary: String) -> Result<String, String> {
    local_git::save_snapshot(&repo_path, &summary).await
}

#[tauri::command]
async fn local_sync_github(repo_path: String) -> Result<String, String> {
    local_git::sync_with_github(&repo_path).await
}

#[tauri::command]
async fn local_undo_last_save(repo_path: String) -> Result<String, String> {
    local_git::undo_last_save(&repo_path).await
}

#[tauri::command]
async fn local_create_branch(repo_path: String, branch_name: String) -> Result<String, String> {
    local_git::create_safe_branch(&repo_path, &branch_name).await
}

#[tauri::command]
async fn local_list_branches(repo_path: String) -> Result<Vec<String>, String> {
    local_git::list_branches(&repo_path).await
}

#[tauri::command]
async fn local_switch_branch(repo_path: String, branch_name: String) -> Result<String, String> {
    local_git::switch_branch(&repo_path, &branch_name).await
}

#[tauri::command]
async fn local_discard_file(repo_path: String, file_path: String) -> Result<String, String> {
    local_git::discard_file_changes(&repo_path, &file_path).await
}

#[tauri::command]
async fn local_clone_repo(clone_url: String, parent_dir: String) -> Result<String, String> {
    local_git::clone_repository(&clone_url, &parent_dir).await
}

#[tauri::command]
async fn local_open_in_tool(repo_path: String, tool: String) -> Result<(), String> {
    local_git::open_in_external_tool(&repo_path, &tool).await
}

#[tauri::command]
async fn blood_fuzzy_search(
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
async fn list_ai_providers(state: State<'_, AppState>) -> Result<Vec<AiProviderStatus>, String> {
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
async fn ask_githelm_ai(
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

pub fn parse_githelm_deep_link(raw_url: &str) -> Option<(String, String)> {
    let trimmed = raw_url.trim();
    let rest = trimmed
        .strip_prefix("githelm://")
        .or_else(|| trimmed.strip_prefix("GITHELM://"))?;
    let clean = rest.trim_matches('/');
    if let Some(slug) = clean.strip_prefix("repo/") {
        let parts: Vec<&str> = slug.split('/').filter(|s| !s.is_empty()).collect();
        if parts.len() >= 2 {
            return Some(("repo".to_string(), format!("{}/{}", parts[0], parts[1])));
        }
    }
    match clean.to_ascii_lowercase().as_str() {
        "hits" | "git-it" => Some(("room".to_string(), "git-it".to_string())),
        "inbox" => Some(("room".to_string(), "inbox".to_string())),
        "local" => Some(("room".to_string(), "local".to_string())),
        "search" | "palette" => Some(("palette".to_string(), String::new())),
        _ => None,
    }
}

fn dispatch_deep_link(app: &AppHandle, raw_url: &str) {
    let Some((kind, payload)) = parse_githelm_deep_link(raw_url) else {
        return;
    };
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
        match kind.as_str() {
            "repo" => {
                let _ = w.emit("githelm://open-repo", payload);
            }
            "room" => {
                let _ = w.emit("githelm://navigate", payload);
            }
            "palette" => {
                let _ = w.emit("githelm://open-palette", ());
            }
            _ => {}
        }
    }
}

fn toggle_tray_popup(app: &AppHandle) {
    if let Some(popup) = app.get_webview_window("tray-popup") {
        if popup.is_visible().unwrap_or(false) {
            let _ = popup.hide();
        } else {
            let _ = popup.show();
            let _ = popup.set_focus();
            let _ = popup.emit("githelm://tray-refresh", ());
        }
        return;
    }

    if let Ok(popup) = WebviewWindowBuilder::new(
        app,
        "tray-popup",
        WebviewUrl::App("index.html?mode=tray".into()),
    )
    .title("GitHelm Quick Hits")
    .inner_size(430.0, 520.0)
    .resizable(false)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .center()
    .build()
    {
        let _ = popup.show();
        let _ = popup.set_focus();
    }
}

fn setup_system_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let open_item = MenuItem::with_id(app, "open", "Open GitHelm Command Deck", true, None::<&str>)?;
    let popup_item = MenuItem::with_id(app, "popup", "Quick Git-It Popup", true, None::<&str>)?;
    let search_item = MenuItem::with_id(app, "search", "Jump / Search (Ctrl+K)", true, None::<&str>)?;
    let hits_item = MenuItem::with_id(app, "hits", "Git-It Bookmarks (my-hits)", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit GitHelm", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[&open_item, &popup_item, &search_item, &hits_item, &sep, &quit_item],
    )?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("GitHelm — Left-click for Git-It Quick Hits")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }
            "popup" => toggle_tray_popup(app),
            "search" => {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.show();
                    let _ = w.set_focus();
                    let _ = w.emit("githelm://open-palette", ());
                }
            }
            "hits" => {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.show();
                    let _ = w.set_focus();
                    let _ = w.emit("githelm://navigate", "git-it");
                }
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_tray_popup(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    let _ = builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init())
        .manage(AppState::new())
        .setup(|app| {
            let _ = setup_system_tray(app.handle());
            let handle = app.handle().clone();
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                for u in urls {
                    dispatch_deep_link(&handle, u.as_str());
                }
            }
            let listener_handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for u in event.urls() {
                    dispatch_deep_link(&listener_handle, u.as_str());
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_bootstrap_state,
            get_telemetry,
            detect_local_credentials,
            connect_gh_cli,
            connect_git_it_local,
            login_with_pat,
            begin_oauth_device_flow,
            complete_oauth_device_flow,
            switch_active_account,
            logout_account,
            update_settings,
            get_my_repos,
            search_github_repos,
            get_trending_repos,
            get_repo_overview,
            list_repo_files,
            read_cloud_file,
            save_cloud_file_edit,
            create_github_repo,
            fork_github_repo,
            update_github_repo,
            delete_github_repo,
            list_issues,
            get_attention_items,
            get_issue_thread,
            create_new_issue,
            post_issue_comment,
            toggle_issue_state,
            list_repo_labels,
            update_issue_labels,
            send_desktop_toast,
            check_for_updates,
            list_repo_refs,
            list_repo_commits,
            get_commit_detail,
            get_repo_social_state,
            set_repo_starred,
            set_repo_watching,
            add_issue_reaction,
            add_comment_reaction,
            edit_issue_comment,
            delete_issue_comment,
            list_repo_milestones,
            list_repo_assignees,
            update_issue_metadata,
            get_user_profile,
            search_github_code,
            list_repo_discussions,
            get_discussion_comments,
            create_repo_discussion,
            reply_to_discussion,
            get_repo_insights,
            list_wiki_pages,
            list_pull_requests,
            get_pull_request_bundle,
            review_pull_request,
            comment_on_pr_line,
            merge_pull_request,
            create_pull_request,
            open_repo_from_tray,
            hide_tray_popup,
            open_main_from_tray,
            list_actions_runs,
            get_actions_jobs,
            rerun_actions_workflow,
            get_inbox_notifications,
            archive_notification,
            get_repo_releases,
            get_my_gists,
            create_new_gist,
            get_git_it_hits,
            save_git_it_hit,
            delete_git_it_hit,
            scan_local_workspace,
            get_local_repo_diff,
            local_save_snapshot,
            local_sync_github,
            local_undo_last_save,
            local_create_branch,
            local_list_branches,
            local_switch_branch,
            local_discard_file,
            local_clone_repo,
            local_open_in_tool,
            blood_fuzzy_search,
            list_ai_providers,
            ask_githelm_ai,
        ])
        .run(tauri::generate_context!())
        .expect("error while running GitHelm");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn git_it_hits_json_stays_backward_compatible_with_v1_extension() {
        let v1_json = r#"{
  "version": 1,
  "hits": [
    {
      "fullName": "anomalyco/blood",
      "url": "https://github.com/anomalyco/blood",
      "description": "A stupidly fast language",
      "addedAt": "2026-12-29T20:00:00.000Z"
    }
  ]
}"#;
        let mut doc: GitItDocument = serde_json::from_str(v1_json).expect("parse v1");
        assert_eq!(doc.version, 1);
        assert_eq!(doc.hits.len(), 1);
        assert!(doc.hits[0].tags.is_empty());

        // Enrich with GitHelm tags and note
        doc.hits[0].tags = vec!["compiler".to_string(), "native".to_string()];
        doc.hits[0].note = "Used for GitHelm search core".to_string();
        doc.hits[0].pinned = true;

        let out = serde_json::to_string_pretty(&doc).expect("serialize enriched");
        assert!(out.contains("\"fullName\": \"anomalyco/blood\""));
        assert!(out.contains("\"tags\""));
        assert!(out.contains("\"note\""));

        let roundtrip: GitItDocument = serde_json::from_str(&out).expect("roundtrip");
        assert_eq!(roundtrip.hits[0].tags, vec!["compiler", "native"]);
        assert!(roundtrip.hits[0].pinned);
    }

    #[test]
    fn parses_github_remote_urls_and_porcelain_status() {
        assert_eq!(
            local_git::parse_github_full_name_from_remote(
                "https://github.com/seanrobertwright/GitHelm.git"
            ),
            Some("seanrobertwright/GitHelm".to_string())
        );
        assert_eq!(
            local_git::parse_github_full_name_from_remote(
                "git@github.com:seanrobertwright/Git-It.git"
            ),
            Some("seanrobertwright/Git-It".to_string())
        );

        let porcelain = "## feat/githelm-v1...origin/feat/githelm-v1 [ahead 2, behind 1]\n M src/App.tsx\n?? docs/SPEC.md\n";
        let (ahead, behind, files) = local_git::parse_porcelain_status(porcelain);
        assert_eq!(ahead, 2);
        assert_eq!(behind, 1);
        assert_eq!(files.len(), 2);
        assert_eq!(files[0].status, "Modified");
        assert_eq!(files[1].status, "Untracked");
    }

    #[test]
    fn notification_triage_separates_humans_from_bots() {
        assert_eq!(
            github::classify_notification_bucket(
                "subscribed",
                "chore(deps): bump vite from 6.1.0 to 6.2.0"
            ),
            "bot"
        );
        assert_eq!(
            github::classify_notification_bucket(
                "review_requested",
                "feat: add Blood fuzzy search palette"
            ),
            "human"
        );
    }

    #[test]
    fn parses_githelm_deep_link_urls() {
        assert_eq!(
            parse_githelm_deep_link("githelm://repo/seanrobertwright/GitHelm"),
            Some(("repo".to_string(), "seanrobertwright/GitHelm".to_string()))
        );
        assert_eq!(
            parse_githelm_deep_link("githelm://hits"),
            Some(("room".to_string(), "git-it".to_string()))
        );
        assert_eq!(
            parse_githelm_deep_link("githelm://search"),
            Some(("palette".to_string(), String::new()))
        );
        assert_eq!(parse_githelm_deep_link("https://example.com"), None);
    }

    #[test]
    fn compares_release_semver_correctly() {
        assert!(updater::is_newer_version("0.1.0", "v0.2.0"));
        assert!(updater::is_newer_version("0.1.0", "0.1.1"));
        assert!(!updater::is_newer_version("0.1.0", "v0.1.0"));
        assert!(!updater::is_newer_version("0.2.0", "v0.1.9"));
    }

    #[test]
    fn formats_user_activity_events_cleanly() {
        let push = serde_json::json!({
            "ref": "refs/heads/main",
            "commits": [{}, {}]
        });
        assert_eq!(
            github::format_user_event_summary("PushEvent", &push),
            "Pushed 2 commit(s) to main"
        );
        let rel = serde_json::json!({ "release": { "tag_name": "v0.2.0" } });
        assert_eq!(
            github::format_user_event_summary("ReleaseEvent", &rel),
            "Published release v0.2.0"
        );
    }
}
