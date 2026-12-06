import type { AudioTakeEntry, SubtitleEntry, VoiceProfile } from '../types/index.ts';
import type { SubtitleQaIssue } from './subtitleQa.ts';
import { getActiveDubbingText } from '../utils/dubbingSettings.ts';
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

export function resolveEntrySpeakerName(
  entry: Pick<SubtitleEntry, 'speaker' | 'style_name'>,
  fallback: string = 'Default',
  includeStyleName: boolean = true
): string {
  const speaker = entry.speaker?.trim();
  if (speaker) return speaker;
  if (includeStyleName) {
    const style = entry.style_name?.trim();
    if (style) return style;
  }
  return fallback;
}

export interface DubbingEntryDiagnostics {
  hasAudio: boolean;
  dubStatus: string | null;
  dubError: string | null;
  hasGenerationFailure: boolean;
  isOverrunError: boolean;
  isOverrunWarning: boolean;
  hasTimingIssue: boolean;
  isAudioCritical: boolean;
  isAudioWarning: boolean;
  hasAudioQualityIssue: boolean;
  similarityPct: number | null;
  isLowVerification: boolean;
  qaIssues: readonly SubtitleQaIssue[];
  qaIssueCount: number;
  timelineStatus: 'missing' | 'ok' | 'warning' | 'error';
}

export function assessDubbingEntryDiagnostics(
  entry?: SubtitleEntry,
  options?: {
    qaIssues?: readonly SubtitleQaIssue[];
    overrunRatio?: number | null;
    hasOverlap?: boolean;
    hasAudioOverride?: boolean;
    timingQualityOverride?: string | null;
    audioQualityOverride?: string | null;
  }
): DubbingEntryDiagnostics {
  const hasAudio = options?.hasAudioOverride ?? Boolean(entry?.audio_file?.trim());
  const dubStatus = entry?.dub_status ?? null;
  const dubError = entry?.dub_error?.trim() || null;
  const timingQuality = options?.timingQualityOverride !== undefined
    ? options.timingQualityOverride
    : (entry?.timing_quality ?? null);
  const audioQuality = options?.audioQualityOverride !== undefined
    ? options.audioQualityOverride
    : (entry?.audio_quality ?? null);

  const hasGenerationFailure = dubStatus === 'failed' || Boolean(dubError);
  const isOverrunError = timingQuality === 'too-long';
  const isOverrunWarning = timingQuality === 'needs-speedup';
  const hasTimingIssue = isOverrunError || isOverrunWarning;
  const isAudioCritical = audioQuality === 'critical';
  const isAudioWarning = audioQuality === 'warning';
  const hasAudioQualityIssue = isAudioCritical || isAudioWarning;
  const similarityPct =
    typeof entry?.verification_score === 'number'
      ? Math.round(entry.verification_score * 100)
      : null;
  const isLowVerification = typeof similarityPct === 'number' && similarityPct < 75;
  const qaIssues = options?.qaIssues ?? [];
  const qaIssueCount = qaIssues.length;

  let timelineStatus: 'missing' | 'ok' | 'warning' | 'error' = 'missing';
  if (hasGenerationFailure || isOverrunError || isAudioCritical) {
    timelineStatus = 'error';
  } else if (hasAudio) {
    const hasOverrunRatio =
      options?.overrunRatio !== null &&
      options?.overrunRatio !== undefined &&
      options.overrunRatio > 1.05;
    if (
      isOverrunWarning ||
      Boolean(options?.hasOverlap) ||
      hasOverrunRatio ||
      isAudioWarning ||
      qaIssueCount > 0
    ) {
      timelineStatus = 'warning';
    } else {
      timelineStatus = 'ok';
    }
  }

  return {
    hasAudio,
    dubStatus,
    dubError,
    hasGenerationFailure,
    isOverrunError,
    isOverrunWarning,
    hasTimingIssue,
    isAudioCritical,
    isAudioWarning,
    hasAudioQualityIssue,
    similarityPct,
    isLowVerification,
    qaIssues,
    qaIssueCount,
    timelineStatus,
  };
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
      speaker: resolveEntrySpeakerName(entry, 'Narrator'),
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
    const speaker = resolveEntrySpeakerName(entry, 'Default');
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
    const rowSpeaker = resolveEntrySpeakerName(entry, 'Default').toLowerCase();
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
    const diag = assessDubbingEntryDiagnostics(entry);
    if (!diag.hasAudio) continue;
    const expectedText = getActiveDubbingText(entry).trim();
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

    if (diag.hasTimingIssue) {
      overrunRows += 1;
    }
    if (diag.hasAudioQualityIssue) {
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

export interface DubbingProgressStats {
  completed: number;
  total: number;
  elapsedMs: number;
  remainingMs: number | null;
  estimatedFinishAtMs: number | null;
  avgSecPerItem: number | null;
  avgWordsPerSec: number | null;
  remainingWords: number | null;
}

export interface DubbingTextWeight {
  words: number;
  chars: number;
  units: number;
}

export interface DubbingTimingSample {
  units: number;
  durationMs: number;
}

const BASE_OVERHEAD_UNITS_PER_LINE = 25;

/**
 * Estimates relative TTS synthesis workload for a subtitle line from its word and non-space character counts.
 */
export function estimateSubtitleTextWeight(text: string): DubbingTextWeight {
  const trimmed = text.trim();
  if (!trimmed) {
    return { words: 0, chars: 0, units: 0 };
  }
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  const chars = trimmed.replace(/\s+/g, '').length;
  const units = Math.max(4, chars + words * 3);
  return { words, chars, units };
}

/**
 * Formats millisecond durations into compact human-readable spans (`42s`, `12m 05s`, `1h 24m`).
 */
export function formatCompactDuration(ms: number): string {
  const safeSec = Math.max(0, Math.round(ms / 1000));
  if (safeSec < 60) {
    return `${safeSec}s`;
  }
  const totalMinutes = Math.floor(safeSec / 60);
  const seconds = safeSec % 60;
  if (totalMinutes < 60) {
    return seconds > 0 ? `${totalMinutes}m ${String(seconds).padStart(2, '0')}s` : `${totalMinutes}m`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours}h ${String(minutes).padStart(2, '0')}m` : `${hours}h`;
}

/**
 * Computes text-length-aware dubbing ETA metrics using fixed per-line overhead + word/char workload
 * and bounded linear regression over completed samples when available.
 */
export function computeDubbingProgressStats(params: {
  completed: number;
  total: number;
  activeElapsedMs: number;
  emaMsPerItem: number | null;
  nowMs: number;
  completedUnits?: number;
  remainingUnits?: number;
  completedWords?: number;
  remainingWords?: number;
  samples?: readonly DubbingTimingSample[];
  concurrency?: number;
}): DubbingProgressStats {
  const total = Math.max(0, Math.floor(params.total));
  const completed = Math.max(0, Math.min(total, Math.floor(params.completed)));
  const elapsedMs = Math.max(0, Math.round(params.activeElapsedMs));
  const remainingCount = Math.max(0, total - completed);
  const remainingWords =
    typeof params.remainingWords === 'number' ? Math.max(0, Math.round(params.remainingWords)) : null;

  if (completed <= 0 || total <= 0) {
    return {
      completed,
      total,
      elapsedMs,
      remainingMs: total === 0 ? 0 : null,
      estimatedFinishAtMs: null,
      avgSecPerItem: null,
      avgWordsPerSec: null,
      remainingWords,
    };
  }

  const cumulativeAvg = elapsedMs / completed;
  const blendedMsPerItem =
    params.emaMsPerItem !== null && params.emaMsPerItem > 0
      ? cumulativeAvg * 0.65 + params.emaMsPerItem * 0.35
      : cumulativeAvg;

  const avgSecPerItem = Number((blendedMsPerItem / 1000).toFixed(1));
  const avgWordsPerSec =
    typeof params.completedWords === 'number' && params.completedWords > 0 && elapsedMs > 0
      ? Number((params.completedWords / (elapsedMs / 1000)).toFixed(1))
      : null;

  let remainingMs: number;
  if (remainingCount === 0) {
    remainingMs = 0;
  } else if (
    typeof params.completedUnits === 'number' &&
    typeof params.remainingUnits === 'number' &&
    params.completedUnits > 0
  ) {
    const completedWork = completed * BASE_OVERHEAD_UNITS_PER_LINE + params.completedUnits;
    const remainingWork = remainingCount * BASE_OVERHEAD_UNITS_PER_LINE + params.remainingUnits;
    const weightedRemainingMs = elapsedMs * (remainingWork / Math.max(1, completedWork));

    const samples = params.samples;
    const concurrency = params.concurrency ?? 1;
    let regressionRemainingMs: number | null = null;
    if (concurrency <= 1 && samples && samples.length >= 4) {
      const n = samples.length;
      let sumU = 0;
      let sumT = 0;
      for (const s of samples) {
        sumU += s.units;
        sumT += s.durationMs;
      }
      const meanU = sumU / n;
      const meanT = sumT / n;
      let sUU = 0;
      let sUT = 0;
      for (const s of samples) {
        const du = s.units - meanU;
        sUU += du * du;
        sUT += du * (s.durationMs - meanT);
      }
      if (sUU > 50 && sUT > 0) {
        const rawSlope = sUT / sUU;
        const slope = Math.max(1, Math.min(5_000, rawSlope));
        const intercept = Math.max(0, Math.min(meanT * 0.9, meanT - slope * meanU));
        regressionRemainingMs = Math.max(
          0,
          remainingCount * intercept + slope * params.remainingUnits
        );
      }
    }

    if (regressionRemainingMs !== null && samples) {
      const regWeight = Math.min(0.8, samples.length / 15);
      remainingMs = Math.round(
        weightedRemainingMs * (1 - regWeight) + regressionRemainingMs * regWeight
      );
    } else {
      remainingMs = Math.round(weightedRemainingMs);
    }
  } else {
    remainingMs = Math.round(blendedMsPerItem * remainingCount);
  }

  const estimatedFinishAtMs = remainingCount === 0 ? params.nowMs : params.nowMs + remainingMs;

  return {
    completed,
    total,
    elapsedMs,
    remainingMs,
    estimatedFinishAtMs,
    avgSecPerItem,
    avgWordsPerSec,
    remainingWords,
  };
}
