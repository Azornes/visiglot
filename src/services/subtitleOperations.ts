import type { SubtitleEntry, SubtitleTrackInfo, QueueItem } from '../types';
import subtitlePrompts from '../../subtitle_prompts.json' with { type: 'json' };
import { normalizeLanguageCode, SUPPORTED_APP_LANGUAGES } from '../utils/languages.ts';
import { formatSubtitleTimestampMs } from './dubbingQualityReview.ts';

export type ShiftDirection = 'up' | 'down';

/**
 * Shifts translated_text for a specific set of 1-based subtitle indices.
 * When direction is 'up', index N moves to N-1 (cannot shift if any index <= 1).
 * When direction is 'down', index N moves to N+1 (cannot shift if any index >= entries.length).
 */
export function shiftTranslationsByIndices(
  entries: SubtitleEntry[],
  indices: number[],
  direction: ShiftDirection
): { updatedEntries: SubtitleEntry[]; newIndices: number[]; changed: boolean } {
  if (entries.length === 0 || indices.length === 0) {
    return { updatedEntries: entries, newIndices: indices, changed: false };
  }

  const updated = entries.map((e) => ({ ...e }));

  if (direction === 'up') {
    const sorted = [...indices].sort((a, b) => a - b);
    if (sorted[0] <= 1) {
      return { updatedEntries: entries, newIndices: indices, changed: false };
    }

    for (let i = 0; i < sorted.length; i++) {
      const currIdx = sorted[i] - 1; // 0-based
      const targetIdx = currIdx - 1;
      updated[targetIdx].translated_text = updated[currIdx].translated_text;
      updated[targetIdx].is_translated = Boolean(updated[currIdx].translated_text);
      updated[targetIdx].is_edited = true;
      updated[currIdx].translated_text = '';
      updated[currIdx].is_translated = false;
      updated[currIdx].is_edited = true;
    }

    return {
      updatedEntries: updated,
      newIndices: sorted.map((idx) => idx - 1),
      changed: true,
    };
  } else {
    const sorted = [...indices].sort((a, b) => b - a);
    if (sorted[0] >= entries.length) {
      return { updatedEntries: entries, newIndices: indices, changed: false };
    }

    for (let i = 0; i < sorted.length; i++) {
      const currIdx = sorted[i] - 1; // 0-based
      const targetIdx = currIdx + 1;
      updated[targetIdx].translated_text = updated[currIdx].translated_text;
      updated[targetIdx].is_translated = Boolean(updated[currIdx].translated_text);
      updated[targetIdx].is_edited = true;
      updated[currIdx].translated_text = '';
      updated[currIdx].is_translated = false;
      updated[currIdx].is_edited = true;
    }

    return {
      updatedEntries: updated,
      newIndices: sorted.map((idx) => idx + 1),
      changed: true,
    };
  }
}

/**
 * Shifts translated_text for all entries starting from startIndex (0-based) to the end of the list.
 * Used by ShiftLinesDialog for bulk timeline re-alignment.
 */
export function shiftTranslationsRange(
  entries: SubtitleEntry[],
  startIndex: number,
  direction: ShiftDirection
): { updatedEntries: SubtitleEntry[]; changed: boolean } {
  if (entries.length === 0 || startIndex < 0 || startIndex >= entries.length) {
    return { updatedEntries: entries, changed: false };
  }

  const updated = entries.map((e) => ({ ...e }));

  if (direction === 'down') {
    for (let i = updated.length - 1; i > startIndex; i--) {
      updated[i].translated_text = updated[i - 1].translated_text;
      updated[i].is_translated = Boolean(updated[i].translated_text);
      updated[i].is_edited = true;
    }
    if (startIndex < updated.length) {
      updated[startIndex].translated_text = '';
      updated[startIndex].is_translated = false;
      updated[startIndex].is_edited = true;
    }
  } else {
    for (let i = startIndex; i < updated.length - 1; i++) {
      updated[i].translated_text = updated[i + 1].translated_text;
      updated[i].is_translated = Boolean(updated[i].translated_text);
      updated[i].is_edited = true;
    }
    const last = updated.length - 1;
    updated[last].translated_text = '';
    updated[last].is_translated = false;
    updated[last].is_edited = true;
  }

  return { updatedEntries: updated, changed: true };
}

export interface SubtitleParseOptions {
  /** If true, strips leading numeric markers like '1. ', '02. ', '3) '. Defaults to true. */
  stripLineNumbers?: boolean;
  /** If true, discards empty or whitespace-only lines. Defaults to true. */
  filterEmpty?: boolean;
  /** If true and text contains numbered lines with missing indices (e.g. 1, 2, 4), inserts empty lines for gaps. */
  preserveNumberedGaps?: boolean;
  /** Optional expected line count to anchor relative indexing. */
  expectedCount?: number;
}

/**
 * Parses multiline subtitle text (from clipboard paste, manual input or LLM response)
 * into an array of cleaned, trimmed subtitle strings.
 * When preserveNumberedGaps is enabled, gaps in explicit line numbers (e.g. 1, 2, 4 -> missing 3)
 * are automatically filled with empty strings to prevent desynchronization of subsequent lines.
 */
export function parseSubtitleInputBlock(
  rawText: string,
  options: SubtitleParseOptions = {}
): string[] {
  const {
    stripLineNumbers = true,
    filterEmpty = true,
    preserveNumberedGaps = false,
    expectedCount,
  } = options;

  if (!rawText) {
    return [];
  }

  const rawLines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  if (preserveNumberedGaps) {
    const numberedRegex = /^\s*(\d+)[.):-]\s*(.*)$/;
    const parsedEntries: { lineNum: number; content: string }[] = [];
    let numberedCount = 0;
    let nonEmptyCount = 0;

    for (const rawLine of rawLines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      nonEmptyCount++;
      const match = trimmed.match(numberedRegex);
      if (match) {
        numberedCount++;
        parsedEntries.push({
          lineNum: parseInt(match[1], 10),
          content: stripLineNumbers ? match[2].trim() : trimmed,
        });
      } else {
        parsedEntries.push({
          lineNum: -1,
          content: stripLineNumbers ? trimmed.replace(/^\d+[.)]\s*/, '').trim() : trimmed,
        });
      }
    }

    // If at least 2 lines and >= 60% of non-empty lines are numbered, align by number
    if (nonEmptyCount >= 2 && numberedCount / nonEmptyCount >= 0.6) {
      const numbers = parsedEntries.filter((e) => e.lineNum > 0).map((e) => e.lineNum);
      if (numbers.length >= 2) {
        const minNum = Math.min(...numbers);
        const maxNum = Math.max(...numbers);
        const span = maxNum - minNum + 1;

        if (span >= 2 && span <= 2000) {
          const targetLen = expectedCount && expectedCount >= span ? expectedCount : span;
          const result: string[] = new Array(targetLen).fill('');

          for (const entry of parsedEntries) {
            if (entry.lineNum > 0) {
              const slot = entry.lineNum - minNum;
              if (slot >= 0 && slot < targetLen) {
                result[slot] = entry.content;
              }
            }
          }

          return result;
        }
      }
    }
  }

  const result: string[] = [];
  for (const rawLine of rawLines) {
    let line = rawLine.trim();
    if (stripLineNumbers) {
      line = line.replace(/^\d+[.)]\s*/, '').trim();
    }
    if (!filterEmpty || line.length > 0) {
      result.push(line);
    }
  }

  return result;
}

/**
 * Cleans a raw LLM response text block for manual review and editing,
 * stripping numbering and preserving numbered gaps if detected, joined by standard newlines.
 */
export function cleanSubtitleResponseText(rawText: string, expectedCount?: number): string {
  const lines = parseSubtitleInputBlock(rawText, {
    stripLineNumbers: true,
    filterEmpty: false,
    preserveNumberedGaps: true,
    expectedCount,
  });
  const cleaned = lines.join('\n');
  return cleaned || rawText;
}

export interface SequenceDriftPoint {
  originalIndex: number;
  reason: string;
  confidence: number;
}

export interface SequenceAlignmentResult {
  alignedTranslations: string[];
  driftPoints: SequenceDriftPoint[];
  hasGapsInserted: boolean;
}

const FLAG_Q = 1;
const FLAG_EX = 2;
const FLAG_MUSIC = 4;
const FLAG_ELLIPSIS = 8;
const FLAG_DASH = 16;

const NUM_TOKEN_REGEX = /\b\d+\b/g;
const CAP_TOKEN_REGEX = /\b[A-Z][a-z]{2,}\b/g;

interface SubtitleLineFeatures {
  len: number;
  flags: number;
  nums: string[] | null;
  caps: string[] | null;
}

function extractLineFeatures(raw: string): SubtitleLineFeatures {
  const s = (raw || '').trim();
  const len = s.length;
  if (len === 0) {
    return { len: 0, flags: 0, nums: null, caps: null };
  }

  let flags = 0;
  if (s.includes('?') || s.includes('？')) flags |= FLAG_Q;
  if (s.includes('!') || s.includes('！')) flags |= FLAG_EX;
  if (s.includes('♪') || s.includes('♫')) flags |= FLAG_MUSIC;
  if (s.endsWith('...') || s.endsWith('…')) flags |= FLAG_ELLIPSIS;
  if (s.startsWith('-') || s.startsWith('—')) flags |= FLAG_DASH;

  return {
    len,
    flags,
    nums: s.match(NUM_TOKEN_REGEX),
    caps: s.match(CAP_TOKEN_REGEX),
  };
}

function scoreLineFeatures(o: SubtitleLineFeatures, t: SubtitleLineFeatures): number {
  if (o.len === 0 && t.len === 0) return 5.0;
  if (o.len === 0 || t.len === 0) return -2.5;

  let score = 0;

  // 1. Punctuation symmetry (questions, exclamations, music notes, ellipses, quotes)
  const bothFlags = o.flags & t.flags;
  const diffFlags = o.flags ^ t.flags;

  if (bothFlags & FLAG_Q) score += 3.5;
  else if (diffFlags & FLAG_Q) score -= 2.5;

  if (bothFlags & FLAG_EX) score += 2.5;
  else if (diffFlags & FLAG_EX) score -= 1.8;

  if (bothFlags & FLAG_MUSIC) score += 4.5;
  else if (diffFlags & FLAG_MUSIC) score -= 3.0;

  if (bothFlags & FLAG_ELLIPSIS) score += 2.0;
  if (bothFlags & FLAG_DASH) score += 1.5;

  // 2. Numerical matches (e.g. 149, 10, 3)
  if (o.nums !== null && t.nums !== null) {
    let matchedNums = 0;
    for (let k = 0; k < o.nums.length; k++) {
      if (t.nums.includes(o.nums[k])) matchedNums++;
    }
    if (matchedNums > 0) {
      score += matchedNums * 3.0;
    } else {
      score -= 1.5;
    }
  }

  // 3. Length correlation (dialogue retorts vs long sentences)
  const oLen = o.len;
  const tLen = t.len;
  if (oLen <= 8 && tLen <= 12) {
    score += 2.5;
  } else if (oLen <= 8 && tLen > 35) {
    score -= 3.0;
  } else if (oLen > 35 && tLen <= 8) {
    score -= 3.0;
  } else {
    const ratio = tLen / (oLen > 0 ? oLen : 1);
    if (ratio >= 0.35 && ratio <= 2.8) {
      score += 1.2;
    } else {
      score -= 1.5;
    }
  }

  // 4. Token overlap (Latin proper nouns, character names)
  if (o.caps !== null && t.caps !== null) {
    for (let k = 0; k < o.caps.length; k++) {
      if (t.caps.includes(o.caps[k])) score += 2.5;
    }
  }

  return score;
}

const TRACE_DIAG = 0;
const TRACE_UP = 1;
const TRACE_LEFT = 2;

/**
 * Aligns translation lines to original lines using a dynamic programming sequence alignment algorithm
 * (Needleman-Wunsch with gap penalties). Automatically inserts empty rows where lines were skipped
 * by AI, preventing the remaining sequence from drifting.
 */
export function alignSubtitleSequences(
  originals: string[],
  translations: string[]
): SequenceAlignmentResult {
  const N = originals.length;
  const M = translations.length;

  if (N === 0 || M === 0) {
    return {
      alignedTranslations: translations,
      driftPoints: [],
      hasGapsInserted: false,
    };
  }

  if (N === M) {
    return {
      alignedTranslations: [...translations],
      driftPoints: [],
      hasGapsInserted: false,
    };
  }

  const GAP_PENALTY = -2.0;
  const stride = M + 1;

  // Precompute line features once in O(N + M) instead of running regexes O(N * M) times inside DP.
  const origFeatures = new Array<SubtitleLineFeatures>(N);
  for (let i = 0; i < N; i++) {
    origFeatures[i] = extractLineFeatures(originals[i]);
  }
  const transFeatures = new Array<SubtitleLineFeatures>(M);
  for (let j = 0; j < M; j++) {
    transFeatures[j] = extractLineFeatures(translations[j]);
  }

  // Use rolling 1D Float64Arrays for DP scores and a flat Uint8Array for traceback.
  // For large batches (>1M cells), constrain the inner loop to a diagonal band for ~10x speedup.
  const useBanded = N * M > 1_000_000;
  const halfBand = useBanded ? Math.max(96, Math.abs(N - M) + 64) : M;

  let prevRow = new Float64Array(stride);
  let currRow = new Float64Array(stride);
  if (useBanded) {
    prevRow.fill(-1e12);
    prevRow[0] = 0;
  }
  const trace = new Uint8Array((N + 1) * stride);

  const initCols = useBanded ? Math.min(M, halfBand) : M;
  for (let j = 1; j <= initCols; j++) {
    prevRow[j] = j * GAP_PENALTY;
    trace[j] = TRACE_LEFT;
  }

  for (let i = 1; i <= N; i++) {
    const rowOffset = i * stride;
    const oFeat = origFeatures[i - 1];
    if (useBanded) {
      currRow.fill(-1e12);
    }
    currRow[0] = i * GAP_PENALTY;
    trace[rowOffset] = TRACE_UP;

    const center = useBanded ? Math.round((i * M) / N) : 0;
    const jStart = useBanded ? Math.max(1, center - halfBand) : 1;
    const jEnd = useBanded ? Math.min(M, center + halfBand) : M;

    for (let j = jStart; j <= jEnd; j++) {
      const matchScore = prevRow[j - 1] + scoreLineFeatures(oFeat, transFeatures[j - 1]);
      const upScore = prevRow[j] + GAP_PENALTY; // Gap in translation (original line skipped by AI)
      const leftScore = currRow[j - 1] + GAP_PENALTY; // Extra line in translation

      if (matchScore >= upScore && matchScore >= leftScore) {
        currRow[j] = matchScore;
        trace[rowOffset + j] = TRACE_DIAG;
      } else if (upScore >= leftScore) {
        currRow[j] = upScore;
        trace[rowOffset + j] = TRACE_UP;
      } else {
        currRow[j] = leftScore;
        trace[rowOffset + j] = TRACE_LEFT;
      }
    }

    const tmp = prevRow;
    prevRow = currRow;
    currRow = tmp;
  }

  let i = N;
  let j = M;
  const pairs: { origIdx: number | null; transIdx: number | null }[] = [];

  while (i > 0 || j > 0) {
    const dir = trace[i * stride + j];
    if (i > 0 && j > 0 && dir === TRACE_DIAG) {
      pairs.push({ origIdx: i - 1, transIdx: j - 1 });
      i--;
      j--;
    } else if (i > 0 && (j === 0 || dir === TRACE_UP)) {
      pairs.push({ origIdx: i - 1, transIdx: null });
      i--;
    } else {
      pairs.push({ origIdx: null, transIdx: j - 1 });
      j--;
    }
  }

  pairs.reverse();

  const aligned: string[] = new Array(N).fill('');
  const driftPoints: SequenceDriftPoint[] = [];
  let gapsInsertedCount = 0;
  let lastOrigIdx = 0;

  for (let p = 0; p < pairs.length; p++) {
    const pair = pairs[p];
    if (pair.origIdx !== null) {
      lastOrigIdx = pair.origIdx;
      if (pair.transIdx !== null) {
        aligned[pair.origIdx] = translations[pair.transIdx];
      } else {
        aligned[pair.origIdx] = '';
        gapsInsertedCount++;
        driftPoints.push({
          originalIndex: pair.origIdx,
          reason: 'Prawdopodobnie pominięta linia przez AI',
          confidence: 0.9,
        });
      }
    } else {
      const anchorIdx = Math.min(N - 1, lastOrigIdx);
      driftPoints.push({
        originalIndex: anchorIdx,
        reason: 'Prawdopodobnie nadmiarowa lub rozbita linia w tłumaczeniu',
        confidence: 0.85,
      });
    }
  }

  return {
    alignedTranslations: aligned,
    driftPoints,
    hasGapsInserted: gapsInsertedCount > 0,
  };
}

/**
 * Checks if a given file path has a supported subtitle format (.srt, .ass, .ssa, .vtt).
 */
export function isSubtitleFilePath(filePath: string): boolean {
  if (!filePath || typeof filePath !== 'string') return false;
  const lower = filePath.trim().toLowerCase();
  return (
    lower.endsWith('.srt') ||
    lower.endsWith('.ass') ||
    lower.endsWith('.ssa') ||
    lower.endsWith('.vtt')
  );
}

/**
 * Checks if a given file path is a supported video container (.mkv, .mp4, .webm, .avi).
 */
export function isVideoFilePath(filePath: string): boolean {
  if (!filePath || typeof filePath !== 'string') return false;
  const lower = filePath.trim().toLowerCase();
  return (
    lower.endsWith('.mkv') ||
    lower.endsWith('.mp4') ||
    lower.endsWith('.webm') ||
    lower.endsWith('.avi') ||
    lower.endsWith('.mov') ||
    lower.endsWith('.m4v') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.flv')
  );
}

/**
 * Checks if a file path is either a subtitle file or a video container.
 */
export function isSupportedSubtitleOrVideoPath(filePath: string): boolean {
  return isSubtitleFilePath(filePath) || isVideoFilePath(filePath);
}

/**
 * Safely extracts the file name from a Windows or POSIX file path.
 */
export function extractFileNameFromPath(filePath: string): string {
  if (!filePath) return '';
  const normalized = filePath.replace(/\\/g, '/');
  const parts = normalized.split('/');
  return parts[parts.length - 1] || filePath;
}

export interface CategorizedDroppedFiles {
  subtitlePaths: string[];
  videoPaths: string[];
  allValidPaths: string[];
  invalidPaths: string[];
}

/**
 * Categorizes a list of dropped file paths into subtitles, videos, and unsupported files.
 */
export function categorizeDroppedFiles(paths: string[]): CategorizedDroppedFiles {
  const subtitlePaths: string[] = [];
  const videoPaths: string[] = [];
  const allValidPaths: string[] = [];
  const invalidPaths: string[] = [];

  for (const rawPath of paths) {
    if (!rawPath || typeof rawPath !== 'string') continue;
    const cleanPath = rawPath.trim();
    if (isSubtitleFilePath(cleanPath)) {
      subtitlePaths.push(cleanPath);
      allValidPaths.push(cleanPath);
    } else if (isVideoFilePath(cleanPath)) {
      videoPaths.push(cleanPath);
      allValidPaths.push(cleanPath);
    } else {
      invalidPaths.push(cleanPath);
    }
  }

  return { subtitlePaths, videoPaths, allValidPaths, invalidPaths };
}

/**
 * Converts valid file paths into initial pending QueueItem entries.
 */
export function createQueueItemsFromPaths(paths: string[]): QueueItem[] {
  return paths.map((p) => ({
    id: `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    filePath: p,
    fileName: extractFileNameFromPath(p),
    status: 'pending',
    progress: 0,
    totalLines: 0,
    translatedLines: 0,
  }));
}

/**
 * Determines whether a drag event involves external files (and not internal text selection or DOM elements).
 */
export function isDragEventWithFiles(
  types?: readonly string[] | DOMStringList | null,
  items?: ArrayLike<{ kind?: string }> | null
): boolean {
  if (items && items.length > 0) {
    return Array.from(items).some((item) => item.kind === 'file');
  }
  if (!types || types.length === 0) return false;
  return Array.from(types).includes('Files');
}

export interface SubtitlePromptOptions {
  targetLang?: string;
  promptProfile?: string;
  customPrompt?: string;
}

/**
 * Builds a ready-to-use LLM translation prompt for a chunk of subtitles.
 * Can be sent directly to internal translation or copied to clipboard for external AI (ChatGPT, Claude, Gemini, Grok, etc.).
 */
export function buildSubtitlePrompt(
  chunk: SubtitleEntry[],
  options?: SubtitlePromptOptions
): string {
  const custom = options?.customPrompt?.trim();
  const profile = options?.promptProfile || 'general';
  const targetCode = normalizeLanguageCode(options?.targetLang || 'pl');
  const targetObj = SUPPORTED_APP_LANGUAGES.find((l) => l.code === targetCode);
  const targetName = targetObj ? targetObj.englishName : options?.targetLang || 'Polish';

  let systemInstruction = '';
  if (custom) {
    systemInstruction = custom;
  } else if (profile === 'english_polish') {
    systemInstruction = subtitlePrompts.english_polish;
  } else if (profile === 'chinese_cultivation') {
    systemInstruction = subtitlePrompts.chinese_cultivation;
  } else {
    systemInstruction = subtitlePrompts.default_template.replace('{target_name}', targetName);
  }

  const numberedLines = chunk
    .map((entry, idx) => `${idx + 1}. ${entry.original_text.replace(/\r?\n/g, ' ').trim()}`)
    .join('\n');

  return `${systemInstruction}\n\n${numberedLines}`;
}

export interface SuggestedExportPathOptions {
  projectSourceFile: string;
  originVideoFile?: string | null;
  targetLanguage?: string;
  format?: string;
  mergeDualSubs?: boolean;
}

/**
 * Resolves the default suggested export path for a subtitle project.
 * If originVideoFile is present, places the exported file in the same directory as the video file.
 * Handles target language suffix (e.g. _PL) and extension (.ass for dual-subs or ASS, .srt for SRT).
 */
export function resolveSuggestedExportPath(options: SuggestedExportPathOptions): string {
  const base = options.originVideoFile?.trim() || options.projectSourceFile;
  const targetCode = normalizeLanguageCode(options.targetLanguage || 'pl').toUpperCase();
  const isDual = Boolean(options.mergeDualSubs);
  const ext = isDual || (options.format !== 'srt' && !base.toLowerCase().endsWith('.srt')) ? 'ass' : 'srt';
  return base.replace(/\.[^.]+$/, `_${targetCode}.${ext}`);
}

/**
 * Inserts a new empty subtitle row immediately above or below `anchorIndex`, reindexing entries 1..N.
 */
export function insertSubtitleRow(
  entries: readonly SubtitleEntry[],
  anchorIndex: number | null,
  above: boolean,
  defaultVoice = 'default'
): { entries: SubtitleEntry[]; insertedIndex: number } {
  const sorted = [...entries];
  const anchorPos =
    anchorIndex !== null ? sorted.findIndex((e) => e.index === anchorIndex) : -1;
  const insertPos =
    anchorPos === -1 ? sorted.length : above ? anchorPos : anchorPos + 1;

  const prev = sorted[insertPos - 1];
  const next = sorted[insertPos];
  const template = prev?.start_time ?? next?.start_time;
  const startMs = prev ? prev.end_ms : next ? Math.max(0, next.start_ms - 2000) : 0;
  const endMs =
    next && next.start_ms > startMs + 300
      ? Math.min(next.start_ms, startMs + 3000)
      : startMs + 2500;

  const newEntry: SubtitleEntry = {
    id: `subtitle-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    index: insertPos + 1,
    start_time: formatSubtitleTimestampMs(startMs, template),
    end_time: formatSubtitleTimestampMs(endMs, template),
    start_ms: startMs,
    end_ms: endMs,
    original_text: '',
    translated_text: '',
    is_edited: true,
    is_translated: false,
    open_style: prev?.open_style ?? next?.open_style ?? '',
    close_style: prev?.close_style ?? next?.close_style ?? '',
    style_name: prev?.style_name ?? next?.style_name ?? 'Default',
    voice_name: prev?.voice_name ?? defaultVoice,
    speaker: prev?.speaker ?? null,
  };

  sorted.splice(insertPos, 0, newEntry);
  const reindexed = sorted.map((entry, idx) => ({ ...entry, index: idx + 1 }));
  return { entries: reindexed, insertedIndex: insertPos + 1 };
}

/**
 * Returns true if a video subtitle track codec represents bitmap/graphic subtitles
 * (PGS, DVD, VOB) that cannot be directly extracted as plain text SRT/ASS.
 */
export function isGraphicSubtitleCodec(codecName: string | undefined | null): boolean {
  const lower = (codecName || '').toLowerCase();
  return lower.includes('pgs') || lower.includes('dvd') || lower.includes('vob');
}

/**
 * Returns the single text-based track when a video contains exactly one auto-extractable subtitle track.
 */
export function findSingleAutoExtractableTrack(
  tracks: readonly SubtitleTrackInfo[]
): SubtitleTrackInfo | null {
  if (tracks.length !== 1) return null;
  return isGraphicSubtitleCodec(tracks[0].codec_name) ? null : tracks[0];
}

/**
 * Automatically extracts the subtitle file when a video has a single non-graphic subtitle track.
 */
export async function tryAutoExtractSingleVideoTrack(
  filePath: string,
  tracks: readonly SubtitleTrackInfo[],
  extractSubtitles: (
    videoPath: string,
    trackIndex: number,
    outputFormat: undefined,
    codecName: string
  ) => Promise<string>,
  onBeforeExtract?: (track: SubtitleTrackInfo) => void
): Promise<{ track: SubtitleTrackInfo; extractedPath: string } | null> {
  const track = findSingleAutoExtractableTrack(tracks);
  if (!track) return null;
  onBeforeExtract?.(track);
  const extractedPath = await extractSubtitles(
    filePath,
    track.track_index,
    undefined,
    track.codec_name
  );
  return { track, extractedPath };
}

/**
 * Normalizes `secondary_scale` (supporting both legacy 0..3 fractional factors and 40..120% integers).
 */
export function normalizeSecondaryScalePercent(raw: number | undefined): number {
  const value =
    typeof raw === 'number' && Number.isFinite(raw)
      ? raw > 0 && raw <= 3
        ? Math.round(raw * 100)
        : Math.round(raw)
      : 80;
  return Math.min(120, Math.max(40, value));
}

/**
 * Normalizes `secondary_alpha` (supporting both legacy 0..1 fractional factors and 0..90% integers).
 */
export function normalizeSecondaryAlphaPercent(raw: number | undefined): number {
  const value =
    typeof raw === 'number' && Number.isFinite(raw)
      ? raw > 0 && raw <= 1
        ? Math.round(raw * 100)
        : Math.round(raw)
      : 50;
  return Math.min(90, Math.max(0, value));
}

/**
 * Applies translated strings from a processed chunk back onto the full subtitle entries array.
 */
export function mergeSubtitleChunkTranslations(
  entries: readonly SubtitleEntry[],
  chunk: readonly SubtitleEntry[],
  translations: readonly string[],
  options?: { markEmptyAsTranslated?: boolean }
): SubtitleEntry[] {
  const markEmptyAsTranslated = options?.markEmptyAsTranslated ?? false;
  const transMap = new Map<number, string>();
  chunk.forEach((entry, i) => {
    transMap.set(entry.index, translations[i] || '');
  });

  return entries.map((entry) => {
    if (!transMap.has(entry.index)) return entry;
    const text = transMap.get(entry.index) ?? '';
    return {
      ...entry,
      translated_text: text,
      is_translated: markEmptyAsTranslated ? true : text.trim().length > 0,
    };
  });
}


