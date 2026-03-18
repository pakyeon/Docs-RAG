import { lazy, Suspense } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
const CodeBlockRenderer = lazy(() => import('./CodeBlockRenderer'));

const CodeBlock = ({ node, className, children, ...props }: any) => {
  const match = /language-(\w+)/.exec(className || '');

  if (match) {
    return (
      <Suspense
        fallback={
          <pre className="my-4 overflow-x-auto rounded-md border border-border bg-muted/40 p-4 text-[13px]">
            <code>{String(children).replace(/\n$/, '')}</code>
          </pre>
        }
      >
        <CodeBlockRenderer {...props} className={className} language={match[1]}>
          {children}
        </CodeBlockRenderer>
      </Suspense>
    );
  }

  return (
    <code {...props} className={className}>
      {children}
    </code>
  );
};

export default function MessageMarkdown({ content }: { content: string }) {
  return (
    <div className="prose prose-sm prose-p:leading-relaxed prose-pre:p-0 dark:prose-invert max-w-none break-words text-foreground">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{ code: CodeBlock }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
