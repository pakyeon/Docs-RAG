import type { SearchResult } from '@/types';

export interface PostProcessSearchResultsOptions {
  topK: number;
  maxPerSource?: number;
}

export interface ContextSource {
  content: string;
  sourceUrl: string;
  pageTitle: string;
  section: string;
}

export function getSearchResultSection(result: SearchResult): string {
  return result.chunk.breadcrumb || result.chunk.section || result.chunk.pageTitle;
}

export function getSearchResultUrl(result: SearchResult): string {
  return result.chunk.sectionUrl || result.chunk.sourceUrl;
}

export function buildSourceSnippet(content: string, maxLength: number = 180): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trimEnd()}...`;
}

export function buildContextSources(results: SearchResult[]): ContextSource[] {
  return results.map((result) => ({
    content: result.chunk.content,
    sourceUrl: getSearchResultUrl(result),
    pageTitle: result.chunk.pageTitle,
    section: getSearchResultSection(result),
  }));
}

export function postProcessSearchResults(
  results: SearchResult[],
  options: PostProcessSearchResultsOptions,
): SearchResult[] {
  const { topK, maxPerSource = 2 } = options;
  const sorted = [...results].sort((a, b) => b.score - a.score);
  const selected: SearchResult[] = [];
  const selectedChunkIds = new Set<string>();
  const selectedParents = new Set<string>();
  const sourceCounts = new Map<string, number>();

  const trySelect = (result: SearchResult, enforceSourceCap: boolean): boolean => {
    const { chunk } = result;
    const sourceKey = chunk.sourceUrl;
    const parentKey = chunk.parentId;

    if (selectedChunkIds.has(chunk.id)) {
      return false;
    }
    if (parentKey && selectedParents.has(parentKey)) {
      return false;
    }
    if (enforceSourceCap && (sourceCounts.get(sourceKey) || 0) >= maxPerSource) {
      return false;
    }

    selected.push(result);
    selectedChunkIds.add(chunk.id);
    if (parentKey) {
      selectedParents.add(parentKey);
    }
    sourceCounts.set(sourceKey, (sourceCounts.get(sourceKey) || 0) + 1);
    return true;
  };

  for (const result of sorted) {
    if (selected.length >= topK) {
      break;
    }
    trySelect(result, true);
  }

  if (selected.length >= topK) {
    return selected;
  }

  for (const result of sorted) {
    if (selected.length >= topK) {
      break;
    }
    trySelect(result, false);
  }

  return selected;
}
