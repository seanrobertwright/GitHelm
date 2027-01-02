import { useCallback, useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { api, isTauriRuntime } from './lib/api';
import type {
  AccountPublic,
  AiProviderStatus,
  AppSettings,
  BriefingWidgetConfig,
  BriefingWidgetId,
  EngineTelemetry,
  GistItem,
  GitItHit,
  GlobalRoom,
  IssueItem,
  LocalAuthDetection,
  LocalRepoStatus,
  NotificationItem,
  RepoSection,
  RepoSummary,
  UpdateCheckResult,
  WorkspaceTab,
} from './types';
import { SideNav } from './components/layout/SideNav';
import { HeaderBar } from './components/layout/HeaderBar';
import { FooterTelemetry } from './components/layout/FooterTelemetry';
import { CommandPalette } from './components/modals/CommandPalette';
import { AuthModal } from './components/modals/AuthModal';
import { NewActionModal } from './components/modals/NewActionModal';
import { ShortcutsModal, resolveNavigationChord } from './components/modals/ShortcutsModal';
import { MorningBriefingView } from './components/views/MorningBriefingView';
import { LocalWorkshopView } from './components/views/LocalWorkshopView';
import { GitItHitsView } from './components/views/GitItHitsView';
import { SmartInboxView } from './components/views/SmartInboxView';
import { RepoWorkspaceView } from './components/views/RepoWorkspaceView';
import { ProfileView } from './components/views/ProfileView';
import {
  CloudReposGridView,
  ExplorePublicView,
  GistsView,
  GlobalWorkQueueView,
} from './components/views/DirectoryViews';
import { SettingsView } from './components/views/SettingsView';
import { OrgProjectsView } from './components/views/OrgProjectsView';

const DEFAULT_WIDGETS: BriefingWidgetConfig[] = [
  { id: 'local', title: 'Continue Local Work', visible: true },
  { id: 'attention', title: 'Needs Your Attention', visible: true },
  { id: 'hits', title: 'Latest Git-It Bookmarks', visible: true },
  { id: 'trending', title: 'Breakout Repos Today', visible: true },
];

function loadSavedWidgets(): BriefingWidgetConfig[] {
  try {
    const raw = localStorage.getItem('githelm.widgets.v1');
    if (raw) {
      const parsed = JSON.parse(raw) as BriefingWidgetConfig[];
      if (Array.isArray(parsed) && parsed.length === DEFAULT_WIDGETS.length) return parsed;
    }
  } catch {
    // fallback
  }
  return DEFAULT_WIDGETS;
}

export function toggleSplitSelection(
  currentSplitId: string | null,
  targetTabId: string,
  activeTabId: string,
): string | null {
  if (targetTabId === activeTabId) return null;
  return currentSplitId === targetTabId ? null : targetTabId;
}

export default function App() {
  const [accounts, setAccounts] = useState<AccountPublic[]>([]);
  const [localAuth, setLocalAuth] = useState<LocalAuthDetection>({
    gh_cli_available: false,
    gh_cli_login: null,
    git_it_available: false,
    git_it_owner: null,
    git_it_repo: null,
  });
  const [settings, setSettings] = useState<AppSettings>({
    workspace_roots: [],
    git_it_owner: '',
    git_it_repo: 'my-hits',
    oauth_client_id: '178c6fc778ccc68e1d6a',
    preferred_ai_provider: 'auto',
    ai_api_key: '',
    theme: 'dark',
  });
  const [aiProviders, setAiProviders] = useState<AiProviderStatus[]>([]);
  const [telemetry, setTelemetry] = useState<EngineTelemetry>({
    blood_available: true,
    blood_version: 'Blood 0.0.29',
    last_search_ms: 0,
    last_scan_ms: 0,
    offline_cache_entries: 0,
    offline_last_synced: null,
    rate_limit: { limit: 60, remaining: 60, reset_epoch: 0 },
    active_ai_provider: 'Auto',
  });

  // Workspace tabs + Zero-Tab Split View
  const [tabs, setTabs] = useState<WorkspaceTab[]>([
    { id: 'room:home', title: 'Morning Briefing', kind: 'room', room: 'home', pinned: true },
  ]);
  const [activeTabId, setActiveTabId] = useState('room:home');
  const [splitTabId, setSplitTabId] = useState<string | null>(null);
  const [repoSidebarCollapsed, setRepoSidebarCollapsed] = useState(false);

  // Dashboard customization
  const [widgets, setWidgets] = useState<BriefingWidgetConfig[]>(loadSavedWidgets);
  const [editingWidgets, setEditingWidgets] = useState(false);

  // Live Data
  const [myRepos, setMyRepos] = useState<RepoSummary[]>([]);
  const [trendingRepos, setTrendingRepos] = useState<RepoSummary[]>([]);
  const [localRepos, setLocalRepos] = useState<LocalRepoStatus[]>([]);
  const [selectedLocalPath, setSelectedLocalPath] = useState<string | null>(null);
  const [gitItHits, setGitItHits] = useState<GitItHit[]>([]);
  const [attentionItems, setAttentionItems] = useState<IssueItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [gists, setGists] = useState<GistItem[]>([]);

  // Modals & UI flags
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [dragTab, setDragTab] = useState<{
    id: string;
    title: string;
    startX: number;
    startY: number;
    x: number;
    y: number;
    active: boolean;
    overSplit: boolean;
  } | null>(null);
  const mainAreaRef = useRef<HTMLElement>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingLocal, setSyncingLocal] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const chordPrefixAtRef = useRef<number>(0);

  const activeAccount = accounts.find((a) => a.active) ?? null;
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const splitTab = splitTabId ? tabs.find((t) => t.id === splitTabId) ?? null : null;

  const applyTheme = useCallback((theme: 'dark' | 'light' | 'system') => {
    const root = document.documentElement;
    const effectiveLight =
      theme === 'light' ||
      (theme === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches);
    root.classList.toggle('light', effectiveLight);
    root.classList.toggle('dark', !effectiveLight);
  }, []);

  const refreshTelemetry = useCallback(async () => {
    const t = await api.getTelemetry();
    setTelemetry(t);
  }, []);

  const refreshLocalRepos = useCallback(async () => {
    const scanned = await api.scanLocalWorkspace();
    setLocalRepos(scanned);
    if (scanned.length > 0 && !selectedLocalPath) {
      setSelectedLocalPath(scanned[0].path);
    }
    await refreshTelemetry();
  }, [selectedLocalPath, refreshTelemetry]);

  const refreshAllData = useCallback(async () => {
    setRefreshing(true);
    try {
      const [trend] = await Promise.allSettled([
        api.getTrendingRepos(),
        refreshLocalRepos(),
      ]);
      if (trend.status === 'fulfilled') setTrendingRepos(trend.value);

      const [reposRes, hitsRes, attRes, notifRes, gistsRes] = await Promise.allSettled([
        api.getMyRepos(),
        api.getGitItHits(),
        api.getAttentionItems(),
        api.getNotifications(),
        api.getGists(),
      ]);
      if (reposRes.status === 'fulfilled') setMyRepos(reposRes.value);
      if (hitsRes.status === 'fulfilled') setGitItHits(hitsRes.value.hits ?? []);
      if (attRes.status === 'fulfilled') setAttentionItems(attRes.value);
      if (notifRes.status === 'fulfilled') {
        setNotifications(notifRes.value);
        for (const n of notifRes.value) seenNotifIdsRef.current.add(n.id);
      }
      if (gistsRes.status === 'fulfilled') setGists(gistsRes.value);
      await refreshTelemetry();
    } finally {
      setRefreshing(false);
    }
  }, [refreshLocalRepos, refreshTelemetry]);

  useEffect(() => {
    api.getBootstrap().then((boot) => {
      setAccounts(boot.accounts);
      setLocalAuth(boot.local_auth);
      setSettings(boot.settings);
      setAiProviders(boot.ai_providers);
      applyTheme(boot.settings.theme);
      refreshAllData();
      if (isTauriRuntime()) {
        api.checkForUpdates().then(setUpdateInfo).catch(() => {});
      }
    });
  }, []);

  // Global Ctrl+K / Cmd+K, G-chords, '?' shortcuts overlay, and System Tray IPC events
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      const now = Date.now();
      if (chordPrefixAtRef.current > 0 && now - chordPrefixAtRef.current < 900) {
        const room = resolveNavigationChord(e.key);
        chordPrefixAtRef.current = 0;
        if (room) {
          e.preventDefault();
          openRoomTab(room);
        }
        return;
      }

      if (e.key.toLowerCase() === 'g') {
        chordPrefixAtRef.current = now;
      }
    };
    window.addEventListener('keydown', onKeyDown);

    let unlistenPalette: (() => void) | null = null;
    let unlistenNav: (() => void) | null = null;
    let unlistenOpenRepo: (() => void) | null = null;
    if (isTauriRuntime()) {
      listen('githelm://open-palette', () => setPaletteOpen(true)).then((fn) => {
        unlistenPalette = fn;
      });
      listen<string>('githelm://navigate', (ev) => {
        openRoomTab(ev.payload as GlobalRoom);
      }).then((fn) => {
        unlistenNav = fn;
      });
      listen<string>('githelm://open-repo', (ev) => {
        if (ev.payload) openRepoTab(ev.payload);
      }).then((fn) => {
        unlistenOpenRepo = fn;
      });
    }

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unlistenPalette?.();
      unlistenNav?.();
      unlistenOpenRepo?.();
    };
  }, []);

  // Subscribe to Blood-driven background notification poller events (replaces 60s React setInterval)
  useEffect(() => {
    if (!activeAccount || !isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    listen<NotificationItem[]>('githelm://notifications-updated', (ev) => {
      if (Array.isArray(ev.payload)) {
        setNotifications(ev.payload);
        for (const item of ev.payload) seenNotifIdsRef.current.add(item.id);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [activeAccount?.login]);

  // Wave 12.1: Subscribe to Blood `pkg/watch` live workspace file-change events
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    listen('githelm://workspace-changed', () => {
      void refreshLocalRepos();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [refreshLocalRepos]);

  // Pointer-based Drag-to-Split (works reliably on Windows WebView2, macOS & Linux)
  useEffect(() => {
    if (!dragTab) return;

    const onMove = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - dragTab.startX, e.clientY - dragTab.startY);
      const isActive = dragTab.active || dist > 8;
      let overSplit = false;
      if (isActive && mainAreaRef.current) {
        const rect = mainAreaRef.current.getBoundingClientRect();
        overSplit =
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom &&
          e.clientX >= rect.left &&
          e.clientX <= rect.right;
      }
      setDragTab((prev) =>
        prev
          ? { ...prev, x: e.clientX, y: e.clientY, active: isActive, overSplit }
          : null,
      );
    };

    const onUp = () => {
      setDragTab((prev) => {
        if (prev && prev.active && prev.overSplit && prev.id !== activeTabId) {
          setSplitTabId(prev.id);
        }
        return null;
      });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragTab?.id, dragTab?.active, activeTabId]);

  const openRoomTab = (room: GlobalRoom) => {
    const id = `room:${room}`;
    const labels: Record<GlobalRoom, string> = {
      home: 'Morning Briefing',
      inbox: 'Smart Inbox',
      repos: 'Cloud Repos',
      org: 'Orgs & Projects',
      local: 'Local Workshop',
      'git-it': 'Git-It Hits',
      prs: 'Pull Requests',
      issues: 'Issues',
      gists: 'Gists',
      explore: 'Explore',
      settings: 'Settings',
    };
    setTabs((prev) =>
      prev.some((t) => t.id === id)
        ? prev
        : [...prev, { id, title: labels[room], kind: 'room', room }],
    );
    setActiveTabId(id);
  };

  const openRepoTab = (fullName: string, section: RepoSection = 'code', initialFilePath?: string) => {
    const clean = fullName.trim();
    if (!clean.includes('/')) return;
    const id = `repo:${clean.toLowerCase()}`;
    setTabs((prev) =>
      prev.some((t) => t.id === id)
        ? prev.map((t) =>
            t.id === id
              ? { ...t, repoSection: section, initialFilePath: initialFilePath ?? t.initialFilePath }
              : t,
          )
        : [
            ...prev,
            {
              id,
              title: clean,
              kind: 'repo',
              repoFullName: clean,
              repoSection: section,
              initialFilePath,
            },
          ],
    );
    setActiveTabId(id);
  };

  const openRepoChecksSplit = (fullName: string, runId?: number, jobId?: number) => {
    const clean = fullName.trim();
    if (!clean.includes('/')) return;
    const id = `repo-checks:${clean.toLowerCase()}`;
    setTabs((prev) =>
      prev.some((t) => t.id === id)
        ? prev.map((t) =>
            t.id === id
              ? { ...t, repoSection: 'checks', initialRunId: runId, initialJobId: jobId }
              : t,
          )
        : [
            ...prev,
            {
              id,
              title: `${clean.split('/')[1]} · CI Logs`,
              kind: 'repo',
              repoFullName: clean,
              repoSection: 'checks',
              initialRunId: runId,
              initialJobId: jobId,
            },
          ],
    );
    if (activeTabId === id) {
      setActiveTabId(id);
    } else {
      setSplitTabId(id);
    }
  };

  const openProfileTab = (username: string) => {
    const clean = username.trim().replace(/^@/, '');
    if (!clean) return;
    const id = `profile:${clean.toLowerCase()}`;
    setTabs((prev) =>
      prev.some((t) => t.id === id)
        ? prev
        : [
            ...prev,
            {
              id,
              title: `@${clean}`,
              kind: 'profile',
              profileUsername: clean,
            },
          ],
    );
    setActiveTabId(id);
  };

  const updateRepoSection = (section: RepoSection) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTab.id ? { ...t, repoSection: section } : t)),
    );
  };

  const persistWidgets = (next: BriefingWidgetConfig[]) => {
    setWidgets(next);
    const serialized = JSON.stringify(next);
    localStorage.setItem('githelm.widgets.v1', serialized);
    if (isTauriRuntime()) {
      void api.saveWidgetLayout(serialized).catch(() => {});
    }
  };

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api
      .getWidgetLayout()
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw) as BriefingWidgetConfig[];
          if (Array.isArray(parsed) && parsed.length === DEFAULT_WIDGETS.length) {
            setWidgets(parsed);
            return;
          }
        }
        const legacy = localStorage.getItem('githelm.widgets.v1');
        if (legacy) {
          void api.saveWidgetLayout(legacy).catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  const handleSaveHit = async (hit: GitItHit) => {
    if (!activeAccount) {
      setAuthModalOpen(true);
      return;
    }
    const doc = await api.saveGitItHit(hit);
    setGitItHits(doc.hits);
  };

  const handleDeleteHit = async (fullName: string) => {
    const doc = await api.deleteGitItHit(fullName);
    setGitItHits(doc.hits);
  };

  const activeRepoFullName = activeTab.kind === 'repo' ? activeTab.repoFullName ?? null : null;
  const isActiveRepoBookmarked = Boolean(
    activeRepoFullName &&
      gitItHits.some((h) => h.fullName.toLowerCase() === activeRepoFullName.toLowerCase()),
  );

  const breadcrumbs =
    activeTab.kind === 'repo' && activeTab.repoFullName
      ? [...activeTab.repoFullName.split('/'), activeTab.repoSection || 'code']
      : [activeTab.title];

  const renderTabContent = (tab: WorkspaceTab) => {
    if (tab.kind === 'profile' && tab.profileUsername) {
      return (
        <ProfileView
          username={tab.profileUsername}
          onOpenRepo={(fn) => openRepoTab(fn)}
        />
      );
    }

    if (tab.kind === 'repo' && tab.repoFullName) {
      return (
        <RepoWorkspaceView
          fullName={tab.repoFullName}
          section={tab.repoSection ?? 'code'}
          initialFilePath={tab.initialFilePath}
          initialRunId={tab.initialRunId}
          initialJobId={tab.initialJobId}
          signedIn={Boolean(activeAccount)}
          activeLogin={activeAccount?.login ?? null}
          localRepos={localRepos}
          onRefreshLocalRepos={refreshLocalRepos}
          onOpenRepo={(fn) => openRepoTab(fn)}
          onOpenProfile={openProfileTab}
          onInspectCheck={(runId, jobId) =>
            openRepoChecksSplit(tab.repoFullName!, runId, jobId)
          }
          onRepoDeleted={(deleted) => {
            setMyRepos((prev) => prev.filter((r) => r.full_name !== deleted));
            setTabs((prev) => prev.filter((t) => t.repoFullName !== deleted));
            setActiveTabId('room:home');
          }}
        />
      );
    }

    switch (tab.room ?? 'home') {
      case 'home':
        return (
          <MorningBriefingView
            activeAccount={activeAccount}
            widgets={widgets}
            editingLayout={editingWidgets}
            localRepos={localRepos}
            attentionItems={attentionItems}
            gitItHits={gitItHits}
            trendingRepos={trendingRepos}
            onToggleEditLayout={() => setEditingWidgets((v) => !v)}
            onMoveWidget={(id: BriefingWidgetId, dir: -1 | 1) => {
              const idx = widgets.findIndex((w) => w.id === id);
              const swap = idx + dir;
              if (idx < 0 || swap < 0 || swap >= widgets.length) return;
              const copy = [...widgets];
              [copy[idx], copy[swap]] = [copy[swap], copy[idx]];
              persistWidgets(copy);
            }}
            onToggleWidgetVisible={(id) =>
              persistWidgets(widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)))
            }
            onToggleWidgetWide={(id) =>
              persistWidgets(widgets.map((w) => (w.id === id ? { ...w, wide: !w.wide } : w)))
            }
            onOpenRepo={(fn) => openRepoTab(fn)}
            onSelectLocalRepo={(path) => {
              setSelectedLocalPath(path);
              openRoomTab('local');
            }}
            onNavigateRoom={openRoomTab}
            onOpenSignIn={() => setAuthModalOpen(true)}
          />
        );
      case 'local':
        return (
          <LocalWorkshopView
            localRepos={localRepos}
            selectedRepoPath={selectedLocalPath}
            onSelectRepoPath={setSelectedLocalPath}
            onRefreshLocalRepos={refreshLocalRepos}
            onOpenCloudRepo={(fn) => openRepoTab(fn)}
          />
        );
      case 'git-it':
        return (
          <GitItHitsView
            hits={gitItHits}
            repoName={settings.git_it_repo || 'my-hits'}
            signedIn={Boolean(activeAccount)}
            onOpenRepoInApp={(fn) => openRepoTab(fn)}
            onSaveHit={handleSaveHit}
            onDeleteHit={handleDeleteHit}
            onOpenSignIn={() => setAuthModalOpen(true)}
          />
        );
      case 'inbox':
        return (
          <SmartInboxView
            notifications={notifications}
            signedIn={Boolean(activeAccount)}
            onOpenRepo={(fn) => openRepoTab(fn)}
            onArchive={async (threadId) => {
              await api.archiveNotification(threadId);
              setNotifications((prev) => prev.filter((n) => n.id !== threadId));
            }}
            onOpenSignIn={() => setAuthModalOpen(true)}
          />
        );
      case 'org':
        return (
          <OrgProjectsView
            signedIn={Boolean(activeAccount)}
            onOpenRepo={(fn, section) => openRepoTab(fn, section ?? 'code')}
            onOpenSignIn={() => setAuthModalOpen(true)}
          />
        );
      case 'repos':
        return (
          <CloudReposGridView
            repos={myRepos}
            signedIn={Boolean(activeAccount)}
            gitItHits={gitItHits}
            onOpenRepo={(fn) => openRepoTab(fn)}
            onQuickGitIt={(r) =>
              handleSaveHit({
                fullName: r.full_name,
                url: r.html_url,
                description: r.description,
                addedAt: new Date().toISOString(),
              })
            }
            onOpenSignIn={() => setAuthModalOpen(true)}
          />
        );
      case 'prs':
      case 'issues':
        return (
          <GlobalWorkQueueView
            mode={tab.room === 'prs' ? 'prs' : 'issues'}
            items={attentionItems}
            signedIn={Boolean(activeAccount)}
            onOpenRepo={(fn) => openRepoTab(fn, tab.room === 'prs' ? 'prs' : 'issues')}
            onOpenSignIn={() => setAuthModalOpen(true)}
          />
        );
      case 'explore':
        return (
          <ExplorePublicView
            trending={trendingRepos}
            gitItHits={gitItHits}
            onOpenRepo={(fn) => openRepoTab(fn)}
            onQuickGitIt={(r) =>
              handleSaveHit({
                fullName: r.full_name,
                url: r.html_url,
                description: r.description,
                addedAt: new Date().toISOString(),
              })
            }
          />
        );
      case 'gists':
        return (
          <GistsView
            gists={gists}
            signedIn={Boolean(activeAccount)}
            onOpenNewGist={() => setNewModalOpen(true)}
            onOpenSignIn={() => setAuthModalOpen(true)}
          />
        );
      case 'settings':
        return (
          <SettingsView
            settings={settings}
            aiProviders={aiProviders}
            updateInfo={updateInfo}
            onSaveSettings={async (next) => {
              const saved = await api.updateSettings(next);
              setSettings(saved);
              applyTheme(saved.theme);
              await refreshAllData();
            }}
            onRefreshAiProviders={async () => {
              const list = await api.listAiProviders();
              setAiProviders(list);
              await refreshTelemetry();
            }}
            onUpdateInfoChange={setUpdateInfo}
          />
        );
    }
  };

  const activeLocalForFooter =
    localRepos.find((l) => l.path === selectedLocalPath) ?? localRepos[0] ?? null;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--gh-canvas)] text-[var(--gh-text)]">
      {/* Middle 2-Column Body: Side Nav + (Header + Main Content Area) */}
      <div className="flex flex-1 overflow-hidden">
        <SideNav
          activeRoom={activeTab.room ?? 'home'}
          isRepoView={activeTab.kind === 'repo'}
          activeRepoName={activeRepoFullName}
          activeRepoSection={activeTab.repoSection ?? 'code'}
          repoSidebarCollapsed={repoSidebarCollapsed}
          unreadInboxCount={notifications.filter((n) => n.unread && n.bucket !== 'bot').length}
          dirtyLocalCount={localRepos.filter((l) => l.changed_files.length > 0).length}
          gitItCount={gitItHits.length}
          hasLocalCloneForActiveRepo={Boolean(
            activeRepoFullName &&
              localRepos.some(
                (l) => l.remote_full_name?.toLowerCase() === activeRepoFullName.toLowerCase(),
              ),
          )}
          onSelectRoom={openRoomTab}
          onSelectRepoSection={updateRepoSection}
          onToggleRepoSidebar={() => setRepoSidebarCollapsed((v) => !v)}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <HeaderBar
            appVersion={updateInfo?.current_version}
            breadcrumbs={breadcrumbs}
            activeRepoFullName={activeRepoFullName}
            isActiveRepoBookmarked={isActiveRepoBookmarked}
            tabs={tabs}
            activeTabId={activeTab.id}
            splitTabId={splitTab?.id ?? null}
            accounts={accounts}
            theme={settings.theme}
            refreshing={refreshing}
            bloodMs={telemetry.last_search_ms}
            onOpenSettings={() => openRoomTab('settings')}
            onOpenCommandPalette={() => setPaletteOpen(true)}
            onOpenNewModal={() => setNewModalOpen(true)}
            onToggleGitItBookmark={() => {
              if (!activeRepoFullName) return;
              if (isActiveRepoBookmarked) {
                openRoomTab('git-it');
              } else {
                handleSaveHit({
                  fullName: activeRepoFullName,
                  url: `https://github.com/${activeRepoFullName}`,
                  description: '',
                  addedAt: new Date().toISOString(),
                });
              }
            }}
            onRefreshAll={refreshAllData}
            onToggleTheme={async () => {
              const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
              const next = { ...settings, theme: nextTheme as 'dark' | 'light' };
              setSettings(next);
              applyTheme(nextTheme);
              if (isTauriRuntime()) await api.updateSettings(next);
            }}
            onOpenAuthModal={() => setAuthModalOpen(true)}
            onSelectTab={(id) => {
              setActiveTabId(id);
              if (splitTabId === id) setSplitTabId(null);
            }}
            onToggleSplitTab={(id) =>
              setSplitTabId((cur) => toggleSplitSelection(cur, id, activeTab.id))
            }
            onTogglePinTab={(id) =>
              setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t)))
            }
            onCloseTab={(id) => {
              setTabs((prev) => {
                const next = prev.filter((t) => t.id !== id);
                if (activeTab.id === id && next.length > 0) {
                  setActiveTabId(next[next.length - 1].id);
                }
                if (splitTabId === id) setSplitTabId(null);
                return next;
              });
            }}
            onStartTabDrag={(id, title, startX, startY) =>
              setDragTab({
                id,
                title,
                startX,
                startY,
                x: startX,
                y: startY,
                active: false,
                overSplit: false,
              })
            }
          />

          {/* Main Content Area (Single Pane or Zero-Tab Side-by-Side Split View + Drag-to-Split) */}
          <main ref={mainAreaRef} className="relative flex flex-1 overflow-hidden">
            <div
              className={`h-full overflow-y-auto ${
                splitTab ? 'w-1/2 border-r border-[var(--gh-border)]' : 'w-full'
              }`}
            >
              {renderTabContent(activeTab)}
            </div>

            {splitTab && (
              <div className="h-full w-1/2 overflow-y-auto bg-[var(--gh-canvas)]">
                {renderTabContent(splitTab)}
              </div>
            )}

            {dragTab?.active && (
              <div
                className={`pointer-events-none absolute inset-y-2 right-2 z-30 flex w-1/2 items-center justify-center rounded-xl border-2 border-dashed text-sm font-bold transition ${
                  dragTab.overSplit
                    ? 'border-[var(--gh-accent)] bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)]'
                    : 'border-[var(--gh-border)] bg-[var(--gh-surface)]/80 text-[var(--gh-muted)]'
                }`}
              >
                Drop “{dragTab.title}” here for Side-by-Side Split View
              </div>
            )}
          </main>

          {dragTab?.active && (
            <div
              style={{ left: dragTab.x + 12, top: dragTab.y + 12 }}
              className="pointer-events-none fixed z-50 rounded-md border border-[var(--gh-accent)] bg-[var(--gh-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--gh-text)] shadow-xl"
            >
              Split: {dragTab.title}
            </div>
          )}
        </div>
      </div>

      {/* Zone 4: 28px Bottom Live Telemetry Footer */}
      <FooterTelemetry
        telemetry={telemetry}
        activeLocalRepo={activeLocalForFooter}
        gitItHitsCount={gitItHits.length}
        gitItRepoName={settings.git_it_repo || 'my-hits'}
        syncingLocal={syncingLocal}
        updateInfo={updateInfo}
        onSyncActiveLocal={async () => {
          if (!activeLocalForFooter) return;
          setSyncingLocal(true);
          try {
            await api.localSyncGithub(activeLocalForFooter.path);
            await refreshLocalRepos();
          } finally {
            setSyncingLocal(false);
          }
        }}
        onOpenLocalWorkshop={() => openRoomTab('local')}
        onOpenAiSettings={() => openRoomTab('settings')}
      />

      {/* Overlays & Modals */}
      <CommandPalette
        open={paletteOpen}
        myRepos={myRepos}
        trendingRepos={trendingRepos}
        localRepos={localRepos}
        gitItHits={gitItHits}
        attentionItems={attentionItems}
        onClose={() => setPaletteOpen(false)}
        onOpenRepo={(fn) => openRepoTab(fn)}
        onOpenRepoFile={(fn, path) => openRepoTab(fn, 'code', path)}
        onOpenProfile={openProfileTab}
        onNavigateRoom={openRoomTab}
        onOpenLocalRepo={(path) => {
          setSelectedLocalPath(path);
          openRoomTab('local');
        }}
        onSearchMsUpdate={(ms) =>
          setTelemetry((prev) => ({ ...prev, last_search_ms: ms }))
        }
      />

      <AuthModal
        open={authModalOpen}
        accounts={accounts}
        localAuth={localAuth}
        onClose={() => setAuthModalOpen(false)}
        onAccountsUpdated={(updated) => {
          setAccounts(updated);
          refreshAllData();
        }}
      />

      <NewActionModal
        open={newModalOpen}
        activeRepoFullName={activeRepoFullName}
        defaultWorkspaceRoot={settings.workspace_roots[0] || 'E:\\Projects'}
        onClose={() => setNewModalOpen(false)}
        onRepoCreated={(repo) => {
          setMyRepos((prev) => [repo, ...prev]);
          openRepoTab(repo.full_name);
        }}
        onIssueCreated={(issue) => {
          openRepoTab(issue.repo_full_name, 'issues');
        }}
        onGistCreated={(gist) => {
          setGists((prev) => [gist, ...prev]);
          openRoomTab('gists');
        }}
        onCloned={() => {
          refreshLocalRepos();
          openRoomTab('local');
        }}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
