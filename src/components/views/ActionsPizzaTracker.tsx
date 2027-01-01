import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Package,
  Play,
  RotateCw,
  Search,
  Sparkles,
  Square,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import { api, isTauriRuntime, openExternalUrl } from '../../lib/api';
import {
  findFirstErrorLineIndex,
  formatBytes,
  isErrorLogLine,
  parseAnsiSegments,
  stripAnsi,
} from '../../lib/ansiLog';
import type {
  RepoRefItem,
  WorkflowArtifactItem,
  WorkflowDefinitionItem,
  WorkflowDispatchSchema,
  WorkflowJobItem,
  WorkflowJobLogResponse,
  WorkflowRunItem,
} from '../../types';
import { MarkdownView } from '../common/MarkdownView';

interface ActionsPizzaTrackerProps {
  owner: string;
  repo: string;
  signedIn: boolean;
  initialRunId?: number;
  initialJobId?: number;
}

export function ActionsPizzaTracker({
  owner,
  repo,
  signedIn,
  initialRunId,
  initialJobId,
}: ActionsPizzaTrackerProps) {
  const [runs, setRuns] = useState<WorkflowRunItem[]>([]);
  const [selectedRun, setSelectedRun] = useState<WorkflowRunItem | null>(null);
  const [jobs, setJobs] = useState<WorkflowJobItem[]>([]);
  const [artifacts, setArtifacts] = useState<WorkflowArtifactItem[]>([]);
  const [showArtifacts, setShowArtifacts] = useState(false);
  const [downloadingArtifactId, setDownloadingArtifactId] = useState<number | null>(null);
  const [aiDiagnosis, setAiDiagnosis] = useState<{ answer: string; provider: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Workflow dispatch state
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [workflows, setWorkflows] = useState<WorkflowDefinitionItem[]>([]);
  const [refs, setRefs] = useState<RepoRefItem[]>([]);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<number | null>(null);
  const [dispatchRef, setDispatchRef] = useState('main');
  const [dispatchSchema, setDispatchSchema] = useState<WorkflowDispatchSchema | null>(null);
  const [dispatchInputs, setDispatchInputs] = useState<Record<string, string>>({});
  const [schemaLoading, setSchemaLoading] = useState(false);

  // Per-job log viewer state
  const [expandedJobId, setExpandedJobId] = useState<number | null>(null);
  const [jobLogs, setJobLogs] = useState<Record<number, WorkflowJobLogResponse>>({});
  const [bloodAnsiLogs, setBloodAnsiLogs] = useState<
    Record<
      number,
      Array<{
        line_number: number;
        is_error: boolean;
        segments: Array<{ text: string; class_name: string }>;
      }>
    >
  >({});
  const [logLoadingId, setLogLoadingId] = useState<number | null>(null);
  const [logErrors, setLogErrors] = useState<Record<number, string>>({});
  const [logSearch, setLogSearch] = useState('');
  const [copiedJobId, setCopiedJobId] = useState<number | null>(null);
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  const loadRuns = (preferredRunId?: number) => {
    api
      .listActionsRuns(owner, repo)
      .then((list) => {
        setRuns(list);
        if (list.length === 0) return;
        const targetId = preferredRunId ?? initialRunId;
        if (targetId) {
          const matched = list.find((r) => r.id === targetId);
          if (matched) {
            setSelectedRun(matched);
            return;
          }
        }
        setSelectedRun((prev) =>
          prev ? list.find((r) => r.id === prev.id) ?? list[0] : list[0],
        );
      })
      .catch(() => setRuns([]));
  };

  useEffect(() => {
    setSelectedRun(null);
    setJobs([]);
    setArtifacts([]);
    setShowArtifacts(false);
    setExpandedJobId(null);
    setJobLogs({});
    setLogErrors({});
    setAiDiagnosis(null);
    setStatusBanner(null);
    setDispatchOpen(false);
    loadRuns(initialRunId);
  }, [owner, repo, initialRunId]);

  // Load workflows & refs when opening Run Workflow panel
  useEffect(() => {
    if (!dispatchOpen) return;
    api
      .listRepoWorkflows(owner, repo)
      .then((list) => {
        const active = list.filter((w) => w.state === 'active' || !w.state);
        setWorkflows(active);
        if (active.length > 0 && !selectedWorkflowId) {
          setSelectedWorkflowId(active[0].id);
        }
      })
      .catch(() => setWorkflows([]));

    api
      .listRepoRefs(owner, repo)
      .then((list) => {
        setRefs(list);
        if (list.length > 0) {
          const mainRef = list.find((r) => r.name === 'main' || r.name === 'master');
          setDispatchRef(mainRef ? mainRef.name : list[0].name);
        }
      })
      .catch(() => setRefs([]));
  }, [dispatchOpen, owner, repo]);

  // Parse workflow_dispatch inputs whenever selected workflow or ref changes
  useEffect(() => {
    if (!dispatchOpen || !selectedWorkflowId) return;
    const wf = workflows.find((w) => w.id === selectedWorkflowId);
    if (!wf) return;
    setSchemaLoading(true);
    api
      .getWorkflowDispatchInputs(owner, repo, wf.path, dispatchRef || undefined)
      .then((schema) => {
        setDispatchSchema(schema);
        const defaults: Record<string, string> = {};
        for (const inp of schema.inputs) {
          defaults[inp.name] =
            inp.default_value ||
            (inp.input_type === 'boolean' ? 'false' : inp.options[0] ?? '');
        }
        setDispatchInputs(defaults);
      })
      .catch(() => {
        setDispatchSchema({ supports_dispatch: false, inputs: [] });
        setDispatchInputs({});
      })
      .finally(() => setSchemaLoading(false));
  }, [dispatchOpen, selectedWorkflowId, dispatchRef, workflows, owner, repo]);

  const fetchJobLog = async (jobId: number): Promise<WorkflowJobLogResponse | null> => {
    if (jobLogs[jobId]) return jobLogs[jobId];
    setLogLoadingId(jobId);
    setLogErrors((prev) => {
      const next = { ...prev };
      delete next[jobId];
      return next;
    });
    try {
      const res = await api.getActionsJobLogs(owner, repo, jobId);
      setJobLogs((prev) => ({ ...prev, [jobId]: res }));
      if (isTauriRuntime()) {
        api
          .bloodTokenizeAnsiLog(res.raw_log)
          .then((tok) => {
            if (tok.ok) {
              setBloodAnsiLogs((prev) => ({ ...prev, [jobId]: tok.lines }));
            }
          })
          .catch(() => {});
      }
      return res;
    } catch (e) {
      setLogErrors((prev) => ({ ...prev, [jobId]: String(e) }));
      return null;
    } finally {
      setLogLoadingId((prev) => (prev === jobId ? null : prev));
    }
  };

  useEffect(() => {
    if (!selectedRun) return;
    setAiDiagnosis(null);
    setLogSearch('');
    setShowArtifacts(false);
    api
      .getActionsJobs(owner, repo, selectedRun.id)
      .then((loadedJobs) => {
        setJobs(loadedJobs);
        if (initialJobId && loadedJobs.some((j) => j.id === initialJobId)) {
          setExpandedJobId(initialJobId);
          void fetchJobLog(initialJobId);
        } else {
          setExpandedJobId(null);
        }
      })
      .catch(() => setJobs([]));

    api
      .listRunArtifacts(owner, repo, selectedRun.id)
      .then(setArtifacts)
      .catch(() => setArtifacts([]));
  }, [owner, repo, selectedRun?.id, initialJobId]);

  const toggleJobLogs = (jobId: number) => {
    if (expandedJobId === jobId) {
      setExpandedJobId(null);
      return;
    }
    setExpandedJobId(jobId);
    setLogSearch('');
    void fetchJobLog(jobId);
  };

  const handleDispatchSubmit = async () => {
    if (!selectedWorkflowId || !dispatchRef.trim()) return;
    setActionBusy(true);
    setStatusBanner(null);
    try {
      await api.dispatchWorkflow(
        owner,
        repo,
        selectedWorkflowId,
        dispatchRef.trim(),
        dispatchInputs,
      );
      setStatusBanner(`Dispatched workflow on "${dispatchRef.trim()}". Refreshing runs...`);
      setDispatchOpen(false);
      setTimeout(() => loadRuns(), 1800);
    } catch (e) {
      setStatusBanner(`Dispatch failed: ${String(e)}`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelRun = async () => {
    if (!selectedRun) return;
    setActionBusy(true);
    try {
      await api.cancelWorkflowRun(owner, repo, selectedRun.id);
      setStatusBanner(`Requested cancellation for "${selectedRun.name}".`);
      setTimeout(() => loadRuns(selectedRun.id), 1200);
    } catch (e) {
      setStatusBanner(`Cancel failed: ${String(e)}`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRerunFailed = async () => {
    if (!selectedRun) return;
    setActionBusy(true);
    try {
      await api.rerunFailedJobs(owner, repo, selectedRun.id);
      setStatusBanner(`Re-running failed jobs for "${selectedRun.name}".`);
      setTimeout(() => loadRuns(selectedRun.id), 1200);
    } catch (e) {
      setStatusBanner(`Re-run failed jobs error: ${String(e)}`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleDownloadArtifact = async (art: WorkflowArtifactItem) => {
    setDownloadingArtifactId(art.id);
    setStatusBanner(null);
    try {
      const savedPath = await api.downloadRunArtifact(owner, repo, art.id, art.name);
      setStatusBanner(`Downloaded "${art.name}" → ${savedPath}`);
    } catch (e) {
      setStatusBanner(`Artifact download failed: ${String(e)}`);
    } finally {
      setDownloadingArtifactId(null);
    }
  };

  const diagnoseJobWithAi = async (targetJob?: WorkflowJobItem) => {
    if (!selectedRun) return;
    setBusy(true);
    try {
      const job =
        targetJob ??
        jobs.find((j) => j.conclusion === 'failure' || j.conclusion === 'timed_out') ??
        jobs[0];

      const failedSteps = (job ? [job] : jobs).flatMap((j) =>
        j.steps
          .filter((s) => s.conclusion === 'failure')
          .map((s) => `Job "${j.name}" -> Failed at Step #${s.number}: "${s.name}"`),
      );

      let logExcerpt = '';
      if (job) {
        const logData = jobLogs[job.id] ?? (await fetchJobLog(job.id));
        if (logData) {
          logExcerpt = logData.error_excerpt || logData.raw_log.slice(-4000);
        }
      }

      const res = await api.diagnoseCiFailure({
        owner,
        repo,
        workflowName: selectedRun.name,
        branch: selectedRun.head_branch,
        jobName: job?.name ?? selectedRun.name,
        failedSteps,
        logExcerpt:
          logExcerpt ||
          `No raw log returned. Run conclusion: ${selectedRun.conclusion ?? selectedRun.status}`,
      });
      setAiDiagnosis(res);
    } catch (e) {
      setAiDiagnosis({ answer: String(e), provider: 'Error' });
    } finally {
      setBusy(false);
    }
  };

  const activeLog = expandedJobId ? jobLogs[expandedJobId] : undefined;
  const activeLogLines = useMemo(
    () => (activeLog ? activeLog.raw_log.split('\n') : []),
    [activeLog?.raw_log],
  );
  const firstErrorIdx = useMemo(() => {
    if (!activeLog) return null;
    if (activeLog.first_error_line && activeLog.first_error_line > 0) {
      return activeLog.first_error_line - 1;
    }
    return findFirstErrorLineIndex(activeLogLines);
  }, [activeLog, activeLogLines]);

  const jumpToFirstError = () => {
    if (firstErrorIdx === null || !logContainerRef.current) return;
    const row = logContainerRef.current.querySelector<HTMLElement>(
      `[data-log-line="${firstErrorIdx + 1}"]`,
    );
    row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const copyJobLog = async (jobId: number) => {
    const data = jobLogs[jobId];
    if (!data) return;
    try {
      await navigator.clipboard.writeText(stripAnsi(data.raw_log));
      setCopiedJobId(jobId);
      setTimeout(() => setCopiedJobId((prev) => (prev === jobId ? null : prev)), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
        <div>
          <h2 className="text-base font-bold text-[var(--gh-text)]">Automated Checks Tracker</h2>
          <p className="text-xs text-[var(--gh-muted)]">
            Trigger manual workflows, control live runs, inspect ANSI job logs, download build artifacts, and diagnose failures with AI.
          </p>
        </div>

        {signedIn && (
          <button
            type="button"
            onClick={() => setDispatchOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--gh-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Run Workflow</span>
          </button>
        )}
      </div>

      {statusBanner && (
        <div className="flex items-center justify-between rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-panel)] px-3.5 py-2 text-xs text-[var(--gh-text)]">
          <span className="truncate">{statusBanner}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="ml-2 text-[var(--gh-subtle)] hover:text-[var(--gh-text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Manual Workflow Dispatch Panel */}
      {dispatchOpen && (
        <div className="rounded-xl border border-[var(--gh-accent-border)] bg-[var(--gh-surface)] p-4 text-xs">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-bold text-[var(--gh-text)]">Trigger Manual Workflow (`workflow_dispatch`)</h3>
            <button
              type="button"
              onClick={() => setDispatchOpen(false)}
              className="text-[var(--gh-subtle)] hover:text-[var(--gh-text)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {workflows.length === 0 ? (
            <div className="text-[var(--gh-subtle)]">No active workflows found in {owner}/{repo}.</div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--gh-muted)]">Workflow</span>
                  <select
                    value={selectedWorkflowId ?? ''}
                    onChange={(e) => setSelectedWorkflowId(Number(e.target.value))}
                    className="w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-xs text-[var(--gh-text)] outline-none focus:border-[var(--gh-accent-border)]"
                  >
                    {workflows.map((wf) => (
                      <option key={wf.id} value={wf.id}>
                        {wf.name} ({wf.path})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--gh-muted)]">Branch / Tag Ref</span>
                  {refs.length > 0 ? (
                    <select
                      value={dispatchRef}
                      onChange={(e) => setDispatchRef(e.target.value)}
                      className="w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-xs text-[var(--gh-text)] outline-none focus:border-[var(--gh-accent-border)]"
                    >
                      {refs.map((r) => (
                        <option key={`${r.kind}:${r.name}`} value={r.name}>
                          {r.name} ({r.kind})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={dispatchRef}
                      onChange={(e) => setDispatchRef(e.target.value)}
                      placeholder="main"
                      className="w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-xs text-[var(--gh-text)] outline-none focus:border-[var(--gh-accent-border)]"
                    />
                  )}
                </label>
              </div>

              {schemaLoading ? (
                <div className="flex items-center gap-2 text-[var(--gh-muted)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Inspecting workflow YAML inputs...</span>
                </div>
              ) : dispatchSchema && !dispatchSchema.supports_dispatch ? (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  This workflow does not declare <code>on: workflow_dispatch</code> on <code>{dispatchRef}</code>.
                </div>
              ) : (
                <>
                  {dispatchSchema && dispatchSchema.inputs.length > 0 && (
                    <div className="grid grid-cols-1 gap-3 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] p-3 sm:grid-cols-2">
                      {dispatchSchema.inputs.map((inp) => (
                        <label key={inp.name} className="space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--gh-text)]">
                            <span>{inp.name}</span>
                            {inp.required && <span className="text-red-400">*</span>}
                          </div>
                          {inp.description && (
                            <div className="text-[10px] text-[var(--gh-subtle)]">{inp.description}</div>
                          )}
                          {inp.input_type === 'choice' && inp.options.length > 0 ? (
                            <select
                              value={dispatchInputs[inp.name] ?? ''}
                              onChange={(e) =>
                                setDispatchInputs((prev) => ({ ...prev, [inp.name]: e.target.value }))
                              }
                              className="w-full rounded border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2 py-1 text-xs text-[var(--gh-text)]"
                            >
                              {inp.options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : inp.input_type === 'boolean' ? (
                            <div className="flex items-center gap-2 pt-1">
                              <input
                                type="checkbox"
                                checked={(dispatchInputs[inp.name] ?? 'false') === 'true'}
                                onChange={(e) =>
                                  setDispatchInputs((prev) => ({
                                    ...prev,
                                    [inp.name]: e.target.checked ? 'true' : 'false',
                                  }))
                                }
                              />
                              <span className="text-[11px] text-[var(--gh-muted)]">
                                {(dispatchInputs[inp.name] ?? 'false') === 'true' ? 'true' : 'false'}
                              </span>
                            </div>
                          ) : (
                            <input
                              type="text"
                              value={dispatchInputs[inp.name] ?? ''}
                              onChange={(e) =>
                                setDispatchInputs((prev) => ({ ...prev, [inp.name]: e.target.value }))
                              }
                              placeholder={inp.default_value || inp.name}
                              className="w-full rounded border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2 py-1 text-xs text-[var(--gh-text)]"
                            />
                          )}
                        </label>
                      ))}
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleDispatchSubmit}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-50"
                    >
                      {actionBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                      <span>Trigger Workflow</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {runs.length === 0 ? (
        <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-10 text-center text-xs text-[var(--gh-subtle)]">
          No automated workflow runs recorded for {owner}/{repo} yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left Runs List */}
          <div className="space-y-2 lg:col-span-4">
            {runs.map((run) => {
              const passed = run.conclusion === 'success';
              const failed = run.conclusion === 'failure';
              const active = selectedRun?.id === run.id;
              return (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => setSelectedRun(run)}
                  className={`flex w-full items-center justify-between rounded-xl border p-3 text-left text-xs transition ${
                    active
                      ? 'border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)]'
                      : 'border-[var(--gh-border)] bg-[var(--gh-surface)] hover:border-[var(--gh-accent-border)]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {run.status !== 'completed' ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-400" />
                    ) : passed ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : failed ? (
                      <XCircle className="h-4 w-4 shrink-0 text-red-400" />
                    ) : (
                      <Clock className="h-4 w-4 shrink-0 text-[var(--gh-subtle)]" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[var(--gh-text)]">{run.name}</div>
                      <div className="truncate text-[11px] text-[var(--gh-subtle)]">
                        {run.head_branch} ({run.head_sha}) · {run.event}
                      </div>
                    </div>
                  </div>
                  <span className="ml-2 shrink-0 text-[10px] uppercase text-[var(--gh-muted)]">
                    {run.conclusion || run.status}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Right Domino's-Style Step Tracker + Native ANSI Log Drawer + Artifacts */}
          <div className="space-y-3 lg:col-span-8">
            {selectedRun && (
              <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gh-border)] pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--gh-text)]">{selectedRun.name}</h3>
                    <div className="text-[11px] text-[var(--gh-muted)]">
                      Branch <code className="text-[var(--gh-text)]">{selectedRun.head_branch}</code> · triggered by @{selectedRun.actor_login}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {selectedRun.conclusion === 'failure' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => diagnoseJobWithAi()}
                        className="flex items-center gap-1 rounded-md border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-2.5 py-1.5 font-semibold text-[var(--gh-accent)] disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        <span>Diagnose with AI</span>
                      </button>
                    )}

                    {artifacts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowArtifacts((prev) => !prev)}
                        className={`flex items-center gap-1 rounded-md border px-2.5 py-1.5 font-semibold ${
                          showArtifacts
                            ? 'border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)]'
                            : 'border-[var(--gh-border)] bg-[var(--gh-panel)] text-[var(--gh-text)]'
                        }`}
                      >
                        <Package className="h-3.5 w-3.5" />
                        <span>Artifacts ({artifacts.length})</span>
                      </button>
                    )}

                    {signedIn && selectedRun.status !== 'completed' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleCancelRun}
                        className="flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/15 px-2.5 py-1.5 font-semibold text-red-300 hover:bg-red-500/25 disabled:opacity-50"
                      >
                        <Square className="h-3 w-3" />
                        <span>Cancel</span>
                      </button>
                    )}

                    {signedIn && selectedRun.conclusion === 'failure' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleRerunFailed}
                        className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)] disabled:opacity-50"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                        <span>Re-run Failed</span>
                      </button>
                    )}

                    {signedIn && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={async () => {
                          await api.rerunWorkflow(owner, repo, selectedRun.id);
                          setStatusBanner(`Re-running all jobs for "${selectedRun.name}".`);
                          loadRuns(selectedRun.id);
                        }}
                        className="flex items-center gap-1 rounded-md bg-[var(--gh-accent)] px-2.5 py-1.5 font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-50"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                        <span>Re-run All</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openExternalUrl(selectedRun.html_url)}
                      className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] p-1.5 text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                      title="Open run on github.com"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Artifacts Drawer */}
                {showArtifacts && artifacts.length > 0 && (
                  <div className="mt-3 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] p-3 text-xs">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-semibold text-[var(--gh-text)]">
                        Build Artifacts ({artifacts.length})
                      </span>
                      <span className="text-[10px] text-[var(--gh-subtle)]">
                        Saved directly to your Downloads folder
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {artifacts.map((art) => (
                        <div
                          key={art.id}
                          className="flex items-center justify-between rounded-md border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-[var(--gh-text)]">{art.name}</div>
                            <div className="text-[10px] text-[var(--gh-subtle)]">
                              {formatBytes(art.size_in_bytes)}
                              {art.expired ? ' · Expired' : ''}
                            </div>
                          </div>
                          {signedIn && !art.expired ? (
                            <button
                              type="button"
                              disabled={downloadingArtifactId === art.id}
                              onClick={() => handleDownloadArtifact(art)}
                              className="inline-flex items-center gap-1 rounded border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-2 py-1 text-[11px] font-semibold text-[var(--gh-accent)] disabled:opacity-50"
                            >
                              {downloadingArtifactId === art.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Download className="h-3 w-3" />
                              )}
                              <span>Download .zip</span>
                            </button>
                          ) : (
                            <span className="text-[10px] text-[var(--gh-subtle)]">
                              {art.expired ? 'Expired' : 'Sign in to download'}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 4-Stage Visual Progress Bar */}
                <div className="mt-4 grid grid-cols-4 gap-2 text-center text-[11px] font-semibold">
                  {[
                    { label: '1. Queued', done: true },
                    { label: '2. Building & Testing', done: selectedRun.status !== 'queued' },
                    { label: '3. Verification', done: selectedRun.status === 'completed' },
                    {
                      label:
                        selectedRun.conclusion === 'failure'
                          ? '4. Needs Fix'
                          : '4. Ready to Ship',
                      done: selectedRun.status === 'completed',
                      failed: selectedRun.conclusion === 'failure',
                    },
                  ].map((stage) => (
                    <div
                      key={stage.label}
                      className={`rounded-md py-1.5 ${
                        stage.failed
                          ? 'bg-red-500/20 text-red-300 ring-1 ring-red-500/40'
                          : stage.done
                            ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                            : 'bg-[var(--gh-panel)] text-[var(--gh-subtle)]'
                      }`}
                    >
                      {stage.label}
                    </div>
                  ))}
                </div>

                {aiDiagnosis && (
                  <div className="mt-3 rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-panel)] p-3.5 text-xs">
                    <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-[var(--gh-accent)]">
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5" />
                        AI CI Root-Cause Diagnosis ({aiDiagnosis.provider})
                      </span>
                    </div>
                    <MarkdownView content={aiDiagnosis.answer} />
                  </div>
                )}

                {/* Individual Jobs, Steps & Collapsible ANSI Log Drawer */}
                <div className="mt-4 space-y-3">
                  {jobs.map((job) => {
                    const isExpanded = expandedJobId === job.id;
                    const jobFailed = job.conclusion === 'failure' || job.conclusion === 'timed_out';
                    const isLoadingLog = logLoadingId === job.id;
                    const logErr = logErrors[job.id];
                    const logData = jobLogs[job.id];

                    const filteredLines =
                      isExpanded && logData
                        ? activeLogLines
                            .map((raw, idx) => ({ raw, lineNum: idx + 1 }))
                            .filter(({ raw }) =>
                              logSearch.trim()
                                ? stripAnsi(raw).toLowerCase().includes(logSearch.trim().toLowerCase())
                                : true,
                            )
                        : [];

                    return (
                      <div
                        key={job.id}
                        className={`rounded-lg border bg-[var(--gh-panel)] p-3 text-xs ${
                          jobFailed ? 'border-red-500/40' : 'border-[var(--gh-border)]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-semibold text-[var(--gh-text)]">
                            {job.conclusion === 'success' ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            ) : jobFailed ? (
                              <XCircle className="h-4 w-4 text-red-400" />
                            ) : (
                              <Clock className="h-4 w-4 text-amber-400" />
                            )}
                            <span>{job.name}</span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {jobFailed && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => diagnoseJobWithAi(job)}
                                className="inline-flex items-center gap-1 rounded border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-2 py-1 text-[11px] font-semibold text-[var(--gh-accent)] hover:brightness-110 disabled:opacity-50"
                              >
                                <Sparkles className="h-3 w-3" />
                                <span>Diagnose</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleJobLogs(job.id)}
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition ${
                                isExpanded
                                  ? 'border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)]'
                                  : 'border-[var(--gh-border)] bg-[var(--gh-surface)] text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]'
                              }`}
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3 w-3" />
                              ) : (
                                <ChevronRight className="h-3 w-3" />
                              )}
                              <Terminal className="h-3 w-3" />
                              <span>{isExpanded ? 'Hide Logs' : 'View Logs'}</span>
                            </button>
                          </div>
                        </div>

                        <div className="mt-2 space-y-1">
                          {job.steps.map((step) => (
                            <div key={step.number} className="flex items-center justify-between text-[11px]">
                              <span className="flex items-center gap-2 text-[var(--gh-muted)]">
                                {step.conclusion === 'success' ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                                ) : step.conclusion === 'failure' ? (
                                  <XCircle className="h-3.5 w-3.5 text-red-400" />
                                ) : (
                                  <Clock className="h-3.5 w-3.5 text-amber-400" />
                                )}
                                <span className={step.conclusion === 'failure' ? 'font-semibold text-red-300' : ''}>
                                  {step.name}
                                </span>
                              </span>
                              <span className="text-[10px] uppercase text-[var(--gh-subtle)]">
                                {step.conclusion || step.status}
                              </span>
                            </div>
                          ))}
                        </div>

                        {isExpanded && (
                          <div className="mt-3 overflow-hidden rounded-lg border border-[var(--gh-border)] bg-[#07080B]">
                            {/* Log Toolbar */}
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gh-border)] bg-[var(--gh-surface)] px-2.5 py-1.5 text-[11px]">
                              <div className="flex items-center gap-2">
                                <div className="relative">
                                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--gh-subtle)]" />
                                  <input
                                    type="text"
                                    value={logSearch}
                                    onChange={(e) => setLogSearch(e.target.value)}
                                    placeholder="Filter log lines..."
                                    className="w-44 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] py-0.5 pl-6 pr-2 text-[11px] text-[var(--gh-text)] outline-none focus:border-[var(--gh-accent-border)]"
                                  />
                                </div>
                                {logData && (
                                  <span className="text-[10px] text-[var(--gh-subtle)]">
                                    {filteredLines.length} / {logData.total_lines} lines
                                    {logData.truncated ? ' (tail)' : ''}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                {firstErrorIdx !== null && (
                                  <button
                                    type="button"
                                    onClick={jumpToFirstError}
                                    className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-300 hover:bg-red-500/25"
                                  >
                                    <AlertCircle className="h-3 w-3" />
                                    <span>Jump to Error (L{firstErrorIdx + 1})</span>
                                  </button>
                                )}
                                {logData && (
                                  <button
                                    type="button"
                                    onClick={() => copyJobLog(job.id)}
                                    className="inline-flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-0.5 text-[10px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                                  >
                                    {copiedJobId === job.id ? (
                                      <Check className="h-3 w-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                    <span>{copiedJobId === job.id ? 'Copied' : 'Copy'}</span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Log Body */}
                            {isLoadingLog ? (
                              <div className="flex items-center gap-2 p-4 text-xs text-[var(--gh-muted)]">
                                <Loader2 className="h-4 w-4 animate-spin text-[var(--gh-accent)]" />
                                <span>Streaming job logs from GitHub Actions...</span>
                              </div>
                            ) : logErr ? (
                              <div className="p-4 text-xs text-red-300">{logErr}</div>
                            ) : logData ? (
                              <div
                                ref={logContainerRef}
                                className="max-h-96 overflow-auto p-2 font-mono text-[11px] leading-5 text-zinc-200"
                              >
                                {filteredLines.map(({ raw, lineNum }) => {
                                  const bloodLine = bloodAnsiLogs[job.id]?.[lineNum - 1];
                                  const isErr = bloodLine ? bloodLine.is_error : isErrorLogLine(raw);
                                  const segments = bloodLine
                                    ? bloodLine.segments.map((s) => ({
                                        text: s.text,
                                        className: s.class_name,
                                      }))
                                    : parseAnsiSegments(raw);
                                  return (
                                    <div
                                      key={lineNum}
                                      data-log-line={lineNum}
                                      className={`flex gap-3 whitespace-pre-wrap break-all px-1.5 ${
                                        isErr ? 'bg-red-500/15 text-red-200' : 'hover:bg-white/[0.03]'
                                      }`}
                                    >
                                      <span className="w-10 shrink-0 select-none text-right text-[10px] text-zinc-600">
                                        {lineNum}
                                      </span>
                                      <span className="min-w-0 flex-1">
                                        {segments.map((seg, i) => (
                                          <span key={i} className={seg.className}>
                                            {seg.text}
                                          </span>
                                        ))}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : null}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
