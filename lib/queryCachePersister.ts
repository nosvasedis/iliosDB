import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client';
import { isInspectionModeActive } from './inspectionMode';

/**
 * Keeps the React Query cache between visits in IndexedDB.
 *
 * It used to live in localStorage. The catalogue alone is larger than most browsers allow there, so
 * the save failed silently, and where it did fit it froze the page while it was rewritten every second.
 */
const DB_NAME = 'IliosERP_Query_Cache';
const STORE = 'cache';
const RECORD_KEY = 'client';
const LEGACY_LOCAL_STORAGE_KEY = 'ilios-react-query-cache';
const SAVE_DELAY_MS = 5000;

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function runOnStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openCacheDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let latest: PersistedClient | null = null;

function cancelPendingSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  latest = null;
}

/** Deletes the saved cache, including the copy older versions left in localStorage. */
export async function clearPersistedQueryCache(): Promise<void> {
  cancelPendingSave();
  if (typeof localStorage !== 'undefined') localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
  if (typeof indexedDB === 'undefined') return;
  await runOnStore('readwrite', (store) => store.delete(RECORD_KEY));
}

export const queryCachePersister: Persister = {
  persistClient: (client) => {
    if (isInspectionModeActive() || typeof indexedDB === 'undefined') return;
    latest = client;
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      const snapshot = latest;
      cancelPendingSave();
      if (!snapshot || isInspectionModeActive()) return;
      runOnStore('readwrite', (store) => store.put(snapshot, RECORD_KEY))
        .catch((error) => console.warn('The saved screen data could not be updated:', error));
    }, SAVE_DELAY_MS);
  },
  restoreClient: async () => {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
    if (typeof indexedDB === 'undefined') return undefined;
    if (isInspectionModeActive()) {
      await clearPersistedQueryCache();
      return undefined;
    }
    return runOnStore<PersistedClient | undefined>('readonly', (store) => store.get(RECORD_KEY));
  },
  removeClient: clearPersistedQueryCache,
};
