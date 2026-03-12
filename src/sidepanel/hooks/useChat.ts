/**
 * useChat Hook
 * Manages chat state and communication with the service worker
 * for RAG queries with streaming responses.
 */
import { useState, useCallback, useRef, useEffect } from 'react';
import type { ChatMessage, Citation, ExtensionMessage, SearchStatusPayload } from '@/types';

export interface StatusStep {
  id: string;
  label: string;
  detail?: string;
  status: 'pending' | 'active' | 'done' | 'error';
  timestamp: number;
}

interface UseChatOptions {
  indexIds: string[];
}

interface UseChatReturn {
  messages: ChatMessage[];
  isLoading: boolean;
  error: string | null;
  sendMessage: (content: string) => void;
  clearMessages: () => void;
  cancelMessage: () => void;
  setFeedback: (messageId: string, feedback: 'up' | 'down') => void;
  regenerateMessage: (messageId: string) => void;
  editMessage: (messageId: string, newContent: string) => void;
  statusSteps: StatusStep[];
}

export function useChat({ indexIds }: UseChatOptions): UseChatReturn {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusSteps, setStatusSteps] = useState<StatusStep[]>([]);
  const statusStepsRef = useRef<StatusStep[]>([]);
  const currentAssistantId = useRef<string | null>(null);

  // Listen for streaming responses from service worker
  useEffect(() => {
    const listener = (message: ExtensionMessage) => {
      if (message.type === 'SEARCH_STATUS') {
        const payload = message.payload as SearchStatusPayload;
        setStatusSteps((prev) => {
          const existing = prev.findIndex((s) => s.id === payload.id);
          const newStep: StatusStep = { ...payload, timestamp: Date.now() };
          let next: StatusStep[];
          if (existing >= 0) {
            next = [...prev];
            next[existing] = newStep;
          } else {
            next = [...prev, newStep];
          }
          statusStepsRef.current = next;
          return next;
        });
        return;
      }

      if (message.type !== 'SEARCH_RESULT') return;

      const payload = message.payload as {
        type: 'token' | 'complete' | 'error';
        token?: string;
        answer?: string;
        citations?: Citation[];
        error?: string;
      };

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
        // Finalize the message with citations and statusSteps
        setMessages((prev) =>
          prev.map((m) =>
            m.id === currentAssistantId.current
              ? { 
                  ...m, 
                  content: payload.answer || m.content, 
                  citations: payload.citations,
                  statusSteps: [...statusStepsRef.current]
                }
              : m,
          ),
        );
        setIsLoading(false);
        currentAssistantId.current = null;
        setStatusSteps([]);
        statusStepsRef.current = [];
      } else if (payload.type === 'error') {
        setError(payload.error || 'Search failed');
        setIsLoading(false);
        // Remove empty assistant message
        if (currentAssistantId.current) {
          setMessages((prev) => prev.filter((m) => m.id !== currentAssistantId.current));
          currentAssistantId.current = null;
        }
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const sendMessage = useCallback(
    (content: string) => {
      if (!content.trim() || indexIds.length === 0 || isLoading) return;

      setError(null);
      setStatusSteps([]);

      // Add user message
      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}-user`,
        role: 'user',
        content: content.trim(),
        timestamp: Date.now(),
      };

      // Create empty assistant message for streaming
      const assistantId = `msg-${Date.now()}-assistant`;
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
      };

      currentAssistantId.current = assistantId;
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setIsLoading(true);

      // Send to service worker
      chrome.runtime.sendMessage({
        type: 'SEARCH_QUERY',
        payload: { query: content.trim(), indexIds },
      });
    },
    [indexIds, isLoading],
  );

  const cancelMessage = useCallback(() => {
    if (!isLoading) return;

    // Send cancel request to background
    chrome.runtime.sendMessage({ type: 'CANCEL_SEARCH' });

    // Immediately stop loading UI and finalize current message
    setIsLoading(false);
    setStatusSteps([]);

    if (currentAssistantId.current) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === currentAssistantId.current
            ? { ...m, content: m.content || '*(Generation stopped)*' }
            : m,
        ),
      );
      currentAssistantId.current = null;
    }
  }, [isLoading]);

  const clearMessages = useCallback(() => {
    setMessages([]);
    setError(null);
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
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
      };
      
      currentAssistantId.current = assistantId;
      setError(null);
      setStatusSteps([]);
      
      chrome.runtime.sendMessage({
        type: 'SEARCH_QUERY',
        payload: { query: userMsg.content, indexIds },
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
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
      };
      
      currentAssistantId.current = assistantId;
      setError(null);
      setStatusSteps([]);
      
      chrome.runtime.sendMessage({
        type: 'SEARCH_QUERY',
        payload: { query: newContent.trim(), indexIds },
      });
      
      return [...newMessages, editedUserMsg, assistantMsg];
    });
    setIsLoading(true);
  }, [indexIds, isLoading]);

  return { messages, isLoading, error, sendMessage, clearMessages, cancelMessage, setFeedback, regenerateMessage, editMessage, statusSteps };
}
