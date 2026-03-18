import { describe, expect, it } from 'vitest';
import type { SearchResult } from '@/types';
import {
  buildContextSources,
  buildSourceSnippet,
  getSearchResultUrl,
  postProcessSearchResults,
} from '../search-results';

interface SearchResultFactoryOverrides {
  score?: number;
  chunk?: Partial<SearchResult['chunk']>;
}

function makeResult(overrides: SearchResultFactoryOverrides = {}): SearchResult {
  return {
    score: overrides.score ?? 1,
    chunk: {
      id: 'chunk-1',
      pageTitle: 'Guide',
      section: 'Install',
      sourceUrl: 'https://docs.example.com/guide',
      sectionUrl: 'https://docs.example.com/guide#install',
      content: 'Install the package with npm install and then configure the provider.',
      tokens: 12,
      parentId: 'parent-1',
      breadcrumb: 'Guide > Install',
      ...overrides.chunk,
    },
  };
}

describe('search-results helpers', () => {
  it('prefers anchor urls and breadcrumb labels in context sources', () => {
    const source = buildContextSources([makeResult()])[0];

    expect(source.sourceUrl).toBe('https://docs.example.com/guide#install');
    expect(source.section).toBe('Guide > Install');
  });

  it('dedupes by parent and limits dominant pages', () => {
    const results = postProcessSearchResults(
      [
        makeResult({ score: 0.9, chunk: { id: 'a', parentId: 'p1', sourceUrl: 'https://docs.example.com/a' } }),
        makeResult({ score: 0.88, chunk: { id: 'b', parentId: 'p1', sourceUrl: 'https://docs.example.com/a' } }),
        makeResult({ score: 0.87, chunk: { id: 'c', parentId: 'p2', sourceUrl: 'https://docs.example.com/a' } }),
        makeResult({ score: 0.86, chunk: { id: 'd', parentId: 'p3', sourceUrl: 'https://docs.example.com/a' } }),
        makeResult({ score: 0.85, chunk: { id: 'e', parentId: 'p4', sourceUrl: 'https://docs.example.com/b' } }),
      ],
      { topK: 3, maxPerSource: 2 },
    );

    expect(results.map((result) => result.chunk.id)).toEqual(['a', 'c', 'e']);
  });

  it('builds compact snippets for source previews', () => {
    const snippet = buildSourceSnippet('a '.repeat(120), 40);

    expect(snippet.length).toBeLessThanOrEqual(43);
    expect(snippet.endsWith('...')).toBe(true);
  });

  it('falls back to page urls when section urls are missing', () => {
    const result = makeResult({ chunk: { sectionUrl: '', sourceUrl: 'https://docs.example.com/page' } });
    expect(getSearchResultUrl(result)).toBe('https://docs.example.com/page');
  });
});
