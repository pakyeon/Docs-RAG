    /**
 * OpenAI Embeddings Service
 * Generates embeddings using text-embedding-3-small model.
 * Supports batch processing with rate limiting and retry.
 */

const EMBEDDING_MODEL = 'text-embedding-3-small';
const EMBEDDING_DIM = 1536;
const BATCH_SIZE = 20;  // OpenAI batch limit
const MAX_RETRIES = 3;
const MAX_INPUT_TOKENS = 8192; // text-embedding-3-small hard limit
// For technical docs with code, token:char ratio is close to 1:2 (not 1:4 for prose).
// Using 1.5x multiplier to stay safely under the limit in all cases.
const MAX_INPUT_CHARS = Math.floor(MAX_INPUT_TOKENS * 1.5); // = 12288 chars

export interface EmbeddingResult {
  embeddings: number[][];
  usage: { totalTokens: number };
}

const MAX_TOKENS_PER_BATCH = 200000; // Keep well under OpenAI's limit of 300k

/**
 * Generate embeddings for multiple texts using OpenAI API.
 * Automatically batches into groups of BATCH_SIZE or MAX_TOKENS_PER_BATCH.
 */
export async function embedTexts(
  texts: string[],
  apiKey: string,
  onProgress?: (completed: number, total: number) => void,
  signal?: AbortSignal,
): Promise<EmbeddingResult> {
  const allEmbeddings: number[][] = [];
  let totalUsageTokens = 0;

  // Split into robust batches
  const batches: string[][] = [];
  let currentBatch: string[] = [];
  let currentBatchTokens = 0;

  for (const text of texts) {
    const tokens = Math.ceil(text.length / 4); // Quick heuristic
    if (
      currentBatch.length >= BATCH_SIZE ||
      (currentBatchTokens + tokens > MAX_TOKENS_PER_BATCH && currentBatch.length > 0)
    ) {
      batches.push(currentBatch);
      currentBatch = [];
      currentBatchTokens = 0;
    }
    currentBatch.push(text);
    currentBatchTokens += tokens;
  }
  if (currentBatch.length > 0) batches.push(currentBatch);

  let completedCount = 0;

  for (const batch of batches) {
    throwIfAborted(signal);
    const result = await embedBatch(batch, apiKey, 0, signal);
    allEmbeddings.push(...result.embeddings);
    totalUsageTokens += result.usage.totalTokens;
    
    completedCount += batch.length;
    onProgress?.(completedCount, texts.length);
  }

  return {
    embeddings: allEmbeddings,
    usage: { totalTokens: totalUsageTokens },
  };
}

/**
 * Generate a single embedding for a query string.
 */
export async function embedQuery(
  query: string,
  apiKey: string,
  signal?: AbortSignal,
): Promise<number[]> {
  const result = await embedBatch([query], apiKey, 0, signal);
  return result.embeddings[0];
}

// ─── Internal ────────────────────────────────────

async function embedBatch(
  texts: string[],
  apiKey: string,
  retries: number = 0,
  signal?: AbortSignal,
): Promise<EmbeddingResult> {
  try {
    throwIfAborted(signal);
    // Safety: truncate any text that exceeds the model's token limit
    const safeTexts = texts.map((t) =>
      t.length > MAX_INPUT_CHARS ? t.slice(0, MAX_INPUT_CHARS) : t
    );

    const response = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal,
      body: JSON.stringify({
        model: EMBEDDING_MODEL,
        input: safeTexts,
        dimensions: EMBEDDING_DIM,
      }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      const errorMessage = (error as { error?: { message?: string } })?.error?.message || response.statusText;

      // Rate limit — retry with backoff
      if (response.status === 429 && retries < MAX_RETRIES) {
        const retryAfter = parseInt(response.headers.get('retry-after') || '1', 10);
        await sleep(retryAfter * 1000 * Math.pow(2, retries));
        return embedBatch(safeTexts, apiKey, retries + 1, signal);
      }

      // Server error — retry with backoff
      if (response.status >= 500 && retries < MAX_RETRIES) {
        await sleep(1000 * Math.pow(2, retries));
        return embedBatch(safeTexts, apiKey, retries + 1, signal);
      }

      throw new EmbeddingError(
        `OpenAI Embedding API error: ${errorMessage}`,
        response.status,
      );
    }

    const data = await response.json() as {
      data: { embedding: number[]; index: number }[];
      usage: { total_tokens: number };
    };

    // Sort by index to maintain original order
    const sorted = data.data.sort((a, b) => a.index - b.index);

    return {
      embeddings: sorted.map((d) => d.embedding),
      usage: { totalTokens: data.usage.total_tokens },
    };
  } catch (error) {
    throwIfAborted(signal);
    if (error instanceof EmbeddingError) throw error;

    // Network error — retry
    if (retries < MAX_RETRIES) {
      await sleep(1000 * Math.pow(2, retries));
      return embedBatch(texts, apiKey, retries + 1, signal);
    }

    throw new EmbeddingError(
      `Network error calling OpenAI: ${String(error)}`,
      0,
    );
  }
}

export class EmbeddingError extends Error {
  constructor(
    message: string,
    public statusCode: number,
  ) {
    super(message);
    this.name = 'EmbeddingError';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }
}

export { EMBEDDING_DIM, EMBEDDING_MODEL, BATCH_SIZE };
