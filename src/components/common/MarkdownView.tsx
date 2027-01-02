import { useEffect, useState } from 'react';
import { api, openExternalUrl } from '../../lib/api';

export interface MarkdownRepoContext {
  owner: string;
  repo: string;
  branch?: string;
  filePath?: string;
}

interface MarkdownViewProps {
  content: string;
  className?: string;
  repoContext?: MarkdownRepoContext;
}

export function normalizeRepoRelativePath(relativeUrl: string, currentFilePath?: string): string {
  const cleanUrl = relativeUrl.split('#')[0].split('?')[0];
  const isRootRelative = cleanUrl.startsWith('/');
  const baseParts =
    !isRootRelative && currentFilePath && currentFilePath.includes('/')
      ? currentFilePath.split('/').slice(0, -1)
      : [];
  const rawParts = cleanUrl.replace(/^\/+/, '').split('/');
  const stack = [...baseParts];
  for (const part of rawParts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

export function resolveRepoMarkdownUrl(
  rawUrl: string | undefined,
  kind: 'image' | 'link',
  repoContext?: MarkdownRepoContext,
): string | undefined {
  if (!rawUrl) return rawUrl;
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    /^(?:https?:|mailto:|data:|githelm:)/i.test(trimmed)
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  if (!repoContext?.owner || !repoContext?.repo) {
    return trimmed;
  }
  const branch = repoContext.branch?.trim() || 'HEAD';
  const resolved = normalizeRepoRelativePath(trimmed, repoContext.filePath);
  if (kind === 'image') {
    return `https://raw.githubusercontent.com/${repoContext.owner}/${repoContext.repo}/${branch}/${resolved}`;
  }
  return `https://github.com/${repoContext.owner}/${repoContext.repo}/blob/${branch}/${resolved}`;
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-');
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const FALLBACK_KEYWORDS = new Set([
  'pub', 'priv', 'fn', 'struct', 'enum', 'trait', 'impl', 'service', 'layer', 'needs', 'fails',
  'provide', 'let', 'mut', 'const', 'var', 'function', 'return', 'if', 'else', 'for', 'in',
  'while', 'loop', 'match', 'switch', 'case', 'break', 'continue', 'try', 'catch', 'import',
  'export', 'from', 'default', 'async', 'await', 'class', 'interface', 'type', 'def', 'func',
  'package', 'namespace', 'mod', 'use', 'where', 'test', 'assert',
]);

/**
 * Lightweight zero-dependency synchronous fallback used only for the initial paint before
 * Blood C-ABI (desktop) or `githelm_core.wasm` (browser preview) responds.
 */
export function highlightCodeHtml(code: string, langHint?: string): string {
  const normalized = (langHint || '').toLowerCase().replace(/^language-/, '').trim();
  if (!code || normalized === 'text' || normalized === 'xml' || normalized === 'html') {
    return escapeHtml(code);
  }
  return code
    .split('\n')
    .map((line) => {
      const escaped = escapeHtml(line);
      if (escaped.trimStart().startsWith('//')) {
        return `<span class="hljs-comment">${escaped}</span>`;
      }
      return escaped.replace(/\b([A-Za-z_][A-Za-z0-9_]*)\b/g, (word) =>
        FALLBACK_KEYWORDS.has(word) ? `<span class="hljs-keyword">${word}</span>` : word,
      );
    })
    .join('\n');
}

export function MarkdownView({ content, className = '', repoContext }: MarkdownViewProps) {
  const [bloodHtml, setBloodHtml] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .bloodRenderMarkdown(content, repoContext)
      .then((res) => {
        if (!cancelled && res.ok) setBloodHtml(res.html);
      })
      .catch(() => {
        if (!cancelled) setBloodHtml(null);
      });
    return () => {
      cancelled = true;
    };
  }, [
    content,
    repoContext?.owner,
    repoContext?.repo,
    repoContext?.branch,
    repoContext?.filePath,
  ]);

  const renderedHtml =
    bloodHtml ??
    `<p>${escapeHtml(content).replace(/\n/g, '<br />')}</p>`;

  return (
    <div
      className={`gh-markdown ${className}`}
      onClick={(e) => {
        const anchor = (e.target as HTMLElement | null)?.closest('a');
        const href = anchor?.getAttribute('href');
        if (!href) return;
        if (href.startsWith('#')) {
          e.preventDefault();
          document.getElementById(href.slice(1))?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        } else if (/^https?:\/\//i.test(href)) {
          e.preventDefault();
          openExternalUrl(href);
        }
      }}
      dangerouslySetInnerHTML={{ __html: renderedHtml }}
    />
  );
}
