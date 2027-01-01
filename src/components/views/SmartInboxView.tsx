import { useEffect, useState } from 'react';
import { Bot, Check, Inbox, UserCheck } from 'lucide-react';
import type { NotificationItem } from '../../types';

interface SmartInboxViewProps {
  notifications: NotificationItem[];
  signedIn: boolean;
  onOpenRepo: (fullName: string) => void;
  onArchive: (threadId: string) => Promise<void>;
  onOpenSignIn: () => void;
}

export function SmartInboxView({
  notifications,
  signedIn,
  onOpenRepo,
  onArchive,
  onOpenSignIn,
}: SmartInboxViewProps) {
  const [bucket, setBucket] = useState<'human' | 'bot'>('human');
  const [selectedIdx, setSelectedIdx] = useState(0);

  const humans = notifications
    .filter((n) => n.bucket !== 'bot')
    .sort((a, b) => (b.priority ?? 50) - (a.priority ?? 50));
  const bots = notifications.filter((n) => n.bucket === 'bot');
  const shown = bucket === 'human' ? humans : bots;

  useEffect(() => {
    setSelectedIdx((i) => Math.min(i, Math.max(0, shown.length - 1)));
  }, [shown.length, bucket]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key.toLowerCase() === 'j') {
        setSelectedIdx((i) => Math.min(i + 1, Math.max(0, shown.length - 1)));
      } else if (e.key.toLowerCase() === 'k') {
        setSelectedIdx((i) => Math.max(0, i - 1));
      } else if (e.key.toLowerCase() === 'e' && shown[selectedIdx]) {
        e.preventDefault();
        onArchive(shown[selectedIdx].id);
      } else if (e.key === 'Enter' && shown[selectedIdx]) {
        onOpenRepo(shown[selectedIdx].repo_full_name);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown, selectedIdx, onArchive, onOpenRepo]);

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-[var(--gh-text)]">
            <Inbox className="h-5 w-5 text-[var(--gh-accent)]" />
            <span>Smart Triage Inbox</span>
          </h1>
          <p className="text-xs text-[var(--gh-muted)]">
            Real people, review requests, and broken checks are separated automatically from dependency bots.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setBucket('human')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
              bucket === 'human'
                ? 'bg-[var(--gh-accent)] text-white'
                : 'bg-[var(--gh-panel)] text-[var(--gh-muted)]'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            <span>Needs You ({humans.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setBucket('bot')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
              bucket === 'bot'
                ? 'bg-[var(--gh-accent)] text-white'
                : 'bg-[var(--gh-panel)] text-[var(--gh-muted)]'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            <span>Bots & Noise ({bots.length})</span>
          </button>
        </div>
      </div>

      {!signedIn ? (
        <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-10 text-center">
          <p className="text-xs text-[var(--gh-muted)]">Connect your GitHub account to triage your notifications.</p>
          <button
            type="button"
            onClick={onOpenSignIn}
            className="mt-3 rounded-md bg-[var(--gh-accent)] px-4 py-2 text-xs font-semibold text-white"
          >
            Sign In
          </button>
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-12 text-center text-xs text-[var(--gh-subtle)]">
          Inbox Zero in this bucket.
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1 text-[11px] text-[var(--gh-subtle)]">
            <span>Keyboard triage: J / K move · Enter open repo · E mark done</span>
          </div>
          {shown.map((item, idx) => (
            <div
              key={item.id}
              onMouseEnter={() => setSelectedIdx(idx)}
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs transition ${
                idx === selectedIdx
                  ? 'border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)]'
                  : 'border-[var(--gh-border)] bg-[var(--gh-surface)] hover:border-[var(--gh-accent-border)]'
              }`}
            >
              <button
                type="button"
                onClick={() => onOpenRepo(item.repo_full_name)}
                className="min-w-0 flex-1 text-left"
              >
                <div className="flex items-center gap-2">
                  {item.unread && <span className="h-2 w-2 rounded-full bg-[var(--gh-accent)]" />}
                  {item.bucket === 'review_requested' && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                      Review
                    </span>
                  )}
                  {item.bucket === 'mention' && (
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-sky-300">
                      Mention
                    </span>
                  )}
                  {item.bucket === 'ci_failure' && (
                    <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-300">
                      CI Failure
                    </span>
                  )}
                  <span className="font-semibold text-[var(--gh-text)]">{item.subject_title}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--gh-subtle)]">
                  {item.repo_full_name} · {item.subject_type} · reason: {item.reason}
                </div>
              </button>

              <button
                type="button"
                onClick={() => onArchive(item.id)}
                className="flex shrink-0 items-center gap-1 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-[11px] text-[var(--gh-muted)] hover:border-emerald-500/40 hover:text-emerald-300"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Mark Done</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
