import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '../../utils/cn';

/**
 * Small, SAFE Markdown renderer for MIA answers. It builds React elements only (no
 * dangerouslySetInnerHTML), so model output can never inject HTML or scripts.
 * Supports: paragraphs, headings, bullet/numbered lists, fenced code, `inline code`,
 * **bold**, *italic*, and https links.
 */

function CodeBlock({ code, lang, copyLabel, copiedLabel }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="my-2 overflow-hidden rounded-xl border border-ink-200 bg-ink-950 text-ink-100 dark:border-ink-700" dir="ltr">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[11px] text-ink-400">
        <span className="font-mono">{lang || 'code'}</span>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-white/10 hover:text-white"
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          {copied ? copiedLabel : copyLabel}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-[12.5px] leading-relaxed">
        <code className="font-mono">{code}</code>
      </pre>
    </div>
  );
}

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\(https:\/\/[^)\s]+\))/g;

function inline(text, keyBase) {
  const out = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyBase}-${i++}`;
    if (tok.startsWith('`')) {
      out.push(
        <code key={key} className="rounded bg-ink-100 px-1 py-0.5 font-mono text-[0.85em] dark:bg-ink-800" dir="ltr">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith('**')) {
      out.push(<strong key={key} className="font-semibold">{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('[')) {
      const [, label, href] = tok.match(/^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/) || [];
      out.push(
        href ? (
          <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-600 underline underline-offset-2 dark:text-brand-300">
            {label}
          </a>
        ) : tok,
      );
    } else {
      out.push(<em key={key}>{tok.slice(1, -1)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export default function MiaMarkdown({ text, copyLabel = 'Copy', copiedLabel = 'Copied', className }) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let para = [];
  let list = null; // { ordered, items: [] }
  let k = 0;

  const flushPara = () => {
    if (para.length) {
      blocks.push(<p key={`p${k++}`} className="whitespace-pre-wrap">{inline(para.join('\n'), `p${k}`)}</p>);
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      const Tag = list.ordered ? 'ol' : 'ul';
      blocks.push(
        <Tag key={`l${k++}`} className={cn('space-y-1 ps-5', list.ordered ? 'list-decimal' : 'list-disc')}>
          {list.items.map((it, idx) => <li key={idx}>{inline(it, `l${k}-${idx}`)}</li>)}
        </Tag>,
      );
      list = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s*```\s*([\w+#.-]*)\s*$/);
    if (fence) {
      flushPara();
      flushList();
      const code = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
      blocks.push(<CodeBlock key={`c${k++}`} code={code.join('\n')} lang={fence[1]} copyLabel={copyLabel} copiedLabel={copiedLabel} />);
      continue;
    }
    const heading = line.match(/^\s*#{1,4}\s+(.*)$/);
    if (heading) {
      flushPara();
      flushList();
      blocks.push(<p key={`h${k++}`} className="pt-1 font-bold">{inline(heading[1], `h${k}`)}</p>);
      continue;
    }
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      flushPara();
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, items: [] };
      list.items.push((bullet || numbered)[1]);
      continue;
    }
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();

  return <div className={cn('space-y-2 text-sm leading-relaxed', className)}>{blocks}</div>;
}
