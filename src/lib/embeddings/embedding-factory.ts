import { embedTexts, embedQuery } from './openai-embeddings';
import { embedTextsGoogle, embedQueryGoogle } from './google-embeddings';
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
  onProgress?: (current: number, total: number) => void
): Promise<{ embeddings: number[][]; usage: { totalTokens: number } }> {
  if (provider === 'google') {
    return embedTextsGoogle(texts, apiKey, onProgress);
  }
  return embedTexts(texts, apiKey, onProgress);
}

export async function createQueryEmbedding(
  query: string,
  provider: EmbeddingProvider,
  apiKey: string
): Promise<number[]> {
  if (provider === 'google') {
    return embedQueryGoogle(query, apiKey);
  }
  return embedQuery(query, apiKey);
}
