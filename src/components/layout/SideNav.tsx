import React from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Bookmark,
  Building2,
  CircleDot,
  Code2,
  Compass,
  FileCode2,
  FolderGit2,
  GitPullRequest,
  HardDrive,
  Home,
  Inbox,
  Kanban,
  KeyRound,
  LayoutPanelLeft,
  MessagesSquare,
  Package,
  Settings,
  ShieldAlert,
  Sliders,
} from 'lucide-react';
import type { GlobalRoom, RepoSection } from '../../types';

interface SideNavProps {
  activeRoom: GlobalRoom;
  isRepoView: boolean;
  activeRepoName: string | null;
  activeRepoSection: RepoSection;
  repoSidebarCollapsed: boolean;
  unreadInboxCount: number;
  dirtyLocalCount: number;
  gitItCount: number;
  hasLocalCloneForActiveRepo: boolean;
  onSelectRoom: (room: GlobalRoom) => void;
  onSelectRepoSection: (section: RepoSection) => void;
  onToggleRepoSidebar: () => void;
}

const GLOBAL_ITEMS: Array<{ id: GlobalRoom; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'home', label: 'Morning Briefing', icon: Home },
  { id: 'inbox', label: 'Smart Inbox', icon: Inbox },
  { id: 'repos', label: 'Cloud Repos', icon: FolderGit2 },
  { id: 'org', label: 'Orgs & Projects', icon: Building2 },
  { id: 'local', label: 'Local Workshop', icon: HardDrive },
  { id: 'git-it', label: 'Git-It Hits', icon: Bookmark },
  { id: 'prs', label: 'Pull Requests', icon: GitPullRequest },
  { id: 'issues', label: 'Issues', icon: CircleDot },
  { id: 'gists', label: 'Gists', icon: FileCode2 },
  { id: 'explore', label: 'Explore & Trending', icon: Compass },
];

const REPO_SECTIONS: Array<{
  id: RepoSection;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'code', label: 'Overview & Code', hint: 'Files, README & Cloud Edit', icon: Code2 },
  { id: 'local-changes', label: 'Local on This PC', hint: 'Snapshots & Sync', icon: HardDrive },
  { id: 'issues', label: 'Issues', hint: 'Bugs & Ideas', icon: CircleDot },
  { id: 'prs', label: 'Pull Requests', hint: 'Side-by-Side Diffs', icon: GitPullRequest },
  { id: 'discussions', label: 'Discussions', hint: 'Q&A & Community', icon: MessagesSquare },
  { id: 'wiki', label: 'Wiki Docs', hint: 'Repo Knowledge Base', icon: BookOpen },
  { id: 'insights', label: 'Insights & Pulse', hint: 'Languages & Contributors', icon: BarChart3 },
  { id: 'checks', label: 'Checks Tracker', hint: 'Automated Runs', icon: Activity },
  { id: 'security', label: 'Security', hint: 'Dependabot, Secrets & Code', icon: ShieldAlert },
  { id: 'secrets', label: 'Secrets & Vars', hint: 'Actions Encrypted Keys', icon: KeyRound },
  { id: 'kanban', label: 'Kanban Board', hint: 'Visual Progress', icon: Kanban },
  { id: 'releases', label: 'Releases', hint: 'Downloads & Tags', icon: Package },
  { id: 'controls', label: 'Repo Controls', hint: 'Visibility, Fork, Rename', icon: Sliders },
];

export function SideNav({
  activeRoom,
  isRepoView,
  activeRepoName,
  activeRepoSection,
  repoSidebarCollapsed,
  unreadInboxCount,
  dirtyLocalCount,
  gitItCount,
  hasLocalCloneForActiveRepo,
  onSelectRoom,
  onSelectRepoSection,
  onToggleRepoSidebar,
}: SideNavProps) {
  return (
    <aside
      aria-label="Primary navigation"
      className="flex h-full shrink-0 select-none border-r border-[var(--gh-border)] bg-[var(--gh-surface)]"
    >
      {/* Tier 1: Permanent Far-Left Global Icon Rail */}
      <div className="flex w-14 flex-col items-center justify-between border-r border-[var(--gh-border)] py-3">
        <div className="flex flex-col items-center gap-1.5">
          {/* Crimson Helm Emblem */}
          <button
            type="button"
            onClick={() => onSelectRoom('home')}
            title="GitHelm — Morning Briefing"
            aria-label="GitHelm Home"
            className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)] transition hover:scale-105"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.1">
              <circle cx="12" cy="12" r="6" />
              <circle cx="12" cy="12" r="1.8" fill="currentColor" />
              <path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M19.1 4.9l-2.8 2.8M7.7 16.3l-2.8 2.8" />
            </svg>
          </button>

          {GLOBAL_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = !isRepoView && activeRoom === item.id;
            const badge =
              item.id === 'inbox'
                ? unreadInboxCount
                : item.id === 'local'
                  ? dirtyLocalCount
                  : item.id === 'git-it'
                    ? gitItCount
                    : 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectRoom(item.id)}
                title={item.label}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-9 w-9 items-center justify-center rounded-lg transition ${
                  active
                    ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)] ring-1 ring-[var(--gh-accent-border)]'
                    : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" />
                {badge > 0 && (
                  <span className="tabular-nums absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--gh-accent)] px-1 text-[10px] font-bold text-white">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-1.5">
          {isRepoView && (
            <button
              type="button"
              onClick={onToggleRepoSidebar}
              title={repoSidebarCollapsed ? 'Expand repository rail' : 'Collapse repository rail'}
              aria-label="Toggle repository sidebar"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]"
            >
              <LayoutPanelLeft className="h-[18px] w-[18px]" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectRoom('settings')}
            title="Settings & AI Subscriptions"
            aria-label="Settings"
            aria-current={!isRepoView && activeRoom === 'settings' ? 'page' : undefined}
            className={`flex h-9 w-9 items-center justify-center rounded-lg transition ${
              !isRepoView && activeRoom === 'settings'
                ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)] ring-1 ring-[var(--gh-accent-border)]'
                : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
            }`}
          >
            <Settings className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>

      {/* Tier 2: Collapsible Contextual Repository Sidebar */}
      {isRepoView && activeRepoName && !repoSidebarCollapsed && (
        <div className="flex w-56 flex-col justify-between py-3 px-2.5">
          <div>
            <div className="mb-3 px-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--gh-subtle)]">
                Active Repository
              </div>
              <div className="mt-0.5 truncate text-sm font-semibold text-[var(--gh-text)]" title={activeRepoName}>
                {activeRepoName}
              </div>
            </div>

            <nav aria-label="Repository sections" className="space-y-0.5">
              {REPO_SECTIONS.map((sec) => {
                const Icon = sec.icon;
                const active = activeRepoSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => onSelectRepoSection(sec.id)}
                    className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs transition ${
                      active
                        ? 'bg-[var(--gh-accent-subtle)] font-semibold text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                        : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${active ? 'text-[var(--gh-accent)]' : 'text-[var(--gh-subtle)]'}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate">{sec.label}</span>
                        {sec.id === 'local-changes' && hasLocalCloneForActiveRepo && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="Cloned on this PC" />
                        )}
                      </div>
                      <div className="truncate text-[10px] text-[var(--gh-subtle)]">{sec.hint}</div>
                    </div>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] p-2.5 text-[11px] text-[var(--gh-muted)]">
            <div className="font-medium text-[var(--gh-text)]">Tip: Zero-Tab Split View</div>
            <p className="mt-0.5 leading-snug text-[var(--gh-subtle)]">
              Click the split icon on any header tab to view Code and an Issue or PR side-by-side.
            </p>
          </div>
        </div>
      )}
    </aside>
  );
}
