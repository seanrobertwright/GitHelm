import { Keyboard, X } from 'lucide-react';
import type { GlobalRoom } from '../../types';

const CHORD_MAP: Record<string, GlobalRoom> = {
  h: 'home',
  i: 'inbox',
  l: 'local',
  b: 'git-it',
  r: 'repos',
  o: 'org',
  p: 'prs',
  e: 'explore',
  g: 'gists',
  s: 'settings',
};

export function resolveNavigationChord(secondKey: string): GlobalRoom | null {
  return CHORD_MAP[secondKey.toLowerCase()] ?? null;
}

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const GROUPS = [
  {
    title: 'Global Navigation (Press G, then key)',
    items: [
      { keys: 'G  H', desc: 'Morning Briefing (Home)' },
      { keys: 'G  I', desc: 'Smart Triage Inbox' },
      { keys: 'G  L', desc: 'Local Git Workshop' },
      { keys: 'G  B', desc: 'Git-It Bookmarks (my-hits)' },
      { keys: 'G  R', desc: 'Cloud Repositories' },
      { keys: 'G  O', desc: 'Org Command View & Projects v2' },
      { keys: 'G  P', desc: 'Pull Requests Queue' },
      { keys: 'G  E', desc: 'Explore & Trending' },
      { keys: 'G  G', desc: 'Gists & Snippets' },
      { keys: 'G  S', desc: 'Settings & AI Subscriptions' },
    ],
  },
  {
    title: 'Speed & Triage',
    items: [
      { keys: 'Ctrl + K', desc: 'Blood Fuzzy Search & Jump Palette' },
      { keys: '?', desc: 'Open / close this Keyboard Shortcuts overlay' },
      { keys: 'J / K', desc: 'Move selection in Smart Inbox' },
      { keys: 'E', desc: 'Archive / Mark Done in Smart Inbox' },
      { keys: 'Drag Tab', desc: 'Drop any workspace tab onto right edge to Split View' },
    ],
  },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-[var(--gh-accent-border)] bg-[var(--gh-surface)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--gh-border)] pb-3">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--gh-text)]">
            <Keyboard className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>GitHelm Keyboard Chords</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="rounded p-1 text-[var(--gh-subtle)] hover:bg-[var(--gh-panel)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
          {GROUPS.map((group) => (
            <div key={group.title}>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--gh-accent)]">
                {group.title}
              </div>
              <div className="space-y-1.5 text-xs">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-center justify-between gap-2 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5"
                  >
                    <span className="text-[var(--gh-muted)]">{item.desc}</span>
                    <kbd className="shrink-0 rounded border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--gh-text)]">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
