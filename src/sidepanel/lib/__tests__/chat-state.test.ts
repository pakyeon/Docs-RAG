import { describe, expect, it } from 'vitest';
import type { DocsIndex, ExtensionSettings } from '@/types';
import { getChatBlockedState } from '../chat-state';

const baseSettings: Partial<ExtensionSettings> = {
  llmProvider: 'openai',
  openaiApiKey: 'sk-test',
  googleApiKey: '',
};

const openAiIndex: DocsIndex = {
  id: 'idx-1',
  name: 'OpenAI Docs',
  baseUrl: 'https://platform.openai.com/docs',
  domain: 'platform.openai.com',
  pageCount: 10,
  chunkCount: 50,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  status: 'ready',
  sizeBytes: 1024,
  embeddingProvider: 'openai',
  embeddingDim: 1536,
};

describe('getChatBlockedState', () => {
  it('requires at least one ready index', () => {
    const state = getChatBlockedState([], [], baseSettings);

    expect(state.kind).toBe('missing-index');
  });

  it('requires an explicit selection when indexes exist', () => {
    const state = getChatBlockedState([openAiIndex], [], baseSettings);

    expect(state.kind).toBe('missing-selection');
  });

  it('blocks when the active chat provider key is missing', () => {
    const state = getChatBlockedState([openAiIndex], ['idx-1'], {
      llmProvider: 'google',
      openaiApiKey: 'sk-test',
      googleApiKey: '',
    });

    expect(state.kind).toBe('missing-key');
    expect(state.detail).toContain('Google Gemini');
  });

  it('blocks when a selected index requires a missing embedding provider key', () => {
    const googleIndex: DocsIndex = { ...openAiIndex, id: 'idx-2', embeddingProvider: 'google' };
    const state = getChatBlockedState([googleIndex], ['idx-2'], baseSettings);

    expect(state.kind).toBe('missing-key');
    expect(state.detail).toContain('Google Gemini');
  });

  it('returns ready when keys and selections are valid', () => {
    const state = getChatBlockedState([openAiIndex], ['idx-1'], baseSettings);

    expect(state.kind).toBe('ready');
  });
});
