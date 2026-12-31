import type { SubtitleQaIssue } from './subtitleQa.ts';
import type {
  MediaBoundariesResult,
  MediaBoundaryMarker,
  SubtitleEntry,
} from '../types/index.ts';
import { assessDubbingEntryDiagnostics, type TimelineBlockLayout } from './dubbingQueue.ts';
import { getActiveDubbingText } from '../utils/dubbingSettings.ts';

export type TimelineFilterMode = 'all' | 'missing' | 'overrun' | 'issues';
export type TimelineStatusKind = 'missing' | 'ok' | 'warning' | 'error';

export interface TimelineRichBlock extends TimelineBlockLayout {
  textPreview: string;
  dubStatus: string | null;
  dubError: string | null;
  qaIssueCount: number;
  status: TimelineStatusKind;
  audioEndSec: number | null;
  overrunSec: number;
}

export interface TimelineSpeakerLane {
  speaker: string;
  colorIndex: number;
  blocks: TimelineRichBlock[];
  dubbedCount: number;
  issueCount: number;
}

export interface TimelineRulerTick {
  sec: number;
  label: string;
  major: boolean;
}

export interface MinimapBucket {
  status: TimelineStatusKind;
  hasBlock: boolean;
  hasSelected: boolean;
  hasPlaying: boolean;
}

const RULER_STEPS_SEC = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800];

/**
 * Formats seconds into a compact timeline ruler label (`MM:SS`, `H:MM:SS`, or `MM:SS.d`).
 */
export function formatTimelineClock(seconds: number, showTenths: boolean = false): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const wholeTenths = Math.round(safe * 10);
  const tenths = wholeTenths % 10;
  const totalWholeSec = showTenths ? Math.floor(wholeTenths / 10) : Math.round(safe);
  const hours = Math.floor(totalWholeSec / 3600);
  const minutes = Math.floor((totalWholeSec % 3600) / 60);
  const secs = totalWholeSec % 60;

  const base =
    hours > 0
      ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      : `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return showTenths ? `${base}.${tenths}` : base;
}

/**
 * Enriches base timeline layout blocks with text previews, QA issue counts, and unified visual status.
 */
export function buildTimelineRichBlocks(
  blocks: readonly TimelineBlockLayout[],
  entries: readonly SubtitleEntry[],
  qaIssuesByRow?: ReadonlyMap<number, SubtitleQaIssue[]>
): TimelineRichBlock[] {
  const entryByIndex = new Map<number, SubtitleEntry>();
  for (const entry of entries) {
    entryByIndex.set(entry.index, entry);
  }

  return blocks.map((block) => {
    const entry = entryByIndex.get(block.index);
    const rawText = entry ? getActiveDubbingText(entry).replace(/\s+/g, ' ').trim() : '';
    const textPreview = rawText.length > 90 ? `${rawText.slice(0, 87)}...` : rawText;
    const diag = assessDubbingEntryDiagnostics(entry, {
      qaIssues: qaIssuesByRow?.get(block.index),
      overrunRatio: block.overrunRatio,
      hasOverlap: block.hasOverlap,
      hasAudioOverride: block.hasAudio,
      timingQualityOverride: block.timingQuality,
      audioQualityOverride: block.audioQuality,
    });
    const dubStatus = diag.dubStatus;
    const dubError = diag.dubError;
    const qaIssueCount = diag.qaIssueCount;
    const status: TimelineStatusKind = diag.timelineStatus;

    const audioEndSec =
      block.audioSec !== null && block.audioSec > 0
        ? Number((block.startSec + block.audioSec).toFixed(3))
        : null;
    const overrunSec =
      block.audioSec !== null && block.audioSec > block.slotSec
        ? Number((block.audioSec - block.slotSec).toFixed(3))
        : 0;

    return {
      ...block,
      textPreview,
      dubStatus,
      dubError,
      qaIssueCount,
      status,
      audioEndSec,
      overrunSec,
    };
  });
}

/**
 * Checks whether a timeline block matches the selected quick-filter pill.
 */
export function matchesTimelineFilter(
  block: TimelineRichBlock,
  filter: TimelineFilterMode
): boolean {
  switch (filter) {
    case 'missing':
      return !block.hasAudio;
    case 'overrun':
      return (
        (block.overrunRatio !== null && block.overrunRatio > 1.05) ||
        block.timingQuality === 'too-long' ||
        block.timingQuality === 'needs-speedup'
      );
    case 'issues':
      return (
        block.status === 'error' ||
        block.status === 'warning' ||
        block.hasOverlap ||
        block.qaIssueCount > 0
      );
    case 'all':
    default:
      return true;
  }
}

/**
 * Groups blocks into speaker swimlanes in order of first appearance.
 */
export function groupTimelineBySpeaker(
  blocks: readonly TimelineRichBlock[]
): TimelineSpeakerLane[] {
  const lanes = new Map<string, TimelineSpeakerLane>();
  let nextColor = 0;

  for (const block of blocks) {
    const speaker = block.speaker || 'Narrator';
    let lane = lanes.get(speaker);
    if (!lane) {
      lane = {
        speaker,
        colorIndex: nextColor % 6,
        blocks: [],
        dubbedCount: 0,
        issueCount: 0,
      };
      nextColor += 1;
      lanes.set(speaker, lane);
    }
    lane.blocks.push(block);
    if (block.hasAudio) lane.dubbedCount += 1;
    if (block.status === 'error' || block.status === 'warning' || block.hasOverlap) {
      lane.issueCount += 1;
    }
  }

  return Array.from(lanes.values());
}

/**
 * Filters blocks intersecting the active time viewport `[viewStartSec, viewEndSec]` (including audio tail).
 */
export function filterBlocksInWindow(
  blocks: readonly TimelineRichBlock[],
  viewStartSec: number,
  viewEndSec: number
): TimelineRichBlock[] {
  const span = Math.max(0.1, viewEndSec - viewStartSec);
  const pad = span * 0.02;
  const minBound = viewStartSec - pad;
  const maxBound = viewEndSec + pad;

  return blocks.filter((block) => {
    const visualEnd = Math.max(block.endSec, block.audioEndSec ?? block.endSec);
    return visualEnd >= minBound && block.startSec <= maxBound;
  });
}

/**
 * Computes evenly spaced major and minor ruler ticks for the current viewport.
 */
export function computeTimelineRulerTicks(
  viewStartSec: number,
  viewEndSec: number,
  widthPx: number
): TimelineRulerTick[] {
  const span = Math.max(0.1, viewEndSec - viewStartSec);
  const safeWidth = Math.max(120, widthPx);
  const targetMajorCount = Math.max(3, Math.floor(safeWidth / 95));
  const rawStep = span / targetMajorCount;
  const majorStep =
    RULER_STEPS_SEC.find((step) => step >= rawStep) ??
    RULER_STEPS_SEC[RULER_STEPS_SEC.length - 1];
  const minorStep = majorStep >= 2 ? majorStep / 2 : majorStep;
  const showTenths = majorStep < 2;

  const ticks: TimelineRulerTick[] = [];
  const firstStepIdx = Math.floor(viewStartSec / minorStep);
  const lastStepIdx = Math.ceil(viewEndSec / minorStep);

  for (let i = firstStepIdx; i <= lastStepIdx; i += 1) {
    const sec = Number((i * minorStep).toFixed(4));
    if (sec < viewStartSec - 1e-6 || sec > viewEndSec + 1e-6 || sec < 0) continue;
    const isMajor =
      minorStep === majorStep || Math.abs(Math.round(sec / majorStep) * majorStep - sec) < 1e-4;
    ticks.push({
      sec,
      label: isMajor ? formatTimelineClock(sec, showTenths) : '',
      major: isMajor,
    });
  }

  return ticks;
}

/**
 * Computes a clamped `[startSec, spanSec]` zoom window anchored around `anchorRatio` (0..1).
 */
export function computeZoomWindowAroundAnchor(opts: {
  totalDurationSec: number;
  currentStartSec: number;
  currentSpanSec: number;
  targetSpanSec: number;
  anchorRatio?: number;
}): { startSec: number; spanSec: number } {
  const total = Math.max(0.5, opts.totalDurationSec);
  const minSpan = Math.min(total, 2);
  const nextSpan = Math.max(minSpan, Math.min(total, opts.targetSpanSec));
  const ratio = Math.max(0, Math.min(1, opts.anchorRatio ?? 0.5));
  const anchorTime = opts.currentStartSec + opts.currentSpanSec * ratio;
  const rawStart = anchorTime - nextSpan * ratio;
  const maxStart = Math.max(0, total - nextSpan);
  const nextStart = Math.max(0, Math.min(maxStart, rawStart));
  return {
    startSec: Number(nextStart.toFixed(3)),
    spanSec: Number(nextSpan.toFixed(3)),
  };
}

/**
 * Computes a comfortable viewport window centered around a single target block.
 */
export function computeFitWindowForBlock(
  block: Pick<TimelineRichBlock, 'startSec' | 'endSec' | 'audioEndSec'>,
  totalDurationSec: number
): { startSec: number; spanSec: number } {
  const total = Math.max(0.5, totalDurationSec);
  const blockEnd = Math.max(block.endSec, block.audioEndSec ?? block.endSec);
  const blockLen = Math.max(0.5, blockEnd - block.startSec);
  const desiredSpan = Math.min(total, Math.max(10, blockLen * 6));
  const center = (block.startSec + blockEnd) / 2;
  const maxStart = Math.max(0, total - desiredSpan);
  const startSec = Math.max(0, Math.min(maxStart, center - desiredSpan / 2));
  return {
    startSec: Number(startSec.toFixed(3)),
    spanSec: Number(desiredSpan.toFixed(3)),
  };
}

const STATUS_SEVERITY_RANK: Record<TimelineStatusKind, number> = {
  missing: 0,
  ok: 1,
  warning: 2,
  error: 3,
};

/**
 * Aggregates all timeline blocks into fixed pixel buckets for fast canvas minimap rendering.
 */
export function computeMinimapBuckets(
  blocks: readonly TimelineRichBlock[],
  totalDurationSec: number,
  bucketCount: number,
  selectedSet: ReadonlySet<number>,
  playingRowIndex: number | null
): MinimapBucket[] {
  const count = Math.max(1, Math.floor(bucketCount));
  const buckets: MinimapBucket[] = Array.from({ length: count }, () => ({
    status: 'missing',
    hasBlock: false,
    hasSelected: false,
    hasPlaying: false,
  }));

  if (totalDurationSec <= 0 || blocks.length === 0) return buckets;

  for (const block of blocks) {
    const visualEnd = Math.max(block.endSec, block.audioEndSec ?? block.endSec);
    const startIdx = Math.max(
      0,
      Math.min(count - 1, Math.floor((block.startSec / totalDurationSec) * count))
    );
    const endIdx = Math.max(
      startIdx,
      Math.min(count - 1, Math.floor((visualEnd / totalDurationSec) * count))
    );
    const isSel = selectedSet.has(block.index);
    const isPlay = playingRowIndex === block.index;

    for (let i = startIdx; i <= endIdx; i += 1) {
      const b = buckets[i];
      if (!b.hasBlock || STATUS_SEVERITY_RANK[block.status] > STATUS_SEVERITY_RANK[b.status]) {
        b.status = block.status;
      }
      b.hasBlock = true;
      if (isSel) b.hasSelected = true;
      if (isPlay) b.hasPlaying = true;
    }
  }

  return buckets;
}

export interface VisibleBoundaryMarkers {
  silences: Array<{ startSec: number; endSec: number; durationSec: number }>;
  scenes: number[];
}

/**
 * Projects FFmpeg silence intervals and scene cuts into the active timeline viewport.
 */
export function filterBoundaryMarkersInWindow(
  boundaries: Pick<MediaBoundariesResult, 'silences' | 'scenes'> | null | undefined,
  viewStartSec: number,
  viewEndSec: number
): VisibleBoundaryMarkers {
  if (!boundaries) return { silences: [], scenes: [] };
  const silences: Array<{ startSec: number; endSec: number; durationSec: number }> = [];
  for (const s of boundaries.silences ?? []) {
    const startSec = Number(s.time_sec);
    const dur = Number(s.duration_sec ?? 0);
    if (!Number.isFinite(startSec) || !Number.isFinite(dur) || dur <= 0) continue;
    const endSec = startSec + dur;
    if (endSec < viewStartSec || startSec > viewEndSec) continue;
    silences.push({ startSec, endSec, durationSec: dur });
  }
  const scenes: number[] = [];
  for (const sc of boundaries.scenes ?? []) {
    const t = Number(sc.time_sec);
    if (!Number.isFinite(t) || t < viewStartSec || t > viewEndSec) continue;
    scenes.push(t);
  }
  return { silences, scenes };
}

/**
 * Snaps a candidate timestamp to the nearest silence start/end or scene cut within `thresholdSec`.
 */
export function snapTimeToBoundary(
  timeSec: number,
  boundaries: Pick<MediaBoundariesResult, 'silences' | 'scenes'> | null | undefined,
  thresholdSec: number
): number {
  if (!boundaries || !Number.isFinite(timeSec) || !Number.isFinite(thresholdSec) || thresholdSec <= 0) {
    return timeSec;
  }
  let best = timeSec;
  let bestDist = thresholdSec;
  const consider = (marker: number) => {
    if (!Number.isFinite(marker) || marker < 0) return;
    const dist = Math.abs(marker - timeSec);
    if (dist <= bestDist) {
      bestDist = dist;
      best = marker;
    }
  };
  for (const s of (boundaries.silences ?? []) as readonly MediaBoundaryMarker[]) {
    consider(s.time_sec);
    if (typeof s.duration_sec === 'number' && s.duration_sec > 0) {
      consider(s.time_sec + s.duration_sec);
    }
  }
  for (const sc of (boundaries.scenes ?? []) as readonly MediaBoundaryMarker[]) {
    consider(sc.time_sec);
  }
  return Number(best.toFixed(3));
}
