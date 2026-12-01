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

/**
 * Generates collision-free IDs using Web Crypto UUID with a safe fallback.
 */
export function generateStableId(prefix = ''): string {
  const uuid =
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}-${uuid}` : uuid;
}

/**
 * Fast multi-token full-text search across History items (source, translation, provider, tags).
 */
export function searchHistoryEntries<T extends PersistentHistoryItem>(
  items: readonly T[],
  query: string
): T[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return [...items];

  return items.filter((item) => {
    const haystack = [
      item.source_text || '',
      item.translated_text || '',
      item.provider || '',
      ...(item.tags || []),
    ]
      .join('\n')
      .toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  });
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

function openVisiglotDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openVisiglotDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readonly');
      const store = tx.objectStore(STORE_KV);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<boolean> {
  const db = await openVisiglotDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readwrite');
      const store = tx.objectStore(STORE_KV);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDelete(key: string): Promise<boolean> {
  const db = await openVisiglotDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function readLegacyLocalStorageArray<T>(keys: string[]): T[] | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  for (const key of keys) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as T[];
    } catch {
      // Ignore corrupt legacy data
    }
  }
  return null;
}

const memoryFallback = new Map<string, unknown>();

/**
 * Loads history from IndexedDB (migrating legacy localStorage seamlessly on first run).
 */
export async function loadPersistentHistory(): Promise<PersistentHistoryItem[]> {
  const fromIdb = await idbGet<PersistentHistoryItem[]>(KEY_HISTORY);
  if (Array.isArray(fromIdb)) {
    return fromIdb.slice(0, MAX_PERSISTENT_HISTORY_ITEMS);
  }

  const fromLegacy = readLegacyLocalStorageArray<PersistentHistoryItem>([
    'visiglot_history',
    'ocr_translator_history',
  ]);
  if (fromLegacy && fromLegacy.length > 0) {
    const trimmed = fromLegacy.slice(0, MAX_PERSISTENT_HISTORY_ITEMS);
    await idbSet(KEY_HISTORY, trimmed);
    return trimmed;
  }

  const mem = memoryFallback.get(KEY_HISTORY);
  return Array.isArray(mem) ? (mem as PersistentHistoryItem[]) : [];
}

let historyFlushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingHistorySnapshot: PersistentHistoryItem[] | null = null;

/**
 * Persists history asynchronously to IndexedDB (debounced to prevent UI jank)
 * and keeps a compact mirror of the newest 200 text-only entries in localStorage for instant first-paint.
 */
export function scheduleSavePersistentHistory(items: readonly PersistentHistoryItem[]): void {
  const capped = items.slice(0, MAX_PERSISTENT_HISTORY_ITEMS);
  memoryFallback.set(KEY_HISTORY, capped);
  pendingHistorySnapshot = capped;

  if (historyFlushTimer) clearTimeout(historyFlushTimer);
  historyFlushTimer = setTimeout(() => {
    const snapshot = pendingHistorySnapshot;
    historyFlushTimer = null;
    if (!snapshot) return;
    void idbSet(KEY_HISTORY, snapshot);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        // Keep lightweight recent mirror (without base64 thumbnails) for instant synchronous boot
        const lightweight = snapshot.slice(0, 200).map((item) => {
          if (!item.thumbnail_base64) return item;
          const rest = { ...item };
          delete rest.thumbnail_base64;
          return rest;
        });
        window.localStorage.setItem('visiglot_history', JSON.stringify(lightweight));
      } catch {
        // Ignore quota errors gracefully
      }
    }
  }, 180);
}

export async function clearPersistentHistory(): Promise<void> {
  if (historyFlushTimer) {
    clearTimeout(historyFlushTimer);
    historyFlushTimer = null;
  }
  pendingHistorySnapshot = null;
  memoryFallback.delete(KEY_HISTORY);
  await idbDelete(KEY_HISTORY);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem('visiglot_history');
      window.localStorage.removeItem('ocr_translator_history');
    } catch {}
  }
}

export async function loadPersistentTmEntries<T>(): Promise<T[] | null> {
  const fromIdb = await idbGet<T[]>(KEY_TM);
  if (Array.isArray(fromIdb)) return fromIdb;

  const fromLegacy = readLegacyLocalStorageArray<T>(['visiglot_translation_memory_v1']);
  if (fromLegacy && fromLegacy.length > 0) {
    await idbSet(KEY_TM, fromLegacy);
    return fromLegacy;
  }

  const mem = memoryFallback.get(KEY_TM);
  return Array.isArray(mem) ? (mem as T[]) : null;
}

let tmFlushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingTmSnapshot: unknown[] | null = null;

export function scheduleSavePersistentTmEntries<T>(entries: readonly T[]): void {
  const copy = [...entries];
  memoryFallback.set(KEY_TM, copy);
  pendingTmSnapshot = copy;

  if (tmFlushTimer) clearTimeout(tmFlushTimer);
  tmFlushTimer = setTimeout(() => {
    const snapshot = pendingTmSnapshot;
    tmFlushTimer = null;
    if (!snapshot) return;
    void idbSet(KEY_TM, snapshot);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem('visiglot_translation_memory_v1', JSON.stringify(snapshot.slice(0, 250)));
      } catch {
        // Ignore localStorage quota errors; IndexedDB holds full store
      }
    }
  }, 220);
}

export async function clearPersistentTmEntries(): Promise<void> {
  if (tmFlushTimer) {
    clearTimeout(tmFlushTimer);
    tmFlushTimer = null;
  }
  pendingTmSnapshot = null;
  memoryFallback.delete(KEY_TM);
  await idbDelete(KEY_TM);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem('visiglot_translation_memory_v1');
    } catch {}
  }
}
