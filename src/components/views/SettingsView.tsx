import React, { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { ArrowUpCircle, Bookmark, CheckCircle2, ChevronDown, ChevronRight, Cpu, Download, ExternalLink, FolderSearch, KeyRound, Save, Sparkles, XCircle } from 'lucide-react';
import { api, isTauriRuntime, openExternalUrl } from '../../lib/api';
import type { AiProviderStatus, AppSettings, McpAgentStatus, UpdateCheckResult, UpdateProgressEvent } from '../../types';
import { MarkdownView } from '../common/MarkdownView';

interface SettingsViewProps {
  settings: AppSettings;
  aiProviders: AiProviderStatus[];
  updateInfo: UpdateCheckResult | null;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onRefreshAiProviders: () => Promise<void>;
  onUpdateInfoChange: (info: UpdateCheckResult) => void;
}

export function SettingsView({
  settings,
  aiProviders,
  updateInfo,
  onSaveSettings,
  onRefreshAiProviders,
  onUpdateInfoChange,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [rootsText, setRootsText] = useState(settings.workspace_roots.join('\n'));
  const [savedNotice, setSavedNotice] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null);
  const [showReleaseNotes, setShowReleaseNotes] = useState(false);
  const [mcpAgents, setMcpAgents] = useState<McpAgentStatus[]>([]);
  const [mcpBusyId, setMcpBusyId] = useState<string | null>(null);
  const [mcpNotice, setMcpNotice] = useState<string | null>(null);

  useEffect(() => {
    api.getMcpAgentStatus().then(setMcpAgents).catch(() => {});
  }, []);

  const handleRegisterMcp = async (target: string) => {
    setMcpBusyId(target);
    setMcpNotice(null);
    try {
      const updated = await api.registerMcpAgent(target);
      setMcpAgents((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setMcpNotice(`Registered githelm-engine MCP in ${updated.label} (${updated.config_path})`);
    } catch (err) {
      setMcpNotice(String(err));
    } finally {
      setMcpBusyId(null);
    }
  };

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    listen<UpdateProgressEvent>('githelm://update-progress', (ev) => {
      if (!active) return;
      setUpdateProgress(ev.payload);
      setUpdateStatusMsg(ev.payload.message);
    })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const handleInstallUpdate = async () => {
    if (!updateInfo) return;
    setInstallingUpdate(true);
    setUpdateProgress(null);
    setUpdateStatusMsg(null);
    try {
      const res = await api.installAppUpdate();
      setUpdateStatusMsg(res.message);
      if (!res.installed && res.fallback_url) {
        await openExternalUrl(res.fallback_url);
      }
    } catch (err) {
      setUpdateStatusMsg(String(err));
    } finally {
      setInstallingUpdate(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: AppSettings = {
      ...draft,
      workspace_roots: rootsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    };
    await onSaveSettings(next);
    await onRefreshAiProviders();
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <form onSubmit={handleSubmit} className="mx-auto max-w-4xl space-y-5 p-6 text-xs">
      {/* Zero-Key AI Subscriptions Section */}
      <section className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-base font-bold text-[var(--gh-text)]">
              <Sparkles className="h-4 w-4 text-[var(--gh-accent)]" />
              <span>Zero-Key AI Subscriptions (Claude, Codex, Antigravity & GitHub Models)</span>
            </h1>
            <p className="mt-0.5 text-[var(--gh-muted)]">
              GitHelm uses the coding subscriptions already signed in on your computer — $0 server cost and $0 extra token bills.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onRefreshAiProviders()}
            className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 font-semibold text-[var(--gh-text)]"
          >
            Re-detect CLIs
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {aiProviders.map((prov) => (
            <div
              key={prov.id}
              className={`flex items-start justify-between rounded-lg border p-3 ${
                prov.available
                  ? 'border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)]'
                  : 'border-[var(--gh-border)] bg-[var(--gh-panel)] opacity-75'
              }`}
            >
              <div>
                <div className="font-semibold text-[var(--gh-text)]">{prov.label}</div>
                <div className="mt-0.5 text-[11px] text-[var(--gh-muted)]">{prov.detail}</div>
              </div>
              {prov.available ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 text-[var(--gh-subtle)]" />
              )}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block font-semibold text-[var(--gh-muted)]">Preferred AI Engine</label>
            <select
              value={draft.preferred_ai_provider}
              onChange={(e) => setDraft({ ...draft, preferred_ai_provider: e.target.value })}
              className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
            >
              <option value="auto">Auto (Best Detected Subscription CLI / GitHub Models)</option>
              <option value="claude_cli">Claude Subscription (`claude` CLI)</option>
              <option value="codex_cli">OpenAI Codex Subscription (`codex` CLI)</option>
              <option value="agy_cli">Google Antigravity Subscription (`agy` CLI)</option>
              <option value="github_models">GitHub Models (Active GitHub Login)</option>
              <option value="ollama">Local Ollama (Offline)</option>
              <option value="api_key">Custom OpenAI-Compatible API Key</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-[var(--gh-muted)]">
              Optional Custom API Key (only if not using subscriptions)
            </label>
            <input
              type="password"
              value={draft.ai_api_key}
              onChange={(e) => setDraft({ ...draft, ai_api_key: e.target.value })}
              placeholder="Leave blank when using Claude / Codex / Antigravity / GitHub Models"
              className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
            />
          </div>
        </div>
      </section>

      {/* Native Blood MCP Server & 1-Click Agent Registration */}
      <section className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
              <Cpu className="h-4 w-4 text-[var(--gh-accent)]" />
              <span>Native Blood MCP Server (`githelm-engine mcp`)</span>
            </h2>
            <p className="mt-0.5 text-[var(--gh-muted)]">
              1-click register GitHelm&apos;s 8 native MCP tools (workspace status, #symbol search, code grep, CI log excerpt, Git-It bookmarks, PR diff, PR review, and create issue) into your coding agents.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {mcpAgents.map((agent) => (
            <div
              key={agent.id}
              className={`flex flex-col justify-between gap-2 rounded-lg border p-3 ${
                agent.registered
                  ? 'border-emerald-500/40 bg-emerald-500/5'
                  : 'border-[var(--gh-border)] bg-[var(--gh-panel)]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--gh-text)]">{agent.label}</span>
                  {agent.registered ? (
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      Registered
                    </span>
                  ) : (
                    <span className="rounded-full bg-[var(--gh-canvas)] px-2 py-0.5 text-[10px] text-[var(--gh-subtle)]">
                      Not configured
                    </span>
                  )}
                </div>
                <div className="mt-1 truncate font-mono text-[10px] text-[var(--gh-subtle)]" title={agent.config_path}>
                  {agent.config_path}
                </div>
              </div>
              <button
                type="button"
                disabled={mcpBusyId === agent.id || !isTauriRuntime()}
                onClick={() => handleRegisterMcp(agent.id)}
                className="w-full rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)] disabled:opacity-50"
              >
                {mcpBusyId === agent.id
                  ? 'Registering…'
                  : agent.registered
                    ? 'Update Registration'
                    : `Register in ${agent.label}`}
              </button>
            </div>
          ))}
        </div>
        {mcpNotice && <div className="text-[11px] text-emerald-300">{mcpNotice}</div>}
      </section>

      {/* Local Workspace Folders */}
      <section className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5 space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
          <FolderSearch className="h-4 w-4 text-[var(--gh-accent)]" />
          <span>Local Hard-Drive Project Folders (Scanned by Blood Engine)</span>
        </h2>
        <p className="text-[var(--gh-muted)]">One folder path per line (for example: <code>E:\Projects</code>).</p>
        <textarea
          rows={3}
          value={rootsText}
          onChange={(e) => setRootsText(e.target.value)}
          className="w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] p-3 font-mono text-[var(--gh-text)]"
        />
      </section>

      {/* Git-It Bookmarks Sync */}
      <section className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5 space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
          <Bookmark className="h-4 w-4 text-[var(--gh-accent)]" />
          <span>Git-It Cloud Bookmarks & Zero-Noise Alerts</span>
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block font-semibold text-[var(--gh-muted)]">
              Bookmarks Owner (blank = active signed-in user)
            </label>
            <input
              value={draft.git_it_owner}
              onChange={(e) => setDraft({ ...draft, git_it_owner: e.target.value })}
              placeholder="seanrobertwright"
              className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[var(--gh-muted)]">Bookmarks Repository Name</label>
            <input
              value={draft.git_it_repo}
              onChange={(e) => setDraft({ ...draft, git_it_repo: e.target.value })}
              placeholder="my-hits"
              className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
            />
          </div>
        </div>
        <label className="flex items-center gap-2 pt-1 text-[var(--gh-text)]">
          <input
            type="checkbox"
            checked={draft.desktop_notifications !== false}
            onChange={(e) => setDraft({ ...draft, desktop_notifications: e.target.checked })}
          />
          <span>
            Enable zero-noise desktop toast alerts (polls every 60s; notifies ONLY for human mentions, review requests & broken builds — never dependency bots)
          </span>
        </label>
      </section>

      {/* Branded GitHub OAuth App + Release Updates */}
      <section className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
            <KeyRound className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>GitHub OAuth App & Release Updates</span>
          </h2>
          <button
            type="button"
            onClick={() => openExternalUrl('https://github.com/settings/applications/new')}
            className="flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
          >
            <ExternalLink className="h-3 w-3 text-[var(--gh-accent)]" />
            <span>Register GitHelm OAuth App ↗</span>
          </button>
        </div>
        <p className="text-[var(--gh-muted)]">
          Optional: register a free GitHub OAuth App with <strong>Enable Device Flow</strong> checked and paste its public Client ID below so browser login shows the GitHelm brand.
        </p>
        <input
          value={draft.oauth_client_id}
          onChange={(e) => setDraft({ ...draft, oauth_client_id: e.target.value })}
          placeholder="Ov23li..."
          className="w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 font-mono text-[var(--gh-text)]"
        />

        <div className="space-y-3 border-t border-[var(--gh-border)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                  updateInfo?.update_available
                    ? 'border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)]'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                }`}
              >
                {updateInfo?.update_available ? (
                  <ArrowUpCircle className="h-3 w-3" />
                ) : (
                  <CheckCircle2 className="h-3 w-3" />
                )}
                <span>{updateInfo?.update_available ? 'Update Available' : 'Up to Date'}</span>
              </span>
              <span className="text-[var(--gh-muted)]">
                {updateStatusMsg ||
                  (updateInfo?.update_available
                    ? `GitHelm v${updateInfo.latest_version} is available (installed: v${updateInfo.current_version})`
                    : `GitHelm v${updateInfo?.current_version || '0.6.0'}`)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {updateInfo?.update_available && (
                <button
                  type="button"
                  disabled={installingUpdate}
                  onClick={handleInstallUpdate}
                  className="flex items-center gap-1 rounded-md bg-[var(--gh-accent)] px-3 py-1.5 font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-50"
                >
                  {updateInfo.in_app_updater_ready ? (
                    <Download className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {installingUpdate
                      ? updateProgress?.percent != null
                        ? `Installing (${updateProgress.percent}%)…`
                        : 'Installing…'
                      : updateInfo.in_app_updater_ready
                        ? `Install & Restart v${updateInfo.latest_version}`
                        : `Update to v${updateInfo.latest_version}`}
                  </span>
                </button>
              )}
              <button
                type="button"
                disabled={checkingUpdate || installingUpdate}
                onClick={async () => {
                  setCheckingUpdate(true);
                  setUpdateStatusMsg(null);
                  try {
                    const res = await api.checkForUpdates();
                    onUpdateInfoChange(res);
                    setUpdateStatusMsg(
                      res.update_available
                        ? `New release found: v${res.latest_version} (installed: v${res.current_version})`
                        : `GitHelm v${res.current_version} is up to date.`,
                    );
                    if (res.update_available) {
                      setShowReleaseNotes(true);
                    }
                  } catch (err) {
                    setUpdateStatusMsg(String(err));
                  } finally {
                    setCheckingUpdate(false);
                  }
                }}
                className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)] disabled:opacity-50"
              >
                {checkingUpdate ? 'Checking…' : 'Check for Updates'}
              </button>
            </div>
          </div>

          {installingUpdate && updateProgress && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--gh-canvas)]">
              <div
                className="h-full bg-[var(--gh-accent)] transition-all duration-200"
                style={{ width: `${updateProgress.percent ?? 15}%` }}
              />
            </div>
          )}

          {updateInfo?.release_notes?.trim() && (
            <div className="rounded-lg border border-[var(--gh-border)] bg-[var(--gh-canvas)]">
              <div className="flex items-center justify-between px-3 py-2">
                <button
                  type="button"
                  onClick={() => setShowReleaseNotes((prev) => !prev)}
                  className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--gh-text)] hover:text-[var(--gh-accent)]"
                >
                  {showReleaseNotes ? (
                    <ChevronDown className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--gh-muted)]" />
                  )}
                  <span>Release Notes (v{updateInfo.latest_version})</span>
                </button>
                {updateInfo.release_url && (
                  <button
                    type="button"
                    onClick={() => openExternalUrl(updateInfo.release_url)}
                    className="flex items-center gap-1 text-[11px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                  >
                    <span>View on GitHub</span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                )}
              </div>
              {showReleaseNotes && (
                <div className="max-h-64 overflow-y-auto border-t border-[var(--gh-border)] px-4 py-3">
                  <MarkdownView content={updateInfo.release_notes} />
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <div className="flex items-center justify-end gap-3">
        {savedNotice && <span className="font-semibold text-emerald-400">Settings saved!</span>}
        <button
          type="submit"
          className="flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-5 py-2 font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
        >
          <Save className="h-4 w-4" />
          <span>Save All Settings</span>
        </button>
      </div>
    </form>
  );
}
