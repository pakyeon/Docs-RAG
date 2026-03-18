import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildThreadTitle, deleteStoredThread, loadActiveThreadId, loadStoredThreads } from '../chat-persistence';

describe('buildThreadTitle', () => {
  beforeEach(() => {
    const storage = new Map<string, unknown>();
    (globalThis as typeof globalThis & { chrome: typeof chrome }).chrome = {
      storage: {
        local: {
          get: vi.fn(async (keys?: string | string[] | Record<string, unknown> | null) => {
            if (!keys) {
              return Object.fromEntries(storage.entries());
            }
            if (typeof keys === 'string') {
              return { [keys]: storage.get(keys) };
            }
            if (Array.isArray(keys)) {
              return Object.fromEntries(keys.map((key) => [key, storage.get(key)]));
            }
            return Object.fromEntries(
              Object.entries(keys).map(([key, defaultValue]) => [key, storage.has(key) ? storage.get(key) : defaultValue]),
            );
          }),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.entries(items).forEach(([key, value]) => storage.set(key, value));
          }),
          remove: vi.fn(async (keys: string | string[]) => {
            const nextKeys = Array.isArray(keys) ? keys : [keys];
            nextKeys.forEach((key) => storage.delete(key));
          }),
        },
      },
    } as unknown as typeof chrome;
  });

  it('uses the first user message as the thread title', () => {
    const title = buildThreadTitle([
      { id: '1', role: 'assistant', content: 'Hello', timestamp: 1 },
      { id: '2', role: 'user', content: 'How do I configure auth providers in this app?', timestamp: 2 },
    ]);

    expect(title).toBe('How do I configure auth providers in this app?');
  });

  it('truncates long user messages', () => {
    const title = buildThreadTitle([
      {
        id: '2',
        role: 'user',
        content: 'This is a very long thread title that should be truncated once it crosses the display limit for the recent thread selector',
        timestamp: 2,
      },
    ]);

    expect(title.endsWith('...')).toBe(true);
    expect(title.length).toBeLessThanOrEqual(51);
  });

  it('clears the active thread id when deleting the last active thread', async () => {
    await chrome.storage.local.set({
      docs_rag_chat_threads: [
        {
          id: 'thread-1',
          title: 'Only thread',
          indexIds: ['index-1'],
          messages: [{ id: 'msg-1', role: 'user', content: 'hello', timestamp: 1 }],
          updatedAt: 1,
        },
      ],
      docs_rag_active_thread_id: 'thread-1',
    });

    await expect(deleteStoredThread('thread-1')).resolves.toEqual([]);
    await expect(loadStoredThreads()).resolves.toEqual([]);
    await expect(loadActiveThreadId()).resolves.toBeNull();
  });
});
