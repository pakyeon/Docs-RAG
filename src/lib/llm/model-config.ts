import type { LLMProvider } from '@/types';

export type ModelTier = 'primary' | 'fast' | 'ultra-fast';
export type ReasoningEffort = 'low' | 'medium' | 'high';

export interface ModelConfig {
  name: string;
  reasoningEffort: ReasoningEffort;
}

/**
 * Returns the model configuration based on the requested tier and provider.
 * @param tier The task tier ('primary' for RAG, 'fast' for routing, 'ultra-fast' for decomposition)
 * @param provider The LLM provider ('openai' or 'google')
 * @param primaryEffort User-selected reasoning effort for the primary model (default: 'low')
 */
export function getModelConfig(
  tier: ModelTier, 
  provider: LLMProvider,
  primaryEffort: ReasoningEffort = 'medium'
): ModelConfig {
  if (provider === 'google') {
    switch (tier) {
      case 'primary':
        return { name: 'gemini-3-flash', reasoningEffort: primaryEffort };
      case 'fast':
      case 'ultra-fast':
        return { name: 'gemini-3.1-flash-lite', reasoningEffort: 'low' };
      default:
        return { name: 'gemini-3-flash', reasoningEffort: primaryEffort };
    }
  }

  // Default to OpenAI
  switch (tier) {
    case 'primary':
      return {
        name: 'gpt-5-mini',
        reasoningEffort: primaryEffort,
      };
    case 'fast':
    case 'ultra-fast':
      return {
        name: 'gpt-5-nano',
        reasoningEffort: 'low',
      };
    default:
      return {
        name: 'gpt-5-mini',
        reasoningEffort: primaryEffort,
      };
  }
}
