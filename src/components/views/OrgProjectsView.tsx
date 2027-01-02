import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CircleDot,
  ExternalLink,
  FolderGit2,
  GitPullRequest,
  Kanban,
  RefreshCw,
  Star,
  Users,
} from 'lucide-react';
import { api, openExternalUrl } from '../../lib/api';
import type {
  MyOrgsAndProjectsBundle,
  OrgCommandBundle,
  ProjectV2Board,
  ProjectV2Item,
  ProjectV2Summary,
} from '../../types';

export function groupProjectItemsByStatus(
  columns: string[],
  items: ProjectV2Item[],
): Array<{ status: string; items: ProjectV2Item[] }> {
  const ordered = [...columns];
  for (const item of items) {
    const st = item.status || 'No Status';
    if (!ordered.includes(st)) ordered.push(st);
  }
  return ordered.map((status) => ({
    status,
    items: items.filter((it) => (it.status || 'No Status') === status),
  }));
}

interface OrgProjectsViewProps {
  signedIn: boolean;
  onOpenRepo: (fullName: string, section?: 'code' | 'prs' | 'issues') => void;
  onOpenSignIn: () => void;
}

export function OrgProjectsView({
  signedIn,
  onOpenRepo,
  onOpenSignIn,
}: OrgProjectsViewProps) {
  const [bundle, setBundle] = useState<MyOrgsAndProjectsBundle | null>(null);
  const [selectedOrg, setSelectedOrg] = useState<string | null>(null);
  const [orgBundle, setOrgBundle] = useState<OrgCommandBundle | null>(null);
  const [selectedProject, setSelectedProject] = useState<ProjectV2Summary | null>(null);
  const [board, setBoard] = useState<ProjectV2Board | null>(null);
  const [subTab, setSubTab] = useState<'projects' | 'repos' | 'review-load'>('projects');
  const [loading, setLoading] = useState(false);
  const [orgLoading, setOrgLoading] = useState(false);
  const [boardLoading, setBoardLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRoot = async () => {
    if (!signedIn) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.listMyOrgsAndProjects();
      setBundle(res);
      if (res.orgs.length > 0 && !selectedOrg) {
        setSelectedOrg(res.orgs[0].login);
      }
      if (res.viewer_projects.length > 0 && !selectedProject) {
        setSelectedProject(res.viewer_projects[0]);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRoot();
  }, [signedIn]);

  useEffect(() => {
    if (!signedIn || !selectedOrg) return;
    let cancelled = false;
    setOrgLoading(true);
    api
      .getOrgCommandBundle(selectedOrg)
      .then((res) => {
        if (!cancelled) {
          setOrgBundle(res);
          if (!selectedProject && res.projects.length > 0) {
            setSelectedProject(res.projects[0]);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setOrgLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [signedIn, selectedOrg]);

  useEffect(() => {
    if (!signedIn || !selectedProject) {
      setBoard(null);
      return;
    }
    let cancelled = false;
    setBoardLoading(true);
    api
      .getProjectV2Board(
        selectedProject.owner_login,
        selectedProject.owner_kind,
        selectedProject.number,
      )
      .then((res) => {
        if (!cancelled) setBoard(res);
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setBoardLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [signedIn, selectedProject?.id]);

  const allProjects = useMemo(() => {
    const map = new Map<string, ProjectV2Summary>();
    for (const p of bundle?.viewer_projects ?? []) map.set(p.id, p);
    for (const p of orgBundle?.projects ?? []) map.set(p.id, p);
    return Array.from(map.values());
  }, [bundle, orgBundle]);

  const groupedBoard = useMemo(() => {
    if (!board) return [];
    return groupProjectItemsByStatus(board.status_columns, board.items);
  }, [board]);

  const maxLoad = useMemo(
    () => Math.max(1, ...(orgBundle?.review_load.map((r) => r.pending_count) ?? [1])),
    [orgBundle],
  );

  if (!signedIn) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
        <Building2 className="h-10 w-10 text-[var(--gh-accent)]" />
        <h1 className="text-lg font-bold text-[var(--gh-text)]">Org Command View & Projects v2</h1>
        <p className="max-w-md text-xs text-[var(--gh-muted)]">
          Sign in to inspect your GitHub organizations, cross-repo Projects v2 GraphQL boards, and team PR review-load matrix.
        </p>
        <button
          type="button"
          onClick={onOpenSignIn}
          className="rounded-md bg-[var(--gh-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
        >
          Sign In to GitHub
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-6 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-base font-bold text-[var(--gh-text)]">
            <Building2 className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>Org Command View & GitHub Projects v2</span>
          </h1>
          <p className="mt-0.5 text-[var(--gh-muted)]">
            Cross-repo organization dashboard, Projects v2 GraphQL boards, and live team review-load matrix.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {(bundle?.orgs ?? []).length > 0 && (
            <select
              value={selectedOrg ?? ''}
              onChange={(e) => setSelectedOrg(e.target.value || null)}
              className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-surface)] px-3 py-1.5 font-semibold text-[var(--gh-text)]"
            >
              {(bundle?.orgs ?? []).map((o) => (
                <option key={o.login} value={o.login}>
                  org/{o.login}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => void loadRoot()}
            disabled={loading}
            className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-surface)] px-3 py-1.5 font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 border-b border-[var(--gh-border)] pb-2">
        {(
          [
            { id: 'projects', label: `Projects v2 (${allProjects.length})`, icon: Kanban },
            { id: 'repos', label: `Org Repos (${orgBundle?.repos.length ?? 0})`, icon: FolderGit2 },
            {
              id: 'review-load',
              label: `Team Review Load (${orgBundle?.open_prs.length ?? 0} PRs)`,
              icon: Users,
            },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${
                active
                  ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)] ring-1 ring-[var(--gh-accent-border)]'
                  : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-red-300">
          {error}
        </div>
      )}

      {subTab === 'projects' && (
        <div className="space-y-4">
          {allProjects.length === 0 ? (
            <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-8 text-center text-[var(--gh-muted)]">
              {loading
                ? 'Loading GitHub Projects v2 via Blood GraphQL…'
                : 'No Projects v2 found for your account or selected organization (ensure your token has the read:project scope).'}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {allProjects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedProject(p)}
                    className={`rounded-lg border px-3 py-1.5 text-left transition ${
                      selectedProject?.id === p.id
                        ? 'border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] text-[var(--gh-text)]'
                        : 'border-[var(--gh-border)] bg-[var(--gh-surface)] text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
                    }`}
                  >
                    <div className="font-semibold">
                      #{p.number} {p.title}
                    </div>
                    <div className="text-[10px] text-[var(--gh-subtle)]">
                      {p.owner_login} · {p.total_items} items
                    </div>
                  </button>
                ))}
                {selectedProject?.url && (
                  <button
                    type="button"
                    onClick={() => openExternalUrl(selectedProject.url)}
                    className="ml-auto flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-[11px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                  >
                    <span>Open on GitHub</span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                )}
              </div>

              {boardLoading ? (
                <div className="py-10 text-center text-[var(--gh-subtle)]">
                  Loading Project v2 board columns…
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3 lg:grid-cols-4">
                  {groupedBoard.map((col) => (
                    <div
                      key={col.status}
                      className="flex flex-col rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-3"
                    >
                      <div className="mb-2 flex items-center justify-between border-b border-[var(--gh-border)] pb-2">
                        <span className="font-bold text-[var(--gh-text)]">{col.status}</span>
                        <span className="rounded-full bg-[var(--gh-canvas)] px-2 py-0.5 text-[10px] text-[var(--gh-subtle)]">
                          {col.items.length}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {col.items.map((item) => (
                          <div
                            key={item.id}
                            className="rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] p-2.5 hover:border-[var(--gh-accent-border)]"
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <span className="font-semibold text-[var(--gh-text)]">
                                {item.kind === 'PULL_REQUEST' ? (
                                  <GitPullRequest className="mr-1 inline h-3 w-3 text-emerald-400" />
                                ) : (
                                  <CircleDot className="mr-1 inline h-3 w-3 text-[var(--gh-accent)]" />
                                )}
                                {item.title}
                              </span>
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px] text-[var(--gh-subtle)]">
                              {item.repo_full_name ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenRepo(
                                      item.repo_full_name,
                                      item.kind === 'PULL_REQUEST' ? 'prs' : 'issues',
                                    )
                                  }
                                  className="font-mono hover:text-[var(--gh-accent)]"
                                >
                                  {item.repo_full_name}
                                  {item.number ? `#${item.number}` : ''}
                                </button>
                              ) : (
                                <span>Draft</span>
                              )}
                              {item.assignees.length > 0 && (
                                <span>@{item.assignees.join(', @')}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {subTab === 'repos' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {orgLoading ? (
            <div className="col-span-full py-10 text-center text-[var(--gh-subtle)]">
              Loading organization repositories…
            </div>
          ) : (orgBundle?.repos ?? []).length === 0 ? (
            <div className="col-span-full rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-8 text-center text-[var(--gh-muted)]">
              No organization repositories found.
            </div>
          ) : (
            (orgBundle?.repos ?? []).map((repo) => (
              <button
                key={repo.id}
                type="button"
                onClick={() => onOpenRepo(repo.full_name, 'code')}
                className="flex flex-col justify-between rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 text-left hover:border-[var(--gh-accent-border)]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-bold text-[var(--gh-text)]">{repo.full_name}</span>
                    <span className="rounded bg-[var(--gh-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--gh-subtle)]">
                      {repo.private ? 'Private' : 'Public'}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] text-[var(--gh-muted)]">
                    {repo.description || 'No description'}
                  </p>
                </div>
                <div className="mt-3 flex items-center gap-3 text-[10px] text-[var(--gh-subtle)]">
                  {repo.language && <span>{repo.language}</span>}
                  <span className="flex items-center gap-1">
                    <Star className="h-3 w-3" /> {repo.stargazers_count}
                  </span>
                  <span>{repo.open_issues_count} open</span>
                </div>
              </button>
            ))
          )}
        </div>
      )}

      {subTab === 'review-load' && (
        <div className="space-y-3">
          {orgLoading ? (
            <div className="py-10 text-center text-[var(--gh-subtle)]">
              Computing team review-load matrix…
            </div>
          ) : (orgBundle?.review_load ?? []).length === 0 ? (
            <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-8 text-center text-[var(--gh-muted)]">
              No open pull requests in {selectedOrg || 'selected organization'}.
            </div>
          ) : (
            (orgBundle?.review_load ?? []).map((entry) => (
              <div
                key={entry.reviewer}
                className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    {entry.avatar_url && (
                      <img
                        src={entry.avatar_url}
                        alt={entry.reviewer}
                        className="h-6 w-6 rounded-full"
                      />
                    )}
                    <span className="font-bold text-[var(--gh-text)]">{entry.reviewer}</span>
                  </div>
                  <span className="rounded-full bg-[var(--gh-accent-subtle)] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[var(--gh-accent)]">
                    {entry.pending_count} open PR{entry.pending_count === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--gh-canvas)]">
                  <div
                    className="h-full bg-[var(--gh-accent)]"
                    style={{ width: `${Math.round((entry.pending_count / maxLoad) * 100)}%` }}
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {entry.prs.slice(0, 6).map((pr) => (
                    <button
                      key={`${pr.repo_full_name}#${pr.number}`}
                      type="button"
                      onClick={() => onOpenRepo(pr.repo_full_name, 'prs')}
                      className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[10px] text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
                    >
                      <span className="font-mono text-[var(--gh-accent)]">#{pr.number}</span>{' '}
                      {pr.title}
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
