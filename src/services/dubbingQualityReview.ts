import type { SubtitleQaIssue } from './subtitleQa.ts';
import type { SubtitleEntry } from '../types/index.ts';
import {
  assessDubbingEntryDiagnostics,
  getSubtitleSlotDurationSeconds,
  resolveEntrySpeakerName,
} from './dubbingQueue.ts';

export type DubbingReviewSeverity = 'error' | 'warning';
export type DubbingReviewCategory =
  | 'generation'
  | 'timing'
  | 'audio'
  | 'verification'
  | 'subtitle-quality'
  | 'not-generated';

export interface DubbingQualityReviewItem {
  index: number;
  speaker: string;
  voice: string;
  severity: DubbingReviewSeverity;
  category: DubbingReviewCategory;
  summary: string;
  hasAudio: boolean;
  repairable: boolean;
  similarityPct: number | null;
  speakerSimilarityPct?: number | null;
  lufs: number | null;
  snrDb: number | null;
}

export type DubbingReviewFilter =
  | 'all'
  | 'errors'
  | 'warnings'
  | 'not-ready'
  | 'subtitle-quality';

export type DubbingReviewSort = 'severity' | 'row' | 'speaker';

/**
 * Parses timestamps like `HH:MM:SS,mmm`, `HH:MM:SS.mmm`, or `H:MM:SS.cc` into milliseconds.
 */
export function parseSubtitleTimestampMs(raw: string): number | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{1,2}):([0-5]?\d):([0-5]?\d)([.,](\d{1,3}))?$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const fracRaw = match[5] ?? '0';
  const fracMs =
    fracRaw.length === 1
      ? Number(fracRaw) * 100
      : fracRaw.length === 2
        ? Number(fracRaw) * 10
        : Number(fracRaw);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }
  return ((hours * 3600 + minutes * 60 + seconds) * 1000) + fracMs;
}

/**
 * Formats milliseconds back into SRT (`00:00:01,250`), VTT (`00:00:01.250`), or ASS (`0:00:01.25`).
 */
export function formatSubtitleTimestampMs(ms: number, templateTime?: string): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;

  if (templateTime && /^\d:\d{2}:\d{2}\.\d{2}$/.test(templateTime.trim())) {
    const cs = Math.floor(millis / 10);
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }
  const sep = templateTime?.includes('.') && !templateTime.includes(',') ? '.' : ',';
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}${sep}${String(millis).padStart(3, '0')}`;
}

/**
 * Builds deduplicated actionable quality review rows combining dubbing audio/ASR/timing checks and Subtitle QA.
 */
export function collectDubbingQualityReviewItems(
  entries: readonly SubtitleEntry[],
  qaIssuesByRow?: ReadonlyMap<number, SubtitleQaIssue[]>
): DubbingQualityReviewItem[] {
  const items: DubbingQualityReviewItem[] = [];

  for (const entry of entries) {
    const speaker = resolveEntrySpeakerName(entry, 'Default', false);
    const voice = entry.voice_name?.trim() || 'default';
    const rowQa = qaIssuesByRow?.get(entry.index) ?? [];
    const diag = assessDubbingEntryDiagnostics(entry, { qaIssues: rowQa });
    const hasAudio = diag.hasAudio;
    const simPct = diag.similarityPct;
    const speakerSimilarityPct =
      typeof entry.speaker_similarity === 'number' && Number.isFinite(entry.speaker_similarity)
        ? Math.round(entry.speaker_similarity * 100)
        : null;
    const lufs = typeof entry.audio_lufs === 'number' ? Number(entry.audio_lufs.toFixed(1)) : null;
    const snrDb = typeof entry.audio_snr_db === 'number' ? Math.round(entry.audio_snr_db) : null;

    if (diag.hasGenerationFailure) {
      items.push({
        index: entry.index,
        speaker,
        voice,
        severity: 'error',
        category: 'generation',
        summary: diag.dubError || 'Generation failed',
        hasAudio,
        repairable: true,
        similarityPct: simPct,
        speakerSimilarityPct,
        lufs,
        snrDb,
      });
      continue;
    }

    if (!hasAudio) {
      items.push({
        index: entry.index,
        speaker,
        voice,
        severity: 'warning',
        category: 'not-generated',
        summary: 'Dubbed audio not generated yet',
        hasAudio: false,
        repairable: true,
        similarityPct: null,
        lufs: null,
        snrDb: null,
      });
      continue;
    }

    if (diag.isOverrunError) {
      const slot = getSubtitleSlotDurationSeconds(entry);
      const dur = entry.audio_duration ?? 0;
      items.push({
        index: entry.index,
        speaker,
        voice,
        severity: 'error',
        category: 'timing',
        summary: `Audio ${dur.toFixed(2)}s exceeds slot ${slot.toFixed(2)}s (>1.5x)`,
        hasAudio: true,
        repairable: true,
        similarityPct: simPct,
        lufs,
        snrDb,
      });
    } else if (diag.isOverrunWarning) {
      const slot = getSubtitleSlotDurationSeconds(entry);
      const dur = entry.audio_duration ?? 0;
      items.push({
        index: entry.index,
        speaker,
        voice,
        severity: 'warning',
        category: 'timing',
        summary: `Audio ${dur.toFixed(2)}s slightly longer than slot ${slot.toFixed(2)}s`,
        hasAudio: true,
        repairable: true,
        similarityPct: simPct,
        lufs,
        snrDb,
      });
    }

    if (diag.hasAudioQualityIssue) {
      items.push({
        index: entry.index,
        speaker,
        voice,
        severity: diag.isAudioCritical ? 'error' : 'warning',
        category: 'audio',
        summary:
          entry.audio_quality_issues?.join(', ') || `Audio quality: ${entry.audio_quality}`,
        hasAudio: true,
        repairable: true,
        similarityPct: simPct,
        lufs,
        snrDb,
      });
    }

    if (diag.isLowVerification && simPct !== null) {
      items.push({
        index: entry.index,
        speaker,
        voice,
        severity: simPct < 55 ? 'error' : 'warning',
        category: 'verification',
        summary: `ASR word fidelity low (${simPct}%)`,
        hasAudio: true,
        repairable: true,
        similarityPct: simPct,
        speakerSimilarityPct,
        lufs,
        snrDb,
      });
    }

    if (speakerSimilarityPct !== null && speakerSimilarityPct < 55) {
      items.push({
        index: entry.index,
        speaker,
        voice,
        severity: 'warning',
        category: 'verification',
        summary: `Speaker timbre similarity low (${speakerSimilarityPct}%)`,
        hasAudio: true,
        repairable: true,
        similarityPct: simPct,
        speakerSimilarityPct,
        lufs,
        snrDb,
      });
    }

    if (diag.qaIssueCount > 0) {
      const hasErr = rowQa.some((q) => q.severity === 'error');
      items.push({
        index: entry.index,
        speaker,
        voice,
        severity: hasErr ? 'error' : 'warning',
        category: 'subtitle-quality',
        summary: rowQa
          .map((q) => (q.detail ? `${q.kind} (${q.detail})` : q.kind))
          .join('; '),
        hasAudio,
        repairable: false,
        similarityPct: simPct,
        lufs,
        snrDb,
      });
    }
  }

  return items;
}

export function filterAndSortQualityReviewItems(
  items: readonly DubbingQualityReviewItem[],
  filter: DubbingReviewFilter,
  query: string,
  sort: DubbingReviewSort
): DubbingQualityReviewItem[] {
  const q = query.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (filter === 'errors' && item.severity !== 'error') return false;
    if (filter === 'warnings' && item.severity !== 'warning') return false;
    if (filter === 'not-ready' && item.category !== 'not-generated') return false;
    if (filter === 'subtitle-quality' && item.category !== 'subtitle-quality') return false;
    if (!q) return true;
    return (
      `#${item.index}`.includes(q) ||
      item.speaker.toLowerCase().includes(q) ||
      item.voice.toLowerCase().includes(q) ||
      item.summary.toLowerCase().includes(q)
    );
  });

  return [...filtered].sort((a, b) => {
    if (sort === 'row') return a.index - b.index;
    if (sort === 'speaker') {
      return a.speaker.localeCompare(b.speaker) || a.index - b.index;
    }
    const sevDiff = (a.severity === 'error' ? 0 : 1) - (b.severity === 'error' ? 0 : 1);
    return sevDiff || a.index - b.index;
  });
}
