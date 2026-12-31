use crate::models::{GitItDocument, GitItHit};
use crate::{git_it, AppState};
use tauri::State;

fn resolve_git_it_target(state: &State<'_, AppState>) -> Result<(String, String), String> {
    let s = state.settings.lock().map_err(|e| e.to_string())?;
    let eff_owner = if !s.git_it_owner.trim().is_empty() {
        s.git_it_owner.clone()
    } else {
        state
            .active_account()
            .map(|a| a.login)
            .unwrap_or_default()
    };
    Ok((eff_owner, s.git_it_repo.clone()))
}

#[tauri::command]
pub async fn get_git_it_hits(state: State<'_, AppState>) -> Result<GitItDocument, String> {
    let (owner, repo) = resolve_git_it_target(&state)?;
    let Some(tok) = state.active_token() else {
        return Ok(state.cache.get("git_it_hits").unwrap_or(GitItDocument {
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
pub async fn save_git_it_hit(
    hit: GitItHit,
    state: State<'_, AppState>,
) -> Result<GitItDocument, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to save Git-It bookmarks.".to_string())?;
    let (owner, repo) = resolve_git_it_target(&state)?;
    let doc = git_it::upsert_hit(&owner, &repo, &tok, hit).await?;
    state.cache.put("git_it_hits", &doc);
    Ok(doc)
}

#[tauri::command]
pub async fn delete_git_it_hit(
    full_name: String,
    state: State<'_, AppState>,
) -> Result<GitItDocument, String> {
    let tok = state
        .active_token()
        .ok_or_else(|| "Sign in to remove Git-It bookmarks.".to_string())?;
    let (owner, repo) = resolve_git_it_target(&state)?;
    let doc = git_it::remove_hit(&owner, &repo, &tok, &full_name).await?;
    state.cache.put("git_it_hits", &doc);
    Ok(doc)
}
