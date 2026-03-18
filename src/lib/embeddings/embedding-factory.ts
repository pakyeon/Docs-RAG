import type { EmbeddingProvider } from '@/types';
import { embedTextsGoogle, embedQueryGoogle } from './google-embeddings';
import { embedTexts, embedQuery } from './openai-embeddings';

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
    return embedTextsGoogle(texts, apiKey, onProgress, signal);
  }
  return embedTexts(texts, apiKey, onProgress, signal);
}

export async function createQueryEmbedding(
  query: string,
  provider: EmbeddingProvider,
  apiKey: string,
  signal?: AbortSignal,
): Promise<number[]> {
  if (provider === 'google') {
    return embedQueryGoogle(query, apiKey, signal);
  }
  return embedQuery(query, apiKey, signal);
}
