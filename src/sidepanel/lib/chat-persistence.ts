import type { ChatMessage } from '@/types';

export interface StoredChatThread {
  id: string;
  title: string;
  indexIds: string[];
  messages: ChatMessage[];
  updatedAt: number;
}

const THREADS_KEY = 'docs_rag_chat_threads';
const ACTIVE_THREAD_KEY = 'docs_rag_active_thread_id';
const RECENT_SCOPE_KEY = 'docs_rag_recent_scope';
const MAX_THREADS = 5;

export async function loadStoredThreads(): Promise<StoredChatThread[]> {
  const result = await chrome.storage.local.get(THREADS_KEY);
  return Array.isArray(result[THREADS_KEY]) ? result[THREADS_KEY] as StoredChatThread[] : [];
}

export async function saveStoredThread(thread: StoredChatThread): Promise<StoredChatThread[]> {
  const threads = await loadStoredThreads();
  const nextThreads = [thread, ...threads.filter((item) => item.id !== thread.id)]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_THREADS);
  await chrome.storage.local.set({ [THREADS_KEY]: nextThreads });
  return nextThreads;
}

export async function deleteStoredThread(threadId: string): Promise<StoredChatThread[]> {
  const [threads, activeThreadId] = await Promise.all([
    loadStoredThreads(),
    loadActiveThreadId(),
  ]);
  const nextThreads = threads.filter((thread) => thread.id !== threadId);
  await chrome.storage.local.set({ [THREADS_KEY]: nextThreads });
  if (activeThreadId === threadId) {
    await saveActiveThreadId(null);
  }
  return nextThreads;
}

export async function loadActiveThreadId(): Promise<string | null> {
  const result = await chrome.storage.local.get(ACTIVE_THREAD_KEY);
  return typeof result[ACTIVE_THREAD_KEY] === 'string' ? result[ACTIVE_THREAD_KEY] : null;
}

export async function saveActiveThreadId(threadId: string | null): Promise<void> {
  if (!threadId) {
    await chrome.storage.local.remove(ACTIVE_THREAD_KEY);
    return;
  }
  await chrome.storage.local.set({ [ACTIVE_THREAD_KEY]: threadId });
}

export async function loadRecentScope(): Promise<string[]> {
  const result = await chrome.storage.local.get(RECENT_SCOPE_KEY);
  return Array.isArray(result[RECENT_SCOPE_KEY]) ? result[RECENT_SCOPE_KEY] as string[] : [];
}

export async function saveRecentScope(indexIds: string[]): Promise<void> {
  await chrome.storage.local.set({ [RECENT_SCOPE_KEY]: indexIds });
}

export function buildThreadTitle(messages: ChatMessage[]): string {
  const firstUserMessage = messages.find((message) => message.role === 'user');
  if (!firstUserMessage) {
    return 'Untitled thread';
  }

  const normalized = firstUserMessage.content.replace(/\s+/g, ' ').trim();
  return normalized.length <= 48 ? normalized : `${normalized.slice(0, 47).trimEnd()}...`;
}
