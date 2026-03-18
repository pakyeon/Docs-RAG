import { createChatModel } from '../llm/provider-factory';
import { ChatPromptTemplate } from '@langchain/core/prompts';
import { StringOutputParser } from '@langchain/core/output_parsers';
import type { ExtensionSettings } from '@/types';

const DECOMPOSER_SYSTEM_PROMPT = `You are a query analysis assistant for a documentation RAG system.
Your task is to analyze a user's question and determine if it spans multiple distinct technical topics that require separate searches.

Rules:
1. If the query is simple or asks about a single concept, output EXACTLY the original query.
2. If the query asks about multiple distinct concepts (e.g., "How do I set up Auth and deploy to Vercel?"), break it down into 2-3 specific sub-queries.
3. Output each query on a new line. Do NOT output any numbering, bullets, or extra conversational text.
4. Keep sub-queries concise and target-oriented for a search engine.`;

const DECOMPOSER_HUMAN_PROMPT = `Analyze this query: {query}`;

/**
 * Decomposes a complex query into multiple sub-queries using a fast LLM.
 * If the query is simple, returns an array with just the original query.
 */
export async function decomposeQuery(
  query: string,
  settings: ExtensionSettings,
  signal?: AbortSignal,
): Promise<string[]> {
  try {
    const llm = await createChatModel('ultra-fast', settings);

    const prompt = ChatPromptTemplate.fromMessages([
      ['system', DECOMPOSER_SYSTEM_PROMPT],
      ['human', DECOMPOSER_HUMAN_PROMPT],
    ]);

    const chain = prompt.pipe(llm).pipe(new StringOutputParser());

    const result = await chain.invoke({ query }, signal ? { signal } : undefined);
    
    // Split by newlines, trim, and filter out any empty strings
    const subQueries = result
      .split('\n')
      .map((q: string) => q.trim().replace(/^[-*0-9.]+\s*/, '')) // Remove accidental bullet points or numbers
      .filter((q: string) => q.length > 0);
      
    if (subQueries.length === 0) {
      return [query];
    }
    
    return subQueries;
  } catch (error) {
    console.warn('[Docs RAG] Query decomposition failed, falling back to original query:', error);
    return [query];
  }
}
