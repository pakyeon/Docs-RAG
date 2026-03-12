/**
 * IndexedDB Persistence for Orama Indexes
 * Serializes/deserializes Orama databases to IndexedDB for offline use.
 */
import type { DocsIndex } from '@/types';

const DB_NAME = 'docs_rag_db';
const DB_VERSION = 1;
const STORE_INDEXES = 'indexes';       // DocsIndex metadata
const STORE_ORAMA = 'orama_data';      // Serialized Orama data

/**
 * Open the IndexedDB database, creating stores if needed.
 */
function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_INDEXES)) {
        db.createObjectStore(STORE_INDEXES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ORAMA)) {
        db.createObjectStore(STORE_ORAMA, { keyPath: 'indexId' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// ─── Index Metadata CRUD ─────────────────────────

/** Save or update a DocsIndex metadata record */
export async function saveIndexMeta(index: DocsIndex): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_INDEXES, 'readwrite');
    tx.objectStore(STORE_INDEXES).put(index);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Get all DocsIndex metadata records */
export async function getAllIndexMeta(): Promise<DocsIndex[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_INDEXES, 'readonly');
    const request = tx.objectStore(STORE_INDEXES).getAll();
    request.onsuccess = () => resolve(request.result as DocsIndex[]);
    request.onerror = () => reject(request.error);
  });
}

/** Get a single DocsIndex by ID */
export async function getIndexMeta(indexId: string): Promise<DocsIndex | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_INDEXES, 'readonly');
    const request = tx.objectStore(STORE_INDEXES).get(indexId);
    request.onsuccess = () => resolve(request.result as DocsIndex | undefined);
    request.onerror = () => reject(request.error);
  });
}

/** Delete a DocsIndex and its associated Orama data */
export async function deleteIndex(indexId: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_INDEXES, STORE_ORAMA], 'readwrite');
    tx.objectStore(STORE_INDEXES).delete(indexId);
    tx.objectStore(STORE_ORAMA).delete(indexId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ─── Orama Data Persistence ─────────────────────

/** Save serialized Orama data to IndexedDB */
export async function saveOramaData(
  indexId: string,
  data: unknown,
): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ORAMA, 'readwrite');
    tx.objectStore(STORE_ORAMA).put({ indexId, data, savedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Load serialized Orama data from IndexedDB */
export async function loadOramaData(
  indexId: string,
): Promise<unknown | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ORAMA, 'readonly');
    const request = tx.objectStore(STORE_ORAMA).get(indexId);
    request.onsuccess = () => {
      const result = request.result as { data: unknown } | undefined;
      resolve(result?.data ?? null);
    };
    request.onerror = () => reject(request.error);
  });
}

/** Get approximate storage usage in bytes */
export async function getStorageUsage(): Promise<{
  usage: number;
  quota: number;
  indexCount: number;
}> {
  const indexes = await getAllIndexMeta();
  let usage = 0;
  let quota = 0;

  if ('storage' in navigator && 'estimate' in navigator.storage) {
    const estimate = await navigator.storage.estimate();
    usage = estimate.usage || 0;
    quota = estimate.quota || 0;
  }

  return {
    usage,
    quota,
    indexCount: indexes.length,
  };
}

/** Clear all data (for reset) */
export async function clearAllData(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_INDEXES, STORE_ORAMA], 'readwrite');
    tx.objectStore(STORE_INDEXES).clear();
    tx.objectStore(STORE_ORAMA).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
