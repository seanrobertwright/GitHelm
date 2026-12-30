import { useState } from 'react';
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

  const humans = notifications.filter((n) => n.bucket !== 'bot');
  const bots = notifications.filter((n) => n.bucket === 'bot');
  const shown = bucket === 'human' ? humans : bots;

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
          {shown.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] px-4 py-3 text-xs transition hover:border-[var(--gh-accent-border)]"
            >
              <button
                type="button"
                onClick={() => onOpenRepo(item.repo_full_name)}
                className="min-w-0 flex-1 text-left"
              >
                <div className="flex items-center gap-2">
                  {item.unread && <span className="h-2 w-2 rounded-full bg-[var(--gh-accent)]" />}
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
