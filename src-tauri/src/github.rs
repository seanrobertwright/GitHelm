use crate::models::{
    ActionsSecretItem, ActionsVariableItem, BatchRepoOpResult, CheckRunItem, CloudFileContent,
    CodeSearchHit, CommentItem, CommitDetail, CommitSummary, ContributorItem, DiscussionCategory,
    DiscussionComment, DiscussionItem, DiscussionsBundle, FileEntry, GeneratedReleaseNotes,
    GistItem, IssueItem, LabelInfo, LanguageShare, MilestoneInfo, NotificationItem, PrDetail,
    PrFileDiff, RateLimitInfo, ReactionCounts, ReleaseAsset, ReleaseItem, RepoInsightsBundle,
    RepoRefItem, RepoSecretsBundle, RepoSecurityBundle, RepoSocialState, RepoSummary,
    SecurityAlertItem, UserEventItem, UserProfile, UserProfileBundle, WikiPage,
    WorkflowArtifactItem, WorkflowDefinitionItem, WorkflowDispatchInput, WorkflowDispatchSchema,
    WorkflowJobItem, WorkflowJobLogResponse, WorkflowRunItem, WorkflowStepItem,
};
use serde_json::Value;
use std::sync::Mutex;

#[derive(Debug, Clone, Copy)]
enum Method {
    GET,
    POST,
    PUT,
    PATCH,
    DELETE,
}

impl Method {
    fn as_str(self) -> &'static str {
        match self {
            Method::GET => "GET",
            Method::POST => "POST",
            Method::PUT => "PUT",
            Method::PATCH => "PATCH",
            Method::DELETE => "DELETE",
        }
    }
}

pub struct GitHubApi {
    pub rate_limit: Mutex<RateLimitInfo>,
}

impl GitHubApi {
    pub fn new() -> Self {
        Self {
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

    fn record_blood_rate_limit(&self, rl: &RateLimitInfo) {
        if rl.limit > 0 {
            if let Ok(mut g) = self.rate_limit.lock() {
                g.limit = rl.limit;
                g.remaining = rl.remaining;
                if rl.reset_epoch > 0 {
                    g.reset_epoch = rl.reset_epoch;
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
        let body_str = body
            .as_ref()
            .map(|b| serde_json::to_string(b).map_err(|e| e.to_string()))
            .transpose()?;
        let res = crate::blood_engine::github_api_call_with_blood(
            method.as_str(),
            path_or_url,
            token,
            body_str.as_deref(),
            None,
            "application/vnd.github+json",
            "application/json",
            30_000,
        )
        .await
        .map_err(|e| format!("Network error contacting GitHub: {e}"))?;
        self.record_blood_rate_limit(&res.rate_limit);

        if res.status == 0 {
            return Err(format!("Network error contacting GitHub: {}", res.error));
        }
        if !res.ok {
            let detail = serde_json::from_str::<Value>(&res.body)
                .ok()
                .and_then(|v| v["message"].as_str().map(|s| s.to_string()))
                .unwrap_or(res.body);
            return Err(format!("GitHub HTTP {}: {}", res.status, detail));
        }

        if res.body.trim().is_empty() {
            Ok(Value::Null)
        } else {
            serde_json::from_str::<Value>(&res.body).map_err(|e| e.to_string())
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
        let since = crate::blood_engine::utc_date_days_ago(14);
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
        git_ref: Option<&str>,
        token: Option<&str>,
    ) -> Result<CloudFileContent, String> {
        let clean = path.trim_matches('/');
        let mut endpoint = if clean.eq_ignore_ascii_case("__README__") {
            format!("/repos/{owner}/{repo}/readme")
        } else {
            format!("/repos/{owner}/{repo}/contents/{clean}")
        };
        if let Some(r) = git_ref {
            if !r.trim().is_empty() {
                endpoint.push_str(&format!("?ref={}", urlencoding_simple(r.trim())));
            }
        }
        let val = self.request_json(Method::GET, &endpoint, token, None).await?;
        let encoding = str_field(&val, "encoding");
        let raw_b64 = str_field(&val, "content");
        let content = if encoding == "base64" {
            crate::blood_engine::base64_decode_with_blood(&raw_b64).unwrap_or_default()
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
        let b64 = crate::blood_engine::base64_encode_with_blood(content)?;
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
                        reactions: parse_reactions(&v["reactions"]),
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
            reactions: parse_reactions(&v["reactions"]),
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
            head_sha: str_field(&v["head"], "sha"),
            base_ref: str_field(&v["base"], "ref"),
            additions: v["additions"].as_u64().unwrap_or(0),
            deletions: v["deletions"].as_u64().unwrap_or(0),
            changed_files: v["changed_files"].as_u64().unwrap_or(0),
            created_at: str_field(&v, "created_at"),
            updated_at: str_field(&v, "updated_at"),
            html_url: str_field(&v, "html_url"),
            reactions: parse_reactions(&v["reactions"]),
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
                        reactions: parse_reactions(&v["reactions"]),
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

    pub async fn get_workflow_job_logs(
        &self,
        owner: &str,
        repo: &str,
        job_id: u64,
        token: Option<&str>,
    ) -> Result<WorkflowJobLogResponse, String> {
        let res = crate::blood_engine::github_api_call_with_blood(
            "GET",
            &format!("/repos/{owner}/{repo}/actions/jobs/{job_id}/logs"),
            token.filter(|t| !t.trim().is_empty()),
            None,
            None,
            "application/vnd.github+json",
            "",
            45_000,
        )
        .await
        .map_err(|e| format!("Network error: {e}"))?;
        self.record_blood_rate_limit(&res.rate_limit);
        let text = res.body;
        if !res.ok {
            if res.status == 404 {
                return Err(
                    "Job logs are not available yet (the job may still be queued or logs expired)."
                        .to_string(),
                );
            }
            if res.status == 401 || res.status == 403 {
                return Err(
                    "Sign in with a GitHub account that has Actions read access to view job logs."
                        .to_string(),
                );
            }
            return Err(format!("GitHub Logs API {}: {text}", res.status));
        }

        if let Some(blood) =
            crate::blood_engine::extract_ci_log_with_blood(&text, 512 * 1024, 120).await
        {
            return Ok(WorkflowJobLogResponse {
                job_id,
                raw_log: blood.raw_log,
                total_lines: blood.total_lines,
                truncated: blood.truncated,
                first_error_line: blood.first_error_line,
                error_excerpt: blood.excerpt,
            });
        }

        let (raw_log, total_lines, truncated) = truncate_log_preserving_tail(&text, 512 * 1024);
        let (first_error_line, error_excerpt) = extract_failing_log_excerpt(&raw_log, 120);
        Ok(WorkflowJobLogResponse {
            job_id,
            raw_log,
            total_lines,
            truncated,
            first_error_line,
            error_excerpt,
        })
    }

    pub async fn list_repo_workflows(
        &self,
        owner: &str,
        repo: &str,
        token: Option<&str>,
    ) -> Result<Vec<WorkflowDefinitionItem>, String> {
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/actions/workflows?per_page=50"),
                token,
                None,
            )
            .await?;
        Ok(val["workflows"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| WorkflowDefinitionItem {
                        id: v["id"].as_u64().unwrap_or(0),
                        name: str_field(v, "name"),
                        path: str_field(v, "path"),
                        state: str_field(v, "state"),
                        html_url: str_field(v, "html_url"),
                    })
                    .filter(|w| !w.path.is_empty())
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn get_workflow_dispatch_schema(
        &self,
        owner: &str,
        repo: &str,
        workflow_path: &str,
        git_ref: Option<&str>,
        token: Option<&str>,
    ) -> Result<WorkflowDispatchSchema, String> {
        let file = self
            .get_cloud_file(owner, repo, workflow_path, git_ref, token)
            .await?;
        Ok(parse_workflow_dispatch_inputs(&file.content))
    }

    pub async fn dispatch_workflow(
        &self,
        owner: &str,
        repo: &str,
        workflow_id: u64,
        git_ref: &str,
        inputs: std::collections::HashMap<String, String>,
        token: &str,
    ) -> Result<(), String> {
        let payload = if inputs.is_empty() {
            serde_json::json!({ "ref": git_ref })
        } else {
            serde_json::json!({ "ref": git_ref, "inputs": inputs })
        };
        self.request_json(
            Method::POST,
            &format!("/repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches"),
            Some(token),
            Some(payload),
        )
        .await?;
        Ok(())
    }

    pub async fn cancel_workflow_run(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
        token: &str,
    ) -> Result<(), String> {
        self.request_json(
            Method::POST,
            &format!("/repos/{owner}/{repo}/actions/runs/{run_id}/cancel"),
            Some(token),
            Some(serde_json::json!({})),
        )
        .await?;
        Ok(())
    }

    pub async fn rerun_failed_jobs(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
        token: &str,
    ) -> Result<(), String> {
        self.request_json(
            Method::POST,
            &format!("/repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs"),
            Some(token),
            Some(serde_json::json!({})),
        )
        .await?;
        Ok(())
    }

    pub async fn list_run_artifacts(
        &self,
        owner: &str,
        repo: &str,
        run_id: u64,
        token: Option<&str>,
    ) -> Result<Vec<WorkflowArtifactItem>, String> {
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/actions/runs/{run_id}/artifacts?per_page=50"),
                token,
                None,
            )
            .await?;
        Ok(val["artifacts"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|v| WorkflowArtifactItem {
                        id: v["id"].as_u64().unwrap_or(0),
                        name: str_field(v, "name"),
                        size_in_bytes: v["size_in_bytes"].as_u64().unwrap_or(0),
                        expired: v["expired"].as_bool().unwrap_or(false),
                        created_at: str_field(v, "created_at"),
                        expires_at: str_field(v, "expires_at"),
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn download_run_artifact(
        &self,
        owner: &str,
        repo: &str,
        artifact_id: u64,
        artifact_name: &str,
        token: &str,
    ) -> Result<String, String> {
        let dl_dir = dirs::download_dir()
            .or_else(dirs::home_dir)
            .unwrap_or_else(std::env::temp_dir)
            .to_string_lossy()
            .to_string();
        crate::blood_engine::download_actions_artifact_with_blood(
            owner,
            repo,
            artifact_id,
            artifact_name,
            token,
            &dl_dir,
        )
        .await
        .unwrap_or_else(|| Err("Blood engine unavailable for artifact download.".to_string()))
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
        let mut items = Vec::new();
        if let Some(arr) = val.as_array() {
            for v in arr {
                let mut item = parse_notification(v);
                let (bucket, priority) = crate::blood_engine::classify_notification_with_blood(
                    &item.reason,
                    &item.subject_title,
                    &item.subject_type,
                )
                .await;
                item.bucket = bucket;
                item.priority = priority;
                items.push(item);
            }
        }
        items.sort_by(|a, b| b.priority.cmp(&a.priority));
        Ok(items)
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
            .map(|arr| arr.iter().map(parse_release_item).collect())
            .unwrap_or_default())
    }

    pub async fn generate_release_notes(
        &self,
        owner: &str,
        repo: &str,
        tag_name: &str,
        target_commitish: Option<&str>,
        previous_tag_name: Option<&str>,
        token: &str,
    ) -> Result<GeneratedReleaseNotes, String> {
        let mut payload = serde_json::json!({ "tag_name": tag_name });
        if let Some(target) = target_commitish.filter(|s| !s.trim().is_empty()) {
            payload["target_commitish"] = serde_json::json!(target.trim());
        }
        if let Some(prev) = previous_tag_name.filter(|s| !s.trim().is_empty()) {
            payload["previous_tag_name"] = serde_json::json!(prev.trim());
        }
        let val = self
            .request_json(
                Method::POST,
                &format!("/repos/{owner}/{repo}/releases/generate-notes"),
                Some(token),
                Some(payload),
            )
            .await?;
        Ok(GeneratedReleaseNotes {
            name: str_field(&val, "name"),
            body: str_field(&val, "body"),
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn create_release(
        &self,
        owner: &str,
        repo: &str,
        tag_name: &str,
        name: &str,
        body: &str,
        target_commitish: Option<&str>,
        draft: bool,
        prerelease: bool,
        token: &str,
    ) -> Result<ReleaseItem, String> {
        let mut payload = serde_json::json!({
            "tag_name": tag_name.trim(),
            "name": if name.trim().is_empty() { tag_name.trim() } else { name.trim() },
            "body": body,
            "draft": draft,
            "prerelease": prerelease,
        });
        if let Some(target) = target_commitish.filter(|s| !s.trim().is_empty()) {
            payload["target_commitish"] = serde_json::json!(target.trim());
        }
        let val = self
            .request_json(
                Method::POST,
                &format!("/repos/{owner}/{repo}/releases"),
                Some(token),
                Some(payload),
            )
            .await?;
        Ok(parse_release_item(&val))
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn update_release(
        &self,
        owner: &str,
        repo: &str,
        release_id: u64,
        tag_name: Option<&str>,
        name: Option<&str>,
        body: Option<&str>,
        draft: Option<bool>,
        prerelease: Option<bool>,
        token: &str,
    ) -> Result<ReleaseItem, String> {
        let mut map = serde_json::Map::new();
        if let Some(t) = tag_name.filter(|s| !s.trim().is_empty()) {
            map.insert("tag_name".to_string(), serde_json::json!(t.trim()));
        }
        if let Some(n) = name {
            map.insert("name".to_string(), serde_json::json!(n.trim()));
        }
        if let Some(b) = body {
            map.insert("body".to_string(), serde_json::json!(b));
        }
        if let Some(d) = draft {
            map.insert("draft".to_string(), serde_json::json!(d));
        }
        if let Some(p) = prerelease {
            map.insert("prerelease".to_string(), serde_json::json!(p));
        }
        let val = self
            .request_json(
                Method::PATCH,
                &format!("/repos/{owner}/{repo}/releases/{release_id}"),
                Some(token),
                Some(Value::Object(map)),
            )
            .await?;
        Ok(parse_release_item(&val))
    }

    pub async fn delete_release(
        &self,
        owner: &str,
        repo: &str,
        release_id: u64,
        token: &str,
    ) -> Result<(), String> {
        self.request_json(
            Method::DELETE,
            &format!("/repos/{owner}/{repo}/releases/{release_id}"),
            Some(token),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn upload_release_asset(
        &self,
        upload_url_template: &str,
        file_path: &str,
        token: &str,
    ) -> Result<ReleaseAsset, String> {
        let path = std::path::Path::new(file_path.trim());
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| "Invalid asset file path.".to_string())?;
        let upload_url = build_asset_upload_url(upload_url_template, file_name);
        let content_type = match path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
            "zip" => "application/zip",
            "gz" | "tgz" => "application/gzip",
            "json" => "application/json",
            "txt" | "md" | "sig" => "text/plain",
            _ => "application/octet-stream",
        };
        let path_str = path.to_string_lossy().to_string();
        let res = crate::blood_engine::github_api_call_with_blood(
            "POST",
            &upload_url,
            Some(token.trim()),
            None,
            Some(&path_str),
            "application/vnd.github+json",
            content_type,
            120_000,
        )
        .await
        .map_err(|e| format!("Network error uploading asset: {e}"))?;
        self.record_blood_rate_limit(&res.rate_limit);
        if !res.ok {
            return Err(format!("GitHub Asset Upload HTTP {}: {}", res.status, res.body));
        }
        let v: Value = serde_json::from_str(&res.body).map_err(|e| e.to_string())?;
        Ok(ReleaseAsset {
            name: str_field(&v, "name"),
            size: v["size"].as_u64().unwrap_or(0),
            download_count: v["download_count"].as_u64().unwrap_or(0),
            browser_download_url: str_field(&v, "browser_download_url"),
        })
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

    pub async fn list_repo_refs(
        &self,
        owner: &str,
        repo: &str,
        token: Option<&str>,
    ) -> Result<Vec<RepoRefItem>, String> {
        let branches_url = format!("/repos/{owner}/{repo}/branches?per_page=100");
        let tags_url = format!("/repos/{owner}/{repo}/tags?per_page=50");
        let (branches_res, tags_res) = tokio::join!(
            self.request_json(Method::GET, &branches_url, token, None),
            self.request_json(Method::GET, &tags_url, token, None)
        );
        let mut out = Vec::new();
        if let Ok(val) = branches_res {
            if let Some(arr) = val.as_array() {
                for b in arr {
                    out.push(RepoRefItem {
                        name: str_field(b, "name"),
                        sha: str_field(&b["commit"], "sha"),
                        kind: "branch".to_string(),
                    });
                }
            }
        }
        if let Ok(val) = tags_res {
            if let Some(arr) = val.as_array() {
                for t in arr {
                    out.push(RepoRefItem {
                        name: str_field(t, "name"),
                        sha: str_field(&t["commit"], "sha"),
                        kind: "tag".to_string(),
                    });
                }
            }
        }
        Ok(out)
    }

    pub async fn list_repo_commits(
        &self,
        owner: &str,
        repo: &str,
        git_ref: Option<&str>,
        token: Option<&str>,
    ) -> Result<Vec<CommitSummary>, String> {
        let mut endpoint = format!("/repos/{owner}/{repo}/commits?per_page=40");
        if let Some(r) = git_ref {
            if !r.trim().is_empty() {
                endpoint.push_str(&format!("&sha={}", urlencoding_simple(r.trim())));
            }
        }
        let val = self.request_json(Method::GET, &endpoint, token, None).await?;
        Ok(val
            .as_array()
            .map(|arr| arr.iter().map(parse_commit_summary).collect())
            .unwrap_or_default())
    }

    pub async fn get_commit_detail(
        &self,
        owner: &str,
        repo: &str,
        sha: &str,
        token: Option<&str>,
    ) -> Result<CommitDetail, String> {
        let v = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/commits/{}", urlencoding_simple(sha)),
                token,
                None,
            )
            .await?;
        let summary = parse_commit_summary(&v);
        let files = v["files"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|f| PrFileDiff {
                        filename: str_field(f, "filename"),
                        status: str_field(f, "status"),
                        additions: f["additions"].as_u64().unwrap_or(0),
                        deletions: f["deletions"].as_u64().unwrap_or(0),
                        patch: str_field(f, "patch"),
                    })
                    .collect()
            })
            .unwrap_or_default();
        Ok(CommitDetail {
            summary,
            additions: v["stats"]["additions"].as_u64().unwrap_or(0),
            deletions: v["stats"]["deletions"].as_u64().unwrap_or(0),
            files,
        })
    }

    pub async fn get_repo_social_state(
        &self,
        owner: &str,
        repo: &str,
        token: &str,
    ) -> Result<RepoSocialState, String> {
        let star_url = format!("/user/starred/{owner}/{repo}");
        let watch_url = format!("/repos/{owner}/{repo}/subscription");
        let (star_res, watch_res) = tokio::join!(
            self.request_json(Method::GET, &star_url, Some(token), None),
            self.request_json(Method::GET, &watch_url, Some(token), None)
        );
        let starred = star_res.is_ok();
        let watching = watch_res
            .ok()
            .and_then(|v| v["subscribed"].as_bool())
            .unwrap_or(false);
        Ok(RepoSocialState { starred, watching })
    }

    pub async fn set_repo_starred(
        &self,
        owner: &str,
        repo: &str,
        starred: bool,
        token: &str,
    ) -> Result<(), String> {
        let method = if starred { Method::PUT } else { Method::DELETE };
        self.request_json(
            method,
            &format!("/user/starred/{owner}/{repo}"),
            Some(token),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn set_repo_watching(
        &self,
        owner: &str,
        repo: &str,
        watching: bool,
        token: &str,
    ) -> Result<(), String> {
        if watching {
            self.request_json(
                Method::PUT,
                &format!("/repos/{owner}/{repo}/subscription"),
                Some(token),
                Some(serde_json::json!({ "subscribed": true, "ignored": false })),
            )
            .await?;
        } else {
            self.request_json(
                Method::DELETE,
                &format!("/repos/{owner}/{repo}/subscription"),
                Some(token),
                None,
            )
            .await?;
        }
        Ok(())
    }

    pub async fn add_issue_reaction(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        content: &str,
        token: &str,
    ) -> Result<(), String> {
        self.request_json(
            Method::POST,
            &format!("/repos/{owner}/{repo}/issues/{number}/reactions"),
            Some(token),
            Some(serde_json::json!({ "content": content })),
        )
        .await?;
        Ok(())
    }

    pub async fn add_comment_reaction(
        &self,
        owner: &str,
        repo: &str,
        comment_id: u64,
        content: &str,
        token: &str,
    ) -> Result<(), String> {
        self.request_json(
            Method::POST,
            &format!("/repos/{owner}/{repo}/issues/comments/{comment_id}/reactions"),
            Some(token),
            Some(serde_json::json!({ "content": content })),
        )
        .await?;
        Ok(())
    }

    pub async fn edit_issue_comment(
        &self,
        owner: &str,
        repo: &str,
        comment_id: u64,
        body: &str,
        token: &str,
    ) -> Result<CommentItem, String> {
        let v = self
            .request_json(
                Method::PATCH,
                &format!("/repos/{owner}/{repo}/issues/comments/{comment_id}"),
                Some(token),
                Some(serde_json::json!({ "body": body })),
            )
            .await?;
        Ok(CommentItem {
            id: v["id"].as_u64().unwrap_or(comment_id),
            user_login: str_field(&v["user"], "login"),
            user_avatar: str_field(&v["user"], "avatar_url"),
            body: str_field(&v, "body"),
            created_at: str_field(&v, "created_at"),
            path: None,
            line: None,
            reactions: parse_reactions(&v["reactions"]),
        })
    }

    pub async fn delete_issue_comment(
        &self,
        owner: &str,
        repo: &str,
        comment_id: u64,
        token: &str,
    ) -> Result<(), String> {
        self.request_json(
            Method::DELETE,
            &format!("/repos/{owner}/{repo}/issues/comments/{comment_id}"),
            Some(token),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn list_commit_check_runs(
        &self,
        owner: &str,
        repo: &str,
        head_sha: &str,
        token: Option<&str>,
    ) -> Result<Vec<CheckRunItem>, String> {
        if head_sha.trim().is_empty() {
            return Ok(Vec::new());
        }
        let val = self
            .request_json(
                Method::GET,
                &format!(
                    "/repos/{owner}/{repo}/commits/{}/check-runs?per_page=30",
                    urlencoding_simple(head_sha)
                ),
                token,
                None,
            )
            .await?;
        Ok(val["check_runs"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|c| CheckRunItem {
                        id: c["id"].as_u64().unwrap_or(0),
                        name: str_field(c, "name"),
                        status: str_field(c, "status"),
                        conclusion: c["conclusion"].as_str().map(|s| s.to_string()),
                        html_url: str_field(c, "html_url"),
                        started_at: str_field(c, "started_at"),
                        completed_at: str_field(c, "completed_at"),
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn list_repo_milestones(
        &self,
        owner: &str,
        repo: &str,
        token: Option<&str>,
    ) -> Result<Vec<MilestoneInfo>, String> {
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/milestones?state=open&per_page=50"),
                token,
                None,
            )
            .await?;
        Ok(val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|m| MilestoneInfo {
                        number: m["number"].as_u64().unwrap_or(0),
                        title: str_field(m, "title"),
                        state: str_field(m, "state"),
                        open_issues: m["open_issues"].as_u64().unwrap_or(0),
                        closed_issues: m["closed_issues"].as_u64().unwrap_or(0),
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn list_repo_assignees(
        &self,
        owner: &str,
        repo: &str,
        token: Option<&str>,
    ) -> Result<Vec<String>, String> {
        let val = self
            .request_json(
                Method::GET,
                &format!("/repos/{owner}/{repo}/assignees?per_page=50"),
                token,
                None,
            )
            .await?;
        Ok(val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|u| str_field(u, "login"))
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn update_issue_metadata(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        assignees: Option<Vec<String>>,
        milestone: Option<Option<u64>>,
        token: &str,
    ) -> Result<IssueItem, String> {
        let mut payload = serde_json::Map::new();
        if let Some(a) = assignees {
            payload.insert("assignees".to_string(), serde_json::json!(a));
        }
        if let Some(m) = milestone {
            match m {
                Some(num) => {
                    payload.insert("milestone".to_string(), serde_json::json!(num));
                }
                None => {
                    payload.insert("milestone".to_string(), Value::Null);
                }
            }
        }
        let val = self
            .request_json(
                Method::PATCH,
                &format!("/repos/{owner}/{repo}/issues/{number}"),
                Some(token),
                Some(Value::Object(payload)),
            )
            .await?;
        Ok(parse_issue(&val, &format!("{owner}/{repo}")))
    }

    pub async fn get_user_profile_bundle(
        &self,
        username: &str,
        token: Option<&str>,
    ) -> Result<UserProfileBundle, String> {
        let clean = urlencoding_simple(username.trim());
        let profile_url = format!("/users/{clean}");
        let repos_url = format!("/users/{clean}/repos?sort=updated&per_page=30");
        let events_url = format!("/users/{clean}/events/public?per_page=20");
        let (profile_val, repos_res, events_res) = tokio::join!(
            self.request_json(Method::GET, &profile_url, token, None),
            self.request_json(Method::GET, &repos_url, token, None),
            self.request_json(Method::GET, &events_url, token, None),
        );
        let pv = profile_val?;
        let profile = UserProfile {
            login: str_field(&pv, "login"),
            name: str_field(&pv, "name"),
            avatar_url: str_field(&pv, "avatar_url"),
            bio: str_field(&pv, "bio"),
            company: str_field(&pv, "company"),
            location: str_field(&pv, "location"),
            blog: str_field(&pv, "blog"),
            html_url: str_field(&pv, "html_url"),
            kind: str_field(&pv, "type"),
            followers: pv["followers"].as_u64().unwrap_or(0),
            following: pv["following"].as_u64().unwrap_or(0),
            public_repos: pv["public_repos"].as_u64().unwrap_or(0),
            created_at: str_field(&pv, "created_at"),
        };
        let repos = repos_res
            .ok()
            .and_then(|v| v.as_array().cloned())
            .map(|arr| arr.iter().map(parse_repo).collect())
            .unwrap_or_default();
        let events = events_res
            .ok()
            .and_then(|v| v.as_array().cloned())
            .map(|arr| arr.iter().map(parse_user_event).collect())
            .unwrap_or_default();

        Ok(UserProfileBundle {
            profile,
            repos,
            events,
        })
    }

    pub async fn search_code(
        &self,
        query: &str,
        token: Option<&str>,
    ) -> Result<Vec<CodeSearchHit>, String> {
        let q = urlencoding_simple(query.trim());
        let res = crate::blood_engine::github_api_call_with_blood(
            "GET",
            &format!("/search/code?q={q}&per_page=25"),
            token,
            None,
            None,
            "application/vnd.github.text-match+json",
            "",
            30_000,
        )
        .await
        .map_err(|e| format!("Network error contacting GitHub: {e}"))?;
        self.record_blood_rate_limit(&res.rate_limit);
        if !res.ok {
            let detail = serde_json::from_str::<Value>(&res.body)
                .ok()
                .and_then(|v| v["message"].as_str().map(|s| s.to_string()))
                .unwrap_or(res.body);
            return Err(format!("GitHub HTTP {}: {}", res.status, detail));
        }
        let val: Value = serde_json::from_str(&res.body).map_err(|e| e.to_string())?;
        Ok(val["items"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|item| {
                        let fragment = item["text_matches"]
                            .as_array()
                            .and_then(|m| m.first())
                            .and_then(|m| m["fragment"].as_str())
                            .unwrap_or("")
                            .to_string();
                        CodeSearchHit {
                            name: str_field(item, "name"),
                            path: str_field(item, "path"),
                            repo_full_name: str_field(&item["repository"], "full_name"),
                            html_url: str_field(item, "html_url"),
                            sha: str_field(item, "sha"),
                            fragment,
                        }
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    async fn graphql(
        &self,
        query: &str,
        variables: Value,
        token: &str,
    ) -> Result<Value, String> {
        let val = self
            .request_json(
                Method::POST,
                "https://api.github.com/graphql",
                Some(token),
                Some(serde_json::json!({
                    "query": query,
                    "variables": variables,
                })),
            )
            .await?;
        if let Some(errs) = val["errors"].as_array() {
            if !errs.is_empty() {
                let msg = errs
                    .iter()
                    .filter_map(|e| e["message"].as_str())
                    .collect::<Vec<_>>()
                    .join("; ");
                return Err(format!("GitHub GraphQL error: {msg}"));
            }
        }
        Ok(val["data"].clone())
    }

    pub async fn list_repo_discussions(
        &self,
        owner: &str,
        repo: &str,
        token: &str,
    ) -> Result<DiscussionsBundle, String> {
        let q = r#"
          query($owner: String!, $repo: String!) {
            repository(owner: $owner, name: $repo) {
              id
              hasDiscussionsEnabled
              discussionCategories(first: 20) {
                nodes { id name emoji }
              }
              discussions(first: 30, orderBy: { field: UPDATED_AT, direction: DESC }) {
                nodes {
                  id
                  number
                  title
                  body
                  url
                  createdAt
                  upvoteCount
                  isAnswered
                  author { login }
                  category { name emoji }
                  comments { totalCount }
                }
              }
            }
          }
        "#;
        let data = self
            .graphql(
                q,
                serde_json::json!({ "owner": owner, "repo": repo }),
                token,
            )
            .await?;
        let r = &data["repository"];
        let enabled = r["hasDiscussionsEnabled"].as_bool().unwrap_or(false);
        let repo_node_id = str_field(r, "id");
        let categories = r["discussionCategories"]["nodes"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|c| DiscussionCategory {
                        id: str_field(c, "id"),
                        name: str_field(c, "name"),
                        emoji: str_field(c, "emoji"),
                    })
                    .collect()
            })
            .unwrap_or_default();
        let discussions = r["discussions"]["nodes"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|d| DiscussionItem {
                        id: str_field(d, "id"),
                        number: d["number"].as_u64().unwrap_or(0),
                        title: str_field(d, "title"),
                        body: str_field(d, "body"),
                        author_login: str_field(&d["author"], "login"),
                        category_name: str_field(&d["category"], "name"),
                        category_emoji: str_field(&d["category"], "emoji"),
                        comments_count: d["comments"]["totalCount"].as_u64().unwrap_or(0),
                        upvote_count: d["upvoteCount"].as_u64().unwrap_or(0),
                        is_answered: d["isAnswered"].as_bool().unwrap_or(false),
                        created_at: str_field(d, "createdAt"),
                        html_url: str_field(d, "url"),
                    })
                    .collect()
            })
            .unwrap_or_default();
        Ok(DiscussionsBundle {
            enabled,
            repo_node_id,
            categories,
            discussions,
        })
    }

    pub async fn get_discussion_comments(
        &self,
        owner: &str,
        repo: &str,
        number: u64,
        token: &str,
    ) -> Result<Vec<DiscussionComment>, String> {
        let q = r#"
          query($owner: String!, $repo: String!, $number: Int!) {
            repository(owner: $owner, name: $repo) {
              discussion(number: $number) {
                comments(first: 50) {
                  nodes {
                    id
                    body
                    isAnswer
                    createdAt
                    author { login }
                  }
                }
              }
            }
          }
        "#;
        let data = self
            .graphql(
                q,
                serde_json::json!({ "owner": owner, "repo": repo, "number": number }),
                token,
            )
            .await?;
        Ok(data["repository"]["discussion"]["comments"]["nodes"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|c| DiscussionComment {
                        id: str_field(c, "id"),
                        author_login: str_field(&c["author"], "login"),
                        body: str_field(c, "body"),
                        is_answer: c["isAnswer"].as_bool().unwrap_or(false),
                        created_at: str_field(c, "createdAt"),
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn create_discussion(
        &self,
        repo_node_id: &str,
        category_id: &str,
        title: &str,
        body: &str,
        token: &str,
    ) -> Result<DiscussionItem, String> {
        let q = r#"
          mutation($repoId: ID!, $catId: ID!, $title: String!, $body: String!) {
            createDiscussion(input: {
              repositoryId: $repoId,
              categoryId: $catId,
              title: $title,
              body: $body
            }) {
              discussion {
                id
                number
                title
                body
                url
                createdAt
                upvoteCount
                isAnswered
                author { login }
                category { name emoji }
                comments { totalCount }
              }
            }
          }
        "#;
        let data = self
            .graphql(
                q,
                serde_json::json!({
                    "repoId": repo_node_id,
                    "catId": category_id,
                    "title": title.trim(),
                    "body": body,
                }),
                token,
            )
            .await?;
        let d = &data["createDiscussion"]["discussion"];
        Ok(DiscussionItem {
            id: str_field(d, "id"),
            number: d["number"].as_u64().unwrap_or(0),
            title: str_field(d, "title"),
            body: str_field(d, "body"),
            author_login: str_field(&d["author"], "login"),
            category_name: str_field(&d["category"], "name"),
            category_emoji: str_field(&d["category"], "emoji"),
            comments_count: d["comments"]["totalCount"].as_u64().unwrap_or(0),
            upvote_count: d["upvoteCount"].as_u64().unwrap_or(0),
            is_answered: d["isAnswered"].as_bool().unwrap_or(false),
            created_at: str_field(d, "createdAt"),
            html_url: str_field(d, "url"),
        })
    }

    pub async fn add_discussion_comment(
        &self,
        discussion_id: &str,
        body: &str,
        token: &str,
    ) -> Result<DiscussionComment, String> {
        let q = r#"
          mutation($discussionId: ID!, $body: String!) {
            addDiscussionComment(input: {
              discussionId: $discussionId,
              body: $body
            }) {
              comment {
                id
                body
                isAnswer
                createdAt
                author { login }
              }
            }
          }
        "#;
        let data = self
            .graphql(
                q,
                serde_json::json!({
                    "discussionId": discussion_id,
                    "body": body,
                }),
                token,
            )
            .await?;
        let c = &data["addDiscussionComment"]["comment"];
        Ok(DiscussionComment {
            id: str_field(c, "id"),
            author_login: str_field(&c["author"], "login"),
            body: str_field(c, "body"),
            is_answer: c["isAnswer"].as_bool().unwrap_or(false),
            created_at: str_field(c, "createdAt"),
        })
    }

    pub async fn get_repo_insights(
        &self,
        owner: &str,
        repo: &str,
        token: Option<&str>,
    ) -> Result<RepoInsightsBundle, String> {
        let lang_url = format!("/repos/{owner}/{repo}/languages");
        let contrib_url = format!("/repos/{owner}/{repo}/contributors?per_page=15");
        let part_url = format!("/repos/{owner}/{repo}/stats/participation");
        let (lang_res, contrib_res, part_res) = tokio::join!(
            self.request_json(Method::GET, &lang_url, token, None),
            self.request_json(Method::GET, &contrib_url, token, None),
            self.request_json(Method::GET, &part_url, token, None),
        );

        let mut raw_langs: Vec<(String, u64)> = lang_res
            .ok()
            .and_then(|v| v.as_object().cloned())
            .map(|obj| {
                obj.into_iter()
                    .filter_map(|(k, v)| v.as_u64().map(|b| (k, b)))
                    .collect()
            })
            .unwrap_or_default();
        raw_langs.sort_by(|a, b| b.1.cmp(&a.1));
        let total_bytes: u64 = raw_langs.iter().map(|(_, b)| *b).sum();
        let languages = raw_langs
            .into_iter()
            .map(|(name, bytes)| LanguageShare {
                name,
                bytes,
                percent: if total_bytes > 0 {
                    ((bytes as f64 / total_bytes as f64) * 1000.0).round() / 10.0
                } else {
                    0.0
                },
            })
            .collect();

        let contributors = contrib_res
            .ok()
            .and_then(|v| v.as_array().cloned())
            .map(|arr| {
                arr.iter()
                    .map(|c| ContributorItem {
                        login: str_field(c, "login"),
                        avatar_url: str_field(c, "avatar_url"),
                        contributions: c["contributions"].as_u64().unwrap_or(0),
                        html_url: str_field(c, "html_url"),
                    })
                    .filter(|c| !c.login.is_empty())
                    .collect()
            })
            .unwrap_or_default();

        let weekly_commits: Vec<u64> = part_res
            .ok()
            .and_then(|v| v["all"].as_array().cloned())
            .map(|arr| {
                let len = arr.len();
                let start = len.saturating_sub(12);
                arr[start..]
                    .iter()
                    .map(|x| x.as_u64().unwrap_or(0))
                    .collect()
            })
            .unwrap_or_default();

        Ok(RepoInsightsBundle {
            languages,
            contributors,
            weekly_commits,
        })
    }

    pub async fn fetch_wiki_pages(&self, owner: &str, repo: &str) -> Result<Vec<WikiPage>, String> {
        if let Some(res) = crate::blood_engine::fetch_wiki_pages_with_blood(owner, repo, None).await
        {
            return res;
        }
        let base_dir = dirs::data_local_dir()
            .unwrap_or_else(std::env::temp_dir)
            .join("GitHelm")
            .join("wikis");
        let _ = std::fs::create_dir_all(&base_dir);
        let safe_name = format!(
            "{}__{}",
            owner.replace(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_', "_"),
            repo.replace(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_', "_")
        );
        let wiki_dir = base_dir.join(safe_name);
        let wiki_url = format!("https://github.com/{owner}/{repo}.wiki.git");

        let ok = if wiki_dir.join(".git").exists() {
            tokio::process::Command::new("git")
                .args(["-C", &wiki_dir.to_string_lossy(), "pull", "--ff-only"])
                .env("GIT_TERMINAL_PROMPT", "0")
                .output()
                .await
                .map(|o| o.status.success())
                .unwrap_or(false)
        } else {
            let _ = std::fs::remove_dir_all(&wiki_dir);
            tokio::process::Command::new("git")
                .args([
                    "clone",
                    "--depth",
                    "1",
                    &wiki_url,
                    &wiki_dir.to_string_lossy(),
                ])
                .env("GIT_TERMINAL_PROMPT", "0")
                .output()
                .await
                .map(|o| o.status.success())
                .unwrap_or(false)
        };

        if !ok || !wiki_dir.exists() {
            return Ok(Vec::new());
        }

        let mut pages = Vec::new();
        if let Ok(entries) = std::fs::read_dir(&wiki_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let filename = entry.file_name().to_string_lossy().to_string();
                let lo = filename.to_ascii_lowercase();
                if !(lo.ends_with(".md") || lo.ends_with(".markdown") || lo.ends_with(".txt")) {
                    continue;
                }
                if filename.starts_with('_') {
                    continue;
                }
                let content = std::fs::read_to_string(&path).unwrap_or_default();
                let slug = filename
                    .rsplit_once('.')
                    .map(|(s, _)| s.to_string())
                    .unwrap_or_else(|| filename.clone());
                let title = slug.replace('-', " ");
                pages.push(WikiPage {
                    slug,
                    title,
                    filename,
                    content,
                });
            }
        }
        pages.sort_by(|a, b| {
            let a_home = a.slug.eq_ignore_ascii_case("home");
            let b_home = b.slug.eq_ignore_ascii_case("home");
            b_home
                .cmp(&a_home)
                .then_with(|| a.title.to_ascii_lowercase().cmp(&b.title.to_ascii_lowercase()))
        });
        Ok(pages)
    }

    // ------------------------------------------------------------------------
    // Wave 10: Security Triage, Actions Secrets & Variables, Batch Topics
    // ------------------------------------------------------------------------

    pub async fn get_repo_security_bundle(
        &self,
        owner: &str,
        repo: &str,
        state_filter: Option<&str>,
        token: &str,
    ) -> Result<RepoSecurityBundle, String> {
        let st = state_filter.unwrap_or("open");
        let dep_url = if st == "all" {
            format!("https://api.github.com/repos/{owner}/{repo}/dependabot/alerts?per_page=50")
        } else {
            format!(
                "https://api.github.com/repos/{owner}/{repo}/dependabot/alerts?state={}&per_page=50",
                urlencoding_simple(st)
            )
        };
        let sec_state = if st == "dismissed" { "resolved" } else { st };
        let sec_url = if st == "all" {
            format!(
                "https://api.github.com/repos/{owner}/{repo}/secret-scanning/alerts?per_page=50"
            )
        } else {
            format!(
                "https://api.github.com/repos/{owner}/{repo}/secret-scanning/alerts?state={}&per_page=50",
                urlencoding_simple(sec_state)
            )
        };
        let code_url = if st == "all" {
            format!("https://api.github.com/repos/{owner}/{repo}/code-scanning/alerts?per_page=50")
        } else {
            format!(
                "https://api.github.com/repos/{owner}/{repo}/code-scanning/alerts?state={}&per_page=50",
                urlencoding_simple(st)
            )
        };

        let (dep_res, sec_res, code_res) = tokio::join!(
            self.request_json(Method::GET, &dep_url, Some(token), None),
            self.request_json(Method::GET, &sec_url, Some(token), None),
            self.request_json(Method::GET, &code_url, Some(token), None),
        );

        let mut alerts = Vec::new();
        let dependabot_status = match dep_res {
            Ok(v) => {
                let parsed = parse_dependabot_alerts(&v);
                let count = parsed.len();
                alerts.extend(parsed);
                format!("ok ({count})")
            }
            Err(e) => summarize_security_status(&e),
        };
        let secret_scanning_status = match sec_res {
            Ok(v) => {
                let parsed = parse_secret_scanning_alerts(&v);
                let count = parsed.len();
                alerts.extend(parsed);
                format!("ok ({count})")
            }
            Err(e) => summarize_security_status(&e),
        };
        let code_scanning_status = match code_res {
            Ok(v) => {
                let parsed = parse_code_scanning_alerts(&v);
                let count = parsed.len();
                alerts.extend(parsed);
                format!("ok ({count})")
            }
            Err(e) => summarize_security_status(&e),
        };

        alerts.sort_by(|a, b| {
            severity_rank(&a.severity)
                .cmp(&severity_rank(&b.severity))
                .then_with(|| b.created_at.cmp(&a.created_at))
        });

        Ok(RepoSecurityBundle {
            dependabot_status,
            secret_scanning_status,
            code_scanning_status,
            alerts,
        })
    }

    pub async fn update_security_alert(
        &self,
        owner: &str,
        repo: &str,
        source: &str,
        number: u64,
        state: &str,
        reason: Option<&str>,
        comment: Option<&str>,
        token: &str,
    ) -> Result<String, String> {
        let (url, body) = match source {
            "dependabot" => {
                let url = format!(
                    "https://api.github.com/repos/{owner}/{repo}/dependabot/alerts/{number}"
                );
                let mut payload = serde_json::json!({ "state": state });
                if state == "dismissed" {
                    if let Some(r) = reason.filter(|s| !s.trim().is_empty()) {
                        payload["dismissed_reason"] = Value::String(r.to_string());
                    }
                    if let Some(c) = comment.filter(|s| !s.trim().is_empty()) {
                        payload["dismissed_comment"] = Value::String(c.to_string());
                    }
                }
                (url, payload)
            }
            "secret_scanning" => {
                let url = format!(
                    "https://api.github.com/repos/{owner}/{repo}/secret-scanning/alerts/{number}"
                );
                let normalized_state = if state == "dismissed" {
                    "resolved"
                } else {
                    state
                };
                let mut payload = serde_json::json!({ "state": normalized_state });
                if normalized_state == "resolved" {
                    if let Some(r) = reason.filter(|s| !s.trim().is_empty()) {
                        payload["resolution"] = Value::String(r.to_string());
                    }
                    if let Some(c) = comment.filter(|s| !s.trim().is_empty()) {
                        payload["resolution_comment"] = Value::String(c.to_string());
                    }
                }
                (url, payload)
            }
            "code_scanning" => {
                let url = format!(
                    "https://api.github.com/repos/{owner}/{repo}/code-scanning/alerts/{number}"
                );
                let mut payload = serde_json::json!({ "state": state });
                if state == "dismissed" {
                    if let Some(r) = reason.filter(|s| !s.trim().is_empty()) {
                        payload["dismissed_reason"] = Value::String(r.to_string());
                    }
                    if let Some(c) = comment.filter(|s| !s.trim().is_empty()) {
                        payload["dismissed_comment"] = Value::String(c.to_string());
                    }
                }
                (url, payload)
            }
            _ => return Err(format!("Unsupported security alert source: {source}")),
        };

        self.request_json(Method::PATCH, &url, Some(token), Some(body))
            .await?;
        Ok(format!("Updated {source} alert #{number} → {state}"))
    }

    pub async fn get_repo_secrets_bundle(
        &self,
        owner: &str,
        repo: &str,
        environment: Option<&str>,
        token: &str,
    ) -> Result<RepoSecretsBundle, String> {
        let env_url = format!("https://api.github.com/repos/{owner}/{repo}/environments");
        let (secrets_url, vars_url) = match environment.map(str::trim).filter(|s| !s.is_empty()) {
            Some(env_name) => {
                let enc = urlencoding_simple(env_name);
                (
                    format!(
                        "https://api.github.com/repos/{owner}/{repo}/environments/{enc}/secrets?per_page=100"
                    ),
                    format!(
                        "https://api.github.com/repos/{owner}/{repo}/environments/{enc}/variables?per_page=100"
                    ),
                )
            }
            None => (
                format!("https://api.github.com/repos/{owner}/{repo}/actions/secrets?per_page=100"),
                format!(
                    "https://api.github.com/repos/{owner}/{repo}/actions/variables?per_page=100"
                ),
            ),
        };

        let (env_res, sec_res, var_res) = tokio::join!(
            self.request_json(Method::GET, &env_url, Some(token), None),
            self.request_json(Method::GET, &secrets_url, Some(token), None),
            self.request_json(Method::GET, &vars_url, Some(token), None),
        );

        let environments: Vec<String> = env_res
            .ok()
            .and_then(|v| v.get("environments").and_then(|a| a.as_array()).cloned())
            .unwrap_or_default()
            .into_iter()
            .map(|e| str_field(&e, "name"))
            .filter(|n| !n.is_empty())
            .collect();

        let secrets_val = sec_res?;
        let secrets: Vec<ActionsSecretItem> = secrets_val
            .get("secrets")
            .and_then(|a| a.as_array())
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .map(|s| ActionsSecretItem {
                name: str_field(&s, "name"),
                created_at: str_field(&s, "created_at"),
                updated_at: str_field(&s, "updated_at"),
            })
            .collect();

        let variables: Vec<ActionsVariableItem> = var_res
            .ok()
            .and_then(|v| v.get("variables").and_then(|a| a.as_array()).cloned())
            .unwrap_or_default()
            .into_iter()
            .map(|v| ActionsVariableItem {
                name: str_field(&v, "name"),
                value: str_field(&v, "value"),
                created_at: str_field(&v, "created_at"),
                updated_at: str_field(&v, "updated_at"),
            })
            .collect();

        Ok(RepoSecretsBundle {
            environments,
            secrets,
            variables,
        })
    }

    pub async fn upsert_actions_secret(
        &self,
        owner: &str,
        repo: &str,
        environment: Option<&str>,
        name: &str,
        plaintext_value: &str,
        token: &str,
    ) -> Result<String, String> {
        let clean_name = name.trim();
        if clean_name.is_empty() {
            return Err("Secret name is required.".to_string());
        }
        let (pk_url, put_url) = match environment.map(str::trim).filter(|s| !s.is_empty()) {
            Some(env_name) => {
                let enc_env = urlencoding_simple(env_name);
                let enc_name = urlencoding_simple(clean_name);
                (
                    format!(
                        "https://api.github.com/repos/{owner}/{repo}/environments/{enc_env}/secrets/public-key"
                    ),
                    format!(
                        "https://api.github.com/repos/{owner}/{repo}/environments/{enc_env}/secrets/{enc_name}"
                    ),
                )
            }
            None => {
                let enc_name = urlencoding_simple(clean_name);
                (
                    format!(
                        "https://api.github.com/repos/{owner}/{repo}/actions/secrets/public-key"
                    ),
                    format!(
                        "https://api.github.com/repos/{owner}/{repo}/actions/secrets/{enc_name}"
                    ),
                )
            }
        };

        let pk_json = self
            .request_json(Method::GET, &pk_url, Some(token), None)
            .await?;
        let key_id = str_field(&pk_json, "key_id");
        let public_key = str_field(&pk_json, "key");
        if key_id.is_empty() || public_key.is_empty() {
            return Err("GitHub returned an incomplete Actions public key.".to_string());
        }

        let encrypted_value = seal_github_secret(&public_key, plaintext_value)?;
        let body = serde_json::json!({
            "encrypted_value": encrypted_value,
            "key_id": key_id,
        });
        self.request_json(Method::PUT, &put_url, Some(token), Some(body))
            .await?;
        Ok(format!("Encrypted and saved secret {clean_name}"))
    }

    pub async fn delete_actions_secret(
        &self,
        owner: &str,
        repo: &str,
        environment: Option<&str>,
        name: &str,
        token: &str,
    ) -> Result<String, String> {
        let enc_name = urlencoding_simple(name.trim());
        let url = match environment.map(str::trim).filter(|s| !s.is_empty()) {
            Some(env_name) => format!(
                "https://api.github.com/repos/{owner}/{repo}/environments/{}/secrets/{enc_name}",
                urlencoding_simple(env_name)
            ),
            None => {
                format!("https://api.github.com/repos/{owner}/{repo}/actions/secrets/{enc_name}")
            }
        };
        self.request_json(Method::DELETE, &url, Some(token), None)
            .await?;
        Ok(format!("Deleted secret {}", name.trim()))
    }

    pub async fn upsert_actions_variable(
        &self,
        owner: &str,
        repo: &str,
        environment: Option<&str>,
        name: &str,
        value: &str,
        is_update: bool,
        token: &str,
    ) -> Result<String, String> {
        let clean_name = name.trim();
        if clean_name.is_empty() {
            return Err("Variable name is required.".to_string());
        }
        let body = serde_json::json!({
            "name": clean_name,
            "value": value,
        });
        let (method, url) = match (environment.map(str::trim).filter(|s| !s.is_empty()), is_update)
        {
            (Some(env_name), true) => (
                Method::PATCH,
                format!(
                    "https://api.github.com/repos/{owner}/{repo}/environments/{}/variables/{}",
                    urlencoding_simple(env_name),
                    urlencoding_simple(clean_name)
                ),
            ),
            (Some(env_name), false) => (
                Method::POST,
                format!(
                    "https://api.github.com/repos/{owner}/{repo}/environments/{}/variables",
                    urlencoding_simple(env_name)
                ),
            ),
            (None, true) => (
                Method::PATCH,
                format!(
                    "https://api.github.com/repos/{owner}/{repo}/actions/variables/{}",
                    urlencoding_simple(clean_name)
                ),
            ),
            (None, false) => (
                Method::POST,
                format!("https://api.github.com/repos/{owner}/{repo}/actions/variables"),
            ),
        };
        self.request_json(method, &url, Some(token), Some(body))
            .await?;
        Ok(format!("Saved variable {clean_name}"))
    }

    pub async fn delete_actions_variable(
        &self,
        owner: &str,
        repo: &str,
        environment: Option<&str>,
        name: &str,
        token: &str,
    ) -> Result<String, String> {
        let enc_name = urlencoding_simple(name.trim());
        let url = match environment.map(str::trim).filter(|s| !s.is_empty()) {
            Some(env_name) => format!(
                "https://api.github.com/repos/{owner}/{repo}/environments/{}/variables/{enc_name}",
                urlencoding_simple(env_name)
            ),
            None => {
                format!("https://api.github.com/repos/{owner}/{repo}/actions/variables/{enc_name}")
            }
        };
        self.request_json(Method::DELETE, &url, Some(token), None)
            .await?;
        Ok(format!("Deleted variable {}", name.trim()))
    }

    pub async fn batch_update_repo_topics(
        &self,
        repos: &[String],
        add_topics: &[String],
        remove_topics: &[String],
        token: &str,
    ) -> Vec<BatchRepoOpResult> {
        let mut results = Vec::with_capacity(repos.len());
        for full_name in repos {
            let started = std::time::Instant::now();
            let Some((owner, repo)) = full_name.trim().split_once('/') else {
                results.push(BatchRepoOpResult {
                    target: full_name.clone(),
                    ok: false,
                    message: "Invalid repo full_name (expected owner/repo)".to_string(),
                    elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
                });
                continue;
            };
            let url = format!("https://api.github.com/repos/{owner}/{repo}/topics");
            let current = match self.request_json(Method::GET, &url, Some(token), None).await {
                Ok(v) => v
                    .get("names")
                    .and_then(|a| a.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.as_str().map(|s| s.to_string()))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default(),
                Err(e) => {
                    results.push(BatchRepoOpResult {
                        target: full_name.clone(),
                        ok: false,
                        message: e,
                        elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
                    });
                    continue;
                }
            };

            let merged = merge_repo_topics(&current, add_topics, remove_topics);
            let body = serde_json::json!({ "names": merged });
            match self
                .request_json(Method::PUT, &url, Some(token), Some(body))
                .await
            {
                Ok(_) => results.push(BatchRepoOpResult {
                    target: full_name.clone(),
                    ok: true,
                    message: format!("Topics updated ({} total)", merged.len()),
                    elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
                }),
                Err(e) => results.push(BatchRepoOpResult {
                    target: full_name.clone(),
                    ok: false,
                    message: e,
                    elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
                }),
            }
        }
        results
    }

    pub async fn list_my_orgs_and_projects(
        &self,
        token: &str,
    ) -> Result<crate::models::MyOrgsAndProjectsBundle, String> {
        let orgs_val = self
            .request_json(
                Method::GET,
                "https://api.github.com/user/orgs?per_page=30",
                Some(token),
                None,
            )
            .await
            .unwrap_or(Value::Array(Vec::new()));

        let orgs: Vec<crate::models::OrgSummary> = orgs_val
            .as_array()
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .map(|o| {
                let login = str_field(&o, "login");
                crate::models::OrgSummary {
                    html_url: format!("https://github.com/{login}"),
                    login,
                    avatar_url: str_field(&o, "avatar_url"),
                    description: str_field(&o, "description"),
                }
            })
            .collect();

        let q = r#"
          query {
            viewer {
              login
              projectsV2(first: 20, orderBy: { field: UPDATED_AT, direction: DESC }) {
                nodes {
                  id
                  number
                  title
                  url
                  closed
                  shortDescription
                  items { totalCount }
                }
              }
            }
          }
        "#;
        let mut viewer_projects = Vec::new();
        if let Ok(data) = self.graphql(q, serde_json::json!({}), token).await {
            let viewer_login = str_field(&data["viewer"], "login");
            if let Some(nodes) = data["viewer"]["projectsV2"]["nodes"].as_array() {
                for n in nodes {
                    if n.is_null() {
                        continue;
                    }
                    viewer_projects.push(crate::models::ProjectV2Summary {
                        id: str_field(n, "id"),
                        number: n["number"].as_u64().unwrap_or(0),
                        title: str_field(n, "title"),
                        url: str_field(n, "url"),
                        closed: n["closed"].as_bool().unwrap_or(false),
                        short_description: str_field(n, "shortDescription"),
                        total_items: n["items"]["totalCount"].as_u64().unwrap_or(0),
                        owner_login: viewer_login.clone(),
                        owner_kind: "user".to_string(),
                    });
                }
            }
        }

        Ok(crate::models::MyOrgsAndProjectsBundle {
            orgs,
            viewer_projects,
        })
    }

    pub async fn get_org_command_bundle(
        &self,
        org_login: &str,
        token: &str,
    ) -> Result<crate::models::OrgCommandBundle, String> {
        let repos_url = format!(
            "https://api.github.com/orgs/{org_login}/repos?sort=updated&per_page=30"
        );
        let repos_val = self
            .request_json(Method::GET, &repos_url, Some(token), None)
            .await?;
        let repos: Vec<RepoSummary> = repos_val
            .as_array()
            .cloned()
            .unwrap_or_default()
            .iter()
            .map(parse_repo)
            .collect();

        let prs_url = format!(
            "https://api.github.com/search/issues?q=org:{org_login}+type:pr+state:open&sort=updated&per_page=40"
        );
        let prs_val = self
            .request_json(Method::GET, &prs_url, Some(token), None)
            .await
            .unwrap_or(Value::Null);
        let raw_pr_items = prs_val["items"].as_array().cloned().unwrap_or_default();
        let open_prs: Vec<IssueItem> = raw_pr_items
            .iter()
            .map(|v| {
                let repo_slug = v["repository_url"]
                    .as_str()
                    .and_then(|u| u.strip_prefix("https://api.github.com/repos/"))
                    .unwrap_or("");
                parse_issue(v, repo_slug)
            })
            .collect();

        let mut reviewer_map: std::collections::HashMap<String, (String, Vec<IssueItem>)> =
            std::collections::HashMap::new();
        for (raw, parsed) in raw_pr_items.iter().zip(open_prs.iter()) {
            let mut assigned_any = false;
            if let Some(assignees) = raw["assignees"].as_array() {
                for a in assignees {
                    let login = str_field(a, "login");
                    if !login.is_empty() {
                        assigned_any = true;
                        let avatar = str_field(a, "avatar_url");
                        let entry = reviewer_map
                            .entry(login)
                            .or_insert_with(|| (avatar, Vec::new()));
                        entry.1.push(parsed.clone());
                    }
                }
            }
            if !assigned_any && !parsed.user_login.is_empty() {
                let entry = reviewer_map
                    .entry(format!("@{} (unassigned)", parsed.user_login))
                    .or_insert_with(|| (parsed.user_avatar.clone(), Vec::new()));
                entry.1.push(parsed.clone());
            }
        }
        let mut review_load: Vec<crate::models::TeamReviewLoadEntry> = reviewer_map
            .into_iter()
            .map(|(reviewer, (avatar_url, prs))| crate::models::TeamReviewLoadEntry {
                pending_count: prs.len() as u64,
                reviewer,
                avatar_url,
                prs,
            })
            .collect();
        review_load.sort_by(|a, b| {
            b.pending_count
                .cmp(&a.pending_count)
                .then_with(|| a.reviewer.cmp(&b.reviewer))
        });

        let q = r#"
          query($org: String!) {
            organization(login: $org) {
              projectsV2(first: 20, orderBy: { field: UPDATED_AT, direction: DESC }) {
                nodes {
                  id
                  number
                  title
                  url
                  closed
                  shortDescription
                  items { totalCount }
                }
              }
            }
          }
        "#;
        let mut projects = Vec::new();
        if let Ok(data) = self
            .graphql(q, serde_json::json!({ "org": org_login }), token)
            .await
        {
            if let Some(nodes) = data["organization"]["projectsV2"]["nodes"].as_array() {
                for n in nodes {
                    if n.is_null() {
                        continue;
                    }
                    projects.push(crate::models::ProjectV2Summary {
                        id: str_field(n, "id"),
                        number: n["number"].as_u64().unwrap_or(0),
                        title: str_field(n, "title"),
                        url: str_field(n, "url"),
                        closed: n["closed"].as_bool().unwrap_or(false),
                        short_description: str_field(n, "shortDescription"),
                        total_items: n["items"]["totalCount"].as_u64().unwrap_or(0),
                        owner_login: org_login.to_string(),
                        owner_kind: "org".to_string(),
                    });
                }
            }
        }

        Ok(crate::models::OrgCommandBundle {
            org_login: org_login.to_string(),
            repos,
            open_prs,
            review_load,
            projects,
        })
    }

    pub async fn get_project_v2_board(
        &self,
        owner_login: &str,
        owner_kind: &str,
        project_number: u64,
        token: &str,
    ) -> Result<crate::models::ProjectV2Board, String> {
        let root_field = if owner_kind == "org" {
            "organization"
        } else {
            "user"
        };
        let q = format!(
            r#"
          query($login: String!, $num: Int!) {{
            {root_field}(login: $login) {{
              projectV2(number: $num) {{
                id
                number
                title
                url
                closed
                shortDescription
                field(name: "Status") {{
                  ... on ProjectV2SingleSelectField {{
                    options {{ name }}
                  }}
                }}
                items(first: 50) {{
                  totalCount
                  nodes {{
                    id
                    updatedAt
                    fieldValueByName(name: "Status") {{
                      ... on ProjectV2ItemFieldSingleSelectValue {{ name }}
                    }}
                    content {{
                      __typename
                      ... on Issue {{
                        title
                        number
                        url
                        repository {{ nameWithOwner }}
                        assignees(first: 5) {{ nodes {{ login }} }}
                      }}
                      ... on PullRequest {{
                        title
                        number
                        url
                        repository {{ nameWithOwner }}
                        assignees(first: 5) {{ nodes {{ login }} }}
                      }}
                      ... on DraftIssue {{
                        title
                        assignees(first: 5) {{ nodes {{ login }} }}
                      }}
                    }}
                  }}
                }}
              }}
            }}
          }}
        "#
        );

        let data = self
            .graphql(
                &q,
                serde_json::json!({ "login": owner_login, "num": project_number }),
                token,
            )
            .await?;
        let p = &data[root_field]["projectV2"];
        if p.is_null() {
            return Err(format!(
                "Project #{project_number} not found for {owner_login} (ensure token has read:project scope)."
            ));
        }

        let mut status_columns: Vec<String> = p["field"]["options"]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|o| o["name"].as_str().map(|s| s.to_string()))
            .collect();
        if status_columns.is_empty() {
            status_columns = vec![
                "Todo".to_string(),
                "In Progress".to_string(),
                "Done".to_string(),
            ];
        }

        let mut items = Vec::new();
        if let Some(nodes) = p["items"]["nodes"].as_array() {
            for node in nodes {
                let content = &node["content"];
                if content.is_null() {
                    continue;
                }
                let status = node["fieldValueByName"]["name"]
                    .as_str()
                    .unwrap_or("No Status")
                    .to_string();
                let kind = match content["__typename"].as_str().unwrap_or("") {
                    "PullRequest" => "PULL_REQUEST",
                    "DraftIssue" => "DRAFT_ISSUE",
                    _ => "ISSUE",
                }
                .to_string();
                let assignees: Vec<String> = content["assignees"]["nodes"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default()
                    .into_iter()
                    .filter_map(|a| a["login"].as_str().map(|s| s.to_string()))
                    .collect();
                items.push(crate::models::ProjectV2Item {
                    id: str_field(node, "id"),
                    title: str_field(content, "title"),
                    status,
                    kind,
                    number: content["number"].as_u64(),
                    url: str_field(content, "url"),
                    repo_full_name: str_field(&content["repository"], "nameWithOwner"),
                    assignees,
                    updated_at: str_field(node, "updatedAt"),
                });
            }
        }

        let project = crate::models::ProjectV2Summary {
            id: str_field(p, "id"),
            number: p["number"].as_u64().unwrap_or(project_number),
            title: str_field(p, "title"),
            url: str_field(p, "url"),
            closed: p["closed"].as_bool().unwrap_or(false),
            short_description: str_field(p, "shortDescription"),
            total_items: p["items"]["totalCount"].as_u64().unwrap_or(items.len() as u64),
            owner_login: owner_login.to_string(),
            owner_kind: owner_kind.to_string(),
        };

        Ok(crate::models::ProjectV2Board {
            project,
            status_columns,
            items,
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

fn parse_reactions(v: &Value) -> ReactionCounts {
    ReactionCounts {
        plus_one: v["+1"].as_u64().unwrap_or(0),
        minus_one: v["-1"].as_u64().unwrap_or(0),
        laugh: v["laugh"].as_u64().unwrap_or(0),
        hooray: v["hooray"].as_u64().unwrap_or(0),
        confused: v["confused"].as_u64().unwrap_or(0),
        heart: v["heart"].as_u64().unwrap_or(0),
        rocket: v["rocket"].as_u64().unwrap_or(0),
        eyes: v["eyes"].as_u64().unwrap_or(0),
        total_count: v["total_count"].as_u64().unwrap_or(0),
    }
}

fn parse_commit_summary(v: &Value) -> CommitSummary {
    let sha = str_field(v, "sha");
    let short_sha = sha.chars().take(7).collect();
    let full_msg = str_field(&v["commit"], "message");
    let mut lines = full_msg.lines();
    let message = lines.next().unwrap_or("").to_string();
    let body = lines.collect::<Vec<_>>().join("\n").trim().to_string();
    let author_name = str_field(&v["commit"]["author"], "name");
    let author_login = str_field(&v["author"], "login");
    let author_avatar = str_field(&v["author"], "avatar_url");
    let date = str_field(&v["commit"]["author"], "date");
    CommitSummary {
        sha,
        short_sha,
        message,
        body,
        author_name: if author_name.is_empty() {
            author_login.clone()
        } else {
            author_name
        },
        author_login,
        author_avatar,
        date,
        html_url: str_field(v, "html_url"),
    }
}

pub fn format_user_event_summary(kind: &str, payload: &Value) -> String {
    if let Ok(payload_json) = serde_json::to_string(payload) {
        if let Some(summary) =
            crate::blood_engine::format_user_event_summary_with_blood(kind, &payload_json)
        {
            return summary;
        }
    }
    match kind {
        "PushEvent" => {
            let count = payload["commits"]
                .as_array()
                .map(|a| a.len())
                .unwrap_or(0);
            let branch = payload["ref"]
                .as_str()
                .unwrap_or("")
                .trim_start_matches("refs/heads/");
            if count > 0 {
                format!("Pushed {count} commit(s) to {branch}")
            } else {
                format!("Pushed updates to {branch}")
            }
        }
        "PullRequestEvent" => {
            let action = str_field(payload, "action");
            let num = payload["pull_request"]["number"].as_u64().unwrap_or(0);
            let title = str_field(&payload["pull_request"], "title");
            format!("{action} PR #{num}: {title}")
        }
        "IssuesEvent" => {
            let action = str_field(payload, "action");
            let num = payload["issue"]["number"].as_u64().unwrap_or(0);
            let title = str_field(&payload["issue"], "title");
            format!("{action} issue #{num}: {title}")
        }
        "IssueCommentEvent" => {
            let num = payload["issue"]["number"].as_u64().unwrap_or(0);
            format!("Commented on #{num}")
        }
        "WatchEvent" => "Starred repository".to_string(),
        "ForkEvent" => "Forked repository".to_string(),
        "CreateEvent" => {
            let ref_type = str_field(payload, "ref_type");
            let ref_name = str_field(payload, "ref");
            format!("Created {ref_type} {ref_name}").trim().to_string()
        }
        "ReleaseEvent" => {
            let tag = str_field(&payload["release"], "tag_name");
            format!("Published release {tag}")
        }
        other => other.trim_end_matches("Event").to_string(),
    }
}

fn parse_user_event(v: &Value) -> UserEventItem {
    let kind = str_field(v, "type");
    let summary = format_user_event_summary(&kind, &v["payload"]);
    UserEventItem {
        id: str_field(v, "id"),
        kind,
        repo_name: str_field(&v["repo"], "name"),
        summary,
        created_at: str_field(v, "created_at"),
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

    let assignees = v["assignees"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|a| str_field(a, "login"))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let milestone_title = v["milestone"]["title"].as_str().map(|s| s.to_string());
    let milestone_number = v["milestone"]["number"].as_u64();

    IssueItem {
        id: v["id"].as_u64().unwrap_or(0),
        number: v["number"].as_u64().unwrap_or(0),
        title: str_field(v, "title"),
        state: str_field(v, "state"),
        body: str_field(v, "body"),
        user_login: str_field(&v["user"], "login"),
        user_avatar: str_field(&v["user"], "avatar_url"),
        labels,
        assignees,
        milestone_title,
        milestone_number,
        reactions: parse_reactions(&v["reactions"]),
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
    let priority = if bucket == "bot" { 20 } else { 50 };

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
        priority,
    }
}

pub fn strip_ansi_codes(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            if matches!(chars.peek(), Some('[')) {
                chars.next();
                while let Some(&nc) = chars.peek() {
                    chars.next();
                    if nc.is_ascii_alphabetic() {
                        break;
                    }
                }
                continue;
            }
        }
        out.push(c);
    }
    out
}

pub fn truncate_log_preserving_tail(raw_log: &str, max_bytes: usize) -> (String, usize, bool) {
    let total_lines = raw_log.lines().count();
    if raw_log.len() <= max_bytes {
        return (raw_log.to_string(), total_lines, false);
    }
    let start_approx = raw_log.len().saturating_sub(max_bytes);
    let mut start = start_approx;
    while start < raw_log.len() && !raw_log.is_char_boundary(start) {
        start += 1;
    }
    let sliced = &raw_log[start..];
    let tail = match sliced.find('\n') {
        Some(nl) => &sliced[nl + 1..],
        None => sliced,
    };
    let mut out = String::with_capacity(tail.len() + 64);
    out.push_str("[... earlier log lines truncated to preserve failing tail ...]\n");
    out.push_str(tail);
    (out, total_lines, true)
}

fn is_ci_error_line(plain_line: &str) -> bool {
    let lower = plain_line.to_ascii_lowercase();
    plain_line.contains("##[error]")
        || lower.contains("error[")
        || lower.contains("error:")
        || lower.contains("process completed with exit code")
        || lower.contains("assertionerror")
        || lower.contains("panicked at")
        || lower.contains("fatal:")
        || plain_line.contains("FAIL ")
        || plain_line.contains("FAILED")
}

pub fn extract_failing_log_excerpt(raw_log: &str, max_lines: usize) -> (Option<usize>, String) {
    let lines: Vec<&str> = raw_log.lines().collect();
    if lines.is_empty() {
        return (None, String::new());
    }
    let stripped: Vec<String> = lines.iter().map(|l| strip_ansi_codes(l)).collect();
    let first_err_idx = stripped.iter().position(|l| is_ci_error_line(l));
    let max_lines = max_lines.max(1);

    let (start, end) = if let Some(idx) = first_err_idx {
        let s = idx.saturating_sub(10);
        let e = (s + max_lines).min(stripped.len());
        (s, e)
    } else {
        let s = stripped.len().saturating_sub(max_lines);
        (s, stripped.len())
    };

    let excerpt = stripped[start..end].join("\n");
    (first_err_idx.map(|i| i + 1), excerpt)
}

pub fn parse_release_item(v: &Value) -> ReleaseItem {
    if let Ok(raw_json) = serde_json::to_string(v) {
        if let Some(item) = crate::blood_engine::parse_release_item_with_blood(&raw_json) {
            return item;
        }
    }
    let tag_name = str_field(v, "tag_name");
    let raw_name = str_field(v, "name");
    ReleaseItem {
        id: v["id"].as_u64().unwrap_or(0),
        tag_name: tag_name.clone(),
        name: if raw_name.is_empty() { tag_name } else { raw_name },
        body: str_field(v, "body"),
        draft: v["draft"].as_bool().unwrap_or(false),
        prerelease: v["prerelease"].as_bool().unwrap_or(false),
        published_at: str_field(v, "published_at"),
        html_url: str_field(v, "html_url"),
        upload_url: str_field(v, "upload_url"),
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
    }
}

pub fn build_asset_upload_url(upload_url_template: &str, filename: &str) -> String {
    if let Some(url) =
        crate::blood_engine::build_asset_upload_url_with_blood(upload_url_template, filename)
    {
        return url;
    }
    let base = upload_url_template
        .split('{')
        .next()
        .unwrap_or(upload_url_template)
        .trim();
    format!("{base}?name={}", urlencoding_simple(filename))
}

pub fn sanitize_artifact_filename(name: &str) -> String {
    if let Some(cleaned) = crate::blood_engine::sanitize_artifact_filename_with_blood(name) {
        return cleaned;
    }
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(|c| c == '.' || c == '_');
    if trimmed.is_empty() {
        "artifact".to_string()
    } else {
        trimmed.to_string()
    }
}

fn unquote_yaml_value(raw: &str) -> String {
    let s = raw.trim();
    if (s.starts_with('"') && s.ends_with('"') && s.len() >= 2)
        || (s.starts_with('\'') && s.ends_with('\'') && s.len() >= 2)
    {
        s[1..s.len() - 1].to_string()
    } else {
        s.to_string()
    }
}

pub fn parse_workflow_dispatch_inputs(yaml_content: &str) -> WorkflowDispatchSchema {
    if let Some(schema) = crate::blood_engine::parse_workflow_dispatch_inputs_with_blood(yaml_content)
    {
        return schema;
    }
    let lines: Vec<&str> = yaml_content.lines().collect();
    let mut dispatch_indent: Option<usize> = None;
    let mut dispatch_line_idx: Option<usize> = None;

    for (idx, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let indent = line.len() - line.trim_start_matches(' ').len();
        if trimmed == "workflow_dispatch:"
            || trimmed.starts_with("workflow_dispatch:")
            || trimmed == "- workflow_dispatch"
            || (trimmed.starts_with("on:") && trimmed.contains("workflow_dispatch"))
        {
            dispatch_indent = Some(indent);
            dispatch_line_idx = Some(idx);
            break;
        }
    }

    let (Some(wd_indent), Some(start_idx)) = (dispatch_indent, dispatch_line_idx) else {
        return WorkflowDispatchSchema {
            supports_dispatch: false,
            inputs: Vec::new(),
        };
    };

    let mut inputs: Vec<WorkflowDispatchInput> = Vec::new();
    let mut inputs_indent: Option<usize> = None;
    let mut current_input_indent: Option<usize> = None;
    let mut current: Option<WorkflowDispatchInput> = None;
    let mut in_options = false;
    let mut options_indent: usize = 0;

    for line in lines.iter().skip(start_idx + 1) {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let indent = line.len() - line.trim_start_matches(' ').len();
        if indent <= wd_indent {
            break;
        }

        if inputs_indent.is_none() {
            if trimmed == "inputs:" {
                inputs_indent = Some(indent);
            }
            continue;
        }

        let inp_ind = inputs_indent.unwrap();
        if indent <= inp_ind {
            break;
        }

        if in_options && indent > options_indent && trimmed.starts_with('-') {
            let opt = unquote_yaml_value(trimmed.trim_start_matches('-'));
            if !opt.is_empty() {
                if let Some(ref mut cur) = current {
                    cur.options.push(opt);
                }
            }
            continue;
        } else if in_options && indent <= options_indent {
            in_options = false;
        }

        if current_input_indent.is_none() || Some(indent) == current_input_indent {
            if let Some(key) = trimmed.strip_suffix(':') {
                if let Some(prev) = current.take() {
                    inputs.push(prev);
                }
                current_input_indent = Some(indent);
                in_options = false;
                current = Some(WorkflowDispatchInput {
                    name: key.trim().to_string(),
                    description: String::new(),
                    required: false,
                    input_type: "string".to_string(),
                    default_value: String::new(),
                    options: Vec::new(),
                });
                continue;
            }
        }

        if let Some(ref mut cur) = current {
            if let Some((k, v)) = trimmed.split_once(':') {
                let key = k.trim();
                let val = unquote_yaml_value(v);
                match key {
                    "description" => cur.description = val,
                    "required" => cur.required = val.eq_ignore_ascii_case("true"),
                    "type" => {
                        if !val.is_empty() {
                            cur.input_type = val;
                        }
                    }
                    "default" => cur.default_value = val,
                    "options" => {
                        in_options = true;
                        options_indent = indent;
                    }
                    _ => {}
                }
            }
        }
    }

    if let Some(last) = current.take() {
        inputs.push(last);
    }

    WorkflowDispatchSchema {
        supports_dispatch: true,
        inputs,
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

pub fn seal_github_secret(public_key_b64: &str, secret_value: &str) -> Result<String, String> {
    crate::blood_engine::seal_github_secret_with_blood(public_key_b64, secret_value)
        .unwrap_or_else(|| Err("Blood engine cdylib is required to seal GitHub Actions secrets.".to_string()))
}

fn summarize_security_status(err: &str) -> String {
    if let Some(status) = crate::blood_engine::summarize_security_status_with_blood(err) {
        return status;
    }
    let lower = err.to_ascii_lowercase();
    if lower.contains("403") || lower.contains("not enabled") || lower.contains("disabled") {
        "disabled or missing scope".to_string()
    } else if lower.contains("404") {
        "not enabled".to_string()
    } else {
        format!("unavailable: {}", err.chars().take(80).collect::<String>())
    }
}

fn severity_rank(severity: &str) -> u8 {
    match severity.to_ascii_lowercase().as_str() {
        "critical" => 0,
        "high" | "error" => 1,
        "medium" | "warning" => 2,
        "low" => 3,
        _ => 4,
    }
}

pub fn parse_dependabot_alerts(v: &Value) -> Vec<SecurityAlertItem> {
    if let Ok(raw_json) = serde_json::to_string(v) {
        if let Some(alerts) = crate::blood_engine::parse_dependabot_alerts_with_blood(&raw_json) {
            return alerts;
        }
    }
    v.as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|item| {
            let pkg = item
                .pointer("/dependency/package/name")
                .and_then(|x| x.as_str())
                .unwrap_or("dependency");
            let eco = item
                .pointer("/dependency/package/ecosystem")
                .and_then(|x| x.as_str())
                .unwrap_or("");
            let summary = item
                .pointer("/security_advisory/summary")
                .and_then(|x| x.as_str())
                .unwrap_or("Dependabot security alert");
            let severity = item
                .pointer("/security_vulnerability/severity")
                .or_else(|| item.pointer("/security_advisory/severity"))
                .and_then(|x| x.as_str())
                .unwrap_or("medium")
                .to_ascii_lowercase();
            let manifest = item
                .pointer("/dependency/manifest_path")
                .and_then(|x| x.as_str())
                .unwrap_or("");
            let detail = if eco.is_empty() {
                format!("{pkg} — {summary}")
            } else {
                format!("{pkg} ({eco}) — {summary}")
            };
            SecurityAlertItem {
                source: "dependabot".to_string(),
                number: item.get("number").and_then(|x| x.as_u64()).unwrap_or(0),
                state: str_field(&item, "state"),
                severity,
                title: summary.to_string(),
                detail,
                location: manifest.to_string(),
                html_url: str_field(&item, "html_url"),
                created_at: str_field(&item, "created_at"),
                dismissed_reason: item
                    .get("dismissed_reason")
                    .and_then(|x| x.as_str())
                    .map(|s| s.to_string()),
            }
        })
        .collect()
}

pub fn parse_secret_scanning_alerts(v: &Value) -> Vec<SecurityAlertItem> {
    if let Ok(raw_json) = serde_json::to_string(v) {
        if let Some(alerts) =
            crate::blood_engine::parse_secret_scanning_alerts_with_blood(&raw_json)
        {
            return alerts;
        }
    }
    v.as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|item| {
            let label = str_field(&item, "secret_type_display_name");
            let secret_type = str_field(&item, "secret_type");
            let title = if !label.is_empty() {
                label
            } else if !secret_type.is_empty() {
                secret_type
            } else {
                "Exposed secret detected".to_string()
            };
            let validity = str_field(&item, "validity");
            let detail = if validity.is_empty() {
                "Secret scanning detected a potential credential leak".to_string()
            } else {
                format!("Validity: {validity}")
            };
            SecurityAlertItem {
                source: "secret_scanning".to_string(),
                number: item.get("number").and_then(|x| x.as_u64()).unwrap_or(0),
                state: str_field(&item, "state"),
                severity: "critical".to_string(),
                title,
                detail,
                location: str_field(&item, "locations_url"),
                html_url: str_field(&item, "html_url"),
                created_at: str_field(&item, "created_at"),
                dismissed_reason: item
                    .get("resolution")
                    .and_then(|x| x.as_str())
                    .map(|s| s.to_string()),
            }
        })
        .collect()
}

pub fn parse_code_scanning_alerts(v: &Value) -> Vec<SecurityAlertItem> {
    if let Ok(raw_json) = serde_json::to_string(v) {
        if let Some(alerts) = crate::blood_engine::parse_code_scanning_alerts_with_blood(&raw_json)
        {
            return alerts;
        }
    }
    v.as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|item| {
            let rule_desc = item
                .pointer("/rule/description")
                .or_else(|| item.pointer("/rule/name"))
                .and_then(|x| x.as_str())
                .unwrap_or("Code scanning finding");
            let tool = item
                .pointer("/tool/name")
                .and_then(|x| x.as_str())
                .unwrap_or("CodeQL");
            let severity = item
                .pointer("/rule/security_severity_level")
                .or_else(|| item.pointer("/rule/severity"))
                .and_then(|x| x.as_str())
                .unwrap_or("warning")
                .to_ascii_lowercase();
            let path = item
                .pointer("/most_recent_instance/location/path")
                .and_then(|x| x.as_str())
                .unwrap_or("");
            let line = item
                .pointer("/most_recent_instance/location/start_line")
                .and_then(|x| x.as_u64());
            let location = match (path.is_empty(), line) {
                (false, Some(l)) => format!("{path}:{l}"),
                (false, None) => path.to_string(),
                _ => String::new(),
            };
            let msg = item
                .pointer("/most_recent_instance/message/text")
                .and_then(|x| x.as_str())
                .unwrap_or(rule_desc);
            SecurityAlertItem {
                source: "code_scanning".to_string(),
                number: item.get("number").and_then(|x| x.as_u64()).unwrap_or(0),
                state: str_field(&item, "state"),
                severity,
                title: rule_desc.to_string(),
                detail: format!("[{tool}] {msg}"),
                location,
                html_url: str_field(&item, "html_url"),
                created_at: str_field(&item, "created_at"),
                dismissed_reason: item
                    .get("dismissed_reason")
                    .and_then(|x| x.as_str())
                    .map(|s| s.to_string()),
            }
        })
        .collect()
}

pub fn merge_repo_topics(
    existing: &[String],
    add_topics: &[String],
    remove_topics: &[String],
) -> Vec<String> {
    if let Some(merged) =
        crate::blood_engine::merge_repo_topics_with_blood(existing, add_topics, remove_topics)
    {
        return merged;
    }
    let remove_set: std::collections::HashSet<String> = remove_topics
        .iter()
        .map(|t| t.trim().to_ascii_lowercase())
        .filter(|t| !t.is_empty())
        .collect();
    let mut out: Vec<String> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();

    for t in existing.iter().chain(add_topics.iter()) {
        let norm = t.trim().to_ascii_lowercase();
        if norm.is_empty() || remove_set.contains(&norm) || !seen.insert(norm.clone()) {
            continue;
        }
        out.push(norm);
    }
    out
}
