import type { SubtitleEntry } from '../types';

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
