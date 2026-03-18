export interface QueryRoutingDecision {
  normalizedQuery: string;
  shouldDecompose: boolean;
  reason: string;
}

const COMPOUND_MARKERS = [
  /\b(compare|comparison|difference|different|versus|vs\.?)\b/i,
  /\b(and|or)\b/i,
  /[,;:]/,
  /\n/,
];

const BROAD_TOPIC_MARKERS = [
  /\b(explain|overview|walk me through|guide me through|show me)\b/i,
  /\b(routing|caching|deployment|deploy|authentication|auth|data fetching|state management)\b/i,
];

export function normalizeQuery(query: string): string {
  return query.replace(/\s+/g, ' ').trim();
}

export function decideQueryRouting(query: string): QueryRoutingDecision {
  const normalizedQuery = normalizeQuery(query);
  const wordCount = normalizedQuery.length === 0 ? 0 : normalizedQuery.split(' ').length;
  const questionClauses = normalizedQuery.split(/[?]/).filter(Boolean).length;

  if (!normalizedQuery) {
    return {
      normalizedQuery,
      shouldDecompose: false,
      reason: 'empty query',
    };
  }

  const hasCompoundMarker = COMPOUND_MARKERS.some((pattern) => pattern.test(normalizedQuery));
  const broadTopicHits = BROAD_TOPIC_MARKERS.filter((pattern) => pattern.test(normalizedQuery)).length;
  const looksEnumerative = /,/.test(normalizedQuery) && wordCount >= 10;

  if (questionClauses > 1) {
    return {
      normalizedQuery,
      shouldDecompose: true,
      reason: 'multiple explicit question clauses',
    };
  }

  if (hasCompoundMarker && wordCount >= 8) {
    return {
      normalizedQuery,
      shouldDecompose: true,
      reason: 'compound query markers detected',
    };
  }

  if ((broadTopicHits >= 2 || looksEnumerative) && wordCount >= 12) {
    return {
      normalizedQuery,
      shouldDecompose: true,
      reason: 'broad multi-topic query',
    };
  }

  return {
    normalizedQuery,
    shouldDecompose: false,
    reason: wordCount <= 7 ? 'short single-intent query' : 'single retrieval path is sufficient',
  };
}
