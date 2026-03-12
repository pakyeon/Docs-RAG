/**
 * IndexedDB-backed key-value store for H2 Parent Context Chunks.
 * Stores raw markdown text mapped by parentId to avoid bloating the Orama vector index.
 */
export class ParentStore {
  private db: IDBDatabase | null = null;
  private readonly dbName: string;
  private readonly storeName = 'parents';

  constructor(indexId: string) {
    this.dbName = `docs_rag_parent_store_${indexId}`;
  }

  /** Initialize the IndexedDB database */
  async initialize(): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, 1);

      request.onerror = () => reject(request.error);
      
      request.onsuccess = () => {
        this.db = request.result;
        resolve();
      };

      request.onupgradeneeded = (event) => {
        const db = request.result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName, { keyPath: 'id' });
        }
      };
    });
  }

  /** Store a parent context chunk */
  async put(id: string, content: string): Promise<void> {
    if (!this.db) throw new Error('ParentStore not initialized');
    
    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(this.storeName, 'readwrite');
      const store = transaction.objectStore(this.storeName);
      const request = store.put({ id, content });
      
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  }

  /** Retrieve a parent context chunk by ID */
  async get(id: string): Promise<string | null> {
    if (!this.db) throw new Error('ParentStore not initialized');
    
    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(this.storeName, 'readonly');
      const store = transaction.objectStore(this.storeName);
      const request = store.get(id);
      
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        if (request.result) {
          resolve(request.result.content);
        } else {
          resolve(null);
        }
      };
    });
  }

  /** Store multiple parent chunks in batch */
  async putBatch(parents: { id: string; content: string }[]): Promise<void> {
    if (!this.db) throw new Error('ParentStore not initialized');
    
    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(this.storeName, 'readwrite');
      const store = transaction.objectStore(this.storeName);
      
      transaction.onerror = () => reject(transaction.error);
      transaction.oncomplete = () => resolve();
      
      for (const parent of parents) {
        store.put(parent);
      }
    });
  }

  /** Delete the entire database (e.g., when removing an index) */
  async deleteDatabase(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    
    return new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(this.dbName);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  }
}

/** Create and initialize a new ParentStore */
export async function createParentStore(indexId: string): Promise<ParentStore> {
  const store = new ParentStore(indexId);
  await store.initialize();
  return store;
}
