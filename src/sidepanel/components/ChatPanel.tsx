import { startTransition, useEffect, useMemo, useRef, useState } from 'react';
import ChatMessage from './ChatMessage';
import IndexSelector from './IndexSelector';
import type { DocsIndex, ExtensionSettings } from '@/types';
import { sendMessage } from '@/lib/messaging/messages';
import { useChat } from '../hooks/useChat';
import { MessageSquare, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/sidepanel/components/ui/button';
import { Alert, AlertDescription } from '@/sidepanel/components/ui/alert';
import MessageInput from './MessageInput';
import { getChatBlockedState } from '../lib/chat-state';
import {
  buildThreadTitle,
  deleteStoredThread,
  loadActiveThreadId,
  loadRecentScope,
  loadStoredThreads,
  saveActiveThreadId,
  saveRecentScope,
  saveStoredThread,
  type StoredChatThread,
} from '../lib/chat-persistence';
import ThreadSelector from './ThreadSelector';
import SearchStatusBar from './SearchStatusBar';
import { Badge } from '@/sidepanel/components/ui/badge';

interface ChatPanelProps {}

export default function ChatPanel(_props: ChatPanelProps) {
  const [indexes, setIndexes] = useState<DocsIndex[]>([]);
  const [currentIndexes, setCurrentIndexes] = useState<string[]>([]);
  const [recentScopeIds, setRecentScopeIds] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [settings, setSettings] = useState<Partial<ExtensionSettings>>({});
  const [threads, setThreads] = useState<StoredChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [currentSiteIds, setCurrentSiteIds] = useState<string[]>([]);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const hasHydratedThread = useRef(false);

  // Use custom hook for chat logic (handles streaming)
  const {
    messages,
    searchStatuses,
    isLoading,
    error,
    sendMessage: sendChat,
    cancelMessage,
    replaceMessages,
    setFeedback,
    regenerateMessage,
    editMessage,
  } = useChat({
    indexIds: currentIndexes,
  });

  // Load indexes on mount, and refresh when indexing completes
  useEffect(() => {
    loadIndexes();
    loadSettings();
    loadThreadState();
    loadCurrentTabContext();

    const listener = (message: { type: string }) => {
      if (message.type === 'INDEXING_COMPLETE') {
        loadIndexes();
      }
    };
    const storageListener: typeof chrome.storage.onChanged.addListener extends (callback: infer T) => void ? T : never = (changes, areaName) => {
      if (areaName === 'local' && changes.docs_rag_settings) {
        setSettings(changes.docs_rag_settings.newValue || {});
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    chrome.storage.onChanged.addListener(storageListener);
    return () => {
      chrome.runtime.onMessage.removeListener(listener);
      chrome.storage.onChanged.removeListener(storageListener);
    };
  }, []);

  const loadIndexes = async () => {
    try {
      const result = await sendMessage<DocsIndex[]>('GET_INDEXES');
      const list = Array.isArray(result) ? result.filter(i => i.status === 'ready') : [];
      setIndexes(list);
    } catch (error) {
      console.error('Failed to load indexes:', error);
    }
  };

  const loadSettings = async () => {
    const stored = await chrome.storage.local.get('docs_rag_settings');
    setSettings(stored.docs_rag_settings || {});
  };

  const loadThreadState = async () => {
    const [storedThreads, storedActiveThreadId, recentScope] = await Promise.all([
      loadStoredThreads(),
      loadActiveThreadId(),
      loadRecentScope(),
    ]);
    setThreads(storedThreads);
    setRecentScopeIds(recentScope);
    if (storedActiveThreadId) {
      setActiveThreadId(storedActiveThreadId);
    }
  };

  const loadCurrentTabContext = async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) return;
    let hostname = '';
    try {
      hostname = new URL(tab.url).hostname;
    } catch {
      setCurrentSiteIds([]);
      return;
    }
    setCurrentSiteIds(
      indexes
        .filter((index) => hostname === index.domain || hostname.endsWith(`.${index.domain}`) || index.domain.endsWith(`.${hostname}`))
        .map((index) => index.id),
    );
  };

  useEffect(() => {
    loadCurrentTabContext();
  }, [indexes]);

  useEffect(() => {
    if (hasHydratedThread.current) return;
    if (indexes.length === 0) return;

    hasHydratedThread.current = true;
    const candidateThread =
      threads.find((thread) => thread.id === activeThreadId) ||
      threads[0];

    if (candidateThread) {
      const validIds = candidateThread.indexIds.filter((id) => indexes.some((index) => index.id === id));
      if (validIds.length > 0) {
        setCurrentIndexes(validIds);
      }
      replaceMessages(candidateThread.messages);
      setActiveThreadId(candidateThread.id);
      void saveActiveThreadId(candidateThread.id);
      if (validIds.length > 0) {
        return;
      }
    }

    if (recentScopeIds.length > 0) {
      const validRecentIds = recentScopeIds.filter((id) => indexes.some((index) => index.id === id));
      if (validRecentIds.length > 0) {
        setCurrentIndexes(validRecentIds);
        return;
      }
    }

    if (currentIndexes.length === 0 && indexes.length > 0) {
      setCurrentIndexes([indexes[0].id]);
    }
  }, [indexes, threads, activeThreadId, replaceMessages, recentScopeIds, currentIndexes]);

  useEffect(() => {
    if (currentIndexes.length === 0) return;
    setRecentScopeIds(currentIndexes);
    void saveRecentScope(currentIndexes);
  }, [currentIndexes]);

  useEffect(() => {
    if (isLoading || messages.length === 0) return;

    const threadId = activeThreadId || `thread-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const thread: StoredChatThread = {
      id: threadId,
      title: buildThreadTitle(messages),
      indexIds: currentIndexes,
      messages,
      updatedAt: Date.now(),
    };

    setActiveThreadId(threadId);
    void saveActiveThreadId(threadId);
    void saveStoredThread(thread).then(setThreads);
  }, [messages, currentIndexes, isLoading, activeThreadId]);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const handleSend = () => {
    if (!input.trim() || isLoading || currentIndexes.length === 0) return;
    sendChat(input);
    setInput('');
  };

  const handleNewThread = () => {
    if (isLoading) {
      cancelMessage();
    }
    startTransition(() => {
      replaceMessages([]);
      setInput('');
      setActiveThreadId(null);
      void saveActiveThreadId(null);
    });
  };

  const handleClearConversation = async () => {
    if (activeThreadId) {
      const nextThreads = await deleteStoredThread(activeThreadId);
      setThreads(nextThreads);
    }
    handleNewThread();
  };

  const handleSelectThread = (threadId: string) => {
    const thread = threads.find((item) => item.id === threadId);
    if (!thread) return;
    if (isLoading) {
      cancelMessage();
    }

    startTransition(() => {
      setCurrentIndexes(thread.indexIds.filter((id) => indexes.some((index) => index.id === id)));
      replaceMessages(thread.messages);
      setInput('');
      setActiveThreadId(thread.id);
      void saveActiveThreadId(thread.id);
    });
  };

  const blockedState = getChatBlockedState(indexes, currentIndexes, settings);
  const inputDisabled = blockedState.kind !== 'ready';
  const scopeSummary = useMemo(() => {
    if (currentIndexes.length === 0) return 'No scope selected';
    const allIds = indexes.map((index) => index.id);
    if (currentIndexes.length === allIds.length && allIds.length > 1) return 'All indexes';
    if (currentSiteIds.length > 0 && currentIndexes.length === currentSiteIds.length && currentIndexes.every((id) => currentSiteIds.includes(id))) {
      return 'Current site';
    }
    if (recentScopeIds.length > 0 && currentIndexes.length === recentScopeIds.length && currentIndexes.every((id) => recentScopeIds.includes(id))) {
      return 'Recent scope';
    }
    return currentIndexes.length === 1 ? '1 index' : `${currentIndexes.length} indexes`;
  }, [currentIndexes, indexes, currentSiteIds, recentScopeIds]);

  return (
    <div className="flex flex-col h-full overflow-hidden bg-gradient-to-br from-background via-muted/10 to-muted/30">
      {/* Index Selector Header */}
      <div className="px-4 py-2.5 glass-panel border-b-0 border-b border-border shadow-sm flex flex-col gap-2 z-10 sticky top-0 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <IndexSelector
              indexes={indexes}
              selectedIds={currentIndexes}
              currentSiteIds={currentSiteIds}
              recentIds={recentScopeIds}
              onChange={setCurrentIndexes}
            />
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 text-muted-foreground/70 transition-all hover:text-foreground hover:bg-accent/70"
            onClick={handleNewThread}
            title="Start a new thread"
          >
            <Plus className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 text-muted-foreground/70 transition-all hover:text-destructive hover:bg-destructive/10 hover:shadow-sm"
            onClick={handleClearConversation}
            title="Clear conversation"
            disabled={messages.length === 0 && !activeThreadId}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="shrink-0">{scopeSummary}</Badge>
          <div className="min-w-0 flex-1">
            <ThreadSelector
              threads={threads}
              activeThreadId={activeThreadId}
              onSelect={handleSelectThread}
            />
          </div>
        </div>
      </div>

      <SearchStatusBar statuses={searchStatuses} />

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-5 pb-4">
        <div className="flex flex-col gap-6 w-full h-full pt-4">
          {messages.length === 0 && (
            <div className="flex flex-col items-center justify-center flex-1 text-center py-20 px-4 opacity-80 animate-fade-in mt-10">
              <div className="mb-6 p-4 rounded-full bg-primary/5 text-primary ring-1 ring-primary/20 shadow-sm">
                <MessageSquare size={36} strokeWidth={1.5} />
              </div>
              <p className="text-xl font-medium tracking-tight mb-2 text-foreground/90">
                {blockedState.title}
              </p>
              <p className="text-sm text-muted-foreground max-w-[260px] leading-relaxed">
                {blockedState.detail}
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
          disabled={inputDisabled}
          placeholder={blockedState.placeholder}
        />
      </div>
    </div>
  );
}
