import type { AppSettings, GlossaryEntry } from '../types/index.ts';
import { normalizeOptionalLanguageCode } from './languages.ts';
import { generateStableId } from './persistentStore.ts';
import { escapeCsvCell, escapeRegExp } from './textFormat.ts';

export interface GlossaryMatchOptions {
  sourceLang?: string;
  targetLang?: string;
}

export interface GlossaryApplyResult {
  text: string;
  appliedCount: number;
  matchedIds: string[];
}

function buildGlossaryEntryRegExp(entry: GlossaryEntry): RegExp {
  const flags = entry.case_sensitive ? 'g' : 'gi';
  if (entry.is_regex) {
    return new RegExp(entry.source, flags);
  }
  const trimmed = entry.source.trim();
  const body = /^[A-Za-z0-9_]+$/.test(trimmed) ? `\\b${escapeRegExp(trimmed)}\\b` : escapeRegExp(trimmed);
  return new RegExp(body, flags);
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
  const reqSource = normalizeOptionalLanguageCode(options.sourceLang);
  const reqTarget = normalizeOptionalLanguageCode(options.targetLang);

  return entries
    .filter((entry) => {
      if (!entry.enabled) return false;
      if (!entry.source.trim() || !entry.target.trim()) return false;
      const entrySrc = normalizeOptionalLanguageCode(entry.source_lang);
      const entryTgt = normalizeOptionalLanguageCode(entry.target_lang);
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
      const pattern = buildGlossaryEntryRegExp(entry);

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

export interface GlossaryPreProcessResult {
  shieldedText: string;
  tokenMap: Array<{ token: string; target: string; entryId: string }>;
  appliedCount: number;
}

/**
 * Shields glossary source terms with opaque ASCII placeholders (`[[VG0]]`) BEFORE sending text
 * to non-LLM machine translators (GoogleFree, DeepL, Opus-MT) so proper nouns aren't mangled.
 * Call `restoreGlossaryPlaceholders` on the translated output afterwards.
 */
export function applyGlossaryPreProcess(
  sourceText: string,
  entries: readonly GlossaryEntry[] | undefined,
  options: GlossaryMatchOptions = {}
): GlossaryPreProcessResult {
  if (!sourceText) return { shieldedText: sourceText, tokenMap: [], appliedCount: 0 };
  const active = filterActiveGlossaryEntries(entries, options);
  if (active.length === 0) return { shieldedText: sourceText, tokenMap: [], appliedCount: 0 };

  let shielded = sourceText;
  const tokenMap: Array<{ token: string; target: string; entryId: string }> = [];

  for (const entry of active) {
    try {
      const pattern = buildGlossaryEntryRegExp(entry);

      shielded = shielded.replace(pattern, (matched: string) => {
        const resolvedTarget = entry.is_regex
          ? matched.replace(new RegExp(entry.source, entry.case_sensitive ? '' : 'i'), entry.target)
          : entry.target;
        const token = `[[VG${tokenMap.length}]]`;
        tokenMap.push({ token, target: resolvedTarget, entryId: entry.id });
        return token;
      });
    } catch {
      // Ignore malformed user regexes safely
    }
  }

  return { shieldedText: shielded, tokenMap, appliedCount: tokenMap.length };
}

/**
 * Restores `[[VGn]]` placeholders produced by `applyGlossaryPreProcess` back into exact target terms,
 * tolerating minor whitespace injected by machine translators (e.g. `[[ VG 0 ]]`).
 */
export function restoreGlossaryPlaceholders(
  translatedText: string,
  tokenMap: readonly { token: string; target: string }[]
): string {
  if (!translatedText || tokenMap.length === 0) return translatedText;
  let result = translatedText;
  for (let i = 0; i < tokenMap.length; i++) {
    const { target } = tokenMap[i];
    const tolerantRe = new RegExp(`\\[\\s*\\[\\s*VG\\s*${i}\\s*\\]\\s*\\]`, 'gi');
    result = result.replace(tolerantRe, () => target);
  }
  return result;
}

export interface GlossaryViolation {
  entryId: string;
  source: string;
  expectedTarget: string;
}

/**
 * Detects glossary consistency violations where `sourceText` contains a glossary term
 * but `translatedText` does not include its expected target equivalent.
 */
export function findGlossaryViolations(
  sourceText: string,
  translatedText: string,
  entries: readonly GlossaryEntry[] | undefined,
  options: GlossaryMatchOptions = {}
): GlossaryViolation[] {
  if (!sourceText.trim() || !translatedText.trim()) return [];
  const active = filterActiveGlossaryEntries(entries, options);
  if (active.length === 0) return [];

  const violations: GlossaryViolation[] = [];
  // Mask longer matched spans as we scan (active is already sorted longest-first)
  // so multi-word entries like "Spirit Qi" don't falsely trigger shorter substrings like "Qi".
  let remainingSource = sourceText;
  for (const entry of active) {
    if (entry.is_regex) continue; // Regex transformations are non-trivial to reverse-check
    try {
      const srcPattern = buildGlossaryEntryRegExp(entry);
      if (!srcPattern.test(remainingSource)) continue;

      // Consume matched spans in remainingSource
      srcPattern.lastIndex = 0;
      remainingSource = remainingSource.replace(srcPattern, '\uE002');

      const targetNeedle = entry.target.trim();
      const hasTarget = entry.case_sensitive
        ? translatedText.includes(targetNeedle)
        : translatedText.toLowerCase().includes(targetNeedle.toLowerCase());
      if (!hasTarget) {
        violations.push({
          entryId: entry.id,
          source: entry.source.trim(),
          expectedTarget: targetNeedle,
        });
      }
    } catch {
      // Ignore malformed patterns
    }
  }
  return violations;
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
    const entry = createGlossaryEntry({
      source: parts[0],
      target: parts[1],
      source_lang: parts[2] || '',
      target_lang: parts[3] || '',
      notes: parts[4] || '',
      normalizeLanguages: false,
    });
    if (entry) {
      entries.push(entry);
    }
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
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const entry = createGlossaryEntry({
      id: typeof obj.id === 'string' ? obj.id : undefined,
      idPrefix: 'gloss-import',
      source: typeof obj.source === 'string' ? obj.source : '',
      target: typeof obj.target === 'string' ? obj.target : '',
      source_lang: typeof obj.source_lang === 'string' ? obj.source_lang : '',
      target_lang: typeof obj.target_lang === 'string' ? obj.target_lang : '',
      case_sensitive: Boolean(obj.case_sensitive),
      is_regex: Boolean(obj.is_regex),
      enabled: obj.enabled === undefined ? true : Boolean(obj.enabled),
      notes: typeof obj.notes === 'string' ? obj.notes : '',
      normalizeLanguages: false,
    });
    if (entry) {
      valid.push(entry);
    }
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

export interface CreateGlossaryEntryOptions extends QuickGlossaryDraft {
  id?: string;
  idPrefix?: string;
  enabled?: boolean;
  normalizeLanguages?: boolean;
  omitEmptyNotes?: boolean;
}

/**
 * Normalizes a glossary draft into a full GlossaryEntry with a collision-free stable ID.
 */
export function createGlossaryEntry(options: CreateGlossaryEntryOptions): GlossaryEntry | null {
  const source = options.source.trim();
  const target = options.target.trim();
  if (!source || !target) return null;

  const normalizeLang = options.normalizeLanguages ?? true;
  const sourceLang = normalizeLang
    ? normalizeOptionalLanguageCode(options.source_lang)
    : (options.source_lang ?? '').trim();
  const targetLang = normalizeLang
    ? normalizeOptionalLanguageCode(options.target_lang)
    : (options.target_lang ?? '').trim();
  const notesTrimmed = (options.notes ?? '').trim();

  return {
    id: options.id?.trim() || generateStableId(options.idPrefix ?? 'gloss'),
    source,
    target,
    source_lang: sourceLang,
    target_lang: targetLang,
    case_sensitive: Boolean(options.case_sensitive),
    is_regex: Boolean(options.is_regex),
    enabled: options.enabled ?? true,
    notes: options.omitEmptyNotes ? notesTrimmed || undefined : notesTrimmed,
  };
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

  const sourceLang = normalizeOptionalLanguageCode(draft.source_lang);
  const targetLang = normalizeOptionalLanguageCode(draft.target_lang);
  const notes = (draft.notes ?? '').trim();
  const list = entries ? [...entries] : [];

  const matchIdx = list.findIndex((item) => {
    const sameSource = item.source.trim().toLowerCase() === source.toLowerCase();
    if (!sameSource) return false;
    return (
      normalizeOptionalLanguageCode(item.source_lang) === sourceLang &&
      normalizeOptionalLanguageCode(item.target_lang) === targetLang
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

  const newEntry = createGlossaryEntry(draft);
  if (!newEntry) return null;

  return {
    entries: [newEntry, ...list],
    entry: newEntry,
    updated: false,
  };
}

export interface ApplyGlossarySettingsResult extends UpsertGlossaryResult {
  settings: AppSettings;
}

/**
 * Upserts a quick glossary draft into AppSettings and ensures glossary_enabled is true.
 */
export function applyGlossaryUpsertToSettings(
  settings: AppSettings,
  draft: QuickGlossaryDraft
): ApplyGlossarySettingsResult | null {
  const result = upsertGlossaryEntry(settings.translation.glossary_entries, draft);
  if (!result) return null;
  return {
    ...result,
    settings: {
      ...settings,
      translation: {
        ...settings.translation,
        glossary_enabled: true,
        glossary_entries: result.entries,
      },
    },
  };
}

export type GlossaryImportFormat = 'json' | 'csv' | 'tsv' | 'text';
export type GlossaryMergeMode = 'overwrite' | 'skip';

export interface GlossaryAutoImportResult {
  format: GlossaryImportFormat;
  entries: GlossaryEntry[];
  error?: string;
}

export interface GlossaryImportPreview {
  totalIncoming: number;
  newCount: number;
  updatedCount: number;
  identicalCount: number;
  entries: GlossaryEntry[];
}

/**
 * Formats glossary entries as RFC 4180 CSV with full metadata columns.
 */
export function formatGlossaryAsCsv(entries: readonly GlossaryEntry[]): string {
  const header = 'source,target,source_lang,target_lang,case_sensitive,is_regex,enabled,notes';
  const rows = entries.map((e) =>
    [
      e.source,
      e.target,
      e.source_lang || '',
      e.target_lang || '',
      e.case_sensitive ? 'true' : 'false',
      e.is_regex ? 'true' : 'false',
      e.enabled ? 'true' : 'false',
      e.notes || '',
    ]
      .map((cell) => escapeCsvCell(cell))
      .join(',')
  );
  return [header, ...rows].join('\n');
}

/**
 * Formats glossary entries as pretty-printed versioned JSON.
 */
export function formatGlossaryAsJson(entries: readonly GlossaryEntry[]): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      entries: entries.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        source_lang: e.source_lang || '',
        target_lang: e.target_lang || '',
        case_sensitive: Boolean(e.case_sensitive),
        is_regex: Boolean(e.is_regex),
        enabled: e.enabled !== false,
        notes: e.notes || '',
      })),
    },
    null,
    2
  );
}

/**
 * Parses an RFC 4180 CSV string (supporting quoted fields, escaped quotes, and embedded commas/newlines).
 */
function parseCsvRows(raw: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          currentCell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell);
      currentCell = '';
    } else if (ch === '\r') {
      if (raw[i + 1] === '\n') i += 1;
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }
  return rows;
}

function parseBoolCell(raw: string | undefined, defaultValue: boolean): boolean {
  if (!raw || !raw.trim()) return defaultValue;
  const v = raw.trim().toLowerCase();
  if (v === 'true' || v === '1' || v === 'yes') return true;
  if (v === 'false' || v === '0' || v === 'no') return false;
  return defaultValue;
}

/**
 * Parses RFC 4180 CSV glossary text into GlossaryEntry items.
 */
export function parseGlossaryCsv(raw: string): GlossaryEntry[] {
  const rows = parseCsvRows(raw).filter(
    (cells) => cells.some((c) => c.trim().length > 0) && !cells[0]?.trim().startsWith('#')
  );
  if (rows.length === 0) return [];

  const first = rows[0].map((c) => c.trim().toLowerCase());
  const hasHeader = first[0] === 'source' && first[1] === 'target';
  const startRow = hasHeader ? 1 : 0;
  const colIndex = (names: readonly string[]): number =>
    hasHeader ? first.findIndex((h) => names.includes(h)) : -1;

  const sourceIdx = hasHeader ? colIndex(['source']) : 0;
  const targetIdx = hasHeader ? colIndex(['target']) : 1;
  const sourceLangIdx = hasHeader ? colIndex(['source_lang', 'sourcelang', 'src_lang']) : 2;
  const targetLangIdx = hasHeader ? colIndex(['target_lang', 'targetlang', 'tgt_lang']) : 3;
  const caseSensitiveIdx = hasHeader ? colIndex(['case_sensitive', 'casesensitive']) : -1;
  const isRegexIdx = hasHeader ? colIndex(['is_regex', 'isregex', 'regex']) : -1;
  const enabledIdx = hasHeader ? colIndex(['enabled']) : -1;
  const notesIdx = hasHeader ? colIndex(['notes', 'note']) : 4;

  const cellAt = (cells: string[], idx: number): string => (idx >= 0 ? cells[idx] || '' : '');

  const entries: GlossaryEntry[] = [];
  for (let i = startRow; i < rows.length; i++) {
    const cells = rows[i].map((c) => c.trim());
    const source = cellAt(cells, sourceIdx);
    const target = cellAt(cells, targetIdx);
    if (!source || !target) continue;

    const entry = createGlossaryEntry({
      idPrefix: 'gloss-csv',
      source,
      target,
      source_lang: cellAt(cells, sourceLangIdx),
      target_lang: cellAt(cells, targetLangIdx),
      case_sensitive: caseSensitiveIdx >= 0 ? parseBoolCell(cellAt(cells, caseSensitiveIdx), false) : false,
      is_regex: isRegexIdx >= 0 ? parseBoolCell(cellAt(cells, isRegexIdx), false) : false,
      enabled: enabledIdx >= 0 ? parseBoolCell(cellAt(cells, enabledIdx), true) : true,
      notes: cellAt(cells, notesIdx),
      normalizeLanguages: false,
    });
    if (entry) {
      entries.push(entry);
    }
  }
  return entries;
}

/**
 * Auto-detects JSON, RFC 4180 CSV, TSV, or "source => target" text and parses into GlossaryEntry[].
 */
export function parseGlossaryAutoImport(raw: string): GlossaryAutoImportResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { format: 'text', entries: [] };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { entries?: unknown }).entries)
        ? (parsed as { entries: unknown[] }).entries
        : null;
      if (!list) {
        return { format: 'json', entries: [], error: 'invalid_json_shape' };
      }
      return { format: 'json', entries: sanitizeGlossaryEntries(list) };
    } catch {
      return { format: 'json', entries: [], error: 'invalid_json' };
    }
  }

  const firstNonEmpty =
    trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 0 && !l.startsWith('#')) || '';

  if (firstNonEmpty.includes('\t')) {
    return { format: 'tsv', entries: parseGlossaryTextImport(trimmed) };
  }
  if (firstNonEmpty.includes('=>')) {
    return { format: 'text', entries: parseGlossaryTextImport(trimmed) };
  }
  if (firstNonEmpty.includes(',')) {
    return { format: 'csv', entries: parseGlossaryCsv(trimmed) };
  }
  return { format: 'text', entries: parseGlossaryTextImport(trimmed) };
}

function makeGlossaryDedupKey(entry: Pick<GlossaryEntry, 'source' | 'source_lang' | 'target_lang'>): string {
  return [
    entry.source.trim().toLowerCase(),
    normalizeOptionalLanguageCode(entry.source_lang),
    normalizeOptionalLanguageCode(entry.target_lang),
  ].join('\u0001');
}

/**
 * Compares incoming entries against existing glossary entries to preview new, updated, and identical counts.
 */
export function previewGlossaryImport(
  existing: readonly GlossaryEntry[],
  incoming: readonly GlossaryEntry[]
): GlossaryImportPreview {
  const existingMap = new Map<string, GlossaryEntry>();
  for (const item of existing) {
    existingMap.set(makeGlossaryDedupKey(item), item);
  }

  const seenIncoming = new Map<string, GlossaryEntry>();
  for (const item of incoming) {
    if (!item.source.trim() || !item.target.trim()) continue;
    seenIncoming.set(makeGlossaryDedupKey(item), item);
  }

  let newCount = 0;
  let updatedCount = 0;
  let identicalCount = 0;
  const dedupedIncoming: GlossaryEntry[] = [];

  for (const [key, item] of seenIncoming.entries()) {
    dedupedIncoming.push(item);
    const match = existingMap.get(key);
    if (!match) {
      newCount += 1;
    } else if (
      match.target.trim() === item.target.trim() &&
      Boolean(match.case_sensitive) === Boolean(item.case_sensitive) &&
      Boolean(match.is_regex) === Boolean(item.is_regex) &&
      (match.notes || '').trim() === (item.notes || '').trim()
    ) {
      identicalCount += 1;
    } else {
      updatedCount += 1;
    }
  }

  return {
    totalIncoming: dedupedIncoming.length,
    newCount,
    updatedCount,
    identicalCount,
    entries: dedupedIncoming,
  };
}

/**
 * Merges incoming glossary entries into existing ones using either 'overwrite' or 'skip' for duplicates.
 */
export function mergeGlossaryImport(
  existing: readonly GlossaryEntry[],
  incoming: readonly GlossaryEntry[],
  mode: GlossaryMergeMode = 'overwrite'
): GlossaryEntry[] {
  const result = [...existing];
  const indexByKey = new Map<string, number>();
  result.forEach((item, idx) => {
    indexByKey.set(makeGlossaryDedupKey(item), idx);
  });

  const additions: GlossaryEntry[] = [];
  for (const item of incoming) {
    const source = item.source.trim();
    const target = item.target.trim();
    if (!source || !target) continue;

    const key = makeGlossaryDedupKey(item);
    const existingIdx = indexByKey.get(key);

    if (existingIdx !== undefined) {
      if (mode === 'overwrite') {
        const prev = result[existingIdx];
        result[existingIdx] = {
          ...prev,
          source,
          target,
          source_lang: item.source_lang ?? prev.source_lang,
          target_lang: item.target_lang ?? prev.target_lang,
          case_sensitive: item.case_sensitive ?? prev.case_sensitive,
          is_regex: item.is_regex ?? prev.is_regex,
          enabled: item.enabled !== false,
          notes: item.notes?.trim() ? item.notes.trim() : prev.notes,
        };
      }
      continue;
    }

    const fresh: GlossaryEntry = {
      ...item,
      id: item.id || `gloss-imp-${Date.now()}-${additions.length}`,
      source,
      target,
    };
    indexByKey.set(key, -1);
    additions.push(fresh);
  }

  return [...additions, ...result];
}


