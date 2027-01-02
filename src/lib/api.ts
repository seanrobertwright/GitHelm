import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { callBloodWasm } from './bloodWasm';
import type {
  AccountPublic,
  AiProviderStatus,
  AppSettings,
  BatchRepoOpResult,
  BootstrapState,
  CloudFileContent,
  CodeSearchHit,
  CommentItem,
  CommitDetail,
  CommitSummary,
  DeviceFlowStart,
  DiscussionComment,
  DiscussionItem,
  DiscussionsBundle,
  EngineTelemetry,
  FileEntry,
  GeneratedReleaseNotes,
  GistItem,
  GitItDocument,
  GitItHit,
  InstallUpdateResult,
  IssueItem,
  LocalCodeSearchResponse,
  LocalCommitItem,
  LocalFileHunksResponse,
  LocalRebaseState,
  LocalRemoteItem,
  LocalRepoStatus,
  LocalStashEntry,
  LocalSymbolSearchResponse,
  LocalTagItem,
  LocalWorktreeItem,
  MilestoneInfo,
  NotificationItem,
  PrBundle,
  RebasePlanEntry,
  ReleaseAsset,
  ReleaseItem,
  RepoInsightsBundle,
  RepoRefItem,
  RepoSecretsBundle,
  RepoSecurityBundle,
  RepoSocialState,
  RepoSummary,
  SearchCandidate,
  SearchResponse,
  UpdateCheckResult,
  UserProfileBundle,
  WikiPage,
  WorkflowArtifactItem,
  WorkflowDefinitionItem,
  WorkflowDispatchSchema,
  WorkflowJobItem,
  WorkflowJobLogResponse,
  WorkflowRunItem,
} from '../types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await openUrl(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

const BLOOD_DISPATCH_METHODS = new Set([
  'blood_highlight_code',
  'blood_render_side_by_side_diff',
  'blood_parse_conflict_blocks',
  'blood_render_markdown',
  'blood_tokenize_ansi_log',
  'blood_fuzzy_search',
  'blood_palette_sync',
  'blood_palette_query',
  'blood_local_code_search',
  'blood_symbol_search',
  'list_ai_providers',
  'ask_githelm_ai',
  'diagnose_ci_failure',
  'get_widget_layout',
  'save_widget_layout',
  'get_bootstrap_state',
  'get_telemetry',
  'detect_local_credentials',
  'update_settings',
  'get_git_it_hits',
  'save_git_it_hit',
  'delete_git_it_hit',
  'check_for_updates',
]);

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error(`Tauri runtime required for ${cmd}`);
  }
  if (BLOOD_DISPATCH_METHODS.has(cmd) || cmd.startsWith('blood:')) {
    return invoke<T>('blood_dispatch', { method: cmd, params: args ?? {} });
  }
  return invoke<T>(cmd, args);
}

export const api = {
  getBootstrap: async (): Promise<BootstrapState> => {
    if (!isTauriRuntime()) {
      return {
        accounts: [],
        active_login: null,
        settings: {
          workspace_roots: [],
          git_it_owner: '',
          git_it_repo: 'my-hits',
          oauth_client_id: '178c6fc778ccc68e1d6a',
          preferred_ai_provider: 'auto',
          ai_api_key: '',
          theme: 'dark',
        },
        local_auth: {
          gh_cli_available: false,
          gh_cli_login: null,
          git_it_available: false,
          git_it_owner: null,
          git_it_repo: null,
        },
        ai_providers: [],
        blood_available: false,
      };
    }
    return call<BootstrapState>('get_bootstrap_state');
  },

  getTelemetry: async (): Promise<EngineTelemetry> => {
    if (!isTauriRuntime()) {
      return {
        blood_available: false,
        blood_version: 'Browser Preview',
        last_search_ms: 0.5,
        last_scan_ms: 0,
        offline_cache_entries: 0,
        offline_last_synced: null,
        rate_limit: { limit: 60, remaining: 60, reset_epoch: 0 },
        active_ai_provider: 'Browser Mode',
      };
    }
    return call<EngineTelemetry>('get_telemetry');
  },

  connectGhCli: () => call<AccountPublic[]>('connect_gh_cli'),
  connectGitItLocal: () => call<AccountPublic[]>('connect_git_it_local'),
  loginWithPat: (token: string) => call<AccountPublic[]>('login_with_pat', { token }),
  beginDeviceFlow: () => call<DeviceFlowStart>('begin_oauth_device_flow'),
  pollDeviceFlow: (deviceCode: string) =>
    call<AccountPublic[] | null>('complete_oauth_device_flow', { deviceCode }),
  switchAccount: (login: string) => call<AccountPublic[]>('switch_active_account', { login }),
  logoutAccount: (login: string) => call<AccountPublic[]>('logout_account', { login }),
  updateSettings: (settings: AppSettings) => call<AppSettings>('update_settings', { settings }),
  getWidgetLayout: () => call<string | null>('get_widget_layout'),
  saveWidgetLayout: (layoutJson: string) => call<void>('save_widget_layout', { layoutJson }),

  getMyRepos: () => call<RepoSummary[]>('get_my_repos'),
  searchRepos: async (query: string): Promise<RepoSummary[]> => {
    if (!isTauriRuntime()) {
      const res = await fetch(
        `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&per_page=20`,
      );
      const data = await res.json();
      return data.items ?? [];
    }
    return call<RepoSummary[]>('search_github_repos', { query });
  },
  getTrendingRepos: async (language?: string): Promise<RepoSummary[]> => {
    if (!isTauriRuntime()) {
      const res = await fetch(
        'https://api.github.com/search/repositories?q=stars:>500&sort=stars&per_page=12',
      );
      const data = await res.json();
      return data.items ?? [];
    }
    return call<RepoSummary[]>('get_trending_repos', { language: language ?? null });
  },
  getRepoOverview: (owner: string, repo: string) =>
    call<RepoSummary>('get_repo_overview', { owner, repo }),
  listRepoFiles: (owner: string, repo: string, path = '', gitRef?: string) =>
    call<FileEntry[]>('list_repo_files', { owner, repo, path, gitRef: gitRef ?? null }),
  readCloudFile: (owner: string, repo: string, path: string, gitRef?: string) =>
    call<CloudFileContent>('read_cloud_file', { owner, repo, path, gitRef: gitRef ?? null }),
  saveCloudFile: (
    owner: string,
    repo: string,
    path: string,
    content: string,
    sha: string | null,
    commitMessage: string,
  ) =>
    call<string>('save_cloud_file_edit', {
      owner,
      repo,
      path,
      content,
      sha,
      commitMessage,
    }),

  createRepo: (name: string, description: string, isPrivate: boolean) =>
    call<RepoSummary>('create_github_repo', { name, description, private: isPrivate }),
  forkRepo: (owner: string, repo: string) =>
    call<RepoSummary>('fork_github_repo', { owner, repo }),
  updateRepo: (
    owner: string,
    repo: string,
    opts: { newName?: string; description?: string; private?: boolean },
  ) =>
    call<RepoSummary>('update_github_repo', {
      owner,
      repo,
      newName: opts.newName ?? null,
      description: opts.description ?? null,
      private: opts.private ?? null,
    }),
  deleteRepo: (owner: string, repo: string) =>
    call<void>('delete_github_repo', { owner, repo }),

  listIssues: (owner: string, repo: string, stateFilter = 'open') =>
    call<IssueItem[]>('list_issues', { owner, repo, stateFilter }),
  getAttentionItems: () => call<IssueItem[]>('get_attention_items'),
  getIssueThread: (owner: string, repo: string, number: number) =>
    call<CommentItem[]>('get_issue_thread', { owner, repo, number }),
  createIssue: (owner: string, repo: string, title: string, body: string, labels: string[] = []) =>
    call<IssueItem>('create_new_issue', { owner, repo, title, body, labels }),
  postIssueComment: (owner: string, repo: string, number: number, body: string) =>
    call<CommentItem>('post_issue_comment', { owner, repo, number, body }),
  toggleIssueState: (owner: string, repo: string, number: number, newState: 'open' | 'closed') =>
    call<IssueItem>('toggle_issue_state', { owner, repo, number, newState }),
  listRepoLabels: (owner: string, repo: string) =>
    call<Array<{ name: string; color: string }>>('list_repo_labels', { owner, repo }),
  updateIssueLabels: (owner: string, repo: string, number: number, labels: string[]) =>
    call<IssueItem>('update_issue_labels', { owner, repo, number, labels }),
  sendDesktopToast: (title: string, body: string) =>
    call<void>('send_desktop_toast', { title, body }),

  listPullRequests: (owner: string, repo: string, stateFilter = 'open') =>
    call<IssueItem[]>('list_pull_requests', { owner, repo, stateFilter }),
  getPrBundle: (owner: string, repo: string, number: number) =>
    call<PrBundle>('get_pull_request_bundle', { owner, repo, number }),
  reviewPr: (
    owner: string,
    repo: string,
    number: number,
    event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT',
    body: string,
  ) => call<void>('review_pull_request', { owner, repo, number, event, body }),
  commentPrLine: (
    owner: string,
    repo: string,
    number: number,
    path: string,
    line: number,
    body: string,
  ) => call<void>('comment_on_pr_line', { owner, repo, number, path, line, body }),
  mergePr: (
    owner: string,
    repo: string,
    number: number,
    mergeMethod: 'merge' | 'squash' | 'rebase',
    commitTitle?: string,
  ) =>
    call<string>('merge_pull_request', {
      owner,
      repo,
      number,
      mergeMethod,
      commitTitle: commitTitle ?? null,
    }),
  createPr: (
    owner: string,
    repo: string,
    title: string,
    body: string,
    head: string,
    base: string,
    draft = false,
  ) =>
    call<IssueItem>('create_pull_request', {
      owner,
      repo,
      title,
      body,
      head,
      base,
      draft,
    }),

  openRepoFromTray: (fullName: string) => call<void>('open_repo_from_tray', { fullName }),
  hideTrayPopup: () => call<void>('hide_tray_popup'),
  openMainFromTray: (room?: string) => call<void>('open_main_from_tray', { room: room ?? null }),

  listActionsRuns: (owner: string, repo: string) =>
    call<WorkflowRunItem[]>('list_actions_runs', { owner, repo }),
  getActionsJobs: (owner: string, repo: string, runId: number) =>
    call<WorkflowJobItem[]>('get_actions_jobs', { owner, repo, runId }),
  getActionsJobLogs: (owner: string, repo: string, jobId: number) =>
    call<WorkflowJobLogResponse>('get_actions_job_logs', { owner, repo, jobId }),
  rerunWorkflow: (owner: string, repo: string, runId: number) =>
    call<void>('rerun_actions_workflow', { owner, repo, runId }),
  listRepoWorkflows: (owner: string, repo: string) =>
    call<WorkflowDefinitionItem[]>('list_repo_workflows', { owner, repo }),
  getWorkflowDispatchInputs: (
    owner: string,
    repo: string,
    workflowPath: string,
    gitRef?: string,
  ) =>
    call<WorkflowDispatchSchema>('get_workflow_dispatch_inputs', {
      owner,
      repo,
      workflowPath,
      gitRef: gitRef ?? null,
    }),
  dispatchWorkflow: (
    owner: string,
    repo: string,
    workflowId: number,
    gitRef: string,
    inputs: Record<string, string>,
  ) =>
    call<void>('dispatch_actions_workflow', { owner, repo, workflowId, gitRef, inputs }),
  cancelWorkflowRun: (owner: string, repo: string, runId: number) =>
    call<void>('cancel_actions_workflow', { owner, repo, runId }),
  rerunFailedJobs: (owner: string, repo: string, runId: number) =>
    call<void>('rerun_actions_failed_jobs', { owner, repo, runId }),
  listRunArtifacts: (owner: string, repo: string, runId: number) =>
    call<WorkflowArtifactItem[]>('list_actions_artifacts', { owner, repo, runId }),
  downloadRunArtifact: (owner: string, repo: string, artifactId: number, artifactName: string) =>
    call<string>('download_actions_artifact', { owner, repo, artifactId, artifactName }),

  getNotifications: () => call<NotificationItem[]>('get_inbox_notifications'),
  archiveNotification: (threadId: string) =>
    call<void>('archive_notification', { threadId }),

  getReleases: (owner: string, repo: string) =>
    call<ReleaseItem[]>('get_repo_releases', { owner, repo }),
  generateReleaseNotes: (
    owner: string,
    repo: string,
    tagName: string,
    targetCommitish?: string,
    previousTagName?: string,
  ) =>
    call<GeneratedReleaseNotes>('generate_repo_release_notes', {
      owner,
      repo,
      tagName,
      targetCommitish: targetCommitish ?? null,
      previousTagName: previousTagName ?? null,
    }),
  createRelease: (
    owner: string,
    repo: string,
    payload: {
      tagName: string;
      name: string;
      body: string;
      targetCommitish?: string;
      draft: boolean;
      prerelease: boolean;
    },
  ) =>
    call<ReleaseItem>('create_repo_release', {
      owner,
      repo,
      tagName: payload.tagName,
      name: payload.name,
      body: payload.body,
      targetCommitish: payload.targetCommitish ?? null,
      draft: payload.draft,
      prerelease: payload.prerelease,
    }),
  updateRelease: (
    owner: string,
    repo: string,
    releaseId: number,
    payload: {
      tagName?: string;
      name?: string;
      body?: string;
      draft?: boolean;
      prerelease?: boolean;
    },
  ) =>
    call<ReleaseItem>('update_repo_release', {
      owner,
      repo,
      releaseId,
      tagName: payload.tagName ?? null,
      name: payload.name ?? null,
      body: payload.body ?? null,
      draft: payload.draft ?? null,
      prerelease: payload.prerelease ?? null,
    }),
  deleteRelease: (owner: string, repo: string, releaseId: number) =>
    call<void>('delete_repo_release', { owner, repo, releaseId }),
  uploadReleaseAsset: (uploadUrl: string, filePath: string) =>
    call<ReleaseAsset>('upload_repo_release_asset', { uploadUrl, filePath }),
  getGists: () => call<GistItem[]>('get_my_gists'),
  createGist: (filename: string, description: string, content: string, isPublic: boolean) =>
    call<GistItem>('create_new_gist', { filename, description, content, public: isPublic }),

  getGitItHits: () => call<GitItDocument>('get_git_it_hits'),
  saveGitItHit: (hit: GitItHit) => call<GitItDocument>('save_git_it_hit', { hit }),
  deleteGitItHit: (fullName: string) => call<GitItDocument>('delete_git_it_hit', { fullName }),

  scanLocalWorkspace: () => call<LocalRepoStatus[]>('scan_local_workspace'),
  getLocalDiff: (repoPath: string, filePath?: string) =>
    call<string>('get_local_repo_diff', { repoPath, filePath: filePath ?? null }),
  localSaveSnapshot: (repoPath: string, summary: string) =>
    call<string>('local_save_snapshot', { repoPath, summary }),
  localSyncGithub: (repoPath: string) => call<string>('local_sync_github', { repoPath }),
  localUndoLastSave: (repoPath: string) => call<string>('local_undo_last_save', { repoPath }),
  localCreateBranch: (repoPath: string, branchName: string) =>
    call<string>('local_create_branch', { repoPath, branchName }),
  localListBranches: (repoPath: string) => call<string[]>('local_list_branches', { repoPath }),
  localSwitchBranch: (repoPath: string, branchName: string) =>
    call<string>('local_switch_branch', { repoPath, branchName }),
  localDiscardFile: (repoPath: string, filePath: string) =>
    call<string>('local_discard_file', { repoPath, filePath }),
  localCloneRepo: (cloneUrl: string, parentDir: string) =>
    call<string>('local_clone_repo', { cloneUrl, parentDir }),
  localOpenInTool: (repoPath: string, tool: string) =>
    call<void>('local_open_in_tool', { repoPath, tool }),
  localStageFile: (repoPath: string, filePath: string) =>
    call<string>('local_stage_file', { repoPath, filePath }),
  localUnstageFile: (repoPath: string, filePath: string) =>
    call<string>('local_unstage_file', { repoPath, filePath }),
  localStageAll: (repoPath: string) => call<string>('local_stage_all', { repoPath }),
  localUnstageAll: (repoPath: string) => call<string>('local_unstage_all', { repoPath }),
  localCommitStaged: (repoPath: string, summary: string, amend = false) =>
    call<string>('local_commit_staged', { repoPath, summary, amend }),
  localListStashes: (repoPath: string) =>
    call<LocalStashEntry[]>('local_list_stashes', { repoPath }),
  localCreateStash: (repoPath: string, message: string, includeUntracked = true) =>
    call<string>('local_create_stash', { repoPath, message, includeUntracked }),
  localApplyStash: (repoPath: string, stashRef: string) =>
    call<string>('local_apply_stash', { repoPath, stashRef }),
  localPopStash: (repoPath: string, stashRef: string) =>
    call<string>('local_pop_stash', { repoPath, stashRef }),
  localDropStash: (repoPath: string, stashRef: string) =>
    call<string>('local_drop_stash', { repoPath, stashRef }),
  localListCommits: (repoPath: string, limit = 40) =>
    call<LocalCommitItem[]>('local_list_commits', { repoPath, limit }),
  localGetCommitDiff: (repoPath: string, sha: string) =>
    call<string>('local_get_commit_diff', { repoPath, sha }),
  localCherryPick: (repoPath: string, sha: string) =>
    call<string>('local_cherry_pick', { repoPath, sha }),
  localResolveConflict: (
    repoPath: string,
    filePath: string,
    strategy: 'ours' | 'theirs' | 'mark_resolved',
  ) => call<string>('local_resolve_conflict', { repoPath, filePath, strategy }),
  localListTags: (repoPath: string) => call<LocalTagItem[]>('local_list_tags', { repoPath }),
  localCreateTag: (repoPath: string, tagName: string, message?: string) =>
    call<string>('local_create_tag', { repoPath, tagName, message: message ?? null }),
  localPushTag: (repoPath: string, tagName: string) =>
    call<string>('local_push_tag', { repoPath, tagName }),
  localDeleteTag: (repoPath: string, tagName: string) =>
    call<string>('local_delete_tag', { repoPath, tagName }),
  localListWorktrees: (repoPath: string) =>
    call<LocalWorktreeItem[]>('local_list_worktrees', { repoPath }),
  localAddWorktree: (
    repoPath: string,
    targetPath: string,
    branch: string,
    createBranch: boolean,
  ) =>
    call<string>('local_add_worktree', { repoPath, targetPath, branch, createBranch }),
  localRemoveWorktree: (repoPath: string, worktreePath: string, force = false) =>
    call<string>('local_remove_worktree', { repoPath, worktreePath, force }),
  localPruneWorktrees: (repoPath: string) =>
    call<string>('local_prune_worktrees', { repoPath }),
  localListRemotes: (repoPath: string) =>
    call<LocalRemoteItem[]>('local_list_remotes', { repoPath }),
  localAddRemote: (repoPath: string, name: string, url: string) =>
    call<string>('local_add_remote', { repoPath, name, url }),
  localRemoveRemote: (repoPath: string, name: string) =>
    call<string>('local_remove_remote', { repoPath, name }),
  localFetchAll: (repoPath: string) => call<string>('local_fetch_all', { repoPath }),
  localPullStrategy: (repoPath: string, remote: string, rebase: boolean) =>
    call<string>('local_pull_strategy', { repoPath, remote, rebase }),
  localGetFileHunks: (repoPath: string, filePath: string) =>
    call<LocalFileHunksResponse>('local_get_file_hunks', { repoPath, filePath }),
  localApplyHunk: (repoPath: string, patch: string, mode: 'stage' | 'unstage' | 'discard') =>
    call<string>('local_apply_hunk', { repoPath, patch, mode }),
  localGetRebaseState: (repoPath: string, limit?: number) =>
    call<LocalRebaseState>('local_get_rebase_state', { repoPath, limit: limit ?? null }),
  localStartInteractiveRebase: (
    repoPath: string,
    baseCommit: string | null,
    entries: RebasePlanEntry[],
  ) =>
    call<string>('local_start_interactive_rebase', { repoPath, baseCommit, entries }),
  localContinueRebase: (repoPath: string) =>
    call<string>('local_continue_rebase', { repoPath }),
  localAbortRebase: (repoPath: string) => call<string>('local_abort_rebase', { repoPath }),
  localSkipRebase: (repoPath: string) => call<string>('local_skip_rebase', { repoPath }),
  localBatchFetch: (repoPaths: string[]) =>
    call<BatchRepoOpResult[]>('local_batch_fetch', { repoPaths }),

  bloodSearch: async (
    query: string,
    items: SearchCandidate[],
    limit = 25,
  ): Promise<SearchResponse> => {
    if (!isTauriRuntime()) {
      const t0 = performance.now();
      const wasmRes = await callBloodWasm<SearchResponse>(
        'search',
        JSON.stringify({ query, limit, items }),
      );
      if (wasmRes?.ok) {
        return { ...wasmRes, elapsed_ms: performance.now() - t0 };
      }
      const q = query.trim().toLowerCase();
      const matches = items
        .filter((i) => !q || i.title.toLowerCase().includes(q) || i.subtitle.toLowerCase().includes(q))
        .slice(0, limit)
        .map((i, idx) => ({
          id: i.id,
          kind: i.kind,
          title: i.title,
          subtitle: i.subtitle,
          score: 1000 - idx,
        }));
      return {
        ok: true,
        engine: 'browser-fallback',
        total_scanned: items.length,
        matches,
        elapsed_ms: performance.now() - t0,
      };
    }
    return call<SearchResponse>('blood_fuzzy_search', { query, limit, items });
  },

  bloodLocalCodeSearch: async (
    query: string,
    opts?: { repoPath?: string; caseSensitive?: boolean; limit?: number },
  ): Promise<LocalCodeSearchResponse> => {
    if (!isTauriRuntime()) {
      return {
        ok: true,
        engine: 'browser-fallback',
        files_scanned: 0,
        matches: [],
        elapsed_ms: 0,
      };
    }
    return call<LocalCodeSearchResponse>('blood_local_code_search', {
      query,
      repoPath: opts?.repoPath ?? null,
      caseSensitive: opts?.caseSensitive ?? false,
      limit: opts?.limit ?? 50,
    });
  },

  bloodSymbolSearch: async (
    query: string,
    opts?: { repoPath?: string; limit?: number },
  ): Promise<LocalSymbolSearchResponse> => {
    if (!isTauriRuntime()) {
      return {
        ok: true,
        engine: 'browser-fallback',
        files_scanned: 0,
        symbols: [],
        elapsed_ms: 0,
      };
    }
    return call<LocalSymbolSearchResponse>('blood_symbol_search', {
      query,
      repoPath: opts?.repoPath ?? null,
      limit: opts?.limit ?? 40,
    });
  },

  listAiProviders: () => call<AiProviderStatus[]>('list_ai_providers'),
  askAi: (prompt: string) =>
    call<{ answer: string; provider: string }>('ask_githelm_ai', { prompt }),
  diagnoseCiFailure: (payload: {
    owner: string;
    repo: string;
    workflowName: string;
    branch: string;
    jobName: string;
    failedSteps: string[];
    logExcerpt: string;
  }) =>
    call<{ answer: string; provider: string }>('diagnose_ci_failure', {
      owner: payload.owner,
      repo: payload.repo,
      workflowName: payload.workflowName,
      branch: payload.branch,
      jobName: payload.jobName,
      failedSteps: payload.failedSteps,
      logExcerpt: payload.logExcerpt,
    }),
  checkForUpdates: () => call<UpdateCheckResult>('check_for_updates'),
  installAppUpdate: () => call<InstallUpdateResult>('install_app_update'),

  listRepoRefs: (owner: string, repo: string) =>
    call<RepoRefItem[]>('list_repo_refs', { owner, repo }),
  listRepoCommits: (owner: string, repo: string, gitRef?: string) =>
    call<CommitSummary[]>('list_repo_commits', { owner, repo, gitRef: gitRef ?? null }),
  getCommitDetail: (owner: string, repo: string, sha: string) =>
    call<CommitDetail>('get_commit_detail', { owner, repo, sha }),
  getRepoSocialState: (owner: string, repo: string) =>
    call<RepoSocialState>('get_repo_social_state', { owner, repo }),
  setRepoStarred: (owner: string, repo: string, starred: boolean) =>
    call<void>('set_repo_starred', { owner, repo, starred }),
  setRepoWatching: (owner: string, repo: string, watching: boolean) =>
    call<void>('set_repo_watching', { owner, repo, watching }),
  addIssueReaction: (owner: string, repo: string, number: number, content: string) =>
    call<void>('add_issue_reaction', { owner, repo, number, content }),
  addCommentReaction: (owner: string, repo: string, commentId: number, content: string) =>
    call<void>('add_comment_reaction', { owner, repo, commentId, content }),
  editIssueComment: (owner: string, repo: string, commentId: number, body: string) =>
    call<CommentItem>('edit_issue_comment', { owner, repo, commentId, body }),
  deleteIssueComment: (owner: string, repo: string, commentId: number) =>
    call<void>('delete_issue_comment', { owner, repo, commentId }),
  listRepoMilestones: (owner: string, repo: string) =>
    call<MilestoneInfo[]>('list_repo_milestones', { owner, repo }),
  listRepoAssignees: (owner: string, repo: string) =>
    call<string[]>('list_repo_assignees', { owner, repo }),
  updateIssueMetadata: (
    owner: string,
    repo: string,
    number: number,
    opts: { assignees?: string[]; milestone?: number; clearMilestone?: boolean },
  ) =>
    call<IssueItem>('update_issue_metadata', {
      owner,
      repo,
      number,
      assignees: opts.assignees ?? null,
      milestone: opts.milestone ?? null,
      clearMilestone: opts.clearMilestone ?? null,
    }),
  getUserProfile: (username: string) =>
    call<UserProfileBundle>('get_user_profile', { username }),
  searchCode: (query: string) => call<CodeSearchHit[]>('search_github_code', { query }),
  listDiscussions: (owner: string, repo: string) =>
    call<DiscussionsBundle>('list_repo_discussions', { owner, repo }),
  getDiscussionComments: (owner: string, repo: string, number: number) =>
    call<DiscussionComment[]>('get_discussion_comments', { owner, repo, number }),
  createDiscussion: (repoNodeId: string, categoryId: string, title: string, body: string) =>
    call<DiscussionItem>('create_repo_discussion', { repoNodeId, categoryId, title, body }),
  replyToDiscussion: (discussionId: string, body: string) =>
    call<DiscussionComment>('reply_to_discussion', { discussionId, body }),
  getRepoInsights: (owner: string, repo: string) =>
    call<RepoInsightsBundle>('get_repo_insights', { owner, repo }),
  listWikiPages: (owner: string, repo: string) =>
    call<WikiPage[]>('list_wiki_pages', { owner, repo }),
  getRepoSecurityBundle: (owner: string, repo: string, stateFilter?: string) =>
    call<RepoSecurityBundle>('get_repo_security_bundle', {
      owner,
      repo,
      stateFilter: stateFilter ?? 'open',
    }),
  updateRepoSecurityAlert: (
    owner: string,
    repo: string,
    source: string,
    number: number,
    alertState: string,
    reason?: string,
    comment?: string,
  ) =>
    call<string>('update_repo_security_alert', {
      owner,
      repo,
      source,
      number,
      alertState,
      reason: reason ?? null,
      comment: comment ?? null,
    }),
  getRepoSecretsBundle: (owner: string, repo: string, environment?: string) =>
    call<RepoSecretsBundle>('get_repo_secrets_bundle', {
      owner,
      repo,
      environment: environment ?? null,
    }),
  upsertRepoActionsSecret: (
    owner: string,
    repo: string,
    name: string,
    value: string,
    environment?: string,
  ) =>
    call<string>('upsert_repo_actions_secret', {
      owner,
      repo,
      environment: environment ?? null,
      name,
      value,
    }),
  deleteRepoActionsSecret: (owner: string, repo: string, name: string, environment?: string) =>
    call<string>('delete_repo_actions_secret', {
      owner,
      repo,
      environment: environment ?? null,
      name,
    }),
  upsertRepoActionsVariable: (
    owner: string,
    repo: string,
    name: string,
    value: string,
    isUpdate: boolean,
    environment?: string,
  ) =>
    call<string>('upsert_repo_actions_variable', {
      owner,
      repo,
      environment: environment ?? null,
      name,
      value,
      isUpdate,
    }),
  deleteRepoActionsVariable: (owner: string, repo: string, name: string, environment?: string) =>
    call<string>('delete_repo_actions_variable', {
      owner,
      repo,
      environment: environment ?? null,
      name,
    }),
  batchUpdateGithubTopics: (repos: string[], addTopics: string[], removeTopics: string[]) =>
    call<BatchRepoOpResult[]>('batch_update_github_topics', {
      repos,
      addTopics,
      removeTopics,
    }),

  bloodHighlightCode: async (code: string, filename?: string, lang?: string) => {
    if (!isTauriRuntime()) {
      const wasmRes = await callBloodWasm<{
        ok: boolean;
        engine: string;
        language: string;
        html: string;
        lines: string[];
      }>(
        'highlight',
        JSON.stringify({ code, filename: filename ?? '', lang: lang ?? '' }),
      );
      if (wasmRes?.ok) return wasmRes;
      const escaped = code
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return {
        ok: true,
        engine: 'browser-fallback',
        language: lang || 'text',
        html: escaped,
        lines: escaped.split('\n'),
      };
    }
    return call<{ ok: boolean; engine: string; language: string; html: string; lines: string[] }>(
      'blood_highlight_code',
      { code, filename: filename ?? null, lang: lang ?? null },
    );
  },
  bloodRenderSideBySideDiff: (patch: string, filename?: string) =>
    call<{
      ok: boolean;
      engine: string;
      language: string;
      rows: Array<{
        left_num: number | null;
        left_text: string;
        left_html: string;
        right_num: number | null;
        right_text: string;
        right_html: string;
        kind: 'ctx' | 'add' | 'del' | 'change' | 'hunk';
      }>;
    }>('blood_render_side_by_side_diff', { patch, filename: filename ?? null }),
  bloodParseConflictBlocks: (text: string) =>
    call<{
      ok: boolean;
      engine: string;
      conflict_count: number;
      blocks: Array<{
        start_line: number;
        sep_line: number;
        end_line: number;
        ours_label: string;
        theirs_label: string;
        ours_lines: string[];
        theirs_lines: string[];
      }>;
    }>('blood_parse_conflict_blocks', { text }),
  bloodRenderMarkdown: async (
    content: string,
    ctx?: { owner?: string; repo?: string; branch?: string; filePath?: string },
  ) => {
    if (!isTauriRuntime()) {
      const wasmRes = await callBloodWasm<{ ok: boolean; engine: string; html: string }>(
        'render-markdown',
        JSON.stringify({
          content,
          owner: ctx?.owner ?? '',
          repo: ctx?.repo ?? '',
          branch: ctx?.branch ?? 'HEAD',
          file_path: ctx?.filePath ?? '',
        }),
      );
      if (wasmRes?.ok) return wasmRes;
      const escaped = content
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br />');
      return { ok: true, engine: 'browser-fallback', html: `<p>${escaped}</p>` };
    }
    return call<{ ok: boolean; engine: string; html: string }>('blood_render_markdown', {
      content,
      owner: ctx?.owner ?? null,
      repo: ctx?.repo ?? null,
      branch: ctx?.branch ?? null,
      filePath: ctx?.filePath ?? null,
    });
  },
  bloodTokenizeAnsiLog: (rawLog: string) =>
    call<{
      ok: boolean;
      engine: string;
      first_error_index: number | null;
      lines: Array<{
        line_number: number;
        is_error: boolean;
        segments: Array<{ text: string; class_name: string }>;
      }>;
    }>('blood_tokenize_ansi_log', { rawLog }),
  bloodPaletteSync: (items: SearchCandidate[]) =>
    call<number>('blood_palette_sync', { items }),
  bloodPaletteQuery: (query: string, limit = 20) =>
    call<SearchResponse>('blood_palette_query', { query, limit }),
  getMcpAgentStatus: async () => {
    if (!isTauriRuntime()) {
      return [
        { id: 'claude', label: 'Claude Code', config_path: '~/.claude.json', registered: false, binary_path: 'githelm-engine' },
        { id: 'codex', label: 'OpenAI Codex', config_path: '~/.codex/config.toml', registered: false, binary_path: 'githelm-engine' },
        { id: 'agy', label: 'Google Antigravity', config_path: '~/.gemini/antigravity/mcp_config.json', registered: false, binary_path: 'githelm-engine' },
      ];
    }
    return call<Array<{ id: string; label: string; config_path: string; registered: boolean; binary_path: string }>>('get_mcp_agent_status');
  },
  registerMcpAgent: (target: string) =>
    call<{ id: string; label: string; config_path: string; registered: boolean; binary_path: string }>(
      'register_mcp_agent',
      { target },
    ),
  listMyOrgsAndProjects: () =>
    call<import('../types').MyOrgsAndProjectsBundle>('list_my_orgs_and_projects'),
  getOrgCommandBundle: (orgLogin: string) =>
    call<import('../types').OrgCommandBundle>('get_org_command_bundle', { orgLogin }),
  getProjectV2Board: (ownerLogin: string, ownerKind: string, projectNumber: number) =>
    call<import('../types').ProjectV2Board>('get_project_v2_board', {
      ownerLogin,
      ownerKind,
      projectNumber,
    }),
};
