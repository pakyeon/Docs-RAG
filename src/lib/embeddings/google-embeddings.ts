/**
 * Google Embeddings Service
 * Generates embeddings using gemini-embedding-001 model via @google/genai SDK.
 * Supports outputDimensionality for 3072-dim vectors.
 */
import { GoogleGenAI } from '@google/genai';

const GOOGLE_EMBEDDING_MODEL = 'gemini-embedding-001';
const GOOGLE_EMBEDDING_DIM = 3072;
// gemini-embedding-001 max input: 2048 tokens. At ~1.5 chars/token for code docs → 3072 chars
const MAX_GOOGLE_INPUT_CHARS = 3072;

/**
 * Generate document embeddings using Google's gemini-embedding-001 model.
 */
export async function embedTextsGoogle(
  texts: string[],
  apiKey: string,
  onProgress?: (completed: number, total: number) => void,
  signal?: AbortSignal,
): Promise<{ embeddings: number[][]; usage: { totalTokens: number } }> {
  const ai = new GoogleGenAI({ apiKey });
  const embeddings: number[][] = [];
  let totalProcessed = 0;

  // Process one at a time to maintain order and report progress
  for (let i = 0; i < texts.length; i++) {
    throwIfAborted(signal);
    const safeText = texts[i].length > MAX_GOOGLE_INPUT_CHARS
      ? texts[i].slice(0, MAX_GOOGLE_INPUT_CHARS)
      : texts[i];

    const response = await ai.models.embedContent({
      model: GOOGLE_EMBEDDING_MODEL,
      contents: safeText,
      config: {
        outputDimensionality: GOOGLE_EMBEDDING_DIM,
      },
    });

    if (response.embeddings && response.embeddings.length > 0 && response.embeddings[0].values) {
      embeddings.push(response.embeddings[0].values);
    } else {
      throw new Error(`Google embedding returned no data for text at index ${i}`);
    }

    totalProcessed++;
    if (onProgress) {
      onProgress(totalProcessed, texts.length);
    }
  }

  // Google GenAI doesn't return exact token usage in embedContent response
  // Estimate based on ~4 chars = 1 token
  const totalCharacters = texts.reduce((acc, t) => acc + t.length, 0);
  const estimatedTokens = Math.floor(totalCharacters / 4);

  return { embeddings, usage: { totalTokens: estimatedTokens } };
}

/**
 * Generate a single query embedding using Google's gemini-embedding-001 model.
 */
export async function embedQueryGoogle(
  query: string,
  apiKey: string,
  signal?: AbortSignal,
): Promise<number[]> {
  const ai = new GoogleGenAI({ apiKey });
  throwIfAborted(signal);

  const safeQuery = query.length > MAX_GOOGLE_INPUT_CHARS
    ? query.slice(0, MAX_GOOGLE_INPUT_CHARS)
    : query;

  const response = await ai.models.embedContent({
    model: GOOGLE_EMBEDDING_MODEL,
    contents: safeQuery,
    config: {
      outputDimensionality: GOOGLE_EMBEDDING_DIM,
    },
  });

  if (response.embeddings && response.embeddings.length > 0 && response.embeddings[0].values) {
    return response.embeddings[0].values;
  }
  throw new Error('Google embedding returned no data for query');
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }
}

export { GOOGLE_EMBEDDING_DIM, GOOGLE_EMBEDDING_MODEL };
