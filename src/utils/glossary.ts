import type { GlossaryEntry } from '../types/index.ts';

export interface GlossaryMatchOptions {
  sourceLang?: string;
  targetLang?: string;
}

export interface GlossaryApplyResult {
  text: string;
  appliedCount: number;
  matchedIds: string[];
}

function normalizeLangTag(lang?: string): string {
  if (!lang) return '';
  const trimmed = lang.trim().toLowerCase();
  if (!trimmed || trimmed === 'auto' || trimmed === 'any' || trimmed === '*') {
    return '';
  }
  const map: Record<string, string> = {
    english: 'en',
    polish: 'pl',
    polski: 'pl',
    german: 'de',
    deutsch: 'de',
    arabic: 'ar',
    japanese: 'ja',
    chinese: 'zh',
    korean: 'ko',
    french: 'fr',
    spanish: 'es',
    russian: 'ru',
    ukrainian: 'uk',
    italian: 'it',
    portuguese: 'pt',
  };
  return map[trimmed] || trimmed.split(/[-_]/)[0];
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Returns only enabled, valid glossary entries matching the requested language pair.
 * Longer literal source terms are prioritized first so multi-word names match before substrings.
 */
export function filterActiveGlossaryEntries(
  entries: readonly GlossaryEntry[] | undefined,
  options: GlossaryMatchOptions = {}
): GlossaryEntry[] {
  if (!entries || entries.length === 0) return [];
  const reqSource = normalizeLangTag(options.sourceLang);
  const reqTarget = normalizeLangTag(options.targetLang);

  return entries
    .filter((entry) => {
      if (!entry.enabled) return false;
      if (!entry.source.trim() || !entry.target.trim()) return false;
      const entrySrc = normalizeLangTag(entry.source_lang);
      const entryTgt = normalizeLangTag(entry.target_lang);
      if (entrySrc && reqSource && entrySrc !== reqSource) return false;
      if (entryTgt && reqTarget && entryTgt !== reqTarget) return false;
      return true;
    })
    .sort((a, b) => {
      const aRegex = a.is_regex ? 1 : 0;
      const bRegex = b.is_regex ? 1 : 0;
      if (aRegex !== bRegex) return aRegex - bRegex;
      return b.source.length - a.source.length;
    });
}

/**
 * Builds a concise terminology block suitable for injecting into LLM system prompts
 * or subtitle translation instructions.
 */
export function buildGlossaryPromptInstruction(
  entries: readonly GlossaryEntry[] | undefined,
  options: GlossaryMatchOptions = {},
  sourceTextForFiltering?: string
): string {
  const active = filterActiveGlossaryEntries(entries, options);
  if (active.length === 0) return '';

  const relevant = sourceTextForFiltering
    ? active.filter((entry) => {
        if (entry.is_regex) {
          try {
            const flags = entry.case_sensitive ? '' : 'i';
            return new RegExp(entry.source, flags).test(sourceTextForFiltering);
          } catch {
            return false;
          }
        }
        const hay = entry.case_sensitive
          ? sourceTextForFiltering
          : sourceTextForFiltering.toLowerCase();
        const needle = entry.case_sensitive ? entry.source : entry.source.toLowerCase();
        return hay.includes(needle);
      })
    : active;

  if (relevant.length === 0) return '';

  const lines = relevant.map((e) => {
    const note = e.notes?.trim() ? ` (${e.notes.trim()})` : '';
    return `- "${e.source}" => "${e.target}"${note}`;
  });

  return `Use the following glossary terminology consistently:\n${lines.join('\n')}`;
}

/**
 * Applies glossary entries as deterministic post-processing to translated text
 * (replaces untranslated source terms or regex patterns with their target equivalents).
 * Already-replaced spans are shielded with private-use tokens to prevent cascading substitutions.
 */
export function applyGlossaryPostProcess(
  text: string,
  entries: readonly GlossaryEntry[] | undefined,
  options: GlossaryMatchOptions = {}
): GlossaryApplyResult {
  if (!text) return { text, appliedCount: 0, matchedIds: [] };
  const active = filterActiveGlossaryEntries(entries, options);
  if (active.length === 0) return { text, appliedCount: 0, matchedIds: [] };

  let result = text;
  let appliedCount = 0;
  const matchedIds: string[] = [];
  const placeholders: string[] = [];

  for (const entry of active) {
    try {
      const flags = entry.case_sensitive ? 'g' : 'gi';
      const pattern = entry.is_regex
        ? new RegExp(entry.source, flags)
        : new RegExp(
            /^[A-Za-z0-9_]+$/.test(entry.source.trim())
              ? `\\b${escapeRegExp(entry.source.trim())}\\b`
              : escapeRegExp(entry.source.trim()),
            flags
          );

      let entryMatched = false;
      result = result.replace(pattern, (...args: unknown[]) => {
        entryMatched = true;
        appliedCount += 1;
        const resolved = entry.is_regex
          ? String(args[0]).replace(new RegExp(entry.source, entry.case_sensitive ? '' : 'i'), entry.target)
          : entry.target;
        const token = `\uE000GLOSS_${placeholders.length}\uE001`;
        placeholders.push(resolved);
        return token;
      });
      if (entryMatched) {
        matchedIds.push(entry.id);
      }
    } catch {
      // Ignore malformed user regexes safely without breaking translation flow.
    }
  }

  for (let i = 0; i < placeholders.length; i++) {
    result = result.replace(`\uE000GLOSS_${i}\uE001`, placeholders[i]);
  }

  return { text: result, appliedCount, matchedIds };
}

/**
 * Parses CSV/TSV lines ("source,target" or "source\ttarget") into GlossaryEntry items.
 */
export function parseGlossaryTextImport(raw: string): GlossaryEntry[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  const entries: GlossaryEntry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const separator = line.includes('\t') ? '\t' : line.includes('=>') ? '=>' : ',';
    const parts = line.split(separator).map((p) => p.trim().replace(/^"|"$/g, ''));
    if (parts.length < 2 || !parts[0] || !parts[1]) continue;
    if (
      i === 0 &&
      parts[0].toLowerCase() === 'source' &&
      parts[1].toLowerCase() === 'target'
    ) {
      continue;
    }
    entries.push({
      id: `gloss-${Date.now()}-${i}`,
      source: parts[0],
      target: parts[1],
      source_lang: parts[2] || '',
      target_lang: parts[3] || '',
      case_sensitive: false,
      is_regex: false,
      enabled: true,
      notes: parts[4] || '',
    });
  }
  return entries;
}

/**
 * Formats glossary entries as portable TSV for quick copy or export.
 */
export function formatGlossaryAsTsv(entries: readonly GlossaryEntry[]): string {
  const header = 'source\ttarget\tsource_lang\ttarget_lang\tnotes';
  const rows = entries.map((e) =>
    [e.source, e.target, e.source_lang || '', e.target_lang || '', e.notes || '']
      .map((cell) => cell.replace(/[\t\r\n]+/g, ' ').trim())
      .join('\t')
  );
  return [header, ...rows].join('\n');
}

/**
 * Sanitizes untrusted glossary entries (e.g., from JSON backup import).
 */
export function sanitizeGlossaryEntries(raw: unknown): GlossaryEntry[] {
  if (!Array.isArray(raw)) return [];
  const valid: GlossaryEntry[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const source = typeof obj.source === 'string' ? obj.source.trim() : '';
    const target = typeof obj.target === 'string' ? obj.target.trim() : '';
    if (!source || !target) continue;
    valid.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `gloss-import-${i}`,
      source,
      target,
      source_lang: typeof obj.source_lang === 'string' ? obj.source_lang.trim() : '',
      target_lang: typeof obj.target_lang === 'string' ? obj.target_lang.trim() : '',
      case_sensitive: Boolean(obj.case_sensitive),
      is_regex: Boolean(obj.is_regex),
      enabled: obj.enabled === undefined ? true : Boolean(obj.enabled),
      notes: typeof obj.notes === 'string' ? obj.notes.trim() : '',
    });
  }
  return valid;
}

export interface QuickGlossaryDraft {
  source: string;
  target: string;
  source_lang?: string;
  target_lang?: string;
  case_sensitive?: boolean;
  is_regex?: boolean;
  notes?: string;
}

export interface UpsertGlossaryResult {
  entries: GlossaryEntry[];
  entry: GlossaryEntry;
  updated: boolean;
}

/**
 * Adds a new glossary term or updates an existing entry matching the same
 * source phrase (case-insensitively) and normalized language pair.
 */
export function upsertGlossaryEntry(
  entries: readonly GlossaryEntry[] | undefined,
  draft: QuickGlossaryDraft
): UpsertGlossaryResult | null {
  const source = draft.source.trim();
  const target = draft.target.trim();
  if (!source || !target) return null;

  const sourceLang = normalizeLangTag(draft.source_lang);
  const targetLang = normalizeLangTag(draft.target_lang);
  const notes = (draft.notes ?? '').trim();
  const list = entries ? [...entries] : [];

  const matchIdx = list.findIndex((item) => {
    const sameSource = item.source.trim().toLowerCase() === source.toLowerCase();
    if (!sameSource) return false;
    return (
      normalizeLangTag(item.source_lang) === sourceLang &&
      normalizeLangTag(item.target_lang) === targetLang
    );
  });

  if (matchIdx >= 0) {
    const existing = list[matchIdx];
    const updatedEntry: GlossaryEntry = {
      ...existing,
      source,
      target,
      source_lang: sourceLang,
      target_lang: targetLang,
      case_sensitive: draft.case_sensitive ?? existing.case_sensitive ?? false,
      is_regex: draft.is_regex ?? existing.is_regex ?? false,
      enabled: true,
      notes: notes || existing.notes || '',
    };
    list[matchIdx] = updatedEntry;
    return { entries: list, entry: updatedEntry, updated: true };
  }

  const newEntry: GlossaryEntry = {
    id: `gloss-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source,
    target,
    source_lang: sourceLang,
    target_lang: targetLang,
    case_sensitive: Boolean(draft.case_sensitive),
    is_regex: Boolean(draft.is_regex),
    enabled: true,
    notes,
  };

  return {
    entries: [newEntry, ...list],
    entry: newEntry,
    updated: false,
  };
}

