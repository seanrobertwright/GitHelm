import { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, FileText, RefreshCw, Search } from 'lucide-react';
import { api, openExternalUrl } from '../../lib/api';
import type { WikiPage } from '../../types';
import { MarkdownView } from '../common/MarkdownView';

interface WikiViewProps {
  owner: string;
  repo: string;
}

export function WikiView({ owner, repo }: WikiViewProps) {
  const [pages, setPages] = useState<WikiPage[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>('');
  const [filter, setFilter] = useState('');
  const [showRaw, setShowRaw] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    api
      .listWikiPages(owner, repo)
      .then((list) => {
        setPages(list);
        if (list.length > 0) {
          setSelectedSlug((cur) => (list.some((p) => p.slug === cur) ? cur : list[0].slug));
        }
      })
      .catch(() => setPages([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    setSelectedSlug('');
    load();
  }, [owner, repo]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-[var(--gh-subtle)]">
        Syncing Wiki pages for {owner}/{repo}…
      </div>
    );
  }

  if (pages.length === 0) {
    return (
      <div className="mx-auto max-w-lg p-10 text-center text-xs text-[var(--gh-muted)]">
        <BookOpen className="mx-auto mb-3 h-8 w-8 text-[var(--gh-subtle)]" />
        <div className="text-sm font-bold text-[var(--gh-text)]">
          No Wiki pages found for {owner}/{repo}
        </div>
        <p className="mt-1">
          This repository either does not have a GitHub Wiki enabled or has no published wiki pages yet.
        </p>
        <button
          type="button"
          onClick={() => openExternalUrl(`https://github.com/${owner}/${repo}/wiki`)}
          className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
        >
          <ExternalLink className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
          <span>Open Wiki on github.com</span>
        </button>
      </div>
    );
  }

  const visiblePages = filter.trim()
    ? pages.filter(
        (p) =>
          p.title.toLowerCase().includes(filter.trim().toLowerCase()) ||
          p.content.toLowerCase().includes(filter.trim().toLowerCase()),
      )
    : pages;

  const activePage = pages.find((p) => p.slug === selectedSlug) ?? pages[0];

  return (
    <div className="grid h-full grid-cols-1 gap-4 overflow-hidden p-6 lg:grid-cols-12">
      {/* Wiki Sidebar TOC */}
      <div className="flex flex-col rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-3 lg:col-span-4">
        <div className="mb-2 flex items-center justify-between px-1 text-xs font-bold text-[var(--gh-text)]">
          <span className="flex items-center gap-1.5">
            <BookOpen className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
            Wiki Pages ({pages.length})
          </span>
          <button
            type="button"
            onClick={load}
            title="Refresh wiki pages"
            className="rounded p-1 text-[var(--gh-subtle)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mb-2 flex items-center gap-1.5 rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2 py-1 text-xs">
          <Search className="h-3.5 w-3.5 text-[var(--gh-subtle)]" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter wiki pages…"
            className="w-full bg-transparent text-[var(--gh-text)] placeholder-[var(--gh-subtle)] focus:outline-none"
          />
        </div>

        <div className="flex-1 space-y-0.5 overflow-y-auto">
          {visiblePages.map((p) => (
            <button
              key={p.slug}
              type="button"
              onClick={() => setSelectedSlug(p.slug)}
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                activePage.slug === p.slug
                  ? 'bg-[var(--gh-accent-subtle)] font-semibold text-[var(--gh-text)] ring-1 ring-[var(--gh-accent-border)]'
                  : 'text-[var(--gh-muted)] hover:bg-[var(--gh-panel)] hover:text-[var(--gh-text)]'
              }`}
            >
              <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--gh-accent)]" />
              <span className="truncate">{p.title}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Wiki Page Reader */}
      <div className="flex flex-col overflow-hidden rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] lg:col-span-8">
        <div className="flex items-center justify-between border-b border-[var(--gh-border)] px-4 py-2.5 text-xs">
          <h2 className="font-bold text-[var(--gh-text)]">{activePage.title}</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[11px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
            >
              {showRaw ? 'Rendered' : 'Raw'}
            </button>
            <button
              type="button"
              onClick={() =>
                openExternalUrl(
                  `https://github.com/${owner}/${repo}/wiki/${encodeURIComponent(activePage.slug)}`,
                )
              }
              className="flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 text-[11px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
            >
              <ExternalLink className="h-3 w-3" />
              <span>Edit on github.com</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {showRaw ? (
            <pre className="whitespace-pre-wrap font-mono text-xs text-[var(--gh-muted)]">
              {activePage.content}
            </pre>
          ) : (
            <MarkdownView content={activePage.content} />
          )}
        </div>
      </div>
    </div>
  );
}
