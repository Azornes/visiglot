import type { GlossaryEntry } from '../types/index.ts';
import { computeFnv1aFingerprint } from './dubbingSettings.ts';
import {
  clearPersistentTmEntries,
  loadPersistentTmEntries,
  scheduleSavePersistentTmEntries,
} from './persistentStore.ts';

export interface TranslationMemoryEntry {
  key: string;
  contextKey: string;
  sourceText: string;
  normalizedSource: string;
  translatedText: string;
  provider: string;
  sourceLang: string;
  targetLang: string;
  hits: number;
  updatedAt: number;
}

export interface TranslationMemoryLookupParams {
  text: string;
  sourceLang: string;
  targetLang: string;
  provider: string;
  glossaryFingerprint: string;
  fuzzyThreshold?: number;
}

export interface TranslationMemoryHit {
  entry: TranslationMemoryEntry;
  matchType: 'exact' | 'fuzzy';
  similarityPct: number;
}

export interface TranslationMemoryStats {
  entryCount: number;
  totalHits: number;
  maxEntries: number;
}

const STORAGE_KEY = 'visiglot_translation_memory_v1';
const ENABLED_KEY = 'visiglot_tm_enabled_v1';
const DEFAULT_MAX_ENTRIES = 5000;
const DEFAULT_FUZZY_THRESHOLD = 0.9;

export const NO_GLOSSARY_FINGERPRINT = 'no-gloss';

export function normalizeTmText(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildTmContextKey(
  sourceLang: string,
  targetLang: string,
  provider: string,
  glossaryFingerprint: string = NO_GLOSSARY_FINGERPRINT
): string {
  const fp = glossaryFingerprint.trim() || NO_GLOSSARY_FINGERPRINT;
  return `${sourceLang.trim().toLowerCase()}|${targetLang.trim().toLowerCase()}|${provider.trim().toLowerCase()}|${fp}`;
}

export function buildTmEntryKey(contextKey: string, normalizedSource: string): string {
  return `${contextKey}::${normalizedSource}`;
}

export function createTranslationMemoryEntry(params: {
  sourceText: string;
  translatedText: string;
  sourceLang: string;
  targetLang: string;
  provider: string;
  glossaryFingerprint?: string;
  updatedAt?: number;
  hits?: number;
}): TranslationMemoryEntry | null {
  const normalizedSource = normalizeTmText(params.sourceText);
  const translatedText = params.translatedText.trim();
  if (!normalizedSource || !translatedText) return null;

  const contextKey = buildTmContextKey(
    params.sourceLang,
    params.targetLang,
    params.provider,
    params.glossaryFingerprint ?? NO_GLOSSARY_FINGERPRINT
  );
  const key = buildTmEntryKey(contextKey, normalizedSource);

  return {
    key,
    contextKey,
    sourceText: params.sourceText.trim(),
    normalizedSource,
    translatedText,
    provider: params.provider,
    sourceLang: params.sourceLang,
    targetLang: params.targetLang,
    hits: params.hits ?? 0,
    updatedAt: params.updatedAt ?? Date.now(),
  };
}

export function computeGlossaryFingerprint(
  enabled: boolean | undefined,
  entries: readonly GlossaryEntry[] | undefined
): string {
  if (!enabled || !entries || entries.length === 0) return NO_GLOSSARY_FINGERPRINT;
  const active = entries
    .filter((e) => e.enabled && e.source.trim() && e.target.trim())
    .map((e) => `${e.source.trim()}=>${e.target.trim()}:${e.case_sensitive ? 1 : 0}:${e.is_regex ? 1 : 0}`)
    .sort()
    .join('|');
  if (!active) return NO_GLOSSARY_FINGERPRINT;
  return `g${entries.length}-${computeFnv1aFingerprint(active)}`;
}

/**
 * Character bigram Sørensen–Dice coefficient in [0, 1] — works across Latin, CJK, Cyrillic, Arabic.
 */
export function computeTextSimilarity(a: string, b: string): number {
  const na = normalizeTmText(a);
  const nb = normalizeTmText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.length < 2 || nb.length < 2) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < na.length - 1; i++) {
    const bg = na.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < nb.length - 1; i++) {
    const bg = nb.slice(i, i + 2);
    const count = bigramsA.get(bg) || 0;
    if (count > 0) {
      intersection += 1;
      bigramsA.set(bg, count - 1);
    }
  }

  return (2 * intersection) / (na.length - 1 + (nb.length - 1));
}

export function isValidTranslationMemoryEntry(item: unknown): item is TranslationMemoryEntry {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const obj = item as Record<string, unknown>;
  return (
    typeof obj.key === 'string' &&
    typeof obj.contextKey === 'string' &&
    typeof obj.sourceText === 'string' &&
    typeof obj.normalizedSource === 'string' &&
    typeof obj.translatedText === 'string'
  );
}

export class TranslationMemoryCache {
  private entries: TranslationMemoryEntry[] = [];
  private maxEntries: number;
  private persistToStorage: boolean;
  private idbHydrated = false;

  constructor(options: { maxEntries?: number; persistToStorage?: boolean } = {}) {
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.persistToStorage = options.persistToStorage ?? true;
    if (this.persistToStorage) {
      this.hydrateSyncFallback();
      void this.hydrateFromPersistentStore();
    }
  }

  private filterValid(parsed: unknown): TranslationMemoryEntry[] {
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidTranslationMemoryEntry).slice(0, this.maxEntries);
  }

  private hydrateSyncFallback(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      this.entries = this.filterValid(JSON.parse(raw));
    } catch {
      this.entries = [];
    }
  }

  async hydrateFromPersistentStore(): Promise<number> {
    if (!this.persistToStorage || this.idbHydrated) return this.entries.length;
    this.idbHydrated = true;
    try {
      const loaded = await loadPersistentTmEntries<TranslationMemoryEntry>();
      if (loaded && loaded.length > 0) {
        const valid = this.filterValid(loaded);
        // Merge without clobbering any newer in-memory entries created before async hydration finished
        const seen = new Set(this.entries.map((e) => e.key));
        const merged = [...this.entries];
        for (const entry of valid) {
          if (!seen.has(entry.key)) {
            seen.add(entry.key);
            merged.push(entry);
          }
        }
        this.entries = merged.slice(0, this.maxEntries);
      }
    } catch {
      // Keep sync-hydrated entries
    }
    return this.entries.length;
  }

  private persist(): void {
    if (!this.persistToStorage) return;
    scheduleSavePersistentTmEntries(this.entries);
  }

  lookup(params: TranslationMemoryLookupParams): TranslationMemoryHit | null {
    const normalized = normalizeTmText(params.text);
    if (!normalized) return null;

    const contextKey = buildTmContextKey(
      params.sourceLang,
      params.targetLang,
      params.provider,
      params.glossaryFingerprint
    );
    const exactKey = buildTmEntryKey(contextKey, normalized);

    const exactIdx = this.entries.findIndex((e) => e.key === exactKey);
    if (exactIdx >= 0) {
      const entry = this.entries[exactIdx];
      const updated: TranslationMemoryEntry = {
        ...entry,
        hits: entry.hits + 1,
        updatedAt: Date.now(),
      };
      this.entries.splice(exactIdx, 1);
      this.entries.unshift(updated);
      this.persist();
      return { entry: updated, matchType: 'exact', similarityPct: 100 };
    }

    const threshold = params.fuzzyThreshold ?? DEFAULT_FUZZY_THRESHOLD;
    // Skip fuzzy search on very short strings (e.g. 1-5 chars) to prevent false positives
    if (normalized.length < 6) return null;

    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < this.entries.length; i++) {
      const candidate = this.entries[i];
      if (candidate.contextKey !== contextKey) continue;
      const lenRatio =
        Math.min(candidate.normalizedSource.length, normalized.length) /
        Math.max(candidate.normalizedSource.length, normalized.length);
      if (lenRatio < threshold * 0.85) continue;

      const score = computeTextSimilarity(normalized, candidate.normalizedSource);
      if (score >= threshold && score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      const entry = this.entries[bestIdx];
      const updated: TranslationMemoryEntry = {
        ...entry,
        hits: entry.hits + 1,
        updatedAt: Date.now(),
      };
      this.entries.splice(bestIdx, 1);
      this.entries.unshift(updated);
      this.persist();
      return {
        entry: updated,
        matchType: 'fuzzy',
        similarityPct: Math.round(bestScore * 100),
      };
    }

    return null;
  }

  record(params: {
    text: string;
    translatedText: string;
    sourceLang: string;
    targetLang: string;
    provider: string;
    glossaryFingerprint: string;
  }): void {
    const draft = createTranslationMemoryEntry({
      sourceText: params.text,
      translatedText: params.translatedText,
      sourceLang: params.sourceLang,
      targetLang: params.targetLang,
      provider: params.provider,
      glossaryFingerprint: params.glossaryFingerprint,
    });
    if (!draft) return;

    const existingIdx = this.entries.findIndex((e) => e.key === draft.key);
    const prevHits = existingIdx >= 0 ? this.entries[existingIdx].hits : 0;

    if (existingIdx >= 0) {
      this.entries.splice(existingIdx, 1);
    }

    this.entries.unshift({
      ...draft,
      hits: prevHits,
    });

    if (this.entries.length > this.maxEntries) {
      this.entries.length = this.maxEntries;
    }
    this.persist();
  }

  clear(): void {
    this.entries = [];
    if (this.persistToStorage) {
      void clearPersistentTmEntries();
    }
  }

  exportEntries(): TranslationMemoryEntry[] {
    return [...this.entries];
  }

  importEntries(incoming: readonly TranslationMemoryEntry[]): number {
    const valid = this.filterValid(incoming);
    if (valid.length === 0) return 0;
    const seen = new Set(this.entries.map((e) => e.key));
    let added = 0;
    for (const item of valid) {
      if (!seen.has(item.key)) {
        seen.add(item.key);
        this.entries.push(item);
        added += 1;
      }
    }
    if (this.entries.length > this.maxEntries) {
      this.entries.length = this.maxEntries;
    }
    this.persist();
    return added;
  }

  deleteEntry(key: string): boolean {
    const idx = this.entries.findIndex((e) => e.key === key);
    if (idx < 0) return false;
    this.entries.splice(idx, 1);
    this.persist();
    return true;
  }

  updateEntryTranslation(key: string, nextTranslatedText: string): boolean {
    const trimmed = nextTranslatedText.trim();
    if (!trimmed) return false;
    const idx = this.entries.findIndex((e) => e.key === key);
    if (idx < 0) return false;
    this.entries[idx] = {
      ...this.entries[idx],
      translatedText: trimmed,
      updatedAt: Date.now(),
    };
    this.persist();
    return true;
  }

  getStats(): TranslationMemoryStats {
    const totalHits = this.entries.reduce((acc, item) => acc + item.hits, 0);
    return {
      entryCount: this.entries.length,
      totalHits,
      maxEntries: this.maxEntries,
    };
  }
}

export const translationMemory = new TranslationMemoryCache();

export function loadTranslationMemoryEnabled(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    const raw = window.localStorage.getItem(ENABLED_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function saveTranslationMemoryEnabled(enabled: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}
