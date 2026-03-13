/**
 * Background Service Worker
 * Orchestrates the full indexing pipeline and handles all messaging.
 */
import { OramaStore } from '@/lib/vector-store/orama-store';
import { ParentStore, createParentStore } from '@/lib/vector-store/parent-store';
import { hybridSearch } from '@/lib/vector-store/hybrid-search';
import { collectUrls, DEFAULT_CRAWL_CONFIG, type CrawlConfig } from '@/lib/crawler/url-collector';
import { analyzeScope } from '@/lib/crawler/scope-analyzer';
import { chunkDocument, DEFAULT_CHUNK_CONFIG, type ParentChunk } from '@/lib/chunking/chunker';
import { createDocumentEmbeddings, createQueryEmbedding, getEmbeddingConfig } from '@/lib/embeddings/embedding-factory';
import { createChatModel } from '@/lib/llm/provider-factory';
import { ragStreamQuery } from '@/lib/rag/chain';
import { decomposeQuery } from '@/lib/rag/query-decomposer';
import {
  saveIndexMeta,
  getAllIndexMeta,
  deleteIndex as deleteIndexFromDB,
  saveOramaData,
  loadOramaData,
  getIndexMeta,
} from '@/lib/vector-store/indexdb-persistence';
import { getSettings } from '@/lib/storage/settings';
import type {
  ExtensionMessage,
  DocsIndex,
  DocChunk,
  EmbeddedChunk,
  SearchResult,
  StartIndexingPayload,
  SearchQueryPayload,
  AnalyzeScopePayload,
  DocsRagExportFile,
  UpdateIndexPayload,
} from '@/types';

// ─── Setup ───────────────────────────────────────

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

chrome.runtime.onInstalled.addListener(() => {
  console.log('[Docs RAG] Extension installed');
});

// In-memory Orama stores (keyed by indexId)
const oramaStores = new Map<string, OramaStore>();
const parentStores = new Map<string, ParentStore>();
let currentIndexingAbort: AbortController | null = null;
let currentSearchAbort: AbortController | null = null;

// ─── Message Router ──────────────────────────────

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, _sender, sendResponse) => {
    handleMessage(message)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: String(err) }));
    return true; // async response
  },
);

async function handleMessage(message: ExtensionMessage): Promise<unknown> {
  switch (message.type) {
    case 'START_INDEXING':
      return handleStartIndexing(message.payload as StartIndexingPayload);

    case 'CANCEL_INDEXING':
      return handleCancelIndexing();

    case 'CANCEL_SEARCH':
      return handleCancelSearch();

    case 'SEARCH_QUERY':
      return handleSearchQuery(message.payload as SearchQueryPayload).catch((err) => {
        console.error('[Docs RAG] Search query failed:', err);
        broadcastSearchStatus({
          id: 'error',
          label: 'Search Failed',
          detail: String(err),
          status: 'error'
        });
        broadcastProgress({
          type: 'SEARCH_RESULT',
          payload: { type: 'error', error: String(err) },
        });
      });

    case 'GET_INDEXES':
      return getAllIndexMeta();

    case 'DELETE_INDEX':
      return handleDeleteIndex(message.payload as { indexId: string });

    case 'UPDATE_INDEX':
      return handleUpdateIndex(message.payload as UpdateIndexPayload);

    case 'EXPORT_INDEX':
      return handleExportIndex(message.payload as { indexId: string });

    case 'IMPORT_INDEX':
      return handleImportIndex(message.payload as DocsRagExportFile);

    case 'ANALYZE_SCOPE':
      return handleAnalyzeScope(message.payload as AnalyzeScopePayload);

    case 'VALIDATE_API_KEY':
      return handleValidateApiKey(message.payload as { provider: 'openai' | 'google', apiKey: string });

    case 'GET_SETTINGS':
      return getSettings();

    default:
      throw new Error(`Unknown message type: ${message.type}`);
  }
}

// ─── Indexing Pipeline ───────────────────────────

async function handleStartIndexing(payload: StartIndexingPayload): Promise<{ indexId: string }> {
  const { url, name, maxPages } = payload;
  const settings = await getSettings();
  
  const embeddingProvider = settings.embeddingProvider || 'openai';
  const embeddingApiKey = embeddingProvider === 'google' ? settings.googleApiKey : settings.openaiApiKey;
  if (!embeddingApiKey) throw new Error(`${embeddingProvider} API key not configured for embeddings`);

  const indexId = `idx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  currentIndexingAbort = new AbortController();

  // Create index metadata
  const indexMeta: DocsIndex = {
    id: indexId,
    name,
    baseUrl: url,
    domain: new URL(url).hostname,
    pageCount: 0,
    chunkCount: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    status: 'crawling',
    sizeBytes: 0,
    embeddingProvider,
    embeddingDim: getEmbeddingConfig(embeddingProvider).dimension,
  };
  await saveIndexMeta(indexMeta);

  // Run pipeline asynchronously (don't block the message response)
  const includePaths = payload.scopeRules?.includePaths;
  const abortSignal = currentIndexingAbort.signal;
  runIndexingPipeline(indexId, indexMeta, url, embeddingApiKey, maxPages, includePaths).catch((err) => {
    // If aborted by user, clean up the partial entry silently
    if (abortSignal.aborted) {
      console.log('[Docs RAG] Indexing cancelled by user, cleaning up partial entry');
      deleteIndexFromDB(indexId).catch(console.error);
      return;
    }
    console.error('[Docs RAG] Indexing failed:', err);
    updateIndexStatus(indexId, 'error');
    broadcastProgress({
      type: 'INDEXING_ERROR',
      payload: { indexId, error: String(err) },
    });
  });

  return { indexId };
}

async function handleUpdateIndex(payload: UpdateIndexPayload): Promise<{ indexId: string }> {
  const { indexId } = payload;
  const settings = await getSettings();
  
  const indexMeta = await getIndexMeta(indexId);
  if (!indexMeta) throw new Error(`Index ${indexId} not found`);

  const embeddingProvider = indexMeta.embeddingProvider || 'openai';
  const embeddingApiKey = embeddingProvider === 'google' ? settings.googleApiKey : settings.openaiApiKey;
  if (!embeddingApiKey) throw new Error(`${embeddingProvider} API key not configured for embeddings`);

  currentIndexingAbort = new AbortController();

  // Reset status to crawling for the update
  const updatedMeta = { ...indexMeta, status: 'crawling' as const, updatedAt: Date.now() };
  await saveIndexMeta(updatedMeta);

  const includePaths = payload.scopeRules?.includePaths;
  const abortSignal = currentIndexingAbort.signal;

  // Run pipeline in update mode with optional scope restriction
  runIndexingPipeline(indexId, updatedMeta, indexMeta.baseUrl, embeddingApiKey, settings.maxPagesPerIndex, includePaths, true).catch((err) => {
    if (abortSignal.aborted) {
      console.log('[Docs RAG] Update cancelled by user, cleaning up partial state');
      // Restore original status (ready) since update was aborted
      saveIndexMeta({ ...indexMeta, status: 'ready' }).catch(console.error);
      return;
    }
    console.error('[Docs RAG] Differential indexing failed:', err);
    updateIndexStatus(indexId, 'error');
    broadcastProgress({
      type: 'INDEXING_ERROR',
      payload: { indexId, error: String(err) },
    });
  });

  return { indexId };
}

async function handleAnalyzeScope(payload: AnalyzeScopePayload) {
  const settings = await getSettings();
  return analyzeScope(payload.url, settings, (msg) => {
    console.log(`[Docs RAG] Scope analysis: ${msg}`);
  });
}

async function runIndexingPipeline(
  indexId: string,
  indexMeta: DocsIndex,
  startUrl: string,
  apiKey: string,
  maxPages?: number,
  includePaths?: string[],
  isUpdate: boolean = false,
): Promise<void> {
  const signal = currentIndexingAbort?.signal;

  // ─── Phase 1: URL Collection ───
  broadcastProgress({
    type: 'INDEXING_PROGRESS',
    payload: { indexId, phase: 'crawling', current: 0, total: 0, message: 'Collecting URLs...' },
  });

  const crawlConfig: CrawlConfig = {
    ...DEFAULT_CRAWL_CONFIG,
    startUrl,
    maxPages: maxPages || DEFAULT_CRAWL_CONFIG.maxPages,
    ...(includePaths && { includePaths }),
  };

  const { urls } = await collectUrls(crawlConfig, (msg, current, total) => {
    broadcastProgress({
      type: 'INDEXING_PROGRESS',
      payload: { indexId, phase: 'crawling', current, total, message: msg },
    });
  });

  console.log(`[Docs RAG] Phase 1 complete: collected ${urls.length} URLs`);
  urls.forEach((u, i) => console.log(`[Docs RAG]   URL[${i}]: ${u}`));

  if (signal?.aborted) return;

  // ─── Phase 2: Content Extraction & Chunking ───
  const allSearchChunks: DocChunk[] = [];
  const allParentChunks: ParentChunk[] = [];
  let pagesProcessed = 0;
  let pagesEmpty = 0;
  let pagesDuplicate = 0;
  let pagesFailed = 0;
  const seenContentHashes = new Set<string>();
  const updatedUrls = new Set<string>();

  async function hashString(str: string): Promise<string> {
    const hashBuffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // Create a minimized, unfocused window for extraction (Issues 3 & 4)
  const CONCURRENCY = 3;
  const JS_RENDER_MS = 800; // Adaptive base delay
  const MAX_PAGES = urls.length;

  const crawlWindow = await chrome.windows.create({
    url: 'about:blank',
    focused: false,
    type: 'normal',
    width: 1,
    height: 1,
    left: -10000,
    top: -10000,
  });
  
  if (!crawlWindow || !crawlWindow.id || !crawlWindow.tabs || !crawlWindow.tabs[0].id) {
    throw new Error('Failed to create background crawl window');
  }
  
  const crawlWindowId = crawlWindow.id;

  const tabIds: number[] = [crawlWindow.tabs[0].id];
  for (let i = 1; i < CONCURRENCY && i < MAX_PAGES; i++) {
    const tab = await chrome.tabs.create({ windowId: crawlWindowId, url: 'about:blank', active: false });
    tabIds.push(tab.id!);
  }

  // Worker function to process a single URL
  const processUrl = async (url: string, tabId: number): Promise<void> => {
    if (signal?.aborted) return;
    try {
      const page = await new Promise<any>((resolve, reject) => {
        chrome.tabs.update(tabId, { url }, () => {
          if (chrome.runtime.lastError) {
            return reject(new Error(chrome.runtime.lastError.message));
          }

          const listener = (tid: number, info: any) => {
            if (tid === tabId && info.status === 'complete') {
              chrome.tabs.onUpdated.removeListener(listener);
              clearTimeout(timeoutId);

              // If abort was signalled while the tab was loading, bail out immediately
              if (signal?.aborted) {
                resolve(null);
                return;
              }

              const doExtract = (delayMs: number, attempt: number) => {
                setTimeout(() => {
                  // Re-check abort before each extraction attempt
                  if (signal?.aborted) {
                    resolve(null);
                    return;
                  }
                  chrome.tabs.sendMessage(tabId, { type: 'EXTRACT_PAGE_CONTENT' }, (res) => {
                    if (chrome.runtime.lastError) {
                      return reject(new Error(chrome.runtime.lastError.message));
                    }
                    if (res?.error) {
                      return reject(new Error(res.error));
                    }
                    // Adaptive JS render delay for SPA documentation sites (e.g. MkDocs, Nextra)
                    if (!res?.content?.html && attempt === 1) {
                      console.log(`[Docs RAG] Retry extraction with longer delay for ${url}`);
                      doExtract(2000, 2);
                      return;
                    }
                    resolve(res?.content);
                  });
                }, delayMs);
              };

              doExtract(JS_RENDER_MS, 1);
            }
          };

          chrome.tabs.onUpdated.addListener(listener);

          // 20s timeout per page
          const timeoutId = setTimeout(() => {
            chrome.tabs.onUpdated.removeListener(listener);
            reject(new Error(`Timeout loading ${url}`));
          }, 20000);
        });
      });

      console.log(`[Docs RAG] Extracted ${url}: html=${page?.html?.length}, text=${page?.text?.length}, title="${page?.title}"`);
      if (!page?.html) {
        console.warn(`[Docs RAG] Skipping ${url}: empty html`);
        pagesEmpty++;
        return;
      }

      const contentHash = await hashString(page.html);
      
      // Differential Update Logic
      if (isUpdate && indexMeta.contentHashes?.[url] === contentHash) {
        console.log(`[Docs RAG] Skipping unchanged URL: ${url}`);
        pagesProcessed++;
        return;
      }
      updatedUrls.add(url);
      indexMeta.contentHashes = indexMeta.contentHashes || {};
      indexMeta.contentHashes[url] = contentHash;

      if (seenContentHashes.has(contentHash)) {
        console.log(`[Docs RAG] Skipping ${url}: duplicate content already processed`);
        pagesDuplicate++;
        return;
      }
      seenContentHashes.add(contentHash);

      const { searchChunks, parentChunks } = chunkDocument(
        page.html,
        url,
        page.title,
        DEFAULT_CHUNK_CONFIG,
      );
      
      console.log(`[Docs RAG] Chunked ${url}: ${searchChunks.length} search chunks, ${parentChunks.length} parent chunks`);
      allSearchChunks.push(...searchChunks);
      allParentChunks.push(...parentChunks);
      pagesProcessed++;

      broadcastProgress({
        type: 'INDEXING_PROGRESS',
        payload: {
          indexId,
          phase: 'extracting',
          current: pagesProcessed,
          total: urls.length,
          message: `Extracted: ${page.title || url}`,
        },
      });
    } catch (err) {
      pagesFailed++;
      console.warn(`[Docs RAG] Failed to extract ${url}:`, err);
    }
  };

  // Run concurrency queue
  let currentIndex = 0;
  const worker = async (tabId: number) => {
    while (currentIndex < urls.length && !signal?.aborted) {
      const idx = currentIndex++;
      await processUrl(urls[idx], tabId);
    }
  };

  await Promise.all(tabIds.map(worker));

  // Cleanup window
  try {
    await chrome.windows.remove(crawlWindowId);
  } catch (e) {
    console.error('[Docs RAG] Failed to remove crawl window:', e);
  }

  console.log(`[Docs RAG] Phase 2 complete. Summary:
  - URLs attempted: ${urls.length}
  - Extracted & chunked: ${pagesProcessed}
  - Empty content skipped: ${pagesEmpty}
  - Duplicate content skipped: ${pagesDuplicate}
  - Failed (timeout/error): ${pagesFailed}
  - Total search chunks: ${allSearchChunks.length}
`);

  if (signal?.aborted) return;
  
  if (allSearchChunks.length === 0) {
    if (isUpdate) {
      console.log(`[Docs RAG] No new or changed content to embed.`);
    } else {
      throw new Error(`No content could be extracted from the provided URL (${urls.length} URLs tried, ${pagesProcessed} pages processed)`);
    }
  }

  // ─── Phase 3: Embedding ───
  let embeddings: number[][] = [];
  let usage = { totalTokens: 0 };

  if (allSearchChunks.length > 0) {
    await updateIndexStatus(indexId, 'embedding');

    const texts = allSearchChunks.map(
      (c) => `Document: ${c.pageTitle}\nBreadcrumb: ${c.breadcrumb || c.section}\n\n${c.content}`
    );
    
    const embedResult = await createDocumentEmbeddings(texts, indexMeta.embeddingProvider || 'openai', apiKey, (completed, total) => {
      if (signal?.aborted) return;
      broadcastProgress({
        type: 'INDEXING_PROGRESS',
        payload: {
          indexId,
          phase: 'embedding',
          current: completed,
          total,
          message: `Embedding chunks... (${completed}/${total})`,
        },
      });
    });
    embeddings = embedResult.embeddings;
    usage = embedResult.usage;
  }

  if (signal?.aborted) return;

  // ─── Phase 4: Store in Orama ───
  const store = new OramaStore({ indexId, embeddingDim: indexMeta.embeddingDim || 1536 });
  await store.initialize();

  // Restore old data if differential update
  let existingData: { chunk: DocChunk; embedding: number[] }[] = [];
  if (isUpdate) {
    const loadedData = await loadOramaData(indexId);
    if (loadedData) {
      existingData = loadedData as { chunk: DocChunk; embedding: number[] }[];
    }
  }

  const currentUrlSet = new Set(urls);
  const retainedExistingData = existingData.filter(item => {
    const url = item.chunk.sourceUrl;
    return currentUrlSet.has(url) && !updatedUrls.has(url);
  });

  const newEmbeddedChunks: EmbeddedChunk[] = allSearchChunks.map((c, i) => ({
    ...c,
    embedding: embeddings[i],
  }));

  const serializableData = [
    ...retainedExistingData,
    ...newEmbeddedChunks.map(ec => ({ chunk: ec, embedding: ec.embedding }))
  ];

  for (const item of serializableData) {
    await store.addChunk({ ...item.chunk, embedding: item.embedding } as EmbeddedChunk);
  }

  // Cache in memory
  oramaStores.set(indexId, store);

  // Initialize and populate ParentStore
  let parentStore = parentStores.get(indexId);
  if (!parentStore) {
    parentStore = await createParentStore(indexId);
    parentStores.set(indexId, parentStore);
  }
  if (allParentChunks.length > 0) {
    await parentStore.putBatch(allParentChunks);
  }

  // Persist Vector Store to IndexedDB
  await saveOramaData(indexId, serializableData);

  // Clean up contentHashes to remove deleted URLs
  if (isUpdate && indexMeta.contentHashes) {
    for (const u of Object.keys(indexMeta.contentHashes)) {
      if (!currentUrlSet.has(u)) {
        delete indexMeta.contentHashes[u];
      }
    }
  }

  // ─── Update metadata ───
  const sizeEstimate = JSON.stringify(serializableData).length;
  await saveIndexMeta({
    ...indexMeta,
    status: 'ready',
    pageCount: isUpdate ? urls.length : pagesProcessed,
    chunkCount: serializableData.length,
    sizeBytes: sizeEstimate,
    updatedAt: Date.now(),
  });

  broadcastProgress({
    type: 'INDEXING_COMPLETE',
    payload: {
      indexId,
      pageCount: isUpdate ? urls.length : pagesProcessed,
      chunkCount: serializableData.length,
      tokensUsed: usage.totalTokens,
    },
  });
}

function handleCancelIndexing(): { success: boolean } {
  if (currentIndexingAbort) {
    currentIndexingAbort.abort();
    currentIndexingAbort = null;
    // Notify the UI so it can clear progress and refresh the index list
    broadcastProgress({ type: 'INDEXING_CANCELLED', payload: {} });
  }
  return { success: true };
}

function handleCancelSearch(): { success: boolean } {
  if (currentSearchAbort) {
    currentSearchAbort.abort();
    currentSearchAbort = null;
  }
  return { success: true };
}

// ─── Search & RAG ────────────────────────────────

async function handleSearchQuery(payload: SearchQueryPayload): Promise<void> {
  const { query, indexIds, topK } = payload;
  const settings = await getSettings();

  if (!indexIds || indexIds.length === 0) throw new Error('No indexes selected');

  // Validate API keys upfront (Issue #6)
  const llmProvider = settings.llmProvider || 'openai';
  const llmApiKey = llmProvider === 'google' ? settings.googleApiKey : settings.openaiApiKey;
  if (!llmApiKey) {
    throw new Error(`${llmProvider === 'google' ? 'Google' : 'OpenAI'} API key not configured. Please set it in Settings.`);
  }

  // Create abort controller for this search
  currentSearchAbort = new AbortController();
  const signal = currentSearchAbort.signal;

  const indexMetas = await Promise.all(indexIds.map(getIndexMeta));
  const validMetas = indexMetas.filter((m) => !!m) as DocsIndex[];

  // Load/Restore all requested Orama stores in parallel
  const stores = await Promise.all(
    validMetas.map(async (meta) => {
      let store = oramaStores.get(meta.id);
      if (!store) {
        store = await restoreOramaStore(meta.id);
        oramaStores.set(meta.id, store);
      }
      return { store, meta };
    })
  );

  broadcastSearchStatus({ id: 'analyzing', label: 'Analyzing query...', status: 'active' });

  // 1. Decompose original query into technical sub-queries (ultra-fast)
  const subQueries = await decomposeQuery(query, settings);
  console.log(`[Docs RAG] Decomposed query into ${subQueries.length} sub-queries:`, subQueries);

  broadcastSearchStatus({ 
    id: 'analyzing', 
    label: 'Analyzing query...', 
    detail: `Decomposed into ${subQueries.length} sub-queries`, 
    status: 'done' 
  });
  broadcastSearchStatus({ id: 'embedding', label: 'Generating embeddings...', status: 'active' });

  // 2. Generate embeddings for all sub-queries in parallel, per provider needed
  const providersNeeded = Array.from(new Set(validMetas.map((m) => m.embeddingProvider || 'openai')));
  const queryEmbeddingsMap: Record<string, number[][]> = {}; // provider -> embeddings[]
  
  await Promise.all(providersNeeded.map(async (provider) => {
    const apiKey = provider === 'google' ? settings.googleApiKey : settings.openaiApiKey;
    if (!apiKey) throw new Error(`${provider} API key not configured for search embeddings`);
    
    const embeddings = await Promise.all(
      subQueries.map((q) => createQueryEmbedding(q, provider, apiKey))
    );
    queryEmbeddingsMap[provider] = embeddings;
  }));

  // 3. Hybrid search across all selected indexes FOR EACH sub-query
  const searchPromises: Promise<SearchResult[]>[] = [];
  
  for (let i = 0; i < subQueries.length; i++) {
    const sqText = subQueries[i];
    
    for (const { store, meta } of stores) {
      const provider = meta.embeddingProvider || 'openai';
      const sqEmb = queryEmbeddingsMap[provider][i];

      searchPromises.push(
        hybridSearch(store, {
          queryText: sqText,
          queryEmbedding: sqEmb,
          topK: topK || settings.topK,
          similarityThreshold: settings.similarityThreshold,
        })
      );
    }
  }
  
  const resultsArrays = await Promise.all(searchPromises);

  broadcastSearchStatus({ 
    id: 'embedding', 
    label: 'Generating embeddings...', 
    detail: `Generated embeddings via ${providersNeeded.join(', ')}`, 
    status: 'done' 
  });
  broadcastSearchStatus({ id: 'searching', label: `Searching ${validMetas.length} indexes...`, status: 'active' });

  // Aggregate and sort results
  let searchResults: SearchResult[] = [];
  for (const results of resultsArrays) {
    searchResults.push(...results);
  }
  searchResults.sort((a, b) => b.score - a.score);
  
  // Take topK overall
  const finalTopK = topK || settings.topK;
  searchResults = searchResults.slice(0, finalTopK);

  broadcastSearchStatus({ 
    id: 'searching', 
    label: `Searching ${validMetas.length} indexes...`, 
    detail: `Found ${searchResults.length} initial matches`, 
    status: 'done' 
  });
  broadcastSearchStatus({ id: 'expanding', label: 'Expanding context...', status: 'active' });

  // ─── Expand Context from ParentStore ───
  // Map search results to their full H2 parents
  // and deduplicate based on parentId.
  const parentIdsSeen = new Set<string>();
  const expandedResults: SearchResult[] = [];

  for (const res of searchResults) {
    const parentId = res.chunk.parentId;
    if (parentId && !parentIdsSeen.has(parentId)) {
      parentIdsSeen.add(parentId);
      
      // Look up parent from appropriate store
      let parentContent: string | null = null;
      for (const indexId of indexIds) {
        let pStore = parentStores.get(indexId);
        if (!pStore) {
          pStore = await createParentStore(indexId);
          parentStores.set(indexId, pStore);
        }
        parentContent = await pStore.get(parentId);
        if (parentContent) break;
      }
      
      if (parentContent) {
        // Expand the chunk content using the parent
        expandedResults.push({
          ...res,
          chunk: {
            ...res.chunk,
            content: parentContent // fully expanded H2 text
          }
        });
      } else {
        // Fallback if parent missing
        expandedResults.push(res);
      }
    } else if (!parentId) {
      // For old chunks without parentId
      expandedResults.push(res);
    }
  }

  broadcastSearchStatus({ 
    id: 'expanding', 
    label: 'Expanding context...', 
    detail: `Expanded ${expandedResults.length} semantic chunks`, 
    status: 'done' 
  });
  broadcastSearchStatus({ id: 'generating', label: 'Generating response...', status: 'active' });

  // Stream RAG response using expanded context
  await ragStreamQuery(query, expandedResults, settings, {
    onToken: (token) => {
      broadcastProgress({
        type: 'SEARCH_RESULT',
        payload: { type: 'token', token },
      });
    },
    onComplete: (response) => {
      broadcastSearchStatus({ id: 'generating', label: 'Generating response...', status: 'done' });
      broadcastProgress({
        type: 'SEARCH_RESULT',
        payload: {
          type: 'complete',
          answer: response.answer,
          chunks: searchResults,
        },
      });
    },
    onError: (error) => {
      broadcastSearchStatus({ id: 'generating', label: 'Generating response...', detail: error.message, status: 'error' });
      broadcastProgress({
        type: 'SEARCH_RESULT',
        payload: { type: 'error', error: error.message },
      });
    },
  });
}

async function restoreOramaStore(indexId: string): Promise<OramaStore> {
  const indexMeta = await getIndexMeta(indexId);
  if (!indexMeta) throw new Error(`Index metadata not found for ${indexId}`);

  const data = await loadOramaData(indexId);
  if (!data) throw new Error(`Index ${indexId} not found`);

  const embeddingDim = indexMeta.embeddingDim || 1536; // Fallback for legacy
  const store = new OramaStore({ indexId, embeddingDim });
  await store.initialize();

  const entries = data as { chunk: DocChunk; embedding: number[] }[];
  for (const entry of entries) {
    const ec: EmbeddedChunk = { ...entry.chunk, embedding: entry.embedding };
    await store.addChunk(ec);
  }

  return store;
}

// ─── Index Management ────────────────────────────

async function handleDeleteIndex(payload: { indexId: string }): Promise<{ success: boolean }> {
  const { indexId } = payload;
  oramaStores.delete(indexId);
  const pStore = parentStores.get(indexId);
  if (pStore) {
    await pStore.deleteDatabase();
    parentStores.delete(indexId);
  } else {
    // Delete even if not cached in memory
    const tempStore = new ParentStore(indexId);
    await tempStore.deleteDatabase();
  }
  await deleteIndexFromDB(indexId);
  return { success: true };
}

// ─── Export & Import ─────────────────────────────

async function handleExportIndex(payload: { indexId: string }): Promise<{ success: boolean; error?: string }> {
  try {
    const { indexId } = payload;
    
    // Load metadata and raw Orama data
    const indexes = await getAllIndexMeta();
    const indexMeta = indexes.find((i) => i.id === indexId);
    if (!indexMeta) throw new Error(`Index metadata not found for ${indexId}`);

    const rawData = await loadOramaData(indexId);
    if (!rawData) throw new Error(`Orama data not found for ${indexId}`);

    const entries = rawData as { chunk: DocChunk; embedding: number[] }[];

    // Construct the export file
    const exportFile: DocsRagExportFile = {
      version: 1,
      siteName: indexMeta.name,
      baseUrl: indexMeta.baseUrl,
      domain: indexMeta.domain,
      createdAt: indexMeta.createdAt,
      exportedAt: Date.now(),
      pageCount: indexMeta.pageCount,
      embeddingProvider: indexMeta.embeddingProvider,
      embeddingDim: indexMeta.embeddingDim,
      chunks: entries.map((e) => ({
        id: e.chunk.id,
        pageTitle: e.chunk.pageTitle,
        section: e.chunk.section,
        sourceUrl: e.chunk.sourceUrl,
        sectionUrl: e.chunk.sectionUrl,
        content: e.chunk.content,
        tokens: e.chunk.tokens,
        embedding: e.embedding,
        parentId: e.chunk.parentId,
        breadcrumb: e.chunk.breadcrumb,
      })),
    };

    // Serialize to JSON and encode as base64 for data URI
    const jsonStr = JSON.stringify(exportFile);
    // Use btoa safely with UTF-8 data
    const binaryStr = new TextEncoder().encode(jsonStr).reduce((acc, byte) => acc + String.fromCharCode(byte), '');
    const base64Str = btoa(binaryStr);
    const dataUrl = `data:application/json;base64,${base64Str}`;

    const filename = `${indexMeta.domain.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_kb.docsrag.json`;

    // Trigger download
    await new Promise<void>((resolve, reject) => {
      chrome.downloads.download({
        url: dataUrl,
        filename,
        saveAs: true,
      }, (downloadId) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve();
        }
      });
    });

    return { success: true };
  } catch (err) {
    console.error('[Docs RAG] Export failed:', err);
    return { success: false, error: String(err) };
  }
}

async function handleImportIndex(payload: DocsRagExportFile): Promise<{ success: boolean; indexId?: string; error?: string }> {
  try {
    // Validate schema
    if (payload.version !== 1) throw new Error(`Unsupported export version: ${payload.version}`);
    if (!payload.chunks || !Array.isArray(payload.chunks) || payload.chunks.length === 0) {
      throw new Error('Export file contains no chunks');
    }

    const indexId = `idx-imp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const embeddingDim = payload.embeddingDim || payload.chunks[0]?.embedding?.length || 1536;
    const embeddingProvider = payload.embeddingProvider || (embeddingDim === 3072 ? 'google' : 'openai');
    
    // 1. Create Index Metadata
    const indexName = payload.siteName.endsWith('(imported)') ? payload.siteName : `${payload.siteName} (imported)`;
    
    const indexMeta: DocsIndex = {
      id: indexId,
      name: indexName,
      baseUrl: payload.baseUrl,
      domain: payload.domain,
      pageCount: payload.pageCount,
      chunkCount: payload.chunks.length,
      createdAt: payload.createdAt,
      updatedAt: Date.now(),
      status: 'ready',
      sizeBytes: 0, // will compute
      embeddingDim,
      embeddingProvider,
    };

    // 2. Reconstruct Orama Store
    const store = new OramaStore({ indexId, embeddingDim });
    await store.initialize();

    const parentChunksToStore = new Map<string, ParentChunk>();
    const serializableData: { chunk: DocChunk; embedding: number[] }[] = [];

    for (const chunkData of payload.chunks) {
      const docChunk: DocChunk = {
        id: chunkData.id,
        pageTitle: chunkData.pageTitle,
        section: chunkData.section,
        sourceUrl: chunkData.sourceUrl,
        sectionUrl: chunkData.sectionUrl,
        content: chunkData.content,
        tokens: chunkData.tokens,
        parentId: chunkData.parentId,
        breadcrumb: chunkData.breadcrumb,
      };
      
      const embeddedChunk: EmbeddedChunk = {
        ...docChunk,
        embedding: chunkData.embedding,
      };

      await store.addChunk(embeddedChunk);
      serializableData.push({ chunk: docChunk, embedding: chunkData.embedding });

      // Note: We don't have the original full H2 content for the parent store from the old export, 
      // but if we were to serialize it, it would be here. For now, since ParentStore expands context, 
      // missing it just falls back to search chunk content which is fine for imported indexes, 
      // or we can reconstruct a pseudo-parent chunk if we had it.
      // (The export schema only stores the search chunk's content).
    }

    // Cache in memory
    oramaStores.set(indexId, store);
    
    // We intentionally ignore parentStores for imported indexes since the export schema 
    // doesn't contain the raw parent content. The hybridSearch fallback handles this naturally.
    const tempParentStore = new ParentStore(indexId);
    await tempParentStore.putBatch([]); // just create empty DB
    parentStores.set(indexId, tempParentStore); 

    // 3. Persist to DB
    const sizeEstimate = JSON.stringify(serializableData).length;
    indexMeta.sizeBytes = sizeEstimate;

    await saveOramaData(indexId, serializableData);
    await saveIndexMeta(indexMeta);

    // 4. Notify UI
    broadcastProgress({
      type: 'INDEXING_COMPLETE',
      payload: {
        indexId,
        pageCount: indexMeta.pageCount,
        chunkCount: indexMeta.chunkCount,
        tokensUsed: 0, // no tokens used for import
      },
    });

    return { success: true, indexId };
  } catch (err) {
    console.error('[Docs RAG] Import failed:', err);
    return { success: false, error: String(err) };
  }
}

// ─── API Key Validation ──────────────────────────

async function handleValidateApiKey(payload: { provider: 'openai' | 'google'; apiKey: string }): Promise<{ valid: boolean; error?: string }> {
  try {
    if (payload.provider === 'google') {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${payload.apiKey}`);
      if (response.ok) {
        return { valid: true };
      }
      return { valid: false, error: `Invalid Google API key (${response.status})` };
    }

    const response = await fetch('https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${payload.apiKey}` },
    });
    if (response.ok) {
      return { valid: true };
    }
    return { valid: false, error: `Invalid OpenAI API key (${response.status})` };
  } catch (err) {
    return { valid: false, error: `Network error: ${String(err)}` };
  }
}

// ─── Helpers ─────────────────────────────────────

async function updateIndexStatus(indexId: string, status: DocsIndex['status']): Promise<void> {
  const indexes = await getAllIndexMeta();
  const index = indexes.find((i) => i.id === indexId);
  if (index) {
    await saveIndexMeta({ ...index, status, updatedAt: Date.now() });
  }
}

function broadcastProgress(message: ExtensionMessage): void {
  chrome.runtime.sendMessage(message).catch(() => {
    // Side panel might not be listening
  });
}

import type { SearchStatusPayload } from '../types';

function broadcastSearchStatus(payload: SearchStatusPayload): void {
  chrome.runtime.sendMessage({
    type: 'SEARCH_STATUS',
    payload,
  }).catch(() => {
    // Side panel might not be listening
  });
}
