import { useState } from 'react';
import type { ReactionCounts } from '../../types';

const REACTION_OPTIONS: Array<{
  apiKey: string;
  field: keyof Omit<ReactionCounts, 'total_count'>;
  emoji: string;
  label: string;
}> = [
  { apiKey: '+1', field: 'plus_one', emoji: '👍', label: 'Thumbs up' },
  { apiKey: 'heart', field: 'heart', emoji: '❤️', label: 'Heart' },
  { apiKey: 'rocket', field: 'rocket', emoji: '🚀', label: 'Rocket' },
  { apiKey: 'hooray', field: 'hooray', emoji: '🎉', label: 'Hooray' },
  { apiKey: 'eyes', field: 'eyes', emoji: '👀', label: 'Eyes' },
];

interface ReactionBarProps {
  counts?: ReactionCounts;
  signedIn: boolean;
  onReact: (content: string) => Promise<void>;
}

export function ReactionBar({ counts, signedIn, onReact }: ReactionBarProps) {
  const [localBump, setLocalBump] = useState<Record<string, number>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const handleClick = async (apiKey: string) => {
    if (!signedIn || busyKey) return;
    setBusyKey(apiKey);
    try {
      await onReact(apiKey);
      setLocalBump((prev) => ({ ...prev, [apiKey]: (prev[apiKey] ?? 0) + 1 }));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {REACTION_OPTIONS.map((opt) => {
        const base = counts ? counts[opt.field] : 0;
        const total = base + (localBump[opt.apiKey] ?? 0);
        const reacted = (localBump[opt.apiKey] ?? 0) > 0;
        return (
          <button
            key={opt.apiKey}
            type="button"
            disabled={!signedIn || busyKey === opt.apiKey}
            title={signedIn ? `React with ${opt.label}` : 'Sign in to react'}
            onClick={() => handleClick(opt.apiKey)}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition ${
              reacted
                ? 'border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] text-[var(--gh-text)]'
                : total > 0
                  ? 'border-[var(--gh-border)] bg-[var(--gh-panel)] text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]'
                  : 'border-transparent bg-[var(--gh-panel)]/60 text-[var(--gh-subtle)] hover:border-[var(--gh-border)] hover:text-[var(--gh-text)]'
            } disabled:cursor-default disabled:opacity-60`}
          >
            <span>{opt.emoji}</span>
            {total > 0 && <span className="tabular-nums font-semibold">{total}</span>}
          </button>
        );
      })}
    </div>
  );
}
