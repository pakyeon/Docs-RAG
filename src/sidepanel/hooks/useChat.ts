/**
 * useChat Hook
 * Manages chat state and communication with the service worker
 * for RAG queries with streaming responses.
 */
import { useState, useCallback, useRef, useEffect } from 'react';
import type {
  ChatMessage,
  SearchDiagnostics,
  ExtensionMessage,
  SearchResultEventPayload,
  SearchQueryPayload,
  SearchStatusPayload,
} from '@/types';

interface UseChatOptions {
  indexIds: string[];
}

interface UseChatReturn {
  messages: ChatMessage[];
  searchStatuses: SearchStatusPayload[];
  isLoading: boolean;
  error: string | null;
  sendMessage: (content: string) => void;
  clearMessages: () => void;
  cancelMessage: () => void;
  replaceMessages: (messages: ChatMessage[]) => void;
  setFeedback: (messageId: string, feedback: 'up' | 'down') => void;
  regenerateMessage: (messageId: string) => void;
  editMessage: (messageId: string, newContent: string) => void;
}

export function useChat({ indexIds }: UseChatOptions): UseChatReturn {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [searchStatuses, setSearchStatuses] = useState<SearchStatusPayload[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currentAssistantId = useRef<string | null>(null);
  const activeRequestId = useRef<string | null>(null);
  const currentDiagnostics = useRef<Partial<SearchDiagnostics> | null>(null);

  const finalizeDiagnostics = useCallback(
    (status: SearchDiagnostics['status'], errorMessage?: string): SearchDiagnostics | undefined => {
      const requestId = activeRequestId.current;
      if (!requestId) return undefined;

      const base = currentDiagnostics.current || {};
      const diagnostics: SearchDiagnostics = {
        requestId,
        query: base.query || '',
        normalizedQuery: base.normalizedQuery || base.query || '',
        indexIds: base.indexIds || [],
        indexNames: base.indexNames || [],
        routing: base.routing || { strategy: 'direct', reason: 'not available' },
        subQueries: base.subQueries && base.subQueries.length > 0 ? base.subQueries : [base.query || ''].filter(Boolean),
        embeddingProviders: base.embeddingProviders || [],
        candidateCount: base.candidateCount || 0,
        evidenceCount: base.evidenceCount || 0,
        expandedCount: base.expandedCount || 0,
        status,
        ...(errorMessage ? { error: errorMessage } : {}),
      };

      currentDiagnostics.current = diagnostics;
      return diagnostics;
    },
    [],
  );

  // Listen for streaming responses from service worker
  useEffect(() => {
    const listener = (message: ExtensionMessage) => {

      if (message.type === 'SEARCH_STATUS') {
        const payload = message.payload as SearchStatusPayload;
        if (!payload || activeRequestId.current !== payload.requestId) return;

        setSearchStatuses((prev) => {
          const next = prev.filter((status) => status.id !== payload.id);
          next.push(payload);
          return next;
        });
        if (payload.diagnostics) {
          currentDiagnostics.current = {
            ...(currentDiagnostics.current || {}),
            ...payload.diagnostics,
          };
        }
        return;
      }

      if (message.type !== 'SEARCH_RESULT') return;

      const payload = message.payload as SearchResultEventPayload;
      if (!payload || activeRequestId.current !== payload.requestId) return;

      if (payload.type === 'token' && currentAssistantId.current) {
        // Append token to current assistant message
        setMessages((prev) =>
          prev.map((m) =>
            m.id === currentAssistantId.current
              ? { ...m, content: m.content + (payload.token || '') }
              : m,
          ),
        );
      } else if (payload.type === 'complete' && currentAssistantId.current) {
        // Finalize the message.
        // IMPORTANT: capture the ref value into a local variable BEFORE calling setMessages.
        // setMessages(fn) queues fn for later execution; by the time React runs it,
        // currentAssistantId.current has already been set to null,
        // causing m.id === currentAssistantId.current to never match.
        const idToFinalize = currentAssistantId.current;
        currentAssistantId.current = null; // clear ref immediately
        setMessages((prev) =>
          prev.map((m) =>
            m.id === idToFinalize
              ? { 
                  ...m, 
                  content: payload.answer || m.content,
                  chunks: payload.chunks,
                  diagnostics: payload.diagnostics,
                }
              : m,
          ),
        );
        activeRequestId.current = null;
        currentDiagnostics.current = null;
        setSearchStatuses([]);
        setIsLoading(false);
      } else if (payload.type === 'error') {
        setError(payload.error || 'Search failed');
        setIsLoading(false);
        if (currentAssistantId.current) {
          const idToFinalize = currentAssistantId.current;
          const diagnostics = payload.diagnostics || finalizeDiagnostics('error', payload.error || 'Search failed');
          setMessages((prev) =>
            prev.map((m) =>
              m.id === idToFinalize
                ? {
                    ...m,
                    content: m.content || '*(Search failed before a response was generated.)*',
                    diagnostics,
                  }
                : m,
            ),
          );
          currentAssistantId.current = null;
        }
        activeRequestId.current = null;
        currentDiagnostics.current = null;
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [finalizeDiagnostics]);

  const sendMessage = useCallback(
    (content: string) => {
      if (!content.trim() || indexIds.length === 0 || isLoading) return;

      setError(null);

      // Add user message
      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}-user`,
        role: 'user',
        content: content.trim(),
        timestamp: Date.now(),
      };

      // Create empty assistant message for streaming
      const assistantId = `msg-${Date.now()}-assistant`;
      const requestId = `search-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
      };

      currentAssistantId.current = assistantId;
      activeRequestId.current = requestId;
      currentDiagnostics.current = null;
      setSearchStatuses([]);
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setIsLoading(true);

      // Send to service worker
      const payload: SearchQueryPayload = {
        query: content.trim(),
        indexIds,
        requestId,
      };
      chrome.runtime.sendMessage({
        type: 'SEARCH_QUERY',
        payload,
      });
    },
    [indexIds, isLoading],
  );

  const cancelMessage = useCallback(() => {
    if (!isLoading) return;

    // Send cancel request to background
    chrome.runtime.sendMessage({
      type: 'CANCEL_SEARCH',
      payload: { requestId: activeRequestId.current || undefined },
    });

    // Immediately stop loading UI and finalize current message
    setIsLoading(false);
    const cancelledStatus: SearchStatusPayload = {
      requestId: activeRequestId.current || 'cancelled',
      id: 'cancelled',
      label: 'Search cancelled',
      detail: 'Kept any partial response that was already generated.',
      status: 'cancelled',
    };
    setSearchStatuses((prev) => [...prev.filter((status) => status.id !== 'cancelled'), cancelledStatus]);

    if (currentAssistantId.current) {
      const idToFinalize = currentAssistantId.current;
      const diagnostics = finalizeDiagnostics('cancelled');
      setMessages((prev) =>
        prev.map((m) =>
          m.id === idToFinalize
            ? {
                ...m,
                content: m.content || '*(Generation stopped before completion.)*',
                diagnostics,
              }
            : m,
        ),
      );
      currentAssistantId.current = null;
    }
    activeRequestId.current = null;
    currentDiagnostics.current = null;
  }, [finalizeDiagnostics, isLoading]);

  const clearMessages = useCallback(() => {
    setMessages([]);
    setError(null);
    setSearchStatuses([]);
    currentDiagnostics.current = null;
  }, []);

  const replaceMessages = useCallback((nextMessages: ChatMessage[]) => {
    setMessages(nextMessages);
    setError(null);
    setSearchStatuses([]);
    setIsLoading(false);
    currentAssistantId.current = null;
    activeRequestId.current = null;
    currentDiagnostics.current = null;
  }, []);

  const setFeedback = useCallback((messageId: string, feedback: 'up' | 'down') => {
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, feedback } : m)),
    );
  }, []);

  const regenerateMessage = useCallback((messageId: string) => {
    if (isLoading || indexIds.length === 0) return;
    
    setMessages(prev => {
      const msgIndex = prev.findIndex(m => m.id === messageId);
      if (msgIndex <= 0) return prev;
      
      let userMsgIndex = msgIndex - 1;
      while (userMsgIndex >= 0 && prev[userMsgIndex].role !== 'user') userMsgIndex--;
      if (userMsgIndex < 0) return prev;
      
      const userMsg = prev[userMsgIndex];
      const newMessages = prev.slice(0, msgIndex);
      
      const assistantId = `msg-${Date.now()}-assistant`;
      const requestId = `search-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
      };
      
      currentAssistantId.current = assistantId;
      activeRequestId.current = requestId;
      currentDiagnostics.current = null;
      setSearchStatuses([]);
      setError(null);
      
      chrome.runtime.sendMessage({
        type: 'SEARCH_QUERY',
        payload: { query: userMsg.content, indexIds, requestId },
      });
      
      return [...newMessages, assistantMsg];
    });
    // Need to set isLoading outside setState to avoid race
    setIsLoading(true);
  }, [indexIds, isLoading]);

  const editMessage = useCallback((messageId: string, newContent: string) => {
    if (isLoading || indexIds.length === 0 || !newContent.trim()) return;
    
    setMessages(prev => {
      const msgIndex = prev.findIndex(m => m.id === messageId);
      if (msgIndex < 0) return prev;
      
      const newMessages = prev.slice(0, msgIndex);
      const editedUserMsg: ChatMessage = {
        ...prev[msgIndex],
        content: newContent.trim(),
        timestamp: Date.now()
      };
      
      const assistantId = `msg-${Date.now()}-assistant`;
      const requestId = `search-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
      };
      
      currentAssistantId.current = assistantId;
      activeRequestId.current = requestId;
      currentDiagnostics.current = null;
      setSearchStatuses([]);
      setError(null);
      
      chrome.runtime.sendMessage({
        type: 'SEARCH_QUERY',
        payload: { query: newContent.trim(), indexIds, requestId },
      });
      
      return [...newMessages, editedUserMsg, assistantMsg];
    });
    setIsLoading(true);
  }, [indexIds, isLoading]);

  return {
    messages,
    searchStatuses,
    isLoading,
    error,
    sendMessage,
    clearMessages,
    cancelMessage,
    replaceMessages,
    setFeedback,
    regenerateMessage,
    editMessage,
  };
}
