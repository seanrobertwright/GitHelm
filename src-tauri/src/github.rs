use crate::models::{
    CloudFileContent, CommentItem, FileEntry, GistItem, IssueItem, LabelInfo, NotificationItem,
    PrDetail, PrFileDiff, RateLimitInfo, ReleaseAsset, ReleaseItem, RepoSummary, WorkflowJobItem,
    WorkflowRunItem, WorkflowStepItem,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{Client, Method, Response};
use serde_json::Value;
use std::sync::Mutex;

pub struct GitHubApi {
    client: Client,
    pub rate_limit: Mutex<RateLimitInfo>,
}

impl GitHubApi {
    pub fn new() -> Self {
        let client = Client::builder()
            .user_agent("GitHelm/0.1.0")
            .build()
            .expect("reqwest client");
        Self {
            client,
            rate_limit: Mutex::new(RateLimitInfo {
                limit: 60,
                remaining: 60,
                reset_epoch: 0,
            }),
        }
    }

    pub fn current_rate_limit(&self) -> RateLimitInfo {
        self.rate_limit
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    fn record_headers(&self, res: &Response) {
        let headers = res.headers();
        let limit = headers
            .get("x-ratelimit-limit")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok());
        let remaining = headers
            .get("x-ratelimit-remaining")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok());
        let reset = headers
            .get("x-ratelimit-reset")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok());

        if let (Some(l), Some(rem)) = (limit, remaining) {
            if let Ok(mut g) = self.rate_limit.lock() {
                g.limit = l;
                g.remaining = rem;
                if let Some(rst) = reset {
                    g.reset_epoch = rst;
                }
            }
        }
    }

    async fn request_json(
        &self,
        method: Method,
        path_or_url: &str,
        token: Option<&str>,
        body: Option<Value>,
    ) -> Result<Value, String> {
        let url = if path_or_url.starts_with("https://") {
            path_or_url.to_string()
        } else {
            format!("https://api.github.com{}", path_or_url)
        };

        let mut req = self
            .client
            .request(method, &url)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28");

        if let Some(tok) = token {
            if !tok.trim().is_empty() {
                req = req.bearer_auth(tok.trim());
            }
        }
        if let Some(b) = body {
            req = req.json(&b);
        }

        let res = req
            .send()
            .await
            .map_err(|e| format!("Network error contacting GitHub: {e}"))?;
        self.record_headers(&res);

        let status = res.status();
        let text = res.text().await.unwrap_or_default();
        if !status.is_success() {
            let detail = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|v| v["message"].as_str().map(|s| s.to_string()))
                .unwrap_or(text);
            return Err(format!("GitHub HTTP {}: {}", status.as_u16(), detail));
        }

        if text.trim().is_empty() {
            Ok(Value::Null)
        } else {
            serde_json::from_str::<Value>(&text).map_err(|e| e.to_string())
        }
    }

    pub async fn list_my_repos(&self, token: &str) -> Result<Vec<RepoSummary>, String> {
        let val = self
            .request_json(
                Method::GET,
                "/user/repos?sort=updated&per_page=80&affiliation=owner,collaborator,organization_member",
                Some(token),
                None,
            )
            .await?;
        Ok(val
            .as_array()
            .map(|arr| arr.iter().map(parse_repo).collect())
            .unwrap_or_default())
    }

    pub async fn search_repos(
        &self,
        query: &str,
        token: Option<&str>,
    ) -> Result<Vec<RepoSummary>, String> {
        let encoded = urlencoding_simple(query.trim());
        let val = self
            .request_json(
                Method::GET,
                &format!("/search/repositories?q={encoded}&sort=stars&order=desc&per_page=30"),
                token,
                None,
            )
            .await?;
        Ok(val["items"]
            .as_array()
            .map(|arr| arr.iter().map(parse_repo).collect())
            .unwrap_or_default())
    }

    pub async fn fetch_trending_repos(
        &self,
        language: Option<&str>,
        token: Option<&str>,
    ) -> Result<Vec<RepoSummary>, String> {
        let since = (chrono::Utc::now() - chrono::Duration::days(14))
            .format("%Y-%m-%d")
            .to_string();
        let mut q = format!("created:>{since} stars:>15");
        if let Some(lang) = language {
            if !lang.trim().is_empty() && lang != "all" {
                q.push_str(&format!(" language:{}", lang.trim()));
            }
        }
        self.search_repos(&q, token).await
    }

    pub async fn get_repo(
        &self,
        owner: &str,
        repo: &str,
        token: Option<&str>,
    ) -> Result<RepoSummary, String> {
        let val = self
            .request_json(Method::GET, &format!("/repos/{owner}/{repo}"), token, None)
            .await?;
        Ok(parse_repo(&val))
    }

    pub async fn list_repo_contents(
        &self,
        owner: &str,
        repo: &str,
        path: &str,
        git_ref: Option<&str>,
        token: Option<&str>,
    ) -> Result<Vec<FileEntry>, String> {
        let clean = path.trim_matches('/');
        let mut endpoint = if clean.is_empty() {
            format!("/repos/{owner}/{repo}/contents")
        } else {
            format!("/repos/{owner}/{repo}/contents/{clean}")
        };
        if let Some(r) = git_ref {
            if !r.trim().is_empty() {
                endpoint.push_str(&format!("?ref={}", urlencoding_simple(r.trim())));
            }
        }
        let val = self.request_json(Method::GET, &endpoint, token, None).await?;
        let mut items: Vec<FileEntry> = val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| FileEntry {
                        name: str_field(v, "name"),
                        path: str_field(v, "path"),
                        kind: str_field(v, "type"),
                        size: v["size"].as_u64().unwrap_or(0),
                        sha: str_field(v, "sha"),
                        html_url: str_field(v, "html_url"),
                    })
                    .collect()
            })
            .unwrap_or_default();

        items.sort_by(|a, b| {
            let a_dir = a.kind == "dir";
            let b_dir = b.kind == "dir";
            b_dir
                .cmp(&a_dir)
                .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
        });
        Ok(items)
    }

    pub async fn get_cloud_file(
        &self,
        owner: &str,
        repo: &str,
        path: &str,
        token: Option<&str>,
    ) -> Result<CloudFileContent, String> {
        let clean = path.trim_matches('/');
        let endpoint = if clean.eq_ignore_ascii_case("__README__") {
            format!("/repos/{owner}/{repo}/readme")
        } else {
            format!("/repos/{owner}/{repo}/contents/{clean}")
        };
        let val = self.request_json(Method::GET, &endpoint, token, None).await?;
        let encoding = str_field(&val, "encoding");
        let raw_b64 = str_field(&val, "content");
        let content = if encoding == "base64" {
            let stripped: String = raw_b64.chars().filter(|c| !c.is_whitespace()).collect();
            STANDARD
                .decode(stripped)
                .ok()
                .map(|bytes| String::from_utf8_lossy(&bytes).to_string())
                .unwrap_or_default()
        } else {
            raw_b64
        };
        Ok(CloudFileContent {
            name: str_field(&val, "name"),
            path: str_field(&val, "path"),
            sha: str_field(&val, "sha"),
            size: val["size"].as_u64().unwrap_or(0),
            content,
            encoding,
            html_url: str_field(&val, "html_url"),
        })
    }

    pub async fn save_cloud_file(
        &self,
        owner: &str,
        repo: &str,
        path: &str,
        content: &str,
        sha: Option<&str>,
        commit_message: &str,
        token: &str,
    ) -> Result<String, String> {
        let clean = path.trim_matches('/');
        let b64 = STANDARD.encode(content.as_bytes());
        let mut payload = serde_json::json!({
            "message": if commit_message.trim().is_empty() {
                format!("Update {clean} via GitHelm")
            } else {
                commit_message.trim().to_string()
            },
            "content": b64,
        });
        if let Some(s) = sha {
            if !s.trim().is_empty() {
                payload["sha"] = Value::String(s.trim().to_string());
            }
        }
        let val = self
            .request_json(
                Method::PUT,
                &format!("/repos/{owner}/{repo}/contents/{clean}"),
                Some(token),
                Some(payload),
            )
            .await?;
        Ok(str_field(&val["content"], "sha"))
    }

    pub async fn create_repo(
        &self,
        name: &str,
        description: &str,
        private: bool,
        token: &str,
    ) -> Result<RepoSummary, String> {
        let val = self
            .request_json(
                Method::POST,
                "/user/repos",
                Some(token),
                Some(serde_json::json!({
                    "name": name.trim(),
                    "description": description.trim(),
                    "private": private,
                    "auto_init": true
                })),
            )
            .await?;
        Ok(parse_repo(&val))
    }

    pub async fn fork_repo(
        &self,
        owner: &str,
        repo: &str,
        token: &str,
    ) -> Result<RepoSummary, String> {
        let val = self
            .request_json(
                Method::POST,
                &format!("/repos/{owner}/{repo}/forks"),
                Some(token),
                Some(serde_json::json!({})),
            )
            .await?;
        Ok(parse_repo(&val))
    }

    pub async fn update_repo_settings(
        &self,
        owner: &str,
        repo: &str,
        new_name: Option<&str>,
        description: Option<&str>,
        private: Option<bool>,
        token: &str,
    ) -> Result<RepoSummary, String> {
        let mut patch = serde_json::Map::new();
        if let Some(n) = new_name {
            if !n.trim().is_empty() {
                patch.insert("name".to_string(), Value::String(n.trim().to_string()));
            }
        }
        if let Some(d) = description {
            patch.insert("description".to_string(), Value::String(d.to_string()));
        }
        if let Some(p) = private {
            patch.insert("private".to_string(), Value::Bool(p));
        }
        let val = self
            .request_json(
                Method::PATCH,
                &format!("/repos/{owner}/{repo}"),
                Some(token),
                Some(Value::Object(patch)),
            )
            .await?;
        Ok(parse_repo(&val))
    }

    pub async fn delete_repo(&self, owner: &str, repo: &str, token: &str) -> Result<(), String> {
        self.request_json(
            Method::DELETE,
            &format!("/repos/{owner}/{repo}"),
            Some(token),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn list_repo_issues(
        &self,
        owner: &str,
        repo: &str,
        state: &str,
        include_prs: bool,
        token: Option<&str>,
    ) -> Result<Vec<IssueItem>, String> {
        let st = if state.is_empty() { "open" } else { state };
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/issues?state={st}&per_page=50"),
                token,
                None,
            )
            .await?;
        let full = format!("{owner}/{repo}");
        Ok(val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| parse_issue(v, &full))
                    .filter(|i| include_prs || !i.is_pr)
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn list_my_attention_items(
        &self,
        login: &str,
        token: &str,
    ) -> Result<Vec<IssueItem>, String> {
        let q = urlencoding_simple(&format!("involves:{login} is:open"));
        let val = self
            .request_json(
                Method::GET,
                &format!("/search/issues?q={q}&sort=updated&per_page=25"),
                Some(token),
                None,
            )
            .await?;
        Ok(val["items"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| {
                        let repo_url = str_field(v, "repository_url");
                        let full = repo_url
                            .strip_prefix("https://api.github.com/repos/")
                            .unwrap_or("")
                            .to_string();
                        parse_issue(v, &full)
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn get_issue_comments(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        token: Option<&str>,
    ) -> Result<Vec<CommentItem>, String> {
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/issues/{number}/comments?per_page=60"),
                token,
                None,
            )
            .await?;
        Ok(val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| CommentItem {
                        id: v["id"].as_u64().unwrap_or(0),
                        user_login: str_field(&v["user"], "login"),
                        user_avatar: str_field(&v["user"], "avatar_url"),
                        body: str_field(v, "body"),
                        created_at: str_field(v, "created_at"),
                        path: None,
                        line: None,
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn create_issue(
        &self,
        owner: &str,
        repo: &str,
        title: &str,
        body: &str,
        labels: &[String],
        token: &str,
    ) -> Result<IssueItem, String> {
        let val = self
            .request_json(
                Method::POST,
                &format!("/repos/{owner}/{repo}/issues"),
                Some(token),
                Some(serde_json::json!({
                    "title": title.trim(),
                    "body": body,
                    "labels": labels
                })),
            )
            .await?;
        Ok(parse_issue(&val, &format!("{owner}/{repo}")))
    }

    pub async fn add_issue_comment(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        body: &str,
        token: &str,
    ) -> Result<CommentItem, String> {
        let v = self
            .request_json(
                Method::POST,
                &format!("/repos/{owner}/{repo}/issues/{number}/comments"),
                Some(token),
                Some(serde_json::json!({ "body": body })),
            )
            .await?;
        Ok(CommentItem {
            id: v["id"].as_u64().unwrap_or(0),
            user_login: str_field(&v["user"], "login"),
            user_avatar: str_field(&v["user"], "avatar_url"),
            body: str_field(&v, "body"),
            created_at: str_field(&v, "created_at"),
            path: None,
            line: None,
        })
    }

    pub async fn set_issue_state(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        state: &str,
        token: &str,
    ) -> Result<IssueItem, String> {
        let val = self
            .request_json(
                Method::PATCH,
                &format!("/repos/{owner}/{repo}/issues/{number}"),
                Some(token),
                Some(serde_json::json!({ "state": state })),
            )
            .await?;
        Ok(parse_issue(&val, &format!("{owner}/{repo}")))
    }

    pub async fn list_repo_labels(
        &self,
        owner: &str,
        repo: &str,
        token: Option<&str>,
    ) -> Result<Vec<LabelInfo>, String> {
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/labels?per_page=100"),
                token,
                None,
            )
            .await?;
        Ok(val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|l| LabelInfo {
                        name: str_field(l, "name"),
                        color: str_field(l, "color"),
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn set_issue_labels(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        labels: &[String],
        token: &str,
    ) -> Result<IssueItem, String> {
        let val = self
            .request_json(
                Method::PATCH,
                &format!("/repos/{owner}/{repo}/issues/{number}"),
                Some(token),
                Some(serde_json::json!({ "labels": labels })),
            )
            .await?;
        Ok(parse_issue(&val, &format!("{owner}/{repo}")))
    }

    pub async fn list_repo_prs(
        &self,
        owner: &str,
        repo: &str,
        state: &str,
        token: Option<&str>,
    ) -> Result<Vec<IssueItem>, String> {
        let st = if state.is_empty() { "open" } else { state };
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/pulls?state={st}&per_page=40"),
                token,
                None,
            )
            .await?;
        let full = format!("{owner}/{repo}");
        Ok(val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| {
                        let mut item = parse_issue(v, &full);
                        item.is_pr = true;
                        item
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn get_pr_detail(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        token: Option<&str>,
    ) -> Result<PrDetail, String> {
        let v = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/pulls/{number}"),
                token,
                None,
            )
            .await?;
        Ok(PrDetail {
            number: v["number"].as_u64().unwrap_or(number),
            title: str_field(&v, "title"),
            state: str_field(&v, "state"),
            draft: v["draft"].as_bool().unwrap_or(false),
            merged: v["merged"].as_bool().unwrap_or(false),
            mergeable: v["mergeable"].as_bool(),
            body: str_field(&v, "body"),
            user_login: str_field(&v["user"], "login"),
            user_avatar: str_field(&v["user"], "avatar_url"),
            head_ref: str_field(&v["head"], "ref"),
            base_ref: str_field(&v["base"], "ref"),
            additions: v["additions"].as_u64().unwrap_or(0),
            deletions: v["deletions"].as_u64().unwrap_or(0),
            changed_files: v["changed_files"].as_u64().unwrap_or(0),
            created_at: str_field(&v, "created_at"),
            updated_at: str_field(&v, "updated_at"),
            html_url: str_field(&v, "html_url"),
        })
    }

    pub async fn list_pr_files(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        token: Option<&str>,
    ) -> Result<Vec<PrFileDiff>, String> {
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/pulls/{number}/files?per_page=100"),
                token,
                None,
            )
            .await?;
        Ok(val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| PrFileDiff {
                        filename: str_field(v, "filename"),
                        status: str_field(v, "status"),
                        additions: v["additions"].as_u64().unwrap_or(0),
                        deletions: v["deletions"].as_u64().unwrap_or(0),
                        patch: str_field(v, "patch"),
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn list_pr_review_comments(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        token: Option<&str>,
    ) -> Result<Vec<CommentItem>, String> {
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/pulls/{number}/comments?per_page=80"),
                token,
                None,
            )
            .await?;
        Ok(val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| CommentItem {
                        id: v["id"].as_u64().unwrap_or(0),
                        user_login: str_field(&v["user"], "login"),
                        user_avatar: str_field(&v["user"], "avatar_url"),
                        body: str_field(v, "body"),
                        created_at: str_field(v, "created_at"),
                        path: v["path"].as_str().map(|s| s.to_string()),
                        line: v["line"].as_u64().or_else(|| v["original_line"].as_u64()),
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn submit_pr_review(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        event: &str, // "APPROVE" | "REQUEST_CHANGES" | "COMMENT"
        body: &str,
        token: &str,
    ) -> Result<(), String> {
        self.request_json(
            Method::POST,
            &format!("/repos/{owner}/{repo}/pulls/{number}/reviews"),
            Some(token),
            Some(serde_json::json!({
                "event": event,
                "body": body,
            })),
        )
        .await?;
        Ok(())
    }

    pub async fn add_pr_line_comment(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        path: &str,
        line: u64,
        body: &str,
        token: &str,
    ) -> Result<(), String> {
        let pr = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/pulls/{number}"),
                Some(token),
                None,
            )
            .await?;
        let commit_id = str_field(&pr["head"], "sha");
        self.request_json(
            Method::POST,
            &format!("/repos/{owner}/{repo}/pulls/{number}/comments"),
            Some(token),
            Some(serde_json::json!({
                "body": body,
                "commit_id": commit_id,
                "path": path,
                "line": line,
                "side": "RIGHT"
            })),
        )
        .await?;
        Ok(())
    }

    pub async fn merge_pr(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        merge_method: &str, // "merge" | "squash" | "rebase"
        commit_title: Option<&str>,
        token: &str,
    ) -> Result<String, String> {
        let mut payload = serde_json::json!({
            "merge_method": merge_method
        });
        if let Some(t) = commit_title {
            if !t.trim().is_empty() {
                payload["commit_title"] = Value::String(t.trim().to_string());
            }
        }
        let val = self
            .request_json(
                Method::PUT,
                &format!("/repos/{owner}/{repo}/pulls/{number}/merge"),
                Some(token),
                Some(payload),
            )
            .await?;
        Ok(str_field(&val, "message"))
    }

    pub async fn create_pr(
        &self,
        owner: &str,
        repo: &str,
        title: &str,
        body: &str,
        head: &str,
        base: &str,
        draft: bool,
        token: &str,
    ) -> Result<IssueItem, String> {
        let val = self
            .request_json(
                Method::POST,
                &format!("/repos/{owner}/{repo}/pulls"),
                Some(token),
                Some(serde_json::json!({
                    "title": title.trim(),
                    "body": body,
                    "head": head.trim(),
                    "base": if base.trim().is_empty() { "main" } else { base.trim() },
                    "draft": draft
                })),
            )
            .await?;
        let mut item = parse_issue(&val, &format!("{owner}/{repo}"));
        item.is_pr = true;
        Ok(item)
    }

    pub async fn list_workflow_runs(
        &self,
        owner: &str,
        repo: &str,
        token: Option<&str>,
    ) -> Result<Vec<WorkflowRunItem>, String> {
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/actions/runs?per_page=20"),
                token,
                None,
            )
            .await?;
        Ok(val["workflow_runs"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| WorkflowRunItem {
                        id: v["id"].as_u64().unwrap_or(0),
                        name: str_field(v, "name"),
                        head_branch: str_field(v, "head_branch"),
                        head_sha: str_field(v, "head_sha").chars().take(7).collect(),
                        status: str_field(v, "status"),
                        conclusion: v["conclusion"].as_str().map(|s| s.to_string()),
                        event: str_field(v, "event"),
                        created_at: str_field(v, "created_at"),
                        html_url: str_field(v, "html_url"),
                        actor_login: str_field(&v["actor"], "login"),
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn list_workflow_jobs(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
        token: Option<&str>,
    ) -> Result<Vec<WorkflowJobItem>, String> {
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/actions/runs/{run_id}/jobs"),
                token,
                None,
            )
            .await?;
        Ok(val["jobs"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| WorkflowJobItem {
                        id: v["id"].as_u64().unwrap_or(0),
                        name: str_field(v, "name"),
                        status: str_field(v, "status"),
                        conclusion: v["conclusion"].as_str().map(|s| s.to_string()),
                        html_url: str_field(v, "html_url"),
                        steps: v["steps"]
                            .as_array()
                            .map(|steps| {
                                steps
                                    .iter()
                                    .map(|s| WorkflowStepItem {
                                        name: str_field(s, "name"),
                                        status: str_field(s, "status"),
                                        conclusion: s["conclusion"]
                                            .as_str()
                                            .map(|c| c.to_string()),
                                        number: s["number"].as_u64().unwrap_or(0),
                                    })
                                    .collect()
                            })
                            .unwrap_or_default(),
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn rerun_workflow(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
        token: &str,
    ) -> Result<(), String> {
        self.request_json(
            Method::POST,
            &format!("/repos/{owner}/{repo}/actions/runs/{run_id}/rerun"),
            Some(token),
            Some(serde_json::json!({})),
        )
        .await?;
        Ok(())
    }

    pub async fn list_notifications(&self, token: &str) -> Result<Vec<NotificationItem>, String> {
        let val = self
            .request_json(
                Method::GET,
                "/notifications?all=true&per_page=50",
                Some(token),
                None,
            )
            .await?;
        Ok(val
            .as_array()
            .map(|arr| arr.iter().map(parse_notification).collect())
            .unwrap_or_default())
    }

    pub async fn mark_notification_done(&self, thread_id: &str, token: &str) -> Result<(), String> {
        self.request_json(
            Method::PATCH,
            &format!("/notifications/threads/{thread_id}"),
            Some(token),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn list_releases(
        &self,
        owner: &str,
        repo: &str,
        token: Option<&str>,
    ) -> Result<Vec<ReleaseItem>, String> {
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/releases?per_page=20"),
                token,
                None,
            )
            .await?;
        Ok(val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| ReleaseItem {
                        id: v["id"].as_u64().unwrap_or(0),
                        tag_name: str_field(v, "tag_name"),
                        name: {
                            let n = str_field(v, "name");
                            if n.is_empty() {
                                str_field(v, "tag_name")
                            } else {
                                n
                            }
                        },
                        body: str_field(v, "body"),
                        draft: v["draft"].as_bool().unwrap_or(false),
                        prerelease: v["prerelease"].as_bool().unwrap_or(false),
                        published_at: str_field(v, "published_at"),
                        html_url: str_field(v, "html_url"),
                        assets: v["assets"]
                            .as_array()
                            .map(|assets| {
                                assets
                                    .iter()
                                    .map(|a| ReleaseAsset {
                                        name: str_field(a, "name"),
                                        size: a["size"].as_u64().unwrap_or(0),
                                        download_count: a["download_count"].as_u64().unwrap_or(0),
                                        browser_download_url: str_field(a, "browser_download_url"),
                                    })
                                    .collect()
                            })
                            .unwrap_or_default(),
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn list_gists(&self, token: &str) -> Result<Vec<GistItem>, String> {
        let val = self
            .request_json(Method::GET, "/gists?per_page=30", Some(token), None)
            .await?;
        Ok(val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| {
                        let files = v["files"]
                            .as_object()
                            .map(|m| m.keys().cloned().collect())
                            .unwrap_or_default();
                        GistItem {
                            id: str_field(v, "id"),
                            description: str_field(v, "description"),
                            public: v["public"].as_bool().unwrap_or(false),
                            files,
                            updated_at: str_field(v, "updated_at"),
                            html_url: str_field(v, "html_url"),
                        }
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn create_gist(
        &self,
        filename: &str,
        description: &str,
        content: &str,
        public: bool,
        token: &str,
    ) -> Result<GistItem, String> {
        let mut files = serde_json::Map::new();
        files.insert(
            filename.trim().to_string(),
            serde_json::json!({ "content": content }),
        );
        let v = self
            .request_json(
                Method::POST,
                "/gists",
                Some(token),
                Some(serde_json::json!({
                    "description": description,
                    "public": public,
                    "files": files
                })),
            )
            .await?;
        Ok(GistItem {
            id: str_field(&v, "id"),
            description: str_field(&v, "description"),
            public: v["public"].as_bool().unwrap_or(public),
            files: vec![filename.trim().to_string()],
            updated_at: str_field(&v, "updated_at"),
            html_url: str_field(&v, "html_url"),
        })
    }
}

fn str_field(v: &Value, key: &str) -> String {
    v.get(key)
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

fn parse_repo(v: &Value) -> RepoSummary {
    RepoSummary {
        id: v["id"].as_u64().unwrap_or(0),
        full_name: str_field(v, "full_name"),
        name: str_field(v, "name"),
        owner: str_field(&v["owner"], "login"),
        owner_avatar: str_field(&v["owner"], "avatar_url"),
        description: str_field(v, "description"),
        private: v["private"].as_bool().unwrap_or(false),
        fork: v["fork"].as_bool().unwrap_or(false),
        html_url: str_field(v, "html_url"),
        language: str_field(v, "language"),
        stargazers_count: v["stargazers_count"].as_u64().unwrap_or(0),
        forks_count: v["forks_count"].as_u64().unwrap_or(0),
        open_issues_count: v["open_issues_count"].as_u64().unwrap_or(0),
        default_branch: {
            let b = str_field(v, "default_branch");
            if b.is_empty() {
                "main".to_string()
            } else {
                b
            }
        },
        updated_at: str_field(v, "updated_at"),
        topics: v["topics"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default(),
    }
}

fn parse_issue(v: &Value, repo_full_name: &str) -> IssueItem {
    let labels = v["labels"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|l| LabelInfo {
                    name: str_field(l, "name"),
                    color: str_field(l, "color"),
                })
                .collect()
        })
        .unwrap_or_default();

    IssueItem {
        id: v["id"].as_u64().unwrap_or(0),
        number: v["number"].as_u64().unwrap_or(0),
        title: str_field(v, "title"),
        state: str_field(v, "state"),
        body: str_field(v, "body"),
        user_login: str_field(&v["user"], "login"),
        user_avatar: str_field(&v["user"], "avatar_url"),
        labels,
        comments_count: v["comments"].as_u64().unwrap_or(0),
        created_at: str_field(v, "created_at"),
        updated_at: str_field(v, "updated_at"),
        html_url: str_field(v, "html_url"),
        repo_full_name: repo_full_name.to_string(),
        is_pr: v.get("pull_request").is_some(),
    }
}

pub fn classify_notification_bucket(reason: &str, title: &str) -> String {
    let title_lo = title.to_ascii_lowercase();
    let is_bot_noise = title_lo.contains("bump ")
        || title_lo.contains("chore(deps)")
        || title_lo.contains("build(deps)")
        || title_lo.contains("dependabot")
        || title_lo.contains("renovate")
        || reason == "subscribed" && title_lo.contains("[bot]");

    if is_bot_noise {
        "bot".to_string()
    } else {
        "human".to_string()
    }
}

fn parse_notification(v: &Value) -> NotificationItem {
    let reason = str_field(v, "reason");
    let title = str_field(&v["subject"], "title");
    let subject_url = str_field(&v["subject"], "url");
    let subject_number = subject_url
        .rsplit('/')
        .next()
        .and_then(|s| s.parse::<u64>().ok());
    let bucket = classify_notification_bucket(&reason, &title);

    NotificationItem {
        id: str_field(v, "id"),
        unread: v["unread"].as_bool().unwrap_or(false),
        reason,
        updated_at: str_field(v, "updated_at"),
        subject_title: title,
        subject_type: str_field(&v["subject"], "type"),
        subject_number,
        repo_full_name: str_field(&v["repository"], "full_name"),
        bucket,
    }
}

fn urlencoding_simple(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else if b == b' ' {
            out.push('+');
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}
