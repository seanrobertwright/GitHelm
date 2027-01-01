import { useEffect, useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { api, isTauriRuntime } from '../../lib/api';
import { highlightCodeHtml } from './MarkdownView';

const EXT_TO_LANG: Record<string, string> = {
  blood: 'rust',
  rs: 'rust',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  toml: 'ini',
  yml: 'yaml',
  yaml: 'yaml',
  py: 'python',
  go: 'go',
  cs: 'csharp',
  cpp: 'cpp',
  c: 'c',
  h: 'c',
  css: 'css',
  html: 'xml',
  xml: 'xml',
  svg: 'xml',
  sh: 'bash',
  ps1: 'powershell',
  sql: 'sql',
  md: 'markdown',
};

export function inferLanguageFromFilename(filename: string): string | undefined {
  const dot = filename.lastIndexOf('.');
  if (dot < 0) return undefined;
  const ext = filename.slice(dot + 1).toLowerCase();
  return EXT_TO_LANG[ext];
}

interface CodeViewProps {
  filename: string;
  content: string;
}

export function CodeView({ filename, content }: CodeViewProps) {
  const [copied, setCopied] = useState(false);
  const [bloodResult, setBloodResult] = useState<{ lines: string[]; language: string } | null>(
    null,
  );

  useEffect(() => {
    if (!isTauriRuntime()) {
      setBloodResult(null);
      return;
    }
    let cancelled = false;
    api
      .bloodHighlightCode(content, filename)
      .then((res) => {
        if (!cancelled && res.ok) {
          setBloodResult({ lines: res.lines, language: res.language });
        }
      })
      .catch(() => {
        if (!cancelled) setBloodResult(null);
      });
    return () => {
      cancelled = true;
    };
  }, [filename, content]);

  const fallbackLines = useMemo(() => {
    if (bloodResult) return bloodResult.lines;
    const lang = inferLanguageFromFilename(filename);
    const html = highlightCodeHtml(content, lang);
    return html.split('\n');
  }, [bloodResult, filename, content]);

  const highlightedLines = bloodResult ? bloodResult.lines : fallbackLines;
  const displayLang = bloodResult?.language || inferLanguageFromFilename(filename) || 'text';

  const handleCopy = async () => {
    await navigator.clipboard?.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 text-[11px] text-[var(--gh-subtle)]">
        <span className="tabular-nums">
          {highlightedLines.length} lines · {displayLang}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2 py-0.5 text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      <div className="max-h-[64vh] flex-1 overflow-auto bg-[var(--gh-canvas)] py-2 font-mono text-xs leading-5">
        <table className="w-full border-collapse">
          <tbody>
            {highlightedLines.map((lineHtml, idx) => (
              <tr key={idx} className="hover:bg-[var(--gh-panel)]/50">
                <td className="tabular-nums w-12 select-none px-3 text-right text-[10px] text-[var(--gh-subtle)]">
                  {idx + 1}
                </td>
                <td
                  className="hljs whitespace-pre pr-4"
                  dangerouslySetInnerHTML={{ __html: lineHtml || ' ' }}
                />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
