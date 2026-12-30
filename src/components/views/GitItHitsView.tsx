import React, { useState } from 'react';
import { Bookmark, ExternalLink, Pin, Plus, Search, Tag, Trash2 } from 'lucide-react';
import { openExternalUrl } from '../../lib/api';
import type { GitItHit } from '../../types';

interface GitItHitsViewProps {
  hits: GitItHit[];
  repoName: string;
  signedIn: boolean;
  onOpenRepoInApp: (fullName: string) => void;
  onSaveHit: (hit: GitItHit) => Promise<void>;
  onDeleteHit: (fullName: string) => Promise<void>;
  onOpenSignIn: () => void;
}

export function GitItHitsView({
  hits,
  repoName,
  signedIn,
  onOpenRepoInApp,
  onSaveHit,
  onDeleteHit,
  onOpenSignIn,
}: GitItHitsViewProps) {
  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [quickRepo, setQuickRepo] = useState('');
  const [quickTags, setQuickTags] = useState('');
  const [quickNote, setQuickNote] = useState('');
  const [editingRepo, setEditingRepo] = useState<string | null>(null);
  const [editTags, setEditTags] = useState('');
  const [editCollection, setEditCollection] = useState('');
  const [editNote, setEditNote] = useState('');
  const [busy, setBusy] = useState(false);

  const allTags = Array.from(
    new Set(hits.flatMap((h) => h.tags ?? []).map((t) => t.trim()).filter(Boolean)),
  ).sort();

  const filtered = hits
    .filter((h) => {
      if (selectedTag === '__pinned__') return Boolean(h.pinned);
      if (selectedTag !== 'all') return (h.tags ?? []).includes(selectedTag);
      return true;
    })
    .filter((h) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        h.fullName.toLowerCase().includes(q) ||
        (h.description || '').toLowerCase().includes(q) ||
        (h.note || '').toLowerCase().includes(q) ||
        (h.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickRepo.includes('/')) return;
    setBusy(true);
    try {
      await onSaveHit({
        fullName: quickRepo.trim(),
        url: `https://github.com/${quickRepo.trim()}`,
        description: '',
        addedAt: new Date().toISOString(),
        tags: quickTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        note: quickNote.trim(),
      });
      setQuickRepo('');
      setQuickTags('');
      setQuickNote('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--gh-accent)]">
            <Bookmark className="h-4 w-4" />
            <span>Git-It Cloud Bookmarks ({repoName}/hits.json)</span>
          </div>
          <h1 className="mt-1 text-lg font-bold text-[var(--gh-text)]">
            Every repo you clipped in Chrome or GitHelm — 100% synced
          </h1>
          <p className="text-xs text-[var(--gh-muted)]">
            Backward-compatible with your Git-It Chrome extension and Windows tray app, supercharged with tags, notes & pins.
          </p>
        </div>

        {!signedIn && (
          <button
            type="button"
            onClick={onOpenSignIn}
            className="rounded-md bg-[var(--gh-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
          >
            Sign In to Sync {repoName}
          </button>
        )}
      </div>

      {/* Quick Clip Bar */}
      {signedIn && (
        <form
          onSubmit={handleQuickAdd}
          className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-3.5 sm:grid-cols-12"
        >
          <input
            required
            value={quickRepo}
            onChange={(e) => setQuickRepo(e.target.value)}
            placeholder="owner/repo (e.g. anomalyco/blood)"
            className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-xs text-[var(--gh-text)] sm:col-span-3"
          />
          <input
            value={quickTags}
            onChange={(e) => setQuickTags(e.target.value)}
            placeholder="Tags (comma-separated: ai, rust, ui)"
            className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-xs text-[var(--gh-text)] sm:col-span-3"
          />
          <input
            value={quickNote}
            onChange={(e) => setQuickNote(e.target.value)}
            placeholder="Personal note (why you saved it)…"
            className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2 text-xs text-[var(--gh-text)] sm:col-span-4"
          />
          <button
            type="submit"
            disabled={busy || !quickRepo.includes('/')}
            className="flex items-center justify-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-3 py-2 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-40 sm:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Git It!</span>
          </button>
        </form>
      )}

      {/* Search & Tag Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedTag('all')}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              selectedTag === 'all'
                ? 'bg-[var(--gh-accent)] text-white'
                : 'bg-[var(--gh-panel)] text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
            }`}
          >
            All ({hits.length})
          </button>
          <button
            type="button"
            onClick={() => setSelectedTag('__pinned__')}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              selectedTag === '__pinned__'
                ? 'bg-[var(--gh-accent)] text-white'
                : 'bg-[var(--gh-panel)] text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
            }`}
          >
            Pinned
          </button>
          {allTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedTag(tag)}
              className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                selectedTag === tag
                  ? 'bg-[var(--gh-accent)] text-white'
                  : 'bg-[var(--gh-panel)] text-[var(--gh-muted)] hover:text-[var(--gh-text)]'
              }`}
            >
              #{tag}
            </button>
          ))}
        </div>

        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--gh-subtle)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter saved hits…"
            className="w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-surface)] py-1.5 pl-8 pr-3 text-xs text-[var(--gh-text)]"
          />
        </div>
      </div>

      {/* Hits List */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {filtered.map((hit) => {
          const isEditing = editingRepo === hit.fullName;
          return (
            <div
              key={hit.fullName}
              className="flex flex-col justify-between rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 transition hover:border-[var(--gh-accent-border)]"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenRepoInApp(hit.fullName)}
                    className="text-left text-sm font-bold text-[var(--gh-text)] hover:text-[var(--gh-accent)]"
                  >
                    {hit.fullName}
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onSaveHit({ ...hit, pinned: !hit.pinned })}
                      title={hit.pinned ? 'Unpin' : 'Pin to top'}
                      aria-label={hit.pinned ? 'Unpin bookmark' : 'Pin bookmark'}
                      className={`rounded p-1 ${
                        hit.pinned ? 'text-[var(--gh-accent)]' : 'text-[var(--gh-subtle)] hover:text-[var(--gh-text)]'
                      }`}
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRepo(isEditing ? null : hit.fullName);
                        setEditTags((hit.tags ?? []).join(', '));
                        setEditCollection(hit.collection ?? '');
                        setEditNote(hit.note ?? '');
                      }}
                      title="Edit tags & personal note"
                      aria-label="Edit tags and note"
                      className="rounded p-1 text-[var(--gh-subtle)] hover:text-[var(--gh-text)]"
                    >
                      <Tag className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openExternalUrl(hit.url || `https://github.com/${hit.fullName}`)}
                      title="Open on github.com"
                      aria-label="Open on github.com"
                      className="rounded p-1 text-[var(--gh-subtle)] hover:text-[var(--gh-text)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteHit(hit.fullName)}
                      title="Remove from hits.json"
                      aria-label={`Remove ${hit.fullName}`}
                      className="rounded p-1 text-[var(--gh-subtle)] hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {hit.description && (
                  <p className="mt-1 text-xs text-[var(--gh-muted)]">{hit.description}</p>
                )}

                {hit.note && !isEditing && (
                  <div className="mt-2 rounded-md border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-2.5 py-1.5 text-xs text-[var(--gh-text)]">
                    <strong>Note:</strong> {hit.note}
                  </div>
                )}

                {isEditing && (
                  <div className="mt-3 space-y-2 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] p-3 text-xs">
                    <input
                      value={editTags}
                      onChange={(e) => setEditTags(e.target.value)}
                      placeholder="Tags (comma-separated)"
                      className="w-full rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 text-[var(--gh-text)]"
                    />
                    <input
                      value={editCollection}
                      onChange={(e) => setEditCollection(e.target.value)}
                      placeholder="Collection / Folder (e.g. Inspiration)"
                      className="w-full rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 text-[var(--gh-text)]"
                    />
                    <textarea
                      rows={2}
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      placeholder="Personal note…"
                      className="w-full rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 text-[var(--gh-text)]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingRepo(null)}
                        className="rounded px-2.5 py-1 text-[var(--gh-muted)]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await onSaveHit({
                            ...hit,
                            tags: editTags
                              .split(',')
                              .map((t) => t.trim())
                              .filter(Boolean),
                            collection: editCollection.trim(),
                            note: editNote.trim(),
                          });
                          setEditingRepo(null);
                        }}
                        className="rounded bg-[var(--gh-accent)] px-3 py-1 font-semibold text-white"
                      >
                        Save to hits.json
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--gh-subtle)]">
                <div className="flex flex-wrap gap-1">
                  {hit.collection && (
                    <span className="rounded bg-[var(--gh-panel)] px-2 py-0.5 font-medium text-[var(--gh-text)]">
                      {hit.collection}
                    </span>
                  )}
                  {(hit.tags ?? []).map((t) => (
                    <span
                      key={t}
                      className="rounded bg-[var(--gh-accent-subtle)] px-1.5 py-0.5 text-[var(--gh-accent)]"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
                <span>{hit.addedAt ? hit.addedAt.slice(0, 10) : ''}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
