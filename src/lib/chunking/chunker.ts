/**
 * Structure-based Document Chunker for Markdown (Agentic RAG Upgrade)
 * Splits Markdown content into H2 Context Chunks and H3 Search Chunks.
 * Preserves exact code block boundaries and injects breadcrumb metadata.
 */
import type { DocChunk, ExtractedHeadingAnchor } from '@/types';

export interface ChunkConfig {
  maxSearchTokens: number;
  maxContextTokens: number;
  overlapTokens: number;
}

/**
 * Hard ceiling per chunk for the embedding model (text-embedding-3-small = 8192 tokens).
 * The estimateTokens() heuristic uses ~4 chars/token, but real tokenization for code
 * is closer to ~3 chars/token. We use 5000 estimated tokens (= ~20000 chars) so that
 * even at 3 chars/token the real count stays ~6667 tokens, safely under 8192 with metadata.
 */
export const EMBEDDING_MAX_TOKENS = 5000;

export const DEFAULT_CHUNK_CONFIG: ChunkConfig = {
  maxSearchTokens: 300,
  maxContextTokens: 1000,
  overlapTokens: 50,
};

export interface ParentChunk {
  id: string;
  content: string;
}

export interface ChunkerResult {
  searchChunks: DocChunk[];
  parentChunks: ParentChunk[];
}

export interface ChunkDocumentMetadata {
  headingAnchors?: ExtractedHeadingAnchor[];
}

/**
 * Chunk a documentation page into H2 context sections and H3 search chunks.
 */
export function chunkDocument(
  markdown: string,
  sourceUrl: string,
  pageTitle: string,
  config: ChunkConfig = DEFAULT_CHUNK_CONFIG,
  metadata?: ChunkDocumentMetadata,
): ChunkerResult {
  const parentChunks: ParentChunk[] = [];
  const searchChunks: DocChunk[] = [];

  if (!markdown.trim()) return { searchChunks, parentChunks };

  const lines = markdown.split('\n');
  let inCodeBlock = false;
  const resolveHeadingId = createHeadingIdResolver(metadata?.headingAnchors);
  
  let currentH1 = pageTitle;
  let currentH2 = '';
  
  interface ContextSec {
    id: string;
    breadcrumbH1H2: string;
    lines: string[];
    sectionUrl: string;
  }
  
  let currentContext: ContextSec = {
    id: crypto.randomUUID().slice(0, 12),
    breadcrumbH1H2: pageTitle,
    lines: [],
    sectionUrl: sourceUrl,
  };
  const contexts: ContextSec[] = [currentContext];

  // 1. Group by H1/H2 for Context Chunks
  for (const line of lines) {
    const codeMatch = line.match(/^```/);
    if (codeMatch) inCodeBlock = !inCodeBlock;
    
    if (!inCodeBlock) {
      const headingMatch = line.match(/^(#{1,2})\s+(.*)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2].trim();
        const headingId = resolveHeadingId(level, text);
        const sectionUrl = `${sourceUrl}#${headingId}`;
        
        if (level === 1) {
          currentH1 = text;
          currentH2 = '';
        } else {
          currentH2 = text;
        }
        
        const breadcrumbH1H2 = [currentH1, currentH2].filter(Boolean).join(' > ');
        
        currentContext = {
          id: crypto.randomUUID().slice(0, 12),
          breadcrumbH1H2,
          lines: [],
          sectionUrl,
        };
        contexts.push(currentContext);
        
        // Include the heading line in the block so it's searchable
        currentContext.lines.push(line);
        continue;
      }
    }
    
    currentContext.lines.push(line);
  }

  // 2. Process each ContextChunk into Search Chunks
  let chunkIndex = 0;
  
  for (const ctx of contexts) {
    const ctxText = ctx.lines.join('\n').trim();
    if (!ctxText) continue;
    
    let parentTextToStore = ctxText;
    if (estimateTokens(ctxText) > config.maxContextTokens) {
       parentTextToStore = ctxText.slice(0, config.maxContextTokens * 4) + '\n\n... [Context truncated]';
    }
    
    parentChunks.push({
      id: ctx.id,
      content: parentTextToStore,
    });
    
    const blocks = splitTextPreservingCode(ctxText);
    
    let currentSearchChunk: string[] = [];
    let currentTokens = 0;
    let currentH3 = '';
    
    const flushSearchChunk = () => {
      if (currentSearchChunk.length > 0) {
        const chunkText = currentSearchChunk.join('\n\n').trim();
        const breadcrumb = [ctx.breadcrumbH1H2, currentH3].filter(Boolean).join(' > ');
        searchChunks.push({
          id: `chunk-${ctx.id}-${chunkIndex++}`,
          pageTitle,
          section: currentH3 || ctx.breadcrumbH1H2.split(' > ').pop() || pageTitle,
          sourceUrl,
          sectionUrl: ctx.sectionUrl,
          content: chunkText,
          tokens: estimateTokens(chunkText),
          parentId: ctx.id,
          breadcrumb,
        });
        
        const overlapBlocks = getOverlapBlocks(currentSearchChunk, config.overlapTokens);
        currentSearchChunk = [...overlapBlocks];
        currentTokens = estimateTokens(currentSearchChunk.join('\n\n'));
      }
    };
    
    for (const block of blocks) {
      const h3Match = block.match(/^(#{3,6})\s+(.*)$/m);
      if (h3Match && !block.startsWith('```')) {
         if (currentSearchChunk.length > 0) flushSearchChunk();
         currentH3 = h3Match[2].trim();
      }
      
      const blockTokens = estimateTokens(block);
      
      if (blockTokens > config.maxSearchTokens) {
        if (currentSearchChunk.length > 0) flushSearchChunk();
        
        // Force-split blocks exceeding the embedding model's token limit
        if (blockTokens > EMBEDDING_MAX_TOKENS) {
          const subBlocks = forceSplitBlock(block, EMBEDDING_MAX_TOKENS);
          for (const sub of subBlocks) {
            currentSearchChunk = [sub];
            currentTokens = estimateTokens(sub);
            flushSearchChunk();
          }
        } else {
          currentSearchChunk = [block];
          currentTokens = blockTokens;
          flushSearchChunk();
        }
        currentSearchChunk = [];
        currentTokens = 0;
        continue;
      }
      
      if (currentTokens + blockTokens > config.maxSearchTokens && currentSearchChunk.length > 0) {
        flushSearchChunk();
      }
      
      currentSearchChunk.push(block);
      currentTokens += blockTokens;
    }
    
    flushSearchChunk();
  }

  return { searchChunks, parentChunks };
}

// ─── Text Processing ─────────────────────────────

/** Parses text into block paragraphs, ensuring fenced code blocks are never split */
function splitTextPreservingCode(text: string): string[] {
  const blocks: string[] = [];
  const lines = text.split('\n');
  let currentBlock: string[] = [];
  let inCode = false;

  for (const line of lines) {
    if (line.match(/^```/)) {
      inCode = !inCode;
    }
    currentBlock.push(line);
    
    if (!inCode && line.trim() === '') {
      blocks.push(currentBlock.join('\n').trim());
      currentBlock = [];
    }
  }
  if (currentBlock.length > 0) {
    blocks.push(currentBlock.join('\n').trim());
  }
  return blocks.filter(b => b.trim().length > 0);
}

function getOverlapBlocks(blocks: string[], maxOverlapTokens: number): string[] {
  const overlap: string[] = [];
  let tokens = 0;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const blockTokens = estimateTokens(blocks[i]);
    if (tokens + blockTokens > maxOverlapTokens) break;
    overlap.unshift(blocks[i]);
    tokens += blockTokens;
  }
  return overlap;
}

/**
 * Force-split an oversized block into sub-blocks that each fit within maxTokens.
 * Splits on line boundaries. Preserves fenced code block markers where possible.
 */
function forceSplitBlock(block: string, maxTokens: number): string[] {
  const subBlocks: string[] = [];
  const lines = block.split('\n');
  let current: string[] = [];
  let currentTokens = 0;

  for (const line of lines) {
    const lineChars = line.length + 1; // +1 for newline
    // Use conservative 3 chars/token to match real OpenAI tokenization for code
    const lineTokens = Math.ceil(lineChars / 3);
    if (currentTokens + lineTokens > maxTokens && current.length > 0) {
      subBlocks.push(current.join('\n'));
      current = [];
      currentTokens = 0;
    }
    current.push(line);
    currentTokens += lineTokens;
  }
  if (current.length > 0) {
    subBlocks.push(current.join('\n'));
  }
  return subBlocks;
}

/**
 * Estimate token count using the ~4 chars/token heuristic.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function createHeadingIdResolver(headings: ExtractedHeadingAnchor[] = []) {
  const candidates = headings.map((heading) => ({
    ...heading,
    normalizedText: normalizeHeadingText(heading.text),
    used: false,
  }));
  const fallbackCounts = new Map<string, number>();

  return (level: number, text: string): string => {
    const normalizedText = normalizeHeadingText(text);
    const exactMatch = candidates.find(
      (heading) => !heading.used && heading.level === level && heading.normalizedText === normalizedText && heading.id,
    );

    if (exactMatch) {
      exactMatch.used = true;
      return exactMatch.id;
    }

    const textMatch = candidates.find(
      (heading) => !heading.used && heading.normalizedText === normalizedText && heading.id,
    );

    if (textMatch) {
      textMatch.used = true;
      return textMatch.id;
    }

    const baseSlug = slugify(text);
    const nextCount = (fallbackCounts.get(baseSlug) || 0) + 1;
    fallbackCounts.set(baseSlug, nextCount);
    return nextCount === 1 ? baseSlug : `${baseSlug}-${nextCount}`;
  };
}

function normalizeHeadingText(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function slugify(text: string): string {
  const slug = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

  return slug || 'section';
}
