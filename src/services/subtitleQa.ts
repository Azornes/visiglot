import type { GlossaryEntry, SubtitleEntry } from '../types/index.ts';
import { findGlossaryViolations } from '../utils/glossary.ts';
import type { TranslationMemoryCache } from '../utils/translationMemory.ts';
import { formatSubtitleTimestampMs } from './dubbingQualityReview.ts';
import { ASS_TAG_RE, HTML_TAG_RE, stripSubtitleTags } from './subtitleCleanup.ts';

export type SubtitleQaKind =
  | 'untranslated'
  | 'high_cps'
  | 'long_line'
  | 'tag_mismatch'
  | 'batch_artifact'
  | 'timing_overlap'
  | 'timing_duration'
  | 'glossary_mismatch';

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
  minDurationMs?: number;
  maxDurationMs?: number;
  glossaryEntries?: readonly GlossaryEntry[];
  sourceLang?: string;
  targetLang?: string;
  isAssFormat?: boolean;
}

export interface SubtitleQaSummary {
  issues: SubtitleQaIssue[];
  countsByKind: Record<SubtitleQaKind, number>;
  errorCount: number;
  warningCount: number;
  fixableCount: number;
  affectedIndices: Set<number>;
}

const BATCH_PREFIX_RE = /^\s*(?:\d{1,4}\.\s+|\[\d{1,4}\]\s+)/;
const LEADING_ASS_TAGS_RE = /^((?:\{\\[^}]*\})+)/;
const ASS_EXPLICIT_POS_TAG_RE = /\\(?:pos|move|org)\([^)]*\)/gi;
const ASS_ALIGN_TAG_RE = /\\(an[1-9]|a\d{1,2})\b/gi;

function extractAssLayoutSignature(entry: Pick<SubtitleEntry, 'open_style' | 'original_text' | 'translated_text'>): {
  explicitPosTags: string[];
  alignment: string | null;
} {
  const combined = `${entry.open_style || ''}\n${entry.translated_text || ''}\n${entry.original_text || ''}`;
  const blocks = combined.match(ASS_TAG_RE) ?? [];
  const explicitPosTags: string[] = [];
  let alignment: string | null = null;

  for (const block of blocks) {
    const posMatches = block.match(ASS_EXPLICIT_POS_TAG_RE);
    if (posMatches) {
      for (const m of posMatches) explicitPosTags.push(m.toLowerCase());
    }
    const alignMatches = block.match(ASS_ALIGN_TAG_RE);
    if (alignMatches && alignMatches.length > 0) {
      alignment = alignMatches[alignMatches.length - 1].toLowerCase();
    }
  }

  return { explicitPosTags, alignment };
}

/**
 * Returns `true` when an overlap between `prevEntry` and `entry` looks intentional
 * (different ASS screen positioning/tags, different ASS style such as Sign vs Default,
 * or two distinct named speakers talking simultaneously).
 */
export function isIntentionalSubtitleOverlap(
  prevEntry: Pick<SubtitleEntry, 'style_name' | 'speaker' | 'open_style' | 'original_text' | 'translated_text'>,
  entry: Pick<SubtitleEntry, 'style_name' | 'speaker' | 'open_style' | 'original_text' | 'translated_text'>
): boolean {
  const prevStyle = (prevEntry.style_name || '').trim().toLowerCase();
  const currStyle = (entry.style_name || '').trim().toLowerCase();
  if (prevStyle && currStyle && prevStyle !== currStyle) {
    return true;
  }

  const prevSpeaker = (prevEntry.speaker || '').trim().toLowerCase();
  const currSpeaker = (entry.speaker || '').trim().toLowerCase();
  if (prevSpeaker && currSpeaker && prevSpeaker !== currSpeaker) {
    return true;
  }

  const prevLayout = extractAssLayoutSignature(prevEntry);
  const currLayout = extractAssLayoutSignature(entry);

  if (prevLayout.explicitPosTags.length > 0 || currLayout.explicitPosTags.length > 0) {
    if (prevLayout.explicitPosTags.join('|') !== currLayout.explicitPosTags.join('|')) {
      return true;
    }
    // Even if both have explicit coordinates, same position only collides if identical;
    // any differing/paired positioned sign is treated as intentional layout.
    if (prevLayout.explicitPosTags.length > 0 && currLayout.explicitPosTags.length > 0) {
      return prevLayout.explicitPosTags[0] !== currLayout.explicitPosTags[0];
    }
  }

  if (prevLayout.alignment !== currLayout.alignment) {
    return true;
  }

  return false;
}

function findNextCueForCpsGap(
  entries: readonly SubtitleEntry[],
  currentIndex: number
): SubtitleEntry | null {
  const current = entries[currentIndex];
  let idx = currentIndex + 1;
  while (
    idx < entries.length &&
    entries[idx].start_ms < current.end_ms &&
    isIntentionalSubtitleOverlap(current, entries[idx])
  ) {
    idx += 1;
  }
  return idx < entries.length ? entries[idx] : null;
}

export function stripSubtitleFormatting(text: string): string {
  return stripSubtitleTags(text, {
    tagReplacement: '',
    lineBreakReplacement: '\n',
  }).trim();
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

/**
 * Computes a safe extended `end_ms` into the forward gap before `nextEntry` to reduce CPS
 * without overlapping the next cue or exceeding `maxDurationMs`. Returns `null` if no >=50ms extension fits.
 */
export function computeHighCpsExtensionEndMs(
  entry: Pick<SubtitleEntry, 'start_ms' | 'end_ms'>,
  text: string,
  nextEntry: Pick<SubtitleEntry, 'start_ms'> | null,
  options: { maxCps?: number; maxDurationMs?: number; minGapMs?: number } = {}
): number | null {
  const maxCps = options.maxCps && options.maxCps > 0 ? options.maxCps : 22;
  const maxDurationMs = options.maxDurationMs && options.maxDurationMs > 0 ? options.maxDurationMs : 7000;
  const minGapMs = options.minGapMs !== undefined && options.minGapMs >= 0 ? options.minGapMs : 80;

  const plain = stripSubtitleFormatting(text).replace(/\s+/g, ' ').trim();
  if (!plain) return null;

  const currentDurationMs = entry.end_ms - entry.start_ms;
  if (currentDurationMs <= 0) return null;

  const neededDurationMs = Math.ceil((plain.length / maxCps) * 1000);
  if (neededDurationMs <= currentDurationMs) return null;

  const desiredEndMs = entry.start_ms + neededDurationMs;
  const maxByDuration = entry.start_ms + maxDurationMs;
  const maxByNext = nextEntry ? nextEntry.start_ms - minGapMs : maxByDuration;
  const maxSafeEndMs = Math.min(maxByDuration, maxByNext);
  const candidateEndMs = Math.min(desiredEndMs, maxSafeEndMs);

  if (candidateEndMs - entry.end_ms < 50) return null;
  return candidateEndMs;
}

/**
 * Formats a localized human-readable QA description shared between QA panel and table tooltips.
 */
export function describeSubtitleQaIssue(
  issue: SubtitleQaIssue,
  t: { (key: string): string; (key: string, opts: Record<string, string | number>): string }
): string {
  switch (issue.kind) {
    case 'batch_artifact':
      return t('subtitles.qaDescBatch', { prefix: issue.detail || '1.' });
    case 'tag_mismatch':
      return issue.detail
        ? t('subtitles.qaDescTagMissing', { tag: issue.detail })
        : t('subtitles.qaDescTagMismatch');
    case 'high_cps':
      return t('subtitles.qaDescHighCps', {
        cps: issue.metricValue ?? 0,
        limit: issue.limitValue ?? 22,
      });
    case 'long_line':
      return t('subtitles.qaDescLongLine', {
        len: issue.metricValue ?? 0,
        limit: issue.limitValue ?? 42,
      });
    case 'untranslated':
      return t('subtitles.qaDescUntranslated');
    case 'timing_overlap':
      return t('subtitles.qaDescTimingOverlap', { ms: issue.metricValue ?? 0 });
    case 'timing_duration':
      return issue.detail === 'short'
        ? t('subtitles.qaDescDurationShort', {
            ms: issue.metricValue ?? 0,
            limit: issue.limitValue ?? 700,
          })
        : t('subtitles.qaDescDurationLong', {
            ms: issue.metricValue ?? 0,
            limit: issue.limitValue ?? 7000,
          });
    case 'glossary_mismatch':
      return t('subtitles.qaDescGlossaryMismatch', {
        pair: issue.detail || '',
      });
  }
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

/**
 * Losslessly wraps an overlong subtitle line into 2 visually balanced lines
 * without splitting words, while preserving any leading ASS override block (`{\an8}`).
 */
export function smartWrapSubtitleLine(
  text: string,
  maxLineChars = 42,
  isAss = false
): string {
  if (!text.trim()) return text;
  if (getMaxVisualLineLength(text) <= maxLineChars) return text;

  const lineBreak = isAss || /\\N/.test(text) ? '\\N' : '\n';
  const leadingMatch = text.match(LEADING_ASS_TAGS_RE);
  const prefix = leadingMatch ? leadingMatch[1] : '';
  const body = text
    .slice(prefix.length)
    .replace(/\\N|\\n/g, ' ')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (body.length <= maxLineChars) {
    return `${prefix}${body}`;
  }

  const words = body.split(' ');
  if (words.length < 2) {
    return text;
  }

  // Find the split index closest to visual center where both halves are most balanced
  const totalLen = body.length;
  let bestIdx = 1;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 1; i < words.length; i++) {
    const left = words.slice(0, i).join(' ');
    const right = words.slice(i).join(' ');
    const leftPlainLen = left.replace(ASS_TAG_RE, '').replace(HTML_TAG_RE, '').length;
    const rightPlainLen = right.replace(ASS_TAG_RE, '').replace(HTML_TAG_RE, '').length;
    const overflowPenalty =
      Math.max(0, leftPlainLen - maxLineChars) * 5 + Math.max(0, rightPlainLen - maxLineChars) * 5;
    const balanceDiff = Math.abs(leftPlainLen - rightPlainLen);
    const centerBias = Math.abs(leftPlainLen - totalLen / 2) * 0.25;
    const score = overflowPenalty + balanceDiff + centerBias;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  const firstLine = words.slice(0, bestIdx).join(' ');
  const secondLine = words.slice(bestIdx).join(' ');
  return `${prefix}${firstLine}${lineBreak}${secondLine}`;
}

export function analyzeSubtitleQa(
  entries: readonly SubtitleEntry[],
  options: SubtitleQaOptions = {}
): SubtitleQaSummary {
  const maxCps = options.maxCps && options.maxCps > 0 ? options.maxCps : 22;
  const maxLineChars = options.maxLineChars && options.maxLineChars > 0 ? options.maxLineChars : 42;
  const minDurationMs = options.minDurationMs && options.minDurationMs > 0 ? options.minDurationMs : 700;
  const maxDurationMs = options.maxDurationMs && options.maxDurationMs > 0 ? options.maxDurationMs : 7000;

  const issues: SubtitleQaIssue[] = [];
  const countsByKind: Record<SubtitleQaKind, number> = {
    untranslated: 0,
    high_cps: 0,
    long_line: 0,
    tag_mismatch: 0,
    batch_artifact: 0,
    timing_overlap: 0,
    timing_duration: 0,
    glossary_mismatch: 0,
  };
  const affectedIndices = new Set<number>();

  const pushIssue = (issue: SubtitleQaIssue) => {
    issues.push(issue);
    countsByKind[issue.kind] += 1;
    affectedIndices.add(issue.entryIndex);
  };

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const prevEntry = i > 0 ? entries[i - 1] : null;
    const orig = entry.original_text || '';
    const trans = entry.translated_text || '';
    const origTrim = orig.trim();
    const transTrim = trans.trim();

    // 0a. Timing overlap with previous entry (skip intentional ASS positioning/style or multi-speaker overlays)
    if (prevEntry && entry.start_ms < prevEntry.end_ms && !isIntentionalSubtitleOverlap(prevEntry, entry)) {
      const overlapMs = prevEntry.end_ms - entry.start_ms;
      pushIssue({
        id: `${entry.index}:timing_overlap`,
        entryIndex: entry.index,
        kind: 'timing_overlap',
        severity: 'error',
        metricValue: overlapMs,
        limitValue: 0,
        detail: `${overlapMs}ms`,
        fixable: prevEntry.end_ms < entry.end_ms,
      });
    }

    // 0b. Too short or too long display duration
    const durationMs = entry.end_ms - entry.start_ms;
    if (durationMs > 0 && (durationMs < minDurationMs || durationMs > maxDurationMs)) {
      pushIssue({
        id: `${entry.index}:timing_duration`,
        entryIndex: entry.index,
        kind: 'timing_duration',
        severity: 'warning',
        metricValue: durationMs,
        limitValue: durationMs < minDurationMs ? minDurationMs : maxDurationMs,
        detail: durationMs < minDurationMs ? 'short' : 'long',
        fixable: false,
      });
    }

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
    const nextEntry = findNextCueForCpsGap(entries, i);
    const cps = computeSubtitleCps(entry);
    if (cps > maxCps) {
      const canExtendForward =
        computeHighCpsExtensionEndMs(entry, trans, nextEntry, {
          maxCps,
          maxDurationMs,
        }) !== null;
      pushIssue({
        id: `${entry.index}:high_cps`,
        entryIndex: entry.index,
        kind: 'high_cps',
        severity: cps > maxCps * 1.35 ? 'error' : 'warning',
        metricValue: cps,
        limitValue: maxCps,
        fixable: canExtendForward,
      });
    }

    // 4. Visual line length (now auto-fixable via Smart Line Wrap when multi-word)
    const maxLen = getMaxVisualLineLength(trans);
    if (maxLen > maxLineChars) {
      const canWrap = stripSubtitleFormatting(trans).includes(' ');
      pushIssue({
        id: `${entry.index}:long_line`,
        entryIndex: entry.index,
        kind: 'long_line',
        severity: 'warning',
        metricValue: maxLen,
        limitValue: maxLineChars,
        fixable: canWrap,
      });
    }

    // 5. Glossary consistency check
    if (options.glossaryEntries && options.glossaryEntries.length > 0) {
      const violations = findGlossaryViolations(orig, trans, options.glossaryEntries, {
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
      });
      if (violations.length > 0) {
        const first = violations[0];
        pushIssue({
          id: `${entry.index}:glossary_mismatch`,
          entryIndex: entry.index,
          kind: 'glossary_mismatch',
          severity: 'warning',
          detail: `${first.source} → ${first.expectedTarget}`,
          fixable: false,
        });
      }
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
 * - Smart Line Wrap for overlong lines (`long_line`) preserving ASS/SRT formatting
 * - extends cue `end_ms` into forward gap (`high_cps`) without overlapping the next cue
 * - resolves timestamp overlaps (`timing_overlap`) cleanly
 */
export function applySubtitleQaAutoFix(
  entries: readonly SubtitleEntry[],
  issues: readonly SubtitleQaIssue[],
  options: {
    maxLineChars?: number;
    isAssFormat?: boolean;
    maxCps?: number;
    maxDurationMs?: number;
    minGapMs?: number;
  } = {}
): { updatedEntries: SubtitleEntry[]; fixedCount: number } {
  const maxLineChars = options.maxLineChars && options.maxLineChars > 0 ? options.maxLineChars : 42;
  const isAss = Boolean(options.isAssFormat);
  const maxCps = options.maxCps && options.maxCps > 0 ? options.maxCps : 22;
  const maxDurationMs =
    options.maxDurationMs && options.maxDurationMs > 0 ? options.maxDurationMs : 7000;
  const minGapMs = options.minGapMs !== undefined && options.minGapMs >= 0 ? options.minGapMs : 80;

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
  const updatedEntries: SubtitleEntry[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const prev = i > 0 ? updatedEntries[i - 1] : null;
    const next = findNextCueForCpsGap(entries, i);
    const kinds = fixableByEntry.get(entry.index);
    if (!kinds) {
      updatedEntries.push(entry);
      continue;
    }

    let nextText = entry.translated_text;
    let nextStart = entry.start_ms;
    let nextEnd = entry.end_ms;
    let nextStartTime = entry.start_time;
    let nextEndTime = entry.end_time;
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

    if (kinds.has('long_line')) {
      const wrapped = smartWrapSubtitleLine(nextText, maxLineChars, isAss);
      if (wrapped !== nextText) {
        nextText = wrapped;
        changed = true;
        fixedCount += 1;
      }
    }

    if (
      kinds.has('timing_overlap') &&
      prev &&
      nextStart < prev.end_ms &&
      prev.end_ms < nextEnd &&
      !isIntentionalSubtitleOverlap(prev, entry)
    ) {
      nextStart = prev.end_ms;
      nextStartTime = formatSubtitleTimestampMs(nextStart, entry.start_time);
      changed = true;
      fixedCount += 1;
    }

    if (kinds.has('high_cps')) {
      const extendedEnd = computeHighCpsExtensionEndMs(
        { start_ms: nextStart, end_ms: nextEnd },
        nextText,
        next,
        { maxCps, maxDurationMs, minGapMs }
      );
      if (extendedEnd !== null && extendedEnd > nextEnd) {
        nextEnd = extendedEnd;
        nextEndTime = formatSubtitleTimestampMs(nextEnd, entry.end_time);
        changed = true;
        fixedCount += 1;
      }
    }

    if (!changed) {
      updatedEntries.push(entry);
    } else {
      updatedEntries.push({
        ...entry,
        start_ms: nextStart,
        end_ms: nextEnd,
        start_time: nextStartTime,
        end_time: nextEndTime,
        translated_text: nextText,
        is_edited: true,
      });
    }
  }

  return { updatedEntries, fixedCount };
}

/**
 * Shifts subtitle timestamps by `deltaMs` (positive or negative), clamped at `>= 0`
 * while preserving each cue's duration. Optionally limits shift to `selectedIndices`.
 */
export function shiftSubtitleTimings(
  entries: readonly SubtitleEntry[],
  deltaMs: number,
  selectedIndices?: readonly number[]
): { updatedEntries: SubtitleEntry[]; shiftedCount: number } {
  if (!Number.isFinite(deltaMs) || deltaMs === 0) {
    return { updatedEntries: [...entries], shiftedCount: 0 };
  }
  const targetSet =
    selectedIndices && selectedIndices.length > 0 ? new Set(selectedIndices) : null;

  let shiftedCount = 0;
  const updatedEntries = entries.map((entry) => {
    if (targetSet && !targetSet.has(entry.index)) return entry;
    const duration = Math.max(0, entry.end_ms - entry.start_ms);
    const nextStart = Math.max(0, Math.round(entry.start_ms + deltaMs));
    const nextEnd = nextStart + duration;
    shiftedCount += 1;
    return {
      ...entry,
      start_ms: nextStart,
      end_ms: nextEnd,
      start_time: formatSubtitleTimestampMs(nextStart, entry.start_time),
      end_time: formatSubtitleTimestampMs(nextEnd, entry.end_time),
    };
  });

  return { updatedEntries, shiftedCount };
}

export interface GlossaryCandidate {
  term: string;
  count: number;
  sampleLineIndex: number;
}

const COMMON_SENTENCE_STARTERS = new Set([
  'the', 'this', 'that', 'these', 'those', 'what', 'when', 'where', 'why', 'how',
  'who', 'you', 'your', 'they', 'them', 'their', 'we', 'our', 'she', 'her', 'his',
  'him', 'not', 'but', 'and', 'for', 'with', 'from', 'have', 'has', 'had', 'will',
  'would', 'could', 'should', 'please', 'thank', 'thanks', 'sorry', 'hello', 'wait',
  'stop', 'look', 'listen', 'come', 'back', 'just', 'only', 'even', 'still', 'here',
  'there', 'now', 'then', 'well', 'yes', 'no', 'okay', 'right', 'good', 'great',
]);

/**
 * Scans subtitle source lines for recurring proper nouns / multi-word capitalized names
 * (or recurring 2-4 char CJK terms) not yet present in the user's glossary.
 */
export function discoverGlossaryCandidates(
  entries: readonly SubtitleEntry[],
  existingGlossary: readonly GlossaryEntry[] = [],
  minOccurrences = 2
): GlossaryCandidate[] {
  const existingSet = new Set(existingGlossary.map((g) => g.source.trim().toLowerCase()));
  const counts = new Map<string, { display: string; count: number; sampleLineIndex: number }>();

  const recordTerm = (raw: string, lineIndex: number) => {
    const clean = raw.trim();
    if (clean.length < 2) return;
    const key = clean.toLowerCase();
    if (existingSet.has(key) || COMMON_SENTENCE_STARTERS.has(key)) return;
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { display: clean, count: 1, sampleLineIndex: lineIndex });
    }
  };

  for (const entry of entries) {
    const plain = stripSubtitleFormatting(entry.original_text || '');
    if (!plain) continue;

    // 1. Multi-word Title Case names (e.g. "Soul Core", "Crimson Sect", "Elder Wang")
    const multiWordMatches = plain.match(/\b[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,}){1,2}\b/g);
    if (multiWordMatches) {
      for (const m of multiWordMatches) recordTerm(m, entry.index);
    }

    // 2. Mid-sentence capitalized proper nouns (not immediately after sentence start/punctuation)
    const midSentenceRe = /(?<=[\w,;:]\s+)([A-Z][a-z]{2,})\b/g;
    let match: RegExpExecArray | null;
    while ((match = midSentenceRe.exec(plain)) !== null) {
      recordTerm(match[1], entry.index);
    }
  }

  return Array.from(counts.values())
    .filter((item) => item.count >= minOccurrences)
    .sort((a, b) => b.count - a.count || b.display.length - a.display.length)
    .slice(0, 20)
    .map((item) => ({
      term: item.display,
      count: item.count,
      sampleLineIndex: item.sampleLineIndex,
    }));
}

/**
 * Pre-fills untranslated subtitle rows from the shared Translation Memory cache
 * (saving API calls on recurring openings, titles, and catchphrases across episodes).
 */
export function applyTranslationMemoryToSubtitles(
  entries: readonly SubtitleEntry[],
  tm: Pick<TranslationMemoryCache, 'lookup'>,
  options: {
    sourceLang: string;
    targetLang: string;
    provider: string;
    glossaryFingerprint: string;
    fuzzyThreshold?: number;
  }
): { updatedEntries: SubtitleEntry[]; filledCount: number } {
  let filledCount = 0;
  const updatedEntries = entries.map((entry) => {
    if (entry.translated_text && entry.translated_text.trim()) return entry;
    const orig = entry.original_text?.trim();
    if (!orig) return entry;

    const hit = tm.lookup({
      text: orig,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      provider: options.provider,
      glossaryFingerprint: options.glossaryFingerprint,
      fuzzyThreshold: options.fuzzyThreshold ?? 0.96,
    });
    if (!hit) return entry;

    filledCount += 1;
    return {
      ...entry,
      translated_text: hit.entry.translatedText,
      is_translated: true,
    };
  });

  return { updatedEntries, filledCount };
}
