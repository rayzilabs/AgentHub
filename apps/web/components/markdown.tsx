import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { escapeNonMathDollars } from '@/lib/markdown-math';

/** 站外網址另開：加到主畫面全螢幕時，原地開外部網站會離開 App、回不到對話 */
export function isExternalHref(href: string | undefined): boolean {
  return /^https?:\/\//i.test(href ?? '');
}

// 一定要把 node 從 props 拿掉，否則 React 會對元素警告未知屬性。
const components: Components = {
  // 表格只在自己的框裡橫向捲動，不撐寬版面；table-scroll 在還能往右捲時把右緣淡出當提示
  table: ({ node, ...props }) => {
    void node;
    return <div className="table-scroll my-3 overflow-x-auto"><table className="my-0" {...props} /></div>;
  },
  a: ({ node, ...props }) => {
    void node;
    return isExternalHref(props.href) ? <a target="_blank" rel="noopener noreferrer" {...props} /> : <a {...props} />;
  },
};

/** memo：對話每次更新都會重畫整串，內容沒變的訊息不必重新解析 Markdown */
export const Markdown = memo(function Markdown({ text, compact = false }: { text: string; compact?: boolean }) {
  return (
    <div className={[
      'prose max-w-none break-words',
      'prose-headings:font-display prose-headings:text-ink prose-headings:font-bold',
      'prose-h1:text-xl prose-h2:text-xl prose-h3:text-base prose-h4:text-base',
      'prose-a:text-link prose-strong:text-ink prose-th:text-sm prose-td:text-sm prose-pre:text-sm',
      compact
        ? 'prose-sm prose-p:my-2 prose-li:my-0.5 prose-headings:mt-4 prose-headings:mb-1 prose-hr:my-3'
        : 'prose-p:my-3 prose-li:my-1 prose-headings:mt-6 prose-headings:mb-2 prose-hr:my-5',
    ].join(' ')}>
      {/* 數學式用 KaTeX；不像數學式的 $（金額）先跳脫，免得被當成數學式（樣式在 app/layout.tsx 載入） */}
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[[rehypeKatex, { strict: 'ignore' }]]} components={components}>
        {escapeNonMathDollars(text)}
      </ReactMarkdown>
    </div>
  );
});
