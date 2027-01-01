import { useEffect, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import hljs from 'highlight.js';
import { api, isTauriRuntime, openExternalUrl } from '../../lib/api';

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

const githubSanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    '*': [...(defaultSchema.attributes?.['*'] ?? []), 'align'],
    img: [
      ...(defaultSchema.attributes?.img ?? []),
      'src',
      'alt',
      'title',
      'width',
      'height',
      'align',
    ],
    code: [...(defaultSchema.attributes?.code ?? []), ['className']],
    span: [...(defaultSchema.attributes?.span ?? []), ['className']],
    details: [...(defaultSchema.attributes?.details ?? []), 'open'],
  },
};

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

function extractNodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return extractNodeText(props?.children);
  }
  return '';
}

export function highlightCodeHtml(code: string, langHint?: string): string {
  const normalized = (langHint || '').toLowerCase().replace(/^language-/, '');
  const mapped = normalized === 'blood' ? 'rust' : normalized;
  try {
    if (mapped && hljs.getLanguage(mapped)) {
      return hljs.highlight(code, { language: mapped, ignoreIllegals: true }).value;
    }
    return hljs.highlightAuto(code).value;
  } catch {
    return code
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
}

export function MarkdownView({ content, className = '', repoContext }: MarkdownViewProps) {
  const [bloodHtml, setBloodHtml] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) {
      setBloodHtml(null);
      return;
    }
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

  if (bloodHtml !== null) {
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
        dangerouslySetInnerHTML={{ __html: bloodHtml }}
      />
    );
  }

  return (
    <div className={`gh-markdown ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, githubSanitizeSchema]]}
        components={{
          h1: ({ children, ...props }) => (
            <h1 id={slugifyHeading(extractNodeText(children))} {...props}>
              {children}
            </h1>
          ),
          h2: ({ children, ...props }) => (
            <h2 id={slugifyHeading(extractNodeText(children))} {...props}>
              {children}
            </h2>
          ),
          h3: ({ children, ...props }) => (
            <h3 id={slugifyHeading(extractNodeText(children))} {...props}>
              {children}
            </h3>
          ),
          h4: ({ children, ...props }) => (
            <h4 id={slugifyHeading(extractNodeText(children))} {...props}>
              {children}
            </h4>
          ),
          img: ({ src, alt, ...props }) => {
            const resolvedSrc = resolveRepoMarkdownUrl(src, 'image', repoContext);
            return <img {...props} src={resolvedSrc} alt={alt ?? ''} loading="lazy" />;
          },
          a: ({ href, children, ...props }) => {
            const resolvedHref = resolveRepoMarkdownUrl(href, 'link', repoContext);
            return (
              <a
                {...props}
                href={resolvedHref}
                onClick={(e) => {
                  if (!resolvedHref) return;
                  if (resolvedHref.startsWith('#')) {
                    e.preventDefault();
                    const targetId = resolvedHref.slice(1);
                    const target = document.getElementById(targetId);
                    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  } else if (/^https?:\/\//i.test(resolvedHref)) {
                    e.preventDefault();
                    openExternalUrl(resolvedHref);
                  }
                }}
              >
                {children}
              </a>
            );
          },
          code: ({ className: codeClass, children, ...props }) => {
            const raw = String(children).replace(/\n$/, '');
            const isBlock = Boolean(codeClass) || raw.includes('\n');
            if (!isBlock) {
              return (
                <code className={codeClass} {...props}>
                  {children}
                </code>
              );
            }
            const html = highlightCodeHtml(raw, codeClass);
            return (
              <code
                className={`hljs ${codeClass || ''}`}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
