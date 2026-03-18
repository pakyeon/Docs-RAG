import type { EmbeddingProvider } from '@/types';

export interface EmbeddingConfig {
  provider: EmbeddingProvider;
  dimension: number;
}

export function getEmbeddingConfig(provider: EmbeddingProvider): EmbeddingConfig {
  if (provider === 'google') {
    return { provider: 'google', dimension: 3072 };
  }
  return { provider: 'openai', dimension: 1536 };
}

export async function createDocumentEmbeddings(
  texts: string[],
  provider: EmbeddingProvider,
  apiKey: string,
  onProgress?: (current: number, total: number) => void,
  signal?: AbortSignal,
): Promise<{ embeddings: number[][]; usage: { totalTokens: number } }> {
  if (provider === 'google') {
    const { embedTextsGoogle } = await import('./google-embeddings');
    return embedTextsGoogle(texts, apiKey, onProgress, signal);
  }
  const { embedTexts } = await import('./openai-embeddings');
  return embedTexts(texts, apiKey, onProgress, signal);
}

export async function createQueryEmbedding(
  query: string,
  provider: EmbeddingProvider,
  apiKey: string,
  signal?: AbortSignal,
): Promise<number[]> {
  if (provider === 'google') {
    const { embedQueryGoogle } = await import('./google-embeddings');
    return embedQueryGoogle(query, apiKey, signal);
  }
  const { embedQuery } = await import('./openai-embeddings');
  return embedQuery(query, apiKey, signal);
}
