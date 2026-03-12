import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { Copy, Check, ThumbsUp, ThumbsDown, Edit2, RefreshCw } from 'lucide-react';
import type { ChatMessage as ChatMessageType } from '@/types';
import MessageSources from './MessageSources';

interface ChatMessageProps {
  message: ChatMessageType;
  onFeedback?: (messageId: string, feedback: 'up' | 'down') => void;
  onEdit?: (messageId: string, newContent: string) => void;
  onRegenerate?: (messageId: string) => void;
}

const CodeBlock = ({ node, className, children, ...props }: any) => {
  const match = /language-(\w+)/.exec(className || '');
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(String(children).replace(/\n$/, ''));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (match) {
    return (
      <div className="relative group rounded-md overflow-hidden bg-[#282c34] my-4 border border-border">
        <div className="flex justify-between items-center px-4 py-1.5 bg-black/40 text-xs text-muted-foreground border-b border-border/50">
          <span>{match[1]}</span>
          <button
            onClick={handleCopy}
            className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            title="Copy code"
          >
            {copied ? <Check size={14} className="text-green-500" /> : <Copy size={14} />}
            <span className="sr-only">Copy</span>
          </button>
        </div>
        <SyntaxHighlighter
          {...props}
          style={oneDark}
          language={match[1]}
          PreTag="div"
          className="!m-0 !bg-transparent text-[13px]"
          customStyle={{ padding: '1rem' }}
        >
          {String(children).replace(/\n$/, '')}
        </SyntaxHighlighter>
      </div>
    );
  }
  return (
    <code {...props} className={className}>
      {children}
    </code>
  );
};

export default function ChatMessage({ message, onFeedback, onEdit, onRegenerate }: ChatMessageProps) {
  const isUser = message.role === 'user';
  const [copied, setCopied] = useState(false);
  
  // Edit state
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(message.content);

  const handleCopyMessage = () => {
    navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveEdit = () => {
    if (editContent.trim() && editContent !== message.content && onEdit) {
      onEdit(message.id, editContent);
    }
    setIsEditing(false);
  };

  // Pre-process content to turn [[1]] into [1](#cite-1)
  const processedContent = message.content.replace(/\[\[(\d+)\]\]/g, '[$1](#cite-$1)');

  const finalContent = processedContent;
  if (isUser) {
    if (isEditing) {
      return (
        <div className="flex justify-end animate-fade-in w-full">
          <div className="w-full max-w-[85%] flex flex-col gap-2">
            <textarea
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              className="w-full p-3 bg-muted border border-border rounded-xl text-sm focus:outline-none focus:ring-1 focus:ring-primary min-h-[80px] resize-y"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button 
                onClick={() => {
                  setEditContent(message.content);
                  setIsEditing(false);
                }}
                className="px-3 py-1.5 text-xs rounded-full bg-muted hover:bg-muted/80 transition-colors"
              >
                Cancel
              </button>
              <button 
                onClick={handleSaveEdit}
                className="px-3 py-1.5 text-xs rounded-full bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                Save & Submit
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex justify-end animate-fade-in w-full group py-1">
        <div className="max-w-[85%] px-5 py-3 rounded-[24px] rounded-br-[8px] text-[15px] leading-relaxed bg-muted dark:bg-[#2A2A2A] text-foreground shadow-sm relative border border-border/50">
          <span className="whitespace-pre-wrap">{message.content}</span>
          <div className="absolute top-1/2 -left-16 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity flex gap-1">
            {onEdit && (
              <button 
                onClick={() => setIsEditing(true)}
                className="p-1.5 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shadow-sm bg-background border border-border/50"
                title="Edit message"
              >
                <Edit2 size={13} />
              </button>
            )}
            <button 
              onClick={handleCopyMessage}
              className="p-1.5 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shadow-sm bg-background border border-border/50"
              title="Copy message"
            >
              {copied ? <Check size={13} className="text-green-500" /> : <Copy size={13} />}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 animate-fade-in group w-full pt-2">
      {finalContent && (
        <div className="text-[15px] leading-relaxed">
          <div className="prose prose-sm prose-p:leading-relaxed prose-pre:p-0 dark:prose-invert max-w-none break-words text-foreground">
            <ReactMarkdown 
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[rehypeKatex]}
              components={{ code: CodeBlock }}
            >
              {finalContent}
            </ReactMarkdown>
          </div>
          
          {/* Sources */ }
          {!isUser && message.chunks && message.chunks.length > 0 && (
            <MessageSources sources={message.chunks} />
          )}
        </div>
      )}

      {/* Action Buttons (Copy, Feedback) */}
      <div className="flex items-center gap-1 mt-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <button 
          onClick={handleCopyMessage}
          className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
          title="Copy message"
        >
          {copied ? <Check size={14} className="text-green-500" /> : <Copy size={14} />}
        </button>
        {onRegenerate && (
          <button 
            onClick={() => onRegenerate(message.id)}
            className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
            title="Regenerate response"
          >
            <RefreshCw size={14} />
          </button>
        )}
        {onFeedback && (
          <>
            <button 
              onClick={() => onFeedback(message.id, 'up')}
              className={`p-1.5 rounded-md hover:bg-muted transition-colors ${message.feedback === 'up' ? 'text-green-500' : 'text-muted-foreground hover:text-foreground'}`}
              title="Helpful"
            >
              <ThumbsUp size={14} />
            </button>
            <button 
              onClick={() => onFeedback(message.id, 'down')}
              className={`p-1.5 rounded-md hover:bg-muted transition-colors ${message.feedback === 'down' ? 'text-destructive' : 'text-muted-foreground hover:text-foreground'}`}
              title="Not helpful"
            >
              <ThumbsDown size={14} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
