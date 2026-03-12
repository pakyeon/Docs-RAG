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
      answer: NO_CONTEXT_RESPONSE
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

  return { answer };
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
    callbacks.onComplete({ answer: NO_CONTEXT_RESPONSE });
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

    callbacks.onComplete({ answer: fullAnswer });
  } catch (error) {
    callbacks.onError(error instanceof Error ? error : new Error(String(error)));
  }
}


