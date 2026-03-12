/**
 * Messaging utilities for Chrome Extension communication
 * between service worker, side panel, and content scripts.
 */
import type { ExtensionMessage, MessageType } from '@/types';

/** Send a message from sidepanel/content to service worker */
export function sendMessage<T = unknown>(
  type: MessageType,
  payload?: unknown
): Promise<T> {
  return chrome.runtime.sendMessage({ type, payload } as ExtensionMessage);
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
export function sendTabMessage<T = unknown>(
  tabId: number,
  type: MessageType,
  payload?: unknown
): Promise<T> {
  return chrome.tabs.sendMessage(tabId, { type, payload } as ExtensionMessage);
}
