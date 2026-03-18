/**
 * Chunker Unit Tests
 * Tests for structure-based document chunking.
 */
import { describe, it, expect } from 'vitest';
import { chunkDocument, estimateTokens, DEFAULT_CHUNK_CONFIG } from '../chunker';

describe('Chunker', () => {
  describe('estimateTokens', () => {
    it('should estimate tokens based on character count', () => {
      // ~4 chars per token
      expect(estimateTokens('hello world')).toBe(3); // 11/4 = 2.75 → 3
      expect(estimateTokens('')).toBe(0);
      expect(estimateTokens('a')).toBe(1);
    });
  });

  describe('chunkDocument', () => {
    it('should return empty array for empty input', () => {
      const { searchChunks: chunks, parentChunks } = chunkDocument('', 'https://docs.example.com', 'Test');
      expect(chunks).toEqual([]);
      expect(parentChunks).toEqual([]);
    });

    it('should return empty array for whitespace-only input', () => {
      const { searchChunks: chunks, parentChunks } = chunkDocument('   ', 'https://docs.example.com', 'Test');
      expect(chunks).toEqual([]);
      expect(parentChunks).toEqual([]);
    });

    it('should create a single chunk for content without headings', () => {
      const markdown = 'This is a simple paragraph of documentation content.';
      const { searchChunks: chunks, parentChunks } = chunkDocument(markdown, 'https://example.com/docs', 'Getting Started');

      expect(chunks.length).toBe(1);
      expect(chunks[0].pageTitle).toBe('Getting Started');
      expect(chunks[0].sourceUrl).toBe('https://example.com/docs');
      expect(chunks[0].content).toContain('simple paragraph');
      expect(chunks[0].tokens).toBeGreaterThan(0);
    });

    it('should split content by H2 headings', () => {
      const markdown = `
## Introduction
Welcome to the framework.
## Installation
Run npm install to get started.
## Usage
Import and use the component.
      `;

      const { searchChunks: chunks } = chunkDocument(markdown, 'https://example.com/docs', 'Guide');

      expect(chunks.length).toBe(3);
      expect(chunks[0].section).toBe('Introduction');
      expect(chunks[0].sectionUrl).toBe('https://example.com/docs#introduction');
      expect(chunks[1].section).toBe('Installation');
      expect(chunks[2].section).toBe('Usage');
    });

    it('should split content by H3 headings too', () => {
      const markdown = `
## Section 1

Content of section 1.

### Subsection 1

Content of subsection 1.
      `;

      const { searchChunks: chunks } = chunkDocument(markdown, 'https://example.com/docs', 'Guide');

      expect(chunks.length).toBe(2);
      expect(chunks[0].section).toBe('Section 1');
      expect(chunks[1].section).toBe('Subsection 1');
    });

    it('prefers extracted heading anchors when provided', () => {
      const markdown = `
## Installation
Run npm install.
      `;

      const { searchChunks: chunks } = chunkDocument(
        markdown,
        'https://example.com/docs',
        'Guide',
        DEFAULT_CHUNK_CONFIG,
        {
          headingAnchors: [
            { level: 2, text: 'Installation', id: 'custom-install-anchor' },
          ],
        },
      );

      expect(chunks[0].sectionUrl).toBe('https://example.com/docs#custom-install-anchor');
    });

    it('falls back to unicode-safe slugs when no extracted anchor exists', () => {
      const markdown = `
## 설치 및 설정
문서를 읽고 설정을 완료합니다.
      `;

      const { searchChunks: chunks } = chunkDocument(markdown, 'https://example.com/docs', 'Guide');

      expect(chunks[0].sectionUrl).toBe('https://example.com/docs#설치-및-설정');
    });

    it('should include chunk IDs that are unique', () => {
      const markdown = `
## One
First section
## Two
Second section
      `;

      const { searchChunks: chunks } = chunkDocument(markdown, 'https://example.com', 'Test');
      const ids = chunks.map((c) => c.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(ids.length);
    });

    it('should handle large sections by splitting with overlap', () => {
      // Create a section with content > 1000 tokens (~4000 chars)
      const longContent = 'This is a sentence. '.repeat(300); // ~6000 chars = ~1500 tokens
      const markdown = `## Big Section\n${longContent.match(/.{1,100}/g)?.join('\n\n')}`; // Split into paragraphs so it can be chunked properly

      const { searchChunks: chunks } = chunkDocument(markdown, 'https://example.com', 'Test');

      expect(chunks.length).toBeGreaterThan(1);
      // All chunks should be within the max token limit + some tolerance
      for (const chunk of chunks) {
        expect(chunk.tokens).toBeLessThanOrEqual(DEFAULT_CHUNK_CONFIG.maxSearchTokens + 50);
      }
    });

    it('should preserve code blocks in text output', () => {
      const markdown = `
## Code Example
Here is some code:
\`\`\`javascript
const x = 1;
console.log(x);
\`\`\`
End of example.
      `;

      const { searchChunks: chunks } = chunkDocument(markdown, 'https://example.com', 'Test');

      expect(chunks.length).toBe(1);
      expect(chunks[0].content).toContain('const x = 1');
      expect(chunks[0].content).toContain('console.log');
    });

    it('should handle content before first heading', () => {
      const markdown = `
This is introductory content.
## Main Section
Main content here.
      `;

      const { searchChunks: chunks } = chunkDocument(markdown, 'https://example.com', 'Test');

      // Should have 2 chunks: one for intro, one for main
      expect(chunks.length).toBe(2);
    });
  });
});
