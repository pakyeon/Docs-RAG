import { useState, useRef, useEffect } from 'react';
import ChatMessage from './ChatMessage';
import IndexSelector from './IndexSelector';
import type { DocsIndex } from '@/types';
import { sendMessage } from '@/lib/messaging/messages';
import { useChat } from '../hooks/useChat';
import { MessageSquare, ArrowUp, Square, Trash2 } from 'lucide-react';
import { Button } from '@/sidepanel/components/ui/button';
import { Textarea } from '@/sidepanel/components/ui/textarea';
import { Alert, AlertDescription } from '@/sidepanel/components/ui/alert';
import { ScrollArea } from '@/sidepanel/components/ui/scroll-area';

interface ChatPanelProps {}

export default function ChatPanel(_props: ChatPanelProps) {
  const [indexes, setIndexes] = useState<DocsIndex[]>([]);
  const [currentIndexes, setCurrentIndexes] = useState<string[]>([]);
  const [input, setInput] = useState('');
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Use custom hook for chat logic (handles streaming)
  const { messages, isLoading, error, sendMessage: sendChat, clearMessages, cancelMessage, statusSteps, setFeedback, regenerateMessage, editMessage } = useChat({
    indexIds: currentIndexes,
  });

  // Load indexes on mount, and refresh when indexing completes
  useEffect(() => {
    loadIndexes();

    const listener = (message: { type: string }) => {
      if (message.type === 'INDEXING_COMPLETE') {
        loadIndexes();
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const loadIndexes = async () => {
    try {
      const result = await sendMessage<DocsIndex[]>('GET_INDEXES');
      const list = Array.isArray(result) ? result.filter(i => i.status === 'ready') : [];
      setIndexes(list);
      // Auto-select first index if none selected
      if (currentIndexes.length === 0 && list.length > 0) {
        setCurrentIndexes([list[0].id]);
      }
    } catch (error) {
      console.error('Failed to load indexes:', error);
    }
  };

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  // Auto-resize textarea
  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
      inputRef.current.style.height = `${Math.min(inputRef.current.scrollHeight, 120)}px`;
    }
  }, [input]);

  const handleSend = () => {
    if (!input.trim() || isLoading || currentIndexes.length === 0) return;
    sendChat(input);
    setInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      if (e.nativeEvent.isComposing) return;
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Index Selector */}
      <div className="px-4 py-2 border-b border-border bg-muted/50">
        <IndexSelector
          indexes={indexes}
          selectedIds={currentIndexes}
          onChange={setCurrentIndexes}
        />
      </div>

      {/* Messages Area */}
      <ScrollArea className="flex-1">
        <div className="p-4 flex flex-col gap-4">
          {messages.length === 0 && (
            <div className="flex flex-col items-center justify-center flex-1 text-center py-16 opacity-70">
              <div className="mb-3 opacity-50">
                <MessageSquare size={48} />
              </div>
              <p className="text-base font-semibold mb-1">Ask anything about your docs</p>
              <p className="text-sm text-muted-foreground">
                {indexes.length === 0 
                  ? 'Index a documentation site first to get started.' 
                  : 'Select an index and ask a question.'}
              </p>
            </div>
          )}

          {messages.map((msg) => (
            <ChatMessage
              key={msg.id}
              message={msg}
              onFeedback={setFeedback}
              onEdit={editMessage}
              onRegenerate={msg.role === 'assistant' ? regenerateMessage : undefined}
            />
          ))}

          {isLoading && messages.length > 0 && messages[messages.length - 1].role === 'user' && (
            <div className="flex flex-col gap-1 animate-fade-in">
              <div className="loading-dots mt-2 ml-1">
                <span></span><span></span><span></span>
              </div>
            </div>
          )}

          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div ref={messagesEndRef} />
        </div>
      </ScrollArea>

      {/* Input Area */}
      <div className="px-4 py-3 border-t border-border bg-card">
        <div className="flex gap-2 items-end">
          <Textarea
            ref={inputRef}
            placeholder={currentIndexes.length > 0 ? "Ask a question..." : "Select an index first"}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={1}
            disabled={currentIndexes.length === 0}
            className="flex-1 !min-h-[36px] max-h-[120px] resize-none border border-input overflow-hidden focus:overflow-auto"
          />
          <div className="flex gap-1">
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0"
              onClick={clearMessages}
              title="Clear conversation"
              disabled={messages.length === 0}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
            {isLoading ? (
              <Button
                variant="destructive"
                size="icon"
                className="h-9 w-9 shrink-0"
                onClick={cancelMessage}
                title="Stop generating"
              >
                <Square className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                size="icon"
                className="h-9 w-9 shrink-0"
                onClick={handleSend}
                disabled={!input.trim() || currentIndexes.length === 0}
                title="Send message"
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
