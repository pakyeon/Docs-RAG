import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendMessage, sendTabMessage } from '@/lib/messaging/messages';

describe('messaging helpers', () => {
  beforeEach(() => {
    (globalThis as typeof globalThis & { chrome: typeof chrome }).chrome = {
      runtime: {
        sendMessage: vi.fn(),
        onMessage: {
          addListener: vi.fn(),
        },
      },
      tabs: {
        sendMessage: vi.fn(),
      },
    } as unknown as typeof chrome;
  });

  it('returns successful runtime responses', async () => {
    vi.mocked(chrome.runtime.sendMessage).mockResolvedValue({ ok: true } as never);

    await expect(sendMessage('GET_INDEXES')).resolves.toEqual({ ok: true });
  });

  it('throws when the background returns an error envelope', async () => {
    vi.mocked(chrome.runtime.sendMessage).mockResolvedValue({ error: 'boom' } as never);

    await expect(sendMessage('ANALYZE_SCOPE', { url: 'https://example.com' })).rejects.toThrow('boom');
  });

  it('throws when a tab message returns an error envelope', async () => {
    vi.mocked(chrome.tabs.sendMessage).mockResolvedValue({ error: 'tab failure' } as never);

    await expect(sendTabMessage(1, 'SEARCH_QUERY', { query: 'test', indexIds: [] })).rejects.toThrow('tab failure');
  });
});
