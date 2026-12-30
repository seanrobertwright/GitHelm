import React, { useState } from 'react';
import {
  Bookmark,
  CircleDot,
  Compass,
  ExternalLink,
  FileCode2,
  FolderGit2,
  GitFork,
  GitPullRequest,
  Globe,
  Lock,
  Plus,
  Search,
  Star,
} from 'lucide-react';
import { api, openExternalUrl } from '../../lib/api';
import type { GistItem, GitItHit, IssueItem, RepoSummary } from '../../types';

export function CloudReposGridView({
  repos,
  signedIn,
  gitItHits,
  onOpenRepo,
  onQuickGitIt,
  onOpenSignIn,
}: {
  repos: RepoSummary[];
  signedIn: boolean;
  gitItHits: GitItHit[];
  onOpenRepo: (fullName: string) => void;
  onQuickGitIt: (repo: RepoSummary) => void;
  onOpenSignIn: () => void;
}) {
  const [filter, setFilter] = useState('');
  const [vis, setVis] = useState<'all' | 'private' | 'public'>('all');
  const hitSet = new Set(gitItHits.map((h) => h.fullName.toLowerCase()));

  const shown = repos
    .filter((r) => (vis === 'all' ? true : vis === 'private' ? r.private : !r.private))
    .filter(
      (r) =>
        !filter.trim() ||
        r.full_name.toLowerCase().includes(filter.toLowerCase()) ||
        (r.description || '').toLowerCase().includes(filter.toLowerCase()),
    );

  if (!signedIn) {
    return (
      <div className="mx-auto max-w-2xl p-10 text-center">
        <FolderGit2 className="mx-auto h-10 w-10 text-[var(--gh-accent)]" />
        <h1 className="mt-3 text-lg font-bold text-[var(--gh-text)]">Your Cloud Repositories</h1>
        <p className="mt-1 text-xs text-[var(--gh-muted)]">
          Sign in to see all your personal, private, and organization repositories — or jump to Explore to browse public repos right now.
        </p>
        <button
          type="button"
          onClick={onOpenSignIn}
          className="mt-4 rounded-md bg-[var(--gh-accent)] px-4 py-2 text-xs font-semibold text-white"
        >
          Connect GitHub Account
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs">
          {(['all', 'private', 'public'] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVis(v)}
              className={`rounded-md px-3 py-1.5 font-semibold capitalize ${
                vis === v
                  ? 'bg-[var(--gh-accent)] text-white'
                  : 'bg-[var(--gh-panel)] text-[var(--gh-muted)]'
              }`}
            >
              {v}
            </button>
          ))}
        </div>

        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter your repositories…"
          className="w-64 rounded-md border border-[var(--gh-border)] bg-[var(--gh-surface)] px-3 py-1.5 text-xs text-[var(--gh-text)]"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {shown.map((repo) => {
          const got = hitSet.has(repo.full_name.toLowerCase());
          return (
            <div
              key={repo.full_name}
              className="flex flex-col justify-between rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 text-xs transition hover:border-[var(--gh-accent-border)]"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenRepo(repo.full_name)}
                    className="truncate text-left text-sm font-bold text-[var(--gh-text)] hover:text-[var(--gh-accent)]"
                  >
                    {repo.full_name}
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickGitIt(repo)}
                    title={got ? 'Saved in Git-It' : 'Save to Git-It'}
                    className={`rounded p-1 ${got ? 'text-[var(--gh-accent)]' : 'text-[var(--gh-subtle)] hover:text-[var(--gh-text)]'}`}
                  >
                    <Bookmark className="h-3.5 w-3.5" fill={got ? 'currentColor' : 'none'} />
                  </button>
                </div>
                <p className="mt-1 line-clamp-2 text-[var(--gh-muted)]">
                  {repo.description || 'No description'}
                </p>
              </div>

              <div className="tabular-nums mt-3 flex items-center justify-between text-[11px] text-[var(--gh-subtle)]">
                <span className="flex items-center gap-1.5">
                  {repo.private ? <Lock className="h-3 w-3 text-amber-400" /> : <Globe className="h-3 w-3 text-emerald-400" />}
                  <span>{repo.language || 'Repo'}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="flex items-center gap-1">
                    <Star className="h-3 w-3 text-amber-400" />
                    {repo.stargazers_count}
                  </span>
                  <span className="flex items-center gap-1">
                    <GitFork className="h-3 w-3" />
                    {repo.forks_count}
                  </span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function GlobalWorkQueueView({
  mode,
  items,
  signedIn,
  onOpenRepo,
  onOpenSignIn,
}: {
  mode: 'prs' | 'issues';
  items: IssueItem[];
  signedIn: boolean;
  onOpenRepo: (fullName: string) => void;
  onOpenSignIn: () => void;
}) {
  const filtered = items.filter((i) => (mode === 'prs' ? i.is_pr : !i.is_pr));

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-6">
      <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5">
        <h1 className="flex items-center gap-2 text-lg font-bold text-[var(--gh-text)]">
          {mode === 'prs' ? (
            <GitPullRequest className="h-5 w-5 text-[var(--gh-accent)]" />
          ) : (
            <CircleDot className="h-5 w-5 text-emerald-400" />
          )}
          <span>{mode === 'prs' ? 'Active Pull Requests Involving You' : 'Active Issues Involving You'}</span>
        </h1>
      </div>

      {!signedIn ? (
        <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-10 text-center text-xs">
          <p className="text-[var(--gh-muted)]">Sign in to view all {mode === 'prs' ? 'Pull Requests' : 'Issues'} across your account.</p>
          <button
            type="button"
            onClick={onOpenSignIn}
            className="mt-3 rounded-md bg-[var(--gh-accent)] px-4 py-2 font-semibold text-white"
          >
            Sign In
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-10 text-center text-xs text-[var(--gh-subtle)]">
          Nothing open right now.
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onOpenRepo(item.repo_full_name)}
              className="flex w-full items-center justify-between rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] px-4 py-3 text-left text-xs transition hover:border-[var(--gh-accent-border)]"
            >
              <div>
                <div className="font-bold text-[var(--gh-text)]">{item.title}</div>
                <div className="mt-0.5 text-[11px] text-[var(--gh-subtle)]">
                  {item.repo_full_name} #{item.number} · opened by @{item.user_login}
                </div>
              </div>
              <span className="rounded bg-[var(--gh-panel)] px-2 py-1 text-[11px] text-[var(--gh-muted)]">
                {item.comments_count} comments
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ExplorePublicView({
  trending,
  gitItHits,
  onOpenRepo,
  onQuickGitIt,
}: {
  trending: RepoSummary[];
  gitItHits: GitItHit[];
  onOpenRepo: (fullName: string) => void;
  onQuickGitIt: (repo: RepoSummary) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<RepoSummary[] | null>(null);
  const [searching, setSearching] = useState(false);
  const hitSet = new Set(gitItHits.map((h) => h.fullName.toLowerCase()));

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) {
      setResults(null);
      return;
    }
    setSearching(true);
    try {
      const found = await api.searchRepos(query.trim());
      setResults(found);
    } finally {
      setSearching(false);
    }
  };

  const shown = results ?? trending;

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-[var(--gh-text)]">
              <Compass className="h-5 w-5 text-[var(--gh-accent)]" />
              <span>Explore All of GitHub (Works Without Login)</span>
            </h1>
            <p className="text-xs text-[var(--gh-muted)]">
              Search millions of public repositories or browse breakout projects from the last 14 days.
            </p>
          </div>

          <form onSubmit={handleSearch} className="flex w-full max-w-md gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--gh-subtle)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search topics, languages, or tools (e.g. tauri, rust, llm)…"
                className="w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] py-2 pl-9 pr-3 text-xs text-[var(--gh-text)]"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="rounded-md bg-[var(--gh-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
            >
              {searching ? 'Searching…' : 'Search'}
            </button>
          </form>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {shown.map((repo) => {
          const got = hitSet.has(repo.full_name.toLowerCase());
          return (
            <div
              key={repo.full_name}
              className="flex flex-col justify-between rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 text-xs transition hover:border-[var(--gh-accent-border)]"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenRepo(repo.full_name)}
                    className="truncate text-left text-sm font-bold text-[var(--gh-text)] hover:text-[var(--gh-accent)]"
                  >
                    {repo.full_name}
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickGitIt(repo)}
                    className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${
                      got
                        ? 'border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)]'
                        : 'border-[var(--gh-border)] bg-[var(--gh-panel)] text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
                    }`}
                  >
                    <Bookmark className="h-3 w-3" fill={got ? 'currentColor' : 'none'} />
                    <span>{got ? 'Got It' : 'Git It!'}</span>
                  </button>
                </div>
                <p className="mt-1.5 line-clamp-3 text-[var(--gh-muted)]">
                  {repo.description || 'No description'}
                </p>
              </div>

              <div className="tabular-nums mt-3 flex items-center justify-between text-[11px] text-[var(--gh-subtle)]">
                <span>{repo.language || 'Code'}</span>
                <span className="flex items-center gap-1 text-amber-400">
                  <Star className="h-3.5 w-3.5" fill="currentColor" />
                  {repo.stargazers_count.toLocaleString()}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function GistsView({
  gists,
  signedIn,
  onOpenNewGist,
  onOpenSignIn,
}: {
  gists: GistItem[];
  signedIn: boolean;
  onOpenNewGist: () => void;
  onOpenSignIn: () => void;
}) {
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-6">
      <div className="flex items-center justify-between rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-[var(--gh-text)]">
            <FileCode2 className="h-5 w-5 text-[var(--gh-accent)]" />
            <span>Gists & Code Snippets</span>
          </h1>
          <p className="text-xs text-[var(--gh-muted)]">Quick cloud notes and sharable code snippets.</p>
        </div>
        {signedIn ? (
          <button
            type="button"
            onClick={onOpenNewGist}
            className="flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-3.5 py-2 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Gist</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenSignIn}
            className="rounded-md bg-[var(--gh-accent)] px-3.5 py-2 text-xs font-semibold text-white"
          >
            Sign In
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {gists.map((g) => (
          <div
            key={g.id}
            className="flex items-center justify-between rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 text-xs"
          >
            <div className="min-w-0">
              <div className="truncate font-mono font-bold text-[var(--gh-text)]">
                {g.files.join(', ') || g.id}
              </div>
              <div className="mt-0.5 truncate text-[var(--gh-muted)]">
                {g.description || (g.public ? 'Public Gist' : 'Secret Gist')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => openExternalUrl(g.html_url)}
              className="rounded p-1.5 text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]"
            >
              <ExternalLink className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
