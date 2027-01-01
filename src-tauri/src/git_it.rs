use crate::models::{GitItDocument, GitItHit};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{Client, StatusCode};

const HITS_PATH: &str = "hits.json";
const MAX_ATTEMPTS: usize = 4;

fn build_client() -> Result<Client, String> {
    Client::builder()
        .user_agent("GitHelm/0.1.0")
        .build()
        .map_err(|e| e.to_string())
}

pub async fn fetch_hits(
    owner: &str,
    repo: &str,
    token: &str,
) -> Result<(GitItDocument, Option<String>), String> {
    if let Some(res) = crate::blood_engine::gitit_remote_fetch_with_blood(owner, repo, token).await
    {
        return res;
    }
    if owner.trim().is_empty() || repo.trim().is_empty() {
        return Err("Configure your Git-It owner and bookmarks repo (e.g. my-hits) in Settings.".to_string());
    }
    if token.trim().is_empty() {
        return Err("Sign in to GitHub to sync your private Git-It bookmarks repo.".to_string());
    }

    let client = build_client()?;
    let url = format!(
        "https://api.github.com/repos/{}/{}/contents/{}",
        owner.trim(),
        repo.trim(),
        HITS_PATH
    );

    let res = client
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .bearer_auth(token.trim())
        .send()
        .await
        .map_err(|e| format!("Could not reach GitHub: {e}"))?;

    if res.status() == StatusCode::NOT_FOUND {
        return Ok((
            GitItDocument {
                version: 1,
                hits: Vec::new(),
            },
            None,
        ));
    }
    if !res.status().is_success() {
        return Err(format!(
            "Reading {}/{}/{} failed (HTTP {}).",
            owner,
            repo,
            HITS_PATH,
            res.status()
        ));
    }

    let meta: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
    let sha = meta["sha"].as_str().map(|s| s.to_string());
    let b64_raw = if meta["encoding"].as_str() == Some("base64") {
        meta["content"].as_str().unwrap_or("").to_string()
    } else if let Some(ref blob_sha) = sha {
        let blob_url = format!(
            "https://api.github.com/repos/{}/{}/git/blobs/{}",
            owner.trim(),
            repo.trim(),
            blob_sha
        );
        let bres = client
            .get(&blob_url)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .bearer_auth(token.trim())
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let bjson: serde_json::Value = bres.json().await.map_err(|e| e.to_string())?;
        bjson["content"].as_str().unwrap_or("").to_string()
    } else {
        String::new()
    };

    let cleaned: String = b64_raw.chars().filter(|c| !c.is_whitespace()).collect();
    let decoded = STANDARD
        .decode(cleaned)
        .map_err(|_| "hits.json base64 could not be decoded.".to_string())?;
    let text = String::from_utf8(decoded).map_err(|_| "hits.json is not valid UTF-8.".to_string())?;
    let doc: GitItDocument =
        serde_json::from_str(&text).map_err(|e| format!("hits.json parse error: {e}"))?;

    Ok((doc, sha))
}

pub async fn upsert_hit(
    owner: &str,
    repo: &str,
    token: &str,
    incoming: GitItHit,
) -> Result<GitItDocument, String> {
    let now = chrono::Utc::now().to_rfc3339();
    if let Some(res) =
        crate::blood_engine::gitit_remote_upsert_with_blood(owner, repo, token, &incoming, &now)
            .await
    {
        return res;
    }
    mutate_hits_with_retry(
        owner,
        repo,
        token,
        &format!("GitHelm / Git It: {}", incoming.full_name),
        move |doc| {
            let now = chrono::Utc::now().to_rfc3339();
            if let Some(updated) =
                crate::blood_engine::gitit_upsert_hit_with_blood(doc, &incoming, &now)
            {
                *doc = updated;
                return;
            }
            let lower = incoming.full_name.to_ascii_lowercase();
            if let Some(existing) = doc
                .hits
                .iter_mut()
                .find(|h| h.full_name.to_ascii_lowercase() == lower)
            {
                if !incoming.description.is_empty() {
                    existing.description = incoming.description.clone();
                }
                existing.tags = incoming.tags.clone();
                existing.collection = incoming.collection.clone();
                existing.note = incoming.note.clone();
                existing.unread = incoming.unread;
                existing.pinned = incoming.pinned;
            } else {
                let mut fresh = incoming.clone();
                if fresh.added_at.is_empty() {
                    fresh.added_at = chrono::Utc::now().to_rfc3339();
                }
                if fresh.url.is_empty() {
                    fresh.url = format!("https://github.com/{}", fresh.full_name);
                }
                doc.hits.insert(0, fresh);
            }
        },
    )
    .await
}

pub async fn remove_hit(
    owner: &str,
    repo: &str,
    token: &str,
    full_name: &str,
) -> Result<GitItDocument, String> {
    if let Some(res) =
        crate::blood_engine::gitit_remote_remove_with_blood(owner, repo, token, full_name).await
    {
        return res;
    }
    let target = full_name.to_ascii_lowercase();
    mutate_hits_with_retry(
        owner,
        repo,
        token,
        &format!("GitHelm: remove {full_name}"),
        move |doc| {
            if let Some(updated) = crate::blood_engine::gitit_remove_hit_with_blood(doc, &target) {
                *doc = updated;
                return;
            }
            doc.hits
                .retain(|h| h.full_name.to_ascii_lowercase() != target);
        },
    )
    .await
}

async fn mutate_hits_with_retry<F>(
    owner: &str,
    repo: &str,
    token: &str,
    commit_msg: &str,
    mutator: F,
) -> Result<GitItDocument, String>
where
    F: Fn(&mut GitItDocument),
{
    let client = build_client()?;
    let url = format!(
        "https://api.github.com/repos/{}/{}/contents/{}",
        owner.trim(),
        repo.trim(),
        HITS_PATH
    );

    for attempt in 1..=MAX_ATTEMPTS {
        let (mut doc, sha) = fetch_hits(owner, repo, token).await?;
        mutator(&mut doc);
        let serialized =
            serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())? + "\n";
        let content_b64 = STANDARD.encode(serialized.as_bytes());

        let mut payload = serde_json::json!({
            "message": commit_msg,
            "content": content_b64,
        });
        if let Some(s) = sha {
            payload["sha"] = serde_json::Value::String(s);
        }

        let res = client
            .put(&url)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .bearer_auth(token.trim())
            .json(&payload)
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if res.status().is_success() {
            return Ok(doc);
        }
        let conflict =
            res.status() == StatusCode::CONFLICT || res.status() == StatusCode::UNPROCESSABLE_ENTITY;
        if !conflict || attempt == MAX_ATTEMPTS {
            return Err(format!("Saving hits.json failed (HTTP {}).", res.status()));
        }
    }

    Err("hits.json kept changing concurrently. Try again.".to_string())
}
