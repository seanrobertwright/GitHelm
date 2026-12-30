import React, { useState } from 'react';
import { GitPullRequest, Sparkles, X } from 'lucide-react';
import { api } from '../../lib/api';
import type { IssueItem } from '../../types';

interface CreatePrModalProps {
  open: boolean;
  repoFullName: string;
  defaultHeadBranch: string;
  defaultBaseBranch?: string;
  localRepoPath?: string;
  onClose: () => void;
  onCreated: (pr: IssueItem) => void;
}

export function CreatePrModal({
  open,
  repoFullName,
  defaultHeadBranch,
  defaultBaseBranch = 'main',
  localRepoPath,
  onClose,
  onCreated,
}: CreatePrModalProps) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [head, setHead] = useState(defaultHeadBranch);
  const [base, setBase] = useState(defaultBaseBranch);
  const [draft, setDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const [owner = '', repo = ''] = repoFullName.split('/');

  const handleAiDraft = async () => {
    setBusy(true);
    setError(null);
    try {
      const diffSample = localRepoPath
        ? (await api.getLocalDiff(localRepoPath)).slice(0, 3500)
        : '';
      const res = await api.askAi(
        `Draft a clear Pull Request title (first line) and a short 3-bullet plain-English summary (following lines) for merging branch "${head}" into "${base}" in ${repoFullName}.\n\nRecent changes:\n${diffSample || '(summarize based on branch name)'}`,
      );
      const lines = res.answer.trim().split('\n');
      const firstLine = (lines[0] || '').replace(/^#+\s*/, '').replace(/^title:\s*/i, '').trim();
      setTitle(firstLine || `Merge ${head} into ${base}`);
      setBody(lines.slice(1).join('\n').trim());
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!owner || !repo) {
      setError('Repository must be owner/repo');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.createPr(owner, repo, title, body, head, base, draft);
      onCreated(created);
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
      aria-label="Open Pull Request"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--gh-border)] pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-[var(--gh-text)]">
              <GitPullRequest className="h-4 w-4 text-[var(--gh-accent)]" />
              <span>Open Pull Request in {repoFullName}</span>
            </h2>
            <p className="text-xs text-[var(--gh-muted)]">
              Propose merging your branch into main so changes can be reviewed and checked cleanly.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded p-1 text-[var(--gh-subtle)] hover:bg-[var(--gh-panel)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold text-[var(--gh-muted)]">From Branch (Head)</label>
              <input
                required
                value={head}
                onChange={(e) => setHead(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-1.5 font-mono text-[var(--gh-text)]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--gh-muted)]">Into Branch (Base)</label>
              <input
                required
                value={base}
                onChange={(e) => setBase(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-1.5 font-mono text-[var(--gh-text)]"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="font-semibold text-[var(--gh-muted)]">Pull Request Title</label>
              <button
                type="button"
                disabled={busy}
                onClick={handleAiDraft}
                className="flex items-center gap-1 rounded border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gh-accent)]"
              >
                <Sparkles className="h-3 w-3" />
                <span>AI Draft Title & Summary</span>
              </button>
            </div>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="feat: add rendered Markdown & syntax highlighting"
              className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
            />
          </div>

          <div>
            <label className="block font-semibold text-[var(--gh-muted)]">Description (Markdown supported)</label>
            <textarea
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Summarize what changed and how to test it…"
              className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
            />
          </div>

          <label className="flex items-center gap-2 text-[var(--gh-text)]">
            <input
              type="checkbox"
              checked={draft}
              onChange={(e) => setDraft(e.target.checked)}
            />
            <span>Open as Draft PR (work in progress, not ready to merge yet)</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[var(--gh-border)] px-3 py-1.5 text-[var(--gh-muted)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !title.trim() || !head.trim()}
              className="rounded-md bg-[var(--gh-accent)] px-4 py-1.5 font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-40"
            >
              {busy ? 'Opening PR…' : 'Create Pull Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
