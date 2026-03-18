import { describe, expect, it } from 'vitest';
import { buildThreadTitle } from '../chat-persistence';

describe('buildThreadTitle', () => {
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
});
