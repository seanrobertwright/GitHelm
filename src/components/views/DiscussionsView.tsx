import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  MessageSquare,
  MessagesSquare,
  Plus,
  ThumbsUp,
} from 'lucide-react';
import { api, openExternalUrl } from '../../lib/api';
import type { DiscussionComment, DiscussionItem, DiscussionsBundle } from '../../types';
import { MarkdownView } from '../common/MarkdownView';

interface DiscussionsViewProps {
  owner: string;
  repo: string;
  signedIn: boolean;
  onOpenProfile?: (username: string) => void;
}

export function DiscussionsView({
  owner,
  repo,
  signedIn,
  onOpenProfile,
}: DiscussionsViewProps) {
  const [bundle, setBundle] = useState<DiscussionsBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selected, setSelected] = useState<DiscussionItem | null>(null);
  const [comments, setComments] = useState<DiscussionComment[]>([]);
  const [replyBody, setReplyBody] = useState('');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newCategoryId, setNewCategoryId] = useState('');
  const [busy, setBusy] = useState(false);

  const loadDiscussions = () => {
    setLoading(true);
    setError(null);
    api
      .listDiscussions(owner, repo)
      .then((b) => {
        setBundle(b);
        if (b.categories.length > 0 && !newCategoryId) {
          setNewCategoryId(b.categories[0].id);
        }
        if (b.discussions.length > 0 && !selected) {
          setSelected(b.discussions[0]);
        }
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    setSelected(null);
    setComments([]);
    if (!signedIn) {
      setLoading(false);
      return;
    }
    loadDiscussions();
  }, [owner, repo, signedIn]);

  useEffect(() => {
    if (!selected || !signedIn) return;
    api
      .getDiscussionComments(owner, repo, selected.number)
      .then(setComments)
      .catch(() => setComments([]));
  }, [owner, repo, selected?.number, signedIn]);

  if (!signedIn) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-xs text-[var(--gh-muted)]">
        Sign in to browse and participate in GitHub Discussions (GitHub's GraphQL API requires authentication).
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-[var(--gh-subtle)]">
        Loading Discussions for {owner}/{repo}…
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 text-center text-xs text-red-400">
        Could not load Discussions: {error}
      </div>
    );
  }

  if (!bundle || !bundle.enabled) {
    return (
      <div className="mx-auto max-w-lg p-10 text-center text-xs text-[var(--gh-muted)]">
        <MessagesSquare className="mx-auto mb-3 h-8 w-8 text-[var(--gh-subtle)]" />
        <div className="text-sm font-bold text-[var(--gh-text)]">
          Discussions are not enabled on {owner}/{repo}
        </div>
        <p className="mt-1">
          Repository maintainers can enable Discussions in GitHub repository settings.
        </p>
        <button
          type="button"
          onClick={() => openExternalUrl(`https://github.com/${owner}/${repo}/settings`)}
          className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
        >
          <ExternalLink className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
          <span>Open Repo Settings on github.com</span>
        </button>
      </div>
    );
  }

  const visibleDiscussions =
    selectedCategory === 'all'
      ? bundle.discussions
      : bundle.discussions.filter((d) => d.category_name === selectedCategory);

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-6">
      {/* Category Pills + New Discussion Button */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              selectedCategory === 'all'
                ? 'bg-[var(--gh-accent)] text-white'
                : 'bg-[var(--gh-panel)] text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
            }`}
          >
            All ({bundle.discussions.length})
          </button>
          {bundle.categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.name)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                selectedCategory === cat.name
                  ? 'bg-[var(--gh-accent)] text-white'
                  : 'bg-[var(--gh-panel)] text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="flex items-center gap-1 rounded-md bg-[var(--gh-accent)] px-3 py-1.5 font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{creating ? 'Cancel' : 'New Discussion'}</span>
        </button>
      </div>

      {creating && (
        <div className="space-y-2 rounded-xl border border-[var(--gh-accent-border)] bg-[var(--gh-surface)] p-4 text-xs">
          <div className="font-bold text-[var(--gh-text)]">Start a New Discussion</div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Discussion category"
              value={newCategoryId}
              onChange={(e) => setNewCategoryId(e.target.value)}
              className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 text-[var(--gh-text)]"
            >
              {bundle.categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Discussion title…"
              className="flex-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-1.5 text-[var(--gh-text)]"
            />
          </div>
          <textarea
            rows={4}
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            placeholder="Write your question, idea, or announcement (Markdown supported)…"
            className="w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] p-2.5 text-[var(--gh-text)]"
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy || !newTitle.trim() || !newCategoryId}
              onClick={async () => {
                setBusy(true);
                try {
                  const created = await api.createDiscussion(
                    bundle.repo_node_id,
                    newCategoryId,
                    newTitle,
                    newBody,
                  );
                  setBundle((prev) =>
                    prev
                      ? { ...prev, discussions: [created, ...prev.discussions] }
                      : prev,
                  );
                  setSelected(created);
                  setNewTitle('');
                  setNewBody('');
                  setCreating(false);
                } catch (e) {
                  setError(String(e));
                } finally {
                  setBusy(false);
                }
              }}
              className="rounded-md bg-[var(--gh-accent)] px-4 py-1.5 font-semibold text-white disabled:opacity-40"
            >
              Publish Discussion
            </button>
          </div>
        </div>
      )}

      {/* Split List + Thread View */}
      <div className="grid flex-1 grid-cols-1 gap-4 overflow-hidden lg:grid-cols-12">
        <div className="space-y-1.5 overflow-y-auto rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-3 lg:col-span-5">
          {visibleDiscussions.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--gh-subtle)]">
              No discussions in this category yet.
            </div>
          ) : (
            visibleDiscussions.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelected(d)}
                className={`flex w-full flex-col rounded-lg px-3 py-2.5 text-left text-xs transition ${
                  selected?.id === d.id
                    ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                    : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-[var(--gh-text)]">
                    #{d.number} {d.title}
                  </span>
                  {d.is_answered && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" />
                      Answered
                    </span>
                  )}
                </div>
                <div className="tabular-nums mt-1 flex items-center gap-3 text-[11px] text-[var(--gh-subtle)]">
                  <span>{d.category_name}</span>
                  <span>@{d.author_login}</span>
                  <span className="flex items-center gap-0.5">
                    <ThumbsUp className="h-3 w-3" />
                    {d.upvote_count}
                  </span>
                  <span className="flex items-center gap-0.5">
                    <MessageSquare className="h-3 w-3" />
                    {d.comments_count}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="overflow-y-auto rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 lg:col-span-7">
          {!selected ? (
            <div className="py-10 text-center text-xs text-[var(--gh-subtle)]">
              Select a discussion to read the thread.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="flex items-start justify-between gap-2 border-b border-[var(--gh-border)] pb-3">
                <div>
                  <h2 className="text-base font-bold text-[var(--gh-text)]">
                    #{selected.number} {selected.title}
                  </h2>
                  <div className="mt-0.5 text-[11px] text-[var(--gh-subtle)]">
                    Started by{' '}
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(selected.author_login)}
                      className="font-semibold text-[var(--gh-accent)] hover:underline"
                    >
                      @{selected.author_login}
                    </button>{' '}
                    in <span className="text-[var(--gh-text)]">{selected.category_name}</span> ·{' '}
                    {selected.created_at.slice(0, 10)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openExternalUrl(selected.html_url)}
                  className="flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 text-[11px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>github.com</span>
                </button>
              </div>

              <div className="rounded-lg bg-[var(--gh-panel)] p-4">
                <MarkdownView content={selected.body || '*No body text.*'} />
              </div>

              {comments.map((c) => (
                <div
                  key={c.id}
                  className={`rounded-lg border p-3.5 ${
                    c.is_answer
                      ? 'border-emerald-500/40 bg-emerald-500/5'
                      : 'border-[var(--gh-border)]'
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(c.author_login)}
                      className="font-semibold text-[var(--gh-accent)] hover:underline"
                    >
                      @{c.author_login}
                    </button>
                    <div className="flex items-center gap-2 text-[11px] text-[var(--gh-subtle)]">
                      {c.is_answer && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          Marked Answer
                        </span>
                      )}
                      <span>{c.created_at.slice(0, 10)}</span>
                    </div>
                  </div>
                  <MarkdownView content={c.body} />
                </div>
              ))}

              <div className="space-y-2 pt-2">
                <textarea
                  rows={3}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Write a reply to this discussion…"
                  className="w-full rounded-lg border border-[var(--gh-border)] bg-[var(--gh-canvas)] p-2.5 text-[var(--gh-text)]"
                />
                <button
                  type="button"
                  disabled={busy || !replyBody.trim()}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const added = await api.replyToDiscussion(selected.id, replyBody);
                      setComments((prev) => [...prev, added]);
                      setReplyBody('');
                    } catch (e) {
                      setError(String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="rounded-md bg-[var(--gh-accent)] px-3.5 py-1.5 font-semibold text-white disabled:opacity-40"
                >
                  Post Reply
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
