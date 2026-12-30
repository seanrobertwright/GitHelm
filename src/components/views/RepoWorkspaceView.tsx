import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CircleDot,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Folder,
  GitFork,
  Globe,
  Lock,
  Save,
  Sparkles,
  Star,
  Tag,
  Trash2,
} from 'lucide-react';
import { api, openExternalUrl } from '../../lib/api';
import type {
  CloudFileContent,
  CommentItem,
  FileEntry,
  IssueItem,
  LabelInfo,
  LocalRepoStatus,
  ReleaseItem,
  RepoSection,
  RepoSummary,
} from '../../types';
import { PrReviewPanel } from './PrReviewPanel';
import { ActionsPizzaTracker } from './ActionsPizzaTracker';
import { LocalWorkshopView } from './LocalWorkshopView';
import { MarkdownView } from '../common/MarkdownView';
import { CodeView } from '../common/CodeView';

interface RepoWorkspaceViewProps {
  fullName: string;
  section: RepoSection;
  signedIn: boolean;
  localRepos: LocalRepoStatus[];
  onRefreshLocalRepos: () => Promise<void>;
  onOpenRepo: (fullName: string) => void;
  onRepoDeleted: (fullName: string) => void;
}

export function RepoWorkspaceView({
  fullName,
  section,
  signedIn,
  localRepos,
  onRefreshLocalRepos,
  onOpenRepo,
  onRepoDeleted,
}: RepoWorkspaceViewProps) {
  const [owner = '', repo = ''] = fullName.split('/');
  const [summary, setSummary] = useState<RepoSummary | null>(null);
  const [currentDir, setCurrentDir] = useState('');
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [openFile, setOpenFile] = useState<CloudFileContent | null>(null);
  const [editingCloudFile, setEditingCloudFile] = useState(false);
  const [showRawMarkdown, setShowRawMarkdown] = useState(false);
  const [cloudDraft, setCloudDraft] = useState('');
  const [cloudCommitMsg, setCloudCommitMsg] = useState('');
  const [aiRepoExplain, setAiRepoExplain] = useState<string | null>(null);

  const [issues, setIssues] = useState<IssueItem[]>([]);
  const [repoLabels, setRepoLabels] = useState<LabelInfo[]>([]);
  const [labelPickerOpen, setLabelPickerOpen] = useState(false);
  const [draggedIssueNum, setDraggedIssueNum] = useState<number | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const [selectedIssue, setSelectedIssue] = useState<IssueItem | null>(null);
  const [issueComments, setIssueComments] = useState<CommentItem[]>([]);
  const [replyBody, setReplyBody] = useState('');

  const [releases, setReleases] = useState<ReleaseItem[]>([]);
  const [editDesc, setEditDesc] = useState('');
  const [confirmDeleteText, setConfirmDeleteText] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const matchingLocal =
    localRepos.find(
      (l) =>
        l.remote_full_name?.toLowerCase() === fullName.toLowerCase() ||
        l.name.toLowerCase() === repo.toLowerCase(),
    ) ?? null;

  useEffect(() => {
    if (!owner || !repo) return;
    setCurrentDir('');
    setOpenFile(null);
    setAiRepoExplain(null);
    setStatusMsg(null);
    api
      .getRepoOverview(owner, repo)
      .then((r) => {
        setSummary(r);
        setEditDesc(r.description);
      })
      .catch((e) => setStatusMsg(String(e)));
  }, [owner, repo]);

  useEffect(() => {
    if (!owner || !repo || section !== 'code') return;
    api
      .listRepoFiles(owner, repo, currentDir)
      .then(setFiles)
      .catch(() => setFiles([]));
    if (!currentDir && !openFile) {
      api
        .readCloudFile(owner, repo, '__README__')
        .then((readme) => {
          setOpenFile(readme);
          setCloudDraft(readme.content);
        })
        .catch(() => {});
    }
  }, [owner, repo, section, currentDir]);

  useEffect(() => {
    if (!owner || !repo) return;
    if (section === 'issues' || section === 'kanban') {
      api
        .listIssues(owner, repo, section === 'kanban' ? 'all' : 'open')
        .then((list) => {
          setIssues(list);
          if (list.length > 0 && !selectedIssue) setSelectedIssue(list[0]);
        })
        .catch(() => setIssues([]));
      api
        .listRepoLabels(owner, repo)
        .then(setRepoLabels)
        .catch(() => setRepoLabels([]));
    } else if (section === 'releases') {
      api
        .getReleases(owner, repo)
        .then(setReleases)
        .catch(() => setReleases([]));
    }
  }, [owner, repo, section]);

  useEffect(() => {
    if (!selectedIssue || section !== 'issues') return;
    api
      .getIssueThread(owner, repo, selectedIssue.number)
      .then(setIssueComments)
      .catch(() => setIssueComments([]));
  }, [owner, repo, selectedIssue?.number, section]);

  if (section === 'prs') {
    return <PrReviewPanel owner={owner} repo={repo} signedIn={signedIn} />;
  }

  if (section === 'checks') {
    return <ActionsPizzaTracker owner={owner} repo={repo} signedIn={signedIn} />;
  }

  if (section === 'local-changes') {
    return (
      <LocalWorkshopView
        localRepos={localRepos}
        selectedRepoPath={matchingLocal?.path ?? null}
        onSelectRepoPath={() => {}}
        onRefreshLocalRepos={onRefreshLocalRepos}
        onOpenCloudRepo={onOpenRepo}
      />
    );
  }

  const handleExplainRepo = async () => {
    setBusy(true);
    try {
      const readmePreview = openFile?.content.slice(0, 3500) || summary?.description || '';
      const res = await api.askAi(
        `Explain the GitHub repository "${fullName}" in clear, everyday plain English (zero jargon):\n1. What problem it solves\n2. Who it is for & how it works\n3. Quickest way to try or run it\n\nREADME / Description:\n${readmePreview}`,
      );
      setAiRepoExplain(res.answer);
    } catch (e) {
      setStatusMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCloudEdit = async () => {
    if (!openFile) return;
    setBusy(true);
    try {
      const newSha = await api.saveCloudFile(
        owner,
        repo,
        openFile.path,
        cloudDraft,
        openFile.sha,
        cloudCommitMsg || `Update ${openFile.name} via GitHelm`,
      );
      setOpenFile({ ...openFile, content: cloudDraft, sha: newSha });
      setEditingCloudFile(false);
      setCloudCommitMsg('');
      setStatusMsg(`Committed ${openFile.path} directly to GitHub!`);
    } catch (e) {
      setStatusMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      {/* Top Repository Identity Strip */}
      {summary && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--gh-border)] bg-[var(--gh-surface)] px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-lg font-bold text-[var(--gh-text)]">{summary.full_name}</h1>
              <span
                className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  summary.private
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {summary.private ? <Lock className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
                {summary.private ? 'Private' : 'Public'}
              </span>
            </div>
            {summary.description && (
              <p className="mt-0.5 text-xs text-[var(--gh-muted)]">{summary.description}</p>
            )}
          </div>

          <div className="tabular-nums flex items-center gap-3 text-xs">
            <span className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 text-amber-300">
              <Star className="h-3.5 w-3.5" fill="currentColor" />
              {summary.stargazers_count.toLocaleString()}
            </span>
            <span className="flex items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 text-[var(--gh-muted)]">
              <GitFork className="h-3.5 w-3.5" />
              {summary.forks_count.toLocaleString()}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={handleExplainRepo}
              className="flex items-center gap-1.5 rounded-md border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-3 py-1.5 font-semibold text-[var(--gh-accent)] hover:brightness-110"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Explain Repo in Plain English</span>
            </button>
          </div>
        </div>
      )}

      {statusMsg && (
        <div className="border-b border-[var(--gh-accent-border)] bg-[var(--gh-panel)] px-6 py-2 text-xs text-[var(--gh-text)]">
          {statusMsg}
        </div>
      )}

      {aiRepoExplain && (
        <div className="mx-6 mt-4 rounded-xl border border-[var(--gh-accent-border)] bg-[var(--gh-surface)] p-4 text-xs">
          <div className="mb-1 font-bold text-[var(--gh-accent)]">Plain-English Repo Guide</div>
          <MarkdownView content={aiRepoExplain} />
        </div>
      )}

      {/* SECTION: CODE & CLOUD QUICK-EDIT */}
      {section === 'code' && (
        <div className="grid flex-1 grid-cols-1 gap-4 p-6 lg:grid-cols-12">
          <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-3 lg:col-span-4">
            <div className="mb-2 flex items-center justify-between px-1 text-xs font-semibold text-[var(--gh-text)]">
              <span>Files {currentDir ? `/${currentDir}` : '/'}</span>
              {currentDir && (
                <button
                  type="button"
                  onClick={() =>
                    setCurrentDir(currentDir.includes('/') ? currentDir.slice(0, currentDir.lastIndexOf('/')) : '')
                  }
                  className="text-[var(--gh-accent)] hover:underline"
                >
                  ← Up
                </button>
              )}
            </div>
            <div className="space-y-0.5">
              {files.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  onClick={async () => {
                    if (entry.kind === 'dir') {
                      setCurrentDir(entry.path);
                    } else {
                      const f = await api.readCloudFile(owner, repo, entry.path);
                      setOpenFile(f);
                      setCloudDraft(f.content);
                      setEditingCloudFile(false);
                    }
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]"
                >
                  {entry.kind === 'dir' ? (
                    <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--gh-accent)]" />
                  ) : (
                    <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--gh-subtle)]" />
                  )}
                  <span className="truncate">{entry.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] lg:col-span-8">
            <div className="flex items-center justify-between border-b border-[var(--gh-border)] px-4 py-2.5 text-xs">
              <span className="font-mono font-semibold text-[var(--gh-text)]">
                {openFile ? openFile.path : 'Select a file'}
              </span>
              <div className="flex items-center gap-1.5">
                {openFile && /\.mdx?$/i.test(openFile.name) && !editingCloudFile && (
                  <button
                    type="button"
                    onClick={() => setShowRawMarkdown((v) => !v)}
                    className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[11px] font-medium text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                  >
                    {showRawMarkdown ? 'Rendered' : 'Raw'}
                  </button>
                )}
                {openFile && signedIn && (
                  <button
                    type="button"
                    onClick={() => setEditingCloudFile((v) => !v)}
                    className="flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 font-medium text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                    <span>{editingCloudFile ? 'Cancel Edit' : 'Quick-Edit in Cloud'}</span>
                  </button>
                )}
              </div>
            </div>

            {editingCloudFile && openFile ? (
              <div className="flex flex-1 flex-col gap-2 p-4">
                <textarea
                  rows={18}
                  value={cloudDraft}
                  onChange={(e) => setCloudDraft(e.target.value)}
                  className="w-full flex-1 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-canvas)] p-3 font-mono text-xs text-[var(--gh-text)]"
                />
                <div className="flex gap-2">
                  <input
                    value={cloudCommitMsg}
                    onChange={(e) => setCloudCommitMsg(e.target.value)}
                    placeholder={`Update ${openFile.name}`}
                    className="flex-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-1.5 text-xs text-[var(--gh-text)]"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveCloudEdit}
                    className="flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-4 py-1.5 text-xs font-semibold text-white"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Commit to GitHub</span>
                  </button>
                </div>
              </div>
            ) : !openFile ? (
              <div className="p-8 text-center text-xs text-[var(--gh-subtle)]">
                Select any file on the left to inspect its contents.
              </div>
            ) : /\.mdx?$/i.test(openFile.name) && !showRawMarkdown ? (
              <div className="max-h-[65vh] overflow-auto p-5">
                <MarkdownView content={openFile.content} />
              </div>
            ) : (
              <CodeView filename={openFile.name} content={openFile.content} />
            )}
          </div>
        </div>
      )}

      {/* SECTION: ISSUES */}
      {section === 'issues' && (
        <div className="grid flex-1 grid-cols-1 gap-4 p-6 lg:grid-cols-12">
          <div className="space-y-1.5 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-3 lg:col-span-5">
            {issues.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--gh-subtle)]">No open issues!</div>
            ) : (
              issues.map((iss) => (
                <button
                  key={iss.number}
                  type="button"
                  onClick={() => setSelectedIssue(iss)}
                  className={`flex w-full flex-col rounded-lg px-3 py-2 text-left text-xs ${
                    selectedIssue?.number === iss.number
                      ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                      : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--gh-text)]">
                    <CircleDot className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span className="truncate">#{iss.number} {iss.title}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--gh-subtle)]">
                    by @{iss.user_login} · {iss.comments_count} comments
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 lg:col-span-7">
            {!selectedIssue ? (
              <div className="py-10 text-center text-xs text-[var(--gh-subtle)]">Select an issue to view thread.</div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="flex items-start justify-between gap-2 border-b border-[var(--gh-border)] pb-3">
                  <div>
                    <h2 className="text-base font-bold text-[var(--gh-text)]">
                      #{selectedIssue.number} {selectedIssue.title}
                    </h2>
                    <div className="text-[11px] text-[var(--gh-subtle)]">
                      Opened by @{selectedIssue.user_login} · state: {selectedIssue.state}
                    </div>
                  </div>
                  {signedIn && (
                    <div className="relative flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setLabelPickerOpen((v) => !v)}
                        className="flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
                      >
                        <Tag className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                        <span>Labels</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = selectedIssue.state === 'open' ? 'closed' : 'open';
                          const updated = await api.toggleIssueState(owner, repo, selectedIssue.number, next);
                          setSelectedIssue(updated);
                          setIssues((prev) => prev.map((i) => (i.number === updated.number ? updated : i)));
                        }}
                        className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 font-semibold text-[var(--gh-text)]"
                      >
                        {selectedIssue.state === 'open' ? 'Close Issue' : 'Reopen Issue'}
                      </button>

                      {labelPickerOpen && (
                        <div className="absolute right-0 top-full z-20 mt-1 w-60 rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-surface)] p-2 shadow-xl">
                          <div className="mb-1.5 px-1 text-[10px] font-bold uppercase text-[var(--gh-subtle)]">
                            Toggle Repository Labels
                          </div>
                          <div className="max-h-56 space-y-1 overflow-y-auto">
                            {repoLabels.length === 0 ? (
                              <div className="px-2 py-2 text-[11px] text-[var(--gh-subtle)]">No labels found.</div>
                            ) : (
                              repoLabels.map((lbl) => {
                                const has = selectedIssue.labels.some((l) => l.name === lbl.name);
                                return (
                                  <button
                                    key={lbl.name}
                                    type="button"
                                    onClick={async () => {
                                      const nextNames = has
                                        ? selectedIssue.labels.filter((l) => l.name !== lbl.name).map((l) => l.name)
                                        : [...selectedIssue.labels.map((l) => l.name), lbl.name];
                                      const updated = await api.updateIssueLabels(
                                        owner,
                                        repo,
                                        selectedIssue.number,
                                        nextNames,
                                      );
                                      setSelectedIssue(updated);
                                      setIssues((prev) =>
                                        prev.map((i) => (i.number === updated.number ? updated : i)),
                                      );
                                    }}
                                    className={`flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] ${
                                      has ? 'bg-[var(--gh-accent-subtle)] font-semibold text-[var(--gh-text)]' : 'hover:bg-[var(--gh-panel)] text-[var(--gh-muted)]'
                                    }`}
                                  >
                                    <span className="flex items-center gap-1.5 truncate">
                                      <span
                                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                                        style={{ backgroundColor: `#${lbl.color || 'dc2626'}` }}
                                      />
                                      <span className="truncate">{lbl.name}</span>
                                    </span>
                                    {has && <CheckCircle2 className="h-3 w-3 shrink-0 text-[var(--gh-accent)]" />}
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {selectedIssue.labels.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedIssue.labels.map((lbl) => (
                      <span
                        key={lbl.name}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-0.5 text-[10px] font-semibold text-[var(--gh-text)]"
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: `#${lbl.color || 'dc2626'}` }}
                        />
                        {lbl.name}
                      </span>
                    ))}
                  </div>
                )}

                <div className="rounded-lg bg-[var(--gh-panel)] p-4">
                  <MarkdownView content={selectedIssue.body || '*No description provided.*'} />
                </div>

                {issueComments.map((c) => (
                  <div key={c.id} className="rounded-lg border border-[var(--gh-border)] p-3.5">
                    <div className="mb-1 font-semibold text-[var(--gh-muted)]">@{c.user_login}</div>
                    <MarkdownView content={c.body} />
                  </div>
                ))}

                {signedIn && (
                  <div className="space-y-2 pt-2">
                    <textarea
                      rows={3}
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder="Write a reply…"
                      className="w-full rounded-lg border border-[var(--gh-border)] bg-[var(--gh-canvas)] p-2.5 text-[var(--gh-text)]"
                    />
                    <button
                      type="button"
                      disabled={!replyBody.trim()}
                      onClick={async () => {
                        const added = await api.postIssueComment(owner, repo, selectedIssue.number, replyBody);
                        setIssueComments((prev) => [...prev, added]);
                        setReplyBody('');
                      }}
                      className="rounded-md bg-[var(--gh-accent)] px-3.5 py-1.5 font-semibold text-white disabled:opacity-40"
                    >
                      Comment
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION: INTERACTIVE DRAG-AND-DROP KANBAN BOARD */}
      {section === 'kanban' && (
        <div className="grid grid-cols-1 gap-4 p-6 md:grid-cols-3">
          {[
            {
              id: 'todo' as const,
              title: 'Open / To Do',
              items: issues.filter(
                (i) => i.state === 'open' && !i.labels.some((l) => /progress|doing|review/i.test(l.name)),
              ),
            },
            {
              id: 'progress' as const,
              title: 'In Progress / Review',
              items: issues.filter(
                (i) => i.state === 'open' && i.labels.some((l) => /progress|doing|review/i.test(l.name)),
              ),
            },
            {
              id: 'done' as const,
              title: 'Done / Closed',
              items: issues.filter((i) => i.state === 'closed'),
            },
          ].map((col) => (
            <div
              key={col.id}
              onDragOver={(e) => {
                if (!signedIn) return;
                e.preventDefault();
                setDragOverCol(col.id);
              }}
              onDragLeave={() => setDragOverCol(null)}
              onDrop={async (e) => {
                e.preventDefault();
                setDragOverCol(null);
                if (!signedIn || draggedIssueNum == null) return;
                const target = issues.find((i) => i.number === draggedIssueNum);
                setDraggedIssueNum(null);
                if (!target) return;
                try {
                  if (col.id === 'done') {
                    const updated = await api.toggleIssueState(owner, repo, target.number, 'closed');
                    setIssues((prev) => prev.map((i) => (i.number === updated.number ? updated : i)));
                    setStatusMsg(`Moved #${target.number} to Done (closed on GitHub).`);
                  } else if (col.id === 'progress') {
                    if (target.state !== 'open') {
                      await api.toggleIssueState(owner, repo, target.number, 'open');
                    }
                    const nextLabels = Array.from(
                      new Set([...target.labels.map((l) => l.name), 'in progress']),
                    );
                    const updated = await api.updateIssueLabels(owner, repo, target.number, nextLabels);
                    setIssues((prev) => prev.map((i) => (i.number === updated.number ? updated : i)));
                    setStatusMsg(`Moved #${target.number} to In Progress.`);
                  } else {
                    if (target.state !== 'open') {
                      await api.toggleIssueState(owner, repo, target.number, 'open');
                    }
                    const nextLabels = target.labels
                      .map((l) => l.name)
                      .filter((n) => !/progress|doing|review/i.test(n));
                    const updated = await api.updateIssueLabels(owner, repo, target.number, nextLabels);
                    setIssues((prev) => prev.map((i) => (i.number === updated.number ? updated : i)));
                    setStatusMsg(`Moved #${target.number} back to Open / To Do.`);
                  }
                } catch (err) {
                  setStatusMsg(String(err));
                }
              }}
              className={`rounded-xl border p-3.5 transition ${
                dragOverCol === col.id
                  ? 'border-[var(--gh-accent)] bg-[var(--gh-accent-subtle)]'
                  : 'border-[var(--gh-border)] bg-[var(--gh-surface)]'
              }`}
            >
              <div className="mb-3 flex items-center justify-between text-xs font-bold text-[var(--gh-text)]">
                <span>{col.title}</span>
                <span className="rounded bg-[var(--gh-panel)] px-2 py-0.5 text-[11px] text-[var(--gh-muted)]">
                  {col.items.length}
                </span>
              </div>
              <div className="space-y-2">
                {col.items.slice(0, 25).map((item) => (
                  <div
                    key={item.id}
                    draggable={signedIn}
                    onDragStart={() => setDraggedIssueNum(item.number)}
                    onDragEnd={() => {
                      setDraggedIssueNum(null);
                      setDragOverCol(null);
                    }}
                    title={signedIn ? 'Drag card to another column to update status on GitHub' : undefined}
                    className={`rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] p-2.5 text-xs transition hover:border-[var(--gh-accent-border)] ${
                      signedIn ? 'cursor-grab active:cursor-grabbing' : ''
                    }`}
                  >
                    <div className="font-semibold text-[var(--gh-text)]">
                      #{item.number} {item.title}
                    </div>
                    {item.labels.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {item.labels.map((lbl) => (
                          <span
                            key={lbl.name}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-semibold text-[var(--gh-muted)] bg-[var(--gh-surface)]"
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: `#${lbl.color || 'dc2626'}` }}
                            />
                            {lbl.name}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--gh-subtle)]">
                      <span>@{item.user_login}</span>
                      {item.state === 'closed' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SECTION: RELEASES */}
      {section === 'releases' && (
        <div className="mx-auto w-full max-w-5xl space-y-3 p-6">
          {releases.length === 0 ? (
            <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-10 text-center text-xs text-[var(--gh-subtle)]">
              No releases published yet.
            </div>
          ) : (
            releases.map((rel) => (
              <div
                key={rel.id}
                className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[var(--gh-text)]">
                    {rel.name} <span className="text-[var(--gh-accent)]">({rel.tag_name})</span>
                  </h3>
                  <span className="text-[11px] text-[var(--gh-subtle)]">{rel.published_at.slice(0, 10)}</span>
                </div>
                {rel.body && (
                  <div className="mt-2 max-h-64 overflow-y-auto rounded bg-[var(--gh-panel)] p-3.5">
                    <MarkdownView content={rel.body} />
                  </div>
                )}
                {rel.assets.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {rel.assets.map((asset) => (
                      <button
                        key={asset.name}
                        type="button"
                        onClick={() => openExternalUrl(asset.browser_download_url)}
                        className="flex items-center gap-1.5 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
                      >
                        <Download className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                        <span>{asset.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* SECTION: REPO CONTROLS (Private <-> Public Launch Switch, Fork, Description, Delete) */}
      {section === 'controls' && summary && (
        <div className="mx-auto w-full max-w-3xl space-y-4 p-6 text-xs">
          <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5 space-y-3">
            <h2 className="text-sm font-bold text-[var(--gh-text)]">Repository Actions & Launch Switch</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!signedIn || busy}
                onClick={async () => {
                  const forked = await api.forkRepo(owner, repo);
                  onOpenRepo(forked.full_name);
                }}
                className="flex items-center gap-1.5 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-2 font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
              >
                <GitFork className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                <span>Fork Repository</span>
              </button>

              <button
                type="button"
                disabled={!signedIn || busy}
                onClick={async () => {
                  const updated = await api.updateRepo(owner, repo, { private: !summary.private });
                  setSummary(updated);
                  setStatusMsg(
                    `Flipped ${updated.full_name} to ${updated.private ? 'PRIVATE' : 'PUBLIC'}!`,
                  );
                }}
                className="flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-3.5 py-2 font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
              >
                {summary.private ? <Globe className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                <span>
                  {summary.private ? 'Flip Repository to PUBLIC (Launch!)' : 'Make Repository Private'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => openExternalUrl(`https://github.com/${fullName}/settings`)}
                className="flex items-center gap-1.5 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-2 text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Advanced Settings on github.com ↗</span>
              </button>
            </div>

            <div className="pt-2">
              <label className="block font-semibold text-[var(--gh-muted)]">Repository Description</label>
              <div className="mt-1 flex gap-2">
                <input
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="flex-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-1.5 text-[var(--gh-text)]"
                />
                <button
                  type="button"
                  disabled={!signedIn || busy}
                  onClick={async () => {
                    const updated = await api.updateRepo(owner, repo, { description: editDesc });
                    setSummary(updated);
                    setStatusMsg('Updated description!');
                  }}
                  className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 font-semibold text-[var(--gh-text)]"
                >
                  Save
                </button>
              </div>
            </div>
          </div>

          {signedIn && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-5 space-y-2">
              <h3 className="text-sm font-bold text-red-400">Danger Zone: Delete Repository</h3>
              <p className="text-[var(--gh-muted)]">
                Type <code>{summary.full_name}</code> to permanently delete this repository from GitHub.
              </p>
              <div className="flex gap-2">
                <input
                  value={confirmDeleteText}
                  onChange={(e) => setConfirmDeleteText(e.target.value)}
                  placeholder={summary.full_name}
                  className="flex-1 rounded-md border border-red-500/40 bg-[var(--gh-canvas)] px-3 py-1.5 text-[var(--gh-text)]"
                />
                <button
                  type="button"
                  disabled={confirmDeleteText !== summary.full_name}
                  onClick={async () => {
                    await api.deleteRepo(owner, repo);
                    onRepoDeleted(summary.full_name);
                  }}
                  className="flex items-center gap-1 rounded-md bg-red-600 px-3 py-1.5 font-semibold text-white disabled:opacity-30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Forever</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
