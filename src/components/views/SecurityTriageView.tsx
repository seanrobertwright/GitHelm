import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { api, openExternalUrl } from '../../lib/api';
import type { RepoSecurityBundle, SecurityAlertItem } from '../../types';

interface SecurityTriageViewProps {
  owner: string;
  repo: string;
  signedIn: boolean;
}

export function getDismissReasonsForSource(source: string): Array<{ value: string; label: string }> {
  if (source === 'secret_scanning') {
    return [
      { value: 'revoked', label: 'Revoked' },
      { value: 'false_positive', label: 'False positive' },
      { value: 'wont_fix', label: "Won't fix" },
      { value: 'used_in_tests', label: 'Used in tests' },
    ];
  }
  if (source === 'code_scanning') {
    return [
      { value: 'false positive', label: 'False positive' },
      { value: "won't fix", label: "Won't fix" },
      { value: 'used in tests', label: 'Used in tests' },
    ];
  }
  return [
    { value: 'fix_started', label: 'Fix started' },
    { value: 'inaccurate', label: 'Inaccurate' },
    { value: 'no_bandwidth', label: 'No bandwidth' },
    { value: 'not_used', label: 'Vulnerable code not used' },
    { value: 'tolerable_risk', label: 'Tolerable risk' },
  ];
}

function severityBadgeClass(severity: string): string {
  switch (severity.toLowerCase()) {
    case 'critical':
      return 'border-red-500/50 bg-red-500/20 text-red-300';
    case 'high':
    case 'error':
      return 'border-orange-500/50 bg-orange-500/20 text-orange-300';
    case 'medium':
    case 'warning':
      return 'border-amber-500/50 bg-amber-500/20 text-amber-300';
    default:
      return 'border-sky-500/40 bg-sky-500/15 text-sky-300';
  }
}

export function SecurityTriageView({ owner, repo, signedIn }: SecurityTriageViewProps) {
  const [bundle, setBundle] = useState<RepoSecurityBundle | null>(null);
  const [stateFilter, setStateFilter] = useState<'open' | 'dismissed' | 'all'>('open');
  const [sourceFilter, setSourceFilter] = useState<
    'all' | 'dependabot' | 'secret_scanning' | 'code_scanning'
  >('all');
  const [dismissReasons, setDismissReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async (st = stateFilter) => {
    if (!signedIn) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.getRepoSecurityBundle(owner, repo, st);
      setBundle(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load(stateFilter);
  }, [owner, repo, signedIn, stateFilter]);

  const handleTriage = async (alert: SecurityAlertItem, targetState: 'open' | 'dismissed') => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const key = `${alert.source}:${alert.number}`;
      const defaultReason = getDismissReasonsForSource(alert.source)[0]?.value;
      const reason =
        targetState === 'dismissed' ? (dismissReasons[key] ?? defaultReason) : undefined;
      const msg = await api.updateRepoSecurityAlert(
        owner,
        repo,
        alert.source,
        alert.number,
        targetState,
        reason,
      );
      setNotice(msg);
      await load(stateFilter);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!signedIn) {
    return (
      <div className="p-8 text-center text-xs text-[var(--gh-subtle)]">
        Sign in to triage Dependabot, Secret Scanning, and Code Scanning alerts.
      </div>
    );
  }

  const visibleAlerts = (bundle?.alerts ?? []).filter(
    (a) => sourceFilter === 'all' || a.source === sourceFilter,
  );

  return (
    <div className="space-y-4 p-6 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
            <ShieldAlert className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>Security &amp; Dependabot Command View</span>
          </div>
          <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-[var(--gh-subtle)]">
            <span>
              Dependabot: <strong className="text-[var(--gh-text)]">{bundle?.dependabot_status ?? '…'}</strong>
            </span>
            <span>
              Secret Scanning:{' '}
              <strong className="text-[var(--gh-text)]">{bundle?.secret_scanning_status ?? '…'}</strong>
            </span>
            <span>
              Code Scanning:{' '}
              <strong className="text-[var(--gh-text)]">{bundle?.code_scanning_status ?? '…'}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter alert state"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value as 'open' | 'dismissed' | 'all')}
            className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1 text-xs text-[var(--gh-text)]"
          >
            <option value="open">Open</option>
            <option value="dismissed">Dismissed / Resolved</option>
            <option value="all">All States</option>
          </select>

          <select
            aria-label="Filter alert source"
            value={sourceFilter}
            onChange={(e) =>
              setSourceFilter(
                e.target.value as 'all' | 'dependabot' | 'secret_scanning' | 'code_scanning',
              )
            }
            className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1 text-xs text-[var(--gh-text)]"
          >
            <option value="all">All Scanners</option>
            <option value="dependabot">Dependabot</option>
            <option value="secret_scanning">Secret Scanning</option>
            <option value="code_scanning">Code Scanning</option>
          </select>

          <button
            type="button"
            disabled={busy}
            onClick={() => load(stateFilter)}
            className="flex items-center gap-1.5 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 font-medium text-[var(--gh-text)] hover:border-[var(--gh-accent-border)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-red-300">
          {error}
        </div>
      )}

      {visibleAlerts.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--gh-border)] py-14 text-center text-[var(--gh-subtle)]">
          <ShieldCheck className="mb-2 h-7 w-7 text-emerald-400" />
          <div className="font-semibold text-[var(--gh-text)]">No matching security alerts</div>
          <div className="mt-1 text-[11px]">
            All enabled scanners are clean for the current filter.
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleAlerts.map((alert) => {
            const key = `${alert.source}:${alert.number}`;
            const reasons = getDismissReasonsForSource(alert.source);
            const selectedReason = dismissReasons[key] ?? reasons[0]?.value ?? '';
            const isOpen = alert.state === 'open';
            return (
              <div
                key={key}
                className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${severityBadgeClass(alert.severity)}`}
                      >
                        {alert.severity}
                      </span>
                      <span className="flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--gh-muted)]">
                        {alert.source === 'secret_scanning' ? (
                          <KeyRound className="h-3 w-3 text-red-400" />
                        ) : (
                          <AlertTriangle className="h-3 w-3 text-amber-400" />
                        )}
                        {alert.source.replace('_', ' ')} #{alert.number}
                      </span>
                      <span className="font-semibold text-[var(--gh-text)]">{alert.title}</span>
                    </div>
                    <div className="mt-1.5 text-[var(--gh-muted)]">{alert.detail}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-[var(--gh-subtle)]">
                      {alert.location && (
                        <span className="font-mono text-[var(--gh-muted)]">{alert.location}</span>
                      )}
                      <span>State: {alert.state}</span>
                      {alert.dismissed_reason && <span>Reason: {alert.dismissed_reason}</span>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {isOpen ? (
                      <>
                        <select
                          aria-label={`Dismiss reason for alert ${alert.number}`}
                          value={selectedReason}
                          onChange={(e) =>
                            setDismissReasons((prev) => ({ ...prev, [key]: e.target.value }))
                          }
                          className="rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2 py-1 text-[11px] text-[var(--gh-text)]"
                        >
                          {reasons.map((r) => (
                            <option key={r.value} value={r.value}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleTriage(alert, 'dismissed')}
                          className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                        >
                          <XCircle className="h-3 w-3" />
                          <span>Dismiss</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleTriage(alert, 'open')}
                        className="flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Reopen</span>
                      </button>
                    )}

                    {alert.html_url && (
                      <button
                        type="button"
                        onClick={() => openExternalUrl(alert.html_url)}
                        title="Open alert on github.com"
                        className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] p-1.5 text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-1.5 text-[11px] text-[var(--gh-subtle)]">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
        <span>
          Triage actions call GitHub&apos;s Dependabot, Secret Scanning, and Code Scanning REST APIs
          directly.
        </span>
      </div>
    </div>
  );
}
