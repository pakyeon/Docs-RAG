import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { LLMProvider, ExtensionSettings } from '@/types';
import { getModelConfig, ModelTier } from './model-config';

export async function createChatModel(
  tier: ModelTier,
  settings: ExtensionSettings,
  callbacks?: any[]
): Promise<BaseChatModel> {
  const provider = settings.llmProvider || 'openai';
  const config = getModelConfig(tier, provider); // assuming primaryEffort might be passed in future if added to settings

  if (provider === 'google') {
    if (!settings.googleApiKey) {
      throw new Error('Google API key not configured. Please set it in Settings → API Keys.');
    }
    const { ChatGoogleGenerativeAI } = await import('@langchain/google-genai');
    return new ChatGoogleGenerativeAI({
      apiKey: settings.googleApiKey.trim(),
      model: config.name,
      streaming: true,
      maxOutputTokens: 2048,
      callbacks,
      ...(config.reasoningEffort !== 'low' && {
        thinkingConfig: {
          thinkingBudget: config.reasoningEffort === 'high' ? 2048 : 512
        }
      })
    });
  }

  // Default to OpenAI
  if (!settings.openaiApiKey) {
    throw new Error('OpenAI API key not configured. Please set it in Settings → API Keys.');
  }
  const { ChatOpenAI } = await import('@langchain/openai');
  return new ChatOpenAI({
    apiKey: settings.openaiApiKey.trim(),
    model: config.name,
    streaming: true,
    maxCompletionTokens: 2048,
    modelKwargs: {
      reasoning_effort: config.reasoningEffort,
    },
    callbacks,
  });
}
