import {
  Bookmark,
  Columns2,
  ExternalLink,
  Moon,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Sun,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import pkg from '../../../package.json';
import type { AccountPublic, WorkspaceTab } from '../../types';
import { openExternalUrl } from '../../lib/api';

interface HeaderBarProps {
  appVersion?: string;
  breadcrumbs: string[];
  activeRepoFullName: string | null;
  isActiveRepoBookmarked: boolean;
  tabs: WorkspaceTab[];
  activeTabId: string;
  splitTabId: string | null;
  accounts: AccountPublic[];
  theme: 'dark' | 'light' | 'system';
  refreshing: boolean;
  bloodMs: number;
  onOpenSettings?: () => void;
  onOpenCommandPalette: () => void;
  onOpenNewModal: () => void;
  onToggleGitItBookmark: () => void;
  onRefreshAll: () => void;
  onToggleTheme: () => void;
  onOpenAuthModal: () => void;
  onSelectTab: (tabId: string) => void;
  onToggleSplitTab: (tabId: string) => void;
  onTogglePinTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onStartTabDrag: (tabId: string, title: string, startX: number, startY: number) => void;
}

export function HeaderBar({
  appVersion,
  breadcrumbs,
  activeRepoFullName,
  isActiveRepoBookmarked,
  tabs,
  activeTabId,
  splitTabId,
  accounts,
  theme,
  refreshing,
  bloodMs,
  onOpenSettings,
  onOpenCommandPalette,
  onOpenNewModal,
  onToggleGitItBookmark,
  onRefreshAll,
  onToggleTheme,
  onOpenAuthModal,
  onSelectTab,
  onToggleSplitTab,
  onTogglePinTab,
  onCloseTab,
  onStartTabDrag,
}: HeaderBarProps) {
  const activeAcc = accounts.find((a) => a.active) ?? null;

  return (
    <header className="shrink-0 select-none border-b border-[var(--gh-border)] bg-[var(--gh-surface)]">
      {/* Row 1: Main Command Bar */}
      <div className="flex h-12 items-center justify-between gap-3 px-4">
        {/* Left: Breadcrumbs */}
        <div className="flex min-w-0 items-center gap-1.5 text-xs">
          <span className="font-bold tracking-tight text-[var(--gh-accent)]">GITHELM</span>
          <button
            type="button"
            onClick={onOpenSettings}
            title={`GitHelm v${appVersion || pkg.version} — click for release notes & updates`}
            className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--gh-muted)] transition hover:border-[var(--gh-accent-border)] hover:text-[var(--gh-text)]"
          >
            v{appVersion || pkg.version}
          </button>
          {breadcrumbs.map((crumb, idx) => (
            <span key={`${crumb}-${idx}`} className="flex min-w-0 items-center gap-1.5">
              <span className="text-[var(--gh-subtle)]">/</span>
              <span
                className={`truncate ${
                  idx === breadcrumbs.length - 1
                    ? 'font-semibold text-[var(--gh-text)]'
                    : 'text-[var(--gh-muted)]'
                }`}
              >
                {crumb}
              </span>
            </span>
          ))}
          {activeRepoFullName && (
            <button
              type="button"
              onClick={() => openExternalUrl(`https://github.com/${activeRepoFullName}`)}
              title="Open current repository on github.com"
              aria-label="Open on github.com"
              className="ml-1 rounded p-1 text-[var(--gh-subtle)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Center: Blood-Powered Search / Jump Anywhere Bar */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Search or jump anywhere (Ctrl+K)"
          className="flex h-8 w-full max-w-md items-center justify-between rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 text-xs text-[var(--gh-muted)] transition hover:border-[var(--gh-accent-border)] hover:text-[var(--gh-text)]"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
            <span className="truncate">Jump to any repo, local folder, issue, PR, or Git-It hit…</span>
          </span>
          <span className="ml-2 flex shrink-0 items-center gap-1.5">
            {bloodMs > 0 && (
              <span className="tabular-nums hidden text-[10px] text-[var(--gh-subtle)] sm:inline">
                {bloodMs.toFixed(1)}ms
              </span>
            )}
            <kbd className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--gh-muted)]">
              Ctrl+K
            </kbd>
          </span>
        </button>

        {/* Right: Quick Actions + Git-It Toggle + Account Switcher */}
        <div className="flex shrink-0 items-center gap-1.5">
          {activeRepoFullName && (
            <button
              type="button"
              onClick={onToggleGitItBookmark}
              className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition ${
                isActiveRepoBookmarked
                  ? 'border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)]'
                  : 'border-[var(--gh-border)] bg-[var(--gh-panel)] text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]'
              }`}
              title={
                isActiveRepoBookmarked
                  ? 'Saved in your Git-It bookmarks (click to edit or view)'
                  : 'Save this repository to your Git-It hits.json'
              }
            >
              <Bookmark className="h-3.5 w-3.5" fill={isActiveRepoBookmarked ? 'currentColor' : 'none'} />
              <span>{isActiveRepoBookmarked ? 'Got It ✓' : 'Git It!'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenNewModal}
            className="flex h-8 items-center gap-1 rounded-md bg-[var(--gh-accent)] px-2.5 text-xs font-semibold text-white transition hover:bg-[var(--gh-accent-hover)]"
            title="Create Repo, Issue, Gist, or Clone to PC"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">New</span>
          </button>

          <button
            type="button"
            onClick={onRefreshAll}
            disabled={refreshing}
            aria-label="Sync and refresh data"
            title="Refresh dashboard & sync caches"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] text-[var(--gh-muted)] hover:text-[var(--gh-text)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-[var(--gh-accent)]' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle dark or light theme"
            title={`Theme: ${theme} (click to switch)`}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
          >
            {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onOpenAuthModal}
            className="flex h-8 items-center gap-2 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 text-xs font-medium text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
            title={activeAcc ? `Signed in as @${activeAcc.login} (click to switch accounts)` : 'Public mode — click to sign in'}
          >
            {activeAcc ? (
              <>
                {activeAcc.avatar_url ? (
                  <img
                    src={activeAcc.avatar_url}
                    alt={activeAcc.login}
                    className="h-4 w-4 rounded-full"
                  />
                ) : (
                  <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                )}
                <span className="max-w-28 truncate">{activeAcc.login}</span>
              </>
            ) : (
              <>
                <UserPlus className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                <span>Sign In</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Row 2: Pinned Workspace Tabs + Zero-Tab Split-View Controls */}
      <div
        role="tablist"
        aria-label="Workspace tabs"
        className="flex h-8 items-center gap-1 overflow-x-auto border-t border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3"
      >
        {tabs.map((tab) => {
          const isPrimary = tab.id === activeTabId;
          const isSplit = tab.id === splitTabId;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isPrimary}
              onPointerDown={(e) => {
                if (e.button !== 0 || isPrimary) return;
                onStartTabDrag(tab.id, tab.title, e.clientX, e.clientY);
              }}
              title={
                isPrimary
                  ? tab.title
                  : 'Click to focus, or drag down into the window to open Split View'
              }
              className={`group flex h-6 max-w-56 shrink-0 items-center gap-1.5 rounded px-2 text-[11px] transition ${
                !isPrimary ? 'cursor-grab active:cursor-grabbing' : ''
              } ${
                isPrimary
                  ? 'bg-[var(--gh-accent-subtle)] font-semibold text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                  : isSplit
                    ? 'bg-[var(--gh-panel)] font-medium text-[var(--gh-text)] ring-1 ring-[var(--gh-border)]'
                    : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className="truncate text-left"
                title={tab.title}
              >
                {tab.title}
              </button>

              {isSplit && (
                <span className="rounded bg-[var(--gh-accent)] px-1 text-[9px] font-bold uppercase text-white">
                  Split
                </span>
              )}

              <button
                type="button"
                onClick={() => onTogglePinTab(tab.id)}
                title={tab.pinned ? 'Unpin tab' : 'Pin tab'}
                aria-label={tab.pinned ? 'Unpin tab' : 'Pin tab'}
                className={`rounded p-0.5 ${
                  tab.pinned
                    ? 'text-[var(--gh-accent)]'
                    : 'opacity-0 group-hover:opacity-100 text-[var(--gh-subtle)] hover:text-[var(--gh-text)]'
                }`}
              >
                <Pin className="h-2.5 w-2.5" />
              </button>

              {!isPrimary && (
                <button
                  type="button"
                  onClick={() => onToggleSplitTab(tab.id)}
                  title={isSplit ? 'Close split view' : 'Open side-by-side in Split View'}
                  aria-label="Toggle split view"
                  className={`rounded p-0.5 ${
                    isSplit
                      ? 'text-[var(--gh-accent)]'
                      : 'opacity-0 group-hover:opacity-100 text-[var(--gh-subtle)] hover:text-[var(--gh-text)]'
                  }`}
                >
                  <Columns2 className="h-3 w-3" />
                </button>
              )}

              {tabs.length > 1 && !tab.pinned && (
                <button
                  type="button"
                  onClick={() => onCloseTab(tab.id)}
                  title="Close tab"
                  aria-label={`Close ${tab.title}`}
                  className="rounded p-0.5 text-[var(--gh-subtle)] opacity-0 hover:text-[var(--gh-text)] group-hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </header>
  );
}
