import { useEffect, useState } from 'react';
import {
  Check,
  Code2,
  FolderOpen,
  GitBranch,
  GitPullRequest,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { api } from '../../lib/api';
import type { LocalRepoStatus } from '../../types';
import { CreatePrModal } from '../modals/CreatePrModal';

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

  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [diffText, setDiffText] = useState<string>('');
  const [snapshotSummary, setSnapshotSummary] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [branches, setBranches] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [createPrOpen, setCreatePrOpen] = useState(false);

  useEffect(() => {
    if (!activeRepo) return;
    const firstFile = activeRepo.changed_files[0]?.path ?? null;
    setSelectedFile(firstFile);
    api.localListBranches(activeRepo.path).then(setBranches).catch(() => setBranches([]));
  }, [activeRepo?.path, activeRepo?.changed_files.length]);

  useEffect(() => {
    if (!activeRepo) {
      setDiffText('');
      return;
    }
    api
      .getLocalDiff(activeRepo.path, selectedFile ?? undefined)
      .then(setDiffText)
      .catch((e) => setDiffText(String(e)));
  }, [activeRepo?.path, selectedFile]);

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
            <div className="flex gap-2 lg:col-span-6">
              <input
                type="text"
                value={snapshotSummary}
                onChange={(e) => setSnapshotSummary(e.target.value)}
                placeholder="1-line note describing what you changed (e.g. Add dark theme toggle)…"
                className="flex-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-1.5 text-xs text-[var(--gh-text)]"
              />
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
                disabled={busy || activeRepo.changed_files.length === 0 || !snapshotSummary.trim()}
                onClick={() =>
                  runAction('Saved snapshot cleanly!', async () => {
                    await api.localSaveSnapshot(activeRepo.path, snapshotSummary);
                    setSnapshotSummary('');
                  })
                }
                className="flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Save Snapshot</span>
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

          {/* Changed Files + Visual Red/Green Diff */}
          <div className="flex flex-1 overflow-hidden">
            <div className="w-72 shrink-0 overflow-y-auto border-r border-[var(--gh-border)] bg-[var(--gh-surface)] p-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--gh-subtle)]">
                Changed Files ({activeRepo.changed_files.length})
              </div>
              {activeRepo.changed_files.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center text-xs text-[var(--gh-subtle)]">
                  <Check className="mb-2 h-6 w-6 text-emerald-400" />
                  <span>Working folder is clean.</span>
                  <span className="mt-1 text-[11px]">Last save: {activeRepo.last_commit_summary}</span>
                </div>
              ) : (
                <div className="space-y-1">
                  {activeRepo.changed_files.map((f) => (
                    <div
                      key={f.path}
                      className={`group flex items-center justify-between rounded-md px-2.5 py-1.5 text-xs ${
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
                      <button
                        type="button"
                        onClick={() =>
                          runAction(`Discarded changes in ${f.path}`, () =>
                            api.localDiscardFile(activeRepo.path, f.path),
                          )
                        }
                        title={`Discard edits in ${f.path}`}
                        aria-label={`Discard ${f.path}`}
                        className="ml-1 rounded p-1 text-[var(--gh-subtle)] opacity-0 hover:text-red-400 group-hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-auto bg-[var(--gh-canvas)] p-4">
              <pre className="font-mono text-xs leading-relaxed">
                {(diffText || 'Select a modified file to inspect what changed line by line.')
                  .split('\n')
                  .map((line, idx) => {
                    const cls =
                      line.startsWith('+') && !line.startsWith('+++')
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
            </div>
          </div>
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
