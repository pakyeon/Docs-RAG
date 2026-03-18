import type { DocsIndex, ExtensionSettings } from '@/types';

export interface ChatBlockedState {
  kind: 'ready' | 'missing-index' | 'missing-selection' | 'missing-key';
  title: string;
  detail: string;
  placeholder: string;
}

function hasProviderKey(
  provider: 'openai' | 'google',
  settings: Partial<ExtensionSettings>,
): boolean {
  const value = provider === 'google' ? settings.googleApiKey : settings.openaiApiKey;
  return Boolean(value?.trim());
}

export function getChatBlockedState(
  indexes: DocsIndex[],
  selectedIds: string[],
  settings: Partial<ExtensionSettings>,
): ChatBlockedState {
  if (indexes.length === 0) {
    return {
      kind: 'missing-index',
      title: 'Create an index first',
      detail: 'Open Indexes, choose a docs site, and build a local index before asking questions.',
      placeholder: 'Create an index in the Indexes tab',
    };
  }

  if (selectedIds.length === 0) {
    return {
      kind: 'missing-selection',
      title: 'Select what to search',
      detail: 'Choose at least one indexed docs set so the answer scope is explicit.',
      placeholder: 'Select one or more indexes',
    };
  }

  const llmProvider = settings.llmProvider || 'openai';
  if (!hasProviderKey(llmProvider, settings)) {
    return {
      kind: 'missing-key',
      title: 'Add your chat provider key',
      detail: `Open Settings and add a ${llmProvider === 'google' ? 'Google Gemini' : 'OpenAI'} key for answer generation.`,
      placeholder: 'Add your provider key in Settings',
    };
  }

  const selectedIndexes = indexes.filter((index) => selectedIds.includes(index.id));
  const missingEmbeddingProvider = selectedIndexes.find((index) => {
    const provider = index.embeddingProvider || 'openai';
    return !hasProviderKey(provider, settings);
  });

  if (missingEmbeddingProvider) {
    const provider = missingEmbeddingProvider.embeddingProvider || 'openai';
    return {
      kind: 'missing-key',
      title: 'Add the matching embedding key',
      detail: `The selected indexes include ${provider === 'google' ? 'Google Gemini' : 'OpenAI'} embeddings. Add that key in Settings to search them.`,
      placeholder: 'Add the matching embedding key in Settings',
    };
  }

  return {
    kind: 'ready',
    title: 'Research begins here',
    detail: 'Select your preferred documentation index and ask any technical question.',
    placeholder: 'Ask a question...',
  };
}
