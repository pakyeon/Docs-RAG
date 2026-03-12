/**
 * RAG Chain
 * Orchestrates retrieval + generation using LangChain.js and OpenAI.
 * Supports streaming responses with citations.
 */
import { ChatPromptTemplate } from '@langchain/core/prompts';
import { StringOutputParser } from '@langchain/core/output_parsers';
import type { SearchResult, Citation, ExtensionSettings } from '@/types';
import { SYSTEM_PROMPT, HUMAN_TEMPLATE, formatContext, NO_CONTEXT_RESPONSE } from './prompts';
import { type ReasoningEffort } from '../llm/model-config';
import { createChatModel } from '../llm/provider-factory';

export interface RAGResponse {
  answer: string;
  citations: Citation[];
}

export interface RAGStreamCallbacks {
  onToken: (token: string) => void;
  onComplete: (response: RAGResponse) => void;
  onError: (error: Error) => void;
}

/**
 * Create and invoke a RAG chain: retrieve → format → generate with citations.
 * Returns the full answer with extracted citations.
 */
export async function ragQuery(
  question: string,
  searchResults: SearchResult[],
  settings: ExtensionSettings,
): Promise<RAGResponse> {
  if (searchResults.length === 0) {
    return {
      answer: NO_CONTEXT_RESPONSE,
      citations: [],
    };
  }

  const context = formatContext(
    searchResults.map((r) => ({
      content: r.chunk.content,
      sourceUrl: r.chunk.sourceUrl,
      pageTitle: r.chunk.pageTitle,
      section: r.chunk.breadcrumb || r.chunk.section,
    })),
  );

  const llm = createChatModel('primary', settings);

  const prompt = ChatPromptTemplate.fromMessages([
    ['system', SYSTEM_PROMPT],
    ['human', HUMAN_TEMPLATE],
  ]);

  const chain = prompt.pipe(llm).pipe(new StringOutputParser());

  const answer = await chain.invoke({
    context,
    question,
  });

  const citations = extractCitations(answer, searchResults);

  return { answer, citations };
}

/**
 * Stream a RAG response token by token.
 */
export async function ragStreamQuery(
  question: string,
  searchResults: SearchResult[],
  settings: ExtensionSettings,
  callbacks: RAGStreamCallbacks,
): Promise<void> {
  if (searchResults.length === 0) {
    callbacks.onToken(NO_CONTEXT_RESPONSE);
    callbacks.onComplete({ answer: NO_CONTEXT_RESPONSE, citations: [] });
    return;
  }

  const context = formatContext(
    searchResults.map((r) => ({
      content: r.chunk.content,
      sourceUrl: r.chunk.sourceUrl,
      pageTitle: r.chunk.pageTitle,
      section: r.chunk.section,
    })),
  );

  try {
    const llm = createChatModel('primary', settings);

    const prompt = ChatPromptTemplate.fromMessages([
      ['system', SYSTEM_PROMPT],
      ['human', HUMAN_TEMPLATE],
    ]);

    const chain = prompt.pipe(llm).pipe(new StringOutputParser());

    let fullAnswer = '';

    const stream = await chain.stream({
      context,
      question,
    });

    for await (const chunk of stream) {
      fullAnswer += chunk;
      callbacks.onToken(chunk);
    }

    const citations = extractCitations(fullAnswer, searchResults);
    callbacks.onComplete({ answer: fullAnswer, citations });
  } catch (error) {
    callbacks.onError(error instanceof Error ? error : new Error(String(error)));
  }
}

// ─── Citation Extraction ─────────────────────────

/**
 * Extract citations from the LLM response.
 * Looks for markdown links and matches them to search results.
 */
function extractCitations(
  answer: string,
  searchResults: SearchResult[],
): Citation[] {
  const citations = new Map<string, Citation>();

  // Use a map of search results for O(1) URL lookup
  const searchResultsMap = new Map<string, SearchResult>();
  for (const result of searchResults) {
    if (result.chunk.sourceUrl && result.chunk.sourceUrl.trim() !== '') {
      searchResultsMap.set(result.chunk.sourceUrl, result);
    }
  }

  // Extract numbered citations: [[1]], [[2]]
  const linkRegex = /\[\[(\d+)\]\]/g;
  let match;

  while ((match = linkRegex.exec(answer)) !== null) {
    const id = parseInt(match[1], 10);
    
    // searchResults array is 0-indexed, Document IDs are 1-indexed
    if (id > 0 && id <= searchResults.length) {
      const result = searchResults[id - 1];
      const url = result.chunk.sourceUrl;
      
      if (!url || url.trim() === '' || url === '#') continue;

      if (!citations.has(url)) {
        citations.set(url, {
          title: result.chunk.pageTitle || 'Documentation',
          url,
          section: result.chunk.section,
          id,
          content: result.chunk.content,
        });
      }
    }
  }

  // If the model didn't include any explicit links, add all search result sources as a fallback
  if (citations.size === 0) {
    for (const result of searchResults.slice(0, 3)) {
      const url = result.chunk.sourceUrl;
      if (url && url.trim() !== '') {
        citations.set(url, {
          title: result.chunk.pageTitle || 'Documentation',
          url: url,
          section: result.chunk.section,
          id: citations.size + 1,
          content: result.chunk.content,
        });
      }
    }
  }

  // Final filter: ensure no empty URL objects slip through
  return Array.from(citations.values()).filter(c => c.url && c.url.trim() !== '' && c.url !== '#');
}
