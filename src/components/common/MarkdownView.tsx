import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import hljs from 'highlight.js';
import { openExternalUrl } from '../../lib/api';

interface MarkdownViewProps {
  content: string;
  className?: string;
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

export function MarkdownView({ content, className = '' }: MarkdownViewProps) {
  return (
    <div className={`gh-markdown ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children, ...props }) => (
            <a
              {...props}
              href={href}
              onClick={(e) => {
                if (href && /^https?:\/\//i.test(href)) {
                  e.preventDefault();
                  openExternalUrl(href);
                }
              }}
            >
              {children}
            </a>
          ),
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
