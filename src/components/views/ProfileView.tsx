import { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  ExternalLink,
  FolderGit2,
  GitFork,
  Link2,
  MapPin,
  Star,
  Users,
} from 'lucide-react';
import { api, openExternalUrl } from '../../lib/api';
import type { UserProfileBundle } from '../../types';

interface ProfileViewProps {
  username: string;
  onOpenRepo: (fullName: string) => void;
}

export function ProfileView({ username, onOpenRepo }: ProfileViewProps) {
  const [bundle, setBundle] = useState<UserProfileBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!username) return;
    setLoading(true);
    setError(null);
    api
      .getUserProfile(username)
      .then(setBundle)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }, [username]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-[var(--gh-subtle)]">
        Loading @{username} from GitHub…
      </div>
    );
  }

  if (error || !bundle) {
    return (
      <div className="p-8 text-center text-xs text-red-400">
        Could not load profile for @{username}: {error || 'Unknown error'}
      </div>
    );
  }

  const { profile, repos, events } = bundle;

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-5 overflow-y-auto p-6">
      {/* Identity Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5">
        <div className="flex items-start gap-4">
          {profile.avatar_url && (
            <img
              src={profile.avatar_url}
              alt={profile.login}
              className="h-20 w-20 rounded-full border-2 border-[var(--gh-accent-border)] object-cover"
            />
          )}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-[var(--gh-text)]">
                {profile.name || profile.login}
              </h1>
              <span className="font-mono text-xs text-[var(--gh-muted)]">@{profile.login}</span>
              <span className="rounded-full border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--gh-accent)]">
                {profile.kind || 'User'}
              </span>
            </div>
            {profile.bio && <p className="max-w-2xl text-xs text-[var(--gh-muted)]">{profile.bio}</p>}
            <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] text-[var(--gh-subtle)]">
              {profile.company && (
                <span className="flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5" />
                  {profile.company}
                </span>
              )}
              {profile.location && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {profile.location}
                </span>
              )}
              {profile.blog && (
                <button
                  type="button"
                  onClick={() =>
                    openExternalUrl(
                      profile.blog.startsWith('http') ? profile.blog : `https://${profile.blog}`,
                    )
                  }
                  className="flex items-center gap-1 text-[var(--gh-accent)] hover:underline"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  {profile.blog}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-end gap-2">
          <button
            type="button"
            onClick={() => openExternalUrl(profile.html_url || `https://github.com/${profile.login}`)}
            className="flex items-center gap-1.5 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 text-xs font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
          >
            <ExternalLink className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
            <span>Open on github.com</span>
          </button>
          <div className="tabular-nums flex items-center gap-3 text-xs text-[var(--gh-muted)]">
            <span className="flex items-center gap-1">
              <Users className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <strong className="text-[var(--gh-text)]">{profile.followers.toLocaleString()}</strong> followers
            </span>
            <span>
              <strong className="text-[var(--gh-text)]">{profile.following.toLocaleString()}</strong> following
            </span>
            <span>
              <strong className="text-[var(--gh-text)]">{profile.public_repos.toLocaleString()}</strong> repos
            </span>
          </div>
        </div>
      </div>

      {/* Two-Column Repositories + Recent Activity */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--gh-text)]">
            <FolderGit2 className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>Repositories ({repos.length})</span>
          </div>
          {repos.length === 0 ? (
            <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-8 text-center text-xs text-[var(--gh-subtle)]">
              No public repositories found.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {repos.map((r) => (
                <button
                  key={r.full_name}
                  type="button"
                  onClick={() => onOpenRepo(r.full_name)}
                  className="flex flex-col justify-between rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-3.5 text-left transition hover:border-[var(--gh-accent-border)] hover:bg-[var(--gh-panel)]"
                >
                  <div>
                    <div className="truncate text-xs font-bold text-[var(--gh-text)]">{r.name}</div>
                    {r.description && (
                      <p className="mt-1 line-clamp-2 text-[11px] text-[var(--gh-muted)]">
                        {r.description}
                      </p>
                    )}
                  </div>
                  <div className="tabular-nums mt-3 flex items-center gap-3 text-[10px] text-[var(--gh-subtle)]">
                    {r.language && <span>{r.language}</span>}
                    <span className="flex items-center gap-1 text-amber-300">
                      <Star className="h-3 w-3" />
                      {r.stargazers_count.toLocaleString()}
                    </span>
                    <span className="flex items-center gap-1">
                      <GitFork className="h-3 w-3" />
                      {r.forks_count.toLocaleString()}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3 lg:col-span-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--gh-text)]">
            <Activity className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>Recent Public Activity</span>
          </div>
          <div className="divide-y divide-[var(--gh-border)] rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)]">
            {events.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--gh-subtle)]">
                No recent public activity.
              </div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="p-3 text-xs">
                  <div className="font-medium text-[var(--gh-text)]">{ev.summary}</div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--gh-subtle)]">
                    <button
                      type="button"
                      onClick={() => onOpenRepo(ev.repo_name)}
                      className="font-mono text-[var(--gh-accent)] hover:underline"
                    >
                      {ev.repo_name}
                    </button>
                    <span>{ev.created_at.slice(0, 10)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
