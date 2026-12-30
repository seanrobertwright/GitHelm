import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Columns2,
  GitMerge,
  GitPullRequest,
  MessageSquarePlus,
  Plus,
  Rows3,
  Sparkles,
} from 'lucide-react';
import { api } from '../../lib/api';
import type { IssueItem, PrBundle, PrFileDiff } from '../../types';
import { MarkdownView, highlightCodeHtml } from '../common/MarkdownView';
import { inferLanguageFromFilename } from '../common/CodeView';
import { CreatePrModal } from '../modals/CreatePrModal';

interface PrReviewPanelProps {
  owner: string;
  repo: string;
  signedIn: boolean;
}

interface ParsedSideRow {
  leftNum: number | null;
  leftText: string;
  rightNum: number | null;
  rightText: string;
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

export function PrReviewPanel({ owner, repo, signedIn }: PrReviewPanelProps) {
  const [prs, setPrs] = useState<IssueItem[]>([]);
  const [stateFilter, setStateFilter] = useState<'open' | 'closed'>('open');
  const [selectedPrNum, setSelectedPrNum] = useState<number | null>(null);
  const [bundle, setBundle] = useState<PrBundle | null>(null);
  const [selectedFile, setSelectedFile] = useState<PrFileDiff | null>(null);
  const [diffMode, setDiffMode] = useState<'split' | 'unified'>('split');
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiProvider, setAiProvider] = useState<string>('');
  const [mergeMethod, setMergeMethod] = useState<'squash' | 'merge' | 'rebase'>('squash');
  const [reviewBody, setReviewBody] = useState('');
  const [inlineTarget, setInlineTarget] = useState<{ path: string; line: number } | null>(null);
  const [inlineComment, setInlineComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [createPrOpen, setCreatePrOpen] = useState(false);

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

  const sideRows = selectedFile ? parseSideBySidePatch(selectedFile.patch) : [];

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
                  @{bundle.detail.user_login} wants to merge{' '}
                  <code className="text-[var(--gh-text)]">{bundle.detail.head_ref}</code> into{' '}
                  <code className="text-[var(--gh-text)]">{bundle.detail.base_ref}</code> ·{' '}
                  {bundle.detail.changed_files} changed files
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSummarizeWithAi}
                  className="flex items-center gap-1.5 rounded-md border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--gh-accent)] hover:brightness-110"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Explain PR in Plain English</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDiffMode(diffMode === 'split' ? 'unified' : 'split')}
                  className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-xs text-[var(--gh-text)]"
                >
                  {diffMode === 'split' ? <Columns2 className="h-3.5 w-3.5" /> : <Rows3 className="h-3.5 w-3.5" />}
                  <span>{diffMode === 'split' ? 'Side-by-Side' : 'Unified'}</span>
                </button>
              </div>
            </div>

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

          {/* Changed File Tree + Diff Viewer */}
          <div className="flex flex-1 overflow-hidden">
            <div className="w-64 shrink-0 overflow-y-auto border-r border-[var(--gh-border)] bg-[var(--gh-surface)] p-2">
              {bundle.files.map((f) => (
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
                  <span className="truncate" title={f.filename}>
                    {f.filename}
                  </span>
                  <span className="tabular-nums ml-1 shrink-0 text-[10px]">
                    <span className="text-emerald-400">+{f.additions}</span>{' '}
                    <span className="text-red-400">-{f.deletions}</span>
                  </span>
                </button>
              ))}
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
                    {sideRows.map((row, idx) =>
                      row.kind === 'hunk' ? (
                        <tr key={idx} className="bg-[var(--gh-panel)] text-[var(--gh-accent)]">
                          <td colSpan={4} className="px-3 py-1 font-semibold">
                            {row.leftText}
                          </td>
                        </tr>
                      ) : (
                        <tr key={idx} className="border-b border-[var(--gh-border)]/30">
                          <td className="tabular-nums w-10 select-none px-2 text-right text-[10px] text-[var(--gh-subtle)]">
                            {row.leftNum ?? ''}
                          </td>
                          <td
                            className={`hljs w-1/2 whitespace-pre-wrap px-2 py-0.5 ${
                              row.kind === 'del' ? 'bg-red-500/15' : ''
                            }`}
                            dangerouslySetInnerHTML={{
                              __html: row.leftText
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
                              row.kind === 'add' ? 'bg-emerald-500/15' : ''
                            }`}
                            dangerouslySetInnerHTML={{
                              __html: row.rightText
                                ? highlightCodeHtml(
                                    row.rightText,
                                    inferLanguageFromFilename(selectedFile.filename),
                                  )
                                : ' ',
                            }}
                          />
                        </tr>
                      ),
                    )}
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
