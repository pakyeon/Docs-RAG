import { useState, useRef, useEffect } from 'react';
import ChatMessage from './ChatMessage';
import IndexSelector from './IndexSelector';
import type { DocsIndex } from '@/types';
import { sendMessage } from '@/lib/messaging/messages';
import { useChat } from '../hooks/useChat';
import { MessageSquare, Trash2 } from 'lucide-react';
import { Button } from '@/sidepanel/components/ui/button';
import { Alert, AlertDescription } from '@/sidepanel/components/ui/alert';
import { ScrollArea } from '@/sidepanel/components/ui/scroll-area';
import MessageInput from './MessageInput';

interface ChatPanelProps {}

export default function ChatPanel(_props: ChatPanelProps) {
  const [indexes, setIndexes] = useState<DocsIndex[]>([]);
  const [currentIndexes, setCurrentIndexes] = useState<string[]>([]);
  const [input, setInput] = useState('');
  
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Use custom hook for chat logic (handles streaming)
  const { messages, isLoading, error, sendMessage: sendChat, clearMessages, cancelMessage, setFeedback, regenerateMessage, editMessage } = useChat({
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

  const handleSend = () => {
    if (!input.trim() || isLoading || currentIndexes.length === 0) return;
    sendChat(input);
    setInput('');
  };

  return (
    <div className="flex flex-col h-full overflow-hidden bg-gradient-to-br from-background via-muted/10 to-muted/30">
      {/* Index Selector Header */}
      <div className="px-4 py-2.5 glass-panel border-b-0 border-b border-border shadow-sm flex justify-between items-center z-10 sticky top-0 backdrop-blur-xl">
        <div className="flex-1">
          <IndexSelector
            indexes={indexes}
            selectedIds={currentIndexes}
            onChange={setCurrentIndexes}
          />
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 ml-2 shrink-0 text-muted-foreground/70 transition-all hover:text-destructive hover:bg-destructive/10 hover:shadow-sm"
          onClick={clearMessages}
          title="Clear conversation"
          disabled={messages.length === 0}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-5 pb-4">
        <div className="flex flex-col gap-6 w-full h-full pt-4">
          {messages.length === 0 && (
            <div className="flex flex-col items-center justify-center flex-1 text-center py-20 px-4 opacity-80 animate-fade-in mt-10">
              <div className="mb-6 p-4 rounded-full bg-primary/5 text-primary ring-1 ring-primary/20 shadow-sm">
                <MessageSquare size={36} strokeWidth={1.5} />
              </div>
              <p className="text-xl font-medium tracking-tight mb-2 text-foreground/90">
                Research begins here
              </p>
              <p className="text-sm text-muted-foreground max-w-[260px] leading-relaxed">
                {indexes.length === 0 
                  ? 'Connect a documentation index from the Indexes tab to start exploring.' 
                  : 'Select your preferred documentation index and ask any technical question.'}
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
              <div className="loading-dots mt-3 ml-2">
                <span></span><span></span><span></span>
              </div>
            </div>
          )}

          {error && (
            <Alert variant="destructive" className="glass-panel border-destructive/30 bg-destructive/5 text-destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div ref={messagesEndRef} className="h-2 w-full shrink-0" />
        </div>
      </div>

      {/* Input Area */}
      <div className="p-3 sm:p-4 bg-transparent pt-0 z-10 shrink-0">
        <MessageInput
          input={input}
          setInput={setInput}
          onSubmit={handleSend}
          isLoading={isLoading}
          onStop={cancelMessage}
          disabled={currentIndexes.length === 0}
        />
      </div>
    </div>
  );
}
