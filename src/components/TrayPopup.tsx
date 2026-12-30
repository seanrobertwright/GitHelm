import React, { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Bookmark, Check, Copy, ExternalLink, LayoutDashboard, Search, X } from 'lucide-react';
import { api, isTauriRuntime, openExternalUrl } from '../lib/api';
import type { GitItHit } from '../types';

export function TrayPopup() {
  const [hits, setHits] = useState<GitItHit[]>([]);
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [copiedRepo, setCopiedRepo] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadHits = () => {
    api
      .getGitItHits()
      .then((doc) => setHits(doc.hits ?? []))
      .catch(() => {});
  };

  useEffect(() => {
    loadHits();
    inputRef.current?.focus();

    let unlisten: (() => void) | null = null;
    if (isTauriRuntime()) {
      listen('githelm://tray-refresh', () => {
        loadHits();
        setQuery('');
        setSelectedIdx(0);
        setTimeout(() => inputRef.current?.focus(), 20);
      }).then((fn) => {
        unlisten = fn;
      });
    }
    return () => {
      unlisten?.();
    };
  }, []);

  const filtered = hits
    .filter((h) => {
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        h.fullName.toLowerCase().includes(q) ||
        (h.description || '').toLowerCase().includes(q) ||
        (h.note || '').toLowerCase().includes(q) ||
        (h.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

  const copyLink = async (hit: GitItHit) => {
    const url = hit.url || `https://github.com/${hit.fullName}`;
    await navigator.clipboard?.writeText(url);
    setCopiedRepo(hit.fullName);
    setTimeout(() => setCopiedRepo(null), 1500);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      api.hideTrayPopup().catch(() => {});
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && filtered[selectedIdx]) {
      e.preventDefault();
      api.openRepoFromTray(filtered[selectedIdx].fullName);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) {
      if (filtered[selectedIdx]) {
        e.preventDefault();
        copyLink(filtered[selectedIdx]);
      }
    }
  };

  return (
    <div
      onKeyDown={handleKeyDown}
      className="flex h-screen w-screen flex-col overflow-hidden border border-[var(--gh-accent-border)] bg-[var(--gh-canvas)] text-[var(--gh-text)] select-none"
    >
      {/* Top Crimson Bar */}
      <div className="flex items-center justify-between border-b border-[var(--gh-border)] bg-[var(--gh-surface)] px-3 py-2">
        <div className="flex items-center gap-2 text-xs font-bold">
          <Bookmark className="h-3.5 w-3.5 text-[var(--gh-accent)]" fill="currentColor" />
          <span className="text-[var(--gh-accent)]">GITHELM</span>
          <span className="text-[var(--gh-muted)]">Quick Hits ({hits.length})</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => api.openMainFromTray('git-it')}
            title="Open full GitHelm Command Deck"
            className="flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-0.5 text-[10px] font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
          >
            <LayoutDashboard className="h-3 w-3 text-[var(--gh-accent)]" />
            <span>Full Deck</span>
          </button>
          <button
            type="button"
            onClick={() => api.hideTrayPopup()}
            aria-label="Hide popup"
            className="rounded p-1 text-[var(--gh-subtle)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Instant Filter Input */}
      <div className="flex items-center gap-2 border-b border-[var(--gh-border)] bg-[var(--gh-surface)] px-3 py-2">
        <Search className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedIdx(0);
          }}
          placeholder="Type to filter Git-It bookmarks, tags, or notes…"
          className="flex-1 bg-transparent text-xs text-[var(--gh-text)] placeholder-[var(--gh-subtle)] focus:outline-none"
        />
      </div>

      {/* Hits List */}
      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {filtered.length === 0 ? (
          <div className="py-16 text-center text-xs text-[var(--gh-subtle)]">
            No matching Git-It bookmarks.
          </div>
        ) : (
          filtered.map((hit, idx) => {
            const active = idx === selectedIdx;
            return (
              <div
                key={hit.fullName}
                onMouseEnter={() => setSelectedIdx(idx)}
                className={`group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                  active
                    ? 'bg-[var(--gh-accent-subtle)] ring-1 ring-[var(--gh-accent-border)]'
                    : 'hover:bg-[var(--gh-panel)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => api.openRepoFromTray(hit.fullName)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--gh-text)]">
                    <span className="truncate">{hit.fullName}</span>
                    {hit.tags && hit.tags[0] && (
                      <span className="rounded bg-[var(--gh-panel)] px-1.5 py-0.5 text-[9px] text-[var(--gh-accent)]">
                        #{hit.tags[0]}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-[var(--gh-muted)]">
                    {hit.note || hit.description || 'No description'}
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => copyLink(hit)}
                    title="Copy GitHub URL (Ctrl+C)"
                    className="rounded p-1 text-[var(--gh-subtle)] hover:bg-[var(--gh-surface)] hover:text-[var(--gh-text)]"
                  >
                    {copiedRepo === hit.fullName ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openExternalUrl(hit.url || `https://github.com/${hit.fullName}`)}
                    title="Open in browser"
                    className="rounded p-1 text-[var(--gh-subtle)] hover:bg-[var(--gh-surface)] hover:text-[var(--gh-text)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Tiny Shortcut Footer */}
      <div className="flex items-center justify-between border-t border-[var(--gh-border)] bg-[var(--gh-surface)] px-3 py-1.5 text-[10px] text-[var(--gh-subtle)]">
        <span>Enter Open in GitHelm · Ctrl+C Copy URL</span>
        <span>Esc Hide</span>
      </div>
    </div>
  );
}
