import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  GitBranch,
  Layers,
  RefreshCw,
  Tag,
  XCircle,
} from 'lucide-react';
import { api } from '../../lib/api';
import type { BatchRepoOpResult, LocalRepoStatus } from '../../types';

interface BatchOpsPanelProps {
  localRepos: LocalRepoStatus[];
  onSelectRepoPath: (path: string) => void;
  onRefreshLocalRepos: () => Promise<void>;
}

export function parseTopicList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => /^[a-z0-9][a-z0-9-]{0,49}$/.test(s)),
    ),
  );
}

export function summarizeWorkspaceAudit(repos: LocalRepoStatus[]): {
  total: number;
  dirty: number;
  ahead: number;
  behind: number;
  conflicted: number;
  clean: number;
} {
  let dirty = 0;
  let ahead = 0;
  let behind = 0;
  let conflicted = 0;
  let clean = 0;

  for (const r of repos) {
    const hasConflict = r.changed_files.some((f) => f.status === 'Conflicted');
    const isDirty = r.changed_files.length > 0;
    if (hasConflict) conflicted += 1;
    if (isDirty) dirty += 1;
    if (r.ahead > 0) ahead += 1;
    if (r.behind > 0) behind += 1;
    if (!isDirty && r.ahead === 0 && r.behind === 0) clean += 1;
  }

  return { total: repos.length, dirty, ahead, behind, conflicted, clean };
}

export function BatchOpsPanel({
  localRepos,
  onSelectRepoPath,
  onRefreshLocalRepos,
}: BatchOpsPanelProps) {
  const [selectedPaths, setSelectedPaths] = useState<string[]>(() =>
    localRepos.map((r) => r.path),
  );
  const [addTopicsRaw, setAddTopicsRaw] = useState('');
  const [removeTopicsRaw, setRemoveTopicsRaw] = useState('');
  const [results, setResults] = useState<BatchRepoOpResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const audit = useMemo(() => summarizeWorkspaceAudit(localRepos), [localRepos]);
  const selectedSet = useMemo(() => new Set(selectedPaths), [selectedPaths]);
  const selectedRepos = useMemo(
    () => localRepos.filter((r) => selectedSet.has(r.path)),
    [localRepos, selectedSet],
  );
  const selectedGitHubFullNames = useMemo(
    () =>
      Array.from(
        new Set(
          selectedRepos
            .map((r) => r.remote_full_name)
            .filter((name): name is string => Boolean(name)),
        ),
      ),
    [selectedRepos],
  );

  const togglePath = (path: string) => {
    setSelectedPaths((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path],
    );
  };

  return (
    <div className="flex flex-1 flex-col gap-4 overflow-y-auto bg-[var(--gh-canvas)] p-5 text-xs">
      {/* Workspace Status Audit Summary */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Total Repos', value: audit.total, tone: 'text-[var(--gh-text)]' },
          { label: 'Clean', value: audit.clean, tone: 'text-emerald-400' },
          { label: 'Dirty', value: audit.dirty, tone: 'text-[var(--gh-accent)]' },
          { label: 'Unpushed (↑)', value: audit.ahead, tone: 'text-amber-300' },
          { label: 'Behind (↓)', value: audit.behind, tone: 'text-sky-300' },
          { label: 'Conflicted', value: audit.conflicted, tone: 'text-red-400' },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-lg border border-[var(--gh-border)] bg-[var(--gh-surface)] px-3 py-2.5"
          >
            <div className="text-[10px] uppercase tracking-wider text-[var(--gh-subtle)]">
              {card.label}
            </div>
            <div className={`mt-1 tabular-nums text-lg font-bold ${card.tone}`}>{card.value}</div>
          </div>
        ))}
      </div>

      {/* Batch Action Bar */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2.5 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 font-bold text-[var(--gh-text)]">
              <Layers className="h-4 w-4 text-[var(--gh-accent)]" />
              <span>Local Workspace Batch Fetch</span>
            </h3>
            <span className="text-[11px] text-[var(--gh-subtle)]">
              {selectedRepos.length} selected
            </span>
          </div>
          <p className="text-[11px] text-[var(--gh-subtle)]">
            Run <code className="text-[var(--gh-text)]">git fetch --all --prune</code> concurrently
            across selected local repositories and refresh ahead/behind counts.
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedPaths(localRepos.map((r) => r.path))}
              className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[11px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
            >
              Select All
            </button>
            <button
              type="button"
              onClick={() =>
                setSelectedPaths(
                  localRepos.filter((r) => r.changed_files.length > 0).map((r) => r.path),
                )
              }
              className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[11px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
            >
              Dirty Only
            </button>
            <button
              type="button"
              onClick={() =>
                setSelectedPaths(
                  localRepos.filter((r) => r.ahead > 0 || r.behind > 0).map((r) => r.path),
                )
              }
              className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[11px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
            >
              Ahead/Behind Only
            </button>
            <button
              type="button"
              onClick={() => setSelectedPaths([])}
              className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[11px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
            >
              Clear
            </button>
          </div>
          <button
            type="button"
            disabled={busy || selectedRepos.length === 0}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const res = await api.localBatchFetch(selectedRepos.map((r) => r.path));
                setResults(res);
                await onRefreshLocalRepos();
              } catch (e) {
                setError(String(e));
              } finally {
                setBusy(false);
              }
            }}
            className="flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-3.5 py-1.5 font-semibold text-white hover:opacity-90 disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            <span>Batch Fetch ({selectedRepos.length} repos)</span>
          </button>
        </div>

        {/* Batch GitHub Topics Update */}
        <div className="space-y-2.5 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 font-bold text-[var(--gh-text)]">
              <Tag className="h-4 w-4 text-[var(--gh-accent)]" />
              <span>Batch GitHub Topics Update</span>
            </h3>
            <span className="text-[11px] text-[var(--gh-subtle)]">
              {selectedGitHubFullNames.length} linked GitHub repos
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={addTopicsRaw}
              onChange={(e) => setAddTopicsRaw(e.target.value)}
              placeholder="Add topics (comma-separated, e.g. rust, tauri)"
              className="rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
            />
            <input
              type="text"
              value={removeTopicsRaw}
              onChange={(e) => setRemoveTopicsRaw(e.target.value)}
              placeholder="Remove topics (comma-separated)"
              className="rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={
              busy ||
              selectedGitHubFullNames.length === 0 ||
              (parseTopicList(addTopicsRaw).length === 0 &&
                parseTopicList(removeTopicsRaw).length === 0)
            }
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const res = await api.batchUpdateGithubTopics(
                  selectedGitHubFullNames,
                  parseTopicList(addTopicsRaw),
                  parseTopicList(removeTopicsRaw),
                );
                setResults(res);
              } catch (e) {
                setError(String(e));
              } finally {
                setBusy(false);
              }
            }}
            className="flex items-center gap-1.5 rounded-md border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-3.5 py-1.5 font-semibold text-[var(--gh-text)] hover:brightness-110 disabled:opacity-40"
          >
            <Tag className="h-3.5 w-3.5" />
            <span>Apply Topics to {selectedGitHubFullNames.length} Repos</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-red-300">
          {error}
        </div>
      )}

      {/* Per-Repo Selection & Audit Table */}
      <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
        <div className="mb-2.5 font-bold text-[var(--gh-text)]">Workspace Repositories</div>
        <div className="space-y-1">
          {localRepos.map((repo) => {
            const checked = selectedSet.has(repo.path);
            return (
              <div
                key={repo.path}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2"
              >
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => togglePath(repo.path)}
                    className="accent-[var(--gh-accent)]"
                  />
                  <span className="truncate font-semibold text-[var(--gh-text)]">{repo.name}</span>
                  <span className="flex items-center gap-1 font-mono text-[11px] text-[var(--gh-muted)]">
                    <GitBranch className="h-3 w-3 text-[var(--gh-accent)]" />
                    {repo.branch}
                  </span>
                  {repo.remote_full_name && (
                    <span className="hidden font-mono text-[10px] text-[var(--gh-subtle)] sm:inline">
                      {repo.remote_full_name}
                    </span>
                  )}
                </label>

                <div className="flex items-center gap-2 text-[11px]">
                  {repo.changed_files.length > 0 && (
                    <span className="rounded bg-[var(--gh-accent-subtle)] px-1.5 py-0.5 font-semibold text-[var(--gh-accent)]">
                      {repo.changed_files.length} changed
                    </span>
                  )}
                  {repo.ahead > 0 && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                      ↑{repo.ahead}
                    </span>
                  )}
                  {repo.behind > 0 && (
                    <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                      ↓{repo.behind}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectRepoPath(repo.path)}
                    className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-0.5 text-[10px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                  >
                    Inspect
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Batch Execution Results */}
      {results.length > 0 && (
        <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
          <div className="mb-2 font-bold text-[var(--gh-text)]">
            Last Batch Run ({results.filter((r) => r.ok).length}/{results.length} succeeded)
          </div>
          <div className="space-y-1.5">
            {results.map((r) => (
              <div
                key={r.target}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-1.5 text-[11px]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {r.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                  )}
                  <span className="truncate font-mono font-semibold text-[var(--gh-text)]">
                    {r.target}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[var(--gh-muted)]">
                  <span>{r.message}</span>
                  <span className="tabular-nums font-mono text-[10px] text-[var(--gh-subtle)]">
                    {r.elapsed_ms.toFixed(0)}ms
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
