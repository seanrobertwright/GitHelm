import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Cpu,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  Globe,
  HardDrive,
  History,
  Layers,
  ListOrdered,
  Minus,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  SkipForward,
  Sparkles,
  Tag,
  Terminal,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { api } from '../../lib/api';
import {
  createRebaseDraft,
  moveRebaseRow,
  toRebasePlanEntries,
  validateRebaseDraft,
  type RebaseAction,
  type RebaseDraftRow,
} from '../../lib/rebasePlan';
import type {
  LocalCodeSearchHit,
  LocalCommitItem,
  LocalFileChange,
  LocalFileHunksResponse,
  LocalRebaseState,
  LocalRemoteItem,
  LocalRepoStatus,
  LocalStashEntry,
  LocalTagItem,
  LocalWorktreeItem,
} from '../../types';
import { CreatePrModal } from '../modals/CreatePrModal';
import { BatchOpsPanel } from './BatchOpsPanel';

export function partitionChangedFiles(files: LocalFileChange[]): {
  conflicted: LocalFileChange[];
  staged: LocalFileChange[];
  unstaged: LocalFileChange[];
} {
  const conflicted: LocalFileChange[] = [];
  const staged: LocalFileChange[] = [];
  const unstaged: LocalFileChange[] = [];
  for (const f of files) {
    if (f.status === 'Conflicted') {
      conflicted.push(f);
    } else if (f.staged) {
      staged.push(f);
    } else {
      unstaged.push(f);
    }
  }
  return { conflicted, staged, unstaged };
}

export function countConflictMarkers(text: string): number {
  if (!text) return 0;
  let count = 0;
  for (const line of text.split('\n')) {
    if (/^[+\s]?<{7}\s/.test(line)) {
      count += 1;
    }
  }
  return count;
}

export function suggestWorktreePath(repoPath: string, branchName: string): string {
  const cleanedPath = repoPath.replace(/[\\/]+$/, '');
  const slug = branchName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleanedPath || !slug) return '';
  return `${cleanedPath}-wt-${slug}`;
}

type WorkshopTab =
  | 'changes'
  | 'rebase'
  | 'history'
  | 'stashes'
  | 'tags'
  | 'worktrees'
  | 'remotes'
  | 'batch'
  | 'search';

interface LocalWorkshopViewProps {
  localRepos: LocalRepoStatus[];
  selectedRepoPath: string | null;
  onSelectRepoPath: (path: string) => void;
  onRefreshLocalRepos: () => Promise<void>;
  onOpenCloudRepo: (fullName: string) => void;
}

export function LocalWorkshopView({
  localRepos,
  selectedRepoPath,
  onSelectRepoPath,
  onRefreshLocalRepos,
  onOpenCloudRepo,
}: LocalWorkshopViewProps) {
  const activeRepo =
    localRepos.find((r) => r.path === selectedRepoPath) ?? localRepos[0] ?? null;

  const [workshopTab, setWorkshopTab] = useState<WorkshopTab>('changes');
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [diffText, setDiffText] = useState<string>('');
  const [fileHunks, setFileHunks] = useState<LocalFileHunksResponse | null>(null);
  const [diffViewMode, setDiffViewMode] = useState<'unstaged' | 'staged' | 'raw'>('unstaged');
  const [rebaseState, setRebaseState] = useState<LocalRebaseState | null>(null);
  const [rebaseDraft, setRebaseDraft] = useState<RebaseDraftRow[]>([]);
  const [rebaseLimit, setRebaseLimit] = useState<number>(15);
  const [snapshotSummary, setSnapshotSummary] = useState('');
  const [amendCommit, setAmendCommit] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const [branches, setBranches] = useState<string[]>([]);
  const [stashes, setStashes] = useState<LocalStashEntry[]>([]);
  const [stashMessage, setStashMessage] = useState('');
  const [stashIncludeUntracked, setStashIncludeUntracked] = useState(true);
  const [tags, setTags] = useState<LocalTagItem[]>([]);
  const [newTagName, setNewTagName] = useState('');
  const [newTagMessage, setNewTagMessage] = useState('');
  const [worktrees, setWorktrees] = useState<LocalWorktreeItem[]>([]);
  const [wtBranch, setWtBranch] = useState('');
  const [wtPath, setWtPath] = useState('');
  const [wtCreateBranch, setWtCreateBranch] = useState(true);
  const [remotes, setRemotes] = useState<LocalRemoteItem[]>([]);
  const [newRemoteName, setNewRemoteName] = useState('');
  const [newRemoteUrl, setNewRemoteUrl] = useState('');
  const [pullRemote, setPullRemote] = useState('origin');
  const [commits, setCommits] = useState<LocalCommitItem[]>([]);
  const [selectedCommitSha, setSelectedCommitSha] = useState<string | null>(null);
  const [commitDiffText, setCommitDiffText] = useState<string>('');
  const [codeQuery, setCodeQuery] = useState('');
  const [codeCaseSensitive, setCodeCaseSensitive] = useState(false);
  const [codeHits, setCodeHits] = useState<LocalCodeSearchHit[]>([]);
  const [codeMeta, setCodeMeta] = useState<{ engine: string; files: number; ms: number } | null>(
    null,
  );
  const [codeSearching, setCodeSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [createPrOpen, setCreatePrOpen] = useState(false);

  const loadRepoExtras = async (repoPath: string, limitOverride?: number) => {
    const [br, st, cm, tg, wt, rm, rb] = await Promise.all([
      api.localListBranches(repoPath).catch(() => [] as string[]),
      api.localListStashes(repoPath).catch(() => [] as LocalStashEntry[]),
      api.localListCommits(repoPath, 40).catch(() => [] as LocalCommitItem[]),
      api.localListTags(repoPath).catch(() => [] as LocalTagItem[]),
      api.localListWorktrees(repoPath).catch(() => [] as LocalWorktreeItem[]),
      api.localListRemotes(repoPath).catch(() => [] as LocalRemoteItem[]),
      api.localGetRebaseState(repoPath, limitOverride ?? rebaseLimit).catch(() => null),
    ]);
    setBranches(br);
    setStashes(st);
    setCommits(cm);
    setTags(tg);
    setWorktrees(wt);
    setRemotes(rm);
    setRebaseState(rb);
    setRebaseDraft(rb ? createRebaseDraft(rb.commits) : []);
    if (rm.length > 0 && !rm.some((r) => r.name === pullRemote)) {
      setPullRemote(rm[0].name);
    }
    setSelectedCommitSha((prev) =>
      prev && cm.some((c) => c.sha === prev) ? prev : (cm[0]?.sha ?? null),
    );
  };

  const refreshSelectedFileDiff = async (repoPath: string, filePath: string | null) => {
    const [raw, hunks] = await Promise.all([
      api.getLocalDiff(repoPath, filePath ?? undefined).catch((e) => String(e)),
      filePath
        ? api.localGetFileHunks(repoPath, filePath).catch(() => null)
        : Promise.resolve(null),
    ]);
    setDiffText(raw);
    setFileHunks(hunks);
    if (hunks) {
      setDiffViewMode((prev) => {
        if (prev === 'raw') return 'raw';
        if (prev === 'staged' && hunks.staged.length > 0) return 'staged';
        if (prev === 'unstaged' && hunks.unstaged.length > 0) return 'unstaged';
        if (hunks.unstaged.length > 0) return 'unstaged';
        if (hunks.staged.length > 0) return 'staged';
        return 'raw';
      });
    } else {
      setDiffViewMode('raw');
    }
  };

  useEffect(() => {
    if (!activeRepo) return;
    const firstFile = activeRepo.changed_files[0]?.path ?? null;
    setSelectedFile((prev) =>
      prev && activeRepo.changed_files.some((f) => f.path === prev) ? prev : firstFile,
    );
    void loadRepoExtras(activeRepo.path);
  }, [activeRepo?.path, activeRepo?.changed_files.length, activeRepo?.branch]);

  useEffect(() => {
    if (!activeRepo) {
      setDiffText('');
      setFileHunks(null);
      return;
    }
    void refreshSelectedFileDiff(activeRepo.path, selectedFile);
  }, [activeRepo?.path, selectedFile, activeRepo?.changed_files.length]);

  useEffect(() => {
    if (!activeRepo || !selectedCommitSha) {
      setCommitDiffText('');
      return;
    }
    api
      .localGetCommitDiff(activeRepo.path, selectedCommitSha)
      .then(setCommitDiffText)
      .catch((e) => setCommitDiffText(String(e)));
  }, [activeRepo?.path, selectedCommitSha]);

  useEffect(() => {
    if (!activeRepo || workshopTab !== 'search') return;
    if (codeQuery.trim().length < 2) {
      setCodeHits([]);
      setCodeMeta(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setCodeSearching(true);
      api
        .bloodLocalCodeSearch(codeQuery, {
          repoPath: activeRepo.path,
          caseSensitive: codeCaseSensitive,
          limit: 80,
        })
        .then((res) => {
          if (!cancelled) {
            setCodeHits(res.matches);
            setCodeMeta({
              engine: res.engine,
              files: res.files_scanned,
              ms: res.elapsed_ms,
            });
          }
        })
        .catch((e) => {
          if (!cancelled) setError(String(e));
        })
        .finally(() => {
          if (!cancelled) setCodeSearching(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeRepo?.path, workshopTab, codeQuery, codeCaseSensitive]);

  const filteredRepos = localRepos.filter(
    (r) =>
      !filter.trim() ||
      r.name.toLowerCase().includes(filter.toLowerCase()) ||
      r.branch.toLowerCase().includes(filter.toLowerCase()),
  );

  const runAction = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      await onRefreshLocalRepos();
      if (activeRepo) {
        await loadRepoExtras(activeRepo.path);
        await refreshSelectedFileDiff(activeRepo.path, selectedFile);
      }
      setNotice(label);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleDraftWithAi = async () => {
    if (!activeRepo) return;
    setBusy(true);
    setError(null);
    try {
      const fullDiff = await api.getLocalDiff(activeRepo.path);
      const res = await api.askAi(
        `Write a concise 1-line conventional git commit message (under 72 chars, no quotes) for these local file changes in ${activeRepo.name}:\n\n${fullDiff.slice(0, 3500)}`,
      );
      setSnapshotSummary(res.answer.split('\n')[0].replace(/^["'`]+|["'`]+$/g, '').trim());
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const { conflicted, staged, unstaged } = partitionChangedFiles(activeRepo?.changed_files ?? []);
  const selectedConflict = conflicted.find((f) => f.path === selectedFile) ?? null;
  const conflictMarkerCount = countConflictMarkers(diffText);
  const useStagedCommit = amendCommit || staged.length > 0;
  const canCommit =
    !busy &&
    conflicted.length === 0 &&
    (amendCommit || (activeRepo?.changed_files.length ?? 0) > 0) &&
    (amendCommit || Boolean(snapshotSummary.trim()));

  const renderDiffLines = (text: string, emptyFallback: string) => (
    <pre className="font-mono text-xs leading-relaxed">
      {(text || emptyFallback).split('\n').map((line, idx) => {
        const cls =
          /^[+\s]?(<{7}|={7}|>{7})/.test(line)
            ? 'bg-amber-500/20 text-amber-300 font-semibold'
            : line.startsWith('+') && !line.startsWith('+++')
              ? 'bg-emerald-500/15 text-emerald-300'
              : line.startsWith('-') && !line.startsWith('---')
                ? 'bg-red-500/15 text-red-300'
                : line.startsWith('@@')
                  ? 'text-[var(--gh-accent)] font-semibold'
                  : 'text-[var(--gh-muted)]';
        return (
          <div key={idx} className={`px-2 ${cls}`}>
            {line || ' '}
          </div>
        );
      })}
    </pre>
  );

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Column: Discovered Local Repositories */}
      <div className="flex w-72 shrink-0 flex-col border-r border-[var(--gh-border)] bg-[var(--gh-surface)]">
        <div className="border-b border-[var(--gh-border)] p-3">
          <div className="flex items-center justify-between">
            <h1 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--gh-text)]">
              <HardDrive className="h-4 w-4 text-[var(--gh-accent)]" />
              <span>Local Workshop ({localRepos.length})</span>
            </h1>
            <button
              type="button"
              onClick={() => onRefreshLocalRepos()}
              title="Rescan workspace folders"
              aria-label="Rescan local repositories"
              className="rounded p-1 text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter folders on this PC…"
            className="mt-2 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
          />
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {filteredRepos.map((repo) => {
            const active = activeRepo?.path === repo.path;
            return (
              <button
                key={repo.path}
                type="button"
                onClick={() => onSelectRepoPath(repo.path)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition ${
                  active
                    ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                    : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[var(--gh-text)]">{repo.name}</div>
                  <div className="flex items-center gap-1 truncate text-[10px] text-[var(--gh-subtle)]">
                    <GitBranch className="h-2.5 w-2.5 text-[var(--gh-accent)]" />
                    <span>{repo.branch}</span>
                  </div>
                </div>
                {repo.changed_files.length > 0 ? (
                  <span className="tabular-nums rounded bg-[var(--gh-accent)] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {repo.changed_files.length}
                  </span>
                ) : repo.ahead > 0 ? (
                  <span className="tabular-nums rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                    ↑{repo.ahead}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Workshop Area */}
      {!activeRepo ? (
        <div className="flex flex-1 items-center justify-center p-8 text-xs text-[var(--gh-subtle)]">
          No local Git folders found yet. Add your Projects directory in Settings.
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Repo Action Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--gh-border)] bg-[var(--gh-surface)] px-5 py-3">
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-bold text-[var(--gh-text)]">{activeRepo.name}</h2>
                <select
                  aria-label="Switch branch"
                  value={activeRepo.branch}
                  onChange={(e) =>
                    runAction(`Switched to ${e.target.value}`, () =>
                      api.localSwitchBranch(activeRepo.path, e.target.value),
                    )
                  }
                  className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 font-mono text-xs text-[var(--gh-text)]"
                >
                  {branches.includes(activeRepo.branch) ? null : (
                    <option value={activeRepo.branch}>{activeRepo.branch}</option>
                  )}
                  {branches.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
                {activeRepo.remote_full_name && (
                  <button
                    type="button"
                    onClick={() => onOpenCloudRepo(activeRepo.remote_full_name!)}
                    className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[11px] text-[var(--gh-accent)] hover:border-[var(--gh-accent-border)]"
                  >
                    Open Cloud Repo ({activeRepo.remote_full_name}) →
                  </button>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--gh-subtle)]">{activeRepo.path}</div>
            </div>

            {/* 1-Click Open In Editor / Terminal / Explorer */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => api.localOpenInTool(activeRepo.path, 'antigravity')}
                className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                <span>Antigravity</span>
              </button>
              <button
                type="button"
                onClick={() => api.localOpenInTool(activeRepo.path, 'vscode')}
                className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>VS Code</span>
              </button>
              <button
                type="button"
                onClick={() => api.localOpenInTool(activeRepo.path, 'terminal')}
                className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
              >
                <Terminal className="h-3.5 w-3.5" />
                <span>Terminal</span>
              </button>
              <button
                type="button"
                onClick={() => api.localOpenInTool(activeRepo.path, 'explorer')}
                className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Folder</span>
              </button>
            </div>
          </div>

          {(notice || error) && (
            <div
              className={`border-b px-5 py-2 text-xs ${
                error
                  ? 'border-red-500/40 bg-red-500/10 text-red-300'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              {error || notice}
            </div>
          )}

          {/* Human-First Controls Strip */}
          <div className="grid grid-cols-1 gap-3 border-b border-[var(--gh-border)] bg-[var(--gh-panel)] px-5 py-3 lg:grid-cols-12">
            <div className="flex flex-wrap items-center gap-2 lg:col-span-6">
              <input
                type="text"
                value={snapshotSummary}
                onChange={(e) => setSnapshotSummary(e.target.value)}
                placeholder={
                  amendCommit
                    ? 'Optional new commit message (blank keeps previous message)…'
                    : '1-line note describing what you changed (e.g. Add dark theme toggle)…'
                }
                className="min-w-48 flex-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-1.5 text-xs text-[var(--gh-text)]"
              />
              <label
                title="Amend the most recent commit instead of creating a new one"
                className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--gh-muted)] select-none"
              >
                <input
                  type="checkbox"
                  checked={amendCommit}
                  onChange={(e) => setAmendCommit(e.target.checked)}
                  className="accent-[var(--gh-accent)]"
                />
                <span>Amend</span>
              </label>
              <button
                type="button"
                disabled={busy || activeRepo.changed_files.length === 0}
                onClick={handleDraftWithAi}
                title="Auto-write summary with your AI subscription"
                className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2.5 py-1.5 text-xs text-[var(--gh-text)] hover:border-[var(--gh-accent-border)] disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                <span>AI Note</span>
              </button>
              <button
                type="button"
                disabled={!canCommit}
                onClick={() =>
                  runAction(
                    amendCommit
                      ? 'Amended last commit cleanly!'
                      : useStagedCommit
                        ? `Committed ${staged.length} staged file(s)!`
                        : 'Saved snapshot cleanly!',
                    async () => {
                      if (useStagedCommit) {
                        await api.localCommitStaged(activeRepo.path, snapshotSummary, amendCommit);
                      } else {
                        await api.localSaveSnapshot(activeRepo.path, snapshotSummary);
                      }
                      setSnapshotSummary('');
                      setAmendCommit(false);
                    },
                  )
                }
                className="flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                <span>
                  {amendCommit
                    ? 'Amend Commit'
                    : staged.length > 0
                      ? `Commit Staged (${staged.length})`
                      : 'Save Snapshot'}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 lg:col-span-6">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction('Synced with GitHub!', () => api.localSyncGithub(activeRepo.path))
                }
                className="flex items-center gap-1.5 rounded-md border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--gh-accent)] hover:brightness-110 disabled:opacity-40"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                <span>
                  Sync to GitHub
                  {activeRepo.ahead > 0 ? ` (↑${activeRepo.ahead})` : ''}
                </span>
              </button>

              {activeRepo.remote_full_name &&
                activeRepo.branch !== 'main' &&
                activeRepo.branch !== 'master' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setCreatePrOpen(true)}
                    className="flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
                  >
                    <GitPullRequest className="h-3.5 w-3.5" />
                    <span>Open PR</span>
                  </button>
                )}

              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    'Undid last save — your file edits are safely back in your changed list.',
                    () => api.localUndoLastSave(activeRepo.path),
                  )
                }
                title="Safely undo the last snapshot while keeping every file edit intact"
                className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2.5 py-1.5 text-xs text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Undo Last Save</span>
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newBranchName.trim()) return;
                  runAction(`Started safe branch ${newBranchName}`, async () => {
                    await api.localCreateBranch(activeRepo.path, newBranchName);
                    setNewBranchName('');
                  });
                }}
                className="flex items-center gap-1"
              >
                <input
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  placeholder="new-safe-branch"
                  className="w-32 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2 py-1.5 text-xs text-[var(--gh-text)]"
                />
                <button
                  type="submit"
                  disabled={busy || !newBranchName.trim()}
                  className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--gh-text)] disabled:opacity-40"
                >
                  + Branch
                </button>
              </form>
            </div>
          </div>

          {/* Power-Tools Sub-Tabs: Changes | History | Stashes */}
          <div className="flex items-center gap-1 border-b border-[var(--gh-border)] bg-[var(--gh-surface)] px-5 py-1.5 text-xs">
            <button
              type="button"
              onClick={() => setWorkshopTab('changes')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                workshopTab === 'changes'
                  ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                  : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
              }`}
            >
              <GitCommitHorizontal className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <span>Changes ({activeRepo.changed_files.length})</span>
              {conflicted.length > 0 && (
                <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {conflicted.length} conflict
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setWorkshopTab('rebase')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                workshopTab === 'rebase'
                  ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                  : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
              }`}
            >
              <ListOrdered className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <span>Rebase Studio</span>
              {rebaseState?.in_progress ? (
                <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-black">
                  ACTIVE
                </span>
              ) : rebaseState && rebaseState.commits.length > 0 ? (
                <span className="tabular-nums rounded bg-[var(--gh-panel)] px-1.5 py-0.5 text-[10px] text-[var(--gh-muted)]">
                  {rebaseState.commits.length}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setWorkshopTab('history')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                workshopTab === 'history'
                  ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                  : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
              }`}
            >
              <History className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <span>History ({commits.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkshopTab('stashes')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                workshopTab === 'stashes'
                  ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                  : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
              }`}
            >
              <Archive className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <span>Stashes ({stashes.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkshopTab('tags')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                workshopTab === 'tags'
                  ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                  : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
              }`}
            >
              <Tag className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <span>Tags ({tags.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkshopTab('worktrees')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                workshopTab === 'worktrees'
                  ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                  : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
              }`}
            >
              <Layers className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <span>Worktrees ({worktrees.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkshopTab('remotes')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                workshopTab === 'remotes'
                  ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                  : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
              }`}
            >
              <Globe className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <span>Remotes ({remotes.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkshopTab('batch')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                workshopTab === 'batch'
                  ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                  : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
              }`}
            >
              <Layers className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <span>Batch Ops ({localRepos.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkshopTab('search')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                workshopTab === 'search'
                  ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                  : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
              }`}
            >
              <Search className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <span>Code Search (Blood)</span>
            </button>
          </div>

          {/* Tab 1: Granular Staging + Conflict Resolver + Visual Diff */}
          {workshopTab === 'changes' && (
            <div className="flex flex-1 overflow-hidden">
              <div className="w-80 shrink-0 space-y-4 overflow-y-auto border-r border-[var(--gh-border)] bg-[var(--gh-surface)] p-3">
                {activeRepo.changed_files.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-center text-xs text-[var(--gh-subtle)]">
                    <Check className="mb-2 h-6 w-6 text-emerald-400" />
                    <span>Working folder is clean.</span>
                    <span className="mt-1 text-[11px]">
                      Last save: {activeRepo.last_commit_summary}
                    </span>
                  </div>
                ) : (
                  <>
                    {/* Merge Conflicts */}
                    {conflicted.length > 0 && (
                      <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2">
                        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-red-300">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>Merge Conflicts ({conflicted.length})</span>
                        </div>
                        <div className="space-y-1.5">
                          {conflicted.map((f) => (
                            <div
                              key={f.path}
                              className={`rounded-md px-2 py-1.5 text-xs ${
                                selectedFile === f.path
                                  ? 'bg-red-500/20 text-white'
                                  : 'text-red-200 hover:bg-red-500/15'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setSelectedFile(f.path)}
                                className="w-full truncate text-left font-medium"
                                title={f.path}
                              >
                                ! {f.path}
                              </button>
                              <div className="mt-1 flex flex-wrap gap-1">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    runAction(`Resolved ${f.path} (kept ours)`, () =>
                                      api.localResolveConflict(activeRepo.path, f.path, 'ours'),
                                    )
                                  }
                                  className="rounded border border-red-400/40 bg-[var(--gh-canvas)] px-1.5 py-0.5 text-[10px] text-red-200 hover:bg-red-500/20"
                                >
                                  Keep Ours
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    runAction(`Resolved ${f.path} (kept theirs)`, () =>
                                      api.localResolveConflict(activeRepo.path, f.path, 'theirs'),
                                    )
                                  }
                                  className="rounded border border-red-400/40 bg-[var(--gh-canvas)] px-1.5 py-0.5 text-[10px] text-red-200 hover:bg-red-500/20"
                                >
                                  Keep Theirs
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    runAction(`Marked ${f.path} resolved`, () =>
                                      api.localResolveConflict(
                                        activeRepo.path,
                                        f.path,
                                        'mark_resolved',
                                      ),
                                    )
                                  }
                                  className="rounded border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/25"
                                >
                                  Mark Resolved
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Staged Changes */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                          Staged Changes ({staged.length})
                        </span>
                        {staged.length > 0 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction('Unstaged all files', () =>
                                api.localUnstageAll(activeRepo.path),
                              )
                            }
                            className="text-[10px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                          >
                            Unstage All
                          </button>
                        )}
                      </div>
                      {staged.length === 0 ? (
                        <div className="rounded border border-dashed border-[var(--gh-border)] px-2.5 py-2 text-[11px] text-[var(--gh-subtle)]">
                          Click + on any file to stage selectively, or click Save Snapshot to commit
                          all.
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {staged.map((f) => (
                            <div
                              key={`staged:${f.path}`}
                              className={`group flex items-center justify-between rounded-md px-2 py-1.5 text-xs ${
                                selectedFile === f.path
                                  ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)]'
                                  : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setSelectedFile(f.path)}
                                className="min-w-0 flex-1 truncate text-left"
                                title={f.path}
                              >
                                <span className="mr-1.5 font-mono text-[10px] text-emerald-400">
                                  {f.status[0]}
                                </span>
                                {f.path}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  runAction(`Unstaged ${f.path}`, () =>
                                    api.localUnstageFile(activeRepo.path, f.path),
                                  )
                                }
                                title={`Unstage ${f.path}`}
                                aria-label={`Unstage ${f.path}`}
                                className="ml-1 rounded p-1 text-[var(--gh-subtle)] hover:bg-[var(--gh-canvas)] hover:text-[var(--gh-text)]"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Unstaged Changes */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--gh-subtle)]">
                          Unstaged Changes ({unstaged.length})
                        </span>
                        {unstaged.length > 0 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction('Staged all files', () =>
                                api.localStageAll(activeRepo.path),
                              )
                            }
                            className="text-[10px] text-[var(--gh-accent)] hover:underline"
                          >
                            Stage All
                          </button>
                        )}
                      </div>
                      <div className="space-y-1">
                        {unstaged.map((f) => (
                          <div
                            key={`unstaged:${f.path}`}
                            className={`group flex items-center justify-between rounded-md px-2 py-1.5 text-xs ${
                              selectedFile === f.path
                                ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)]'
                                : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedFile(f.path)}
                              className="min-w-0 flex-1 truncate text-left"
                              title={f.path}
                            >
                              <span className="mr-1.5 font-mono text-[10px] text-[var(--gh-accent)]">
                                {f.status[0]}
                              </span>
                              {f.path}
                            </button>
                            <div className="ml-1 flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  runAction(`Staged ${f.path}`, () =>
                                    api.localStageFile(activeRepo.path, f.path),
                                  )
                                }
                                title={`Stage ${f.path}`}
                                aria-label={`Stage ${f.path}`}
                                className="rounded p-1 text-[var(--gh-subtle)] hover:bg-[var(--gh-canvas)] hover:text-emerald-400"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  runAction(`Discarded changes in ${f.path}`, () =>
                                    api.localDiscardFile(activeRepo.path, f.path),
                                  )
                                }
                                title={`Discard edits in ${f.path}`}
                                aria-label={`Discard ${f.path}`}
                                className="rounded p-1 text-[var(--gh-subtle)] opacity-0 hover:text-red-400 group-hover:opacity-100"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="flex flex-1 flex-col overflow-hidden bg-[var(--gh-canvas)]">
                {selectedConflict && (
                  <div className="flex items-center justify-between border-b border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-200">
                    <span>
                      Conflicted file: <strong>{selectedConflict.path}</strong>
                      {conflictMarkerCount > 0
                        ? ` (${conflictMarkerCount} conflict block${conflictMarkerCount === 1 ? '' : 's'})`
                        : ''}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(`Resolved ${selectedConflict.path} (ours)`, () =>
                            api.localResolveConflict(
                              activeRepo.path,
                              selectedConflict.path,
                              'ours',
                            ),
                          )
                        }
                        className="rounded border border-red-400/40 bg-[var(--gh-surface)] px-2 py-1 text-[11px] hover:bg-red-500/20"
                      >
                        Accept Ours
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(`Resolved ${selectedConflict.path} (theirs)`, () =>
                            api.localResolveConflict(
                              activeRepo.path,
                              selectedConflict.path,
                              'theirs',
                            ),
                          )
                        }
                        className="rounded border border-red-400/40 bg-[var(--gh-surface)] px-2 py-1 text-[11px] hover:bg-red-500/20"
                      >
                        Accept Theirs
                      </button>
                    </div>
                  </div>
                )}

                {rebaseState?.in_progress && (
                  <div className="flex items-center justify-between border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
                    <span>
                      Interactive rebase paused (step {rebaseState.current_step}/{rebaseState.total_steps}).
                      Resolve conflicts here, then continue or abort.
                    </span>
                    <button
                      type="button"
                      onClick={() => setWorkshopTab('rebase')}
                      className="rounded border border-amber-400/40 bg-[var(--gh-surface)] px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20"
                    >
                      Open Rebase Studio →
                    </button>
                  </div>
                )}

                {selectedFile && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gh-border)] bg-[var(--gh-surface)] px-4 py-2 text-xs">
                    <span className="truncate font-mono text-[11px] font-semibold text-[var(--gh-text)]">
                      {selectedFile}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setDiffViewMode('unstaged')}
                        className={`rounded px-2.5 py-1 text-[11px] font-medium transition ${
                          diffViewMode === 'unstaged'
                            ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                            : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                        }`}
                      >
                        Unstaged Hunks ({fileHunks?.unstaged.length ?? 0})
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiffViewMode('staged')}
                        className={`rounded px-2.5 py-1 text-[11px] font-medium transition ${
                          diffViewMode === 'staged'
                            ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
                            : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                        }`}
                      >
                        Staged Hunks ({fileHunks?.staged.length ?? 0})
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiffViewMode('raw')}
                        className={`rounded px-2.5 py-1 text-[11px] font-medium transition ${
                          diffViewMode === 'raw'
                            ? 'bg-[var(--gh-panel)] text-[var(--gh-text)] ring-1 ring-[var(--gh-border)]'
                            : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                        }`}
                      >
                        Raw Diff
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex-1 overflow-auto p-4">
                  {diffViewMode !== 'raw' && fileHunks ? (
                    (() => {
                      const activeHunks =
                        diffViewMode === 'staged' ? fileHunks.staged : fileHunks.unstaged;
                      if (activeHunks.length === 0) {
                        return (
                          <div className="rounded-lg border border-dashed border-[var(--gh-border)] p-8 text-center text-xs text-[var(--gh-subtle)]">
                            No {diffViewMode} hunks for{' '}
                            <span className="font-mono text-[var(--gh-text)]">{selectedFile}</span>.
                            Switch to {diffViewMode === 'staged' ? 'Unstaged Hunks' : 'Staged Hunks'}{' '}
                            or Raw Diff to inspect.
                          </div>
                        );
                      }
                      return (
                        <div className="space-y-3">
                          {activeHunks.map((hunk) => (
                            <div
                              key={`${diffViewMode}:${hunk.index}:${hunk.header}`}
                              className="overflow-hidden rounded-lg border border-[var(--gh-border)] bg-[var(--gh-surface)]"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 text-[11px]">
                                <div className="flex items-center gap-2 font-mono">
                                  <span className="font-semibold text-[var(--gh-accent)]">
                                    Hunk #{hunk.index + 1}
                                  </span>
                                  <span className="text-[var(--gh-muted)]">{hunk.header}</span>
                                  <span className="text-emerald-400">+{hunk.additions}</span>
                                  <span className="text-red-400">-{hunk.deletions}</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  {diffViewMode === 'unstaged' ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          runAction(
                                            `Staged hunk #${hunk.index + 1} in ${selectedFile}`,
                                            () =>
                                              api.localApplyHunk(
                                                activeRepo.path,
                                                hunk.patch,
                                                'stage',
                                              ),
                                          )
                                        }
                                        className="flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                                      >
                                        <Plus className="h-3 w-3" />
                                        <span>Stage Hunk</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          runAction(
                                            `Discarded hunk #${hunk.index + 1} in ${selectedFile}`,
                                            () =>
                                              api.localApplyHunk(
                                                activeRepo.path,
                                                hunk.patch,
                                                'discard',
                                              ),
                                          )
                                        }
                                        className="flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                        <span>Discard</span>
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        runAction(
                                          `Unstaged hunk #${hunk.index + 1} in ${selectedFile}`,
                                          () =>
                                            api.localApplyHunk(
                                              activeRepo.path,
                                              hunk.patch,
                                              'unstage',
                                            ),
                                        )
                                      }
                                      className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                                    >
                                      <Minus className="h-3 w-3" />
                                      <span>Unstage Hunk</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div className="overflow-x-auto bg-[var(--gh-canvas)] py-1.5">
                                {renderDiffLines(hunk.lines.slice(1).join('\n'), '')}
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()
                  ) : (
                    renderDiffLines(
                      diffText,
                      'Select a modified file to inspect what changed line by line.',
                    )
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Tab 1.5: Interactive Rebase Studio */}
          {workshopTab === 'rebase' && (
            <div className="flex flex-1 flex-col overflow-hidden bg-[var(--gh-canvas)] p-5">
              {rebaseState?.in_progress ? (
                <div className="mx-auto w-full max-w-2xl rounded-xl border border-amber-500/40 bg-amber-500/10 p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm font-bold text-amber-200">
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                      <span>
                        Interactive Rebase In Progress (Step {rebaseState.current_step} /{' '}
                        {rebaseState.total_steps})
                      </span>
                    </div>
                    {rebaseState.stopped_sha && (
                      <span className="rounded border border-amber-400/30 bg-[var(--gh-canvas)] px-2 py-0.5 font-mono text-[11px] text-amber-300">
                        stopped @ {rebaseState.stopped_sha.slice(0, 7)}
                      </span>
                    )}
                  </div>

                  {rebaseState.conflicted_files.length > 0 ? (
                    <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
                      <div className="font-semibold">
                        Resolve {rebaseState.conflicted_files.length} conflicted file
                        {rebaseState.conflicted_files.length === 1 ? '' : 's'} before continuing:
                      </div>
                      <ul className="mt-1.5 list-disc pl-5 font-mono text-[11px]">
                        {rebaseState.conflicted_files.map((cf) => (
                          <li key={cf}>{cf}</li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFile(rebaseState.conflicted_files[0] ?? null);
                          setWorkshopTab('changes');
                        }}
                        className="mt-2.5 rounded border border-red-400/40 bg-[var(--gh-surface)] px-3 py-1 text-xs font-semibold text-red-200 hover:bg-red-500/20"
                      >
                        Resolve Conflicts in Changes Tab →
                      </button>
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-amber-100/80">
                      No remaining conflict markers detected. Click Continue to resume applying the
                      rest of your rebase plan.
                    </p>
                  )}

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || rebaseState.conflicted_files.length > 0}
                      onClick={() =>
                        runAction('Continued interactive rebase', () =>
                          api.localContinueRebase(activeRepo.path),
                        )
                      }
                      className="flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Continue Rebase</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction('Skipped conflicting commit', () =>
                          api.localSkipRebase(activeRepo.path),
                        )
                      }
                      className="flex items-center gap-1.5 rounded-md border border-amber-400/40 bg-[var(--gh-surface)] px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                      <span>Skip Commit</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction('Aborted rebase and restored branch', () =>
                          api.localAbortRebase(activeRepo.path),
                        )
                      }
                      className="flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/25 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Abort Rebase</span>
                    </button>
                  </div>
                </div>
              ) : (
                (() => {
                  const validation = validateRebaseDraft(
                    rebaseDraft,
                    rebaseState?.commits.map((c) => c.sha),
                  );
                  const dirtyTree = activeRepo.changed_files.length > 0;
                  return (
                    <>
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-surface)] p-3 text-xs">
                        <div>
                          <div className="font-semibold text-[var(--gh-text)]">
                            Interactive Rebase Studio
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--gh-subtle)]">
                            {rebaseState?.upstream_ref
                              ? `Unpushed commits ahead of ${rebaseState.upstream_ref} (oldest at top → newest at bottom)`
                              : `Recent local commits (oldest at top → newest at bottom)`}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {!rebaseState?.upstream_ref && (
                            <select
                              aria-label="Commit range size"
                              value={rebaseLimit}
                              onChange={(e) => {
                                const nextLimit = Number(e.target.value);
                                setRebaseLimit(nextLimit);
                                void loadRepoExtras(activeRepo.path, nextLimit);
                              }}
                              className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-xs text-[var(--gh-text)]"
                            >
                              {[5, 10, 15, 25].map((n) => (
                                <option key={n} value={n}>
                                  Last {n} commits
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setRebaseDraft(
                                rebaseState ? createRebaseDraft(rebaseState.commits) : [],
                              )
                            }
                            className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 text-xs text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                          >
                            Reset Plan
                          </button>
                        </div>
                      </div>

                      {dirtyTree && (
                        <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
                          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                          <span>
                            Working tree has {activeRepo.changed_files.length} uncommitted change
                            {activeRepo.changed_files.length === 1 ? '' : 's'}. Commit or stash
                            before starting an interactive rebase.
                          </span>
                        </div>
                      )}

                      {rebaseDraft.length === 0 ? (
                        <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-[var(--gh-border)] p-10 text-center text-xs text-[var(--gh-subtle)]">
                          <Check className="mb-2 h-6 w-6 text-emerald-400" />
                          <span>
                            {rebaseState?.upstream_ref
                              ? `Branch is up to date with ${rebaseState.upstream_ref} — no unpushed commits to rebase.`
                              : 'No local commits available to rebase.'}
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                            {rebaseDraft.map((row, idx) => {
                              const actionTone =
                                row.action === 'drop'
                                  ? 'border-red-500/30 bg-red-500/5 opacity-70'
                                  : row.action === 'squash' || row.action === 'fixup'
                                    ? 'border-amber-500/35 bg-amber-500/5'
                                    : row.action === 'reword'
                                      ? 'border-sky-500/35 bg-sky-500/5'
                                      : 'border-[var(--gh-border)] bg-[var(--gh-surface)]';
                              return (
                                <div
                                  key={row.sha}
                                  className={`rounded-lg border p-3 text-xs transition ${actionTone}`}
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <div className="flex items-center gap-0.5">
                                      <button
                                        type="button"
                                        disabled={idx === 0}
                                        onClick={() =>
                                          setRebaseDraft((prev) => moveRebaseRow(prev, idx, -1))
                                        }
                                        title="Move commit earlier"
                                        aria-label={`Move ${row.short_sha} up`}
                                        className="rounded p-1 text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)] disabled:opacity-30"
                                      >
                                        <ArrowUp className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={idx === rebaseDraft.length - 1}
                                        onClick={() =>
                                          setRebaseDraft((prev) => moveRebaseRow(prev, idx, 1))
                                        }
                                        title="Move commit later"
                                        aria-label={`Move ${row.short_sha} down`}
                                        className="rounded p-1 text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)] disabled:opacity-30"
                                      >
                                        <ArrowDown className="h-3.5 w-3.5" />
                                      </button>
                                    </div>

                                    <select
                                      aria-label={`Rebase action for ${row.short_sha}`}
                                      value={row.action}
                                      onChange={(e) => {
                                        const nextAction = e.target.value as RebaseAction;
                                        setRebaseDraft((prev) =>
                                          prev.map((item, i) =>
                                            i === idx ? { ...item, action: nextAction } : item,
                                          ),
                                        );
                                      }}
                                      className="rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2 py-1 font-mono text-[11px] font-semibold text-[var(--gh-text)]"
                                    >
                                      <option value="pick">pick</option>
                                      <option value="reword">reword</option>
                                      <option value="squash">squash</option>
                                      <option value="fixup">fixup</option>
                                      <option value="drop">drop</option>
                                    </select>

                                    <span className="font-mono text-[11px] text-[var(--gh-accent)]">
                                      {row.short_sha}
                                    </span>
                                    <span
                                      className={`min-w-0 flex-1 truncate font-medium ${
                                        row.action === 'drop'
                                          ? 'text-[var(--gh-subtle)] line-through'
                                          : 'text-[var(--gh-text)]'
                                      }`}
                                    >
                                      {row.summary}
                                    </span>
                                    <span className="text-[10px] text-[var(--gh-subtle)]">
                                      {row.author} · {row.relative_time}
                                    </span>
                                  </div>

                                  {(row.action === 'reword' || row.action === 'squash') && (
                                    <div className="mt-2 pl-14">
                                      <input
                                        type="text"
                                        value={row.newMessage}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          setRebaseDraft((prev) =>
                                            prev.map((item, i) =>
                                              i === idx ? { ...item, newMessage: val } : item,
                                            ),
                                          );
                                        }}
                                        placeholder={
                                          row.action === 'reword'
                                            ? 'New commit message (required)…'
                                            : 'Optional combined squash message (leave blank for Git default)…'
                                        }
                                        className="w-full rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-surface)] px-4 py-2.5 text-xs">
                            <div className="text-[11px]">
                              {validation.error ? (
                                <span className="font-medium text-red-400">{validation.error}</span>
                              ) : (
                                <span className="text-[var(--gh-muted)]">
                                  Plan ready: <strong>{validation.keptCount}</strong> kept ·{' '}
                                  <strong>{validation.squashedCount}</strong> squashed/fixup ·{' '}
                                  <strong>{validation.droppedCount}</strong> dropped
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={
                                busy || dirtyTree || !validation.valid || !validation.hasChanges
                              }
                              onClick={() =>
                                runAction('Completed interactive rebase', () =>
                                  api.localStartInteractiveRebase(
                                    activeRepo.path,
                                    rebaseState?.base_commit ?? null,
                                    toRebasePlanEntries(rebaseDraft),
                                  ),
                                )
                              }
                              className="flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
                            >
                              <Play className="h-3.5 w-3.5" />
                              <span>Start Interactive Rebase</span>
                            </button>
                          </div>
                        </>
                      )}
                    </>
                  );
                })()
              )}
            </div>
          )}

          {/* Tab 2: Local Commit History & Cherry-Pick */}
          {workshopTab === 'history' && (
            <div className="flex flex-1 overflow-hidden">
              <div className="w-96 shrink-0 space-y-1 overflow-y-auto border-r border-[var(--gh-border)] bg-[var(--gh-surface)] p-3">
                {commits.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[var(--gh-subtle)]">
                    No commits yet in this repository.
                  </div>
                ) : (
                  commits.map((c) => {
                    const active = selectedCommitSha === c.sha;
                    return (
                      <div
                        key={c.sha}
                        className={`rounded-lg border p-2.5 text-xs transition ${
                          active
                            ? 'border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)]'
                            : 'border-transparent hover:bg-[var(--gh-panel)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedCommitSha(c.sha)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center gap-1.5">
                              {c.is_merge ? (
                                <GitMerge className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                              ) : (
                                <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0 text-[var(--gh-accent)]" />
                              )}
                              <span className="truncate font-semibold text-[var(--gh-text)]">
                                {c.summary}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--gh-subtle)]">
                              <span className="font-mono text-[var(--gh-muted)]">
                                {c.short_sha}
                              </span>
                              <span>· {c.author}</span>
                              <span>· {c.relative_time}</span>
                            </div>
                            {c.refs.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {c.refs.map((r) => (
                                  <span
                                    key={r}
                                    className="rounded border border-[var(--gh-accent-border)] bg-[var(--gh-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--gh-accent)]"
                                  >
                                    {r}
                                  </span>
                                ))}
                              </div>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(`Cherry-picked ${c.short_sha}`, () =>
                                api.localCherryPick(activeRepo.path, c.sha),
                              )
                            }
                            title={`Cherry-pick ${c.short_sha} onto ${activeRepo.branch}`}
                            className="shrink-0 rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2 py-1 text-[10px] font-medium text-[var(--gh-muted)] hover:border-[var(--gh-accent-border)] hover:text-[var(--gh-text)] disabled:opacity-40"
                          >
                            Cherry-Pick
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="flex-1 overflow-auto bg-[var(--gh-canvas)] p-4">
                {renderDiffLines(commitDiffText, 'Select a commit to inspect its diff.')}
              </div>
            </div>
          )}

          {/* Tab 3: Stash Manager */}
          {workshopTab === 'stashes' && (
            <div className="flex flex-1 flex-col overflow-hidden bg-[var(--gh-canvas)] p-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runAction('Stashed working changes!', async () => {
                    await api.localCreateStash(
                      activeRepo.path,
                      stashMessage,
                      stashIncludeUntracked,
                    );
                    setStashMessage('');
                  });
                }}
                className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-surface)] p-3"
              >
                <input
                  type="text"
                  value={stashMessage}
                  onChange={(e) => setStashMessage(e.target.value)}
                  placeholder="Optional stash note (e.g. WIP auth refactor)…"
                  className="min-w-56 flex-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-1.5 text-xs text-[var(--gh-text)]"
                />
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--gh-muted)] select-none">
                  <input
                    type="checkbox"
                    checked={stashIncludeUntracked}
                    onChange={(e) => setStashIncludeUntracked(e.target.checked)}
                    className="accent-[var(--gh-accent)]"
                  />
                  <span>Include untracked</span>
                </label>
                <button
                  type="submit"
                  disabled={busy || activeRepo.changed_files.length === 0}
                  className="flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-40"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>Stash Changes</span>
                </button>
              </form>

              <div className="flex-1 space-y-2 overflow-y-auto">
                {stashes.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--gh-border)] py-14 text-xs text-[var(--gh-subtle)]">
                    <Archive className="mb-2 h-6 w-6 opacity-50" />
                    <span>No stashes saved for {activeRepo.name}.</span>
                  </div>
                ) : (
                  stashes.map((s) => (
                    <div
                      key={s.stash_ref}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-surface)] px-4 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-[var(--gh-accent-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--gh-accent)]">
                            {s.stash_ref}
                          </span>
                          <span className="truncate font-semibold text-[var(--gh-text)]">
                            {s.message}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--gh-subtle)]">
                          Saved {s.relative_time}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            runAction(`Applied ${s.stash_ref}`, () =>
                              api.localApplyStash(activeRepo.path, s.stash_ref),
                            )
                          }
                          className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 text-xs text-[var(--gh-text)] hover:border-[var(--gh-accent-border)] disabled:opacity-40"
                        >
                          Apply
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            runAction(`Popped ${s.stash_ref}`, () =>
                              api.localPopStash(activeRepo.path, s.stash_ref),
                            )
                          }
                          className="rounded border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--gh-accent)] hover:brightness-110 disabled:opacity-40"
                        >
                          Pop
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            runAction(`Dropped ${s.stash_ref}`, () =>
                              api.localDropStash(activeRepo.path, s.stash_ref),
                            )
                          }
                          className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-xs text-red-300 hover:bg-red-500/20 disabled:opacity-40"
                        >
                          Drop
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
          {/* Tab 4: Local Release Tags */}
          {workshopTab === 'tags' && (
            <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5 text-xs">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-3.5">
                <Tag className="h-4 w-4 shrink-0 text-[var(--gh-accent)]" />
                <input
                  type="text"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  placeholder="Tag name (e.g. v0.3.0)"
                  className="w-44 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 font-mono text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
                />
                <input
                  type="text"
                  value={newTagMessage}
                  onChange={(e) => setNewTagMessage(e.target.value)}
                  placeholder="Optional annotation message (creates annotated tag)"
                  className="min-w-52 flex-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busy || !newTagName.trim()}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      const msg = await api.localCreateTag(
                        activeRepo.path,
                        newTagName.trim(),
                        newTagMessage.trim() || undefined,
                      );
                      setNotice(msg);
                      setNewTagName('');
                      setNewTagMessage('');
                      await loadRepoExtras(activeRepo.path);
                    } catch (e) {
                      setError(String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--gh-accent)] px-3 py-1.5 font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create Tag</span>
                </button>
              </div>

              {tags.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--gh-border)] py-12 text-center text-[var(--gh-subtle)]">
                  No local git tags in {activeRepo.name} yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {tags.map((tg) => (
                    <div
                      key={tg.name}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-surface)] px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[var(--gh-accent)]">{tg.name}</span>
                          {tg.short_sha && (
                            <span className="rounded bg-[var(--gh-panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--gh-subtle)]">
                              {tg.short_sha}
                            </span>
                          )}
                          {tg.date && (
                            <span className="text-[10px] text-[var(--gh-subtle)]">{tg.date}</span>
                          )}
                        </div>
                        {tg.message && (
                          <div className="mt-0.5 truncate text-[11px] text-[var(--gh-muted)]">
                            {tg.message}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setError(null);
                            try {
                              const msg = await api.localPushTag(activeRepo.path, tg.name);
                              setNotice(msg);
                            } catch (e) {
                              setError(String(e));
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--gh-accent)] hover:brightness-110 disabled:opacity-50"
                        >
                          <Upload className="h-3 w-3" />
                          <span>Push to GitHub</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setError(null);
                            try {
                              const msg = await api.localDeleteTag(activeRepo.path, tg.name);
                              setNotice(msg);
                              await loadRepoExtras(activeRepo.path);
                            } catch (e) {
                              setError(String(e));
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] p-1 text-[var(--gh-subtle)] hover:border-red-500/40 hover:text-red-300 disabled:opacity-50"
                          title="Delete local tag"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab 5: Git Worktrees (Built for Parallel AI Coding Agents) */}
          {workshopTab === 'worktrees' && (
            <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5 text-xs">
              <div className="space-y-2.5 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-[var(--gh-text)]">Git Worktree Manager</div>
                    <div className="text-[11px] text-[var(--gh-muted)]">
                      Spin up isolated working directories on separate branches for parallel AI agent sessions (Claude / Codex / Antigravity).
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        const msg = await api.localPruneWorktrees(activeRepo.path);
                        setNotice(msg);
                        await loadRepoExtras(activeRepo.path);
                      } catch (e) {
                        setError(String(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Prune Stale</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={wtBranch}
                    onChange={(e) => {
                      const val = e.target.value;
                      setWtBranch(val);
                      setWtPath(suggestWorktreePath(activeRepo.path, val));
                    }}
                    placeholder="Branch name (e.g. feat/agent-2)"
                    className="w-52 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 font-mono text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={wtPath}
                    onChange={(e) => setWtPath(e.target.value)}
                    placeholder="Target folder path"
                    className="min-w-64 flex-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 font-mono text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
                  />
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--gh-muted)]">
                    <input
                      type="checkbox"
                      checked={wtCreateBranch}
                      onChange={(e) => setWtCreateBranch(e.target.checked)}
                      className="accent-[var(--gh-accent)]"
                    />
                    <span>New branch (-b)</span>
                  </label>
                  <button
                    type="button"
                    disabled={busy || !wtBranch.trim() || !wtPath.trim()}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        const msg = await api.localAddWorktree(
                          activeRepo.path,
                          wtPath.trim(),
                          wtBranch.trim(),
                          wtCreateBranch,
                        );
                        setNotice(msg);
                        setWtBranch('');
                        setWtPath('');
                        await loadRepoExtras(activeRepo.path);
                      } catch (e) {
                        setError(String(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--gh-accent)] px-3 py-1.5 font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Worktree</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {worktrees.map((wt) => (
                  <div
                    key={wt.path}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-surface)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <GitBranch className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                        <span className="font-mono font-bold text-[var(--gh-text)]">
                          {wt.branch || '(detached)'}
                        </span>
                        {wt.head_sha && (
                          <span className="rounded bg-[var(--gh-panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--gh-subtle)]">
                            {wt.head_sha}
                          </span>
                        )}
                        {wt.is_main && (
                          <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                            Main
                          </span>
                        )}
                        {wt.prunable && (
                          <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                            Prunable
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--gh-muted)]">
                        {wt.path}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => api.localOpenInTool(wt.path, 'antigravity')}
                        className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[11px] text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
                      >
                        Antigravity
                      </button>
                      <button
                        type="button"
                        onClick={() => api.localOpenInTool(wt.path, 'vscode')}
                        className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[11px] text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
                      >
                        VS Code
                      </button>
                      <button
                        type="button"
                        onClick={() => api.localOpenInTool(wt.path, 'terminal')}
                        className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[11px] text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
                      >
                        Terminal
                      </button>
                      <button
                        type="button"
                        onClick={() => api.localOpenInTool(wt.path, 'explorer')}
                        className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] p-1 text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                        title="Open in Explorer"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                      {!wt.is_main && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setError(null);
                            try {
                              const msg = await api.localRemoveWorktree(activeRepo.path, wt.path, true);
                              setNotice(msg);
                              await loadRepoExtras(activeRepo.path);
                            } catch (e) {
                              setError(String(e));
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] p-1 text-[var(--gh-subtle)] hover:border-red-500/40 hover:text-red-300"
                          title="Remove worktree"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tab 6: Multi-Remote & Pull-Rebase Controls */}
          {workshopTab === 'remotes' && (
            <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--gh-text)]">Sync Remote:</span>
                  <select
                    value={pullRemote}
                    onChange={(e) => setPullRemote(e.target.value)}
                    className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 text-xs text-[var(--gh-text)]"
                  >
                    {remotes.map((r) => (
                      <option key={r.name} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        const msg = await api.localFetchAll(activeRepo.path);
                        setNotice(msg);
                        await onRefreshLocalRepos();
                      } catch (e) {
                        setError(String(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)] disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                    <span>Fetch All (--prune)</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        const msg = await api.localPullStrategy(activeRepo.path, pullRemote, true);
                        setNotice(msg);
                        await onRefreshLocalRepos();
                      } catch (e) {
                        setError(String(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--gh-accent)] px-3 py-1.5 font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-50"
                  >
                    <GitMerge className="h-3.5 w-3.5" />
                    <span>Pull (--rebase)</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        const msg = await api.localPullStrategy(activeRepo.path, pullRemote, false);
                        setNotice(msg);
                        await onRefreshLocalRepos();
                      } catch (e) {
                        setError(String(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)] disabled:opacity-50"
                  >
                    <span>Pull (Merge)</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-3.5">
                <Globe className="h-4 w-4 shrink-0 text-[var(--gh-accent)]" />
                <input
                  type="text"
                  value={newRemoteName}
                  onChange={(e) => setNewRemoteName(e.target.value)}
                  placeholder="Remote name (e.g. upstream)"
                  className="w-48 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 font-mono text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
                />
                <input
                  type="text"
                  value={newRemoteUrl}
                  onChange={(e) => setNewRemoteUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo.git"
                  className="min-w-64 flex-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 font-mono text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busy || !newRemoteName.trim() || !newRemoteUrl.trim()}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      const msg = await api.localAddRemote(
                        activeRepo.path,
                        newRemoteName.trim(),
                        newRemoteUrl.trim(),
                      );
                      setNotice(msg);
                      setNewRemoteName('');
                      setNewRemoteUrl('');
                      await loadRepoExtras(activeRepo.path);
                    } catch (e) {
                      setError(String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--gh-accent)] px-3 py-1.5 font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Remote</span>
                </button>
              </div>

              <div className="space-y-2">
                {remotes.map((r) => (
                  <div
                    key={r.name}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-surface)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-[var(--gh-accent)]">{r.name}</div>
                      <div className="truncate font-mono text-[11px] text-[var(--gh-muted)]">
                        fetch: {r.fetch_url}
                      </div>
                      {r.push_url && r.push_url !== r.fetch_url && (
                        <div className="truncate font-mono text-[11px] text-[var(--gh-subtle)]">
                          push: {r.push_url}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setError(null);
                        try {
                          const msg = await api.localRemoveRemote(activeRepo.path, r.name);
                          setNotice(msg);
                          await loadRepoExtras(activeRepo.path);
                        } catch (e) {
                          setError(String(e));
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] p-1 text-[var(--gh-subtle)] hover:border-red-500/40 hover:text-red-300"
                      title="Remove remote"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tab 6.5: Multi-Repo Batch Ops */}
          {workshopTab === 'batch' && (
            <BatchOpsPanel
              localRepos={localRepos}
              onSelectRepoPath={(path) => {
                onSelectRepoPath(path);
                setWorkshopTab('changes');
              }}
              onRefreshLocalRepos={onRefreshLocalRepos}
            />
          )}

          {/* Tab 7: Blood Native Local Code Search */}
          {workshopTab === 'search' && (
            <div className="flex flex-1 flex-col overflow-hidden bg-[var(--gh-canvas)] p-5">
              <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-surface)] p-3">
                <Search className="h-4 w-4 shrink-0 text-[var(--gh-accent)]" />
                <input
                  type="search"
                  value={codeQuery}
                  onChange={(e) => setCodeQuery(e.target.value)}
                  placeholder={`Search source code inside ${activeRepo.name} via Blood native engine…`}
                  className="min-w-56 flex-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-1.5 font-mono text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
                />
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--gh-muted)] select-none">
                  <input
                    type="checkbox"
                    checked={codeCaseSensitive}
                    onChange={(e) => setCodeCaseSensitive(e.target.checked)}
                    className="accent-[var(--gh-accent)]"
                  />
                  <span>Match case</span>
                </label>
                {codeMeta && (
                  <span className="tabular-nums flex items-center gap-1.5 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 text-[11px] text-[var(--gh-muted)]">
                    <Cpu className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                    <span>
                      {codeMeta.engine} · {codeMeta.ms.toFixed(1)}ms · {codeMeta.files} files ·{' '}
                      <strong className="text-[var(--gh-text)]">{codeHits.length}</strong> hits
                    </span>
                  </span>
                )}
              </div>

              <div className="flex-1 space-y-1.5 overflow-y-auto">
                {codeSearching ? (
                  <div className="py-12 text-center text-xs text-[var(--gh-subtle)]">
                    Blood engine scanning {activeRepo.name}…
                  </div>
                ) : codeQuery.trim().length < 2 ? (
                  <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--gh-border)] py-14 text-xs text-[var(--gh-subtle)]">
                    <Search className="mb-2 h-6 w-6 opacity-50" />
                    <span>Type at least 2 characters to grep every source file in {activeRepo.name}.</span>
                  </div>
                ) : codeHits.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[var(--gh-subtle)]">
                    No matches for “{codeQuery}” in {activeRepo.name}.
                  </div>
                ) : (
                  codeHits.map((hit, idx) => (
                    <div
                      key={`${hit.rel_path}:${hit.line_number}:${idx}`}
                      className="rounded-lg border border-[var(--gh-border)] bg-[var(--gh-surface)] px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[var(--gh-text)]">
                          {hit.rel_path}
                          <span className="text-[var(--gh-accent)]">:{hit.line_number}</span>
                        </span>
                      </div>
                      <pre className="mt-1 overflow-x-auto rounded bg-[var(--gh-canvas)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--gh-muted)]">
                        {hit.line_text}
                      </pre>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activeRepo && activeRepo.remote_full_name && (
        <CreatePrModal
          open={createPrOpen}
          repoFullName={activeRepo.remote_full_name}
          defaultHeadBranch={activeRepo.branch}
          localRepoPath={activeRepo.path}
          onClose={() => setCreatePrOpen(false)}
          onCreated={(pr) => {
            setNotice(`Opened Pull Request #${pr.number}: ${pr.title}`);
            onOpenCloudRepo(activeRepo.remote_full_name!);
          }}
        />
      )}
    </div>
  );
}
