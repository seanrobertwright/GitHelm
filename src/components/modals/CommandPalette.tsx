import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bookmark, Cpu, FolderGit2, Globe, HardDrive, Search, Terminal, X } from 'lucide-react';
import { api } from '../../lib/api';
import type {
  GitItHit,
  GlobalRoom,
  IssueItem,
  LocalRepoStatus,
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
  onNavigateRoom,
  onOpenLocalRepo,
  onSearchMsUpdate,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<SearchHit[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [engineTag, setEngineTag] = useState('blood-0.0.26');
  const [elapsedMs, setElapsedMs] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const candidates: SearchCandidate[] = [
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
      candidates.push({
        id: `repo:${r.full_name}`,
        kind: 'repo',
        title: r.full_name,
        subtitle: r.description || `${r.language || 'Repo'} · ★ ${r.stargazers_count}`,
        tags: [...(r.topics || []), r.language || ''].filter(Boolean),
      });
    }

    for (const h of gitItHits) {
      candidates.push({
        id: `hit:${h.fullName}`,
        kind: 'git-it',
        title: h.fullName,
        subtitle: h.note || h.description || 'Git-It bookmark',
        tags: h.tags || ['bookmark'],
      });
    }

    for (const l of localRepos) {
      candidates.push({
        id: `local:${l.path}`,
        kind: 'local',
        title: `${l.name} (${l.branch})`,
        subtitle: l.path,
        tags: ['local', l.branch],
      });
    }

    for (const item of attentionItems) {
      candidates.push({
        id: `issue:${item.repo_full_name}#${item.number}`,
        kind: item.is_pr ? 'pr' : 'issue',
        title: `${item.repo_full_name} #${item.number}: ${item.title}`,
        subtitle: `${item.is_pr ? 'Pull Request' : 'Issue'} by @${item.user_login}`,
        tags: item.labels.map((lb) => lb.name),
      });
    }

    let cancelled = false;
    api.bloodSearch(query, candidates, 20).then((res) => {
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
  }, [open, query, myRepos, trendingRepos, localRepos, gitItHits, attentionItems, onSearchMsUpdate]);

  if (!open) return null;

  const isDirectRepoSlug = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(query.trim());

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
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, Math.max(0, matches.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (matches[selectedIndex]) {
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
          <Search className="h-4 w-4 text-[var(--gh-accent)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search repos, local folders, issues, Git-It hits — or type owner/repo to open any public repo…"
            className="flex-1 bg-transparent text-sm text-[var(--gh-text)] placeholder-[var(--gh-subtle)] focus:outline-none"
          />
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
              No local matches. Type <code className="text-[var(--gh-text)]">owner/repo</code> (e.g.{' '}
              <code className="text-[var(--gh-text)]">anomalyco/blood</code>) and press Enter to open any public GitHub repo!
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
        </div>

        <div className="tabular-nums flex items-center justify-between border-t border-[var(--gh-border)] bg-[var(--gh-canvas)] px-4 py-2 text-[11px] text-[var(--gh-subtle)]">
          <span className="flex items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
            Scored by {engineTag} in {elapsedMs.toFixed(2)}ms
          </span>
          <span>↑↓ Navigate · Enter Open · Esc Close</span>
        </div>
      </div>
    </div>
  );
}
