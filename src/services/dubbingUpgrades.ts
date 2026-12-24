import type { AudioTakeEntry, SubtitleEntry } from '../types/index.ts';
import { getActiveDubbingText } from '../utils/dubbingSettings.ts';

export interface SpeechBlock {
  id: string;
  speaker: string | null;
  entryIndices: number[];
  startMs: number;
  endMs: number;
  combinedText: string;
  totalAudioDurationSec: number;
}

export interface SpeechBlockOptions {
  maxGapMs?: number;
  maxChars?: number;
  sameSpeakerOnly?: boolean;
}

/**
 * Groups consecutive display subtitle cues into speaker-safe synthesis speech blocks
 * while keeping exact lineage back to original cue indices.
 */
export function buildSpeechBlocks(
  entries: readonly SubtitleEntry[],
  options?: SpeechBlockOptions
): SpeechBlock[] {
  const maxGapMs = options?.maxGapMs ?? 700;
  const maxChars = options?.maxChars ?? 360;
  const sameSpeakerOnly = options?.sameSpeakerOnly ?? true;

  const blocks: SpeechBlock[] = [];
  let current: SpeechBlock | null = null;

  for (const entry of entries) {
    const text = getActiveDubbingText(entry).trim();
    if (!text) continue;

    const speaker = entry.speaker?.trim() || null;
    const gapMs = current ? Math.max(0, entry.start_ms - current.endMs) : 0;
    const sameSpeaker =
      !sameSpeakerOnly || current === null || (current.speaker ?? null) === speaker;
    const projectedChars = current ? current.combinedText.length + 1 + text.length : text.length;

    const canMerge =
      current !== null &&
      sameSpeaker &&
      gapMs <= maxGapMs &&
      projectedChars <= maxChars;

    if (canMerge && current) {
      current.entryIndices.push(entry.index);
      current.endMs = Math.max(current.endMs, entry.end_ms);
      current.combinedText = `${current.combinedText} ${text}`.trim();
      current.totalAudioDurationSec += entry.audio_duration ?? 0;
    } else {
      if (current) blocks.push(current);
      current = {
        id: `sb-${entry.index}`,
        speaker,
        entryIndices: [entry.index],
        startMs: entry.start_ms,
        endMs: entry.end_ms,
        combinedText: text,
        totalAudioDurationSec: entry.audio_duration ?? 0,
      };
    }
  }

  if (current) blocks.push(current);
  return blocks;
}

export interface EarlyRepairThresholds {
  minShortfallMs?: number;
  minShortfallPct?: number;
  minChildSpanMs?: number;
}

export interface EarlyRepairCandidate {
  blockId: string;
  entryIndices: number[];
  slotMs: number;
  audioMs: number;
  shortfallMs: number;
  shortfallPct: number;
  proposedSplitAfterEntryIndex: number;
  reason: string;
}

/**
 * Non-destructive preview pass inspired by Pandrator's early-finish repair:
 * detects multi-cue speech blocks finishing significantly before their window ends
 * and recommends a cue split boundary without mutating audio or timestamps.
 */
export function analyzeEarlyRepairCandidates(
  entries: readonly SubtitleEntry[],
  thresholds?: EarlyRepairThresholds
): EarlyRepairCandidate[] {
  const minShortfallMs = thresholds?.minShortfallMs ?? 1000;
  const minShortfallPct = thresholds?.minShortfallPct ?? 20;
  const minChildSpanMs = thresholds?.minChildSpanMs ?? 800;

  const byIndex = new Map(entries.map((e) => [e.index, e]));
  const blocks = buildSpeechBlocks(entries);
  const candidates: EarlyRepairCandidate[] = [];

  for (const block of blocks) {
    if (block.entryIndices.length < 2) continue;
    if (block.totalAudioDurationSec <= 0) continue;

    const slotMs = Math.max(0, block.endMs - block.startMs);
    if (slotMs < minChildSpanMs * 2) continue;

    const audioMs = Math.round(block.totalAudioDurationSec * 1000);
    const shortfallMs = slotMs - audioMs;
    const shortfallPct = slotMs > 0 ? Math.round((shortfallMs / slotMs) * 100) : 0;

    if (shortfallMs < minShortfallMs || shortfallPct < minShortfallPct) continue;

    // Pick split boundary maximizing natural pause or sentence punctuation near the middle
    const midMs = block.startMs + slotMs / 2;
    let bestAfterIdx: number | null = null;
    let bestScore = -Infinity;

    for (let i = 0; i < block.entryIndices.length - 1; i++) {
      const left = byIndex.get(block.entryIndices[i]);
      const right = byIndex.get(block.entryIndices[i + 1]);
      if (!left || !right) continue;
      if (left.end_ms - block.startMs < minChildSpanMs) continue;
      if (block.endMs - right.start_ms < minChildSpanMs) continue;

      const text = getActiveDubbingText(left).trim();
      const gapScore = Math.max(0, right.start_ms - left.end_ms) * 2;
      const punctScore = /[.!?…]$/.test(text) ? 600 : /[,;:—]$/.test(text) ? 250 : 0;
      const balancePenalty = Math.abs(left.end_ms - midMs) * 0.4;
      const score = gapScore + punctScore - balancePenalty;
      if (score > bestScore) {
        bestScore = score;
        bestAfterIdx = left.index;
      }
    }

    if (bestAfterIdx !== null) {
      candidates.push({
        blockId: block.id,
        entryIndices: block.entryIndices,
        slotMs,
        audioMs,
        shortfallMs,
        shortfallPct,
        proposedSplitAfterEntryIndex: bestAfterIdx,
        reason: `Finishes ${shortfallMs} ms (${shortfallPct}%) early`,
      });
    }
  }

  return candidates;
}

export interface RecastSnapshot {
  id: string;
  createdAt: string;
  speaker: string;
  beforeTakes: Record<number, AudioTakeEntry>;
  afterTakes: Record<number, AudioTakeEntry>;
}

/**
 * Records a non-destructive Before/After take snapshot for voice recasting with Undo support.
 */
export function createRecastSnapshot(
  speaker: string,
  beforeEntries: readonly SubtitleEntry[],
  afterEntries: readonly SubtitleEntry[]
): RecastSnapshot {
  const beforeMap = new Map(beforeEntries.map((e) => [e.index, e]));
  const beforeTakes: Record<number, AudioTakeEntry> = {};
  const afterTakes: Record<number, AudioTakeEntry> = {};

  for (const after of afterEntries) {
    const before = beforeMap.get(after.index);
    if (!before || before.audio_file === after.audio_file) continue;
    if (before.audio_file) {
      beforeTakes[after.index] = {
        audioFile: before.audio_file,
        audioDuration: before.audio_duration ?? null,
        timingQuality: before.timing_quality ?? null,
        verificationScore: before.verification_score ?? null,
        transcribedText: before.transcribed_text ?? null,
        label: 'Before recast',
      };
    }
    if (after.audio_file) {
      afterTakes[after.index] = {
        audioFile: after.audio_file,
        audioDuration: after.audio_duration ?? null,
        timingQuality: after.timing_quality ?? null,
        verificationScore: after.verification_score ?? null,
        transcribedText: after.transcribed_text ?? null,
        label: 'After recast',
      };
    }
  }

  return {
    id: `recast-${Date.now()}`,
    createdAt: new Date().toISOString(),
    speaker,
    beforeTakes,
    afterTakes,
  };
}

export function applyRecastSnapshot(
  entries: readonly SubtitleEntry[],
  snapshot: RecastSnapshot,
  side: 'before' | 'after'
): SubtitleEntry[] {
  const takes = side === 'before' ? snapshot.beforeTakes : snapshot.afterTakes;
  return entries.map((entry) => {
    const take = takes[entry.index];
    if (!take) return entry;
    return {
      ...entry,
      audio_file: take.audioFile,
      audio_duration: take.audioDuration ?? entry.audio_duration,
      timing_quality: take.timingQuality ?? entry.timing_quality,
      verification_score: take.verificationScore ?? entry.verification_score,
      transcribed_text: take.transcribedText ?? entry.transcribed_text,
      dub_status: 'completed',
      dub_error: null,
    };
  });
}

export interface SubtitlePassivePacket {
  schema: 'visiglot.subtitles.dispatch.v1';
  task: 'translate' | 'correct' | 'tts_optimize';
  targetLanguage: string;
  items: Array<{
    index: number;
    speaker: string | null;
    originalText: string;
    translatedText: string;
  }>;
}

export function buildSubtitlePassivePacket(
  entries: readonly SubtitleEntry[],
  task: 'translate' | 'correct' | 'tts_optimize',
  targetLanguage: string
): SubtitlePassivePacket {
  return {
    schema: 'visiglot.subtitles.dispatch.v1',
    task,
    targetLanguage,
    items: entries.map((e) => ({
      index: e.index,
      speaker: e.speaker ?? null,
      originalText: e.original_text,
      translatedText: e.translated_text,
    })),
  };
}

export function applySubtitlePassiveResult(
  entries: readonly SubtitleEntry[],
  rawJson: string
): { updated: SubtitleEntry[]; appliedCount: number } {
  const parsed = JSON.parse(rawJson) as {
    items?: Array<{ index?: number; text?: string; translatedText?: string }>;
  } | Array<{ index?: number; text?: string; translatedText?: string }>;
  const list = Array.isArray(parsed) ? parsed : parsed?.items;
  if (!Array.isArray(list)) {
    throw new Error('Expected JSON array or { items: [...] }');
  }
  const updates = new Map<number, string>();
  for (const row of list) {
    if (typeof row?.index !== 'number') continue;
    const val = (typeof row.translatedText === 'string' ? row.translatedText : row.text)?.trim();
    if (val) updates.set(row.index, val);
  }
  let appliedCount = 0;
  const updated = entries.map((entry) => {
    const next = updates.get(entry.index);
    if (!next) return entry;
    appliedCount += 1;
    return {
      ...entry,
      translated_text: next,
      is_translated: true,
      is_edited: true,
    };
  });
  return { updated, appliedCount };
}
