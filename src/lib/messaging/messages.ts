/**
 * Messaging utilities for Chrome Extension communication
 * between service worker, side panel, and content scripts.
 */
import type { ExtensionMessage, MessageType } from '@/types';

interface MessageErrorResponse {
  error: string;
}

function isMessageErrorResponse(value: unknown): value is MessageErrorResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof (value as { error?: unknown }).error === 'string'
  );
}

/** Send a message from sidepanel/content to service worker */
export async function sendMessage<T = unknown>(
  type: MessageType,
  payload?: unknown
): Promise<T> {
  const response = await chrome.runtime.sendMessage({ type, payload } as ExtensionMessage);
  if (isMessageErrorResponse(response)) {
    throw new Error(response.error);
  }
  return response as T;
}

/** Listen for messages in service worker */
export function onMessage(
  handler: (
    message: ExtensionMessage,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void
  ) => boolean | void
) {
  chrome.runtime.onMessage.addListener(handler);
}

/** Send a message to a specific tab's content script */
export async function sendTabMessage<T = unknown>(
  tabId: number,
  type: MessageType,
  payload?: unknown
): Promise<T> {
  const response = await chrome.tabs.sendMessage(tabId, { type, payload } as ExtensionMessage);
  if (isMessageErrorResponse(response)) {
    throw new Error(response.error);
  }
  return response as T;
}
