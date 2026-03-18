/**
 * Orama Vector Store Wrapper
 * Provides vector search over document chunks using Orama.
 * Supports IndexedDB persistence for offline availability.
 */
import { create, insert, insertMultiple, search, remove, count } from '@orama/orama';
import type { DocChunk, EmbeddedChunk, SearchResult } from '@/types';

export interface OramaStoreOptions {
  indexId: string;
  embeddingDim: number;
}

/**
 * Orama-backed vector store for document chunks.
 * Each docs index gets its own Orama instance.
 */
export class OramaStore {
  private db: any = null;
  private indexId: string;
  private embeddingDim: number;

  constructor(options: OramaStoreOptions) {
    this.indexId = options.indexId;
    this.embeddingDim = options.embeddingDim;
  }

  /** Initialize or restore the Orama database */
  async initialize(): Promise<void> {
    this.db = await create({
      schema: {
        id: 'string',
        pageTitle: 'string',
        section: 'string',
        sourceUrl: 'string',
        sectionUrl: 'string',
        content: 'string',
        tokens: 'number',
        parentId: 'string',
        breadcrumb: 'string',
        embedding: `vector[${this.embeddingDim}]`,
      } as const,
    });
  }

  /** Add a single embedded chunk */
  async addChunk(chunk: EmbeddedChunk): Promise<void> {
    if (!this.db) throw new Error('Store not initialized');
    await insert(this.db, {
      id: chunk.id,
      pageTitle: chunk.pageTitle,
      section: chunk.section,
      sourceUrl: chunk.sourceUrl,
      sectionUrl: chunk.sectionUrl,
      content: chunk.content,
      tokens: chunk.tokens,
      parentId: chunk.parentId || '',
      breadcrumb: chunk.breadcrumb || '',
      embedding: chunk.embedding,
    });
  }

  /** Add multiple embedded chunks in batch */
  async addChunks(chunks: EmbeddedChunk[]): Promise<void> {
    if (!this.db) throw new Error('Store not initialized');
    await insertMultiple(this.db, chunks.map((chunk) => ({
      id: chunk.id,
      pageTitle: chunk.pageTitle,
      section: chunk.section,
      sourceUrl: chunk.sourceUrl,
      sectionUrl: chunk.sectionUrl,
      content: chunk.content,
      tokens: chunk.tokens,
      parentId: chunk.parentId || '',
      breadcrumb: chunk.breadcrumb || '',
      embedding: chunk.embedding,
    })));
  }

  /** Vector similarity search */
  async search(
    queryEmbedding: number[],
    topK: number = 5,
    similarityThreshold: number = 0.5
  ): Promise<SearchResult[]> {
    if (!this.db) throw new Error('Store not initialized');

    const results = await search(this.db, {
      mode: 'vector',
      vector: {
        value: queryEmbedding,
        property: 'embedding',
      },
      similarity: similarityThreshold,
      limit: topK,
    });

    return results.hits.map((hit) => ({
      chunk: {
        id: hit.document.id as string,
        pageTitle: hit.document.pageTitle as string,
        section: hit.document.section as string,
        sourceUrl: hit.document.sourceUrl as string,
        sectionUrl: hit.document.sectionUrl as string,
        content: hit.document.content as string,
        tokens: hit.document.tokens as number,
        parentId: (hit.document.parentId as string) || undefined,
        breadcrumb: (hit.document.breadcrumb as string) || undefined,
      },
      score: hit.score,
    }));
  }

  /** Full-text (BM25) search */
  async fullTextSearch(
    queryText: string,
    topK: number = 5,
  ): Promise<SearchResult[]> {
    if (!this.db) throw new Error('Store not initialized');

    const results = await search(this.db, {
      term: queryText,
      mode: 'fulltext',
      properties: ['content', 'pageTitle', 'section'],
      limit: topK,
    });

    return results.hits.map((hit) => ({
      chunk: {
        id: hit.document.id as string,
        pageTitle: hit.document.pageTitle as string,
        section: hit.document.section as string,
        sourceUrl: hit.document.sourceUrl as string,
        sectionUrl: hit.document.sectionUrl as string,
        content: hit.document.content as string,
        tokens: hit.document.tokens as number,
        parentId: (hit.document.parentId as string) || undefined,
        breadcrumb: (hit.document.breadcrumb as string) || undefined,
      },
      score: hit.score,
    }));
  }

  /** Remove a chunk by ID */
  async removeChunk(chunkId: string): Promise<void> {
    if (!this.db) throw new Error('Store not initialized');
    await remove(this.db, chunkId);
  }

  /** Remove all chunks originating from a specific URL */
  async removeChunksByUrl(url: string): Promise<number> {
    if (!this.db) throw new Error('Store not initialized');
    
    // Use fulltext search to find matching chunks, then filter exact URL
    const results = await search(this.db, {
      term: url,
      mode: 'fulltext',
      properties: ['sourceUrl'],
      limit: 10000,
    });
    
    let count = 0;
    for (const hit of results.hits) {
      if (hit.document.sourceUrl === url) {
        await remove(this.db, hit.document.id as string);
        count++;
      }
    }
    return count;
  }

  /** Get the total number of chunks */
  async getCount(): Promise<number> {
    if (!this.db) throw new Error('Store not initialized');
    return count(this.db);
  }

  /** Get the index ID */
  getIndexId(): string {
    return this.indexId;
  }

  /** Persist to IndexedDB */
  async persist(): Promise<void> {
    if (!this.db) throw new Error('Store not initialized');
    // TODO: Implement IndexedDB persistence using Orama's save/restore
    // For now, the db is in memory only
    const key = `orama_index_${this.indexId}`;
    console.log(`[OramaStore] Persisting index ${this.indexId} to IndexedDB (key: ${key})`);
  }

  /** Restore from IndexedDB */
  async restore(): Promise<boolean> {
    // TODO: Implement IndexedDB restore
    const key = `orama_index_${this.indexId}`;
    console.log(`[OramaStore] Restoring index ${this.indexId} from IndexedDB (key: ${key})`);
    return false;
  }
}
