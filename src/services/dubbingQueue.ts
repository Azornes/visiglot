import type { AudioTakeEntry, SubtitleEntry, VoiceProfile } from '../types/index.ts';
import { computeWordDiff } from '../utils/wordDiff.ts';

export interface AsyncTaskQueue {
  enqueue<T>(task: () => Promise<T>): Promise<T>;
}

export function createBoundedAsyncTaskQueue(maxConcurrency: number): AsyncTaskQueue {
  const concurrency = Math.min(4, Math.max(1, Math.floor(maxConcurrency)));
  const pending: Array<{
    task: () => Promise<unknown>;
    resolve: (value: unknown) => void;
    reject: (error: unknown) => void;
  }> = [];
  let active = 0;

  const drain = () => {
    while (active < concurrency && pending.length > 0) {
      const next = pending.shift()!;
      active += 1;
      Promise.resolve()
        .then(next.task)
        .then(next.resolve, next.reject)
        .finally(() => {
          active -= 1;
          drain();
        });
    }
  };

  return {
    enqueue<T>(task: () => Promise<T>): Promise<T> {
      const promise = new Promise<T>((resolve, reject) => {
        pending.push({
          task: task as () => Promise<unknown>,
          resolve: resolve as (value: unknown) => void,
          reject,
        });
      });
      drain();
      return promise;
    },
  };
}

export function getDubbingRowKey(entry: SubtitleEntry): string {
  return entry.id && entry.id.trim() ? entry.id.trim() : `subtitle-${entry.index}`;
}

export function getSubtitleSlotDurationSeconds(entry: SubtitleEntry): number {
  const deltaMs = entry.end_ms - entry.start_ms;
  if (!Number.isFinite(deltaMs) || deltaMs <= 0) return 0;
  return Number((deltaMs / 1000).toFixed(3));
}

export interface TimelineBlockLayout {
  index: number;
  rowKey: string;
  speaker: string;
  startSec: number;
  endSec: number;
  slotSec: number;
  audioSec: number | null;
  overrunRatio: number | null;
  hasAudio: boolean;
  timingQuality: string | null;
  audioQuality: string | null;
  hasOverlap: boolean;
}

export interface TimelineTrackSummary {
  totalDurationSec: number;
  blocks: TimelineBlockLayout[];
  dubbedCount: number;
  overrunCount: number;
  overlapCount: number;
}

export function computeTimelineTrackLayout(entries: readonly SubtitleEntry[]): TimelineTrackSummary {
  if (entries.length === 0) {
    return {
      totalDurationSec: 0,
      blocks: [],
      dubbedCount: 0,
      overrunCount: 0,
      overlapCount: 0,
    };
  }

  let maxEndSec = 0;
  let dubbedCount = 0;
  let overrunCount = 0;
  let overlapCount = 0;
  let prevEndSec = 0;

  const blocks: TimelineBlockLayout[] = entries.map((entry, idx) => {
    const startSec = Math.max(0, entry.start_ms / 1000);
    const endSec = Math.max(startSec, entry.end_ms / 1000);
    const slotSec = Math.max(0, endSec - startSec);
    maxEndSec = Math.max(maxEndSec, endSec);
    const audioSec =
      typeof entry.audio_duration === 'number' && Number.isFinite(entry.audio_duration)
        ? entry.audio_duration
        : null;
    const overrunRatio =
      audioSec !== null && slotSec > 0.05 ? Number((audioSec / slotSec).toFixed(2)) : null;
    const hasAudio = Boolean(entry.audio_file && entry.audio_file.trim());
    if (hasAudio) dubbedCount += 1;
    if (overrunRatio !== null && overrunRatio > 1.05) overrunCount += 1;

    const hasOverlap = idx > 0 && startSec + 0.01 < prevEndSec;
    if (hasOverlap) overlapCount += 1;
    prevEndSec = Math.max(prevEndSec, endSec);

    return {
      index: entry.index,
      rowKey: getDubbingRowKey(entry),
      speaker: (entry.speaker || entry.style_name || 'Narrator').trim() || 'Narrator',
      startSec,
      endSec,
      slotSec,
      audioSec,
      overrunRatio,
      hasAudio,
      timingQuality: entry.timing_quality || null,
      audioQuality: entry.audio_quality || null,
      hasOverlap,
    };
  });

  return {
    totalDurationSec: maxEndSec,
    blocks,
    dubbedCount,
    overrunCount,
    overlapCount,
  };
}

export interface SpeakerSummaryItem {
  speaker: string;
  count: number;
  assignedVoices: string[];
  hasReferenceSample: boolean;
}

export function collectDubbingSpeakers(entries: readonly SubtitleEntry[]): SpeakerSummaryItem[] {
  const bySpeaker = new Map<
    string,
    { count: number; voices: Set<string>; hasRef: boolean }
  >();

  for (const entry of entries) {
    const speaker = (entry.speaker || entry.style_name || 'Default').trim() || 'Default';
    const current = bySpeaker.get(speaker) ?? {
      count: 0,
      voices: new Set<string>(),
      hasRef: false,
    };
    current.count += 1;
    if (entry.voice_name?.trim()) current.voices.add(entry.voice_name.trim());
    if (entry.reference_audio_path?.trim()) current.hasRef = true;
    bySpeaker.set(speaker, current);
  }

  return Array.from(bySpeaker.entries()).map(([speaker, info]) => ({
    speaker,
    count: info.count,
    assignedVoices: Array.from(info.voices),
    hasReferenceSample: info.hasRef,
  }));
}

export function applyBulkSpeakerMapping(
  entries: readonly SubtitleEntry[],
  targetSpeaker: string,
  mapping: {
    voiceName?: string;
    profile?: VoiceProfile | null;
    referenceAudioPath?: string;
    referenceText?: string;
    stylePrompt?: string;
  }
): SubtitleEntry[] {
  const normalizedTarget = targetSpeaker.trim().toLowerCase();
  return entries.map((entry) => {
    const rowSpeaker = (entry.speaker || entry.style_name || 'Default').trim().toLowerCase();
    if (rowSpeaker !== normalizedTarget) return entry;

    const voice =
      mapping.profile?.voice_name?.trim() ||
      mapping.voiceName?.trim() ||
      entry.voice_name ||
      null;
    const refPath =
      mapping.profile?.reference_audio_path?.trim() ||
      mapping.referenceAudioPath?.trim() ||
      entry.reference_audio_path ||
      null;
    const refText =
      mapping.profile?.reference_text?.trim() ||
      mapping.referenceText?.trim() ||
      entry.reference_text ||
      null;
    const style =
      mapping.profile?.style_prompt?.trim() ||
      mapping.stylePrompt?.trim() ||
      entry.style_prompt ||
      null;

    return {
      ...entry,
      speaker: targetSpeaker.trim(),
      voice_name: voice,
      reference_audio_path: refPath,
      reference_text: refText,
      style_prompt: style,
    };
  });
}

export function recordAudioTake(
  history: Record<string, AudioTakeEntry[]>,
  entry: SubtitleEntry,
  label: string,
  maxTakes: number = 6
): Record<string, AudioTakeEntry[]> {
  if (!entry.audio_file || !entry.audio_file.trim()) return history;
  const key = getDubbingRowKey(entry);
  const existing = history[key] ? [...history[key]] : [];
  if (existing.some((t) => t.audioFile === entry.audio_file)) {
    return history;
  }
  const nextTake: AudioTakeEntry = {
    audioFile: entry.audio_file,
    audioDuration: entry.audio_duration ?? null,
    timingQuality: entry.timing_quality ?? null,
    verificationScore: entry.verification_score ?? null,
    transcribedText: entry.transcribed_text ?? null,
    label,
  };
  return {
    ...history,
    [key]: [nextTake, ...existing].slice(0, Math.max(1, maxTakes)),
  };
}

export function restoreAudioTake(entry: SubtitleEntry, take: AudioTakeEntry): SubtitleEntry {
  return {
    ...entry,
    audio_file: take.audioFile,
    audio_duration: take.audioDuration ?? entry.audio_duration ?? null,
    timing_quality: take.timingQuality ?? entry.timing_quality ?? null,
    verification_score: take.verificationScore ?? entry.verification_score ?? null,
    transcribed_text: take.transcribedText ?? entry.transcribed_text ?? null,
    dub_status: 'completed',
    dub_error: null,
  };
}

export interface DubbingAudioQaRowReport {
  index: number;
  rowKey: string;
  lufs: number | null;
  lufsDelta: number | null;
  silenceRatio: number | null;
  peakDb: number | null;
  verificationScore: number | null;
  wordSimilarityPct: number | null;
  timingQuality: string | null;
  audioQuality: string | null;
  issues: string[];
}

export interface DubbingAudioQaSummary {
  totalDubbed: number;
  verifiedCount: number;
  avgVerificationPct: number | null;
  avgLufs: number | null;
  overrunRows: number;
  clippingOrSilenceRows: number;
  rows: DubbingAudioQaRowReport[];
}

export function summarizeDubbingAudioQa(
  entries: readonly SubtitleEntry[],
  targetLufs: number = -16
): DubbingAudioQaSummary {
  const rows: DubbingAudioQaRowReport[] = [];
  let verSum = 0;
  let verCount = 0;
  let lufsSum = 0;
  let lufsCount = 0;
  let overrunRows = 0;
  let clippingOrSilenceRows = 0;

  for (const entry of entries) {
    if (!entry.audio_file || !entry.audio_file.trim()) continue;
    const expectedText = (
      entry.is_translated && entry.translated_text.trim()
        ? entry.translated_text
        : entry.original_text
    ).trim();
    const wordDiff =
      entry.transcribed_text && entry.transcribed_text.trim()
        ? computeWordDiff(expectedText, entry.transcribed_text.trim())
        : null;
    const verificationScore =
      typeof entry.verification_score === 'number'
        ? entry.verification_score
        : wordDiff
          ? wordDiff.similarityPct / 100
          : null;
    if (verificationScore !== null) {
      verSum += verificationScore * 100;
      verCount += 1;
    }

    const lufs = typeof entry.audio_lufs === 'number' ? entry.audio_lufs : null;
    if (lufs !== null) {
      lufsSum += lufs;
      lufsCount += 1;
    }
    const lufsDelta = lufs !== null ? Number((lufs - targetLufs).toFixed(1)) : null;

    if (entry.timing_quality === 'too-long' || entry.timing_quality === 'needs-speedup') {
      overrunRows += 1;
    }
    if (entry.audio_quality === 'critical' || entry.audio_quality === 'warning') {
      clippingOrSilenceRows += 1;
    }

    rows.push({
      index: entry.index,
      rowKey: getDubbingRowKey(entry),
      lufs,
      lufsDelta,
      silenceRatio: typeof entry.audio_silence_ratio === 'number' ? entry.audio_silence_ratio : null,
      peakDb: typeof entry.audio_peak_db === 'number' ? entry.audio_peak_db : null,
      verificationScore,
      wordSimilarityPct: wordDiff ? wordDiff.similarityPct : null,
      timingQuality: entry.timing_quality ?? null,
      audioQuality: entry.audio_quality ?? null,
      issues: [...(entry.audio_quality_issues ?? [])],
    });
  }

  return {
    totalDubbed: rows.length,
    verifiedCount: verCount,
    avgVerificationPct: verCount > 0 ? Number((verSum / verCount).toFixed(1)) : null,
    avgLufs: lufsCount > 0 ? Number((lufsSum / lufsCount).toFixed(1)) : null,
    overrunRows,
    clippingOrSilenceRows,
    rows,
  };
}
