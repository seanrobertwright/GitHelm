import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Code2,
  Cpu,
  FolderGit2,
  Globe,
  HardDrive,
  Search,
  Terminal,
  User,
  X,
} from 'lucide-react';
import { api, isTauriRuntime } from '../../lib/api';
import type {
  CodeSearchHit,
  GitItHit,
  GlobalRoom,
  IssueItem,
  LocalCodeSearchHit,
  LocalRepoStatus,
  LocalSymbolHit,
  RepoSummary,
  SearchCandidate,
  SearchHit,
} from '../../types';

interface CommandPaletteProps {
  open: boolean;
  myRepos: RepoSummary[];
  trendingRepos: RepoSummary[];
  localRepos: LocalRepoStatus[];
  gitItHits: GitItHit[];
  attentionItems: IssueItem[];
  onClose: () => void;
  onOpenRepo: (fullName: string) => void;
  onOpenRepoFile: (fullName: string, filePath: string) => void;
  onOpenProfile: (username: string) => void;
  onNavigateRoom: (room: GlobalRoom) => void;
  onOpenLocalRepo: (repoPath: string) => void;
  onSearchMsUpdate: (ms: number) => void;
}

export function CommandPalette({
  open,
  myRepos,
  trendingRepos,
  localRepos,
  gitItHits,
  attentionItems,
  onClose,
  onOpenRepo,
  onOpenRepoFile,
  onOpenProfile,
  onNavigateRoom,
  onOpenLocalRepo,
  onSearchMsUpdate,
}: CommandPaletteProps) {
  const [mode, setMode] = useState<'jump' | 'code' | 'local' | 'symbols'>('jump');
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<SearchHit[]>([]);
  const [codeHits, setCodeHits] = useState<CodeSearchHit[]>([]);
  const [codeLoading, setCodeLoading] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [localCodeHits, setLocalCodeHits] = useState<LocalCodeSearchHit[]>([]);
  const [localCodeLoading, setLocalCodeLoading] = useState(false);
  const [localCodeError, setLocalCodeError] = useState<string | null>(null);
  const [localFilesScanned, setLocalFilesScanned] = useState(0);
  const [symbolHits, setSymbolHits] = useState<LocalSymbolHit[]>([]);
  const [symbolLoading, setSymbolLoading] = useState(false);
  const [symbolError, setSymbolError] = useState<string | null>(null);
  const [symbolFilesScanned, setSymbolFilesScanned] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [engineTag, setEngineTag] = useState('blood-0.0.29');
  const [elapsedMs, setElapsedMs] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setMode('jump');
      setQuery('');
      setCodeHits([]);
      setCodeError(null);
      setLocalCodeHits([]);
      setLocalCodeError(null);
      setLocalFilesScanned(0);
      setSymbolHits([]);
      setSymbolError(null);
      setSymbolFilesScanned(0);
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const lowerTrim = query.trim().toLowerCase();
  const effectiveMode: 'jump' | 'code' | 'local' | 'symbols' = lowerTrim.startsWith('#')
    ? 'symbols'
    : lowerTrim.startsWith('local:')
      ? 'local'
      : lowerTrim.startsWith('code:')
        ? 'code'
        : mode;
  const symbolQuery = lowerTrim.startsWith('#') ? query.trim().slice(1).trim() : query.trim();
  const codeQuery = lowerTrim.startsWith('code:')
    ? query.trim().slice(5).trim()
    : query.trim();
  const localCodeQuery = lowerTrim.startsWith('local:')
    ? query.trim().slice(6).trim()
    : query.trim();

  useEffect(() => {
    if (!open || effectiveMode !== 'symbols') return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setSymbolLoading(true);
      setSymbolError(null);
      api
        .bloodSymbolSearch(symbolQuery, { limit: 40 })
        .then((res) => {
          if (!cancelled) {
            setSymbolHits(res.symbols);
            setSymbolFilesScanned(res.files_scanned);
            setEngineTag(res.engine);
            setElapsedMs(res.elapsed_ms);
            setSelectedIndex(0);
            onSearchMsUpdate(res.elapsed_ms);
          }
        })
        .catch((e) => {
          if (!cancelled) {
            setSymbolHits([]);
            setSymbolError(String(e));
          }
        })
        .finally(() => {
          if (!cancelled) setSymbolLoading(false);
        });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, effectiveMode, symbolQuery, onSearchMsUpdate]);

  useEffect(() => {
    if (!open || effectiveMode !== 'local') return;
    if (localCodeQuery.length < 2) {
      setLocalCodeHits([]);
      setLocalCodeError(null);
      setLocalFilesScanned(0);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setLocalCodeLoading(true);
      setLocalCodeError(null);
      api
        .bloodLocalCodeSearch(localCodeQuery, { limit: 40 })
        .then((res) => {
          if (!cancelled) {
            setLocalCodeHits(res.matches);
            setLocalFilesScanned(res.files_scanned);
            setEngineTag(res.engine);
            setElapsedMs(res.elapsed_ms);
            setSelectedIndex(0);
            onSearchMsUpdate(res.elapsed_ms);
          }
        })
        .catch((e) => {
          if (!cancelled) {
            setLocalCodeHits([]);
            setLocalCodeError(String(e));
          }
        })
        .finally(() => {
          if (!cancelled) setLocalCodeLoading(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, effectiveMode, localCodeQuery, onSearchMsUpdate]);

  useEffect(() => {
    if (!open || effectiveMode !== 'code') return;
    if (codeQuery.length < 2) {
      setCodeHits([]);
      setCodeError(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setCodeLoading(true);
      setCodeError(null);
      api
        .searchCode(codeQuery)
        .then((hits) => {
          if (!cancelled) {
            setCodeHits(hits);
            setSelectedIndex(0);
          }
        })
        .catch((e) => {
          if (!cancelled) {
            setCodeHits([]);
            setCodeError(String(e));
          }
        })
        .finally(() => {
          if (!cancelled) setCodeLoading(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, effectiveMode, codeQuery]);

  const candidates = useMemo<SearchCandidate[]>(() => {
    const list: SearchCandidate[] = [
      { id: 'room:home', kind: 'command', title: 'Go to Morning Briefing (Home)', subtitle: 'Dashboard overview', tags: ['home', 'dashboard'] },
      { id: 'room:inbox', kind: 'command', title: 'Go to Smart Triage Inbox', subtitle: 'Human mentions & review requests', tags: ['notifications', 'inbox'] },
      { id: 'room:local', kind: 'command', title: 'Go to Local Git Workshop', subtitle: 'Snapshots, branches & sync on this PC', tags: ['local', 'git'] },
      { id: 'room:git-it', kind: 'command', title: 'Go to Git-It Bookmarks (my-hits)', subtitle: 'Saved repositories, tags & notes', tags: ['bookmarks', 'hits'] },
      { id: 'room:explore', kind: 'command', title: 'Explore Trending Public Repos', subtitle: 'Discover fast-rising repositories', tags: ['trending', 'explore'] },
      { id: 'room:gists', kind: 'command', title: 'Open Gists & Snippets', subtitle: 'Quick cloud code notes', tags: ['gist', 'snippets'] },
      { id: 'room:settings', kind: 'command', title: 'Open Settings & AI Subscriptions', subtitle: 'Claude, Codex, Antigravity, Git-It & folders', tags: ['settings', 'ai'] },
    ];

    const seenRepos = new Set<string>();
    for (const r of [...myRepos, ...trendingRepos]) {
      const k = r.full_name.toLowerCase();
      if (seenRepos.has(k)) continue;
      seenRepos.add(k);
      list.push({
        id: `repo:${r.full_name}`,
        kind: 'repo',
        title: r.full_name,
        subtitle: r.description || `${r.language || 'Repo'} · ★ ${r.stargazers_count}`,
        tags: [...(r.topics || []), r.language || ''].filter(Boolean),
      });
    }

    for (const h of gitItHits) {
      list.push({
        id: `hit:${h.fullName}`,
        kind: 'git-it',
        title: h.fullName,
        subtitle: h.note || h.description || 'Git-It bookmark',
        tags: h.tags || ['bookmark'],
      });
    }

    for (const l of localRepos) {
      list.push({
        id: `local:${l.path}`,
        kind: 'local',
        title: `${l.name} (${l.branch})`,
        subtitle: l.path,
        tags: ['local', l.branch],
      });
    }

    for (const item of attentionItems) {
      list.push({
        id: `issue:${item.repo_full_name}#${item.number}`,
        kind: item.is_pr ? 'pr' : 'issue',
        title: `${item.repo_full_name} #${item.number}: ${item.title}`,
        subtitle: `${item.is_pr ? 'Pull Request' : 'Issue'} by @${item.user_login}`,
        tags: item.labels.map((lb) => lb.name),
      });
    }
    return list;
  }, [myRepos, trendingRepos, localRepos, gitItHits, attentionItems]);

  const [paletteSyncedSeq, setPaletteSyncedSeq] = useState(0);

  // Sync candidates into the resident Blood SQLite + memory index only when data changes, not per keystroke.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;
    api
      .bloodPaletteSync(candidates)
      .then(() => {
        if (!cancelled) setPaletteSyncedSeq((n) => n + 1);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [candidates]);

  useEffect(() => {
    if (!open || effectiveMode !== 'jump') return;

    let cancelled = false;
    const run = isTauriRuntime()
      ? api
          .bloodPaletteQuery(query, 20)
          .then((res) =>
            res.total_scanned > 0 ? res : api.bloodSearch(query, candidates, 20),
          )
          .catch(() => api.bloodSearch(query, candidates, 20))
      : api.bloodSearch(query, candidates, 20);

    run.then((res) => {
      if (cancelled) return;
      setMatches(res.matches);
      setEngineTag(res.engine);
      setElapsedMs(res.elapsed_ms);
      setSelectedIndex(0);
      onSearchMsUpdate(res.elapsed_ms);
    });

    return () => {
      cancelled = true;
    };
  }, [open, effectiveMode, query, candidates, paletteSyncedSeq, onSearchMsUpdate]);

  if (!open) return null;

  const isDirectRepoSlug = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(query.trim());
  const isDirectUserHandle = /^@[A-Za-z0-9-]+$/.test(query.trim());

  const activateHit = (hit: SearchHit) => {
    if (hit.id.startsWith('room:')) {
      onNavigateRoom(hit.id.slice('room:'.length) as GlobalRoom);
    } else if (hit.id.startsWith('repo:')) {
      onOpenRepo(hit.id.slice('repo:'.length));
    } else if (hit.id.startsWith('hit:')) {
      onOpenRepo(hit.id.slice('hit:'.length));
    } else if (hit.id.startsWith('local:')) {
      onOpenLocalRepo(hit.id.slice('local:'.length));
    } else if (hit.id.startsWith('issue:')) {
      const slug = hit.id.slice('issue:'.length).split('#')[0];
      onOpenRepo(slug);
    }
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const activeCount =
      effectiveMode === 'symbols'
        ? symbolHits.length
        : effectiveMode === 'code'
          ? codeHits.length
          : effectiveMode === 'local'
            ? localCodeHits.length
            : matches.length;
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, Math.max(0, activeCount - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (effectiveMode === 'symbols') {
        const hit = symbolHits[selectedIndex];
        if (hit) {
          onOpenLocalRepo(hit.repo_path);
          onClose();
        }
      } else if (effectiveMode === 'code') {
        const hit = codeHits[selectedIndex];
        if (hit) {
          onOpenRepoFile(hit.repo_full_name, hit.path);
          onClose();
        }
      } else if (effectiveMode === 'local') {
        const hit = localCodeHits[selectedIndex];
        if (hit) {
          onOpenLocalRepo(hit.repo_path);
          onClose();
        }
      } else if (isDirectUserHandle) {
        onOpenProfile(query.trim().slice(1));
        onClose();
      } else if (matches[selectedIndex]) {
        activateHit(matches[selectedIndex]);
      } else if (isDirectRepoSlug) {
        onOpenRepo(query.trim());
        onClose();
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Jump or search command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-20 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-[var(--gh-accent-border)] bg-[var(--gh-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-[var(--gh-border)] px-4 py-3">
          {effectiveMode === 'code' ? (
            <Code2 className="h-4 w-4 text-[var(--gh-accent)]" />
          ) : effectiveMode === 'local' ? (
            <HardDrive className="h-4 w-4 text-emerald-400" />
          ) : (
            <Search className="h-4 w-4 text-[var(--gh-accent)]" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              effectiveMode === 'symbols'
                ? 'Blood Cross-Repo Symbol Index (e.g. #BloodWorker, #parse_diff, #LocalWorkshop)…'
                : effectiveMode === 'code'
                  ? 'Deep GitHub Code Search (e.g. "fn parse_issue repo:seanrobertwright/GitHelm")…'
                  : effectiveMode === 'local'
                    ? 'Blood Native Local Code Search across all PC repos (e.g. "parse_githelm_deep_link")…'
                    : 'Search repos, local folders, #symbol, @user, owner/repo, code: <q>, or local: <q>…'
            }
            className="flex-1 bg-transparent text-sm text-[var(--gh-text)] placeholder-[var(--gh-subtle)] focus:outline-none"
          />
          <div className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setMode('jump')}
              className={`rounded px-2 py-0.5 font-semibold ${
                effectiveMode === 'jump'
                  ? 'bg-[var(--gh-accent)] text-white'
                  : 'text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
              }`}
            >
              Jump
            </button>
            <button
              type="button"
              onClick={() => setMode('local')}
              className={`rounded px-2 py-0.5 font-semibold ${
                effectiveMode === 'local'
                  ? 'bg-[var(--gh-accent)] text-white'
                  : 'text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
              }`}
            >
              Local
            </button>
            <button
              type="button"
              onClick={() => setMode('symbols')}
              className={`rounded px-2 py-0.5 font-semibold ${
                effectiveMode === 'symbols'
                  ? 'bg-[var(--gh-accent)] text-white'
                  : 'text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
              }`}
            >
              #Sym
            </button>
            <button
              type="button"
              onClick={() => setMode('code')}
              className={`rounded px-2 py-0.5 font-semibold ${
                effectiveMode === 'code'
                  ? 'bg-[var(--gh-accent)] text-white'
                  : 'text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
              }`}
            >
              Code
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search palette"
            className="rounded p-1 text-[var(--gh-subtle)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2">
          {effectiveMode === 'symbols' ? (
            symbolLoading ? (
              <div className="py-10 text-center text-xs text-[var(--gh-subtle)]">
                Blood symbol indexer scanning local repos for “{symbolQuery || '*'}”…
              </div>
            ) : symbolError ? (
              <div className="p-4 text-center text-xs text-red-400">{symbolError}</div>
            ) : symbolHits.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--gh-subtle)]">
                No matching symbols for “{symbolQuery}” ({symbolFilesScanned} files scanned).
              </div>
            ) : (
              <ul role="listbox" className="space-y-1">
                {symbolHits.map((sym, idx) => {
                  const active = idx === selectedIndex;
                  return (
                    <li
                      key={`${sym.repo_path}:${sym.rel_path}:${sym.line_number}:${sym.name}:${idx}`}
                      role="option"
                      aria-selected={active}
                    >
                      <button
                        type="button"
                        onMouseEnter={() => setSelectedIndex(idx)}
                        onClick={() => {
                          onOpenLocalRepo(sym.repo_path);
                          onClose();
                        }}
                        className={`flex w-full flex-col gap-1 rounded-lg px-3 py-2 text-left text-xs transition ${
                          active
                            ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                            : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="rounded border border-[var(--gh-accent-border)] bg-[var(--gh-canvas)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--gh-accent)]">
                              {sym.kind}
                            </span>
                            <span className="truncate font-mono font-semibold text-[var(--gh-text)]">
                              {sym.container ? (
                                <>
                                  <span className="text-[var(--gh-subtle)]">{sym.container}::</span>
                                  {sym.name}
                                </>
                              ) : (
                                sym.name
                              )}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-[10px] text-emerald-400">
                            {sym.repo_name}/{sym.rel_path}:{sym.line_number}
                          </span>
                        </div>
                        <pre className="truncate rounded bg-[var(--gh-canvas)] px-2 py-1 font-mono text-[10px] text-[var(--gh-subtle)]">
                          {sym.signature}
                        </pre>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )
          ) : effectiveMode === 'local' ? (
            localCodeLoading ? (
              <div className="py-10 text-center text-xs text-[var(--gh-subtle)]">
                Blood engine scanning local repositories for “{localCodeQuery}”…
              </div>
            ) : localCodeError ? (
              <div className="p-4 text-center text-xs text-red-400">{localCodeError}</div>
            ) : localCodeHits.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--gh-subtle)]">
                {localCodeQuery.length < 2
                  ? 'Type at least 2 characters to grep across all local repos on this PC via Blood.'
                  : `No local code matches for “${localCodeQuery}” (${localFilesScanned} files scanned).`}
              </div>
            ) : (
              <ul role="listbox" className="space-y-1">
                {localCodeHits.map((hit, idx) => {
                  const active = idx === selectedIndex;
                  return (
                    <li
                      key={`${hit.repo_path}:${hit.rel_path}:${hit.line_number}:${idx}`}
                      role="option"
                      aria-selected={active}
                    >
                      <button
                        type="button"
                        onMouseEnter={() => setSelectedIndex(idx)}
                        onClick={() => {
                          onOpenLocalRepo(hit.repo_path);
                          onClose();
                        }}
                        className={`flex w-full flex-col gap-1 rounded-lg px-3 py-2 text-left text-xs transition ${
                          active
                            ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                            : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono font-semibold text-[var(--gh-text)]">
                            {hit.rel_path}
                            <span className="text-[var(--gh-accent)]">:{hit.line_number}</span>
                          </span>
                          <span className="shrink-0 text-[10px] font-semibold text-emerald-400">
                            {hit.repo_name}
                          </span>
                        </div>
                        <pre className="truncate rounded bg-[var(--gh-canvas)] px-2 py-1 font-mono text-[10px] text-[var(--gh-subtle)]">
                          {hit.line_text}
                        </pre>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )
          ) : effectiveMode === 'code' ? (
            codeLoading ? (
              <div className="py-10 text-center text-xs text-[var(--gh-subtle)]">
                Searching GitHub source code for “{codeQuery}”…
              </div>
            ) : codeError ? (
              <div className="p-4 text-center text-xs text-red-400">{codeError}</div>
            ) : codeHits.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--gh-subtle)]">
                {codeQuery.length < 2
                  ? 'Type at least 2 characters to search code across GitHub (Tip: add repo:owner/name to scope it).'
                  : `No code matches found for “${codeQuery}”.`}
              </div>
            ) : (
              <ul role="listbox" className="space-y-1">
                {codeHits.map((hit, idx) => {
                  const active = idx === selectedIndex;
                  return (
                    <li key={`${hit.repo_full_name}:${hit.path}:${hit.sha}`} role="option" aria-selected={active}>
                      <button
                        type="button"
                        onMouseEnter={() => setSelectedIndex(idx)}
                        onClick={() => {
                          onOpenRepoFile(hit.repo_full_name, hit.path);
                          onClose();
                        }}
                        className={`flex w-full flex-col gap-1 rounded-lg px-3 py-2 text-left text-xs transition ${
                          active
                            ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                            : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono font-semibold text-[var(--gh-text)]">
                            {hit.path}
                          </span>
                          <span className="shrink-0 text-[10px] font-semibold text-[var(--gh-accent)]">
                            {hit.repo_full_name}
                          </span>
                        </div>
                        {hit.fragment && (
                          <pre className="line-clamp-2 overflow-hidden whitespace-pre-wrap rounded bg-[var(--gh-canvas)] px-2 py-1 font-mono text-[10px] text-[var(--gh-subtle)]">
                            {hit.fragment}
                          </pre>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )
          ) : (
            <>
              {isDirectUserHandle && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenProfile(query.trim().slice(1));
                    onClose();
                  }}
                  className="mb-1 flex w-full items-center justify-between rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-3 py-2 text-left text-xs text-[var(--gh-text)]"
                >
                  <span className="flex items-center gap-2 font-semibold">
                    <User className="h-4 w-4 text-[var(--gh-accent)]" />
                    Open GitHub profile “{query.trim()}” in GitHelm
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                </button>
              )}

              {isDirectRepoSlug && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenRepo(query.trim());
                    onClose();
                  }}
                  className="mb-1 flex w-full items-center justify-between rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-3 py-2 text-left text-xs text-[var(--gh-text)]"
                >
                  <span className="flex items-center gap-2 font-semibold">
                    <Globe className="h-4 w-4 text-[var(--gh-accent)]" />
                    Open GitHub repository “{query.trim()}” directly in GitHelm
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                </button>
              )}

              {matches.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--gh-subtle)]">
                  No local matches. Type <code className="text-[var(--gh-text)]">owner/repo</code>,{' '}
                  <code className="text-[var(--gh-text)]">@username</code>, or switch to{' '}
                  <code className="text-[var(--gh-text)]">Code</code> search!
                </div>
              ) : (
                <ul role="listbox" className="space-y-0.5">
                  {matches.map((hit, idx) => {
                    const active = idx === selectedIndex;
                    return (
                      <li key={hit.id} role="option" aria-selected={active}>
                        <button
                          type="button"
                          onMouseEnter={() => setSelectedIndex(idx)}
                          onClick={() => activateHit(hit)}
                          className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition ${
                            active
                              ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                              : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {hit.kind === 'git-it' ? (
                              <Bookmark className="h-4 w-4 shrink-0 text-[var(--gh-accent)]" />
                            ) : hit.kind === 'local' ? (
                              <HardDrive className="h-4 w-4 shrink-0 text-emerald-400" />
                            ) : hit.kind === 'command' ? (
                              <Terminal className="h-4 w-4 shrink-0 text-amber-400" />
                            ) : (
                              <FolderGit2 className="h-4 w-4 shrink-0 text-[var(--gh-subtle)]" />
                            )}
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-[var(--gh-text)]">{hit.title}</div>
                              {hit.subtitle && (
                                <div className="truncate text-[11px] text-[var(--gh-subtle)]">{hit.subtitle}</div>
                              )}
                            </div>
                          </div>
                          <span className="shrink-0 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-1.5 py-0.5 text-[10px] uppercase text-[var(--gh-subtle)]">
                            {hit.kind}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>

        <div className="tabular-nums flex items-center justify-between border-t border-[var(--gh-border)] bg-[var(--gh-canvas)] px-4 py-2 text-[11px] text-[var(--gh-subtle)]">
          <span className="flex items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
            {effectiveMode === 'local'
              ? `Grep by ${engineTag} in ${elapsedMs.toFixed(2)}ms · ${localFilesScanned} files`
              : `Scored by ${engineTag} in ${elapsedMs.toFixed(2)}ms`}
          </span>
          <span>↑↓ Navigate · Enter Open · Esc Close</span>
        </div>
      </div>
    </div>
  );
}
