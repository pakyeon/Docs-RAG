/**
 * Background Service Worker
 * Orchestrates the full indexing pipeline and handles all messaging.
 */
import TurndownService from 'turndown';
// @ts-expect-error Turndown GFM plugin doesn't have good types
import { gfm } from 'turndown-plugin-gfm';
import { OramaStore } from '@/lib/vector-store/orama-store';
import { ParentStore, createParentStore } from '@/lib/vector-store/parent-store';
import { hybridSearch } from '@/lib/vector-store/hybrid-search';
import { collectUrls, DEFAULT_CRAWL_CONFIG, type CrawlConfig } from '@/lib/crawler/url-collector';
import { analyzeScope } from '@/lib/crawler/scope-analyzer';
import { chunkDocument, DEFAULT_CHUNK_CONFIG, type ParentChunk } from '@/lib/chunking/chunker';
import { createDocumentEmbeddings, createQueryEmbedding, getEmbeddingConfig } from '@/lib/embeddings/embedding-factory';
import { ragStreamQuery } from '@/lib/rag/chain';
import { decomposeQuery } from '@/lib/rag/query-decomposer';
import { decideQueryRouting } from '@/lib/rag/query-routing';
import { postProcessSearchResults } from '@/lib/rag/search-results';
import {
  saveIndexMeta,
  getAllIndexMeta,
  deleteIndex as deleteIndexFromDB,
  saveOramaData,
  loadOramaData,
  getIndexMeta,
  clearAllData,
} from '@/lib/vector-store/indexdb-persistence';
import { getSettings } from '@/lib/storage/settings';
import type {
  ExtensionMessage,
  DocsIndex,
  DocChunk,
  EmbeddedChunk,
  ExtractedHeadingAnchor,
  SearchResult,
  StartIndexingPayload,
  SearchQueryPayload,
  CancelSearchPayload,
  AnalyzeScopePayload,
  DocsRagExportFile,
  UpdateIndexPayload,
  SearchDiagnostics,
  SearchStatusPayload,
  SearchResultEventPayload,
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
let currentSearchSession: { requestId: string; abortController: AbortController } | null = null;
const turndownService = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  emDelimiter: '*',
});

turndownService.use(gfm);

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
      return handleCancelSearch(message.payload as CancelSearchPayload | undefined);

    case 'SEARCH_QUERY':
      return handleSearchQuery(message.payload as SearchQueryPayload).catch((err) => {
        if (isAbortError(err)) {
          return;
        }
        const requestId = (message.payload as SearchQueryPayload | undefined)?.requestId || 'unknown';
        console.error('[Docs RAG] Search query failed:', err);
        broadcastSearchStatus({
          requestId,
          id: 'searching',
          label: 'Search Failed',
          detail: String(err),
          status: 'error'
        });
        broadcastSearchResult({ requestId, type: 'error', error: String(err) });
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

    case 'RESET_ALL_DATA':
      return handleResetAllData();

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
  await assertOriginPermission(payload.url);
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
  await assertOriginPermission(startUrl);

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
                  extractPageContentFromTab(tabId)
                    .then((content) => {
                      if ((content?.shouldRetry || !content?.html) && attempt === 1) {
                        console.log(
                          `[Docs RAG] Retry extraction with longer delay for ${url} (selector=${content?.containerSelector || 'unknown'}, text=${content?.textLength || 0}, links=${content?.linkDensity?.toFixed?.(2) || 'n/a'})`,
                        );
                        doExtract(2000, 2);
                        return;
                      }
                      resolve(content);
                    })
                    .catch(reject);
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

      console.log(
        `[Docs RAG] Extracted ${url}: html=${page?.html?.length}, text=${page?.text?.length}, title="${page?.title}", selector=${page?.containerSelector}, headings=${page?.headingCount}, linkDensity=${page?.linkDensity?.toFixed?.(2)}`,
      );
      if (!page?.html && !page?.text?.trim()) {
        console.warn(`[Docs RAG] Skipping ${url}: empty extracted content`);
        pagesEmpty++;
        return;
      }

      const contentHash = await hashString(page.html || page.text);
      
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
        page.text,
        url,
        page.title,
        DEFAULT_CHUNK_CONFIG,
        { headingAnchors: page.headings },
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
      throw new Error(
        `No content could be extracted from the provided URL (${urls.length} URLs tried, ${pagesProcessed} pages processed, ${pagesEmpty} empty, ${pagesFailed} failed, ${pagesDuplicate} duplicate)`,
      );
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
    }, signal);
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

function handleCancelSearch(payload?: CancelSearchPayload): { success: boolean } {
  if (!currentSearchSession) {
    return { success: true };
  }

  if (payload?.requestId && currentSearchSession.requestId !== payload.requestId) {
    return { success: true };
  }

  currentSearchSession.abortController.abort();
  currentSearchSession = null;
  return { success: true };
}

// ─── Search & RAG ────────────────────────────────

async function handleSearchQuery(payload: SearchQueryPayload): Promise<void> {
  const { indexIds, topK } = payload;
  const requestId = payload.requestId || createSearchRequestId();
  const query = payload.query.trim();
  const settings = await getSettings();
  const signal = beginSearchSession(requestId);
  const ensureActive = () => assertSearchRequestActive(requestId, signal);

  if (!indexIds || indexIds.length === 0) throw new Error('No indexes selected');
  if (!query) throw new Error('Query cannot be empty');

  // Validate API keys upfront (Issue #6)
  const llmProvider = settings.llmProvider || 'openai';
  const llmApiKey = llmProvider === 'google' ? settings.googleApiKey : settings.openaiApiKey;
  if (!llmApiKey) {
    throw new Error(`${llmProvider === 'google' ? 'Google' : 'OpenAI'} API key not configured. Please set it in Settings.`);
  }

  try {
    const indexMetas = await Promise.all(indexIds.map(getIndexMeta));
    ensureActive();

    const validMetas = indexMetas.filter((m) => !!m) as DocsIndex[];
    if (validMetas.length === 0) {
      throw new Error('Selected indexes could not be loaded');
    }
    const diagnostics = createSearchDiagnostics(requestId, query, validMetas);

    const stores = await Promise.all(
      validMetas.map(async (meta) => {
        let store = oramaStores.get(meta.id);
        if (!store) {
          store = await restoreOramaStore(meta.id);
          oramaStores.set(meta.id, store);
        }
        return { store, meta };
      }),
    );
    ensureActive();

    const routingDecision = decideQueryRouting(query);
    diagnostics.normalizedQuery = routingDecision.normalizedQuery;
    diagnostics.routing = {
      strategy: routingDecision.shouldDecompose ? 'decomposed' : 'direct',
      reason: routingDecision.reason,
    };
    broadcastSearchStatus({
      requestId,
      id: 'analyzing',
      label: 'Analyzing query...',
      status: 'active',
      diagnostics: {
        indexIds: diagnostics.indexIds,
        indexNames: diagnostics.indexNames,
        normalizedQuery: diagnostics.normalizedQuery,
        routing: diagnostics.routing,
      },
    });

    const subQueries = routingDecision.shouldDecompose
      ? await decomposeQuery(routingDecision.normalizedQuery, settings, signal)
      : [routingDecision.normalizedQuery];
    ensureActive();
    diagnostics.subQueries = subQueries;

    console.log(`[Docs RAG] Search routing (${requestId}):`, routingDecision, subQueries);

    broadcastSearchStatus({
      requestId,
      id: 'analyzing',
      label: 'Analyzing query...',
      detail: routingDecision.shouldDecompose
        ? `Split into ${subQueries.length} focused searches`
        : `Skipped decomposition: ${routingDecision.reason}`,
      status: 'done',
      diagnostics: {
        subQueries: diagnostics.subQueries,
      },
    });
    broadcastSearchStatus({ requestId, id: 'embedding', label: 'Generating embeddings...', status: 'active' });

    const providersNeeded = Array.from(new Set(validMetas.map((m) => m.embeddingProvider || 'openai')));
    const queryEmbeddingsMap: Record<string, number[][]> = {};

    for (const provider of providersNeeded) {
      ensureActive();
      const apiKey = provider === 'google' ? settings.googleApiKey : settings.openaiApiKey;
      if (!apiKey) {
        throw new Error(`${provider} API key not configured for search embeddings`);
      }

      const embeddings: number[][] = [];
      for (const subQuery of subQueries) {
        embeddings.push(await createQueryEmbedding(subQuery, provider, apiKey, signal));
        ensureActive();
      }
      queryEmbeddingsMap[provider] = embeddings;
    }
    diagnostics.embeddingProviders = providersNeeded;

    broadcastSearchStatus({
      requestId,
      id: 'embedding',
      label: 'Generating embeddings...',
      detail: `Generated ${subQueries.length} query embedding${subQueries.length === 1 ? '' : 's'} via ${providersNeeded.join(', ')}`,
      status: 'done',
      diagnostics: {
        embeddingProviders: diagnostics.embeddingProviders,
      },
    });
    broadcastSearchStatus({ requestId, id: 'searching', label: `Searching ${validMetas.length} indexes...`, status: 'active' });

    const rawResults: SearchResult[] = [];
    for (let i = 0; i < subQueries.length; i++) {
      const subQuery = subQueries[i];
      for (const { store, meta } of stores) {
        ensureActive();
        const provider = meta.embeddingProvider || 'openai';
        const subQueryEmbedding = queryEmbeddingsMap[provider][i];
        const results = await hybridSearch(store, {
          queryText: subQuery,
          queryEmbedding: subQueryEmbedding,
          topK: topK || settings.topK,
          similarityThreshold: settings.similarityThreshold,
        });
        rawResults.push(...results);
      }
    }
    ensureActive();

    const finalTopK = topK || settings.topK;
    const evidenceResults = postProcessSearchResults(rawResults, {
      topK: finalTopK,
      maxPerSource: 2,
    });
    diagnostics.candidateCount = rawResults.length;
    diagnostics.evidenceCount = evidenceResults.length;

    broadcastSearchStatus({
      requestId,
      id: 'searching',
      label: `Searching ${validMetas.length} indexes...`,
      detail: `Retained ${evidenceResults.length} diverse matches from ${rawResults.length} candidates`,
      status: 'done',
      diagnostics: {
        candidateCount: diagnostics.candidateCount,
        evidenceCount: diagnostics.evidenceCount,
      },
    });
    broadcastSearchStatus({ requestId, id: 'expanding', label: 'Expanding context...', status: 'active' });

    const expandedResults: SearchResult[] = [];
    for (const result of evidenceResults) {
      ensureActive();
      const parentId = result.chunk.parentId;

      if (!parentId) {
        expandedResults.push(result);
        continue;
      }

      let parentContent: string | null = null;
      for (const indexId of indexIds) {
        let parentStore = parentStores.get(indexId);
        if (!parentStore) {
          parentStore = await createParentStore(indexId);
          parentStores.set(indexId, parentStore);
        }
        parentContent = await parentStore.get(parentId);
        if (parentContent) {
          break;
        }
      }

      expandedResults.push(
        parentContent
          ? {
              ...result,
              chunk: {
                ...result.chunk,
                content: parentContent,
              },
            }
          : result,
      );
    }
    ensureActive();
    diagnostics.expandedCount = expandedResults.length;

    broadcastSearchStatus({
      requestId,
      id: 'expanding',
      label: 'Expanding context...',
      detail: `Prepared ${expandedResults.length} context section${expandedResults.length === 1 ? '' : 's'}`,
      status: 'done',
      diagnostics: {
        expandedCount: diagnostics.expandedCount,
      },
    });
    broadcastSearchStatus({ requestId, id: 'generating', label: 'Generating response...', status: 'active' });

    await ragStreamQuery(
      query,
      expandedResults,
      settings,
      {
        onToken: (token) => {
          if (!isSearchRequestActive(requestId, signal)) {
            return;
          }
          broadcastSearchResult({ requestId, type: 'token', token });
        },
        onComplete: (response) => {
          if (!isSearchRequestActive(requestId, signal)) {
            return;
          }
          diagnostics.status = 'complete';
          broadcastSearchStatus({ requestId, id: 'generating', label: 'Generating response...', status: 'done' });
          broadcastSearchResult({
            requestId,
            type: 'complete',
            answer: response.answer,
            chunks: evidenceResults,
            diagnostics: { ...diagnostics },
          });
        },
        onError: (error) => {
          if (isAbortError(error) || !isSearchRequestActive(requestId, signal)) {
            return;
          }
          diagnostics.status = 'error';
          diagnostics.error = error.message;
          broadcastSearchStatus({
            requestId,
            id: 'generating',
            label: 'Generating response...',
            detail: error.message,
            status: 'error',
            diagnostics: {
              status: diagnostics.status,
              error: diagnostics.error,
            },
          });
          broadcastSearchResult({ requestId, type: 'error', error: error.message, diagnostics: { ...diagnostics } });
        },
      },
      signal,
    );
  } finally {
    clearSearchSession(requestId);
  }
}

function createSearchRequestId(): string {
  return `search-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createSearchDiagnostics(
  requestId: string,
  query: string,
  metas: DocsIndex[],
): SearchDiagnostics {
  return {
    requestId,
    query,
    normalizedQuery: query,
    indexIds: metas.map((meta) => meta.id),
    indexNames: metas.map((meta) => meta.name),
    routing: {
      strategy: 'direct',
      reason: 'pending analysis',
    },
    subQueries: [query],
    embeddingProviders: [],
    candidateCount: 0,
    evidenceCount: 0,
    expandedCount: 0,
    status: 'running',
  };
}

function beginSearchSession(requestId: string): AbortSignal {
  if (currentSearchSession && currentSearchSession.requestId !== requestId) {
    currentSearchSession.abortController.abort();
  }

  const abortController = new AbortController();
  currentSearchSession = { requestId, abortController };
  return abortController.signal;
}

function clearSearchSession(requestId: string): void {
  if (currentSearchSession?.requestId === requestId) {
    currentSearchSession = null;
  }
}

function isSearchRequestActive(requestId: string, signal?: AbortSignal): boolean {
  return !signal?.aborted && currentSearchSession?.requestId === requestId;
}

function assertSearchRequestActive(requestId: string, signal?: AbortSignal): void {
  if (!isSearchRequestActive(requestId, signal)) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }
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

async function handleResetAllData(): Promise<{ success: boolean }> {
  currentIndexingAbort?.abort();
  currentIndexingAbort = null;
  currentSearchSession?.abortController.abort();
  currentSearchSession = null;

  const indexes = await getAllIndexMeta();
  await Promise.all(
    indexes.map(async (index) => {
      const cachedStore = parentStores.get(index.id);
      if (cachedStore) {
        await cachedStore.deleteDatabase();
        parentStores.delete(index.id);
        return;
      }

      const tempStore = new ParentStore(index.id);
      await tempStore.deleteDatabase();
    })
  );

  oramaStores.clear();
  parentStores.clear();
  await clearAllData();
  await chrome.storage.local.clear();

  broadcastProgress({ type: 'INDEXING_CANCELLED', payload: {} });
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

function getOriginPermissionPattern(url: string): string {
  const parsed = new URL(url);
  return `${parsed.protocol}//${parsed.host}/*`;
}

async function assertOriginPermission(url: string): Promise<void> {
  const hasPermission = await chrome.permissions.contains({
    origins: [getOriginPermissionPattern(url)],
  });
  if (!hasPermission) {
    throw new Error(`Origin access has not been granted for ${new URL(url).origin}`);
  }
}

interface RawExtractedPage {
  html: string;
  markdownText: string;
  title: string;
  description: string;
  headings: ExtractedHeadingAnchor[];
  textLength: number;
  headingCount: number;
  linkDensity: number;
  containerSelector: string;
  shouldRetry: boolean;
}

function htmlToMarkdown(html: string): string {
  return turndownService.turndown(html);
}

async function extractPageContentFromTab(tabId: number): Promise<RawExtractedPage & { text: string }> {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'ISOLATED',
    func: async () => {
      const selectors = [
        '.md-content__inner', '.md-content',
        '.vp-doc', '.VPDoc', '.theme-doc-markdown', 'main', 'article',
        '[role="main"]', '.markdown-body', '.content', '.prose',
        '.rst-content', '.theme-default-content', '.markdown-section',
        '[data-pagefind-body]', '[data-mdx-content]', '[data-docs-content]',
      ];
      const removeSelectors = [
        'header', 'footer', 'nav', 'aside',
        '[role="navigation"]', '[role="banner"]', '[role="complementary"]',
        '.sidebar', '.toc', '.table-of-contents',
        '.breadcrumb', '.pagination', '.edit-link',
        'script', 'style', 'noscript', 'iframe',
        '.ad', '.advertisement', '[data-ad]',
      ];
      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

      const normalizeText = (value: string | null | undefined) =>
        (value || '').replace(/\s+/g, ' ').trim();

      const querySelectorAllDeep = (selector: string) => {
        const results: Element[] = [];
        const seenElements = new Set<Element>();
        const visitedRoots = new Set<Document | ShadowRoot>();

        const visitRoot = (root: Document | ShadowRoot) => {
          if (visitedRoots.has(root)) return;
          visitedRoots.add(root);

          root.querySelectorAll(selector).forEach((element) => {
            if (!seenElements.has(element)) {
              seenElements.add(element);
              results.push(element);
            }
          });

          root.querySelectorAll('*').forEach((element) => {
            if (element instanceof HTMLElement && element.shadowRoot) {
              visitRoot(element.shadowRoot);
            }
          });
        };

        visitRoot(document);
        return results;
      };

      const sanitizeClone = (element: Element): HTMLElement => {
        const clone = element.cloneNode(true) as HTMLElement;
        removeSelectors.forEach((selector) => {
          clone.querySelectorAll(selector).forEach((node) => node.remove());
        });
        clone.querySelectorAll('pre code').forEach((codeBlock) => {
          codeBlock.textContent = codeBlock.textContent || '';
        });
        return clone;
      };

      const tableToMarkdown = (table: HTMLTableElement): string => {
        const rows = Array.from(table.querySelectorAll('tr'))
          .map((row) =>
            Array.from(row.querySelectorAll('th, td'))
              .map((cell) => normalizeText(cell.textContent))
              .filter(Boolean)
          )
          .filter((cells) => cells.length > 0);

        return rows.map((cells) => `| ${cells.join(' | ')} |`).join('\n');
      };

      const serializeToMarkdown = (root: HTMLElement): string => {
        const blocks: string[] = [];

        const pushBlock = (value: string) => {
          const normalized = value.trim();
          if (normalized) blocks.push(normalized);
        };

        const walk = (element: Element) => {
          if (removeSelectors.some((selector) => element.matches?.(selector))) {
            return;
          }

          if (element instanceof HTMLPreElement) {
            pushBlock(`\`\`\`\n${(element.textContent || '').trim()}\n\`\`\``);
            return;
          }

          if (element instanceof HTMLTableElement) {
            pushBlock(tableToMarkdown(element));
            return;
          }

          const tagName = element.tagName.toLowerCase();
          if (/^h[1-6]$/.test(tagName)) {
            const level = Number.parseInt(tagName.slice(1), 10);
            pushBlock(`${'#'.repeat(level)} ${normalizeText(element.textContent)}`);
            return;
          }

          if (tagName === 'li') {
            pushBlock(`- ${normalizeText(element.textContent)}`);
            return;
          }

          if (tagName === 'p' || tagName === 'blockquote') {
            pushBlock(normalizeText(element.textContent));
            return;
          }

          Array.from(element.children).forEach((child) => walk(child));
        };

        walk(root);

        return blocks.join('\n\n').trim() || normalizeText(root.textContent);
      };

      const getLinkDensity = (root: ParentNode, totalTextLength: number): number => {
        if (totalTextLength === 0) return 1;
        const linkTextLength = Array.from(root.querySelectorAll('a'))
          .reduce((sum, link) => sum + normalizeText(link.textContent).length, 0);
        return linkTextLength / totalTextLength;
      };

      const getCandidateMetrics = (element: Element, selector: string) => {
        const clone = sanitizeClone(element);
        const textLength = normalizeText(clone.textContent).length;
        const headingCount = clone.querySelectorAll('h1, h2, h3').length;
        const paragraphCount = clone.querySelectorAll('p, li').length;
        const codeBlockCount = clone.querySelectorAll('pre, code').length;
        const linkDensity = getLinkDensity(clone, textLength);
        const score =
          Math.min(textLength, 12000) +
          headingCount * 220 +
          paragraphCount * 40 +
          codeBlockCount * 90 -
          Math.round(linkDensity * 1800);

        return {
          clone,
          selector,
          textLength,
          headingCount,
          paragraphCount,
          codeBlockCount,
          linkDensity,
          score,
        };
      };

      const collectCandidates = () => {
        const seen = new Set<Element>();
        const candidates: Array<ReturnType<typeof getCandidateMetrics>> = [];
        const pushCandidate = (element: Element | null, selector: string) => {
          if (!element || seen.has(element)) return;
          seen.add(element);
          const metrics = getCandidateMetrics(element, selector);
          if (metrics.textLength >= 80) {
            candidates.push(metrics);
          }
        };

        selectors.forEach((selector) => pushCandidate(document.querySelector(selector), selector));
        selectors.forEach((selector) => {
          querySelectorAllDeep(selector).forEach((element, index) => {
            pushCandidate(element, `${selector}-deep-${index}`);
          });
        });
        querySelectorAllDeep('main, article, [role="main"], section').forEach((element, index) => {
          pushCandidate(element, `semantic-${index}`);
        });
        pushCandidate(document.body, 'body');

        return candidates.sort((a, b) => b.score - a.score);
      };

      const waitForStableCandidate = async () => {
        if (document.readyState !== 'complete') {
          await Promise.race([
            new Promise((resolve) => window.addEventListener('load', () => resolve(undefined), { once: true })),
            sleep(1200),
          ]);
        }

        let bestCandidate = collectCandidates()[0];
        let lastSignature = '';
        let stableIterations = 0;

        for (let attempt = 0; attempt < 7; attempt++) {
          const candidate = collectCandidates()[0] || bestCandidate;
          if (candidate && (!bestCandidate || candidate.score >= bestCandidate.score)) {
            bestCandidate = candidate;
          }

          const signature = candidate
            ? `${candidate.selector}:${candidate.textLength}:${candidate.headingCount}:${Math.round(candidate.linkDensity * 100)}`
            : 'none';
          const looksReady = !!candidate
            && candidate.textLength >= 320
            && (candidate.headingCount > 0 || candidate.paragraphCount >= 3 || candidate.codeBlockCount > 0)
            && candidate.linkDensity < 0.58;

          stableIterations = signature === lastSignature ? stableIterations + 1 : 0;
          lastSignature = signature;

          if (looksReady && stableIterations >= 1) {
            return candidate;
          }

          await sleep(attempt < 2 ? 250 : 450);
        }

        return bestCandidate;
      };

      const resolveHeadingId = (heading: Element): string => {
        const directId = heading.getAttribute('id');
        if (directId) return directId;

        const anchorCandidates = [
          heading.querySelector('[id]'),
          heading.querySelector('a[href^="#"]'),
          heading.previousElementSibling,
          heading.nextElementSibling,
        ].filter(Boolean) as Element[];

        for (const candidate of anchorCandidates) {
          const candidateId = candidate.getAttribute('id');
          if (candidateId) return candidateId;

          const href = candidate.getAttribute('href');
          if (href?.startsWith('#') && href.length > 1) {
            return decodeURIComponent(href.slice(1));
          }
        }

        return '';
      };

      const selected = await waitForStableCandidate();
      const clone = selected?.clone || sanitizeClone(document.body);

      const headings = Array.from(clone.querySelectorAll('h1, h2, h3, h4, h5, h6'))
        .map((heading) => ({
          level: Number.parseInt(heading.tagName.slice(1), 10),
          text: normalizeText(heading.textContent),
          id: resolveHeadingId(heading),
        }))
        .filter((heading) => heading.text && heading.id);

      const titleEl = document.querySelector('title');
      const h1El = clone.querySelector('h1');
      const title = h1El?.textContent?.trim()
        || titleEl?.textContent?.trim()
        || document.title
        || window.location.href;

      const description = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
      const textLength = normalizeText(clone.textContent).length;
      const headingCount = clone.querySelectorAll('h1, h2, h3').length;
      const linkDensity = getLinkDensity(clone, textLength);
      const markdownText = serializeToMarkdown(clone);
      const extractedHtml = clone.innerHTML.trim() || clone.outerHTML.trim();

      return {
        html: extractedHtml,
        markdownText,
        title,
        description,
        headings,
        textLength,
        headingCount,
        linkDensity,
        containerSelector: selected?.selector || 'body',
        shouldRetry: textLength < 180 || (headingCount === 0 && textLength < 420) || linkDensity > 0.62,
      };
    },
  });

  const page = results?.[0]?.result as RawExtractedPage | undefined;
  if (!page?.html && !page?.markdownText) {
    return {
      html: '',
      markdownText: '',
      title: page?.title || '',
      description: page?.description || '',
      headings: [],
      textLength: 0,
      headingCount: 0,
      linkDensity: 1,
      containerSelector: 'body',
      shouldRetry: true,
      text: '',
    };
  }

  return {
    ...page,
    text: page.markdownText || htmlToMarkdown(page.html),
  };
}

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

function broadcastSearchStatus(payload: SearchStatusPayload): void {
  chrome.runtime.sendMessage({
    type: 'SEARCH_STATUS',
    payload,
  }).catch(() => {
    // Side panel might not be listening
  });
}

function broadcastSearchResult(payload: SearchResultEventPayload): void {
  chrome.runtime.sendMessage({
    type: 'SEARCH_RESULT',
    payload,
  }).catch(() => {
    // Side panel might not be listening
  });
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === 'AbortError'
    : error instanceof Error && error.name === 'AbortError';
}
