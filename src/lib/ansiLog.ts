export interface AnsiSegment {
  text: string;
  className: string;
}

const ANSI_REGEX = /\x1b\[([0-9;]*)m/g;

const FG_CLASS_MAP: Record<number, string> = {
  30: 'text-zinc-500',
  31: 'text-red-400',
  32: 'text-emerald-400',
  33: 'text-amber-300',
  34: 'text-sky-400',
  35: 'text-fuchsia-400',
  36: 'text-cyan-300',
  37: 'text-zinc-200',
  90: 'text-zinc-500',
  91: 'text-red-300',
  92: 'text-emerald-300',
  93: 'text-yellow-300',
  94: 'text-sky-300',
  95: 'text-fuchsia-300',
  96: 'text-cyan-200',
  97: 'text-white',
};

export function stripAnsi(input: string): string {
  return input.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
}

export function parseAnsiSegments(line: string): AnsiSegment[] {
  if (!line) return [{ text: '', className: '' }];

  const segments: AnsiSegment[] = [];
  let fgClass = '';
  let bold = false;
  let dim = false;
  let lastIndex = 0;

  const currentClass = () => [fgClass, bold ? 'font-semibold' : '', dim ? 'opacity-65' : ''].filter(Boolean).join(' ');

  ANSI_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ANSI_REGEX.exec(line)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: line.slice(lastIndex, match.index),
        className: currentClass(),
      });
    }
    const rawCodes = match[1] ? match[1].split(';').map((n) => Number(n)) : [0];
    for (const code of rawCodes) {
      if (code === 0) {
        fgClass = '';
        bold = false;
        dim = false;
      } else if (code === 1) {
        bold = true;
      } else if (code === 2) {
        dim = true;
      } else if (code === 22) {
        bold = false;
        dim = false;
      } else if (code === 39) {
        fgClass = '';
      } else if (FG_CLASS_MAP[code]) {
        fgClass = FG_CLASS_MAP[code];
      }
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < line.length) {
    segments.push({
      text: line.slice(lastIndex),
      className: currentClass(),
    });
  }

  return segments.length > 0 ? segments : [{ text: line, className: '' }];
}

export function isErrorLogLine(rawLine: string): boolean {
  const plain = stripAnsi(rawLine);
  const lower = plain.toLowerCase();
  return (
    plain.includes('##[error]') ||
    lower.includes('error[') ||
    lower.includes('error:') ||
    lower.includes('process completed with exit code') ||
    lower.includes('assertionerror') ||
    lower.includes('panicked at') ||
    lower.includes('fatal:') ||
    plain.includes('FAIL ') ||
    plain.includes('FAILED')
  );
}

export function findFirstErrorLineIndex(lines: string[]): number | null {
  const idx = lines.findIndex((line) => isErrorLogLine(line));
  return idx >= 0 ? idx : null;
}

export function parseActionsUrlIds(htmlUrl?: string | null): { runId?: number; jobId?: number } {
  if (!htmlUrl) return {};
  const runMatch = /\/actions\/runs\/(\d+)/.exec(htmlUrl);
  const jobMatch = /\/(?:job|jobs)\/(\d+)/.exec(htmlUrl);
  return {
    runId: runMatch ? Number(runMatch[1]) : undefined,
    jobId: jobMatch ? Number(jobMatch[1]) : undefined,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return idx === 0 ? `${Math.round(val)} B` : `${val.toFixed(1)} ${units[idx]}`;
}
