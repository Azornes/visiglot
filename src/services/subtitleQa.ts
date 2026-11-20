import type { SubtitleEntry } from '../types/index.ts';

export type SubtitleQaKind =
  | 'untranslated'
  | 'high_cps'
  | 'long_line'
  | 'tag_mismatch'
  | 'batch_artifact';

export type SubtitleQaSeverity = 'error' | 'warning';

export interface SubtitleQaIssue {
  id: string;
  entryIndex: number;
  kind: SubtitleQaKind;
  severity: SubtitleQaSeverity;
  metricValue?: number;
  limitValue?: number;
  detail?: string;
  fixable: boolean;
}

export interface SubtitleQaOptions {
  maxCps?: number;
  maxLineChars?: number;
}

export interface SubtitleQaSummary {
  issues: SubtitleQaIssue[];
  countsByKind: Record<SubtitleQaKind, number>;
  errorCount: number;
  warningCount: number;
  fixableCount: number;
  affectedIndices: Set<number>;
}

const ASS_TAG_RE = /\{\\[^}]*\}/g;
const HTML_TAG_RE = /<\/?(?:i|b|u|s|font(?:\s+[^>]*)?)>/gi;
const BATCH_PREFIX_RE = /^\s*(?:\d{1,4}\.\s+|\[\d{1,4}\]\s+)/;
const LEADING_ASS_TAGS_RE = /^((?:\{\\[^}]*\})+)/;

export function stripSubtitleFormatting(text: string): string {
  return text
    .replace(ASS_TAG_RE, '')
    .replace(HTML_TAG_RE, '')
    .replace(/\\N|\\n/g, '\n')
    .trim();
}

export function extractInlineTags(text: string): {
  assTags: string[];
  htmlTags: string[];
  unbalancedBraces: boolean;
} {
  const assTags = text.match(ASS_TAG_RE) ?? [];
  const htmlTags = (text.match(HTML_TAG_RE) ?? []).map((tag) => tag.toLowerCase());
  const openBraces = (text.match(/\{/g) ?? []).length;
  const closeBraces = (text.match(/\}/g) ?? []).length;
  return {
    assTags,
    htmlTags,
    unbalancedBraces: openBraces !== closeBraces,
  };
}

export function computeSubtitleCps(entry: SubtitleEntry): number {
  const durationMs = entry.end_ms - entry.start_ms;
  if (durationMs <= 0) return 0;
  const plain = stripSubtitleFormatting(entry.translated_text).replace(/\s+/g, ' ').trim();
  if (!plain) return 0;
  return Number((plain.length / (durationMs / 1000)).toFixed(1));
}

export function getMaxVisualLineLength(text: string): number {
  const visualLines = text
    .replace(/\\N|\\n/g, '\n')
    .split(/\r?\n/)
    .map((line) => line.replace(ASS_TAG_RE, '').replace(HTML_TAG_RE, '').trim());
  let maxLen = 0;
  for (const line of visualLines) {
    if (line.length > maxLen) maxLen = line.length;
  }
  return maxLen;
}

export function analyzeSubtitleQa(
  entries: readonly SubtitleEntry[],
  options: SubtitleQaOptions = {}
): SubtitleQaSummary {
  const maxCps = options.maxCps && options.maxCps > 0 ? options.maxCps : 22;
  const maxLineChars = options.maxLineChars && options.maxLineChars > 0 ? options.maxLineChars : 42;

  const issues: SubtitleQaIssue[] = [];
  const countsByKind: Record<SubtitleQaKind, number> = {
    untranslated: 0,
    high_cps: 0,
    long_line: 0,
    tag_mismatch: 0,
    batch_artifact: 0,
  };
  const affectedIndices = new Set<number>();

  const pushIssue = (issue: SubtitleQaIssue) => {
    issues.push(issue);
    countsByKind[issue.kind] += 1;
    affectedIndices.add(issue.entryIndex);
  };

  for (const entry of entries) {
    const orig = entry.original_text || '';
    const trans = entry.translated_text || '';
    const origTrim = orig.trim();
    const transTrim = trans.trim();

    if (!origTrim) continue;

    if (!transTrim) {
      pushIssue({
        id: `${entry.index}:untranslated`,
        entryIndex: entry.index,
        kind: 'untranslated',
        severity: 'warning',
        fixable: false,
      });
      continue;
    }

    // 1. Batch numbering artifact (e.g. "1. Tekst" or "[1] Tekst" when original had none)
    if (BATCH_PREFIX_RE.test(trans) && !BATCH_PREFIX_RE.test(orig)) {
      const prefix = trans.match(BATCH_PREFIX_RE)?.[0]?.trim() || '';
      pushIssue({
        id: `${entry.index}:batch_artifact`,
        entryIndex: entry.index,
        kind: 'batch_artifact',
        severity: 'error',
        detail: prefix,
        fixable: true,
      });
    }

    // 2. ASS / HTML tag integrity
    const origTags = extractInlineTags(orig);
    const transTags = extractInlineTags(trans);
    const missingLeadingAss =
      LEADING_ASS_TAGS_RE.test(origTrim) && !LEADING_ASS_TAGS_RE.test(transTrim);
    const lostAssTag = origTags.assTags.length > transTags.assTags.length;
    const lostHtmlTag = origTags.htmlTags.length !== transTags.htmlTags.length;

    if (transTags.unbalancedBraces || lostAssTag || lostHtmlTag) {
      pushIssue({
        id: `${entry.index}:tag_mismatch`,
        entryIndex: entry.index,
        kind: 'tag_mismatch',
        severity: 'error',
        detail: missingLeadingAss
          ? origTrim.match(LEADING_ASS_TAGS_RE)?.[1]
          : transTags.unbalancedBraces
            ? '{ / }'
            : undefined,
        fixable: missingLeadingAss,
      });
    }

    // 3. Reading speed (CPS)
    const cps = computeSubtitleCps(entry);
    if (cps > maxCps) {
      pushIssue({
        id: `${entry.index}:high_cps`,
        entryIndex: entry.index,
        kind: 'high_cps',
        severity: cps > maxCps * 1.35 ? 'error' : 'warning',
        metricValue: cps,
        limitValue: maxCps,
        fixable: false,
      });
    }

    // 4. Visual line length
    const maxLen = getMaxVisualLineLength(trans);
    if (maxLen > maxLineChars) {
      pushIssue({
        id: `${entry.index}:long_line`,
        entryIndex: entry.index,
        kind: 'long_line',
        severity: 'warning',
        metricValue: maxLen,
        limitValue: maxLineChars,
        fixable: false,
      });
    }
  }

  let errorCount = 0;
  let warningCount = 0;
  let fixableCount = 0;
  for (const issue of issues) {
    if (issue.severity === 'error') errorCount += 1;
    else warningCount += 1;
    if (issue.fixable) fixableCount += 1;
  }

  return {
    issues,
    countsByKind,
    errorCount,
    warningCount,
    fixableCount,
    affectedIndices,
  };
}

/**
 * Applies deterministic, lossless auto-fixes for fixable QA issues:
 * - removes stray LLM batch numbering prefixes (e.g. "1. ", "[2] ")
 * - restores missing leading ASS override blocks (e.g. "{\an8}") from original text
 */
export function applySubtitleQaAutoFix(
  entries: readonly SubtitleEntry[],
  issues: readonly SubtitleQaIssue[]
): { updatedEntries: SubtitleEntry[]; fixedCount: number } {
  const fixableByEntry = new Map<number, Set<SubtitleQaKind>>();
  for (const issue of issues) {
    if (!issue.fixable) continue;
    let kinds = fixableByEntry.get(issue.entryIndex);
    if (!kinds) {
      kinds = new Set<SubtitleQaKind>();
      fixableByEntry.set(issue.entryIndex, kinds);
    }
    kinds.add(issue.kind);
  }

  if (fixableByEntry.size === 0) {
    return { updatedEntries: [...entries], fixedCount: 0 };
  }

  let fixedCount = 0;
  const updatedEntries = entries.map((entry) => {
    const kinds = fixableByEntry.get(entry.index);
    if (!kinds) return entry;

    let nextText = entry.translated_text;
    let changed = false;

    if (kinds.has('batch_artifact') && BATCH_PREFIX_RE.test(nextText) && !BATCH_PREFIX_RE.test(entry.original_text)) {
      nextText = nextText.replace(BATCH_PREFIX_RE, '');
      changed = true;
      fixedCount += 1;
    }

    if (kinds.has('tag_mismatch')) {
      const leadingMatch = entry.original_text.trim().match(LEADING_ASS_TAGS_RE);
      if (leadingMatch && !LEADING_ASS_TAGS_RE.test(nextText.trim())) {
        nextText = `${leadingMatch[1]}${nextText.trimStart()}`;
        changed = true;
        fixedCount += 1;
      }
    }

    if (!changed) return entry;
    return {
      ...entry,
      translated_text: nextText,
      is_edited: true,
    };
  });

  return { updatedEntries, fixedCount };
}
