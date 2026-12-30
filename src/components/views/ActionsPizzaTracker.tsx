import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, ExternalLink, Loader2, RotateCw, Sparkles, XCircle } from 'lucide-react';
import { api, openExternalUrl } from '../../lib/api';
import type { WorkflowJobItem, WorkflowRunItem } from '../../types';
import { MarkdownView } from '../common/MarkdownView';

interface ActionsPizzaTrackerProps {
  owner: string;
  repo: string;
  signedIn: boolean;
}

export function ActionsPizzaTracker({ owner, repo, signedIn }: ActionsPizzaTrackerProps) {
  const [runs, setRuns] = useState<WorkflowRunItem[]>([]);
  const [selectedRun, setSelectedRun] = useState<WorkflowRunItem | null>(null);
  const [jobs, setJobs] = useState<WorkflowJobItem[]>([]);
  const [aiDiagnosis, setAiDiagnosis] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadRuns = () => {
    api
      .listActionsRuns(owner, repo)
      .then((list) => {
        setRuns(list);
        if (list.length > 0 && !selectedRun) {
          setSelectedRun(list[0]);
        }
      })
      .catch(() => setRuns([]));
  };

  useEffect(() => {
    setSelectedRun(null);
    setJobs([]);
    loadRuns();
  }, [owner, repo]);

  useEffect(() => {
    if (!selectedRun) return;
    setAiDiagnosis(null);
    api
      .getActionsJobs(owner, repo, selectedRun.id)
      .then(setJobs)
      .catch(() => setJobs([]));
  }, [owner, repo, selectedRun?.id]);

  const explainFailure = async () => {
    if (!selectedRun) return;
    setBusy(true);
    try {
      const brokenSteps = jobs
        .flatMap((j) =>
          j.steps
            .filter((s) => s.conclusion === 'failure')
            .map((s) => `Job "${j.name}" -> Failed at Step #${s.number}: "${s.name}"`),
        )
        .join('\n');
      const res = await api.askAi(
        `Explain in plain, non-expert English why this automated GitHub check failed in ${owner}/${repo} (workflow "${selectedRun.name}" on branch "${selectedRun.head_branch}") and suggest the simplest fix:\n${brokenSteps || 'Run conclusion: ' + selectedRun.conclusion}`,
      );
      setAiDiagnosis(res.answer);
    } catch (e) {
      setAiDiagnosis(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-6">
      <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
        <h2 className="text-base font-bold text-[var(--gh-text)]">Automated Checks Tracker</h2>
        <p className="text-xs text-[var(--gh-muted)]">
          Watch background test robots progress stage by stage — green means safe to ship, red highlights the exact step that tripped.
        </p>
      </div>

      {runs.length === 0 ? (
        <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-10 text-center text-xs text-[var(--gh-subtle)]">
          No automated workflow runs recorded for {owner}/{repo} yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left Runs List */}
          <div className="space-y-2 lg:col-span-5">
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

          {/* Right Domino's-Style Step Tracker */}
          <div className="space-y-3 lg:col-span-7">
            {selectedRun && (
              <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gh-border)] pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--gh-text)]">{selectedRun.name}</h3>
                    <div className="text-[11px] text-[var(--gh-muted)]">
                      Branch <code className="text-[var(--gh-text)]">{selectedRun.head_branch}</code> · triggered by @{selectedRun.actor_login}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    {selectedRun.conclusion === 'failure' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={explainFailure}
                        className="flex items-center gap-1 rounded-md border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-2.5 py-1.5 font-semibold text-[var(--gh-accent)]"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Explain Failure</span>
                      </button>
                    )}
                    {signedIn && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.rerunWorkflow(owner, repo, selectedRun.id);
                          loadRuns();
                        }}
                        className="flex items-center gap-1 rounded-md bg-[var(--gh-accent)] px-2.5 py-1.5 font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                        <span>Re-run</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openExternalUrl(selectedRun.html_url)}
                      className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] p-1.5 text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                      title="View full raw logs on github.com"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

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
                    <MarkdownView content={aiDiagnosis} />
                  </div>
                )}

                {/* Individual Jobs & Steps */}
                <div className="mt-4 space-y-3">
                  {jobs.map((job) => (
                    <div
                      key={job.id}
                      className="rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] p-3 text-xs"
                    >
                      <div className="font-semibold text-[var(--gh-text)]">{job.name}</div>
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
                              <span>{step.name}</span>
                            </span>
                            <span className="text-[10px] uppercase text-[var(--gh-subtle)]">
                              {step.conclusion || step.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
