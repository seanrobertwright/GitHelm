import { useState } from 'react';
import { Activity, ArrowUpCircle, BookmarkCheck, Cpu, Database, GitBranch, RefreshCw, Sparkles } from 'lucide-react';
import pkg from '../../../package.json';
import type { EngineTelemetry, LocalRepoStatus, UpdateCheckResult } from '../../types';
import { api, openExternalUrl } from '../../lib/api';

interface FooterTelemetryProps {
  telemetry: EngineTelemetry;
  activeLocalRepo: LocalRepoStatus | null;
  gitItHitsCount: number;
  gitItRepoName: string;
  syncingLocal: boolean;
  updateInfo: UpdateCheckResult | null;
  onSyncActiveLocal: () => void;
  onOpenLocalWorkshop: () => void;
  onOpenAiSettings: () => void;
}

export function FooterTelemetry({
  telemetry,
  activeLocalRepo,
  gitItHitsCount,
  gitItRepoName,
  syncingLocal,
  updateInfo,
  onSyncActiveLocal,
  onOpenLocalWorkshop,
  onOpenAiSettings,
}: FooterTelemetryProps) {
  const [installingUpdate, setInstallingUpdate] = useState(false);

  const handleQuickUpdate = async () => {
    if (!updateInfo) return;
    if (!updateInfo.in_app_updater_ready) {
      await openExternalUrl(updateInfo.release_url);
      return;
    }
    setInstallingUpdate(true);
    try {
      const res = await api.installAppUpdate();
      if (!res.installed && res.fallback_url) {
        await openExternalUrl(res.fallback_url);
      }
    } catch {
      await openExternalUrl(updateInfo.release_url);
    } finally {
      setInstallingUpdate(false);
    }
  };

  const pct =
    telemetry.rate_limit.limit > 0
      ? Math.round((telemetry.rate_limit.remaining / telemetry.rate_limit.limit) * 100)
      : 100;

  return (
    <footer
      aria-label="Live telemetry bar"
      className="tabular-nums flex h-7 shrink-0 select-none items-center justify-between border-t border-[var(--gh-border)] bg-[var(--gh-surface)] px-3 text-[11px] text-[var(--gh-muted)]"
    >
      {/* Left: Active Local Repo Branch & 1-Click Sync */}
      <div className="flex items-center gap-3 overflow-hidden">
        {activeLocalRepo ? (
          <>
            <button
              type="button"
              onClick={onOpenLocalWorkshop}
              className="flex items-center gap-1.5 truncate hover:text-[var(--gh-text)]"
              title={`Local workspace: ${activeLocalRepo.path}`}
            >
              <GitBranch className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <span className="font-medium text-[var(--gh-text)]">{activeLocalRepo.name}</span>
              <span className="text-[var(--gh-subtle)]">({activeLocalRepo.branch})</span>
            </button>
            <button
              type="button"
              disabled={syncingLocal}
              onClick={onSyncActiveLocal}
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--gh-text)] hover:bg-[var(--gh-panel)] disabled:opacity-50"
              title="Pull & push active local repository"
            >
              <RefreshCw className={`h-3 w-3 ${syncingLocal ? 'animate-spin text-[var(--gh-accent)]' : ''}`} />
              {activeLocalRepo.changed_files.length > 0
                ? `${activeLocalRepo.changed_files.length} changed locally`
                : activeLocalRepo.ahead > 0
                  ? `${activeLocalRepo.ahead} ready to push`
                  : 'Synced'}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onOpenLocalWorkshop}
            className="flex items-center gap-1.5 hover:text-[var(--gh-text)]"
          >
            <GitBranch className="h-3.5 w-3.5 text-[var(--gh-subtle)]" />
            <span>Local Workshop ready</span>
          </button>
        )}
      </div>

      {/* Center: Git-It & Offline Cache Pulse */}
      <div className="hidden items-center gap-4 md:flex">
        <span className="flex items-center gap-1.5">
          <BookmarkCheck className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
          <span>
            Git-It ({gitItRepoName}): <strong className="text-[var(--gh-text)]">{gitItHitsCount}</strong> hits
          </span>
        </span>
        <span className="flex items-center gap-1.5 text-[var(--gh-subtle)]">
          <Database className="h-3 w-3" />
          <span>Offline cache: {telemetry.offline_cache_entries} snapshots</span>
        </span>
      </div>

      {/* Right: GitHub Rate Limit Fuel, Blood Engine Speed, AI Subscription */}
      <div className="flex items-center gap-3">
        <span
          className="flex items-center gap-1.5"
          title="Blood native engine search & local workspace scan latency"
        >
          <Cpu className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
          <span>
            {telemetry.blood_version}
            {telemetry.last_search_ms > 0
              ? ` · ${telemetry.last_search_ms.toFixed(1)}ms`
              : telemetry.last_scan_ms > 0
                ? ` · scan ${telemetry.last_scan_ms.toFixed(0)}ms`
                : ''}
          </span>
        </span>

        <span
          className="hidden items-center gap-1.5 sm:flex"
          title={`GitHub API fuel: ${telemetry.rate_limit.remaining} of ${telemetry.rate_limit.limit} hourly requests left`}
        >
          <Activity className={`h-3.5 w-3.5 ${pct < 20 ? 'text-amber-400' : 'text-emerald-400'}`} />
          <span>
            API {telemetry.rate_limit.remaining}/{telemetry.rate_limit.limit}
          </span>
        </span>

        <button
          type="button"
          onClick={onOpenAiSettings}
          className="flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
          title="Active Zero-Key AI Subscription Provider"
        >
          <Sparkles className="h-3 w-3 text-[var(--gh-accent)]" />
          <span className="max-w-36 truncate">{telemetry.active_ai_provider}</span>
        </button>

        {updateInfo?.update_available ? (
          <button
            type="button"
            disabled={installingUpdate}
            onClick={handleQuickUpdate}
            className="flex items-center gap-1 rounded bg-[var(--gh-accent)] px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-60"
            title={
              updateInfo.in_app_updater_ready
                ? `Install & restart GitHelm v${updateInfo.latest_version}`
                : `Download GitHelm v${updateInfo.latest_version}`
            }
          >
            <ArrowUpCircle className={`h-3 w-3 ${installingUpdate ? 'animate-pulse' : ''}`} />
            <span>{installingUpdate ? 'Updating…' : `v${updateInfo.latest_version}`}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenAiSettings}
            className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--gh-muted)] hover:border-[var(--gh-accent-border)] hover:text-[var(--gh-text)]"
            title="Installed GitHelm version — click to check for updates"
          >
            v{updateInfo?.current_version || pkg.version}
          </button>
        )}
      </div>
    </footer>
  );
}
