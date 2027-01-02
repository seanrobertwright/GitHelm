pub mod ai;
pub mod auth;
pub mod blood_engine;
pub mod cache;
pub mod commands;
pub mod git_it;
pub mod github;
pub mod local_git;
pub mod models;
pub mod updater;

use crate::cache::OfflineCache;
use crate::github::GitHubApi;
use crate::models::{Account, AccountPublic, AppSettings};
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder,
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

    pub async fn refresh_gh_cli_token_if_needed(&self) {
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

pub fn parse_githelm_deep_link(raw_url: &str) -> Option<(String, String)> {
    if let Some(parsed) = blood_engine::parse_githelm_deep_link_with_blood(raw_url) {
        return parsed;
    }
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
    let open_item =
        MenuItem::with_id(app, "open", "Open GitHelm Command Deck", true, None::<&str>)?;
    let popup_item = MenuItem::with_id(app, "popup", "Quick Git-It Popup", true, None::<&str>)?;
    let search_item =
        MenuItem::with_id(app, "search", "Jump / Search (Ctrl+K)", true, None::<&str>)?;
    let hits_item = MenuItem::with_id(
        app,
        "hits",
        "Git-It Bookmarks (my-hits)",
        true,
        None::<&str>,
    )?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit GitHelm", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_item,
            &popup_item,
            &search_item,
            &hits_item,
            &sep,
            &quit_item,
        ],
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
        .plugin(tauri_plugin_updater::Builder::new().build())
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

            // Phase 6: Blood-driven background notification poller (replaces React 60s setInterval)
            let poll_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut ticker = tokio::time::interval(std::time::Duration::from_secs(60));
                ticker.tick().await; // skip immediate tick on startup
                loop {
                    ticker.tick().await;
                    let state = poll_handle.state::<AppState>();
                    let Some(token) = state.active_token() else {
                        continue;
                    };
                    let desktop_enabled = state
                        .settings
                        .lock()
                        .map(|s| s.desktop_notifications)
                        .unwrap_or(true);
                    let db_path = state.cache.db_path_str();
                    if let Some((notifs, toasts)) = blood_engine::notif_poll_tick_with_blood(
                        &db_path,
                        &token,
                        desktop_enabled,
                    )
                    .await
                    {
                        state.cache.put("notifications", &notifs);
                        if let Some(w) = poll_handle.get_webview_window("main") {
                            let _ = w.emit("githelm://notifications-updated", &notifs);
                        }
                        if desktop_enabled {
                            for t in toasts {
                                let _ = poll_handle
                                    .notification()
                                    .builder()
                                    .title(t.title)
                                    .body(t.body)
                                    .show();
                            }
                        }
                    }
                }
            });

            // Wave 12.1: Blood `pkg/watch` live workspace filesystem watcher
            let watch_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                use tokio::io::{AsyncBufReadExt, BufReader};
                loop {
                    let roots: Vec<String> = {
                        let state = watch_handle.state::<AppState>();
                        let list = state
                            .settings
                            .lock()
                            .map(|s| s.workspace_roots.clone())
                            .unwrap_or_default();
                        list.into_iter()
                            .filter(|r| !r.trim().is_empty() && std::path::Path::new(r).is_dir())
                            .collect()
                    };
                    if roots.is_empty() {
                        tokio::time::sleep(std::time::Duration::from_secs(10)).await;
                        continue;
                    }
                    let Some(bin) = blood_engine::locate_blood_engine_binary() else {
                        tokio::time::sleep(std::time::Duration::from_secs(30)).await;
                        continue;
                    };
                    let mut cmd = tokio::process::Command::new(&bin);
                    cmd.arg("watch").arg("--coalesce-ms").arg("300");
                    for r in &roots {
                        cmd.arg(r);
                    }
                    cmd.stdout(std::process::Stdio::piped())
                        .stderr(std::process::Stdio::null());
                    #[cfg(windows)]
                    {
                        cmd.creation_flags(0x08000000);
                    }
                    let Ok(mut child) = cmd.spawn() else {
                        tokio::time::sleep(std::time::Duration::from_secs(15)).await;
                        continue;
                    };
                    let Some(stdout) = child.stdout.take() else {
                        let _ = child.kill().await;
                        tokio::time::sleep(std::time::Duration::from_secs(15)).await;
                        continue;
                    };
                    let mut lines = BufReader::new(stdout).lines();
                    let mut last_emit = std::time::Instant::now()
                        .checked_sub(std::time::Duration::from_secs(5))
                        .unwrap_or_else(std::time::Instant::now);
                    while let Ok(Some(line)) = lines.next_line().await {
                        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&line) {
                            let is_ready = val.get("ready").and_then(|v| v.as_bool()).unwrap_or(false);
                            if is_ready {
                                continue;
                            }
                            let has_events = val
                                .get("events")
                                .and_then(|v| v.as_array())
                                .map(|a| !a.is_empty())
                                .unwrap_or(false);
                            let overflowed = val
                                .get("overflowed")
                                .and_then(|v| v.as_bool())
                                .unwrap_or(false);
                            if (has_events || overflowed)
                                && last_emit.elapsed() >= std::time::Duration::from_millis(1500)
                            {
                                last_emit = std::time::Instant::now();
                                if let Some(w) = watch_handle.get_webview_window("main") {
                                    let _ = w.emit("githelm://workspace-changed", &val);
                                }
                            }
                        }
                    }
                    let _ = child.wait().await;
                    tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::dispatch::blood_dispatch,
            commands::auth::get_bootstrap_state,
            commands::auth::get_telemetry,
            commands::auth::detect_local_credentials,
            commands::auth::connect_gh_cli,
            commands::auth::connect_git_it_local,
            commands::auth::login_with_pat,
            commands::auth::begin_oauth_device_flow,
            commands::auth::complete_oauth_device_flow,
            commands::auth::switch_active_account,
            commands::auth::logout_account,
            commands::auth::update_settings,
            commands::auth::get_widget_layout,
            commands::auth::save_widget_layout,
            commands::auth::get_mcp_agent_status,
            commands::auth::register_mcp_agent,
            commands::repos::get_my_repos,
            commands::repos::search_github_repos,
            commands::repos::get_trending_repos,
            commands::repos::get_repo_overview,
            commands::repos::list_repo_files,
            commands::repos::read_cloud_file,
            commands::repos::save_cloud_file_edit,
            commands::repos::create_github_repo,
            commands::repos::fork_github_repo,
            commands::repos::update_github_repo,
            commands::repos::delete_github_repo,
            commands::issues_prs::list_issues,
            commands::issues_prs::get_attention_items,
            commands::issues_prs::get_issue_thread,
            commands::issues_prs::create_new_issue,
            commands::issues_prs::post_issue_comment,
            commands::issues_prs::toggle_issue_state,
            commands::issues_prs::list_repo_labels,
            commands::issues_prs::update_issue_labels,
            commands::engine_ai::send_desktop_toast,
            commands::engine_ai::check_for_updates,
            commands::engine_ai::install_app_update,
            commands::repos::list_repo_refs,
            commands::repos::list_repo_commits,
            commands::repos::get_commit_detail,
            commands::repos::get_repo_social_state,
            commands::repos::set_repo_starred,
            commands::repos::set_repo_watching,
            commands::issues_prs::add_issue_reaction,
            commands::issues_prs::add_comment_reaction,
            commands::issues_prs::edit_issue_comment,
            commands::issues_prs::delete_issue_comment,
            commands::issues_prs::list_repo_milestones,
            commands::issues_prs::list_repo_assignees,
            commands::issues_prs::update_issue_metadata,
            commands::repos::get_user_profile,
            commands::repos::search_github_code,
            commands::issues_prs::list_repo_discussions,
            commands::issues_prs::get_discussion_comments,
            commands::issues_prs::create_repo_discussion,
            commands::issues_prs::reply_to_discussion,
            commands::repos::get_repo_insights,
            commands::repos::list_wiki_pages,
            commands::issues_prs::list_pull_requests,
            commands::issues_prs::get_pull_request_bundle,
            commands::issues_prs::review_pull_request,
            commands::issues_prs::comment_on_pr_line,
            commands::issues_prs::merge_pull_request,
            commands::issues_prs::create_pull_request,
            commands::engine_ai::open_repo_from_tray,
            commands::engine_ai::hide_tray_popup,
            commands::engine_ai::open_main_from_tray,
            commands::issues_prs::list_actions_runs,
            commands::issues_prs::get_actions_jobs,
            commands::issues_prs::get_actions_job_logs,
            commands::issues_prs::rerun_actions_workflow,
            commands::issues_prs::list_repo_workflows,
            commands::issues_prs::get_workflow_dispatch_inputs,
            commands::issues_prs::dispatch_actions_workflow,
            commands::issues_prs::cancel_actions_workflow,
            commands::issues_prs::rerun_actions_failed_jobs,
            commands::issues_prs::list_actions_artifacts,
            commands::issues_prs::download_actions_artifact,
            commands::issues_prs::get_inbox_notifications,
            commands::issues_prs::archive_notification,
            commands::repos::get_repo_releases,
            commands::repos::generate_repo_release_notes,
            commands::repos::create_repo_release,
            commands::repos::update_repo_release,
            commands::repos::delete_repo_release,
            commands::repos::upload_repo_release_asset,
            commands::repos::get_my_gists,
            commands::repos::create_new_gist,
            commands::repos::get_repo_security_bundle,
            commands::repos::update_repo_security_alert,
            commands::repos::get_repo_secrets_bundle,
            commands::repos::upsert_repo_actions_secret,
            commands::repos::delete_repo_actions_secret,
            commands::repos::upsert_repo_actions_variable,
            commands::repos::delete_repo_actions_variable,
            commands::repos::batch_update_github_topics,
            commands::repos::list_my_orgs_and_projects,
            commands::repos::get_org_command_bundle,
            commands::repos::get_project_v2_board,
            commands::git_it::get_git_it_hits,
            commands::git_it::save_git_it_hit,
            commands::git_it::delete_git_it_hit,
            commands::local_git::scan_local_workspace,
            commands::local_git::get_local_repo_diff,
            commands::local_git::local_save_snapshot,
            commands::local_git::local_sync_github,
            commands::local_git::local_undo_last_save,
            commands::local_git::local_create_branch,
            commands::local_git::local_list_branches,
            commands::local_git::local_switch_branch,
            commands::local_git::local_discard_file,
            commands::local_git::local_clone_repo,
            commands::local_git::local_open_in_tool,
            commands::local_git::local_stage_file,
            commands::local_git::local_unstage_file,
            commands::local_git::local_stage_all,
            commands::local_git::local_unstage_all,
            commands::local_git::local_commit_staged,
            commands::local_git::local_list_stashes,
            commands::local_git::local_create_stash,
            commands::local_git::local_apply_stash,
            commands::local_git::local_pop_stash,
            commands::local_git::local_drop_stash,
            commands::local_git::local_list_commits,
            commands::local_git::local_get_commit_diff,
            commands::local_git::local_cherry_pick,
            commands::local_git::local_resolve_conflict,
            commands::local_git::local_list_tags,
            commands::local_git::local_create_tag,
            commands::local_git::local_push_tag,
            commands::local_git::local_delete_tag,
            commands::local_git::local_list_worktrees,
            commands::local_git::local_add_worktree,
            commands::local_git::local_remove_worktree,
            commands::local_git::local_prune_worktrees,
            commands::local_git::local_list_remotes,
            commands::local_git::local_add_remote,
            commands::local_git::local_remove_remote,
            commands::local_git::local_fetch_all,
            commands::local_git::local_pull_strategy,
            commands::local_git::local_get_file_hunks,
            commands::local_git::local_apply_hunk,
            commands::local_git::local_get_rebase_state,
            commands::local_git::local_start_interactive_rebase,
            commands::local_git::local_continue_rebase,
            commands::local_git::local_abort_rebase,
            commands::local_git::local_skip_rebase,
            commands::local_git::local_batch_fetch,
            commands::engine_ai::blood_fuzzy_search,
            commands::engine_ai::blood_palette_sync,
            commands::engine_ai::blood_palette_query,
            commands::engine_ai::blood_local_code_search,
            commands::engine_ai::blood_symbol_search,
            commands::engine_ai::blood_highlight_code,
            commands::engine_ai::blood_render_side_by_side_diff,
            commands::engine_ai::blood_parse_conflict_blocks,
            commands::engine_ai::blood_render_markdown,
            commands::engine_ai::blood_tokenize_ansi_log,
            commands::engine_ai::list_ai_providers,
            commands::engine_ai::ask_githelm_ai,
            commands::engine_ai::diagnose_ci_failure,
        ])
        .run(tauri::generate_context!())
        .expect("error while running GitHelm");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::GitItDocument;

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
        assert!(!updater::is_in_app_updater_configured(None));
        assert!(!updater::is_in_app_updater_configured(Some("   ")));
        assert!(updater::is_in_app_updater_configured(Some("dW50cnVzdGVkIGNvbW1lbnQ=")));
        assert_eq!(updater::compute_download_percent(50, Some(200)), Some(25));
        assert_eq!(updater::compute_download_percent(250, Some(200)), Some(100));
        assert_eq!(updater::compute_download_percent(50, Some(0)), None);
        assert_eq!(updater::compute_download_percent(50, None), None);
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

    #[test]
    fn parses_stashes_commit_log_and_merge_conflicts() {
        let stash_raw = "stash@{0}\x1fWIP on main: add staging\x1f2 hours ago\nstash@{1}\x1fOn feat: temp css\x1f3 days ago\n";
        let stashes = local_git::parse_stash_list(stash_raw);
        assert_eq!(stashes.len(), 2);
        assert_eq!(stashes[0].stash_ref, "stash@{0}");
        assert_eq!(stashes[0].message, "WIP on main: add staging");
        assert_eq!(stashes[1].relative_time, "3 days ago");

        let log_raw = "abcdef123456\x1fabcdef1\x1fMerge branch 'feat'\x1fSean\x1f5 minutes ago\x1fHEAD -> main, origin/main\x1f111111 222222\n999999888888\x1f9999998\x1ffeat: power tools\x1fSean\x1f1 hour ago\x1f\x1f111111\n";
        let commits = local_git::parse_local_commit_log(log_raw);
        assert_eq!(commits.len(), 2);
        assert!(commits[0].is_merge);
        assert_eq!(commits[0].refs, vec!["HEAD -> main", "origin/main"]);
        assert!(!commits[1].is_merge);
        assert!(commits[1].refs.is_empty());

        let conflict_porcelain = "## main...origin/main\nUU src/App.tsx\nAA README.md\nM  src/lib/api.ts\n";
        let (_, _, files) = local_git::parse_porcelain_status(conflict_porcelain);
        assert_eq!(files.len(), 3);
        assert_eq!(files[0].status, "Conflicted");
        assert!(!files[0].staged);
        assert_eq!(files[1].status, "Conflicted");
        assert_eq!(files[2].status, "Modified");
        assert!(files[2].staged);
    }

    #[test]
    fn fallback_local_code_search_finds_matches_and_respects_case() {
        let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src");
        let roots = vec![root.to_string_lossy().to_string()];
        let res = blood_engine::fallback_rust_local_code_search(
            "parse_githelm_deep_link",
            &roots,
            true,
            10,
            4,
        );
        assert!(res.ok);
        assert!(res.files_scanned > 0);
        assert!(!res.matches.is_empty());
        assert!(res.matches.iter().any(|m| m.rel_path.ends_with("lib.rs")));

        let upper_needle = "parse_githelm_deep_link".to_ascii_uppercase();
        let miss = blood_engine::fallback_rust_local_code_search(
            &upper_needle,
            &roots,
            true,
            10,
            4,
        );
        assert!(miss.matches.is_empty());
    }

    #[test]
    fn strips_ansi_extracts_failing_log_excerpt_and_truncates_tail() {
        let colored = "\x1b[32mPASS\x1b[0m src/ok.test.ts\n\x1b[31m##[error]Process completed with exit code 1.\x1b[0m\n";
        let plain = github::strip_ansi_codes(colored);
        assert!(!plain.contains('\x1b'));
        assert!(plain.contains("##[error]Process completed with exit code 1."));

        let log = "line 1\nline 2\n\x1b[31merror[E0425]: cannot find value `foo`\x1b[0m\nline 4\n";
        let (first_err, excerpt) = github::extract_failing_log_excerpt(log, 20);
        assert_eq!(first_err, Some(3));
        assert!(excerpt.contains("error[E0425]: cannot find value `foo`"));
        assert!(!excerpt.contains('\x1b'));

        let no_err_log = "step 1 ok\nstep 2 ok\nstep 3 ok\nstep 4 ok\n";
        let (none_err, tail_excerpt) = github::extract_failing_log_excerpt(no_err_log, 2);
        assert_eq!(none_err, None);
        assert_eq!(tail_excerpt, "step 3 ok\nstep 4 ok");

        let big = "0123456789\n".repeat(40);
        let (capped, total_lines, truncated) = github::truncate_log_preserving_tail(&big, 80);
        assert_eq!(total_lines, 40);
        assert!(truncated);
        assert!(capped.starts_with("[... earlier log lines truncated"));
        assert!(capped.ends_with("0123456789\n"));
    }

    #[test]
    fn parses_workflow_dispatch_yaml_inputs_and_sanitizes_artifact_names() {
        let yaml = r#"
name: Release Build
on:
  push:
    branches: [main]
  workflow_dispatch:
    inputs:
      environment:
        description: 'Target deployment environment'
        required: true
        type: choice
        default: staging
        options:
          - staging
          - production
      dry_run:
        description: "Skip publishing artifacts"
        required: false
        type: boolean
        default: "true"
      tag:
        description: Release tag
        required: false
jobs:
  build:
    runs-on: ubuntu-latest
"#;
        let schema = github::parse_workflow_dispatch_inputs(yaml);
        assert!(schema.supports_dispatch);
        assert_eq!(schema.inputs.len(), 3);
        assert_eq!(schema.inputs[0].name, "environment");
        assert_eq!(schema.inputs[0].input_type, "choice");
        assert!(schema.inputs[0].required);
        assert_eq!(schema.inputs[0].default_value, "staging");
        assert_eq!(schema.inputs[0].options, vec!["staging", "production"]);
        assert_eq!(schema.inputs[1].name, "dry_run");
        assert_eq!(schema.inputs[1].input_type, "boolean");
        assert_eq!(schema.inputs[1].default_value, "true");
        assert_eq!(schema.inputs[2].name, "tag");
        assert_eq!(schema.inputs[2].input_type, "string");

        let no_dispatch = "name: CI\non:\n  push:\n    branches: [main]\n";
        let schema2 = github::parse_workflow_dispatch_inputs(no_dispatch);
        assert!(!schema2.supports_dispatch);
        assert!(schema2.inputs.is_empty());

        assert_eq!(
            github::sanitize_artifact_filename("githelm/win-x64 (setup).msi"),
            "githelm_win-x64__setup_.msi"
        );
        assert_eq!(github::sanitize_artifact_filename("..."), "artifact");
    }

    #[test]
    fn builds_release_asset_upload_urls_and_parses_local_tags() {
        let tpl = "https://uploads.github.com/repos/seanrobertwright/GitHelm/releases/42/assets{?name,label}";
        assert_eq!(
            github::build_asset_upload_url(tpl, "GitHelm 0.3.0.msi"),
            "https://uploads.github.com/repos/seanrobertwright/GitHelm/releases/42/assets?name=GitHelm+0.3.0.msi"
        );

        let raw_tags = "v0.3.0\x1facc280d\x1fWave 8 release\x1f2026-12-31\nv0.2.0\x1fec26576\x1fAuto-updater\x1f2026-12-30\n";
        let tags = local_git::parse_local_tag_list(raw_tags);
        assert_eq!(tags.len(), 2);
        assert_eq!(tags[0].name, "v0.3.0");
        assert_eq!(tags[0].short_sha, "acc280d");
        assert_eq!(tags[0].message, "Wave 8 release");
        assert_eq!(tags[1].date, "2026-12-30");
    }

    #[test]
    fn parses_git_worktree_porcelain_and_remote_list() {
        let wt_raw = "\
worktree E:/Projects/GitHelm
HEAD 5f04edb1234567890
branch refs/heads/main

worktree E:/Projects/GitHelm-wt-agent2
HEAD abcdef1234567890
branch refs/heads/feat/agent-2
locked

worktree E:/Projects/GitHelm-wt-old
HEAD 9999999123456789
detached
prunable gitdir file points to non-existent location
";
        let wts = local_git::parse_worktree_porcelain(wt_raw);
        assert_eq!(wts.len(), 3);
        assert!(wts[0].is_main);
        assert_eq!(wts[0].branch, "main");
        assert_eq!(wts[0].head_sha, "5f04edb");
        assert!(!wts[1].is_main);
        assert!(wts[1].is_locked);
        assert_eq!(wts[1].branch, "feat/agent-2");
        assert!(wts[2].is_detached);
        assert!(wts[2].prunable);

        let remotes_raw = "\
origin\thttps://github.com/seanrobertwright/GitHelm.git (fetch)
origin\thttps://github.com/seanrobertwright/GitHelm.git (push)
upstream\tgit@github.com:org/GitHelm.git (fetch)
upstream\tgit@github.com:org/GitHelm.git (push)
";
        let remotes = local_git::parse_remote_list(remotes_raw);
        assert_eq!(remotes.len(), 2);
        assert_eq!(remotes[0].name, "origin");
        assert_eq!(
            remotes[0].fetch_url,
            "https://github.com/seanrobertwright/GitHelm.git"
        );
        assert_eq!(remotes[1].name, "upstream");
        assert_eq!(remotes[1].push_url, "git@github.com:org/GitHelm.git");
    }

    #[test]
    fn parses_diff_hunks_and_validates_rebase_todo() {
        let raw_diff = "\
diff --git a/demo.txt b/demo.txt
index 1111111..2222222 100644
--- a/demo.txt
+++ b/demo.txt
@@ -1,3 +1,4 @@
 line 1
-line 2
+line 2 edited
+line 2b
 line 3
@@ -20,2 +21,2 @@ fn tail()
 keep
-old tail
+new tail
";
        let hunks = local_git::parse_diff_hunks(raw_diff);
        assert_eq!(hunks.len(), 2);
        assert_eq!(hunks[0].old_start, 1);
        assert_eq!(hunks[0].new_lines, 4);
        assert_eq!(hunks[0].additions, 2);
        assert_eq!(hunks[0].deletions, 1);
        assert!(hunks[0].patch.starts_with("diff --git a/demo.txt b/demo.txt\n"));
        assert!(hunks[0].patch.contains("+line 2b\n"));
        assert!(!hunks[0].patch.contains("new tail"));

        assert_eq!(hunks[1].old_start, 20);
        assert_eq!(hunks[1].additions, 1);
        assert_eq!(hunks[1].deletions, 1);
        assert!(hunks[1].patch.contains("+new tail\n"));
        assert!(!hunks[1].patch.contains("line 2b"));

        // Rebase todo validation
        let bad_squash = vec![models::RebasePlanEntry {
            sha: "abcdef1".to_string(),
            action: "squash".to_string(),
            new_message: None,
        }];
        assert!(local_git::format_rebase_todo(&bad_squash).is_err());

        let bad_reword = vec![models::RebasePlanEntry {
            sha: "abcdef1".to_string(),
            action: "reword".to_string(),
            new_message: Some("   ".to_string()),
        }];
        assert!(local_git::format_rebase_todo(&bad_reword).is_err());

        let good_plan = vec![
            models::RebasePlanEntry {
                sha: "1111111".to_string(),
                action: "reword".to_string(),
                new_message: Some("feat: clean commit".to_string()),
            },
            models::RebasePlanEntry {
                sha: "2222222".to_string(),
                action: "squash".to_string(),
                new_message: None,
            },
            models::RebasePlanEntry {
                sha: "3333333".to_string(),
                action: "drop".to_string(),
                new_message: None,
            },
        ];
        let todo = local_git::format_rebase_todo(&good_plan).unwrap();
        assert_eq!(todo, "reword 1111111\nsquash 2222222\ndrop 3333333\n");
    }

    #[tokio::test]
    async fn stages_unstages_hunks_and_runs_interactive_rebase_in_temp_repo() {
        let dir = std::env::temp_dir().join(format!(
            "githelm-wave92-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let repo = dir.to_string_lossy().to_string();

        let git = |args: &[&str]| {
            let out = std::process::Command::new("git")
                .arg("-C")
                .arg(&repo)
                .args(args)
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "git {:?} failed: {}",
                args,
                String::from_utf8_lossy(&out.stderr)
            );
            String::from_utf8_lossy(&out.stdout).trim().to_string()
        };

        git(&["init"]);
        git(&["config", "user.email", "test@githelm.dev"]);
        git(&["config", "user.name", "GitHelm Test"]);

        let base_content = (1..=20)
            .map(|i| format!("line {i}"))
            .collect::<Vec<_>>()
            .join("\n")
            + "\n";
        std::fs::write(dir.join("notes.txt"), &base_content).unwrap();
        git(&["add", "notes.txt"]);
        git(&["commit", "-m", "chore: base"]);
        let base_sha = git(&["rev-parse", "HEAD"]);

        // Edit two well-separated regions to create 2 hunks
        let edited = base_content
            .replace("line 2\n", "line 2 modified\n")
            .replace("line 18\n", "line 18 modified\n");
        std::fs::write(dir.join("notes.txt"), &edited).unwrap();

        let hunks = local_git::get_local_file_hunks(&repo, "notes.txt")
            .await
            .unwrap();
        assert_eq!(hunks.unstaged.len(), 2);
        assert_eq!(hunks.staged.len(), 0);

        // Stage only hunk #1
        local_git::apply_local_hunk(&repo, &hunks.unstaged[0].patch, "stage")
            .await
            .unwrap();
        let after_stage = local_git::get_local_file_hunks(&repo, "notes.txt")
            .await
            .unwrap();
        assert_eq!(after_stage.staged.len(), 1);
        assert_eq!(after_stage.unstaged.len(), 1);

        // Unstage hunk #1 back
        local_git::apply_local_hunk(&repo, &after_stage.staged[0].patch, "unstage")
            .await
            .unwrap();
        let after_unstage = local_git::get_local_file_hunks(&repo, "notes.txt")
            .await
            .unwrap();
        assert_eq!(after_unstage.staged.len(), 0);
        assert_eq!(after_unstage.unstaged.len(), 2);

        // Commit hunk #1, then commit hunk #2, then a 3rd commit to drop
        local_git::apply_local_hunk(&repo, &after_unstage.unstaged[0].patch, "stage")
            .await
            .unwrap();
        git(&["commit", "-m", "wip: first edit"]);
        git(&["add", "notes.txt"]);
        git(&["commit", "-m", "wip: second edit"]);
        std::fs::write(dir.join("scratch.txt"), "throwaway\n").unwrap();
        git(&["add", "scratch.txt"]);
        git(&["commit", "-m", "wip: drop me"]);

        let state = local_git::get_rebase_state(&repo, Some(3)).await.unwrap();
        assert!(!state.in_progress);
        assert_eq!(state.commits.len(), 3);
        assert_eq!(state.base_commit.as_deref(), Some(base_sha.as_str()));

        // Reword #1, fixup #2 into #1, drop #3
        let plan = vec![
            models::RebasePlanEntry {
                sha: state.commits[0].sha.clone(),
                action: "reword".to_string(),
                new_message: Some("feat: combined edits".to_string()),
            },
            models::RebasePlanEntry {
                sha: state.commits[1].sha.clone(),
                action: "fixup".to_string(),
                new_message: None,
            },
            models::RebasePlanEntry {
                sha: state.commits[2].sha.clone(),
                action: "drop".to_string(),
                new_message: None,
            },
        ];

        let msg = local_git::start_interactive_rebase(&repo, Some(&base_sha), &plan)
            .await
            .unwrap();
        assert!(msg.contains("completed"));

        let log_subjects = git(&["log", "--pretty=%s"]);
        assert_eq!(log_subjects, "feat: combined edits\nchore: base");
        assert!(!dir.join("scratch.txt").exists());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn seals_github_actions_secret_with_nacl_sealed_box_and_parses_security_alerts() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        use crypto_box::{aead::OsRng, SecretKey};

        let sk = SecretKey::generate(&mut OsRng);
        let pk_b64 = STANDARD.encode(sk.public_key().as_bytes());
        let plaintext = "ghp_super_secret_token_2026";
        let sealed_b64 = github::seal_github_secret(&pk_b64, plaintext).unwrap();
        let sealed_bytes = STANDARD.decode(&sealed_b64).unwrap();
        let decrypted = sk.unseal(&sealed_bytes).unwrap();
        assert_eq!(String::from_utf8(decrypted).unwrap(), plaintext);

        assert!(github::seal_github_secret("not-valid-base64!!!", "x").is_err());
        assert!(github::seal_github_secret(&STANDARD.encode([1u8; 16]), "x").is_err());

        let dep_json = serde_json::json!([{
            "number": 7,
            "state": "open",
            "html_url": "https://github.com/o/r/security/dependabot/7",
            "created_at": "2026-12-30T00:00:00Z",
            "dependency": {
                "manifest_path": "package.json",
                "package": { "name": "lodash", "ecosystem": "npm" }
            },
            "security_advisory": { "summary": "Prototype pollution", "severity": "high" }
        }]);
        let dep = github::parse_dependabot_alerts(&dep_json);
        assert_eq!(dep.len(), 1);
        assert_eq!(dep[0].source, "dependabot");
        assert_eq!(dep[0].severity, "high");
        assert_eq!(dep[0].location, "package.json");

        let sec_json = serde_json::json!([{
            "number": 3,
            "state": "open",
            "secret_type": "github_personal_access_token",
            "secret_type_display_name": "GitHub Personal Access Token",
            "validity": "active",
            "html_url": "https://github.com/o/r/security/secret-scanning/3",
            "created_at": "2026-12-31T00:00:00Z"
        }]);
        let sec = github::parse_secret_scanning_alerts(&sec_json);
        assert_eq!(sec.len(), 1);
        assert_eq!(sec[0].severity, "critical");
        assert!(sec[0].detail.contains("active"));

        let code_json = serde_json::json!([{
            "number": 11,
            "state": "open",
            "html_url": "https://github.com/o/r/security/code-scanning/11",
            "created_at": "2026-12-31T01:00:00Z",
            "tool": { "name": "CodeQL" },
            "rule": { "description": "SQL injection", "security_severity_level": "critical" },
            "most_recent_instance": {
                "location": { "path": "src/db.rs", "start_line": 42 },
                "message": { "text": "Unsanitized input in query" }
            }
        }]);
        let code = github::parse_code_scanning_alerts(&code_json);
        assert_eq!(code.len(), 1);
        assert_eq!(code[0].location, "src/db.rs:42");
        assert!(code[0].detail.contains("CodeQL"));

        let merged = github::merge_repo_topics(
            &["rust".to_string(), "old-topic".to_string()],
            &["Tauri".to_string(), "rust".to_string()],
            &["old-topic".to_string()],
        );
        assert_eq!(merged, vec!["rust".to_string(), "tauri".to_string()]);
    }

    #[test]
    fn fallback_symbol_search_extracts_rust_and_ts_symbols() {
        let dir = std::env::temp_dir().join(format!(
            "githelm-wave11-sym-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(dir.join("src")).unwrap();
        std::fs::write(
            dir.join("src/engine.rs"),
            "pub struct BloodServeWorker {}\npub fn invoke_blood_serve() {}\n",
        )
        .unwrap();
        std::fs::write(
            dir.join("src/view.ts"),
            "export interface HelmSymbol {}\nexport async function jumpToSymbol() {}\n",
        )
        .unwrap();

        let res = blood_engine::fallback_symbol_search(
            "blood",
            &[dir.to_string_lossy().to_string()],
            20,
        );
        assert!(res.ok);
        assert_eq!(res.files_scanned, 2);
        assert_eq!(res.symbols.len(), 2);
        assert_eq!(res.symbols[0].kind, "struct");
        assert_eq!(res.symbols[0].name, "BloodServeWorker");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn blood_serve_wrappers_roundtrip_all_phase1_endpoints() {
        assert_eq!(
            blood_engine::format_engine_version_label("blood-0.0.29"),
            "Blood 0.0.29"
        );

        let porcelain = "## main...origin/main [ahead 3, behind 1]\nM  src/lib.rs\nUU conflict.rs\n";
        let (ahead, behind, files) = blood_engine::parse_porcelain_status_with_blood(porcelain).await;
        assert_eq!(ahead, 3);
        assert_eq!(behind, 1);
        assert_eq!(files.len(), 2);
        assert!(files[0].staged);
        assert_eq!(files[1].status, "Conflicted");

        let diff = "diff --git a/a.rs b/a.rs\n--- a/a.rs\n+++ b/a.rs\n@@ -1,2 +1,3 @@\n fn f() {}\n-old\n+new\n+more\n";
        let hunks = blood_engine::parse_diff_hunks_with_blood(diff).await;
        assert_eq!(hunks.len(), 1);
        assert_eq!(hunks[0].additions, 2);
        assert_eq!(hunks[0].deletions, 1);

        let (bot_bucket, bot_prio) = blood_engine::classify_notification_with_blood(
            "subscribed",
            "chore(deps): bump vite from 6.1 to 6.2",
            "PullRequest",
        )
        .await;
        assert_eq!(bot_bucket, "bot");
        assert_eq!(bot_prio, 20);

        if let Some(health) = blood_engine::get_engine_health().await {
            assert!(health.ok);
            assert!(health.engine.starts_with("blood-"));
            assert!(health.capabilities.iter().any(|c| c == "serve"));

            let ci = blood_engine::extract_ci_log_with_blood(
                "ok\n\x1b[31m##[error]boom\x1b[0m\nend\n",
                512 * 1024,
                20,
            )
            .await
            .expect("blood ci-excerpt");
            assert_eq!(ci.first_error_line, Some(2));
            assert!(!ci.truncated);
            assert!(ci.excerpt.contains("##[error]boom"));

            assert_eq!(
                blood_engine::is_newer_semver_with_blood("0.4.0", "v0.5.0").await,
                Some(true)
            );
            assert_eq!(
                blood_engine::is_newer_semver_with_blood("0.4.0", "0.4.0").await,
                Some(false)
            );
        }

        if blood_engine::is_blood_cdylib_loaded() {
            // Exercise the in-process C-ABI buffer-grow retry path with a tiny initial capacity (64 bytes).
            let raw = blood_engine::invoke_blood_cdylib_sync("health", "", 64)
                .expect("in-process cdylib health call");
            assert!(raw.contains("\"ok\":true"));
            assert!(raw.contains("\"blood-0.0.29\""));

            // Exercise Phase 2 Blood parsers & native git-action execution in-process.
            let stashes = blood_engine::parse_stash_list_with_blood(
                "stash@{0}\x1fWIP on main\x1f2m ago\n",
            )
            .await;
            assert_eq!(stashes.len(), 1);
            assert_eq!(stashes[0].stash_ref, "stash@{0}");

            let wts = blood_engine::parse_worktree_porcelain_with_blood(
                "worktree E:/Projects/GitHelm\nHEAD 5f04edb123\nbranch refs/heads/main\n",
            )
            .await;
            assert_eq!(wts.len(), 1);
            assert_eq!(wts[0].branch, "main");

            let todo = blood_engine::format_rebase_todo_with_blood(&[
                crate::models::RebasePlanEntry {
                    sha: "1111111".to_string(),
                    action: "reword".to_string(),
                    new_message: Some("feat: blood".to_string()),
                },
            ])
            .await
            .expect("blood rebase todo");
            assert_eq!(todo, "reword 1111111\n");

            let git_ver = blood_engine::run_git_action_with_blood("", &["--version"], None)
                .await
                .expect("blood git-action available")
                .expect("git --version succeeded");
            assert!(git_ver.to_ascii_lowercase().contains("git version"));

            // Exercise Phase 3 Blood renderers (highlight, side-by-side diff, markdown, ANSI).
            let hl = blood_engine::highlight_code_with_blood(
                "pub fn main() -> u8 { 0 }",
                "main.blood",
                "",
            )
            .await
            .expect("blood highlight");
            assert_eq!(hl["language"], "blood");
            assert!(hl["html"].as_str().unwrap_or("").contains("hljs-keyword"));

            let sbs = blood_engine::render_side_by_side_diff_with_blood(
                "@@ -1,2 +1,2 @@\n-let a = 1;\n+let a = 2;\n",
                "demo.ts",
            )
            .await
            .expect("blood side-by-side-diff");
            assert_eq!(sbs["rows"][1]["kind"], "change");

            let md = blood_engine::render_markdown_with_blood(
                "# Hello Blood\n\n- [x] Done",
                "seanrobertwright",
                "GitHelm",
                "main",
                "README.md",
            )
            .await
            .expect("blood render-markdown");
            assert!(md["html"]
                .as_str()
                .unwrap_or("")
                .contains("<h1 id=\"hello-blood\">Hello Blood</h1>"));

            let ansi = blood_engine::tokenize_ansi_log_with_blood(
                "\x1b[1;31mERROR:\x1b[0m boom\n",
            )
            .await
            .expect("blood tokenize-ansi-log");
            assert_eq!(ansi["first_error_index"], 0);

            // Phase 4 in-process C-ABI verification: SQLite store, resident palette, DPAPI vault & sealed box
            let tmp_dir = std::env::temp_dir().join(format!(
                "githelm_p4_rust_{}",
                std::process::id()
            ));
            let _ = std::fs::create_dir_all(&tmp_dir);
            let db_path = tmp_dir.join("githelm.db").to_string_lossy().to_string();
            let sid = blood_engine::store_open_with_blood(&db_path, 64).expect("store-open");
            assert!(blood_engine::store_put_with_blood(
                &db_path,
                sid,
                "k1",
                "{\"ok\":true}",
                "etag1",
                "2027-01-01T15:00:00Z"
            ));
            assert_eq!(
                blood_engine::store_get_with_blood(&db_path, sid, "k1").as_deref(),
                Some("{\"ok\":true}")
            );
            let indexed = blood_engine::palette_sync_with_blood(
                &db_path,
                sid,
                &[crate::models::SearchCandidate {
                    id: "repo:sean/GitHelm".to_string(),
                    kind: "repo".to_string(),
                    title: "sean/GitHelm".to_string(),
                    subtitle: "Blood cockpit".to_string(),
                    tags: vec!["blood".to_string()],
                }],
            )
            .await
            .expect("palette-sync");
            assert_eq!(indexed, 1);
            let (pal, _) = blood_engine::palette_query_with_blood(&db_path, sid, "gh", 10)
                .await
                .expect("palette-query");
            assert_eq!(pal.matches[0].id, "repo:sean/GitHelm");

            let acc_path = tmp_dir.join("accounts.json").to_string_lossy().to_string();
            let accs = vec![crate::models::Account {
                login: "sean".to_string(),
                name: "Sean".to_string(),
                avatar_url: String::new(),
                html_url: "https://github.com/sean".to_string(),
                auth_source: "pat".to_string(),
                token: "ghp_dpapi_roundtrip_test".to_string(),
            }];
            blood_engine::vault_save_accounts_with_blood(
                &acc_path,
                &Some("sean".to_string()),
                &accs,
            )
            .expect("vault-save-opt")
            .expect("vault-save-ok");
            let (active, loaded) =
                blood_engine::vault_load_accounts_with_blood(&acc_path).expect("vault-load");
            assert_eq!(active.as_deref(), Some("sean"));
            assert_eq!(loaded.len(), 1);
            assert_eq!(loaded[0].token, "ghp_dpapi_roundtrip_test");

            // Phase 5 in-process C-ABI verification: JSON-RPC 2.0 dispatch, AI detection & OAuth/token guards
            let rpc_health = blood_engine::dispatch_jsonrpc_with_blood("health", &serde_json::json!({}))
                .await
                .expect("jsonrpc health");
            assert_eq!(rpc_health["ok"], true);
            let ai_list = blood_engine::detect_ai_providers_with_blood(true, false)
                .await
                .expect("blood ai-detect-providers");
            assert_eq!(ai_list.len(), 6);
            assert!(blood_engine::verify_token_user_with_blood("   ")
                .await
                .expect("verify-token-opt")
                .is_err());
            assert!(blood_engine::start_device_flow_with_blood("")
                .await
                .expect("oauth-device-start-opt")
                .is_err());

            let _ = std::fs::remove_dir_all(&tmp_dir);
        }
    }
}
