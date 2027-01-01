import { Fragment, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Columns2,
  Edit3,
  ExternalLink,
  GitMerge,
  GitPullRequest,
  MessageSquare,
  MessageSquarePlus,
  Plus,
  Rows3,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { api, isTauriRuntime, openExternalUrl } from '../../lib/api';
import { parseActionsUrlIds } from '../../lib/ansiLog';
import type { IssueItem, PrBundle, PrFileDiff } from '../../types';
import { MarkdownView, highlightCodeHtml } from '../common/MarkdownView';
import { inferLanguageFromFilename } from '../common/CodeView';
import { ReactionBar } from '../common/ReactionBar';
import { CreatePrModal } from '../modals/CreatePrModal';

interface PrReviewPanelProps {
  owner: string;
  repo: string;
  signedIn: boolean;
  activeLogin?: string | null;
  onOpenProfile?: (username: string) => void;
  onInspectCheck?: (runId?: number, jobId?: number) => void;
}

interface ParsedSideRow {
  leftNum: number | null;
  leftText: string;
  leftHtml?: string;
  rightNum: number | null;
  rightText: string;
  rightHtml?: string;
  kind: 'ctx' | 'add' | 'del' | 'change' | 'hunk';
}

export function parseSideBySidePatch(patch: string): ParsedSideRow[] {
  if (!patch.trim()) return [];
  const rows: ParsedSideRow[] = [];
  let leftLine = 0;
  let rightLine = 0;

  for (const raw of patch.split('\n')) {
    const hunkMatch = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunkMatch) {
      leftLine = Number(hunkMatch[1]);
      rightLine = Number(hunkMatch[2]);
      rows.push({
        leftNum: null,
        leftText: raw,
        rightNum: null,
        rightText: '',
        kind: 'hunk',
      });
      continue;
    }
    if (raw.startsWith('-')) {
      rows.push({
        leftNum: leftLine++,
        leftText: raw.slice(1),
        rightNum: null,
        rightText: '',
        kind: 'del',
      });
    } else if (raw.startsWith('+')) {
      rows.push({
        leftNum: null,
        leftText: '',
        rightNum: rightLine++,
        rightText: raw.slice(1),
        kind: 'add',
      });
    } else {
      const txt = raw.startsWith(' ') ? raw.slice(1) : raw;
      rows.push({
        leftNum: leftLine++,
        leftText: txt,
        rightNum: rightLine++,
        rightText: txt,
        kind: 'ctx',
      });
    }
  }
  return rows;
}

export function PrReviewPanel({
  owner,
  repo,
  signedIn,
  activeLogin,
  onOpenProfile,
  onInspectCheck,
}: PrReviewPanelProps) {
  const [prs, setPrs] = useState<IssueItem[]>([]);
  const [stateFilter, setStateFilter] = useState<'open' | 'closed'>('open');
  const [selectedPrNum, setSelectedPrNum] = useState<number | null>(null);
  const [bundle, setBundle] = useState<PrBundle | null>(null);
  const [selectedFile, setSelectedFile] = useState<PrFileDiff | null>(null);
  const [prTab, setPrTab] = useState<'files' | 'conversation'>('files');
  const [diffMode, setDiffMode] = useState<'split' | 'unified'>('split');
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiProvider, setAiProvider] = useState<string>('');
  const [mergeMethod, setMergeMethod] = useState<'squash' | 'merge' | 'rebase'>('squash');
  const [reviewBody, setReviewBody] = useState('');
  const [prReplyBody, setPrReplyBody] = useState('');
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [editingCommentBody, setEditingCommentBody] = useState('');
  const [inlineTarget, setInlineTarget] = useState<{ path: string; line: number } | null>(null);
  const [inlineComment, setInlineComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [createPrOpen, setCreatePrOpen] = useState(false);
  const [bloodSideRows, setBloodSideRows] = useState<ParsedSideRow[] | null>(null);

  useEffect(() => {
    if (!selectedFile || !isTauriRuntime()) {
      setBloodSideRows(null);
      return;
    }
    let cancelled = false;
    api
      .bloodRenderSideBySideDiff(selectedFile.patch, selectedFile.filename)
      .then((res) => {
        if (!cancelled && res.ok) {
          setBloodSideRows(
            res.rows.map((r) => ({
              leftNum: r.left_num,
              leftText: r.left_text,
              leftHtml: r.left_html,
              rightNum: r.right_num,
              rightText: r.right_text,
              rightHtml: r.right_html,
              kind: r.kind,
            })),
          );
        }
      })
      .catch(() => {
        if (!cancelled) setBloodSideRows(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFile?.filename, selectedFile?.patch]);

  const loadList = () => {
    api
      .listPullRequests(owner, repo, stateFilter)
      .then((list) => {
        setPrs(list);
        if (list.length > 0 && !selectedPrNum) {
          setSelectedPrNum(list[0].number);
        }
      })
      .catch(() => setPrs([]));
  };

  useEffect(() => {
    setSelectedPrNum(null);
    setBundle(null);
    loadList();
  }, [owner, repo, stateFilter]);

  useEffect(() => {
    if (!selectedPrNum) return;
    setAiSummary(null);
    setMessage(null);
    api
      .getPrBundle(owner, repo, selectedPrNum)
      .then((b) => {
        setBundle(b);
        setSelectedFile(b.files[0] ?? null);
      })
      .catch((e) => setMessage(String(e)));
  }, [owner, repo, selectedPrNum]);

  const handleSummarizeWithAi = async () => {
    if (!bundle) return;
    setBusy(true);
    try {
      const samplePatch = bundle.files
        .slice(0, 8)
        .map((f) => `### ${f.filename} (+${f.additions}/-${f.deletions})\n${f.patch.slice(0, 600)}`)
        .join('\n\n');
      const res = await api.askAi(
        `Give a 3-bullet plain-English summary of Pull Request #${bundle.detail.number} ("${bundle.detail.title}") in ${owner}/${repo}:\n1. What changed\n2. Why it matters\n3. Anything risky to double-check\n\nDescription:\n${bundle.detail.body}\n\nFiles:\n${samplePatch}`,
      );
      setAiSummary(res.answer);
      setAiProvider(res.provider);
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleMerge = async () => {
    if (!bundle) return;
    setBusy(true);
    try {
      const msg = await api.mergePr(owner, repo, bundle.detail.number, mergeMethod);
      setMessage(`Merged PR #${bundle.detail.number}: ${msg}`);
      loadList();
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  };

  const sideRows = bloodSideRows ?? (selectedFile ? parseSideBySidePatch(selectedFile.patch) : []);

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left PR Selector */}
      <div className="flex w-72 shrink-0 flex-col border-r border-[var(--gh-border)] bg-[var(--gh-surface)]">
        <div className="flex items-center justify-between border-b border-[var(--gh-border)] p-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--gh-text)]">
            Pull Requests ({prs.length})
          </span>
          <div className="flex items-center gap-1 text-[11px]">
            {signedIn && (
              <button
                type="button"
                onClick={() => setCreatePrOpen(true)}
                title="Open new Pull Request"
                className="flex items-center gap-0.5 rounded bg-[var(--gh-accent)] px-2 py-0.5 font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
              >
                <Plus className="h-3 w-3" />
                <span>New</span>
              </button>
            )}
            {(['open', 'closed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStateFilter(st)}
                className={`rounded px-2 py-0.5 capitalize ${
                  stateFilter === st
                    ? 'bg-[var(--gh-accent)] text-white'
                    : 'bg-[var(--gh-panel)] text-[var(--gh-muted)]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {prs.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--gh-subtle)]">
              No {stateFilter} Pull Requests.
            </div>
          ) : (
            prs.map((pr) => (
              <button
                key={pr.number}
                type="button"
                onClick={() => setSelectedPrNum(pr.number)}
                className={`flex w-full flex-col rounded-lg px-3 py-2 text-left text-xs transition ${
                  selectedPrNum === pr.number
                    ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                    : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold text-[var(--gh-text)]">
                  <GitPullRequest className="h-3.5 w-3.5 shrink-0 text-[var(--gh-accent)]" />
                  <span className="truncate">#{pr.number} {pr.title}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--gh-subtle)]">by @{pr.user_login}</div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Right PR Workspace */}
      {!bundle ? (
        <div className="flex flex-1 items-center justify-center text-xs text-[var(--gh-subtle)]">
          Select a Pull Request to inspect side-by-side changes.
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* PR Header + Blood Risk Badge + AI Summary Button */}
          <div className="border-b border-[var(--gh-border)] bg-[var(--gh-surface)] px-5 py-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-[var(--gh-text)]">
                    #{bundle.detail.number} {bundle.detail.title}
                  </h2>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                      bundle.diff_stats.risk_level === 'high'
                        ? 'bg-red-500/20 text-red-300'
                        : bundle.diff_stats.risk_level === 'medium'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                    title={`Scored by ${bundle.diff_stats.engine}`}
                  >
                    {bundle.diff_stats.risk_level} risk · +{bundle.detail.additions} / -{bundle.detail.deletions}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--gh-muted)]">
                  <button
                    type="button"
                    onClick={() => onOpenProfile?.(bundle.detail.user_login)}
                    className="font-semibold text-[var(--gh-accent)] hover:underline"
                  >
                    @{bundle.detail.user_login}
                  </button>{' '}
                  wants to merge{' '}
                  <code className="text-[var(--gh-text)]">{bundle.detail.head_ref}</code> into{' '}
                  <code className="text-[var(--gh-text)]">{bundle.detail.base_ref}</code> ·{' '}
                  {bundle.detail.changed_files} changed files
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPrTab('files')}
                    className={`rounded px-2.5 py-1 font-semibold ${
                      prTab === 'files'
                        ? 'bg-[var(--gh-accent)] text-white'
                        : 'text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
                    }`}
                  >
                    Files ({bundle.files.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrTab('conversation')}
                    className={`flex items-center gap-1 rounded px-2.5 py-1 font-semibold ${
                      prTab === 'conversation'
                        ? 'bg-[var(--gh-accent)] text-white'
                        : 'text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
                    }`}
                  >
                    <MessageSquare className="h-3 w-3" />
                    <span>Conversation ({bundle.issue_comments.length})</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSummarizeWithAi}
                  className="flex items-center gap-1.5 rounded-md border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--gh-accent)] hover:brightness-110"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Explain PR</span>
                </button>

                {prTab === 'files' && (
                  <button
                    type="button"
                    onClick={() => setDiffMode(diffMode === 'split' ? 'unified' : 'split')}
                    className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-xs text-[var(--gh-text)]"
                  >
                    {diffMode === 'split' ? <Columns2 className="h-3.5 w-3.5" /> : <Rows3 className="h-3.5 w-3.5" />}
                    <span>{diffMode === 'split' ? 'Side-by-Side' : 'Unified'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Inline PR Pizza-Tracker CI Checks Strip */}
            {bundle.check_runs && bundle.check_runs.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--gh-subtle)]">
                  CI Checks:
                </span>
                {bundle.check_runs.map((chk) => {
                  const passed = chk.conclusion === 'success';
                  const failed = chk.conclusion === 'failure' || chk.conclusion === 'timed_out';
                  const parsed = parseActionsUrlIds(chk.html_url);
                  const canInspectInApp = Boolean(onInspectCheck && (parsed.runId || parsed.jobId || chk.id));
                  return (
                    <span
                      key={chk.id}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                        passed
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : failed
                            ? 'border-red-500/30 bg-red-500/10 text-red-300'
                            : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (canInspectInApp && onInspectCheck) {
                            onInspectCheck(parsed.runId, parsed.jobId ?? chk.id);
                          } else if (chk.html_url) {
                            openExternalUrl(chk.html_url);
                          }
                        }}
                        title={
                          canInspectInApp
                            ? 'Inspect live CI job logs in Split View'
                            : 'Open check on github.com'
                        }
                        className="inline-flex items-center gap-1 hover:underline"
                      >
                        {passed ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : failed ? (
                          <XCircle className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        <span>{chk.name}</span>
                      </button>
                      {chk.html_url && (
                        <button
                          type="button"
                          onClick={() => openExternalUrl(chk.html_url)}
                          title="Open check on github.com"
                          className="opacity-60 hover:opacity-100"
                        >
                          <ExternalLink className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            )}

            {message && (
              <div className="mt-2 rounded-md border border-[var(--gh-accent-border)] bg-[var(--gh-panel)] px-3 py-1.5 text-xs text-[var(--gh-text)]">
                {message}
              </div>
            )}

            {aiSummary && (
              <div className="mt-3 rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-panel)] p-3 text-xs text-[var(--gh-text)]">
                <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-[var(--gh-accent)]">
                  <span>Plain-English Summary ({aiProvider})</span>
                  {bundle.diff_stats.touches_auth_or_secrets && (
                    <span className="flex items-center gap-1 text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Touches auth/token code — inspect carefully
                    </span>
                  )}
                </div>
                <MarkdownView content={aiSummary} />
              </div>
            )}

            {/* Plain-English Approve & Merge Bar */}
            {signedIn && bundle.detail.state === 'open' && !bundle.detail.merged && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] p-2.5 text-xs">
                <div className="flex flex-1 items-center gap-2">
                  <input
                    value={reviewBody}
                    onChange={(e) => setReviewBody(e.target.value)}
                    placeholder="Optional review note…"
                    className="w-56 rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1 text-xs text-[var(--gh-text)]"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      await api.reviewPr(owner, repo, bundle.detail.number, 'APPROVE', reviewBody);
                      setReviewBody('');
                      setMessage('Approved Pull Request!');
                    }}
                    className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-500"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Approve</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    aria-label="Choose merge style"
                    value={mergeMethod}
                    onChange={(e) => setMergeMethod(e.target.value as 'squash' | 'merge' | 'rebase')}
                    className="rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2 py-1 text-xs text-[var(--gh-text)]"
                  >
                    <option value="squash">
                      Squash & Merge (Combines all edits into 1 clean snapshot on main)
                    </option>
                    <option value="merge">
                      Merge Commit (Keeps every individual checkpoint + adds a merge note)
                    </option>
                    <option value="rebase">
                      Rebase & Merge (Stacks each checkpoint neatly in a straight line)
                    </option>
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleMerge}
                    className="flex items-center gap-1 rounded bg-[var(--gh-accent)] px-3 py-1 font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
                  >
                    <GitMerge className="h-3.5 w-3.5" />
                    <span>Merge</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Conversation Tab OR Changed File Tree + Diff Viewer */}
          {prTab === 'conversation' ? (
            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 space-y-3">
                <MarkdownView content={bundle.detail.body || '*No PR description provided.*'} />
                <ReactionBar
                  counts={bundle.detail.reactions}
                  signedIn={signedIn}
                  onReact={(content) =>
                    api.addIssueReaction(owner, repo, bundle.detail.number, content)
                  }
                />
              </div>

              {bundle.issue_comments.map((c) => {
                const isOwn =
                  Boolean(activeLogin) &&
                  c.user_login.toLowerCase() === activeLogin?.toLowerCase();
                const isEditing = editingCommentId === c.id;
                return (
                  <div
                    key={c.id}
                    className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenProfile?.(c.user_login)}
                        className="font-semibold text-[var(--gh-accent)] hover:underline"
                      >
                        @{c.user_login}
                      </button>
                      <div className="flex items-center gap-2 text-[11px] text-[var(--gh-subtle)]">
                        <span>{c.created_at.slice(0, 10)}</span>
                        {isOwn && !isEditing && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCommentId(c.id);
                                setEditingCommentBody(c.body);
                              }}
                              className="flex items-center gap-0.5 hover:text-[var(--gh-text)]"
                            >
                              <Edit3 className="h-3 w-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.deleteIssueComment(owner, repo, c.id);
                                setBundle((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        issue_comments: prev.issue_comments.filter(
                                          (x) => x.id !== c.id,
                                        ),
                                      }
                                    : prev,
                                );
                              }}
                              className="flex items-center gap-0.5 text-red-400 hover:text-red-300"
                            >
                              <Trash2 className="h-3 w-3" />
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          rows={3}
                          value={editingCommentBody}
                          onChange={(e) => setEditingCommentBody(e.target.value)}
                          className="w-full rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] p-2 text-[var(--gh-text)]"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingCommentId(null)}
                            className="rounded px-2.5 py-1 text-[var(--gh-muted)]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const updated = await api.editIssueComment(
                                owner,
                                repo,
                                c.id,
                                editingCommentBody,
                              );
                              setBundle((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      issue_comments: prev.issue_comments.map((x) =>
                                        x.id === c.id ? updated : x,
                                      ),
                                    }
                                  : prev,
                              );
                              setEditingCommentId(null);
                            }}
                            className="rounded bg-[var(--gh-accent)] px-3 py-1 font-semibold text-white"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <MarkdownView content={c.body} />
                    )}

                    <ReactionBar
                      counts={c.reactions}
                      signedIn={signedIn}
                      onReact={(content) => api.addCommentReaction(owner, repo, c.id, content)}
                    />
                  </div>
                );
              })}

              {signedIn && (
                <div className="space-y-2 pt-2">
                  <textarea
                    rows={3}
                    value={prReplyBody}
                    onChange={(e) => setPrReplyBody(e.target.value)}
                    placeholder="Add a comment to this Pull Request…"
                    className="w-full rounded-lg border border-[var(--gh-border)] bg-[var(--gh-canvas)] p-2.5 text-[var(--gh-text)]"
                  />
                  <button
                    type="button"
                    disabled={!prReplyBody.trim()}
                    onClick={async () => {
                      const added = await api.postIssueComment(
                        owner,
                        repo,
                        bundle.detail.number,
                        prReplyBody,
                      );
                      setBundle((prev) =>
                        prev
                          ? { ...prev, issue_comments: [...prev.issue_comments, added] }
                          : prev,
                      );
                      setPrReplyBody('');
                    }}
                    className="rounded-md bg-[var(--gh-accent)] px-3.5 py-1.5 font-semibold text-white disabled:opacity-40"
                  >
                    Comment on PR
                  </button>
                </div>
              )}
            </div>
          ) : (
          <div className="flex flex-1 overflow-hidden">
            <div className="w-64 shrink-0 overflow-y-auto border-r border-[var(--gh-border)] bg-[var(--gh-surface)] p-2">
              {bundle.files.map((f) => {
                const fileCommentCount = bundle.review_comments.filter(
                  (c) => c.path === f.filename,
                ).length;
                return (
                <button
                  key={f.filename}
                  type="button"
                  onClick={() => setSelectedFile(f)}
                  className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs ${
                    selectedFile?.filename === f.filename
                      ? 'bg-[var(--gh-accent-subtle)] font-semibold text-[var(--gh-text)]'
                      : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate" title={f.filename}>
                    <span className="truncate">{f.filename}</span>
                    {fileCommentCount > 0 && (
                      <span className="shrink-0 rounded-full bg-[var(--gh-accent)] px-1.5 py-0.2 text-[9px] font-bold text-white">
                        {fileCommentCount}
                      </span>
                    )}
                  </span>
                  <span className="tabular-nums ml-1 shrink-0 text-[10px]">
                    <span className="text-emerald-400">+{f.additions}</span>{' '}
                    <span className="text-red-400">-{f.deletions}</span>
                  </span>
                </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-auto bg-[var(--gh-canvas)] p-3">
              {!selectedFile ? null : diffMode === 'unified' ? (
                <pre className="font-mono text-xs leading-relaxed">
                  {selectedFile.patch.split('\n').map((line, i) => (
                    <div
                      key={i}
                      className={`px-2 ${
                        line.startsWith('+')
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : line.startsWith('-')
                            ? 'bg-red-500/15 text-red-300'
                            : line.startsWith('@@')
                              ? 'text-[var(--gh-accent)] font-semibold'
                              : 'text-[var(--gh-muted)]'
                      }`}
                    >
                      {line || ' '}
                    </div>
                  ))}
                </pre>
              ) : (
                <table className="w-full border-collapse font-mono text-xs">
                  <tbody>
                    {sideRows.map((row, idx) => {
                      const lineComments =
                        row.rightNum != null
                          ? bundle.review_comments.filter(
                              (c) => c.path === selectedFile.filename && c.line === row.rightNum,
                            )
                          : [];
                      return row.kind === 'hunk' ? (
                        <tr key={idx} className="bg-[var(--gh-panel)] text-[var(--gh-accent)]">
                          <td colSpan={4} className="px-3 py-1 font-semibold">
                            {row.leftText}
                          </td>
                        </tr>
                      ) : (
                        <Fragment key={idx}>
                        <tr className="border-b border-[var(--gh-border)]/30">
                          <td className="tabular-nums w-10 select-none px-2 text-right text-[10px] text-[var(--gh-subtle)]">
                            {row.leftNum ?? ''}
                          </td>
                          <td
                            className={`hljs w-1/2 whitespace-pre-wrap px-2 py-0.5 ${
                              row.kind === 'del' || row.kind === 'change' ? 'bg-red-500/15' : ''
                            }`}
                            dangerouslySetInnerHTML={{
                              __html:
                                row.leftHtml !== undefined
                                  ? row.leftHtml || ' '
                                  : row.leftText
                                    ? highlightCodeHtml(
                                        row.leftText,
                                        inferLanguageFromFilename(selectedFile.filename),
                                      )
                                    : ' ',
                            }}
                          />
                          <td className="tabular-nums w-10 select-none border-l border-[var(--gh-border)] px-2 text-right text-[10px] text-[var(--gh-subtle)]">
                            {row.rightNum ? (
                              <button
                                type="button"
                                title="Click to add inline comment on this line"
                                onClick={() =>
                                  setInlineTarget({ path: selectedFile.filename, line: row.rightNum! })
                                }
                                className="hover:text-[var(--gh-accent)]"
                              >
                                {row.rightNum}
                              </button>
                            ) : (
                              ''
                            )}
                          </td>
                          <td
                            className={`hljs w-1/2 whitespace-pre-wrap px-2 py-0.5 ${
                              row.kind === 'add' || row.kind === 'change' ? 'bg-emerald-500/15' : ''
                            }`}
                            dangerouslySetInnerHTML={{
                              __html:
                                row.rightHtml !== undefined
                                  ? row.rightHtml || ' '
                                  : row.rightText
                                    ? highlightCodeHtml(
                                        row.rightText,
                                        inferLanguageFromFilename(selectedFile.filename),
                                      )
                                    : ' ',
                            }}
                          />
                        </tr>
                        {lineComments.length > 0 && (
                          <tr>
                            <td colSpan={4} className="bg-[var(--gh-surface)] px-4 py-2 font-sans">
                              <div className="space-y-2 rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-panel)] p-3">
                                {lineComments.map((lc) => (
                                  <div key={lc.id} className="text-xs">
                                    <div className="mb-1 flex items-center justify-between text-[11px]">
                                      <button
                                        type="button"
                                        onClick={() => onOpenProfile?.(lc.user_login)}
                                        className="font-semibold text-[var(--gh-accent)] hover:underline"
                                      >
                                        @{lc.user_login}
                                      </button>
                                      <span className="text-[var(--gh-subtle)]">
                                        line {lc.line} · {lc.created_at.slice(0, 10)}
                                      </span>
                                    </div>
                                    <MarkdownView content={lc.body} />
                                  </div>
                                ))}
                                {signedIn && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setInlineTarget({
                                        path: selectedFile.filename,
                                        line: row.rightNum!,
                                      })
                                    }
                                    className="text-[11px] font-semibold text-[var(--gh-accent)] hover:underline"
                                  >
                                    + Reply to this line
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {/* Inline Comment Box */}
              {inlineTarget && signedIn && (
                <div className="mt-3 rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-surface)] p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--gh-text)]">
                    <MessageSquarePlus className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                    <span>
                      Comment on {inlineTarget.path} (line {inlineTarget.line})
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    value={inlineComment}
                    onChange={(e) => setInlineComment(e.target.value)}
                    placeholder="Write your feedback for this exact line…"
                    className="mt-2 w-full rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] p-2 text-[var(--gh-text)]"
                  />
                  <div className="mt-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setInlineTarget(null)}
                      className="rounded px-2.5 py-1 text-[var(--gh-muted)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.commentPrLine(
                          owner,
                          repo,
                          bundle.detail.number,
                          inlineTarget.path,
                          inlineTarget.line,
                          inlineComment,
                        );
                        setInlineComment('');
                        setInlineTarget(null);
                        setMessage('Posted inline comment!');
                      }}
                      className="rounded bg-[var(--gh-accent)] px-3 py-1 font-semibold text-white"
                    >
                      Post Line Comment
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          )}
        </div>
      )}

      <CreatePrModal
        open={createPrOpen}
        repoFullName={`${owner}/${repo}`}
        defaultHeadBranch=""
        onClose={() => setCreatePrOpen(false)}
        onCreated={(created) => {
          setPrs((prev) => [created, ...prev]);
          setSelectedPrNum(created.number);
        }}
      />
    </div>
  );
}
