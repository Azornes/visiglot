/**
 * Persistent IndexedDB Storage Engine for Visiglot History & Translation Memory.
 * - Eliminates synchronous localStorage JSON.stringify stalls and 500-entry caps
 * - Supports 5,000+ history records (with optional compressed OCR thumbnails) and 10,000+ TM entries
 * - Transparently migrates legacy localStorage data on first hydration
 * - Gracefully degrades to in-memory/localStorage when IndexedDB is unavailable (e.g. Node tests).
 */

import type { HistoryItem } from '../types/index.ts';

export type PersistentHistoryItem = HistoryItem & {
  thumbnail_base64?: string;
};

const DB_NAME = 'visiglot_persistent_db_v1';
const DB_VERSION = 1;
const STORE_KV = 'kv_blobs';
const KEY_HISTORY = 'history_items';
const KEY_TM = 'translation_memory_entries';

export const MAX_PERSISTENT_HISTORY_ITEMS = 5000;

let fallbackIdCounter = 0;

/**
 * Generates collision-free IDs using Web Crypto UUID with CSPRNG and monotonic fallbacks.
 */
export function generateStableId(prefix = ''): string {
  const webCrypto = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  let uuid: string;
  if (webCrypto && typeof webCrypto.randomUUID === 'function') {
    uuid = webCrypto.randomUUID();
  } else if (webCrypto && typeof webCrypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    webCrypto.getRandomValues(bytes);
    uuid = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } else {
    fallbackIdCounter += 1;
    uuid = `${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}`;
  }
  return prefix ? `${prefix}-${uuid}` : uuid;
}

/**
 * Multi-token full-text substring matcher used across persistent collections.
 */
export function filterBySearchTokens<T>(
  items: readonly T[],
  query: string,
  getHaystack: (item: T) => string
): T[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return [...items];

  return items.filter((item) => {
    const haystack = getHaystack(item).toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  });
}

/**
 * Fast multi-token full-text search across History items (source, translation, provider, tags).
 */
export function searchHistoryEntries<T extends PersistentHistoryItem>(
  items: readonly T[],
  query: string
): T[] {
  return filterBySearchTokens(items, query, (item) =>
    [
      item.source_text || '',
      item.translated_text || '',
      item.provider || '',
      ...(item.tags || []),
    ].join('\n')
  );
}

/**
 * Downscales an OCR screenshot base64 payload into a lightweight JPEG data URL thumbnail (~8-15 KB)
 * suitable for History cards and Anki exports. Returns undefined outside browser canvas contexts.
 */
export async function createCompressedThumbnailDataUrl(
  imageBase64: string | null | undefined,
  maxWidth = 220,
  quality = 0.72
): Promise<string | undefined> {
  if (!imageBase64 || typeof document === 'undefined' || typeof Image === 'undefined') {
    return undefined;
  }
  const src = imageBase64.startsWith('data:')
    ? imageBase64
    : `data:image/png;base64,${imageBase64}`;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(undefined);
      }
    };
    img.onerror = () => resolve(undefined);
    img.src = src;
  });
}

export function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openIdbDatabase(dbName: string, version: number, storeName: string): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(dbName, version);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(
  dbName: string,
  version: number,
  storeName: string,
  key: string
): Promise<T | null> {
  const db = await openIdbDatabase(dbName, version, storeName);
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(
  dbName: string,
  version: number,
  storeName: string,
  key: string,
  value: T
): Promise<boolean> {
  const db = await openIdbDatabase(dbName, version, storeName);
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDelete(
  dbName: string,
  version: number,
  storeName: string,
  key: string
): Promise<boolean> {
  const db = await openIdbDatabase(dbName, version, storeName);
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function readLegacyLocalStorageArray<T>(keys: readonly string[]): T[] | null {
  for (const key of keys) {
    const parsed = readLocalStorageJson<unknown>(key);
    if (Array.isArray(parsed)) return parsed as T[];
  }
  return null;
}

export interface PersistentCollectionOptions<T> {
  dbName?: string;
  dbVersion?: number;
  storeName?: string;
  idbKey: string;
  legacyLsKeys?: readonly string[];
  mirrorLsKey?: string;
  mirrorLimit?: number;
  maxItems?: number;
  debounceMs?: number;
  toMirrorItem?: (item: T) => unknown;
}

export interface PersistentCollectionHandle<T> {
  load: () => Promise<T[] | null>;
  scheduleSave: (items: readonly T[]) => void;
  clear: () => Promise<void>;
}

/**
 * Creates a resilient IndexedDB-backed collection with legacy localStorage migration,
 * compact localStorage mirroring for instant boot, in-memory fallback, and debounced writes.
 */
export function createPersistentCollection<T>(
  options: PersistentCollectionOptions<T>
): PersistentCollectionHandle<T> {
  const {
    dbName = DB_NAME,
    dbVersion = DB_VERSION,
    storeName = STORE_KV,
    idbKey,
    legacyLsKeys = [],
    mirrorLsKey,
    mirrorLimit = 200,
    maxItems,
    debounceMs = 180,
    toMirrorItem,
  } = options;

  const memoryFallback = new Map<string, T[]>();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingSnapshot: T[] | null = null;

  const capItems = (items: readonly T[]): T[] =>
    maxItems !== undefined ? items.slice(0, maxItems) : [...items];

  const load = async (): Promise<T[] | null> => {
    const fromIdb = await idbGet<T[]>(dbName, dbVersion, storeName, idbKey);
    if (Array.isArray(fromIdb)) {
      return capItems(fromIdb);
    }

    if (legacyLsKeys.length > 0) {
      const fromLegacy = readLegacyLocalStorageArray<T>(legacyLsKeys);
      if (fromLegacy && fromLegacy.length > 0) {
        const trimmed = capItems(fromLegacy);
        await idbSet(dbName, dbVersion, storeName, idbKey, trimmed);
        return trimmed;
      }
    }

    const mem = memoryFallback.get(idbKey);
    return Array.isArray(mem) ? mem : null;
  };

  const scheduleSave = (items: readonly T[]): void => {
    const snapshot = capItems(items);
    memoryFallback.set(idbKey, snapshot);
    pendingSnapshot = snapshot;

    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      const next = pendingSnapshot;
      flushTimer = null;
      if (!next) return;
      void idbSet(dbName, dbVersion, storeName, idbKey, next);
      if (mirrorLsKey) {
        const slice = next.slice(0, mirrorLimit);
        const payload = toMirrorItem ? slice.map(toMirrorItem) : slice;
        writeLocalStorageJson(mirrorLsKey, payload);
      }
    }, debounceMs);
  };

  const clear = async (): Promise<void> => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    pendingSnapshot = null;
    memoryFallback.delete(idbKey);
    await idbDelete(dbName, dbVersion, storeName, idbKey);
    for (const key of new Set([...(mirrorLsKey ? [mirrorLsKey] : []), ...legacyLsKeys])) {
      writeLocalStorageString(key, null);
    }
  };

  return { load, scheduleSave, clear };
}

const historyCollection = createPersistentCollection<PersistentHistoryItem>({
  idbKey: KEY_HISTORY,
  legacyLsKeys: ['visiglot_history', 'ocr_translator_history'],
  mirrorLsKey: 'visiglot_history',
  mirrorLimit: 200,
  maxItems: MAX_PERSISTENT_HISTORY_ITEMS,
  debounceMs: 180,
  toMirrorItem: (item) => {
    if (!item.thumbnail_base64) return item;
    const rest = { ...item };
    delete rest.thumbnail_base64;
    return rest;
  },
});

const tmCollection = createPersistentCollection<unknown>({
  idbKey: KEY_TM,
  legacyLsKeys: ['visiglot_translation_memory_v1'],
  mirrorLsKey: 'visiglot_translation_memory_v1',
  mirrorLimit: 250,
  debounceMs: 220,
});

/**
 * Loads history from IndexedDB (migrating legacy localStorage seamlessly on first run).
 */
export async function loadPersistentHistory(): Promise<PersistentHistoryItem[]> {
  return (await historyCollection.load()) ?? [];
}

/**
 * Persists history asynchronously to IndexedDB (debounced to prevent UI jank)
 * and keeps a compact mirror of the newest 200 text-only entries in localStorage for instant first-paint.
 */
export function scheduleSavePersistentHistory(items: readonly PersistentHistoryItem[]): void {
  historyCollection.scheduleSave(items);
}

export async function clearPersistentHistory(): Promise<void> {
  await historyCollection.clear();
}

export async function loadPersistentTmEntries<T>(): Promise<T[] | null> {
  return (await tmCollection.load()) as T[] | null;
}

export function scheduleSavePersistentTmEntries<T>(entries: readonly T[]): void {
  tmCollection.scheduleSave(entries as readonly unknown[]);
}

export async function clearPersistentTmEntries(): Promise<void> {
  await tmCollection.clear();
}

export type BooleanStorageEncoding = 'binary' | 'boolean';

function getLocalStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    // Access to localStorage may throw in restricted contexts
  }
  return null;
}

export function readLocalStorageString(key: string): string | null {
  const storage = getLocalStorage();
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocalStorageString(key: string, value: string | null): boolean {
  const storage = getLocalStorage();
  if (!storage) return false;
  try {
    if (value === null) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, value);
    }
    return true;
  } catch {
    return false;
  }
}

export function readLocalStorageBoolean(
  key: string,
  defaultValue: boolean,
  encoding: BooleanStorageEncoding = 'binary'
): boolean {
  const raw = readLocalStorageString(key);
  if (raw === null) return defaultValue;
  return encoding === 'boolean' ? raw === 'true' : raw === '1';
}

export function writeLocalStorageBoolean(
  key: string,
  value: boolean,
  encoding: BooleanStorageEncoding = 'binary'
): boolean {
  const encoded = encoding === 'boolean' ? String(value) : value ? '1' : '0';
  return writeLocalStorageString(key, encoded);
}

export function readLocalStorageJson<T = unknown>(key: string): T | null {
  const raw = readLocalStorageString(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeLocalStorageJson(key: string, value: unknown): boolean {
  try {
    return writeLocalStorageString(key, JSON.stringify(value));
  } catch {
    return false;
  }
}
