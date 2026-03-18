// ========================
// Domain Types
// ========================

/** A documentation index stored by the extension */
export interface DocsIndex {
  id: string;
  name: string;
  baseUrl: string;
  domain: string;
  pageCount: number;
  chunkCount: number;
  createdAt: number;
  updatedAt: number;
  status: IndexStatus;
  sizeBytes: number;
  embeddingProvider?: EmbeddingProvider; // Provider used to create this index
  embeddingDim?: number; // Dimension space initialized with (1536 for OpenAI, 3072 for Google)
  contentHashes?: Record<string, string>; // Maps URL to SHA-256 hash of its HTML
}

export type IndexStatus =
  | 'idle'
  | 'crawling'
  | 'analyzing'
  | 'embedding'
  | 'ready'
  | 'error';

/** A single documentation chunk with metadata */
export interface DocChunk {
  id: string;
  pageTitle: string;
  section: string;
  sourceUrl: string;
  sectionUrl: string;
  content: string;
  tokens: number;
  parentId?: string;
  breadcrumb?: string;
}

export interface ExtractedHeadingAnchor {
  level: number;
  text: string;
  id: string;
}

/** A chunk with its embedding vector */
export interface EmbeddedChunk extends DocChunk {
  embedding: number[];
}

/** Search result from vector store */
export interface SearchResult {
  chunk: DocChunk;
  score: number;
}

/** Chat message in the conversation */
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  feedback?: 'up' | 'down';
  chunks?: SearchResult[];
  diagnostics?: SearchDiagnostics;
}

/** Citation to original documentation */
export interface Citation {
  title: string;
  url: string;
  section?: string;
  id?: number;
  content?: string;
}

/** Crawl progress reporting */
export interface CrawlProgress {
  phase: 'analyzing' | 'crawling' | 'extracting' | 'chunking' | 'embedding';
  current: number;
  total: number;
  message: string;
}

/** Providers */
export type LLMProvider = 'openai' | 'google';
export type EmbeddingProvider = 'openai' | 'google';

/** Extension settings stored in chrome.storage */
export interface ExtensionSettings {
  llmProvider: LLMProvider;
  openaiApiKey: string;
  googleApiKey: string;
  embeddingProvider: EmbeddingProvider;
  topK: number;
  similarityThreshold: number;
  maxPagesPerIndex: number;
  theme: 'light' | 'dark' | 'system';
  onboardingComplete: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  llmProvider: 'openai',
  openaiApiKey: '',
  googleApiKey: '',
  embeddingProvider: 'openai',
  topK: 5,
  similarityThreshold: 0.5,
  maxPagesPerIndex: 500,
  theme: 'system',
  onboardingComplete: false,
};

// ========================
// Messaging Types
// ========================

export type MessageType =
  | 'START_INDEXING'
  | 'CANCEL_INDEXING'
  | 'CANCEL_SEARCH'
  | 'INDEXING_PROGRESS'
  | 'INDEXING_COMPLETE'
  | 'INDEXING_ERROR'
  | 'INDEXING_CANCELLED'
  | 'ANALYZE_SCOPE'
  | 'SEARCH_QUERY'
  | 'SEARCH_RESULT'
  | 'GET_INDEXES'
  | 'DELETE_INDEX'
  | 'UPDATE_INDEX'
  | 'EXPORT_INDEX'
  | 'IMPORT_INDEX'
  | 'VALIDATE_API_KEY'
  | 'GET_SETTINGS'
  | 'SAVE_SETTINGS'
  | 'RESET_ALL_DATA'
  | 'SEARCH_STATUS';

export interface ExtensionMessage {
  type: MessageType;
  payload?: unknown;
}

export interface StartIndexingPayload {
  url: string;
  name: string;
  maxPages?: number;
  scopeRules?: {
    includePaths: string[];
    excludePaths: string[];
  };
}

export interface UpdateIndexPayload {
  indexId: string;
  scopeRules?: {
    includePaths: string[];
    excludePaths: string[];
  };
}

export interface AnalyzeScopePayload {
  url: string;
}

export interface SearchQueryPayload {
  query: string;
  indexIds: string[];
  requestId?: string;
  topK?: number;
}

export interface SearchResultPayload {
  answer: string;
  citations: Citation[];
  chunks: SearchResult[];
}

export interface SearchDiagnostics {
  requestId: string;
  query: string;
  normalizedQuery: string;
  indexIds: string[];
  indexNames: string[];
  routing: {
    strategy: 'direct' | 'decomposed';
    reason: string;
  };
  subQueries: string[];
  embeddingProviders: EmbeddingProvider[];
  candidateCount: number;
  evidenceCount: number;
  expandedCount: number;
  status: 'running' | 'complete' | 'cancelled' | 'error';
  error?: string;
}

export type SearchStageId =
  | 'analyzing'
  | 'embedding'
  | 'searching'
  | 'expanding'
  | 'generating'
  | 'cancelled';

export interface CancelSearchPayload {
  requestId?: string;
}

export interface SearchStreamTokenPayload {
  requestId: string;
  type: 'token';
  token: string;
}

export interface SearchCompletePayload {
  requestId: string;
  type: 'complete';
  answer: string;
  chunks: SearchResult[];
  diagnostics: SearchDiagnostics;
}

export interface SearchErrorPayload {
  requestId: string;
  type: 'error';
  error: string;
  diagnostics?: SearchDiagnostics;
}

export type SearchResultEventPayload =
  | SearchStreamTokenPayload
  | SearchCompletePayload
  | SearchErrorPayload;

export interface SearchStatusPayload {
  requestId: string;
  id: SearchStageId;
  label: string;
  detail?: string;
  status: 'active' | 'done' | 'error' | 'cancelled';
  diagnostics?: Partial<SearchDiagnostics>;
}

/** Portable .docsrag.json file format */
export interface DocsRagExportFile {
  version: 1;
  siteName: string;
  baseUrl: string;
  domain: string;
  createdAt: number;
  exportedAt: number;
  pageCount: number;
  embeddingProvider?: EmbeddingProvider;
  embeddingDim?: number;
  chunks: {
    id: string;
    pageTitle: string;
    section: string;
    sourceUrl: string;
    sectionUrl: string;
    content: string;
    tokens: number;
    embedding: number[];
    parentId?: string;
    breadcrumb?: string;
  }[];
}
