import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatOpenAI } from '@langchain/openai';
import type { ExtensionSettings } from '@/types';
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
  return new ChatOpenAI({
    apiKey: settings.openaiApiKey.trim(),
    model: config.name,
    useResponsesApi: true,
    streaming: true,
    maxCompletionTokens: 2048,
    reasoning: {
      effort: config.reasoningEffort,
    },
    callbacks,
  });
}
