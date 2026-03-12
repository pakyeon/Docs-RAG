/**
 * useIndexes Hook
 * Manages documentation indexes: listing, creating, deleting, and tracking indexing progress.
 */
import { useState, useCallback, useEffect } from 'react';
import type { DocsIndex, CrawlProgress, ExtensionMessage } from '@/types';

interface UseIndexesReturn {
  indexes: DocsIndex[];
  isLoading: boolean;
  indexingProgress: CrawlProgress | null;
  error: string | null;
  refresh: () => void;
  startIndexing: (url: string, name: string) => Promise<string>;
  cancelIndexing: () => void;
  deleteIndex: (indexId: string) => Promise<void>;
}

export function useIndexes(): UseIndexesReturn {
  const [indexes, setIndexes] = useState<DocsIndex[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [indexingProgress, setIndexingProgress] = useState<CrawlProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load indexes on mount
  const refresh = useCallback(() => {
    setIsLoading(true);
    chrome.runtime
      .sendMessage({ type: 'GET_INDEXES' })
      .then((response: DocsIndex[]) => {
        setIndexes(response || []);
      })
      .catch((err: Error) => setError(String(err)))
      .finally(() => setIsLoading(false));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Listen for indexing progress
  useEffect(() => {
    const listener = (message: ExtensionMessage) => {
      if (message.type === 'INDEXING_PROGRESS') {
        const payload = message.payload as CrawlProgress;
        setIndexingProgress(payload);
      } else if (message.type === 'INDEXING_COMPLETE') {
        setIndexingProgress(null);
        refresh();
      } else if (message.type === 'INDEXING_ERROR') {
        const payload = message.payload as { error: string };
        setError(payload.error);
        setIndexingProgress(null);
        refresh();
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [refresh]);

  const startIndexing = useCallback(async (url: string, name: string): Promise<string> => {
    setError(null);
    setIndexingProgress({
      phase: 'crawling',
      current: 0,
      total: 0,
      message: 'Starting...',
    });

    try {
      const response = (await chrome.runtime.sendMessage({
        type: 'START_INDEXING',
        payload: { url, name },
      })) as { indexId: string };

      return response.indexId;
    } catch (err) {
      setError(String(err));
      setIndexingProgress(null);
      throw err;
    }
  }, []);

  const cancelIndexing = useCallback(() => {
    chrome.runtime.sendMessage({ type: 'CANCEL_INDEXING' });
    setIndexingProgress(null);
  }, []);

  const deleteIndexFn = useCallback(
    async (indexId: string) => {
      try {
        await chrome.runtime.sendMessage({
          type: 'DELETE_INDEX',
          payload: { indexId },
        });
        refresh();
      } catch (err) {
        setError(String(err));
      }
    },
    [refresh],
  );

  return {
    indexes,
    isLoading,
    indexingProgress,
    error,
    refresh,
    startIndexing,
    cancelIndexing,
    deleteIndex: deleteIndexFn,
  };
}
