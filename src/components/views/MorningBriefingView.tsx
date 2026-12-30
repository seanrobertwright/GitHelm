import {
  ArrowDown,
  ArrowUp,
  BellRing,
  Bookmark,
  Eye,
  EyeOff,
  Flame,
  GitBranch,
  HardDrive,
  Maximize2,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import type {
  AccountPublic,
  BriefingWidgetConfig,
  BriefingWidgetId,
  GitItHit,
  GlobalRoom,
  IssueItem,
  LocalRepoStatus,
  RepoSummary,
} from '../../types';

interface MorningBriefingViewProps {
  activeAccount: AccountPublic | null;
  widgets: BriefingWidgetConfig[];
  editingLayout: boolean;
  localRepos: LocalRepoStatus[];
  attentionItems: IssueItem[];
  gitItHits: GitItHit[];
  trendingRepos: RepoSummary[];
  onToggleEditLayout: () => void;
  onMoveWidget: (id: BriefingWidgetId, dir: -1 | 1) => void;
  onToggleWidgetVisible: (id: BriefingWidgetId) => void;
  onToggleWidgetWide: (id: BriefingWidgetId) => void;
  onOpenRepo: (fullName: string) => void;
  onSelectLocalRepo: (repoPath: string) => void;
  onNavigateRoom: (room: GlobalRoom) => void;
  onOpenSignIn: () => void;
}

export function MorningBriefingView({
  activeAccount,
  widgets,
  editingLayout,
  localRepos,
  attentionItems,
  gitItHits,
  trendingRepos,
  onToggleEditLayout,
  onMoveWidget,
  onToggleWidgetVisible,
  onToggleWidgetWide,
  onOpenRepo,
  onSelectLocalRepo,
  onNavigateRoom,
  onOpenSignIn,
}: MorningBriefingViewProps) {
  const activeLocal = localRepos.filter((r) => r.changed_files.length > 0 || r.ahead > 0);
  const displayLocal = (activeLocal.length > 0 ? activeLocal : localRepos).slice(0, 6);

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      {/* Top Briefing Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-[var(--gh-accent)]" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--gh-accent)]">
              Command Deck Briefing
            </span>
          </div>
          <h1 className="mt-1 text-xl font-bold text-[var(--gh-text)]">
            {activeAccount ? `Welcome back, @${activeAccount.login}` : 'GitHelm Public Command Deck'}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--gh-muted)]">
            {activeAccount
              ? `${localRepos.length} local repositories indexed · ${gitItHits.length} Git-It bookmarks · ${attentionItems.length} open items involving you.`
              : 'Browse any public GitHub repository immediately, or sign in in 1 click to unlock your private repos, inbox & Git-It hits.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!activeAccount && (
            <button
              type="button"
              onClick={onOpenSignIn}
              className="rounded-md bg-[var(--gh-accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
            >
              Connect GitHub Account
            </button>
          )}
          <button
            type="button"
            onClick={onToggleEditLayout}
            className={`flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold transition ${
              editingLayout
                ? 'border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)]'
                : 'border-[var(--gh-border)] bg-[var(--gh-panel)] text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{editingLayout ? 'Done Customizing' : 'Customize Dashboard'}</span>
          </button>
        </div>
      </div>

      {/* Layout Customizer Bar */}
      {editingLayout && (
        <div className="rounded-xl border border-[var(--gh-accent-border)] bg-[var(--gh-surface)] p-4">
          <div className="mb-2 text-xs font-semibold text-[var(--gh-text)]">
            Customize Briefing Cards (show/hide, reorder, or toggle full-width)
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {widgets.map((w, idx) => (
              <div
                key={w.id}
                className="flex items-center justify-between rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-2 text-xs"
              >
                <span className={w.visible ? 'font-semibold text-[var(--gh-text)]' : 'text-[var(--gh-subtle)] line-through'}>
                  {w.title}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onMoveWidget(w.id, -1)}
                    aria-label={`Move ${w.title} earlier`}
                    className="rounded p-1 hover:bg-[var(--gh-surface)] disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === widgets.length - 1}
                    onClick={() => onMoveWidget(w.id, 1)}
                    aria-label={`Move ${w.title} later`}
                    className="rounded p-1 hover:bg-[var(--gh-surface)] disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleWidgetWide(w.id)}
                    title="Toggle half / full width"
                    aria-label={`Resize ${w.title}`}
                    className={`rounded p-1 hover:bg-[var(--gh-surface)] ${w.wide ? 'text-[var(--gh-accent)]' : ''}`}
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleWidgetVisible(w.id)}
                    aria-label={`Toggle ${w.title} visibility`}
                    className="rounded p-1 hover:bg-[var(--gh-surface)]"
                  >
                    {w.visible ? <Eye className="h-3.5 w-3.5 text-emerald-400" /> : <EyeOff className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Customizable Briefing Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {widgets
          .filter((w) => w.visible)
          .map((w) => (
            <section
              key={w.id}
              className={`flex flex-col rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 ${
                w.wide ? 'lg:col-span-2' : ''
              }`}
            >
              {w.id === 'local' && (
                <>
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
                      <HardDrive className="h-4 w-4 text-[var(--gh-accent)]" />
                      <span>Continue Working on This PC</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => onNavigateRoom('local')}
                      className="text-xs font-medium text-[var(--gh-accent)] hover:underline"
                    >
                      All {localRepos.length} local repos →
                    </button>
                  </div>
                  {displayLocal.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[var(--gh-subtle)]">
                      No local Git folders scanned yet. Add your Projects folder in Settings!
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {displayLocal.map((repo) => (
                        <button
                          key={repo.path}
                          type="button"
                          onClick={() => onSelectLocalRepo(repo.path)}
                          className="flex w-full items-center justify-between rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-2.5 text-left text-xs transition hover:border-[var(--gh-accent-border)]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 font-semibold text-[var(--gh-text)]">
                              <span className="truncate">{repo.name}</span>
                              <span className="flex items-center gap-1 rounded bg-[var(--gh-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--gh-muted)]">
                                <GitBranch className="h-2.5 w-2.5 text-[var(--gh-accent)]" />
                                {repo.branch}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-[var(--gh-subtle)]">
                              {repo.last_commit_summary || repo.path}
                            </div>
                          </div>
                          <div className="ml-3 shrink-0 text-right">
                            {repo.changed_files.length > 0 ? (
                              <span className="rounded bg-[var(--gh-accent-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gh-accent)]">
                                {repo.changed_files.length} changed
                              </span>
                            ) : repo.ahead > 0 ? (
                              <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                                {repo.ahead} unpushed
                              </span>
                            ) : (
                              <span className="text-[11px] text-emerald-400">Clean</span>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              {w.id === 'attention' && (
                <>
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
                      <BellRing className="h-4 w-4 text-[var(--gh-accent)]" />
                      <span>Needs Your Attention (Issues & PRs)</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => onNavigateRoom('inbox')}
                      className="text-xs font-medium text-[var(--gh-accent)] hover:underline"
                    >
                      Smart Inbox →
                    </button>
                  </div>
                  {!activeAccount ? (
                    <div className="py-6 text-center text-xs text-[var(--gh-subtle)]">
                      Sign in to see Pull Requests and Issues waiting on you.
                    </div>
                  ) : attentionItems.length === 0 ? (
                    <div className="py-6 text-center text-xs text-[var(--gh-subtle)]">
                      Zero open blockers — your queue is spotless.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {attentionItems.slice(0, 6).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onOpenRepo(item.repo_full_name)}
                          className="flex w-full items-start justify-between gap-2 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-2 text-left text-xs transition hover:border-[var(--gh-accent-border)]"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-[var(--gh-text)]">{item.title}</div>
                            <div className="mt-0.5 text-[11px] text-[var(--gh-subtle)]">
                              {item.repo_full_name} #{item.number} · by @{item.user_login}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                              item.is_pr
                                ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)]'
                                : 'bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {item.is_pr ? 'PR' : 'Issue'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              {w.id === 'hits' && (
                <>
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
                      <Bookmark className="h-4 w-4 text-[var(--gh-accent)]" />
                      <span>Latest Git-It Bookmarks</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => onNavigateRoom('git-it')}
                      className="text-xs font-medium text-[var(--gh-accent)] hover:underline"
                    >
                      Open Git-It Hub →
                    </button>
                  </div>
                  {gitItHits.length === 0 ? (
                    <div className="py-6 text-center text-xs text-[var(--gh-subtle)]">
                      Click “Git It!” on any repository (or connect your account) to see your saved hits here.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {gitItHits.slice(0, 6).map((hit) => (
                        <button
                          key={hit.fullName}
                          type="button"
                          onClick={() => onOpenRepo(hit.fullName)}
                          className="flex w-full flex-col rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-2 text-left text-xs transition hover:border-[var(--gh-accent-border)]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-semibold text-[var(--gh-text)]">{hit.fullName}</span>
                            {hit.tags && hit.tags.length > 0 && (
                              <span className="rounded bg-[var(--gh-accent-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--gh-accent)]">
                                #{hit.tags[0]}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 line-clamp-1 text-[11px] text-[var(--gh-muted)]">
                            {hit.note || hit.description || 'No description'}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              {w.id === 'trending' && (
                <>
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
                      <Flame className="h-4 w-4 text-[var(--gh-accent)]" />
                      <span>Breakout Repos on GitHub</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => onNavigateRoom('explore')}
                      className="text-xs font-medium text-[var(--gh-accent)] hover:underline"
                    >
                      Explore more →
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {trendingRepos.slice(0, 6).map((repo) => (
                      <button
                        key={repo.full_name}
                        type="button"
                        onClick={() => onOpenRepo(repo.full_name)}
                        className="flex flex-col justify-between rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] p-3 text-left text-xs transition hover:border-[var(--gh-accent-border)]"
                      >
                        <div>
                          <div className="truncate font-semibold text-[var(--gh-text)]">{repo.full_name}</div>
                          <p className="mt-1 line-clamp-2 text-[11px] text-[var(--gh-muted)]">
                            {repo.description || 'No description provided'}
                          </p>
                        </div>
                        <div className="tabular-nums mt-2 flex items-center justify-between text-[11px] text-[var(--gh-subtle)]">
                          <span>{repo.language || 'Code'}</span>
                          <span className="flex items-center gap-1 text-amber-400">
                            <Star className="h-3 w-3" fill="currentColor" />
                            {repo.stargazers_count.toLocaleString()}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </section>
          ))}
      </div>
    </div>
  );
}
