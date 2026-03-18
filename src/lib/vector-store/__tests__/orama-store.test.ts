/**
 * Orama Vector Store PoC Test
 * Verifies: create, insert, vector search, count, remove
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { OramaStore } from '../orama-store';

// Generate a random embedding vector of given dimension
function randomEmbedding(dim: number = 1536): number[] {
  return Array.from({ length: dim }, () => Math.random() * 2 - 1);
}

// Generate a normalized embedding (unit vector) for consistent similarity
function normalizedEmbedding(dim: number = 1536, seed: number = 0): number[] {
  const vec = Array.from({ length: dim }, (_, i) => Math.sin(seed + i));
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  return vec.map((v) => v / norm);
}

describe('OramaStore', () => {
  let store: OramaStore;

  beforeEach(async () => {
    store = new OramaStore({ indexId: 'test-index', embeddingDim: 1536 });
    await store.initialize();
  });

  it('should initialize successfully', () => {
    expect(store.getIndexId()).toBe('test-index');
  });

  it('should insert and count chunks', async () => {
    const embedding = randomEmbedding();

    await store.addChunk({
      id: 'chunk-1',
      pageTitle: 'Getting Started',
      section: 'Installation',
      sourceUrl: 'https://docs.example.com/getting-started',
      sectionUrl: 'https://docs.example.com/getting-started#installation',
      content: 'Run npm install to get started with the framework.',
      tokens: 10,
      embedding,
    });

    const cnt = await store.getCount();
    expect(cnt).toBe(1);
  });

  it('should batch insert multiple chunks', async () => {
    const chunks = Array.from({ length: 5 }, (_, i) => ({
      id: `chunk-${i}`,
      pageTitle: `Page ${i}`,
      section: `Section ${i}`,
      sourceUrl: `https://docs.example.com/page-${i}`,
      sectionUrl: `https://docs.example.com/page-${i}#section`,
      content: `Content for chunk ${i}`,
      tokens: 5 + i,
      embedding: randomEmbedding(),
    }));

    await store.addChunks(chunks);
    const cnt = await store.getCount();
    expect(cnt).toBe(5);
  });

  it('should perform vector similarity search', async () => {
    // Create two distinct embeddings
    const emb1 = normalizedEmbedding(1536, 1);
    const emb2 = normalizedEmbedding(1536, 100);

    await store.addChunks([
      {
        id: 'chunk-react',
        pageTitle: 'React Docs',
        section: 'Hooks',
        sourceUrl: 'https://react.dev/hooks',
        sectionUrl: 'https://react.dev/hooks#useState',
        content: 'useState hook for managing component state.',
        tokens: 8,
        embedding: emb1,
      },
      {
        id: 'chunk-vue',
        pageTitle: 'Vue Docs',
        section: 'Reactivity',
        sourceUrl: 'https://vuejs.org/reactivity',
        sectionUrl: 'https://vuejs.org/reactivity#ref',
        content: 'ref is the primary reactive primitive in Vue 3.',
        tokens: 10,
        embedding: emb2,
      },
    ]);

    // Search with emb1 (should find chuck-react first)
    const results = await store.search(emb1, 2, 0.1);
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].chunk.id).toBe('chunk-react');
    expect(results[0].score).toBeGreaterThan(0.5);
  });

  it('should remove a chunk', async () => {
    await store.addChunk({
      id: 'to-delete',
      pageTitle: 'Test',
      section: 'Test',
      sourceUrl: 'https://example.com',
      sectionUrl: 'https://example.com',
      content: 'Delete me',
      tokens: 2,
      embedding: randomEmbedding(),
    });

    let cnt = await store.getCount();
    expect(cnt).toBe(1);

    await store.removeChunk('to-delete');
    cnt = await store.getCount();
    expect(cnt).toBe(0);
  });

  it('should respect topK limit', async () => {
    // Insert 10 chunks
    const chunks = Array.from({ length: 10 }, (_, i) => ({
      id: `chunk-${i}`,
      pageTitle: `Page ${i}`,
      section: `Section ${i}`,
      sourceUrl: `https://docs.example.com/${i}`,
      sectionUrl: `https://docs.example.com/${i}`,
      content: `Content ${i}`,
      tokens: 5,
      embedding: normalizedEmbedding(1536, i * 10),
    }));

    await store.addChunks(chunks);

    const results = await store.search(normalizedEmbedding(1536, 0), 3, 0.1);
    expect(results.length).toBeLessThanOrEqual(3);
  });

  it('should preserve breadcrumb and parent metadata in search results', async () => {
    const embedding = normalizedEmbedding(1536, 50);

    await store.addChunk({
      id: 'chunk-meta',
      pageTitle: 'Docs',
      section: 'Caching',
      sourceUrl: 'https://docs.example.com/cache',
      sectionUrl: 'https://docs.example.com/cache#strategies',
      content: 'Caching strategies reference content.',
      tokens: 6,
      parentId: 'parent-cache',
      breadcrumb: 'Docs > Performance > Caching',
      embedding,
    });

    const results = await store.search(embedding, 1, 0.1);

    expect(results[0].chunk.parentId).toBe('parent-cache');
    expect(results[0].chunk.breadcrumb).toBe('Docs > Performance > Caching');
  });
});
