import type { SearchResult } from '@/types';
import type { OramaStore } from './orama-store';

export interface HybridSearchOptions {
  queryText: string;
  queryEmbedding: number[];
  topK?: number;
  similarityThreshold?: number;
  alpha?: number; // Weight for vector search (default 0.7)
  beta?: number;  // Weight for BM25 search (default 0.3)
  k?: number;     // RRF constant (default 60)
}

/**
 * Performs a hybrid search (Vector + BM25) and merges results using
 * Weighted Reciprocal Rank Fusion (WRRF).
 */
export async function hybridSearch(
  store: OramaStore,
  options: HybridSearchOptions,
): Promise<SearchResult[]> {
  const {
    queryText,
    queryEmbedding,
    topK = 5,
    similarityThreshold = 0.5,
    alpha = 0.7,
    beta = 0.3,
    k = 60,
  } = options;

  // Run both searches in parallel
  // We fetch more results (topK * 2) from each to ensure good fusion coverage
  const [vectorResults, bm25Results] = await Promise.all([
    store.search(queryEmbedding, topK * 2, similarityThreshold),
    store.fullTextSearch(queryText, topK * 2),
  ]);

  // WRRF requires ranking. We map doc IDs to their reciprocal ranks.
  const wrrfScores = new Map<string, number>();
  const chunkMap = new Map<string, SearchResult['chunk']>();

  // Process Vector Results
  vectorResults.forEach((result, rank) => {
    const rrfScore = alpha / (k + rank + 1); // rank is 0-indexed, so add 1
    wrrfScores.set(result.chunk.id, (wrrfScores.get(result.chunk.id) || 0) + rrfScore);
    if (!chunkMap.has(result.chunk.id)) {
      chunkMap.set(result.chunk.id, result.chunk);
    }
  });

  // Process BM25 Results
  bm25Results.forEach((result, rank) => {
    const rrfScore = beta / (k + rank + 1);
    wrrfScores.set(result.chunk.id, (wrrfScores.get(result.chunk.id) || 0) + rrfScore);
    if (!chunkMap.has(result.chunk.id)) {
      chunkMap.set(result.chunk.id, result.chunk);
    }
  });

  // Sort by final WRRF score descending
  const fusedResults: SearchResult[] = Array.from(wrrfScores.entries())
    .sort((a, b) => b[1] - a[1]) // highest score first
    .slice(0, topK) // take top K
    .map(([id, score]) => ({
      chunk: chunkMap.get(id)!,
      score, // This is the WRRF score, not the original cosine/BM25 score
    }));

  return fusedResults;
}
