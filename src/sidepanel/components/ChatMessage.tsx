import { lazy, memo, Suspense, useDeferredValue, useState } from 'react';
import { Copy, Check, ThumbsUp, ThumbsDown, Edit2, RefreshCw } from 'lucide-react';
import type { ChatMessage as ChatMessageType } from '@/types';
import MessageSources from './MessageSources';
import SearchDiagnosticsCard from './SearchDiagnosticsCard';

interface ChatMessageProps {
  message: ChatMessageType;
  onFeedback?: (messageId: string, feedback: 'up' | 'down') => void;
  onEdit?: (messageId: string, newContent: string) => void;
  onRegenerate?: (messageId: string) => void;
}

const MessageMarkdown = lazy(() => import('./MessageMarkdown'));

function ChatMessage({ message, onFeedback, onEdit, onRegenerate }: ChatMessageProps) {
  const isUser = message.role === 'user';
  const [copied, setCopied] = useState(false);
  const deferredContent = useDeferredValue(message.content);
  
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
  const processedContent = deferredContent.replace(/\[\[(\d+)\]\]/g, '[$1](#cite-$1)');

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
          <Suspense fallback={<div className="text-sm text-muted-foreground">Rendering response...</div>}>
            <MessageMarkdown content={finalContent} />
          </Suspense>
          
          {!isUser && message.diagnostics && (
            <SearchDiagnosticsCard diagnostics={message.diagnostics} />
          )}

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

export default memo(ChatMessage);
