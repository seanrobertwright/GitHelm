use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Account {
    pub login: String,
    pub name: String,
    pub avatar_url: String,
    pub html_url: String,
    pub auth_source: String,
    #[serde(skip_serializing)]
    pub token: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AccountPublic {
    pub login: String,
    pub name: String,
    pub avatar_url: String,
    pub html_url: String,
    pub auth_source: String,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalAuthDetection {
    pub gh_cli_available: bool,
    pub gh_cli_login: Option<String>,
    pub git_it_available: bool,
    pub git_it_owner: Option<String>,
    pub git_it_repo: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceFlowStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RateLimitInfo {
    pub limit: u64,
    pub remaining: u64,
    pub reset_epoch: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineTelemetry {
    pub blood_available: bool,
    pub blood_version: String,
    pub last_search_ms: f64,
    pub last_scan_ms: f64,
    pub offline_cache_entries: usize,
    pub offline_last_synced: Option<String>,
    pub rate_limit: RateLimitInfo,
    pub active_ai_provider: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub workspace_roots: Vec<String>,
    pub git_it_owner: String,
    pub git_it_repo: String,
    pub oauth_client_id: String,
    pub preferred_ai_provider: String,
    pub ai_api_key: String,
    pub theme: String,
    #[serde(default = "default_true")]
    pub desktop_notifications: bool,
}

fn default_true() -> bool {
    true
}

impl Default for AppSettings {
    fn default() -> Self {
        let mut roots = Vec::new();
        if std::path::Path::new("E:\\Projects").exists() {
            roots.push("E:\\Projects".to_string());
        } else if let Some(home) = dirs::home_dir() {
            let p = home.join("Projects");
            if p.exists() {
                roots.push(p.to_string_lossy().to_string());
            }
        }
        Self {
            workspace_roots: roots,
            git_it_owner: String::new(),
            git_it_repo: "my-hits".to_string(),
            // Official public GitHub CLI OAuth Client ID fallback when custom ID is unset
            oauth_client_id: "178c6fc778ccc68e1d6a".to_string(),
            preferred_ai_provider: "auto".to_string(),
            ai_api_key: String::new(),
            theme: "dark".to_string(),
            desktop_notifications: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepoSummary {
    pub id: u64,
    pub full_name: String,
    pub name: String,
    pub owner: String,
    pub owner_avatar: String,
    pub description: String,
    pub private: bool,
    pub fork: bool,
    pub html_url: String,
    pub language: String,
    pub stargazers_count: u64,
    pub forks_count: u64,
    pub open_issues_count: u64,
    pub default_branch: String,
    pub updated_at: String,
    pub topics: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub kind: String, // "file" | "dir"
    pub size: u64,
    pub sha: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloudFileContent {
    pub name: String,
    pub path: String,
    pub sha: String,
    pub size: u64,
    pub content: String,
    pub encoding: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ReactionCounts {
    pub plus_one: u64,
    pub minus_one: u64,
    pub laugh: u64,
    pub hooray: u64,
    pub confused: u64,
    pub heart: u64,
    pub rocket: u64,
    pub eyes: u64,
    pub total_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IssueItem {
    pub id: u64,
    pub number: u64,
    pub title: String,
    pub state: String,
    pub body: String,
    pub user_login: String,
    pub user_avatar: String,
    pub labels: Vec<LabelInfo>,
    #[serde(default)]
    pub assignees: Vec<String>,
    #[serde(default)]
    pub milestone_title: Option<String>,
    #[serde(default)]
    pub milestone_number: Option<u64>,
    #[serde(default)]
    pub reactions: ReactionCounts,
    pub comments_count: u64,
    pub created_at: String,
    pub updated_at: String,
    pub html_url: String,
    pub repo_full_name: String,
    pub is_pr: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LabelInfo {
    pub name: String,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentItem {
    pub id: u64,
    pub user_login: String,
    pub user_avatar: String,
    pub body: String,
    pub created_at: String,
    pub path: Option<String>,
    pub line: Option<u64>,
    #[serde(default)]
    pub reactions: ReactionCounts,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrDetail {
    pub number: u64,
    pub title: String,
    pub state: String,
    pub draft: bool,
    pub merged: bool,
    pub mergeable: Option<bool>,
    pub body: String,
    pub user_login: String,
    pub user_avatar: String,
    pub head_ref: String,
    #[serde(default)]
    pub head_sha: String,
    pub base_ref: String,
    pub additions: u64,
    pub deletions: u64,
    pub changed_files: u64,
    pub created_at: String,
    pub updated_at: String,
    pub html_url: String,
    #[serde(default)]
    pub reactions: ReactionCounts,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrFileDiff {
    pub filename: String,
    pub status: String,
    pub additions: u64,
    pub deletions: u64,
    pub patch: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffStatsReport {
    pub ok: bool,
    pub engine: String,
    pub additions: u64,
    pub deletions: u64,
    pub hunks: u64,
    pub files_touched: u64,
    pub touches_auth_or_secrets: bool,
    pub touches_deps_or_config: bool,
    pub risk_level: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkflowStepItem {
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub number: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkflowJobItem {
    pub id: u64,
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub html_url: String,
    pub steps: Vec<WorkflowStepItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkflowJobLogResponse {
    pub job_id: u64,
    pub raw_log: String,
    pub total_lines: usize,
    pub truncated: bool,
    pub first_error_line: Option<usize>,
    pub error_excerpt: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkflowDefinitionItem {
    pub id: u64,
    pub name: String,
    pub path: String,
    pub state: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkflowDispatchInput {
    pub name: String,
    pub description: String,
    pub required: bool,
    pub input_type: String,
    pub default_value: String,
    pub options: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkflowDispatchSchema {
    pub supports_dispatch: bool,
    pub inputs: Vec<WorkflowDispatchInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkflowArtifactItem {
    pub id: u64,
    pub name: String,
    pub size_in_bytes: u64,
    pub expired: bool,
    pub created_at: String,
    pub expires_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkflowRunItem {
    pub id: u64,
    pub name: String,
    pub head_branch: String,
    pub head_sha: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub event: String,
    pub created_at: String,
    pub html_url: String,
    pub actor_login: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationItem {
    pub id: String,
    pub unread: bool,
    pub reason: String,
    pub updated_at: String,
    pub subject_title: String,
    pub subject_type: String,
    pub subject_number: Option<u64>,
    pub repo_full_name: String,
    pub bucket: String, // "review_requested" | "mention" | "ci_failure" | "general" | "bot" | "human"
    #[serde(default)]
    pub priority: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReleaseItem {
    pub id: u64,
    pub tag_name: String,
    pub name: String,
    pub body: String,
    pub draft: bool,
    pub prerelease: bool,
    pub published_at: String,
    pub html_url: String,
    #[serde(default)]
    pub upload_url: String,
    pub assets: Vec<ReleaseAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeneratedReleaseNotes {
    pub name: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalTagItem {
    pub name: String,
    pub short_sha: String,
    pub message: String,
    pub date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalWorktreeItem {
    pub path: String,
    pub head_sha: String,
    pub branch: String,
    pub is_main: bool,
    pub is_bare: bool,
    pub is_detached: bool,
    pub is_locked: bool,
    pub prunable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalRemoteItem {
    pub name: String,
    pub fetch_url: String,
    pub push_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReleaseAsset {
    pub name: String,
    pub size: u64,
    pub download_count: u64,
    pub browser_download_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GistItem {
    pub id: String,
    pub description: String,
    pub public: bool,
    pub files: Vec<String>,
    pub updated_at: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitItHit {
    #[serde(rename = "fullName")]
    pub full_name: String,
    pub url: String,
    #[serde(default)]
    pub description: String,
    #[serde(rename = "addedAt", default)]
    pub added_at: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub collection: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub note: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub unread: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub pinned: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitItDocument {
    #[serde(default = "default_hits_version")]
    pub version: u64,
    #[serde(default)]
    pub hits: Vec<GitItHit>,
}

fn default_hits_version() -> u64 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalFileChange {
    pub path: String,
    pub status: String, // "Modified" | "Added" | "Deleted" | "Untracked" | "Renamed"
    pub staged: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalRepoStatus {
    pub name: String,
    pub path: String,
    pub branch: String,
    pub detached: bool,
    pub remote_full_name: Option<String>,
    pub ahead: u64,
    pub behind: u64,
    pub changed_files: Vec<LocalFileChange>,
    pub last_commit_summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchCandidate {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub subtitle: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub subtitle: String,
    pub score: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResponse {
    pub ok: bool,
    pub engine: String,
    pub total_scanned: u64,
    pub matches: Vec<SearchHit>,
    #[serde(default)]
    pub elapsed_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiProviderStatus {
    pub id: String,
    pub label: String,
    pub available: bool,
    pub detail: String,
    pub kind: String, // "subscription_cli" | "github_models" | "local" | "api_key"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepoRefItem {
    pub name: String,
    pub sha: String,
    pub kind: String, // "branch" | "tag"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommitSummary {
    pub sha: String,
    pub short_sha: String,
    pub message: String,
    pub body: String,
    pub author_name: String,
    pub author_login: String,
    pub author_avatar: String,
    pub date: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommitDetail {
    pub summary: CommitSummary,
    pub additions: u64,
    pub deletions: u64,
    pub files: Vec<PrFileDiff>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepoSocialState {
    pub starred: bool,
    pub watching: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CheckRunItem {
    pub id: u64,
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub html_url: String,
    pub started_at: String,
    pub completed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MilestoneInfo {
    pub number: u64,
    pub title: String,
    pub state: String,
    pub open_issues: u64,
    pub closed_issues: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserProfile {
    pub login: String,
    pub name: String,
    pub avatar_url: String,
    pub bio: String,
    pub company: String,
    pub location: String,
    pub blog: String,
    pub html_url: String,
    pub kind: String,
    pub followers: u64,
    pub following: u64,
    pub public_repos: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserEventItem {
    pub id: String,
    pub kind: String,
    pub repo_name: String,
    pub summary: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserProfileBundle {
    pub profile: UserProfile,
    pub repos: Vec<RepoSummary>,
    pub events: Vec<UserEventItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodeSearchHit {
    pub name: String,
    pub path: String,
    pub repo_full_name: String,
    pub html_url: String,
    pub sha: String,
    pub fragment: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscussionCategory {
    pub id: String,
    pub name: String,
    pub emoji: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscussionItem {
    pub id: String,
    pub number: u64,
    pub title: String,
    pub body: String,
    pub author_login: String,
    pub category_name: String,
    pub category_emoji: String,
    pub comments_count: u64,
    pub upvote_count: u64,
    pub is_answered: bool,
    pub created_at: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscussionComment {
    pub id: String,
    pub author_login: String,
    pub body: String,
    pub is_answer: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscussionsBundle {
    pub enabled: bool,
    pub repo_node_id: String,
    pub categories: Vec<DiscussionCategory>,
    pub discussions: Vec<DiscussionItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WikiPage {
    pub slug: String,
    pub title: String,
    pub filename: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanguageShare {
    pub name: String,
    pub bytes: u64,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContributorItem {
    pub login: String,
    pub avatar_url: String,
    pub contributions: u64,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepoInsightsBundle {
    pub languages: Vec<LanguageShare>,
    pub contributors: Vec<ContributorItem>,
    pub weekly_commits: Vec<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalStashEntry {
    pub stash_ref: String,
    pub message: String,
    pub relative_time: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalCommitItem {
    pub sha: String,
    pub short_sha: String,
    pub summary: String,
    pub author: String,
    pub relative_time: String,
    pub refs: Vec<String>,
    pub is_merge: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalCodeSearchHit {
    pub repo_name: String,
    pub repo_path: String,
    pub rel_path: String,
    pub line_number: u64,
    pub line_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalCodeSearchResponse {
    pub ok: bool,
    pub engine: String,
    pub files_scanned: u64,
    pub matches: Vec<LocalCodeSearchHit>,
    #[serde(default)]
    pub elapsed_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalDiffHunk {
    pub index: usize,
    pub header: String,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub additions: usize,
    pub deletions: usize,
    pub lines: Vec<String>,
    pub patch: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalFileHunksResponse {
    pub file_path: String,
    pub unstaged: Vec<LocalDiffHunk>,
    pub staged: Vec<LocalDiffHunk>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalRebaseCommitItem {
    pub sha: String,
    pub short_sha: String,
    pub summary: String,
    pub author: String,
    pub relative_time: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalRebaseState {
    pub in_progress: bool,
    pub current_step: u32,
    pub total_steps: u32,
    pub stopped_sha: Option<String>,
    pub onto: Option<String>,
    pub conflicted_files: Vec<String>,
    pub upstream_ref: Option<String>,
    pub base_commit: Option<String>,
    pub commits: Vec<LocalRebaseCommitItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RebasePlanEntry {
    pub sha: String,
    pub action: String, // "pick" | "reword" | "squash" | "fixup" | "drop"
    pub new_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecurityAlertItem {
    pub source: String,   // "dependabot" | "secret_scanning" | "code_scanning"
    pub number: u64,
    pub state: String,    // "open" | "dismissed" | "resolved" | "fixed"
    pub severity: String, // "critical" | "high" | "medium" | "low" | "warning" | "note"
    pub title: String,
    pub detail: String,
    pub location: String,
    pub html_url: String,
    pub created_at: String,
    pub dismissed_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepoSecurityBundle {
    pub dependabot_status: String,
    pub secret_scanning_status: String,
    pub code_scanning_status: String,
    pub alerts: Vec<SecurityAlertItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActionsSecretItem {
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActionsVariableItem {
    pub name: String,
    pub value: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepoSecretsBundle {
    pub environments: Vec<String>,
    pub secrets: Vec<ActionsSecretItem>,
    pub variables: Vec<ActionsVariableItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchRepoOpResult {
    pub target: String,
    pub ok: bool,
    pub message: String,
    pub elapsed_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalSymbolHit {
    pub repo_name: String,
    pub repo_path: String,
    pub rel_path: String,
    pub line_number: u64,
    pub kind: String,
    pub name: String,
    pub signature: String,
    #[serde(default)]
    pub container: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalSymbolSearchResponse {
    pub ok: bool,
    pub engine: String,
    pub files_scanned: u64,
    pub symbols: Vec<LocalSymbolHit>,
    #[serde(default)]
    pub elapsed_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrgSummary {
    pub login: String,
    pub avatar_url: String,
    pub description: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectV2Summary {
    pub id: String,
    pub number: u64,
    pub title: String,
    pub url: String,
    pub closed: bool,
    pub short_description: String,
    pub total_items: u64,
    pub owner_login: String,
    pub owner_kind: String, // "user" | "org"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectV2Item {
    pub id: String,
    pub title: String,
    pub status: String,
    pub kind: String, // "ISSUE" | "PULL_REQUEST" | "DRAFT_ISSUE"
    pub number: Option<u64>,
    pub url: String,
    pub repo_full_name: String,
    pub assignees: Vec<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectV2Board {
    pub project: ProjectV2Summary,
    pub status_columns: Vec<String>,
    pub items: Vec<ProjectV2Item>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TeamReviewLoadEntry {
    pub reviewer: String,
    pub avatar_url: String,
    pub pending_count: u64,
    pub prs: Vec<IssueItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MyOrgsAndProjectsBundle {
    pub orgs: Vec<OrgSummary>,
    pub viewer_projects: Vec<ProjectV2Summary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrgCommandBundle {
    pub org_login: String,
    pub repos: Vec<RepoSummary>,
    pub open_prs: Vec<IssueItem>,
    pub review_load: Vec<TeamReviewLoadEntry>,
    pub projects: Vec<ProjectV2Summary>,
}
