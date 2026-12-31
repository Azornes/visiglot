import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Gauge,
  Layers,
  Loader2,
  LocateFixed,
  Magnet,
  Play,
  RotateCcw,
  Scissors,
  SkipForward,
  Square,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import type { MediaBoundariesResult, SubtitleEntry } from '../../types';
import type { DubbingAudioQaSummary, TimelineTrackSummary } from '../../services/dubbingQueue';
import type { SubtitleQaIssue } from '../../services/subtitleQa';
import { formatSubtitleTimestampMs } from '../../services/dubbingQualityReview';
import {
  buildTimelineRichBlocks,
  computeFitWindowForBlock,
  computeMinimapBuckets,
  computeTimelineRulerTicks,
  computeZoomWindowAroundAnchor,
  filterBlocksInWindow,
  filterBoundaryMarkersInWindow,
  formatTimelineClock,
  groupTimelineBySpeaker,
  matchesTimelineFilter,
  snapTimeToBoundary,
  type TimelineFilterMode,
  type TimelineRichBlock,
  type TimelineStatusKind,
} from '../../services/dubbingTimeline';

export interface DubbingTimelineProps {
  entries: readonly SubtitleEntry[];
  timeline: TimelineTrackSummary;
  audioQa: DubbingAudioQaSummary;
  qaIssuesByRow?: ReadonlyMap<number, SubtitleQaIssue[]>;
  videoPath?: string | null;
  selectedIndices: number[];
  playingRowIndex: number | null;
  onJumpToRow: (index: number) => void;
  onSelectRows: (indices: number[]) => void;
  onPlayRowAudio: (index: number) => void;
  onStopPlayback: () => void;
  onUpdateRowTiming: (
    index: number,
    startMs: number,
    endMs: number,
    startTime: string,
    endTime: string
  ) => void;
}

const SPEAKER_ACCENT_VARS = [
  'var(--accent)',
  'var(--c-working)',
  'var(--c-processing)',
  'var(--c-new)',
  'var(--c-awaiting_permission)',
  'var(--c-interrupted)',
] as const;

function getStatusColorVar(status: TimelineStatusKind): string {
  switch (status) {
    case 'error':
      return 'var(--c-errored)';
    case 'warning':
      return 'var(--c-awaiting_permission)';
    case 'ok':
      return 'var(--c-working)';
    case 'missing':
    default:
      return 'var(--border-strong)';
  }
}

export const DubbingTimeline: React.FC<DubbingTimelineProps> = React.memo(({
  entries,
  timeline,
  audioQa,
  qaIssuesByRow,
  videoPath = null,
  selectedIndices,
  playingRowIndex,
  onJumpToRow,
  onSelectRows,
  onPlayRowAudio,
  onStopPlayback,
  onUpdateRowTiming,
}) => {
  const { t } = useTranslation();

  const totalDurationSec = Math.max(0.5, timeline.totalDurationSec);

  const richBlocks = useMemo(
    () => buildTimelineRichBlocks(timeline.blocks, entries, qaIssuesByRow),
    [timeline.blocks, entries, qaIssuesByRow]
  );

  const entryByIndex = useMemo(() => {
    const map = new Map<number, SubtitleEntry>();
    for (const entry of entries) {
      map.set(entry.index, entry);
    }
    return map;
  }, [entries]);

  // Cached pure-Rust quantized waveform peaks (.dat) keyed by audio_file path
  const [peaksByPath, setPeaksByPath] = useState<Record<string, number[]>>({});
  const peaksRequestedRef = useRef<Set<string>>(new Set());

  const visibleAudioPaths = useMemo(() => {
    const paths = new Set<string>();
    for (const entry of entries) {
      const p = entry.audio_file?.trim();
      if (p) paths.add(p);
    }
    return Array.from(paths).slice(0, 80);
  }, [entries]);

  useEffect(() => {
    const pending = visibleAudioPaths.filter((p) => !peaksRequestedRef.current.has(p));
    if (pending.length === 0) return;
    let cancelled = false;
    let cursor = 0;

    const runWorker = async () => {
      while (!cancelled && cursor < pending.length) {
        const path = pending[cursor++];
        peaksRequestedRef.current.add(path);
        try {
          const res = await api.getAudioWaveformPeaks(path, 64);
          if (!cancelled && Array.isArray(res?.peaks) && res.peaks.length > 0) {
            setPeaksByPath((prev) =>
              prev[path] ? prev : { ...prev, [path]: res.peaks }
            );
          }
        } catch {
          // Ignore unavailable files in browser preview or deleted audio clips
        }
      }
    };

    const workers = Array.from({ length: Math.min(4, pending.length) }, () => runWorker());
    void Promise.all(workers);
    return () => {
      cancelled = true;
    };
  }, [visibleAudioPaths]);

  const speakerLanes = useMemo(() => groupTimelineBySpeaker(richBlocks), [richBlocks]);
  const speakerColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const lane of speakerLanes) {
      map.set(lane.speaker, SPEAKER_ACCENT_VARS[lane.colorIndex % SPEAKER_ACCENT_VARS.length]);
    }
    return map;
  }, [speakerLanes]);

  const selectedSet = useMemo(() => new Set(selectedIndices), [selectedIndices]);

  // Filter & view state
  const [filterMode, setFilterMode] = useState<TimelineFilterMode>('all');
  const [viewModeOverride, setViewModeOverride] = useState<'lanes' | 'compact' | null>(null);
  const viewMode: 'lanes' | 'compact' =
    speakerLanes.length <= 1
      ? 'compact'
      : viewModeOverride ?? (speakerLanes.length <= 8 ? 'lanes' : 'compact');
  const [autoFollow, setAutoFollow] = useState(true);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [boundariesState, setBoundariesState] = useState<{
    videoPath: string;
    data: MediaBoundariesResult;
  } | null>(null);
  const [showBoundaries, setShowBoundaries] = useState(false);
  const [snapToBoundaries, setSnapToBoundaries] = useState(true);
  const [loadingBoundaries, setLoadingBoundaries] = useState(false);
  const [boundariesError, setBoundariesError] = useState<string | null>(null);

  const boundaries =
    videoPath && boundariesState?.videoPath === videoPath ? boundariesState.data : null;

  const handleToggleBoundaries = useCallback(async () => {
    if (!videoPath) return;
    if (boundaries) {
      setShowBoundaries((prev) => !prev);
      return;
    }
    setLoadingBoundaries(true);
    setBoundariesError(null);
    try {
      const res = await api.detectMediaBoundaries(videoPath, {
        noiseDb: -35,
        minSilenceSec: 0.6,
        sceneThreshold: 0.35,
      });
      setBoundariesState({ videoPath, data: res });
      setShowBoundaries(true);
    } catch (err) {
      setBoundariesError(
        t('subtitles.dubbingTimelineBoundariesError', {
          error: String(err),
          defaultValue: 'Boundary detection failed: {{error}}',
        })
      );
    } finally {
      setLoadingBoundaries(false);
    }
  }, [boundaries, t, videoPath]);

  // Viewport [viewStartSec, viewSpanSec] — defaults to full duration when null/unzoomed
  const [viewport, setViewport] = useState<{ startSec: number; spanSec: number } | null>(null);
  const viewSpanSec = viewport
    ? Math.min(totalDurationSec, Math.max(Math.min(totalDurationSec, 2), viewport.spanSec))
    : totalDurationSec;
  const viewStartSec = viewport
    ? Math.max(0, Math.min(Math.max(0, totalDurationSec - viewSpanSec), viewport.startSec))
    : 0;
  const viewEndSec = viewStartSec + viewSpanSec;
  const zoomFactor = totalDurationSec / Math.max(0.1, viewSpanSec);
  const isZoomed = zoomFactor > 1.03;

  // Measure track area width for ruler ticks & pixel math
  const trackContainerRef = useRef<HTMLDivElement | null>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [trackWidthPx, setTrackWidthPx] = useState(720);
  const [minimapWidthPx, setMinimapWidthPx] = useState(720);
  const [themeTick, setThemeTick] = useState(0);

  useEffect(() => {
    const el = trackContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40) setTrackWidthPx(rect.width);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode]);

  useEffect(() => {
    const canvas = minimapCanvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 40) setMinimapWidthPx(rect.width);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  // Redraw minimap canvas when active theme preset or attributes change
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return;
    const mo = new MutationObserver(() => setThemeTick((v) => v + 1));
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style', 'class'],
    });
    return () => mo.disconnect();
  }, []);

  // Auto-follow selected row when zoomed in (React derived-on-prop-change pattern)
  const primarySelectedIndex = selectedIndices[0] ?? null;
  const [prevFollowedIndex, setPrevFollowedIndex] = useState<number | null>(primarySelectedIndex);
  if (prevFollowedIndex !== primarySelectedIndex) {
    setPrevFollowedIndex(primarySelectedIndex);
    if (autoFollow && isZoomed && primarySelectedIndex !== null) {
      const block = richBlocks.find((b) => b.index === primarySelectedIndex);
      if (block) {
        const blockEnd = Math.max(block.endSec, block.audioEndSec ?? block.endSec);
        if (block.startSec < viewStartSec || blockEnd > viewEndSec) {
          const center = (block.startSec + blockEnd) / 2;
          const maxStart = Math.max(0, totalDurationSec - viewSpanSec);
          const nextStart = Math.max(0, Math.min(maxStart, center - viewSpanSec / 2));
          setViewport({ startSec: Number(nextStart.toFixed(3)), spanSec: viewSpanSec });
        }
      }
    }
  }

  // Filter counts
  const filterCounts = useMemo(() => {
    let missing = 0;
    let overrun = 0;
    let issues = 0;
    for (const block of richBlocks) {
      if (matchesTimelineFilter(block, 'missing')) missing += 1;
      if (matchesTimelineFilter(block, 'overrun')) overrun += 1;
      if (matchesTimelineFilter(block, 'issues')) issues += 1;
    }
    return { missing, overrun, issues };
  }, [richBlocks]);

  // Draw canvas minimap for ALL blocks (no 120-block limit)
  useEffect(() => {
    const canvas = minimapCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const cssWidth = Math.max(120, Math.floor(minimapWidthPx));
    const cssHeight = 22;
    canvas.width = Math.floor(cssWidth * dpr);
    canvas.height = Math.floor(cssHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const styles = getComputedStyle(canvas);
    const resolveVar = (name: string, fallback: string) =>
      styles.getPropertyValue(name).trim() || fallback;

    const cWorking = resolveVar('--c-working', '#6c9edd');
    const cWarning = resolveVar('--c-awaiting_permission', '#e8823a');
    const cError = resolveVar('--c-errored', '#e0483a');
    const cMissing = resolveVar('--border-strong', '#52504a');
    const cAccent = resolveVar('--accent', '#d97757');
    const cPlaying = resolveVar('--c-new', '#3ecf8e');
    const cProcessing = resolveVar('--c-processing', '#7c6cf0');
    const cDim = resolveVar('--fg-dim', '#8c8a84');

    ctx.clearRect(0, 0, cssWidth, cssHeight);

    if (showBoundaries && boundaries && totalDurationSec > 0) {
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = cDim;
      for (const s of boundaries.silences ?? []) {
        const dur = s.duration_sec ?? 0;
        if (dur <= 0) continue;
        const x = (s.time_sec / totalDurationSec) * cssWidth;
        const w = Math.max(1, (dur / totalDurationSec) * cssWidth);
        ctx.fillRect(x, 0, w, cssHeight);
      }
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = cProcessing;
      for (const sc of boundaries.scenes ?? []) {
        const x = (sc.time_sec / totalDurationSec) * cssWidth;
        ctx.fillRect(x, 0, 1, cssHeight);
      }
    }

    const bucketCount = Math.min(480, Math.max(80, Math.floor(cssWidth / 2)));
    const buckets = computeMinimapBuckets(
      richBlocks,
      totalDurationSec,
      bucketCount,
      selectedSet,
      playingRowIndex
    );
    const bucketW = cssWidth / bucketCount;

    for (let i = 0; i < buckets.length; i += 1) {
      const b = buckets[i];
      if (!b.hasBlock) continue;
      const x = i * bucketW;
      const w = Math.max(1.2, bucketW - 0.3);
      ctx.fillStyle =
        b.status === 'error'
          ? cError
          : b.status === 'warning'
            ? cWarning
            : b.status === 'ok'
              ? cWorking
              : cMissing;
      ctx.globalAlpha = b.status === 'missing' ? 0.65 : 0.9;
      ctx.fillRect(x, 5, w, cssHeight - 10);

      if (b.hasSelected) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = cAccent;
        ctx.fillRect(x, 1, Math.max(2, w), 3);
      }
      if (b.hasPlaying) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = cPlaying;
        ctx.fillRect(x, cssHeight - 4, Math.max(2, w), 3);
      }
    }

    // Dim outside current viewport lens
    ctx.globalAlpha = 1;
    const lensLeft = (viewStartSec / totalDurationSec) * cssWidth;
    const lensRight = (viewEndSec / totalDurationSec) * cssWidth;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
    if (lensLeft > 0) ctx.fillRect(0, 0, lensLeft, cssHeight);
    if (lensRight < cssWidth) ctx.fillRect(lensRight, 0, cssWidth - lensRight, cssHeight);

    // Lens border
    ctx.strokeStyle = cAccent;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      Math.max(0.75, lensLeft + 0.5),
      0.75,
      Math.max(4, lensRight - lensLeft - 1),
      cssHeight - 1.5
    );
  }, [
    boundaries,
    minimapWidthPx,
    playingRowIndex,
    richBlocks,
    selectedSet,
    showBoundaries,
    themeTick,
    totalDurationSec,
    viewEndSec,
    viewStartSec,
  ]);

  const visibleBoundaries = useMemo(
    () => (showBoundaries ? filterBoundaryMarkersInWindow(boundaries, viewStartSec, viewEndSec) : { silences: [], scenes: [] }),
    [boundaries, showBoundaries, viewEndSec, viewStartSec]
  );

  // Visible blocks inside active viewport
  const visibleBlocks = useMemo(
    () => filterBlocksInWindow(richBlocks, viewStartSec, viewEndSec),
    [richBlocks, viewEndSec, viewStartSec]
  );

  const visibleLanes = useMemo(() => {
    if (viewMode !== 'lanes') return [];
    const bySpeaker = new Map<string, TimelineRichBlock[]>();
    for (const block of visibleBlocks) {
      const list = bySpeaker.get(block.speaker) ?? [];
      list.push(block);
      bySpeaker.set(block.speaker, list);
    }
    return speakerLanes.map((lane) => ({
      ...lane,
      visibleBlocks: bySpeaker.get(lane.speaker) ?? [],
    }));
  }, [speakerLanes, viewMode, visibleBlocks]);

  const rulerTicks = useMemo(
    () => computeTimelineRulerTicks(viewStartSec, viewEndSec, trackWidthPx),
    [trackWidthPx, viewEndSec, viewStartSec]
  );

  // Zoom / Pan actions
  const applyZoom = useCallback(
    (scaleMultiplier: number, anchorRatio: number = 0.5) => {
      const next = computeZoomWindowAroundAnchor({
        totalDurationSec,
        currentStartSec: viewStartSec,
        currentSpanSec: viewSpanSec,
        targetSpanSec: viewSpanSec * scaleMultiplier,
        anchorRatio,
      });
      if (next.spanSec >= totalDurationSec - 0.05) {
        setViewport(null);
      } else {
        setViewport(next);
      }
    },
    [totalDurationSec, viewSpanSec, viewStartSec]
  );

  const focusBlock = useCallback(
    (block: TimelineRichBlock) => {
      const next = computeFitWindowForBlock(block, totalDurationSec);
      if (next.spanSec >= totalDurationSec - 0.05) {
        setViewport(null);
      } else {
        setViewport(next);
      }
    },
    [totalDurationSec]
  );

  const handleJumpNextIssue = useCallback(() => {
    const targetMode: TimelineFilterMode = filterMode === 'all' ? 'issues' : filterMode;
    const candidates = richBlocks.filter((b) => matchesTimelineFilter(b, targetMode));
    if (candidates.length === 0) return;
    const current = primarySelectedIndex ?? -1;
    const nextBlock = candidates.find((b) => b.index > current) ?? candidates[0];
    onJumpToRow(nextBlock.index);
    if (isZoomed) {
      focusBlock(nextBlock);
    }
  }, [filterMode, focusBlock, isZoomed, onJumpToRow, primarySelectedIndex, richBlocks]);

  // Minimap pointer pan/scrub
  const handleMinimapPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = minimapCanvasRef.current;
    if (!canvas) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const clickRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const clickSec = clickRatio * totalDurationSec;
    const insideLens = clickSec >= viewStartSec && clickSec <= viewEndSec;
    const grabOffsetSec = insideLens ? clickSec - viewStartSec : viewSpanSec / 2;

    const updateFromClientX = (clientX: number) => {
      const r = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const pointerSec = r * totalDurationSec;
      const maxStart = Math.max(0, totalDurationSec - viewSpanSec);
      const nextStart = Math.max(0, Math.min(maxStart, pointerSec - grabOffsetSec));
      if (isZoomed) {
        setViewport({ startSec: Number(nextStart.toFixed(3)), spanSec: viewSpanSec });
      } else {
        // When at 100%, clicking minimap jumps to closest block at that timestamp
        let closest: TimelineRichBlock | null = null;
        let bestDist = Infinity;
        for (const b of richBlocks) {
          const mid = (b.startSec + b.endSec) / 2;
          const dist = Math.abs(mid - pointerSec);
          if (dist < bestDist) {
            bestDist = dist;
            closest = b;
          }
        }
        if (closest) onJumpToRow(closest.index);
      }
    };

    updateFromClientX(e.clientX);

    const onMove = (moveEvt: PointerEvent) => updateFromClientX(moveEvt.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Track wheel zoom/pan
  const handleTrackWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const container = trackContainerRef.current;
    if (!container) return;

    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const rect = container.getBoundingClientRect();
      const anchorRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const factor = e.deltaY < 0 ? 0.72 : 1.38;
      applyZoom(factor, anchorRatio);
      return;
    }

    const panDeltaPx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
    if (isZoomed && panDeltaPx !== 0) {
      e.preventDefault();
      const deltaSec = (panDeltaPx / Math.max(120, trackWidthPx)) * viewSpanSec;
      const maxStart = Math.max(0, totalDurationSec - viewSpanSec);
      const nextStart = Math.max(0, Math.min(maxStart, viewStartSec + deltaSec));
      setViewport({ startSec: Number(nextStart.toFixed(3)), spanSec: viewSpanSec });
    }
  };

  // Drag empty track background to pan
  const [isPanning, setIsPanning] = useState(false);
  const handleTrackBackgroundPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isZoomed || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button[data-timeline-block="true"]')) return;
    e.preventDefault();
    const startX = e.clientX;
    const initialStart = viewStartSec;
    setIsPanning(true);

    const onMove = (moveEvt: PointerEvent) => {
      const dx = moveEvt.clientX - startX;
      const deltaSec = -(dx / Math.max(120, trackWidthPx)) * viewSpanSec;
      const maxStart = Math.max(0, totalDurationSec - viewSpanSec);
      const nextStart = Math.max(0, Math.min(maxStart, initialStart + deltaSec));
      setViewport({ startSec: Number(nextStart.toFixed(3)), spanSec: viewSpanSec });
    };
    const onUp = () => {
      setIsPanning(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Edge trim drag state
  const [trimDrag, setTrimDrag] = useState<{
    index: number;
    edge: 'start' | 'end';
    startSec: number;
    endSec: number;
  } | null>(null);

  const startEdgeTrim = (
    e: React.PointerEvent<HTMLSpanElement>,
    block: TimelineRichBlock,
    edge: 'start' | 'end'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const container = trackContainerRef.current;
    if (!container) return;
    const widthPx = Math.max(120, container.getBoundingClientRect().width);
    const initialX = e.clientX;
    const initialStart = block.startSec;
    const initialEnd = block.endSec;
    let latestStart = initialStart;
    let latestEnd = initialEnd;

    setTrimDrag({ index: block.index, edge, startSec: initialStart, endSec: initialEnd });

    const onMove = (moveEvt: PointerEvent) => {
      const dx = moveEvt.clientX - initialX;
      const deltaSec = (dx / widthPx) * viewSpanSec;
      const snapThresholdSec = Math.min(0.45, Math.max(0.08, (10 / widthPx) * viewSpanSec));
      const canSnap = showBoundaries && Boolean(boundaries) && snapToBoundaries && !moveEvt.altKey;
      if (edge === 'start') {
        const rawStart = Number((initialStart + deltaSec).toFixed(3));
        const snapped = canSnap ? snapTimeToBoundary(rawStart, boundaries, snapThresholdSec) : rawStart;
        latestStart = Math.max(0, Math.min(initialEnd - 0.15, snapped));
      } else {
        const rawEnd = Number((initialEnd + deltaSec).toFixed(3));
        const snapped = canSnap ? snapTimeToBoundary(rawEnd, boundaries, snapThresholdSec) : rawEnd;
        latestEnd = Math.max(initialStart + 0.15, snapped);
      }
      setTrimDrag({ index: block.index, edge, startSec: latestStart, endSec: latestEnd });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setTrimDrag(null);
      if (
        Math.abs(latestStart - initialStart) >= 0.02 ||
        Math.abs(latestEnd - initialEnd) >= 0.02
      ) {
        const entry = entryByIndex.get(block.index);
        if (entry) {
          const startMs = Math.round(latestStart * 1000);
          const endMs = Math.round(latestEnd * 1000);
          onUpdateRowTiming(
            block.index,
            startMs,
            endMs,
            formatSubtitleTimestampMs(startMs, entry.start_time),
            formatSubtitleTimestampMs(endMs, entry.end_time)
          );
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Block click / range-select / double-click play
  const handleBlockClick = (e: React.MouseEvent<HTMLButtonElement>, block: TimelineRichBlock) => {
    if (e.shiftKey && primarySelectedIndex !== null) {
      const lo = Math.min(primarySelectedIndex, block.index);
      const hi = Math.max(primarySelectedIndex, block.index);
      const range = richBlocks
        .filter((b) => b.index >= lo && b.index <= hi)
        .map((b) => b.index);
      onSelectRows(range.length > 0 ? range : [block.index]);
      return;
    }
    onJumpToRow(block.index);
  };

  // Active inspected block for footer strip (hovered > active trim > primary selected)
  const inspectedBlock = useMemo(() => {
    const targetIdx = trimDrag?.index ?? hoveredIndex ?? primarySelectedIndex;
    if (targetIdx === null) return richBlocks[0] ?? null;
    const found = richBlocks.find((b) => b.index === targetIdx) ?? richBlocks[0] ?? null;
    if (!found) return null;
    if (trimDrag && trimDrag.index === found.index) {
      return {
        ...found,
        startSec: trimDrag.startSec,
        endSec: trimDrag.endSec,
        slotSec: Math.max(0.15, trimDrag.endSec - trimDrag.startSec),
      };
    }
    return found;
  }, [hoveredIndex, primarySelectedIndex, richBlocks, trimDrag]);

  const pixelsPerSec = trackWidthPx / Math.max(0.1, viewSpanSec);

  const renderTrackBlocks = (blocksToRender: readonly TimelineRichBlock[], compact: boolean) => {
    let sampledBlocks = blocksToRender;
    if (blocksToRender.length > 260 && trackWidthPx > 0) {
      // Sub-pixel LOD culling: collapse dense blocks into ~3px visual buckets when zoomed out
      const bucketBest = new Map<number, { block: TimelineRichBlock; priority: number }>();
      const alwaysKeep: TimelineRichBlock[] = [];
      for (const block of blocksToRender) {
        const isPriority =
          playingRowIndex === block.index ||
          selectedSet.has(block.index) ||
          hoveredIndex === block.index;
        if (isPriority) {
          alwaysKeep.push(block);
          continue;
        }
        const leftPx = ((block.startSec - viewStartSec) / viewSpanSec) * trackWidthPx;
        const bucket = Math.floor(leftPx / 3);
        const priority =
          block.status === 'error' || block.qaIssueCount > 0
            ? 3
            : block.status === 'warning'
              ? 2
              : block.hasAudio
                ? 1
                : 0;
        const existing = bucketBest.get(bucket);
        if (!existing || priority > existing.priority) {
          bucketBest.set(bucket, { block, priority });
        }
      }
      const combined = [...bucketBest.values()].map((entry) => entry.block);
      for (const block of alwaysKeep) {
        if (!combined.some((b) => b.index === block.index)) {
          combined.push(block);
        }
      }
      combined.sort((a, b) => a.startSec - b.startSec);
      sampledBlocks = combined;
    }

    return sampledBlocks.map((rawBlock) => {
      const isTrimmingThis = trimDrag?.index === rawBlock.index;
      const startSec = isTrimmingThis ? trimDrag.startSec : rawBlock.startSec;
      const endSec = isTrimmingThis ? trimDrag.endSec : rawBlock.endSec;

      const leftPct = ((startSec - viewStartSec) / viewSpanSec) * 100;
      const widthPct = ((endSec - startSec) / viewSpanSec) * 100;
      const widthPx = (widthPct / 100) * trackWidthPx;

      const matchesFilter = matchesTimelineFilter(rawBlock, filterMode);
      const isSelected = selectedSet.has(rawBlock.index);
      const isPlaying = playingRowIndex === rawBlock.index;
      const colorVar = getStatusColorVar(rawBlock.status);
      const speakerAccent = speakerColorMap.get(rawBlock.speaker) ?? 'var(--accent)';

      const hasOverrunTail =
        rawBlock.audioSec !== null && rawBlock.audioSec > (endSec - startSec) + 0.04;
      const overrunWidthPct = hasOverrunTail
        ? ((rawBlock.audioSec! - (endSec - startSec)) / viewSpanSec) * 100
        : 0;
      const overrunColor =
        rawBlock.timingQuality === 'too-long'
          ? 'var(--c-errored)'
          : 'var(--c-awaiting_permission)';

      const showTrimHandles =
        !isPanning && (isSelected || hoveredIndex === rawBlock.index) && widthPx >= 24;

      return (
        <React.Fragment key={rawBlock.rowKey}>
          {hasOverrunTail && overrunWidthPct > 0 && (
            <div
              aria-hidden="true"
              style={{
                left: `${leftPct + widthPct}%`,
                width: `${Math.max(0.3, overrunWidthPct)}%`,
                backgroundImage: `repeating-linear-gradient(-45deg, color-mix(in srgb, ${overrunColor} 55%, transparent), color-mix(in srgb, ${overrunColor} 55%, transparent) 3px, color-mix(in srgb, ${overrunColor} 18%, transparent) 3px, color-mix(in srgb, ${overrunColor} 18%, transparent) 6px)`,
                borderColor: overrunColor,
              }}
              className={`absolute top-1.5 bottom-1.5 rounded-e-sm border border-s-0 pointer-events-none ${
                matchesFilter ? 'opacity-90' : 'opacity-20'
              }`}
            />
          )}

          <button
            type="button"
            data-timeline-block="true"
            onClick={(e) => handleBlockClick(e, rawBlock)}
            onDoubleClick={() =>
              isPlaying ? onStopPlayback() : onPlayRowAudio(rawBlock.index)
            }
            onMouseEnter={() => setHoveredIndex(rawBlock.index)}
            onMouseLeave={() => setHoveredIndex((prev) => (prev === rawBlock.index ? null : prev))}
            style={{
              left: `${leftPct}%`,
              width: `${Math.max(0.15, widthPct)}%`,
              minWidth: '3px',
              backgroundColor: rawBlock.hasAudio
                ? `color-mix(in srgb, ${colorVar} 78%, var(--bg))`
                : `color-mix(in srgb, ${colorVar} 55%, var(--bg))`,
              borderColor: isPlaying
                ? 'var(--c-new)'
                : isSelected
                  ? 'var(--accent)'
                  : colorVar,
              borderTopColor: compact ? speakerAccent : undefined,
              borderTopWidth: compact ? '2px' : undefined,
            }}
            className={`group absolute top-1 bottom-1 rounded-sm border text-start overflow-hidden transition-opacity cursor-pointer select-none flex items-center px-1 gap-1 ${
              isPlaying
                ? 'z-30 ring-2 ring-[var(--c-new)] animate-pulse'
                : isSelected
                  ? 'z-20 ring-2 ring-[var(--accent)] shadow-sm'
                  : 'z-10 hover:z-20 hover:brightness-110'
            } ${matchesFilter ? 'opacity-95' : 'opacity-20'}`}
          >
            {showTrimHandles && (
              <span
                role="separator"
                aria-orientation="vertical"
                onPointerDown={(e) => startEdgeTrim(e, rawBlock, 'start')}
                className="absolute start-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-[var(--fg-heading)]/40 z-10"
              />
            )}

            {(() => {
              const audioPath = entryByIndex.get(rawBlock.index)?.audio_file?.trim();
              const peaks = audioPath ? peaksByPath[audioPath] : undefined;
              if (!peaks || peaks.length === 0 || widthPx < 24) return null;
              const barCount = Math.min(peaks.length, Math.max(8, Math.floor(widthPx / 3)));
              const stride = peaks.length / barCount;
              return (
                <svg
                  aria-hidden="true"
                  viewBox={`0 0 ${barCount} 100`}
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none opacity-30"
                  style={{ color: 'var(--fg-heading)' }}
                >
                  {Array.from({ length: barCount }, (_, i) => {
                    const p = peaks[Math.min(peaks.length - 1, Math.floor(i * stride))] ?? 0;
                    const h = Math.max(8, (p / 255) * 90);
                    return (
                      <rect
                        key={i}
                        x={i + 0.12}
                        y={(100 - h) / 2}
                        width={0.76}
                        height={h}
                        fill="currentColor"
                      />
                    );
                  })}
                </svg>
              );
            })()}

            {widthPx >= 28 && (
              <span className="relative z-10 text-[9.5px] font-mono font-semibold text-[var(--fg-heading)] shrink-0 leading-none">
                #{rawBlock.index}
              </span>
            )}
            {widthPx >= 86 && rawBlock.textPreview && (
              <span className="relative z-10 text-[10px] text-[var(--fg)]/90 truncate leading-none">
                {rawBlock.textPreview}
              </span>
            )}

            {showTrimHandles && (
              <span
                role="separator"
                aria-orientation="vertical"
                onPointerDown={(e) => startEdgeTrim(e, rawBlock, 'end')}
                className="absolute end-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-[var(--fg-heading)]/40"
              />
            )}
          </button>
        </React.Fragment>
      );
    });
  };

  return (
    <div className="bg-[var(--bg)] border border-[var(--border)] rounded-md p-2 flex flex-col gap-1.5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[var(--fg-heading)] flex items-center gap-1.5">
            <Gauge size={13} className="text-[var(--accent)]" />
            <span>{t('subtitles.dubbingTimelineTitle')}</span>
          </span>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-[var(--fg-dim)]">
            <span>
              {t('subtitles.dubbingTimelineDuration', {
                sec: timeline.totalDurationSec.toFixed(1),
              })}
            </span>
            {audioQa.avgLufs !== null && (
              <span>
                LUFS: <strong className="text-[var(--fg)]">{audioQa.avgLufs}</strong>
              </span>
            )}
            {audioQa.avgVerificationPct !== null && (
              <span>
                ASR: <strong className="text-[var(--c-working)]">{audioQa.avgVerificationPct}%</strong>
              </span>
            )}
            {timeline.overrunCount > 0 && (
              <span className="text-[var(--c-awaiting_permission)]">
                {t('subtitles.dubbingOverrunsCount', { count: timeline.overrunCount })}
              </span>
            )}
            {timeline.overlapCount > 0 && (
              <span className="text-[var(--c-errored)]">
                {t('subtitles.dubbingTimelineOverlapsCount', { count: timeline.overlapCount })}
              </span>
            )}
            {showBoundaries && boundaries && (
              <span className="text-[var(--c-processing)]">
                {t('subtitles.dubbingTimelineBoundariesSummary', {
                  silences: boundaries.silences.length,
                  scenes: boundaries.scenes.length,
                  defaultValue: '{{silences}} silences · {{scenes}} scenes',
                })}
              </span>
            )}
            {boundariesError && (
              <span className="text-[var(--c-errored)] truncate max-w-[260px]" title={boundariesError}>
                {boundariesError}
              </span>
            )}
          </div>
        </div>

        {/* Filter Pills + View & Zoom Toolbar */}
        <div className="flex flex-wrap items-center gap-1">
          <div className="inline-flex items-center rounded border border-[var(--border)] bg-[var(--control-bg)] p-0.5 text-[10px]">
            {(
              [
                { id: 'all', label: t('subtitles.dubbingTimelineFilterAll') },
                {
                  id: 'missing',
                  label: t('subtitles.dubbingTimelineFilterMissing', {
                    count: filterCounts.missing,
                  }),
                },
                {
                  id: 'overrun',
                  label: t('subtitles.dubbingTimelineFilterOverrun', {
                    count: filterCounts.overrun,
                  }),
                },
                {
                  id: 'issues',
                  label: t('subtitles.dubbingTimelineFilterIssues', {
                    count: filterCounts.issues,
                  }),
                },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={filterMode === item.id}
                onClick={() => setFilterMode(item.id)}
                className={`px-1.5 py-0.5 rounded transition cursor-pointer ${
                  filterMode === item.id
                    ? 'bg-[var(--accent)] text-[var(--fg-heading)] font-semibold'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {filterCounts.issues + filterCounts.missing > 0 && (
            <button
              type="button"
              onClick={handleJumpNextIssue}
              title={t('subtitles.dubbingTimelineNextIssue')}
              className="btn-secondary !py-0.5 !px-1.5 text-[10px] inline-flex items-center gap-1"
            >
              <SkipForward size={11} />
              <span>{t('subtitles.dubbingTimelineNextIssue')}</span>
            </button>
          )}

          {speakerLanes.length > 1 && (
            <button
              type="button"
              aria-pressed={viewMode === 'lanes'}
              onClick={() => setViewModeOverride(viewMode === 'lanes' ? 'compact' : 'lanes')}
              className={`btn-secondary !py-0.5 !px-1.5 text-[10px] inline-flex items-center gap-1 ${
                viewMode === 'lanes' ? '!border-[var(--accent)] text-[var(--fg-heading)]' : ''
              }`}
            >
              <Layers size={11} />
              <span>
                {viewMode === 'lanes'
                  ? t('subtitles.dubbingTimelineViewLanes', { count: speakerLanes.length })
                  : t('subtitles.dubbingTimelineViewCompact')}
              </span>
            </button>
          )}

          <button
            type="button"
            aria-pressed={autoFollow}
            onClick={() => setAutoFollow((prev) => !prev)}
            title={t('subtitles.dubbingTimelineFollowTooltip')}
            className={`btn-secondary !py-0.5 !px-1.5 text-[10px] inline-flex items-center gap-1 ${
              autoFollow ? '!border-[var(--accent)] text-[var(--accent)]' : ''
            }`}
          >
            <LocateFixed size={11} />
            <span>{t('subtitles.dubbingTimelineFollow')}</span>
          </button>

          {inspectedBlock && (
            <button
              type="button"
              onClick={() => focusBlock(inspectedBlock)}
              title={t('subtitles.dubbingTimelineFocusTooltip')}
              className="btn-secondary !py-0.5 !px-1.5 text-[10px] inline-flex items-center gap-1"
            >
              <Crosshair size={11} />
              <span>{t('subtitles.dubbingTimelineFocus')}</span>
            </button>
          )}

          {videoPath && (
            <>
              <button
                type="button"
                aria-pressed={showBoundaries}
                disabled={loadingBoundaries}
                onClick={() => void handleToggleBoundaries()}
                title={t('subtitles.dubbingTimelineBoundariesTooltip', {
                  defaultValue: 'Detect silence regions and scene cuts from the linked video',
                })}
                className={`btn-secondary !py-0.5 !px-1.5 text-[10px] inline-flex items-center gap-1 ${
                  showBoundaries ? '!border-[var(--c-processing)] text-[var(--c-processing)]' : ''
                }`}
              >
                {loadingBoundaries ? <Loader2 size={11} className="animate-spin" /> : <Scissors size={11} />}
                <span>
                  {t('subtitles.dubbingTimelineBoundaries', { defaultValue: 'Boundaries' })}
                </span>
              </button>
              {showBoundaries && boundaries && (
                <button
                  type="button"
                  aria-pressed={snapToBoundaries}
                  onClick={() => setSnapToBoundaries((prev) => !prev)}
                  title={t('subtitles.dubbingTimelineSnapTooltip', {
                    defaultValue: 'Snap trim edges to silence and scene boundaries (hold Alt to disable)',
                  })}
                  className={`btn-secondary !py-0.5 !px-1.5 text-[10px] inline-flex items-center gap-1 ${
                    snapToBoundaries ? '!border-[var(--accent)] text-[var(--accent)]' : ''
                  }`}
                >
                  <Magnet size={11} />
                  <span>{t('subtitles.dubbingTimelineSnap', { defaultValue: 'Snap' })}</span>
                </button>
              )}
            </>
          )}

          <div className="inline-flex items-center rounded border border-[var(--border)] bg-[var(--control-bg)]">
            <button
              type="button"
              onClick={() => applyZoom(1.45)}
              disabled={!isZoomed}
              aria-label={t('subtitles.dubbingTimelineZoomOut')}
              title={t('subtitles.dubbingTimelineZoomOut')}
              className="px-1.5 py-0.5 text-[var(--fg-dim)] hover:text-[var(--fg)] disabled:opacity-35 cursor-pointer"
            >
              <ZoomOut size={11} />
            </button>
            <span className="px-1 font-mono text-[10px] text-[var(--fg)] min-w-[36px] text-center">
              {zoomFactor.toFixed(zoomFactor >= 10 ? 0 : 1)}x
            </span>
            <button
              type="button"
              onClick={() => applyZoom(0.65)}
              disabled={viewSpanSec <= Math.min(totalDurationSec, 2.05)}
              aria-label={t('subtitles.dubbingTimelineZoomIn')}
              title={t('subtitles.dubbingTimelineZoomIn')}
              className="px-1.5 py-0.5 text-[var(--fg-dim)] hover:text-[var(--fg)] disabled:opacity-35 cursor-pointer"
            >
              <ZoomIn size={11} />
            </button>
            {isZoomed && (
              <button
                type="button"
                onClick={() => setViewport(null)}
                aria-label={t('subtitles.dubbingTimelineResetZoom')}
                title={t('subtitles.dubbingTimelineResetZoom')}
                className="px-1.5 py-0.5 border-s border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
              >
                <RotateCcw size={10} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Overview Canvas Minimap (all blocks, zero truncation) */}
      <div dir="ltr" className="relative rounded border border-[var(--border)] bg-[var(--control-bg)] overflow-hidden">
        <canvas
          ref={minimapCanvasRef}
          aria-label={t('subtitles.dubbingTimelineTitle')}
          onPointerDown={handleMinimapPointerDown}
          onDoubleClick={() => setViewport(null)}
          className="block w-full h-[22px] cursor-pointer"
        />
      </div>

      {/* Time Ruler + Tracks */}
      <div
        dir="ltr"
        onWheel={handleTrackWheel}
        className="rounded border border-[var(--border)] bg-[var(--control-bg)] overflow-hidden flex flex-col"
      >
        {/* Ruler Row */}
        <div className="flex border-b border-[var(--border)] bg-[var(--panel)]">
          {viewMode === 'lanes' && (
            <div className="w-[108px] shrink-0 border-r border-[var(--border)] px-2 flex items-center text-[9.5px] font-mono text-[var(--fg-dim)]">
              {formatTimelineClock(viewStartSec, pixelsPerSec >= 35)}
            </div>
          )}
          <div ref={trackContainerRef} className="relative flex-1 h-5 overflow-hidden">
            {rulerTicks.map((tick) => {
              const leftPct = ((tick.sec - viewStartSec) / viewSpanSec) * 100;
              return (
                <div
                  key={`${tick.sec}-${tick.major ? 'M' : 'm'}`}
                  style={{ left: `${leftPct}%` }}
                  className="absolute top-0 bottom-0 pointer-events-none"
                >
                  <div
                    className={`w-px ${
                      tick.major
                        ? 'h-2.5 bg-[var(--border-strong)]'
                        : 'h-1.5 bg-[var(--border)]'
                    }`}
                  />
                  {tick.major && tick.label && (
                    <span className="absolute top-2 left-1 text-[9px] font-mono text-[var(--fg-dim)] whitespace-nowrap leading-none">
                      {tick.label}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Lanes or Compact Single Track */}
        <div
          data-testid="subtitles-dubbing-timeline"
          onPointerDown={handleTrackBackgroundPointerDown}
          className={`max-h-[172px] overflow-y-auto ${
            isZoomed ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : ''
          }`}
        >
          {viewMode === 'lanes' ? (
            <div className="divide-y divide-[var(--border)]/60">
              {visibleLanes.map((lane) => {
                const speakerColor =
                  speakerColorMap.get(lane.speaker) ?? 'var(--accent)';
                return (
                  <div key={lane.speaker} className="flex items-stretch h-7">
                    <div
                      title={`${lane.speaker} (${lane.dubbedCount}/${lane.blocks.length})`}
                      className="w-[108px] shrink-0 border-r border-[var(--border)] bg-[var(--panel)]/65 px-1.5 flex items-center justify-between gap-1 text-[10px]"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          style={{ backgroundColor: speakerColor }}
                          className="w-2 h-2 rounded-full shrink-0"
                        />
                        <span className="truncate font-medium text-[var(--fg)]">
                          {lane.speaker}
                        </span>
                      </span>
                      <span className="font-mono text-[9px] text-[var(--fg-dim)] shrink-0">
                        {lane.dubbedCount}/{lane.blocks.length}
                      </span>
                    </div>
                    <div className="relative flex-1 overflow-hidden">
                      {rulerTicks
                        .filter((tItem) => tItem.major)
                        .map((tick) => (
                          <div
                            key={`g-${tick.sec}`}
                            style={{
                              left: `${((tick.sec - viewStartSec) / viewSpanSec) * 100}%`,
                            }}
                            className="absolute top-0 bottom-0 w-px bg-[var(--border)]/45 pointer-events-none"
                          />
                        ))}
                      {visibleBoundaries.silences.map((s, idx) => (
                        <div
                          key={`sil-${idx}-${s.startSec}`}
                          aria-hidden="true"
                          style={{
                            left: `${((s.startSec - viewStartSec) / viewSpanSec) * 100}%`,
                            width: `${Math.max(0.15, (s.durationSec / viewSpanSec) * 100)}%`,
                          }}
                          className="absolute top-0 bottom-0 bg-[var(--fg-dim)]/12 pointer-events-none"
                        />
                      ))}
                      {visibleBoundaries.scenes.map((sc, idx) => (
                        <div
                          key={`scn-${idx}-${sc}`}
                          aria-hidden="true"
                          style={{
                            left: `${((sc - viewStartSec) / viewSpanSec) * 100}%`,
                          }}
                          className="absolute top-0 bottom-0 border-l border-dashed border-[var(--c-processing)]/65 pointer-events-none"
                        />
                      ))}
                      {renderTrackBlocks(lane.visibleBlocks, false)}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="relative h-9 overflow-hidden">
              {rulerTicks
                .filter((tItem) => tItem.major)
                .map((tick) => (
                  <div
                    key={`g-${tick.sec}`}
                    style={{
                      left: `${((tick.sec - viewStartSec) / viewSpanSec) * 100}%`,
                    }}
                    className="absolute top-0 bottom-0 w-px bg-[var(--border)]/45 pointer-events-none"
                  />
                ))}
              {visibleBoundaries.silences.map((s, idx) => (
                <div
                  key={`sil-c-${idx}-${s.startSec}`}
                  aria-hidden="true"
                  style={{
                    left: `${((s.startSec - viewStartSec) / viewSpanSec) * 100}%`,
                    width: `${Math.max(0.15, (s.durationSec / viewSpanSec) * 100)}%`,
                  }}
                  className="absolute top-0 bottom-0 bg-[var(--fg-dim)]/12 pointer-events-none"
                />
              ))}
              {visibleBoundaries.scenes.map((sc, idx) => (
                <div
                  key={`scn-c-${idx}-${sc}`}
                  aria-hidden="true"
                  style={{
                    left: `${((sc - viewStartSec) / viewSpanSec) * 100}%`,
                  }}
                  className="absolute top-0 bottom-0 border-l border-dashed border-[var(--c-processing)]/65 pointer-events-none"
                />
              ))}
              {renderTrackBlocks(visibleBlocks, true)}
            </div>
          )}
        </div>
      </div>

      {/* Inspector Footer Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[var(--fg-dim)] px-0.5">
        {inspectedBlock ? (
          <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
            <span className="font-mono font-semibold text-[var(--fg-heading)] shrink-0">
              #{inspectedBlock.index}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--border)] text-[var(--fg)] text-[10px] shrink-0">
              {inspectedBlock.speaker}
            </span>
            <span className="font-mono shrink-0">
              {formatTimelineClock(inspectedBlock.startSec, true)} →{' '}
              {formatTimelineClock(inspectedBlock.endSec, true)}
            </span>
            <span className="font-mono shrink-0">
              {t('subtitles.dubbingTimelineSlotLabel', {
                sec: inspectedBlock.slotSec.toFixed(2),
              })}
            </span>
            {inspectedBlock.audioSec !== null && (
              <span
                className={`font-mono shrink-0 ${
                  inspectedBlock.overrunSec > 0.05
                    ? 'text-[var(--c-awaiting_permission)] font-semibold'
                    : 'text-[var(--c-working)]'
                }`}
              >
                {t('subtitles.dubbingTimelineAudioLabel', {
                  sec: inspectedBlock.audioSec.toFixed(2),
                })}
                {inspectedBlock.overrunSec > 0.05
                  ? ` (+${inspectedBlock.overrunSec.toFixed(2)}s)`
                  : ''}
              </span>
            )}
            {inspectedBlock.textPreview && (
              <span className="truncate text-[var(--fg)] max-w-[360px]">
                “{inspectedBlock.textPreview}”
              </span>
            )}
          </div>
        ) : (
          <span>{t('subtitles.dubbingTimelineMinimapHint')}</span>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="hidden xl:inline text-[10px] text-[var(--fg-dim)]">
            {t('subtitles.dubbingTimelineMinimapHint')}
          </span>
          {inspectedBlock?.hasAudio && (
            <button
              type="button"
              onClick={() =>
                playingRowIndex === inspectedBlock.index
                  ? onStopPlayback()
                  : onPlayRowAudio(inspectedBlock.index)
              }
              className="btn-secondary !py-0.5 !px-1.5 text-[10px] inline-flex items-center gap-1"
            >
              {playingRowIndex === inspectedBlock.index ? (
                <>
                  <Square size={10} />
                  <span>{t('subtitles.stopBtn')}</span>
                </>
              ) : (
                <>
                  <Play size={10} />
                  <span>{t('subtitles.dubbingPlayAudioBtn')}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
