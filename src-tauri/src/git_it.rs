use crate::blood_engine;
use crate::models::{GitItDocument, GitItHit};

pub async fn fetch_hits(
    owner: &str,
    repo: &str,
    token: &str,
) -> Result<(GitItDocument, Option<String>), String> {
    blood_engine::gitit_remote_fetch_with_blood(owner, repo, token)
        .await
        .unwrap_or_else(|| Err("Blood engine unavailable for Git-It fetch.".to_string()))
}

pub async fn upsert_hit(
    owner: &str,
    repo: &str,
    token: &str,
    incoming: GitItHit,
) -> Result<GitItDocument, String> {
    let now = blood_engine::utc_rfc3339_now();
    blood_engine::gitit_remote_upsert_with_blood(owner, repo, token, &incoming, &now)
        .await
        .unwrap_or_else(|| Err("Blood engine unavailable for Git-It upsert.".to_string()))
}

pub async fn remove_hit(
    owner: &str,
    repo: &str,
    token: &str,
    full_name: &str,
) -> Result<GitItDocument, String> {
    blood_engine::gitit_remote_remove_with_blood(owner, repo, token, full_name)
        .await
        .unwrap_or_else(|| Err("Blood engine unavailable for Git-It remove.".to_string()))
}
