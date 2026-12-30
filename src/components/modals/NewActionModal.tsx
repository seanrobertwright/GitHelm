import React, { useState } from 'react';
import { CircleDot, DownloadCloud, FileCode2, FolderPlus, X } from 'lucide-react';
import { api } from '../../lib/api';
import type { GistItem, IssueItem, RepoSummary } from '../../types';

interface NewActionModalProps {
  open: boolean;
  activeRepoFullName: string | null;
  defaultWorkspaceRoot: string;
  onClose: () => void;
  onRepoCreated: (repo: RepoSummary) => void;
  onIssueCreated: (issue: IssueItem) => void;
  onGistCreated: (gist: GistItem) => void;
  onCloned: () => void;
}

type CreateTab = 'repo' | 'issue' | 'gist' | 'clone';

export function NewActionModal({
  open,
  activeRepoFullName,
  defaultWorkspaceRoot,
  onClose,
  onRepoCreated,
  onIssueCreated,
  onGistCreated,
  onCloned,
}: NewActionModalProps) {
  const [tab, setTab] = useState<CreateTab>(activeRepoFullName ? 'issue' : 'repo');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [repoName, setRepoName] = useState('');
  const [repoDesc, setRepoDesc] = useState('');
  const [repoPrivate, setRepoPrivate] = useState(true);

  const [issueRepo, setIssueRepo] = useState(activeRepoFullName || '');
  const [issueTitle, setIssueTitle] = useState('');
  const [issueBody, setIssueBody] = useState('');

  const [gistFile, setGistFile] = useState('snippet.md');
  const [gistDesc, setGistDesc] = useState('');
  const [gistContent, setGistContent] = useState('');
  const [gistPublic, setGistPublic] = useState(false);

  const [cloneUrl, setCloneUrl] = useState(
    activeRepoFullName ? `https://github.com/${activeRepoFullName}.git` : '',
  );
  const [cloneDir, setCloneDir] = useState(defaultWorkspaceRoot || 'E:\\Projects');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (tab === 'repo') {
        const created = await api.createRepo(repoName, repoDesc, repoPrivate);
        onRepoCreated(created);
        onClose();
      } else if (tab === 'issue') {
        const [owner, repo] = issueRepo.split('/');
        if (!owner || !repo) throw new Error('Enter repository as owner/repo');
        const created = await api.createIssue(owner, repo, issueTitle, issueBody);
        onIssueCreated(created);
        onClose();
      } else if (tab === 'gist') {
        const created = await api.createGist(gistFile, gistDesc, gistContent, gistPublic);
        onGistCreated(created);
        onClose();
      } else if (tab === 'clone') {
        await api.localCloneRepo(cloneUrl, cloneDir);
        onCloned();
        onClose();
      }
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
      aria-label="Create or clone"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--gh-border)] pb-3">
          <h2 className="text-base font-bold text-[var(--gh-text)]">Quick Create & Clone</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded p-1 text-[var(--gh-subtle)] hover:bg-[var(--gh-panel)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-4 gap-1.5">
          {[
            { id: 'repo' as const, label: 'New Repo', icon: FolderPlus },
            { id: 'issue' as const, label: 'New Issue', icon: CircleDot },
            { id: 'gist' as const, label: 'New Gist', icon: FileCode2 },
            { id: 'clone' as const, label: 'Clone to PC', icon: DownloadCloud },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition ${
                  tab === item.id
                    ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)] ring-1 ring-[var(--gh-accent-border)]'
                    : 'bg-[var(--gh-panel)] text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
          {tab === 'repo' && (
            <>
              <div>
                <label className="block font-semibold text-[var(--gh-muted)]">Repository Name</label>
                <input
                  required
                  value={repoName}
                  onChange={(e) => setRepoName(e.target.value)}
                  placeholder="my-awesome-project"
                  className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--gh-muted)]">Description</label>
                <input
                  value={repoDesc}
                  onChange={(e) => setRepoDesc(e.target.value)}
                  placeholder="Short plain-English summary"
                  className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
                />
              </div>
              <label className="flex items-center gap-2 text-[var(--gh-text)]">
                <input
                  type="checkbox"
                  checked={repoPrivate}
                  onChange={(e) => setRepoPrivate(e.target.checked)}
                />
                <span>Start as Private repository (can flip to Public anytime in Repo Controls)</span>
              </label>
            </>
          )}

          {tab === 'issue' && (
            <>
              <div>
                <label className="block font-semibold text-[var(--gh-muted)]">Target Repository (owner/repo)</label>
                <input
                  required
                  value={issueRepo}
                  onChange={(e) => setIssueRepo(e.target.value)}
                  placeholder="seanrobertwright/GitHelm"
                  className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--gh-muted)]">Issue Title</label>
                <input
                  required
                  value={issueTitle}
                  onChange={(e) => setIssueTitle(e.target.value)}
                  placeholder="What needs fixing or building?"
                  className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--gh-muted)]">Details</label>
                <textarea
                  rows={4}
                  value={issueBody}
                  onChange={(e) => setIssueBody(e.target.value)}
                  placeholder="Describe the context or steps…"
                  className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
                />
              </div>
            </>
          )}

          {tab === 'gist' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-[var(--gh-muted)]">Filename</label>
                  <input
                    required
                    value={gistFile}
                    onChange={(e) => setGistFile(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--gh-muted)]">Note / Description</label>
                  <input
                    value={gistDesc}
                    onChange={(e) => setGistDesc(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--gh-muted)]">Snippet Content</label>
                <textarea
                  required
                  rows={5}
                  value={gistContent}
                  onChange={(e) => setGistContent(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 font-mono text-[var(--gh-text)]"
                />
              </div>
              <label className="flex items-center gap-2 text-[var(--gh-text)]">
                <input
                  type="checkbox"
                  checked={gistPublic}
                  onChange={(e) => setGistPublic(e.target.checked)}
                />
                <span>Public Gist (uncheck for Secret Gist)</span>
              </label>
            </>
          )}

          {tab === 'clone' && (
            <>
              <div>
                <label className="block font-semibold text-[var(--gh-muted)]">GitHub URL or Clone Address</label>
                <input
                  required
                  value={cloneUrl}
                  onChange={(e) => setCloneUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo.git"
                  className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--gh-muted)]">Destination Parent Folder on PC</label>
                <input
                  required
                  value={cloneDir}
                  onChange={(e) => setCloneDir(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-[var(--gh-text)]"
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[var(--gh-border)] px-3 py-1.5 text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-[var(--gh-accent)] px-4 py-1.5 font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-50"
            >
              {busy ? 'Working…' : 'Confirm'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
