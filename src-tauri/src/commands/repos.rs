use crate::models::{
    BatchRepoOpResult, CloudFileContent, CodeSearchHit, CommitDetail, CommitSummary, FileEntry,
    GeneratedReleaseNotes, GistItem, ReleaseAsset, ReleaseItem, RepoInsightsBundle, RepoRefItem,
    RepoSecretsBundle, RepoSecurityBundle, RepoSocialState, RepoSummary, UserProfileBundle,
    WikiPage,
};
use crate::AppState;
use tauri::State;

#[tauri::command]
pub async fn get_my_repos(state: State<'_, AppState>) -> Result<Vec<RepoSummary>, String> {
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
pub async fn search_github_repos(
    query: String,
    state: State<'_, AppState>,
) -> Result<Vec<RepoSummary>, String> {
    let tok = state.active_token();
    state.github.search_repos(&query, tok.as_deref()).await
}

#[tauri::command]
pub async fn get_trending_repos(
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
pub async fn get_repo_overview(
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
pub async fn list_repo_files(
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
pub async fn read_cloud_file(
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
pub async fn save_cloud_file_edit(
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
pub async fn create_github_repo(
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
pub async fn fork_github_repo(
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
pub async fn update_github_repo(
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
pub async fn delete_github_repo(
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
pub async fn list_repo_refs(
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
pub async fn list_repo_commits(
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
pub async fn get_commit_detail(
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
pub async fn get_repo_social_state(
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
pub async fn set_repo_starred(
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
pub async fn set_repo_watching(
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
pub async fn get_user_profile(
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
pub async fn search_github_code(
    query: String,
    state: State<'_, AppState>,
) -> Result<Vec<CodeSearchHit>, String> {
    let tok = state.active_token();
    state.github.search_code(&query, tok.as_deref()).await
}

#[tauri::command]
pub async fn get_repo_insights(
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
pub async fn list_wiki_pages(
    owner: String,
    repo: String,
    state: State<'_, AppState>,
) -> Result<Vec<WikiPage>, String> {
    state.github.fetch_wiki_pages(&owner, &repo).await
}

#[tauri::command]
pub async fn get_repo_releases(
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
pub async fn generate_repo_release_notes(
    owner: String,
    repo: String,
    tag_name: String,
    target_commitish: Option<String>,
    previous_tag_name: Option<String>,
    state: State<'_, AppState>,
) -> Result<GeneratedReleaseNotes, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to generate release notes.".to_string())?;
    state
        .github
        .generate_release_notes(
            &owner,
            &repo,
            &tag_name,
            target_commitish.as_deref(),
            previous_tag_name.as_deref(),
            &tok,
        )
        .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn create_repo_release(
    owner: String,
    repo: String,
    tag_name: String,
    name: String,
    body: String,
    target_commitish: Option<String>,
    draft: bool,
    prerelease: bool,
    state: State<'_, AppState>,
) -> Result<ReleaseItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to create a release.".to_string())?;
    state
        .github
        .create_release(
            &owner,
            &repo,
            &tag_name,
            &name,
            &body,
            target_commitish.as_deref(),
            draft,
            prerelease,
            &tok,
        )
        .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn update_repo_release(
    owner: String,
    repo: String,
    release_id: u64,
    tag_name: Option<String>,
    name: Option<String>,
    body: Option<String>,
    draft: Option<bool>,
    prerelease: Option<bool>,
    state: State<'_, AppState>,
) -> Result<ReleaseItem, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to update a release.".to_string())?;
    state
        .github
        .update_release(
            &owner,
            &repo,
            release_id,
            tag_name.as_deref(),
            name.as_deref(),
            body.as_deref(),
            draft,
            prerelease,
            &tok,
        )
        .await
}

#[tauri::command]
pub async fn delete_repo_release(
    owner: String,
    repo: String,
    release_id: u64,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to delete a release.".to_string())?;
    state
        .github
        .delete_release(&owner, &repo, release_id, &tok)
        .await
}

#[tauri::command]
pub async fn upload_repo_release_asset(
    upload_url: String,
    file_path: String,
    state: State<'_, AppState>,
) -> Result<ReleaseAsset, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to upload release assets.".to_string())?;
    state
        .github
        .upload_release_asset(&upload_url, &file_path, &tok)
        .await
}

#[tauri::command]
pub async fn get_my_gists(state: State<'_, AppState>) -> Result<Vec<GistItem>, String> {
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
pub async fn create_new_gist(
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
pub async fn get_repo_security_bundle(
    owner: String,
    repo: String,
    state_filter: Option<String>,
    state: State<'_, AppState>,
) -> Result<RepoSecurityBundle, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to view security alerts.".to_string())?;
    state
        .github
        .get_repo_security_bundle(&owner, &repo, state_filter.as_deref(), &tok)
        .await
}

#[tauri::command]
pub async fn update_repo_security_alert(
    owner: String,
    repo: String,
    source: String,
    number: u64,
    alert_state: String,
    reason: Option<String>,
    comment: Option<String>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to triage security alerts.".to_string())?;
    state
        .github
        .update_security_alert(
            &owner,
            &repo,
            &source,
            number,
            &alert_state,
            reason.as_deref(),
            comment.as_deref(),
            &tok,
        )
        .await
}

#[tauri::command]
pub async fn get_repo_secrets_bundle(
    owner: String,
    repo: String,
    environment: Option<String>,
    state: State<'_, AppState>,
) -> Result<RepoSecretsBundle, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to manage Actions secrets and variables.".to_string())?;
    state
        .github
        .get_repo_secrets_bundle(&owner, &repo, environment.as_deref(), &tok)
        .await
}

#[tauri::command]
pub async fn upsert_repo_actions_secret(
    owner: String,
    repo: String,
    environment: Option<String>,
    name: String,
    value: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to manage Actions secrets.".to_string())?;
    state
        .github
        .upsert_actions_secret(&owner, &repo, environment.as_deref(), &name, &value, &tok)
        .await
}

#[tauri::command]
pub async fn delete_repo_actions_secret(
    owner: String,
    repo: String,
    environment: Option<String>,
    name: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to delete Actions secrets.".to_string())?;
    state
        .github
        .delete_actions_secret(&owner, &repo, environment.as_deref(), &name, &tok)
        .await
}

#[tauri::command]
pub async fn upsert_repo_actions_variable(
    owner: String,
    repo: String,
    environment: Option<String>,
    name: String,
    value: String,
    is_update: bool,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to manage Actions variables.".to_string())?;
    state
        .github
        .upsert_actions_variable(
            &owner,
            &repo,
            environment.as_deref(),
            &name,
            &value,
            is_update,
            &tok,
        )
        .await
}

#[tauri::command]
pub async fn delete_repo_actions_variable(
    owner: String,
    repo: String,
    environment: Option<String>,
    name: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to delete Actions variables.".to_string())?;
    state
        .github
        .delete_actions_variable(&owner, &repo, environment.as_deref(), &name, &tok)
        .await
}

#[tauri::command]
pub async fn batch_update_github_topics(
    repos: Vec<String>,
    add_topics: Vec<String>,
    remove_topics: Vec<String>,
    state: State<'_, AppState>,
) -> Result<Vec<BatchRepoOpResult>, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to update repository topics.".to_string())?;
    Ok(state
        .github
        .batch_update_repo_topics(&repos, &add_topics, &remove_topics, &tok)
        .await)
}

#[tauri::command]
pub async fn list_my_orgs_and_projects(
    state: State<'_, AppState>,
) -> Result<crate::models::MyOrgsAndProjectsBundle, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to view organizations and GitHub Projects v2.".to_string())?;
    state.github.list_my_orgs_and_projects(&tok).await
}

#[tauri::command]
pub async fn get_org_command_bundle(
    org_login: String,
    state: State<'_, AppState>,
) -> Result<crate::models::OrgCommandBundle, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to load organization command view.".to_string())?;
    state.github.get_org_command_bundle(&org_login, &tok).await
}

#[tauri::command]
pub async fn get_project_v2_board(
    owner_login: String,
    owner_kind: String,
    project_number: u64,
    state: State<'_, AppState>,
) -> Result<crate::models::ProjectV2Board, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to open GitHub Projects v2 boards.".to_string())?;
    state
        .github
        .get_project_v2_board(&owner_login, &owner_kind, project_number, &tok)
        .await
}
