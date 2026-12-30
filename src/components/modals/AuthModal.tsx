import { useEffect, useState } from 'react';
import { BookmarkCheck, Check, Copy, ExternalLink, KeyRound, Loader2, LogOut, ShieldCheck, Terminal, X } from 'lucide-react';
import { api, openExternalUrl } from '../../lib/api';
import type { AccountPublic, DeviceFlowStart, LocalAuthDetection } from '../../types';

interface AuthModalProps {
  open: boolean;
  accounts: AccountPublic[];
  localAuth: LocalAuthDetection;
  onClose: () => void;
  onAccountsUpdated: (accounts: AccountPublic[]) => void;
}

export function AuthModal({
  open,
  accounts,
  localAuth,
  onClose,
  onAccountsUpdated,
}: AuthModalProps) {
  const [patInput, setPatInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deviceFlow, setDeviceFlow] = useState<DeviceFlowStart | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (!open) {
      setDeviceFlow(null);
      setError(null);
      setBusy(false);
    }
  }, [open]);

  useEffect(() => {
    if (!deviceFlow) return;
    const timer = setInterval(async () => {
      try {
        const res = await api.pollDeviceFlow(deviceFlow.device_code);
        if (res) {
          onAccountsUpdated(res);
          setDeviceFlow(null);
          onClose();
        }
      } catch (e) {
        setError(String(e));
        setDeviceFlow(null);
      }
    }, Math.max(5, deviceFlow.interval) * 1000);
    return () => clearInterval(timer);
  }, [deviceFlow, onAccountsUpdated, onClose]);

  if (!open) return null;

  const handleGhConnect = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.connectGhCli();
      onAccountsUpdated(updated);
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleGitItConnect = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.connectGitItLocal();
      onAccountsUpdated(updated);
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleBrowserDeviceLogin = async () => {
    setBusy(true);
    setError(null);
    try {
      const flow = await api.beginDeviceFlow();
      setDeviceFlow(flow);
      await navigator.clipboard?.writeText(flow.user_code);
      setCopiedCode(true);
      await openExternalUrl(flow.verification_uri);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handlePatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patInput.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.loginWithPat(patInput.trim());
      setPatInput('');
      onAccountsUpdated(updated);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="GitHub Accounts & Sign-In"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--gh-border)] pb-3">
          <div>
            <h2 className="text-base font-bold text-[var(--gh-text)]">GitHub Accounts & Zero-Friction Sign-In</h2>
            <p className="text-xs text-[var(--gh-muted)]">
              Public browsing always works without signing in. Connect an account for private repos, inbox & Git-It sync.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded p-1 text-[var(--gh-subtle)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        {/* Active / Connected Accounts */}
        {accounts.length > 0 && (
          <div className="mt-4 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--gh-subtle)]">
              Connected Accounts
            </div>
            {accounts.map((acc) => (
              <div
                key={acc.login}
                className="flex items-center justify-between rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-2"
              >
                <div className="flex items-center gap-2.5">
                  {acc.avatar_url && (
                    <img src={acc.avatar_url} alt={acc.login} className="h-7 w-7 rounded-full" />
                  )}
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--gh-text)]">
                      <span>@{acc.login}</span>
                      {acc.active && (
                        <span className="rounded bg-[var(--gh-accent)] px-1.5 py-0.5 text-[10px] text-white">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--gh-subtle)]">
                      {acc.name} · via {acc.auth_source}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {!acc.active && (
                    <button
                      type="button"
                      onClick={async () => onAccountsUpdated(await api.switchAccount(acc.login))}
                      className="rounded border border-[var(--gh-border)] px-2 py-1 text-xs text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
                    >
                      Switch
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => onAccountsUpdated(await api.logoutAccount(acc.login))}
                    title="Disconnect account"
                    aria-label={`Disconnect ${acc.login}`}
                    className="rounded p-1.5 text-[var(--gh-subtle)] hover:bg-red-500/15 hover:text-red-400"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Instant Local Auto-Imports */}
        <div className="mt-4 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--gh-subtle)]">
            1-Click Sign-In
          </div>

          {localAuth.gh_cli_available && (
            <button
              type="button"
              disabled={busy}
              onClick={handleGhConnect}
              className="flex w-full items-center justify-between rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-3.5 py-2.5 text-left text-xs transition hover:brightness-110 disabled:opacity-50"
            >
              <span className="flex items-center gap-2.5">
                <Terminal className="h-4 w-4 text-[var(--gh-accent)]" />
                <span>
                  <strong className="block text-[var(--gh-text)]">
                    Connect existing GitHub CLI session{' '}
                    {localAuth.gh_cli_login ? `(@${localAuth.gh_cli_login})` : ''}
                  </strong>
                  <span className="text-[11px] text-[var(--gh-muted)]">
                    Detected on this PC — zero browser tabs or copy-pasting needed
                  </span>
                </span>
              </span>
              <span className="rounded bg-[var(--gh-accent)] px-2 py-1 font-semibold text-white">
                Connect
              </span>
            </button>
          )}

          {localAuth.git_it_available && (
            <button
              type="button"
              disabled={busy}
              onClick={handleGitItConnect}
              className="flex w-full items-center justify-between rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3.5 py-2.5 text-left text-xs transition hover:border-[var(--gh-accent-border)] disabled:opacity-50"
            >
              <span className="flex items-center gap-2.5">
                <BookmarkCheck className="h-4 w-4 text-[var(--gh-accent)]" />
                <span>
                  <strong className="block text-[var(--gh-text)]">
                    Import Windows Git-It credentials ({localAuth.git_it_owner}/{localAuth.git_it_repo})
                  </strong>
                  <span className="text-[11px] text-[var(--gh-muted)]">
                    Decrypts %APPDATA%\GitIt\token.bin safely on this computer
                  </span>
                </span>
              </span>
              <span className="rounded border border-[var(--gh-border)] px-2 py-1 font-semibold text-[var(--gh-text)]">
                Import
              </span>
            </button>
          )}

          {!deviceFlow ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleBrowserDeviceLogin}
              className="flex w-full items-center justify-between rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3.5 py-2.5 text-left text-xs transition hover:border-[var(--gh-accent-border)] disabled:opacity-50"
            >
              <span className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>
                  <strong className="block text-[var(--gh-text)]">Sign in with Browser (1-Click Device Code)</strong>
                  <span className="text-[11px] text-[var(--gh-muted)]">
                    Copies an 8-character code and opens GitHub’s official authorization page
                  </span>
                </span>
              </span>
              <ExternalLink className="h-4 w-4 text-[var(--gh-subtle)]" />
            </button>
          ) : (
            <div className="rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-panel)] p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--gh-text)]">
                  Paste this code on GitHub in your browser:
                </span>
                <span className="flex items-center gap-1.5 text-[11px] text-[var(--gh-accent)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Waiting for confirmation…
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2">
                <code className="font-mono text-lg font-bold tracking-widest text-[var(--gh-accent)]">
                  {deviceFlow.user_code}
                </code>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(deviceFlow.user_code);
                    setCopiedCode(true);
                  }}
                  className="flex items-center gap-1 rounded bg-[var(--gh-panel)] px-2 py-1 text-xs text-[var(--gh-text)]"
                >
                  {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedCode ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Advanced: Paste Personal Access Token */}
        <form onSubmit={handlePatSubmit} className="mt-4 border-t border-[var(--gh-border)] pt-3">
          <label htmlFor="pat-input" className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--gh-subtle)]">
            <KeyRound className="h-3.5 w-3.5" />
            Advanced: Paste Personal Access Token
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id="pat-input"
              type="password"
              value={patInput}
              onChange={(e) => setPatInput(e.target.value)}
              placeholder="ghp_... or github_pat_..."
              className="flex-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-1.5 text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !patInput.trim()}
              className="rounded-md bg-[var(--gh-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-50"
            >
              Save Token
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
