import { describe, expect, it } from 'vitest';
import tauriConf from '../src-tauri/tauri.conf.json';
import { parseSideBySidePatch } from './components/views/PrReviewPanel';
import { toggleSplitSelection } from './App';
import { inferLanguageFromFilename } from './components/common/CodeView';
import {
  highlightCodeHtml,
  resolveRepoMarkdownUrl,
  slugifyHeading,
} from './components/common/MarkdownView';
import { resolveNavigationChord } from './components/modals/ShortcutsModal';
import {
  countConflictMarkers,
  partitionChangedFiles,
  suggestWorktreePath,
} from './components/views/LocalWorkshopView';
import { isValidReleaseTag } from './components/views/ReleaseStudioView';
import { getDismissReasonsForSource } from './components/views/SecurityTriageView';
import { isValidActionsKeyName } from './components/views/SecretsVariablesView';
import { parseTopicList, summarizeWorkspaceAudit } from './components/views/BatchOpsPanel';
import { groupProjectItemsByStatus } from './components/views/OrgProjectsView';
import {
  findFirstErrorLineIndex,
  formatBytes,
  isErrorLogLine,
  parseActionsUrlIds,
  parseAnsiSegments,
  stripAnsi,
} from './lib/ansiLog';
import {
  createRebaseDraft,
  moveRebaseRow,
  toRebasePlanEntries,
  validateRebaseDraft,
} from './lib/rebasePlan';
import { api, isTauriRuntime } from './lib/api';

describe('parseSideBySidePatch', () => {
  it('returns an empty list for empty or whitespace-only patches', () => {
    expect(parseSideBySidePatch('')).toEqual([]);
    expect(parseSideBySidePatch('   \n  ')).toEqual([]);
  });

  it('parses unified patches into aligned side-by-side line numbers', () => {
    const patch = [
      '@@ -10,3 +10,4 @@',
      ' const a = 1;',
      '-const b = 2;',
      '+const b = 42;',
      '+const c = 99;',
    ].join('\n');

    const rows = parseSideBySidePatch(patch);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatchObject({ kind: 'hunk', leftNum: null, rightNum: null });
    expect(rows[1]).toMatchObject({ leftNum: 10, rightNum: 10, kind: 'ctx', leftText: 'const a = 1;' });
    expect(rows[2]).toMatchObject({ leftNum: 11, rightNum: null, kind: 'del', leftText: 'const b = 2;' });
    expect(rows[3]).toMatchObject({ leftNum: null, rightNum: 11, kind: 'add', rightText: 'const b = 42;' });
    expect(rows[4]).toMatchObject({ leftNum: null, rightNum: 12, kind: 'add', rightText: 'const c = 99;' });
  });

  it('resets line numbers accurately across multiple hunks', () => {
    const patch = [
      '@@ -1,2 +1,2 @@',
      '-old header',
      '+new header',
      '@@ -40,2 +45,3 @@ fn example()',
      ' keep()',
      '+added()',
    ].join('\n');

    const rows = parseSideBySidePatch(patch);
    expect(rows[1]).toMatchObject({ kind: 'del', leftNum: 1, rightNum: null });
    expect(rows[2]).toMatchObject({ kind: 'add', leftNum: null, rightNum: 1 });
    expect(rows[3]).toMatchObject({ kind: 'hunk' });
    expect(rows[4]).toMatchObject({ kind: 'ctx', leftNum: 40, rightNum: 45 });
    expect(rows[5]).toMatchObject({ kind: 'add', leftNum: null, rightNum: 46, rightText: 'added()' });
  });
});

describe('toggleSplitSelection', () => {
  it('toggles zero-tab split-view selection cleanly without self-splitting active tab', () => {
    expect(toggleSplitSelection(null, 'room:home', 'room:home')).toBeNull();
    expect(toggleSplitSelection(null, 'repo:anomalyco/blood', 'room:home')).toBe('repo:anomalyco/blood');
    expect(toggleSplitSelection('repo:anomalyco/blood', 'repo:anomalyco/blood', 'room:home')).toBeNull();
  });

  it('switches the split pane to a different target tab when another tab is already split', () => {
    expect(
      toggleSplitSelection('repo:owner/first', 'repo:owner/second', 'room:home'),
    ).toBe('repo:owner/second');
  });
});

describe('CodeView & MarkdownView syntax helpers', () => {
  it('infers syntax languages across supported extensions and handles edge cases', () => {
    expect(inferLanguageFromFilename('search.blood')).toBe('rust');
    expect(inferLanguageFromFilename('lib.rs')).toBe('rust');
    expect(inferLanguageFromFilename('App.tsx')).toBe('typescript');
    expect(inferLanguageFromFilename('worker.MJS')).toBe('javascript');
    expect(inferLanguageFromFilename('Cargo.toml')).toBe('ini');
    expect(inferLanguageFromFilename('ci.yml')).toBe('yaml');
    expect(inferLanguageFromFilename('script.ps1')).toBe('powershell');
    expect(inferLanguageFromFilename('Dockerfile')).toBeUndefined();
    expect(inferLanguageFromFilename('archive.unknownext')).toBeUndefined();
  });

  it('highlights Blood via Rust grammar, strips language- prefix, and escapes HTML tags', () => {
    const bloodHtml = highlightCodeHtml('pub fn main() -> u8 { 0 }', 'blood');
    expect(bloodHtml).toContain('hljs-keyword');

    const prefixedHtml = highlightCodeHtml('const x = 1;', 'language-typescript');
    expect(prefixedHtml).toContain('hljs-keyword');

    const escaped = highlightCodeHtml('<script>alert(1)</script>', 'xml');
    expect(escaped).not.toContain('<script>');
    expect(escaped).toContain('&lt;');
  });

  it('resolves relative Markdown image and link paths against GitHub repo context and slugifies headings', () => {
    const ctx = { owner: 'sai2fast', repo: 'zword', branch: 'main', filePath: 'README.md' };
    expect(resolveRepoMarkdownUrl('docs/assets/zword-banner.png', 'image', ctx)).toBe(
      'https://raw.githubusercontent.com/sai2fast/zword/main/docs/assets/zword-banner.png',
    );
    expect(resolveRepoMarkdownUrl('LICENSE', 'link', ctx)).toBe(
      'https://github.com/sai2fast/zword/blob/main/LICENSE',
    );
    expect(resolveRepoMarkdownUrl('https://img.shields.io/badge/Rust-orange', 'image', ctx)).toBe(
      'https://img.shields.io/badge/Rust-orange',
    );
    expect(resolveRepoMarkdownUrl('#quick-start', 'link', ctx)).toBe('#quick-start');

    const nestedCtx = { owner: 'owner', repo: 'repo', branch: 'dev', filePath: 'docs/guide/intro.md' };
    expect(resolveRepoMarkdownUrl('../assets/diagram.svg', 'image', nestedCtx)).toBe(
      'https://raw.githubusercontent.com/owner/repo/dev/docs/assets/diagram.svg',
    );

    expect(slugifyHeading('Quick start & Setup!')).toBe('quick-start-setup');
  });
});

describe('resolveNavigationChord', () => {
  it('resolves all G-navigation chords case-insensitively and ignores unmapped keys', () => {
    expect(resolveNavigationChord('h')).toBe('home');
    expect(resolveNavigationChord('I')).toBe('inbox');
    expect(resolveNavigationChord('l')).toBe('local');
    expect(resolveNavigationChord('b')).toBe('git-it');
    expect(resolveNavigationChord('r')).toBe('repos');
    expect(resolveNavigationChord('o')).toBe('org');
    expect(resolveNavigationChord('P')).toBe('prs');
    expect(resolveNavigationChord('e')).toBe('explore');
    expect(resolveNavigationChord('g')).toBe('gists');
    expect(resolveNavigationChord('s')).toBe('settings');
    expect(resolveNavigationChord('z')).toBeNull();
    expect(resolveNavigationChord('')).toBeNull();
  });
});

describe('IPC browser-mode fallbacks', () => {
  it('detects non-Tauri runtime and returns safe bootstrap & telemetry defaults', async () => {
    expect(isTauriRuntime()).toBe(false);

    const bootstrap = await api.getBootstrap();
    expect(bootstrap.accounts).toEqual([]);
    expect(bootstrap.active_login).toBeNull();
    expect(bootstrap.settings.git_it_repo).toBe('my-hits');
    expect(bootstrap.settings.theme).toBe('dark');
    expect(bootstrap.blood_available).toBe(false);

    const telemetry = await api.getTelemetry();
    expect(telemetry.blood_available).toBe(false);
    expect(telemetry.blood_version).toBe('Browser Preview');
    expect(telemetry.rate_limit.limit).toBeGreaterThan(0);

    const localGrep = await api.bloodLocalCodeSearch('parse_githelm_deep_link');
    expect(localGrep.ok).toBe(true);
    expect(localGrep.engine).toBe('browser-fallback');
    expect(localGrep.matches).toEqual([]);

    const symSearch = await api.bloodSymbolSearch('BloodWorker');
    expect(symSearch.ok).toBe(true);
    expect(symSearch.engine).toBe('browser-fallback');
    expect(symSearch.symbols).toEqual([]);
  });

  it('rejects Tauri-only backend commands cleanly when running outside Tauri', async () => {
    await expect(api.getMyRepos()).rejects.toThrow('Tauri runtime required for get_my_repos');
    await expect(api.loginWithPat('ghp_test')).rejects.toThrow(
      'Tauri runtime required for login_with_pat',
    );
    await expect(api.installAppUpdate()).rejects.toThrow(
      'Tauri runtime required for install_app_update',
    );
  });
});

describe('Tauri security & updater configuration', () => {
  it('enforces a strict Content Security Policy in tauri.conf.json', () => {
    const csp = tauriConf.app?.security?.csp;

    expect(typeof csp).toBe('string');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-eval');
  });

  it('configures the GitHub Releases latest.json updater endpoint', () => {
    const endpoints = tauriConf.plugins?.updater?.endpoints ?? [];
    expect(endpoints).toContain(
      'https://github.com/seanrobertwright/GitHelm/releases/latest/download/latest.json',
    );
    expect(tauriConf.plugins?.updater?.pubkey?.trim().length).toBeGreaterThan(20);
  });
});

describe('LocalWorkshopView power-tool helpers', () => {
  it('partitions changed files into conflicted, staged, and unstaged buckets', () => {
    const result = partitionChangedFiles([
      { path: 'src/App.tsx', status: 'Conflicted', staged: false },
      { path: 'src/lib/api.ts', status: 'Modified', staged: true },
      { path: 'README.md', status: 'Untracked', staged: false },
      { path: 'Cargo.toml', status: 'Added', staged: true },
    ]);

    expect(result.conflicted.map((f) => f.path)).toEqual(['src/App.tsx']);
    expect(result.staged.map((f) => f.path)).toEqual(['src/lib/api.ts', 'Cargo.toml']);
    expect(result.unstaged.map((f) => f.path)).toEqual(['README.md']);
  });

  it('counts git merge conflict markers in diffs and file previews', () => {
    const conflicted = [
      '<<<<<<< HEAD',
      'const a = 1;',
      '=======',
      'const a = 2;',
      '>>>>>>> feat/branch',
      '<<<<<<< HEAD',
      '+foo',
      '=======',
      '+bar',
      '>>>>>>> feat/branch',
    ].join('\n');

    expect(countConflictMarkers(conflicted)).toBe(2);
    expect(countConflictMarkers('const clean = true;')).toBe(0);
    expect(countConflictMarkers('')).toBe(0);
  });
});

describe('Wave 8.1 CI Job Log ANSI & Actions URL helpers', () => {
  it('parses ANSI SGR color/bold codes into styled segments and strips escape sequences', () => {
    const line = '\x1b[1;31mERROR:\x1b[0m build failed in \x1b[36msrc/main.rs\x1b[0m';
    expect(stripAnsi(line)).toBe('ERROR: build failed in src/main.rs');

    const segs = parseAnsiSegments(line);
    expect(segs[0]).toMatchObject({ text: 'ERROR:', className: 'text-red-400 font-semibold' });
    expect(segs[1]).toMatchObject({ text: ' build failed in ', className: '' });
    expect(segs[2]).toMatchObject({ text: 'src/main.rs', className: 'text-cyan-300' });
  });

  it('detects CI error lines and locates the first failing line index', () => {
    const lines = [
      '2026-12-31T15:00:00Z Running cargo test',
      '\x1b[32mtest ok\x1b[0m',
      '\x1b[31m##[error]Process completed with exit code 101.\x1b[0m',
      'cleanup complete',
    ];
    expect(isErrorLogLine(lines[0])).toBe(false);
    expect(isErrorLogLine(lines[2])).toBe(true);
    expect(findFirstErrorLineIndex(lines)).toBe(2);
    expect(findFirstErrorLineIndex(['all green', 'done'])).toBeNull();
  });

  it('extracts GitHub Actions runId and jobId from check run URLs', () => {
    expect(
      parseActionsUrlIds('https://github.com/seanrobertwright/GitHelm/actions/runs/53028783640/job/164199765392'),
    ).toEqual({ runId: 53028783640, jobId: 164199765392 });
    expect(parseActionsUrlIds('https://example.com/other')).toEqual({
      runId: undefined,
      jobId: undefined,
    });
  });

  it('formats artifact byte sizes cleanly and guards Tauri-only workflow controls in browser mode', async () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(840)).toBe('840 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(15 * 1024 * 1024)).toBe('15.0 MB');

    await expect(api.cancelWorkflowRun('owner', 'repo', 123)).rejects.toThrow(
      'Tauri runtime required for cancel_actions_workflow',
    );
    await expect(api.dispatchWorkflow('owner', 'repo', 1, 'main', {})).rejects.toThrow(
      'Tauri runtime required for dispatch_actions_workflow',
    );
  });

  it('validates release tag names and guards Tauri-only Release Studio & local tag commands', async () => {
    expect(isValidReleaseTag('v0.3.0')).toBe(true);
    expect(isValidReleaseTag('v0.3.0-rc.1')).toBe(true);
    expect(isValidReleaseTag('')).toBe(false);
    expect(isValidReleaseTag('   ')).toBe(false);
    expect(isValidReleaseTag('v0.3.0 beta')).toBe(false);

    await expect(
      api.createRelease('owner', 'repo', {
        tagName: 'v0.3.0',
        name: 'v0.3.0',
        body: '',
        draft: true,
        prerelease: false,
      }),
    ).rejects.toThrow('Tauri runtime required for create_repo_release');
    await expect(api.localPushTag('/repo', 'v0.3.0')).rejects.toThrow(
      'Tauri runtime required for local_push_tag',
    );
  });

  it('suggests clean sibling worktree paths and guards Tauri-only worktree/remote commands', async () => {
    expect(suggestWorktreePath('E:\\Projects\\GitHelm', 'feat/agent-2')).toBe(
      'E:\\Projects\\GitHelm-wt-feat-agent-2',
    );
    expect(suggestWorktreePath('/Users/dev/app/', 'fix bug #42')).toBe(
      '/Users/dev/app-wt-fix-bug-42',
    );
    expect(suggestWorktreePath('E:\\Projects\\GitHelm', '   ')).toBe('');

    await expect(api.localAddWorktree('/repo', '/repo-wt', 'feat/x', true)).rejects.toThrow(
      'Tauri runtime required for local_add_worktree',
    );
    await expect(api.localPullStrategy('/repo', 'origin', true)).rejects.toThrow(
      'Tauri runtime required for local_pull_strategy',
    );
  });

  it('manages interactive rebase draft reordering, validation, and Tauri-only hunk/rebase IPC guards', async () => {
    const commits = [
      {
        sha: '1111111111111111',
        short_sha: '1111111',
        summary: 'feat: first',
        author: 'Dev',
        relative_time: '2m ago',
      },
      {
        sha: '2222222222222222',
        short_sha: '2222222',
        summary: 'wip: fix typo',
        author: 'Dev',
        relative_time: '1m ago',
      },
    ];

    const draft = createRebaseDraft(commits);
    expect(draft).toHaveLength(2);
    expect(validateRebaseDraft(draft, commits.map((c) => c.sha)).hasChanges).toBe(false);

    // Reordering marks plan as changed
    const reordered = moveRebaseRow(draft, 1, -1);
    expect(reordered[0].short_sha).toBe('2222222');
    expect(validateRebaseDraft(reordered, commits.map((c) => c.sha)).hasChanges).toBe(true);

    // Cannot squash the first kept commit
    const badSquash = draft.map((r, i) => (i === 0 ? { ...r, action: 'squash' as const } : r));
    expect(validateRebaseDraft(badSquash).valid).toBe(false);

    // Reword + fixup is valid and produces clean plan entries
    const goodPlan = [
      { ...draft[0], action: 'reword' as const, newMessage: 'feat: polished' },
      { ...draft[1], action: 'fixup' as const },
    ];
    const validation = validateRebaseDraft(goodPlan);
    expect(validation).toMatchObject({
      valid: true,
      keptCount: 1,
      squashedCount: 1,
      droppedCount: 0,
      hasChanges: true,
    });
    expect(toRebasePlanEntries(goodPlan)).toEqual([
      { sha: '1111111111111111', action: 'reword', new_message: 'feat: polished' },
      { sha: '2222222222222222', action: 'fixup', new_message: null },
    ]);

    await expect(api.localGetFileHunks('/repo', 'src/App.tsx')).rejects.toThrow(
      'Tauri runtime required for local_get_file_hunks',
    );
    await expect(api.localApplyHunk('/repo', 'patch', 'stage')).rejects.toThrow(
      'Tauri runtime required for local_apply_hunk',
    );
    await expect(api.localStartInteractiveRebase('/repo', null, [])).rejects.toThrow(
      'Tauri runtime required for local_start_interactive_rebase',
    );
  });

  it('validates Wave 10 security triage reasons, Actions key names, topic parsing, workspace audit, and IPC guards', async () => {
    expect(getDismissReasonsForSource('dependabot').map((r) => r.value)).toContain('fix_started');
    expect(getDismissReasonsForSource('secret_scanning').map((r) => r.value)).toContain('revoked');
    expect(getDismissReasonsForSource('code_scanning').map((r) => r.value)).toContain(
      'false positive',
    );

    expect(isValidActionsKeyName('TAURI_SIGNING_KEY')).toBe(true);
    expect(isValidActionsKeyName('123_BAD')).toBe(false);
    expect(isValidActionsKeyName('BAD-NAME')).toBe(false);

    expect(parseTopicList('Rust, tauri, rust, bad_topic!, git-client')).toEqual([
      'rust',
      'tauri',
      'git-client',
    ]);

    const audit = summarizeWorkspaceAudit([
      {
        name: 'clean-repo',
        path: '/a',
        branch: 'main',
        detached: false,
        remote_full_name: 'o/a',
        ahead: 0,
        behind: 0,
        changed_files: [],
        last_commit_summary: 'ok',
      },
      {
        name: 'dirty-repo',
        path: '/b',
        branch: 'feat',
        detached: false,
        remote_full_name: 'o/b',
        ahead: 2,
        behind: 1,
        changed_files: [{ path: 'x.ts', status: 'Conflicted', staged: false }],
        last_commit_summary: 'wip',
      },
    ]);
    expect(audit).toEqual({
      total: 2,
      clean: 1,
      dirty: 1,
      ahead: 1,
      behind: 1,
      conflicted: 1,
    });

    await expect(api.getRepoSecurityBundle('owner', 'repo')).rejects.toThrow(
      'Tauri runtime required for get_repo_security_bundle',
    );
    await expect(api.upsertRepoActionsSecret('owner', 'repo', 'KEY', 'val')).rejects.toThrow(
      'Tauri runtime required for upsert_repo_actions_secret',
    );
    await expect(api.localBatchFetch(['/repo'])).rejects.toThrow(
      'Tauri runtime required for local_batch_fetch',
    );
    await expect(api.batchUpdateGithubTopics(['o/r'], ['rust'], [])).rejects.toThrow(
      'Tauri runtime required for batch_update_github_topics',
    );
  });
});

describe('Wave 12.3 Org & Projects v2 helpers', () => {
  it('groups Project v2 items by status columns and appends unmapped statuses', () => {
    const grouped = groupProjectItemsByStatus(
      ['Todo', 'In Progress', 'Done'],
      [
        {
          id: '1',
          title: 'Ship Wave 12',
          status: 'In Progress',
          kind: 'ISSUE',
          number: 42,
          url: '',
          repo_full_name: 'sean/GitHelm',
          assignees: ['sean'],
          updated_at: '',
        },
        {
          id: '2',
          title: 'Unassigned draft',
          status: '',
          kind: 'DRAFT_ISSUE',
          number: null,
          url: '',
          repo_full_name: '',
          assignees: [],
          updated_at: '',
        },
      ],
    );
    expect(grouped.map((c) => c.status)).toEqual(['Todo', 'In Progress', 'Done', 'No Status']);
    expect(grouped[1].items).toHaveLength(1);
    expect(grouped[3].items).toHaveLength(1);
  });
});
