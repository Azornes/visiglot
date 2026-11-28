import type { ForcedAlignItem, SubtitleEntry } from '../types/index.ts';

export interface BatchAudioGroup {
  id: string;
  label: string;
  sourcePath: string;
  indices: number[];
}

export interface BatchAlignedRowSpan {
  entryIndex: number;
  startTime: number;
  endTime: number;
  items: ForcedAlignItem[];
}

export function normalizeAlignmentText(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * Groups subtitle rows that share a generated `batch_audio_file` source in project order.
 */
export function collectBatchAudioGroups(entries: readonly SubtitleEntry[]): BatchAudioGroup[] {
  const grouped = new Map<string, { sourcePath: string; indices: number[] }>();
  for (const entry of entries) {
    const sourcePath = entry.batch_audio_file?.trim();
    if (!sourcePath) continue;
    const key = sourcePath.toLowerCase();
    const existing = grouped.get(key);
    if (existing) {
      existing.indices.push(entry.index);
    } else {
      grouped.set(key, { sourcePath, indices: [entry.index] });
    }
  }

  let idx = 0;
  const groups: BatchAudioGroup[] = [];
  for (const group of grouped.values()) {
    idx += 1;
    groups.push({
      id: `batch-${idx}`,
      label: `B${idx}`,
      sourcePath: group.sourcePath,
      indices: group.indices,
    });
  }
  return groups;
}

/**
 * Maps forced alignment word spans from a combined batch recording back to individual subtitle rows.
 */
export function mapBatchAlignmentToEntries(
  group: BatchAudioGroup,
  alignment: readonly ForcedAlignItem[],
  entries: readonly SubtitleEntry[]
): BatchAlignedRowSpan[] {
  const units = alignment
    .map((item) => ({
      item,
      text: normalizeAlignmentText(item.text),
      startTime: Number(item.startTime),
      endTime: Number(item.endTime),
    }))
    .filter(
      (unit) =>
        Boolean(unit.text) &&
        Number.isFinite(unit.startTime) &&
        Number.isFinite(unit.endTime) &&
        unit.endTime >= unit.startTime
    );

  const streamChars: string[] = [];
  const charUnitIndices: number[] = [];
  units.forEach((unit, unitIdx) => {
    for (const ch of unit.text) {
      streamChars.push(ch);
      charUnitIndices.push(unitIdx);
    }
  });
  const stream = streamChars.join('');
  if (!stream) {
    throw new Error('The alignment backend returned no timestamped words.');
  }

  const entryByIndex = new Map(entries.map((entry) => [entry.index, entry]));
  const mapped: BatchAlignedRowSpan[] = [];
  let cursor = 0;

  for (const rowIdx of group.indices) {
    const entry = entryByIndex.get(rowIdx);
    const rawText = entry
      ? entry.is_translated && entry.translated_text.trim()
        ? entry.translated_text
        : entry.original_text
      : '';
    const target = normalizeAlignmentText(rawText);
    if (!entry || !target) {
      throw new Error(`Subtitle row #${rowIdx} has no alignable text.`);
    }

    const matchStart = stream.indexOf(target, cursor);
    if (matchStart < 0) {
      throw new Error(`Could not match aligned words to subtitle row #${rowIdx}.`);
    }
    const matchEnd = matchStart + target.length;
    const firstUnitIdx = charUnitIndices[matchStart];
    const lastUnitIdx = charUnitIndices[matchEnd - 1];
    if (firstUnitIdx === undefined || lastUnitIdx === undefined || lastUnitIdx < firstUnitIdx) {
      throw new Error(`Could not determine aligned audio span for row #${rowIdx}.`);
    }

    const rowItems = units.slice(firstUnitIdx, lastUnitIdx + 1).map((u) => ({ ...u.item }));
    const startTime = rowItems[0]?.startTime;
    const endTime = rowItems[rowItems.length - 1]?.endTime;
    if (
      !Number.isFinite(startTime) ||
      !Number.isFinite(endTime) ||
      startTime < 0 ||
      endTime <= startTime
    ) {
      throw new Error(`Invalid aligned time span for row #${rowIdx}.`);
    }

    mapped.push({
      entryIndex: rowIdx,
      startTime,
      endTime,
      items: rowItems,
    });
    cursor = matchEnd;
  }

  return mapped;
}
