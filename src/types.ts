export type GlobalRoom =
  | 'home'
  | 'inbox'
  | 'repos'
  | 'org'
  | 'local'
  | 'git-it'
  | 'prs'
  | 'issues'
  | 'gists'
  | 'explore'
  | 'settings';

export type RepoSection =
  | 'code'
  | 'local-changes'
  | 'issues'
  | 'prs'
  | 'discussions'
  | 'wiki'
  | 'insights'
  | 'checks'
  | 'security'
  | 'secrets'
  | 'kanban'
  | 'releases'
  | 'controls';

export interface WorkspaceTab {
  id: string;
  title: string;
  kind: 'room' | 'repo' | 'profile';
  room?: GlobalRoom;
  repoFullName?: string;
  repoSection?: RepoSection;
  initialFilePath?: string;
  initialRunId?: number;
  initialJobId?: number;
  profileUsername?: string;
  selectedPrNumber?: number;
  selectedIssueNumber?: number;
  pinned?: boolean;
}

export type BriefingWidgetId = 'local' | 'attention' | 'hits' | 'trending';

export interface BriefingWidgetConfig {
  id: BriefingWidgetId;
  title: string;
  visible: boolean;
  wide?: boolean;
}

export interface AccountPublic {
  login: string;
  name: string;
  avatar_url: string;
  html_url: string;
  auth_source: string;
  active: boolean;
}

export interface LocalAuthDetection {
  gh_cli_available: boolean;
  gh_cli_login: string | null;
  git_it_available: boolean;
  git_it_owner: string | null;
  git_it_repo: string | null;
}

export interface DeviceFlowStart {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export interface RateLimitInfo {
  limit: number;
  remaining: number;
  reset_epoch: number;
}

export interface EngineTelemetry {
  blood_available: boolean;
  blood_version: string;
  last_search_ms: number;
  last_scan_ms: number;
  offline_cache_entries: number;
  offline_last_synced: string | null;
  rate_limit: RateLimitInfo;
  active_ai_provider: string;
}

export interface McpAgentStatus {
  id: string;
  label: string;
  config_path: string;
  registered: boolean;
  binary_path: string;
}

export interface AppSettings {
  workspace_roots: string[];
  git_it_owner: string;
  git_it_repo: string;
  oauth_client_id: string;
  preferred_ai_provider: string;
  ai_api_key: string;
  theme: 'dark' | 'light' | 'system';
  desktop_notifications?: boolean;
}

export interface RepoSummary {
  id: number;
  full_name: string;
  name: string;
  owner: string;
  owner_avatar: string;
  description: string;
  private: boolean;
  fork: boolean;
  html_url: string;
  language: string;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  default_branch: string;
  updated_at: string;
  topics: string[];
}

export interface FileEntry {
  name: string;
  path: string;
  kind: 'file' | 'dir' | string;
  size: number;
  sha: string;
  html_url: string;
}

export interface CloudFileContent {
  name: string;
  path: string;
  sha: string;
  size: number;
  content: string;
  encoding: string;
  html_url: string;
}

export interface LabelInfo {
  name: string;
  color: string;
}

export interface ReactionCounts {
  plus_one: number;
  minus_one: number;
  laugh: number;
  hooray: number;
  confused: number;
  heart: number;
  rocket: number;
  eyes: number;
  total_count: number;
}

export interface IssueItem {
  id: number;
  number: number;
  title: string;
  state: string;
  body: string;
  user_login: string;
  user_avatar: string;
  labels: LabelInfo[];
  assignees?: string[];
  milestone_title?: string | null;
  milestone_number?: number | null;
  reactions?: ReactionCounts;
  comments_count: number;
  created_at: string;
  updated_at: string;
  html_url: string;
  repo_full_name: string;
  is_pr: boolean;
}

export interface CommentItem {
  id: number;
  user_login: string;
  user_avatar: string;
  body: string;
  created_at: string;
  path?: string | null;
  line?: number | null;
  reactions?: ReactionCounts;
}

export interface PrDetail {
  number: number;
  title: string;
  state: string;
  draft: boolean;
  merged: boolean;
  mergeable: boolean | null;
  body: string;
  user_login: string;
  user_avatar: string;
  head_ref: string;
  head_sha?: string;
  base_ref: string;
  additions: number;
  deletions: number;
  changed_files: number;
  created_at: string;
  updated_at: string;
  html_url: string;
  reactions?: ReactionCounts;
}

export interface PrFileDiff {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch: string;
}

export interface DiffStatsReport {
  ok: boolean;
  engine: string;
  additions: number;
  deletions: number;
  hunks: number;
  files_touched: number;
  touches_auth_or_secrets: boolean;
  touches_deps_or_config: boolean;
  risk_level: 'low' | 'medium' | 'high' | string;
}

export interface CheckRunItem {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  started_at: string;
  completed_at: string;
}

export interface PrBundle {
  detail: PrDetail;
  files: PrFileDiff[];
  review_comments: CommentItem[];
  issue_comments: CommentItem[];
  diff_stats: DiffStatsReport;
  check_runs?: CheckRunItem[];
}

export interface RepoRefItem {
  name: string;
  sha: string;
  kind: 'branch' | 'tag' | string;
}

export interface CommitSummary {
  sha: string;
  short_sha: string;
  message: string;
  body: string;
  author_name: string;
  author_login: string;
  author_avatar: string;
  date: string;
  html_url: string;
}

export interface CommitDetail {
  summary: CommitSummary;
  additions: number;
  deletions: number;
  files: PrFileDiff[];
}

export interface RepoSocialState {
  starred: boolean;
  watching: boolean;
}

export interface MilestoneInfo {
  number: number;
  title: string;
  state: string;
  open_issues: number;
  closed_issues: number;
}

export interface UserProfile {
  login: string;
  name: string;
  avatar_url: string;
  bio: string;
  company: string;
  location: string;
  blog: string;
  html_url: string;
  kind: string;
  followers: number;
  following: number;
  public_repos: number;
  created_at: string;
}

export interface UserEventItem {
  id: string;
  kind: string;
  repo_name: string;
  summary: string;
  created_at: string;
}

export interface UserProfileBundle {
  profile: UserProfile;
  repos: RepoSummary[];
  events: UserEventItem[];
}

export interface CodeSearchHit {
  name: string;
  path: string;
  repo_full_name: string;
  html_url: string;
  sha: string;
  fragment: string;
}

export interface DiscussionCategory {
  id: string;
  name: string;
  emoji: string;
}

export interface DiscussionItem {
  id: string;
  number: number;
  title: string;
  body: string;
  author_login: string;
  category_name: string;
  category_emoji: string;
  comments_count: number;
  upvote_count: number;
  is_answered: boolean;
  created_at: string;
  html_url: string;
}

export interface DiscussionComment {
  id: string;
  author_login: string;
  body: string;
  is_answer: boolean;
  created_at: string;
}

export interface DiscussionsBundle {
  enabled: boolean;
  repo_node_id: string;
  categories: DiscussionCategory[];
  discussions: DiscussionItem[];
}

export interface WikiPage {
  slug: string;
  title: string;
  filename: string;
  content: string;
}

export interface LanguageShare {
  name: string;
  bytes: number;
  percent: number;
}

export interface ContributorItem {
  login: string;
  avatar_url: string;
  contributions: number;
  html_url: string;
}

export interface RepoInsightsBundle {
  languages: LanguageShare[];
  contributors: ContributorItem[];
  weekly_commits: number[];
}

export interface WorkflowStepItem {
  name: string;
  status: string;
  conclusion: string | null;
  number: number;
}

export interface WorkflowJobItem {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  steps: WorkflowStepItem[];
}

export interface WorkflowJobLogResponse {
  job_id: number;
  raw_log: string;
  total_lines: number;
  truncated: boolean;
  first_error_line: number | null;
  error_excerpt: string;
}

export interface WorkflowDefinitionItem {
  id: number;
  name: string;
  path: string;
  state: string;
  html_url: string;
}

export interface WorkflowDispatchInput {
  name: string;
  description: string;
  required: boolean;
  input_type: string;
  default_value: string;
  options: string[];
}

export interface WorkflowDispatchSchema {
  supports_dispatch: boolean;
  inputs: WorkflowDispatchInput[];
}

export interface WorkflowArtifactItem {
  id: number;
  name: string;
  size_in_bytes: number;
  expired: boolean;
  created_at: string;
  expires_at: string;
}

export interface WorkflowRunItem {
  id: number;
  name: string;
  head_branch: string;
  head_sha: string;
  status: string;
  conclusion: string | null;
  event: string;
  created_at: string;
  html_url: string;
  actor_login: string;
}

export interface NotificationItem {
  id: string;
  unread: boolean;
  reason: string;
  updated_at: string;
  subject_title: string;
  subject_type: string;
  subject_number: number | null;
  repo_full_name: string;
  bucket: 'review_requested' | 'mention' | 'ci_failure' | 'general' | 'human' | 'bot' | string;
  priority?: number;
}

export interface ReleaseAsset {
  name: string;
  size: number;
  download_count: number;
  browser_download_url: string;
}

export interface ReleaseItem {
  id: number;
  tag_name: string;
  name: string;
  body: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string;
  html_url: string;
  upload_url?: string;
  assets: ReleaseAsset[];
}

export interface GeneratedReleaseNotes {
  name: string;
  body: string;
}

export interface LocalTagItem {
  name: string;
  short_sha: string;
  message: string;
  date: string;
}

export interface LocalWorktreeItem {
  path: string;
  head_sha: string;
  branch: string;
  is_main: boolean;
  is_bare: boolean;
  is_detached: boolean;
  is_locked: boolean;
  prunable: boolean;
}

export interface LocalRemoteItem {
  name: string;
  fetch_url: string;
  push_url: string;
}

export interface GistItem {
  id: string;
  description: string;
  public: boolean;
  files: string[];
  updated_at: string;
  html_url: string;
}

export interface GitItHit {
  fullName: string;
  url: string;
  description: string;
  addedAt: string;
  tags?: string[];
  collection?: string;
  note?: string;
  unread?: boolean;
  pinned?: boolean;
}

export interface GitItDocument {
  version: number;
  hits: GitItHit[];
}

export interface LocalFileChange {
  path: string;
  status: string;
  staged: boolean;
}

export interface LocalRepoStatus {
  name: string;
  path: string;
  branch: string;
  detached: boolean;
  remote_full_name: string | null;
  ahead: number;
  behind: number;
  changed_files: LocalFileChange[];
  last_commit_summary: string;
}

export interface LocalStashEntry {
  stash_ref: string;
  message: string;
  relative_time: string;
}

export interface LocalCommitItem {
  sha: string;
  short_sha: string;
  summary: string;
  author: string;
  relative_time: string;
  refs: string[];
  is_merge: boolean;
}

export interface LocalCodeSearchHit {
  repo_name: string;
  repo_path: string;
  rel_path: string;
  line_number: number;
  line_text: string;
}

export interface LocalCodeSearchResponse {
  ok: boolean;
  engine: string;
  files_scanned: number;
  matches: LocalCodeSearchHit[];
  elapsed_ms: number;
}

export interface LocalSymbolHit {
  repo_name: string;
  repo_path: string;
  rel_path: string;
  line_number: number;
  kind: string;
  name: string;
  signature: string;
  container?: string;
}

export interface LocalSymbolSearchResponse {
  ok: boolean;
  engine: string;
  files_scanned: number;
  symbols: LocalSymbolHit[];
  elapsed_ms: number;
}

export interface OrgSummary {
  login: string;
  avatar_url: string;
  description: string;
  html_url: string;
}

export interface ProjectV2Summary {
  id: string;
  number: number;
  title: string;
  url: string;
  closed: boolean;
  short_description: string;
  total_items: number;
  owner_login: string;
  owner_kind: 'user' | 'org' | string;
}

export interface ProjectV2Item {
  id: string;
  title: string;
  status: string;
  kind: 'ISSUE' | 'PULL_REQUEST' | 'DRAFT_ISSUE' | string;
  number: number | null;
  url: string;
  repo_full_name: string;
  assignees: string[];
  updated_at: string;
}

export interface ProjectV2Board {
  project: ProjectV2Summary;
  status_columns: string[];
  items: ProjectV2Item[];
}

export interface TeamReviewLoadEntry {
  reviewer: string;
  avatar_url: string;
  pending_count: number;
  prs: IssueItem[];
}

export interface MyOrgsAndProjectsBundle {
  orgs: OrgSummary[];
  viewer_projects: ProjectV2Summary[];
}

export interface OrgCommandBundle {
  org_login: string;
  repos: RepoSummary[];
  open_prs: IssueItem[];
  review_load: TeamReviewLoadEntry[];
  projects: ProjectV2Summary[];
}

export interface LocalDiffHunk {
  index: number;
  header: string;
  old_start: number;
  old_lines: number;
  new_start: number;
  new_lines: number;
  additions: number;
  deletions: number;
  lines: string[];
  patch: string;
}

export interface LocalFileHunksResponse {
  file_path: string;
  unstaged: LocalDiffHunk[];
  staged: LocalDiffHunk[];
}

export interface LocalRebaseCommitItem {
  sha: string;
  short_sha: string;
  summary: string;
  author: string;
  relative_time: string;
}

export interface LocalRebaseState {
  in_progress: boolean;
  current_step: number;
  total_steps: number;
  stopped_sha: string | null;
  onto: string | null;
  conflicted_files: string[];
  upstream_ref: string | null;
  base_commit: string | null;
  commits: LocalRebaseCommitItem[];
}

export interface RebasePlanEntry {
  sha: string;
  action: 'pick' | 'reword' | 'squash' | 'fixup' | 'drop';
  new_message: string | null;
}

export interface SecurityAlertItem {
  source: 'dependabot' | 'secret_scanning' | 'code_scanning' | string;
  number: number;
  state: string;
  severity: string;
  title: string;
  detail: string;
  location: string;
  html_url: string;
  created_at: string;
  dismissed_reason: string | null;
}

export interface RepoSecurityBundle {
  dependabot_status: string;
  secret_scanning_status: string;
  code_scanning_status: string;
  alerts: SecurityAlertItem[];
}

export interface ActionsSecretItem {
  name: string;
  created_at: string;
  updated_at: string;
}

export interface ActionsVariableItem {
  name: string;
  value: string;
  created_at: string;
  updated_at: string;
}

export interface RepoSecretsBundle {
  environments: string[];
  secrets: ActionsSecretItem[];
  variables: ActionsVariableItem[];
}

export interface BatchRepoOpResult {
  target: string;
  ok: boolean;
  message: string;
  elapsed_ms: number;
}

export interface SearchCandidate {
  id: string;
  kind: string;
  title: string;
  subtitle: string;
  tags: string[];
}

export interface SearchHit {
  id: string;
  kind: string;
  title: string;
  subtitle: string;
  score: number;
}

export interface SearchResponse {
  ok: boolean;
  engine: string;
  total_scanned: number;
  matches: SearchHit[];
  elapsed_ms: number;
}

export interface AiProviderStatus {
  id: string;
  label: string;
  available: boolean;
  detail: string;
  kind: string;
}

export interface UpdateCheckResult {
  current_version: string;
  latest_version: string;
  update_available: boolean;
  release_url: string;
  release_notes: string;
  in_app_updater_ready?: boolean;
}

export interface UpdateProgressEvent {
  status: 'checking' | 'downloading' | 'installing' | 'restarting' | 'error' | string;
  downloaded: number;
  total: number | null;
  percent: number | null;
  message: string;
}

export interface InstallUpdateResult {
  installed: boolean;
  version: string | null;
  fallback_url: string | null;
  message: string;
}

export interface BootstrapState {
  accounts: AccountPublic[];
  active_login: string | null;
  settings: AppSettings;
  local_auth: LocalAuthDetection;
  ai_providers: AiProviderStatus[];
  blood_available: boolean;
}
