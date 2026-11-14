import type { SubtitleEntry, QueueItem } from '../types';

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
}

/**
 * Parses multiline subtitle text (from clipboard paste, manual input or LLM response)
 * into an array of cleaned, trimmed subtitle strings.
 */
export function parseSubtitleInputBlock(
  rawText: string,
  options: SubtitleParseOptions = {}
): string[] {
  const { stripLineNumbers = true, filterEmpty = true } = options;
  if (!rawText) {
    return [];
  }

  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const result: string[] = [];

  for (const rawLine of lines) {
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
 * stripping numbering and removing empty lines, joined by standard newlines.
 */
export function cleanSubtitleResponseText(rawText: string): string {
  const lines = parseSubtitleInputBlock(rawText, { stripLineNumbers: true, filterEmpty: true });
  const cleaned = lines.join('\n');
  return cleaned || rawText;
}

/**
 * Checks if a given file path has a supported subtitle format (.srt, .ass, .ssa).
 */
export function isSubtitleFilePath(filePath: string): boolean {
  if (!filePath || typeof filePath !== 'string') return false;
  const lower = filePath.trim().toLowerCase();
  return lower.endsWith('.srt') || lower.endsWith('.ass') || lower.endsWith('.ssa');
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
