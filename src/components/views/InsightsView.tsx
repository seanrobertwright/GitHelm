import { useEffect, useState } from 'react';
import { BarChart3, Code2, Users } from 'lucide-react';
import { api } from '../../lib/api';
import type { RepoInsightsBundle } from '../../types';

const LANG_COLORS: Record<string, string> = {
  TypeScript: '#3178c6',
  JavaScript: '#f1e05a',
  Rust: '#dea584',
  Blood: '#dc2626',
  Python: '#3572A5',
  Go: '#00ADD8',
  CSS: '#563d7c',
  HTML: '#e34c26',
  Shell: '#89e051',
  C: '#555555',
  'C++': '#f34b7d',
  'C#': '#178600',
  Java: '#b07219',
  Swift: '#F05138',
  Kotlin: '#A97BFF',
};

interface InsightsViewProps {
  owner: string;
  repo: string;
  onOpenProfile?: (username: string) => void;
}

export function InsightsView({ owner, repo, onOpenProfile }: InsightsViewProps) {
  const [data, setData] = useState<RepoInsightsBundle | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .getRepoInsights(owner, repo)
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [owner, repo]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-[var(--gh-subtle)]">
        Crunching repository pulse & contributor insights for {owner}/{repo}…
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-8 text-center text-xs text-[var(--gh-subtle)]">
        Could not load insights for {owner}/{repo}.
      </div>
    );
  }

  const maxWeekly = Math.max(1, ...data.weekly_commits);
  const maxContrib = Math.max(1, ...data.contributors.map((c) => c.contributions));
  const totalRecentCommits = data.weekly_commits.reduce((a, b) => a + b, 0);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-6 text-xs">
      {/* Language Breakdown Bar */}
      <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5">
        <div className="mb-3 flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
          <Code2 className="h-4 w-4 text-[var(--gh-accent)]" />
          <span>Language Breakdown</span>
        </div>
        {data.languages.length === 0 ? (
          <div className="text-[var(--gh-subtle)]">No language statistics detected yet.</div>
        ) : (
          <>
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--gh-panel)]">
              {data.languages.map((lang, idx) => (
                <div
                  key={lang.name}
                  title={`${lang.name}: ${lang.percent}%`}
                  style={{
                    width: `${Math.max(lang.percent, 0.8)}%`,
                    backgroundColor:
                      LANG_COLORS[lang.name] ?? `hsl(${(idx * 55 + 350) % 360} 65% 52%)`,
                  }}
                />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-3">
              {data.languages.map((lang, idx) => (
                <div key={lang.name} className="tabular-nums flex items-center gap-1.5 text-[11px]">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{
                      backgroundColor:
                        LANG_COLORS[lang.name] ?? `hsl(${(idx * 55 + 350) % 360} 65% 52%)`,
                    }}
                  />
                  <span className="font-semibold text-[var(--gh-text)]">{lang.name}</span>
                  <span className="text-[var(--gh-subtle)]">{lang.percent}%</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* 12-Week Commit Pulse */}
      <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
            <BarChart3 className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>12-Week Commit Pulse</span>
          </div>
          <span className="tabular-nums rounded-full border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--gh-accent)]">
            {totalRecentCommits.toLocaleString()} commits in last 12 weeks
          </span>
        </div>

        {data.weekly_commits.length === 0 ? (
          <div className="py-6 text-center text-[var(--gh-subtle)]">
            GitHub is still computing weekly participation stats for this repository. Refresh in a moment.
          </div>
        ) : (
          <div className="flex h-36 items-end gap-2 pt-4">
            {data.weekly_commits.map((count, idx) => {
              const pct = Math.max(4, Math.round((count / maxWeekly) * 100));
              const weeksAgo = data.weekly_commits.length - 1 - idx;
              return (
                <div
                  key={idx}
                  title={`${weeksAgo === 0 ? 'This week' : `${weeksAgo}w ago`}: ${count} commit(s)`}
                  className="group flex flex-1 flex-col items-center gap-1"
                >
                  <span className="tabular-nums text-[10px] text-[var(--gh-subtle)] opacity-0 transition group-hover:opacity-100">
                    {count}
                  </span>
                  <div className="flex h-24 w-full items-end">
                    <div
                      style={{ height: `${pct}%` }}
                      className="w-full rounded-t-md bg-gradient-to-t from-[var(--gh-accent)]/60 to-[var(--gh-accent)] transition group-hover:brightness-125"
                    />
                  </div>
                  <span className="tabular-nums text-[9px] text-[var(--gh-subtle)]">
                    {weeksAgo === 0 ? 'Now' : `-${weeksAgo}w`}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Top Contributors Leaderboard */}
      <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-5">
        <div className="mb-3 flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
          <Users className="h-4 w-4 text-[var(--gh-accent)]" />
          <span>Top Contributors ({data.contributors.length})</span>
        </div>

        {data.contributors.length === 0 ? (
          <div className="text-[var(--gh-subtle)]">No contributor data available.</div>
        ) : (
          <div className="space-y-2.5">
            {data.contributors.map((c) => {
              const widthPct = Math.max(4, Math.round((c.contributions / maxContrib) * 100));
              return (
                <div key={c.login} className="flex items-center gap-3">
                  {c.avatar_url && (
                    <img
                      src={c.avatar_url}
                      alt={c.login}
                      className="h-7 w-7 rounded-full border border-[var(--gh-border)]"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenProfile?.(c.login)}
                    className="w-36 truncate text-left font-semibold text-[var(--gh-text)] hover:text-[var(--gh-accent)] hover:underline"
                  >
                    @{c.login}
                  </button>
                  <div className="flex-1 overflow-hidden rounded-full bg-[var(--gh-panel)] h-2.5">
                    <div
                      style={{ width: `${widthPct}%` }}
                      className="h-full rounded-full bg-[var(--gh-accent)]"
                    />
                  </div>
                  <span className="tabular-nums w-20 text-right font-mono text-[11px] text-[var(--gh-muted)]">
                    {c.contributions.toLocaleString()} commits
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
