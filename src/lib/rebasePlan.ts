import type { LocalRebaseCommitItem, RebasePlanEntry } from '../types';

export type RebaseAction = 'pick' | 'reword' | 'squash' | 'fixup' | 'drop';

export interface RebaseDraftRow {
  sha: string;
  short_sha: string;
  summary: string;
  author: string;
  relative_time: string;
  action: RebaseAction;
  newMessage: string;
}

export interface RebaseDraftValidation {
  valid: boolean;
  error: string | null;
  keptCount: number;
  droppedCount: number;
  squashedCount: number;
  hasChanges: boolean;
}

export function createRebaseDraft(commits: LocalRebaseCommitItem[]): RebaseDraftRow[] {
  return commits.map((c) => ({
    sha: c.sha,
    short_sha: c.short_sha,
    summary: c.summary,
    author: c.author,
    relative_time: c.relative_time,
    action: 'pick',
    newMessage: c.summary,
  }));
}

export function moveRebaseRow(
  rows: RebaseDraftRow[],
  index: number,
  delta: -1 | 1,
): RebaseDraftRow[] {
  const target = index + delta;
  if (index < 0 || index >= rows.length || target < 0 || target >= rows.length) {
    return rows;
  }
  const next = [...rows];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

export function validateRebaseDraft(
  rows: RebaseDraftRow[],
  originalOrderShas?: string[],
): RebaseDraftValidation {
  if (rows.length === 0) {
    return {
      valid: false,
      error: 'No commits available to rebase.',
      keptCount: 0,
      droppedCount: 0,
      squashedCount: 0,
      hasChanges: false,
    };
  }

  let sawKept = false;
  let keptCount = 0;
  let droppedCount = 0;
  let squashedCount = 0;

  for (const row of rows) {
    if (row.action === 'pick' || row.action === 'reword') {
      if (row.action === 'reword' && !row.newMessage.trim()) {
        return {
          valid: false,
          error: `Commit ${row.short_sha} marked as reword needs a commit message.`,
          keptCount,
          droppedCount,
          squashedCount,
          hasChanges: true,
        };
      }
      sawKept = true;
      keptCount += 1;
    } else if (row.action === 'squash' || row.action === 'fixup') {
      if (!sawKept) {
        return {
          valid: false,
          error: `Cannot ${row.action} ${row.short_sha} without a picked commit above it.`,
          keptCount,
          droppedCount,
          squashedCount,
          hasChanges: true,
        };
      }
      squashedCount += 1;
    } else if (row.action === 'drop') {
      droppedCount += 1;
    }
  }

  const reordered =
    originalOrderShas != null &&
    originalOrderShas.length === rows.length &&
    rows.some((r, idx) => r.sha !== originalOrderShas[idx]);
  const hasActionEdit = rows.some((r) => r.action !== 'pick');

  return {
    valid: true,
    error: null,
    keptCount,
    droppedCount,
    squashedCount,
    hasChanges: reordered || hasActionEdit,
  };
}

export function toRebasePlanEntries(rows: RebaseDraftRow[]): RebasePlanEntry[] {
  return rows.map((row) => ({
    sha: row.sha,
    action: row.action,
    new_message:
      row.action === 'reword' || (row.action === 'squash' && row.newMessage.trim())
        ? row.newMessage.trim()
        : null,
  }));
}
