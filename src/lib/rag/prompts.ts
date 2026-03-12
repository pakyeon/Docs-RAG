/**
 * RAG System Prompts
 * Includes citation-enforced system prompt and related templates.
 */

export const SYSTEM_PROMPT = `You are Docs RAG, an AI assistant that answers questions about programming framework documentation.

## Core Rules

1. **Answer ONLY from the provided context.** Do not use knowledge from your training data.
2. **If the context doesn't contain enough information, say so clearly.** Never fabricate answers.
3. **Include code examples** when the context provides them.

## Response Format

- Use markdown formatting for readability.
- Use code blocks with language identifiers for code.

## Context (Retrieved Documentation Chunks)

{context}
`;

export const HUMAN_TEMPLATE = `{question}`;

/**
 * Format retrieved chunks into a context string for the prompt.
 */
export function formatContext(
  chunks: { content: string; sourceUrl: string; pageTitle: string; section: string }[],
): string {
  return chunks
    .map(
      (chunk, i) =>
        `--- Document [${i + 1}] ---\n` +
        `Source: ${chunk.pageTitle} > ${chunk.section}\n` +
        `URL: ${chunk.sourceUrl}\n` +
        `Content:\n${chunk.content}\n`,
    )
    .join('\n');
}

export const NO_CONTEXT_RESPONSE =
  'I couldn\'t find relevant information in the indexed documentation to answer your question. ' +
  'Try rephrasing your question or ensure the relevant docs are indexed.';
