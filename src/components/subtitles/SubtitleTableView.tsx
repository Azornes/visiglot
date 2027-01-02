import { memo, useState, useRef, useEffect, useCallback, useMemo } from 'react';
import type { SubtitleEntry } from '../../types';
import { useTranslation } from '../../i18n';
import {
  ArrowUp,
  ArrowDown,
  Trash2,
  Play,
  RotateCcw,
  Mic,
  Square as StopSquare,
  CheckSquare,
  Square,
  MinusSquare,
  Copy,
  Edit3,
  ClipboardPaste,
  Eraser,
  EyeOff,
  AlertCircle,
  AlertTriangle,
  Volume2,
} from 'lucide-react';
import { writeTextToClipboard } from '../../shared-ui';
import { useLazyTooltip } from '../../hooks/useLazyTooltip';
import { describeSubtitleQaIssue, type SubtitleQaIssue } from '../../services/subtitleQa';
import type { CleanupCandidate } from '../../services/subtitleCleanup';
import {
  computeRecycledTableWindow,
  resolveSubtitleDisplayText,
  resolveSubtitleTableLayout,
} from './subtitleTableLayout';

interface SubtitleTableViewProps {
  entries: SubtitleEntry[];
  selectedIndices: number[];
  activeTranslatingIndices: number[];
  onSelectIndex: (index: number, isMulti: boolean, isRange: boolean) => void;
  onClearSelection: () => void;
  onSelectAll: () => void;
  onEditCell: (index: number, field: 'original' | 'translated', value: string) => void;
  onShiftTranslationsUp: (indices: number[]) => void;
  onShiftTranslationsDown: (indices: number[]) => void;
  onDeleteTranslations: (indices: number[]) => void;
  onDeleteEntries: (indices: number[]) => void;
  onTranslateSelected?: (indices: number[]) => void;
  onManualInputSelected?: (indices: number[]) => void;
  onBulkPasteFromIndex?: (index: number) => void;
  onClearAllTranslations?: () => void;
  showOriginalColumn?: boolean;
  showDubbingColumns?: boolean;
  playingDubRowIndex?: number | null;
  scrollToRowRequest?: { index: number; seq: number } | null;
  onPlayDubAudio?: (index: number) => void;
  onStopDubAudio?: () => void;
  onGenerateSingleDubRow?: (index: number) => void;
  qaIssuesByRow?: Map<number, SubtitleQaIssue[]>;
  cleanupCandidatesByRow?: ReadonlyMap<number, CleanupCandidate>;
  onIgnoreCleanupCandidate?: (candidate: CleanupCandidate) => void;
}

const ROW_HEIGHT = 32;
const DIRECT_RENDER_THRESHOLD = 80;
const OVERSCAN = 48;
const SCROLL_BUCKET_PX = ROW_HEIGHT * 8;

interface SubtitleTableRowProps {
  entry: SubtitleEntry;
  rowPosition: number;
  isSelected: boolean;
  isTranslating: boolean;
  isPlayingThis: boolean;
  showOriginalCol: boolean;
  showDubCols: boolean;
  gridColsClass: string;
  editingField: 'original' | 'translated' | null;
  editValue: string;
  editInputRef: React.RefObject<HTMLInputElement | null>;
  rowIssues?: SubtitleQaIssue[];
  cleanupCandidate?: CleanupCandidate;
  translateLabel: ReturnType<typeof useTranslation>['t'];
  noTranslationLabel: string;
  fallbackOriginalTooltip: string;
  dubStopTooltip: string;
  dubPlayTooltip: string;
  dubRetryTooltip: string;
  dubGenerateTooltip: string;
  hasGenerateSingleDubRow: boolean;
  onRowClick: (index: number, e: React.MouseEvent) => void;
  onRowContextMenu: (
    index: number,
    field: 'original' | 'translated' | undefined,
    e: React.MouseEvent
  ) => void;
  onStartEditing: (
    index: number,
    field: 'original' | 'translated',
    initialText: string,
    wasFallbackOriginal?: boolean
  ) => void;
  onEditValueChange: (val: string) => void;
  onCommitEdit: () => void;
  onCancelEdit: () => void;
  onSelectSingle: (index: number) => void;
  onPlayDubAudio?: (index: number) => void;
  onStopDubAudio?: () => void;
  onGenerateSingleDubRow?: (index: number) => void;
}

const SubtitleTableRow = memo(
  ({
    entry,
    rowPosition,
    isSelected,
    isTranslating,
    isPlayingThis,
    showOriginalCol,
    showDubCols,
    gridColsClass,
    editingField,
    editValue,
    editInputRef,
    rowIssues,
    cleanupCandidate,
    translateLabel,
    noTranslationLabel,
    fallbackOriginalTooltip,
    dubStopTooltip,
    dubPlayTooltip,
    dubRetryTooltip,
    dubGenerateTooltip,
    hasGenerateSingleDubRow,
    onRowClick,
    onRowContextMenu,
    onStartEditing,
    onEditValueChange,
    onCommitEdit,
    onCancelEdit,
    onSelectSingle,
    onPlayDubAudio,
    onStopDubAudio,
    onGenerateSingleDubRow,
  }: SubtitleTableRowProps) => {
    let rowStyle = 'border-s-4 border-s-transparent hover:bg-[var(--panel-hover)]';
    if (isSelected) {
      rowStyle =
        'bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] border-s-4 border-s-[var(--accent)] text-[var(--fg-heading)]';
    } else if (isTranslating) {
      rowStyle = 'border-s-4 border-s-transparent bg-[rgba(108,158,221,0.15)] animate-pulse';
    } else if (cleanupCandidate !== undefined) {
      rowStyle =
        'bg-rose-500/12 border-s-4 border-s-rose-500/85 hover:bg-rose-500/20 text-[var(--fg)]';
    } else if (entry.is_edited) {
      rowStyle =
        'border-s-4 border-s-transparent bg-[rgba(232,130,58,0.08)] text-[var(--c-awaiting_permission)]';
    } else if (entry.is_translated) {
      rowStyle = 'border-s-4 border-s-transparent bg-[rgba(62,207,142,0.06)] text-[var(--fg)]';
    }

    const hasQaError = rowIssues?.some((i) => i.severity === 'error');
    const asrPct =
      entry.verification_score !== undefined && entry.verification_score !== null
        ? Math.round(entry.verification_score * 100)
        : null;
    const displayText = resolveSubtitleDisplayText(entry, showOriginalCol);
    const hasTranslatedTooltip = Boolean(
      displayText.isFallbackOriginal
        ? displayText.text || entry.transcribed_text
        : entry.translated_text || entry.transcribed_text
    );

    const dubBadgeTooltipRef = useLazyTooltip<HTMLSpanElement>(
      Boolean(!showDubCols && entry.audio_file),
      () => `${entry.audio_duration?.toFixed(2) ?? '?'}s ${entry.timing_quality || ''}`
    );
    const cleanupTooltipRef = useLazyTooltip<HTMLSpanElement>(
      Boolean(cleanupCandidate),
      () =>
        cleanupCandidate
          ? translateLabel(`subtitles.cleanupReason.${cleanupCandidate.reason}`, {
              detail: cleanupCandidate.detail || cleanupCandidate.pattern,
            })
          : ''
    );
    const qaTooltipRef = useLazyTooltip<HTMLSpanElement>(
      Boolean(rowIssues && rowIssues.length > 0),
      () =>
        rowIssues && rowIssues.length > 0
          ? rowIssues.map((issue) => describeSubtitleQaIssue(issue, translateLabel)).join('\n')
          : ''
    );
    const translatedTooltipRef = useLazyTooltip<HTMLDivElement>(
      hasTranslatedTooltip,
      () => {
        const base = displayText.isFallbackOriginal
          ? `${displayText.text}\n\n${fallbackOriginalTooltip}`
          : entry.translated_text;
        return entry.transcribed_text ? `${base}\n\nASR: ${entry.transcribed_text}` : base;
      }
    );
    const dubDurationTooltipRef = useLazyTooltip<HTMLSpanElement>(
      Boolean(showDubCols && entry.audio_file),
      () => `${entry.audio_duration?.toFixed(2) ?? '?'}s · ${entry.timing_quality || 'ok'}`
    );

    return (
      <div
        id={`sub-row-${entry.index}`}
        onClick={(e) => onRowClick(entry.index, e)}
        onContextMenu={(e) => onRowContextMenu(entry.index, undefined, e)}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: `${ROW_HEIGHT}px`,
          transform: `translateY(${rowPosition * ROW_HEIGHT}px)`,
          contain: 'layout style paint',
        }}
        className={`grid ${gridColsClass} gap-x-1.5 px-2.5 items-center cursor-pointer select-none border-b border-[var(--border)] ${rowStyle}`}
      >
        {/* Index + QA / Dubbing Audio badge */}
        <div className="flex items-center justify-center gap-1 text-[var(--fg-dim)] select-none font-semibold text-[11px] tabular-nums">
          <span className="min-w-[18px] text-end">{entry.index}</span>
          <span className="inline-flex items-center gap-0.5 min-w-[14px] shrink-0">
          {!showDubCols && entry.audio_file && (
            <span
              ref={dubBadgeTooltipRef}
              data-tooltip-lazy="1"
              className="inline-flex items-center"
            >
              <Volume2
                size={11}
                style={{
                  color:
                    entry.timing_quality === 'too-long' || entry.audio_quality === 'critical'
                      ? 'var(--c-errored)'
                      : entry.timing_quality === 'needs-speedup'
                        ? 'var(--c-awaiting_permission)'
                        : 'var(--c-working)',
                }}
              />
            </span>
          )}
          {cleanupCandidate !== undefined && (
            <span
              ref={cleanupTooltipRef}
              data-tooltip-lazy="1"
              className="inline-flex items-center"
            >
              <Trash2 size={11} className="text-rose-400" />
            </span>
          )}
          {rowIssues && rowIssues.length > 0 && (
            <span
              ref={qaTooltipRef}
              data-tooltip-lazy="1"
              className="inline-flex items-center"
            >
              {hasQaError ? (
                <AlertCircle size={12} strokeWidth={2.2} className="text-rose-500" />
              ) : (
                <AlertTriangle size={12} strokeWidth={2.2} className="text-amber-500" />
              )}
            </span>
          )}
          </span>
        </div>

        {/* Timestamp */}
        <div dir="ltr" className="text-[var(--fg-dim)] text-[11px] truncate select-none tabular-nums text-start">
          {entry.start_time} &rarr; {entry.end_time}
        </div>

        {/* Original Text */}
        {showOriginalCol && (
          <div
            onDoubleClick={() => onStartEditing(entry.index, 'original', entry.original_text)}
            onContextMenu={(e) => onRowContextMenu(entry.index, 'original', e)}
            className="pe-3 ps-2 self-stretch flex items-center min-w-0 text-[var(--fg)] select-text content-font text-start"
            title={entry.original_text}
          >
            {editingField === 'original' ? (
              <input
                ref={editInputRef}
                type="text"
                dir="auto"
                value={editValue}
                onChange={(e) => onEditValueChange(e.target.value)}
                onBlur={onCommitEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onCommitEdit();
                  if (e.key === 'Escape') onCancelEdit();
                }}
                className="form-input w-full py-0.5 px-1.5 text-xs content-font"
              />
            ) : (
              <span dir="auto" className="block truncate w-full text-start">
                <bdi dir="auto">{entry.original_text.replace(/\r?\n/g, ' ')}</bdi>
              </span>
            )}
          </div>
        )}

        {/* Translated Text */}
        <div
          ref={translatedTooltipRef}
          data-tooltip-lazy={hasTranslatedTooltip ? '1' : undefined}
          onDoubleClick={() =>
            onStartEditing(
              entry.index,
              'translated',
              displayText.isFallbackOriginal ? entry.original_text : entry.translated_text,
              displayText.isFallbackOriginal
            )
          }
          onContextMenu={(e) => onRowContextMenu(entry.index, 'translated', e)}
          className={`px-3 self-stretch flex items-center min-w-0 select-text content-font text-start ${
            showOriginalCol ? 'border-s border-[var(--border)]/75' : ''
          }`}
        >
          {editingField === 'translated' ? (
            <input
              ref={editInputRef}
              type="text"
              dir="auto"
              value={editValue}
              onChange={(e) => onEditValueChange(e.target.value)}
              onBlur={onCommitEdit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onCommitEdit();
                if (e.key === 'Escape') onCancelEdit();
              }}
              className="form-input w-full py-0.5 px-1.5 text-xs text-[var(--fg-heading)] content-font"
            />
          ) : (
            <span
              dir={displayText.isEmpty ? undefined : 'auto'}
              className={`block truncate w-full text-start ${
                entry.is_translated
                  ? 'text-[var(--fg-heading)]'
                  : 'text-[var(--fg-dim)] italic'
              }`}
            >
              <bdi dir="auto">
                {displayText.isEmpty ? noTranslationLabel : displayText.text.replace(/\r?\n/g, ' ')}
              </bdi>
            </span>
          )}
        </div>

        {showDubCols && (
          <>
            {/* Speaker / Voice */}
            <div className="flex items-center gap-1 min-w-0 text-[10.5px]">
              {entry.speaker ? (
                <span
                  title={entry.speaker}
                  className="px-1 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-heading)] truncate max-w-[65px]"
                >
                  {entry.speaker}
                </span>
              ) : null}
              <span title={entry.voice_name || 'default'} className="text-[var(--fg-dim)] truncate">
                {entry.voice_name || 'default'}
              </span>
            </div>

            {/* Status / Timing / ASR % */}
            <div className="flex items-center gap-1 min-w-0 text-[10px]">
              <span
                title={entry.dub_error || entry.timing_quality || undefined}
                className="px-1.5 py-0.5 rounded font-medium truncate"
                style={{
                  backgroundColor:
                    entry.dub_status === 'failed'
                      ? 'color-mix(in srgb, var(--c-errored) 16%, transparent)'
                      : entry.dub_status === 'processing'
                        ? 'color-mix(in srgb, var(--c-processing) 16%, transparent)'
                        : entry.audio_file
                          ? 'color-mix(in srgb, var(--c-working) 16%, transparent)'
                          : 'var(--control-bg)',
                  color:
                    entry.dub_status === 'failed'
                      ? 'var(--c-errored)'
                      : entry.dub_status === 'processing'
                        ? 'var(--c-processing)'
                        : entry.audio_file
                          ? 'var(--c-working)'
                          : 'var(--fg-dim)',
                }}
              >
                {entry.dub_status || (entry.audio_file ? 'done' : 'idle')}
              </span>
              {asrPct !== null && (
                <span
                  title={entry.transcribed_text || undefined}
                  className="px-1 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-heading)] font-mono"
                >
                  {asrPct}%
                </span>
              )}
            </div>

            {/* Audio Play/Stop, Duration & Row Generate/Retry */}
            <div
              className="flex items-center justify-center gap-1 min-w-0"
              onClick={(e) => e.stopPropagation()}
            >
              {entry.audio_file ? (
                <>
                  <button
                    type="button"
                    data-testid={`sub-row-play-${entry.index}`}
                    onClick={() => {
                      if (isPlayingThis) {
                        onStopDubAudio?.();
                      } else {
                        onSelectSingle(entry.index);
                        onPlayDubAudio?.(entry.index);
                      }
                    }}
                    title={isPlayingThis ? dubStopTooltip : dubPlayTooltip}
                    className="p-1 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] cursor-pointer"
                  >
                    {isPlayingThis ? (
                      <StopSquare size={11} style={{ color: 'var(--c-errored)' }} />
                    ) : (
                      <Play size={11} style={{ color: 'var(--c-working)' }} />
                    )}
                  </button>
                  <span
                    ref={dubDurationTooltipRef}
                    data-tooltip-lazy="1"
                    className="text-[10.5px] font-mono tabular-nums"
                    style={{
                      color:
                        entry.timing_quality === 'too-long' || entry.audio_quality === 'critical'
                          ? 'var(--c-errored)'
                          : entry.timing_quality === 'needs-speedup'
                            ? 'var(--c-awaiting_permission)'
                            : 'var(--fg-dim)',
                    }}
                  >
                    {entry.audio_duration != null ? `${entry.audio_duration.toFixed(1)}s` : '✓'}
                  </span>
                </>
              ) : entry.dub_status === 'failed' ? (
                hasGenerateSingleDubRow && (
                  <button
                    type="button"
                    onClick={() => onGenerateSingleDubRow?.(entry.index)}
                    title={entry.dub_error || dubRetryTooltip}
                    className="p-1 rounded border border-[var(--c-errored)]/40 bg-[var(--c-errored)]/10 hover:bg-[var(--c-errored)]/20 cursor-pointer"
                  >
                    <RotateCcw size={11} style={{ color: 'var(--c-errored)' }} />
                  </button>
                )
              ) : (
                hasGenerateSingleDubRow && (
                  <button
                    type="button"
                    onClick={() => onGenerateSingleDubRow?.(entry.index)}
                    title={dubGenerateTooltip}
                    className="p-1 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] cursor-pointer text-[var(--fg-dim)] hover:text-[var(--accent)]"
                  >
                    <Mic size={11} />
                  </button>
                )
              )}
            </div>
          </>
        )}
      </div>
    );
  }
);

export const SubtitleTableView = memo(({
  entries,
  selectedIndices,
  activeTranslatingIndices,
  onSelectIndex,
  onClearSelection,
  onSelectAll,
  onEditCell,
  onShiftTranslationsUp,
  onShiftTranslationsDown,
  onDeleteTranslations,
  onDeleteEntries,
  onTranslateSelected,
  onManualInputSelected,
  onBulkPasteFromIndex,
  onClearAllTranslations,
  showOriginalColumn = true,
  showDubbingColumns = false,
  playingDubRowIndex = null,
  scrollToRowRequest = null,
  onPlayDubAudio,
  onStopDubAudio,
  onGenerateSingleDubRow,
  qaIssuesByRow,
  cleanupCandidatesByRow,
  onIgnoreCleanupCandidate,
}: SubtitleTableViewProps) => {
  const { t } = useTranslation();

  const [manualDubColumns, setManualDubColumns] = useState(false);
  const [editingCell, setEditingCell] = useState<{
    index: number;
    field: 'original' | 'translated';
    wasFallbackOriginal?: boolean;
  } | null>(null);
  const [editValue, setEditValue] = useState('');

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    target: 'row' | 'table';
    index?: number;
    field?: 'original' | 'translated';
  } | null>(null);

  const editInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);

  const isVirtualized = entries.length > DIRECT_RENDER_THRESHOLD;
  const isVirtualizedRef = useRef(isVirtualized);
  useEffect(() => {
    isVirtualizedRef.current = isVirtualized;
  }, [isVirtualized]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (el.clientHeight > 0) {
      setViewportHeight((prev) => (prev === el.clientHeight ? prev : el.clientHeight));
    }

    const ro = new ResizeObserver((observed) => {
      const nextHeight = observed[0]?.contentRect.height;
      if (nextHeight) {
        setViewportHeight((prev) => (prev === nextHeight ? prev : nextHeight));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    if (!isVirtualizedRef.current) return;
    const rawTop = e.currentTarget.scrollTop;
    const bucketTop = Math.floor(rawTop / SCROLL_BUCKET_PX) * SCROLL_BUCKET_PX;
    setScrollTop((prev) => (prev === bucketTop ? prev : bucketTop));
  }, []);

  const selectedSet = useMemo(() => new Set(selectedIndices), [selectedIndices]);
  const activeTranslatingSet = useMemo(
    () => new Set(activeTranslatingIndices),
    [activeTranslatingIndices]
  );

  const { totalHeight, slots: recycledSlots } = useMemo(
    () =>
      computeRecycledTableWindow({
        itemCount: entries.length,
        rowHeight: ROW_HEIGHT,
        viewportHeight,
        scrollTop,
        overscan: OVERSCAN,
        directRenderThreshold: DIRECT_RENDER_THRESHOLD,
      }),
    [entries.length, viewportHeight, scrollTop]
  );

  // Auto-scroll strictly inside the virtualized table container (never call DOM scrollIntoView on ancestors)
  const lastSelectedRef = useRef<number | null>(null);
  const lastScrollSeqRef = useRef<number>(0);

  const scrollContainerToEntryIndex = useCallback(
    (entryIdx: number) => {
      const container = containerRef.current;
      if (!container) return;
      const pos = entries.findIndex((e) => e.index === entryIdx);
      if (pos === -1) return;

      const rowTop = pos * ROW_HEIGHT;
      const rowBottom = rowTop + ROW_HEIGHT;
      const viewTop = container.scrollTop;
      const viewBottom = viewTop + container.clientHeight;

      if (rowTop < viewTop || rowBottom > viewBottom) {
        const nextTop = Math.max(0, rowTop - container.clientHeight / 2 + ROW_HEIGHT / 2);
        container.scrollTop = nextTop;
        setScrollTop(nextTop);
      }
    },
    [entries]
  );

  useEffect(() => {
    if (selectedIndices.length === 1) {
      const idx = selectedIndices[0];
      if (lastSelectedRef.current === idx) return;
      lastSelectedRef.current = idx;
      scrollContainerToEntryIndex(idx);
    }
  }, [selectedIndices, scrollContainerToEntryIndex]);

  useEffect(() => {
    if (!scrollToRowRequest || scrollToRowRequest.seq === lastScrollSeqRef.current) return;
    lastScrollSeqRef.current = scrollToRowRequest.seq;
    scrollContainerToEntryIndex(scrollToRowRequest.index);
  }, [scrollToRowRequest, scrollContainerToEntryIndex]);

  useEffect(() => {
    if (editingCell && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingCell]);

  // Close context menu on outside click or Escape only while menu is open
  const isContextMenuOpen = contextMenu !== null;
  useEffect(() => {
    if (!isContextMenuOpen) return;
    const handleWindowClick = () => setContextMenu(null);
    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu(null);
      }
    };
    window.addEventListener('click', handleWindowClick);
    window.addEventListener('keydown', handleWindowKeyDown, true);
    return () => {
      window.removeEventListener('click', handleWindowClick);
      window.removeEventListener('keydown', handleWindowKeyDown, true);
    };
  }, [isContextMenuOpen]);

  const editingCellRef = useRef(editingCell);
  const editValueRef = useRef(editValue);
  const initialEditValueRef = useRef('');
  const selectedSetRef = useRef(selectedSet);
  useEffect(() => {
    editingCellRef.current = editingCell;
    editValueRef.current = editValue;
    selectedSetRef.current = selectedSet;
  }, [editingCell, editValue, selectedSet]);

  const handleRowClick = useCallback(
    (index: number, e: React.MouseEvent) => {
      if (editingCellRef.current) return;
      onSelectIndex(index, e.ctrlKey || e.metaKey, e.shiftKey);
    },
    [onSelectIndex]
  );

  const startEditing = useCallback(
    (
      index: number,
      field: 'original' | 'translated',
      initialText: string,
      wasFallbackOriginal = false
    ) => {
      initialEditValueRef.current = initialText;
      setEditingCell({ index, field, wasFallbackOriginal });
      setEditValue(initialText);
    },
    []
  );

  const commitEdit = useCallback(() => {
    const current = editingCellRef.current;
    if (current) {
      if (current.wasFallbackOriginal && editValueRef.current === initialEditValueRef.current) {
        setEditingCell(null);
        return;
      }
      onEditCell(current.index, current.field, editValueRef.current);
      setEditingCell(null);
    }
  }, [onEditCell]);

  const cancelEdit = useCallback(() => {
    setEditingCell(null);
  }, []);

  const handleSelectSingle = useCallback(
    (index: number) => {
      onSelectIndex(index, false, false);
    },
    [onSelectIndex]
  );

  const openContextMenu = useCallback(
    (
      clientX: number,
      clientY: number,
      target: 'row' | 'table',
      index?: number,
      field?: 'original' | 'translated'
    ) => {
      const zoom =
        (typeof document !== 'undefined'
          ? parseFloat(
              document.documentElement.style.zoom ||
                window.getComputedStyle(document.documentElement).zoom
            )
          : 1) || 1;
      const menuWidth = 280;
      const menuHeight = target === 'row' ? 440 : 180;
      const clickX = clientX / zoom;
      const clickY = clientY / zoom;
      const windowW = window.innerWidth / zoom;
      const windowH = window.innerHeight / zoom;

      const x =
        clickX + menuWidth > windowW
          ? Math.max(10, windowW - menuWidth - 10)
          : clickX;
      const y =
        clickY + menuHeight > windowH
          ? Math.max(10, windowH - menuHeight - 10)
          : clickY;

      setContextMenu({ x, y, target, index, field });
    },
    []
  );

  const handleRowContextMenu = useCallback(
    (
      index: number,
      field: 'original' | 'translated' | undefined,
      e: React.MouseEvent
    ) => {
      e.preventDefault();
      e.stopPropagation();

      // If right-clicked row is not in current selection, select it
      if (!selectedSetRef.current.has(index)) {
        onSelectIndex(index, false, false);
      }

      openContextMenu(e.clientX, e.clientY, 'row', index, field);
    },
    [onSelectIndex, openContextMenu]
  );

  const handleTableContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    openContextMenu(e.clientX, e.clientY, 'table');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (editingCell) {
      if (e.key === 'Escape') {
        cancelEdit();
      }
      return;
    }

    // Escape clears selection
    if (e.key === 'Escape') {
      e.preventDefault();
      onClearSelection();
      return;
    }

    // Ctrl+A / Cmd+A selects all
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      onSelectAll();
      return;
    }

    // Delete clears translations; Shift+Delete deletes entries completely
    if (e.key === 'Delete') {
      e.preventDefault();
      if (selectedIndices.length > 0) {
        if (e.shiftKey) {
          onDeleteEntries(selectedIndices);
        } else {
          onDeleteTranslations(selectedIndices);
        }
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const current =
        selectedIndices.length > 0
          ? selectedIndices[selectedIndices.length - 1]
          : 0;
      if (current < entries.length) {
        onSelectIndex(current + 1, false, false);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const current = selectedIndices.length > 0 ? selectedIndices[0] : 1;
      if (current > 1) {
        onSelectIndex(current - 1, false, false);
      }
      return;
    }

    if (e.key === 'PageDown') {
      e.preventDefault();
      const current =
        selectedIndices.length > 0
          ? selectedIndices[selectedIndices.length - 1]
          : 0;
      const target = Math.min(entries.length, current + 10);
      onSelectIndex(target, false, false);
      return;
    }

    if (e.key === 'PageUp') {
      e.preventDefault();
      const current = selectedIndices.length > 0 ? selectedIndices[0] : 1;
      const target = Math.max(1, current - 10);
      onSelectIndex(target, false, false);
      return;
    }

    if (e.key === 'Home') {
      e.preventDefault();
      if (entries.length > 0) {
        onSelectIndex(1, false, false);
      }
      return;
    }

    if (e.key === 'End') {
      e.preventDefault();
      if (entries.length > 0) {
        onSelectIndex(entries.length, false, false);
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedIndices.length > 0) {
        const idx = selectedIndices[0];
        const entry = entries.find((en) => en.index === idx);
        if (entry) {
          const display = resolveSubtitleDisplayText(entry, showOriginalCol);
          startEditing(
            idx,
            'translated',
            display.isFallbackOriginal ? entry.original_text : entry.translated_text,
            display.isFallbackOriginal
          );
        }
      }
      return;
    }
  };

  const allSelected = entries.length > 0 && selectedIndices.length === entries.length;
  const someSelected = selectedIndices.length > 0 && !allSelected;

  const effectiveIndices = useMemo(() => {
    if (selectedIndices.length > 0) return selectedIndices;
    return contextMenu?.index ? [contextMenu.index] : [];
  }, [selectedIndices, contextMenu]);

  const { canShiftUp, canShiftDown } = useMemo(() => {
    if (!contextMenu || contextMenu.target !== 'row' || effectiveIndices.length === 0) {
      return { canShiftUp: false, canShiftDown: false };
    }
    let minIdx = Infinity;
    let maxIdx = -Infinity;
    for (let i = 0; i < effectiveIndices.length; i++) {
      const idx = effectiveIndices[i];
      if (idx < minIdx) minIdx = idx;
      if (idx > maxIdx) maxIdx = idx;
    }
    return {
      canShiftUp: minIdx > 1,
      canShiftDown: maxIdx < entries.length,
    };
  }, [contextMenu, effectiveIndices, entries.length]);

  const getSelectedEntries = useCallback(() => {
    if (effectiveIndices.length === 0) return [];
    const lookup =
      selectedIndices.length > 0 ? selectedSet : new Set(effectiveIndices);
    return entries.filter((e) => lookup.has(e.index));
  }, [effectiveIndices, selectedIndices.length, selectedSet, entries]);

  const hasAnyDubData = useMemo(
    () =>
      entries.some((e) =>
        Boolean(
          e.audio_file ||
            e.speaker ||
            e.voice_name ||
            e.dub_status ||
            e.dub_error ||
            (e.verification_score !== undefined && e.verification_score !== null)
        )
      ),
    [entries]
  );

  const { showOriginalCol, showDubCols, gridColsClass } = useMemo(
    () =>
      resolveSubtitleTableLayout({
        showOriginalColumn,
        showDubbingColumns,
        manualDubColumns,
        hasAnyDubData,
      }),
    [showOriginalColumn, showDubbingColumns, manualDubColumns, hasAnyDubData]
  );

  const [prevShowOriginalCol, setPrevShowOriginalCol] = useState(showOriginalCol);
  if (prevShowOriginalCol !== showOriginalCol) {
    setPrevShowOriginalCol(showOriginalCol);
    if (!showOriginalCol && editingCell?.field === 'original') {
      setEditingCell(null);
    }
  }

  return (
    <div
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onDragStart={(e) => {
        if (e.target instanceof HTMLElement && !e.target.closest('input, textarea')) {
          e.preventDefault();
        }
      }}
      className="flex-1 min-h-0 bg-[var(--bg)] overflow-hidden flex flex-col focus:outline-none"
    >
      {/* Table Header (Agent Monitor Style) */}
      <div
        className={`grid ${gridColsClass} gap-x-1.5 bg-[var(--panel)] text-[11px] font-semibold text-[var(--fg-dim)] uppercase tracking-wider py-1.5 px-2.5 border-b border-[var(--border)] select-none items-center`}
      >
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (allSelected || selectedIndices.length > 0) {
                onClearSelection();
              } else {
                onSelectAll();
              }
            }}
            className="p-1 rounded hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition cursor-pointer flex items-center justify-center"
            title={
              allSelected
                ? t('subtitles.deselectAll', { defaultValue: 'Deselect all (Esc)' })
                : t('subtitles.selectAll', { defaultValue: 'Select all (Ctrl+A)' })
            }
          >
            {allSelected ? (
              <CheckSquare size={13} className="text-[var(--accent)]" />
            ) : someSelected ? (
              <MinusSquare size={13} className="text-[var(--accent)]" />
            ) : (
              <Square size={13} />
            )}
          </button>
        </div>
        <div>{t('subtitles.colStart', { defaultValue: 'Time (Start → End)' })}</div>
        {showOriginalCol && (
          <div data-testid="subtitles-col-original" className="ps-2 pe-3 self-stretch flex items-center">
            {t('subtitles.colOriginal', { defaultValue: 'Original Text' })}
          </div>
        )}
        <div
          className={`flex items-center justify-between gap-1 px-3 self-stretch ${
            showOriginalCol ? 'border-s border-[var(--border)]/75' : ''
          }`}
        >
          <span className="truncate">{t('subtitles.colTranslation', { defaultValue: 'Translated Text' })}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setManualDubColumns((prev) => !prev);
            }}
            className={`p-0.5 rounded transition cursor-pointer ${
              showDubCols
                ? 'text-[var(--accent)] bg-[var(--accent)]/15'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
            title={t('subtitles.toggleDubbingColumns')}
            aria-label={t('subtitles.toggleDubbingColumns')}
          >
            <Volume2 size={12} />
          </button>
        </div>
        {showDubCols && (
          <>
            <div className="truncate">{t('subtitles.colSpeakerVoice')}</div>
            <div className="truncate">{t('subtitles.colDubStatus')}</div>
            <div className="truncate text-center">{t('subtitles.colDubAudio')}</div>
          </>
        )}
      </div>

      {/* Table Body (Recycled Fixed-Pool Window) */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClearSelection();
          }
        }}
        onContextMenu={(e) => {
          if (e.target === e.currentTarget) {
            handleTableContextMenu(e);
          }
        }}
        style={{ overflowAnchor: 'none' }}
        className="flex-1 overflow-y-auto font-mono text-xs select-text relative"
      >
        {entries.length === 0 ? (
          <div className="flex-1 flex items-center justify-center p-8 text-xs text-[var(--fg-dim)] select-none">
            {t('subtitles.emptyProject', { defaultValue: 'No subtitles in project' })}
          </div>
        ) : (
          <div
            style={{ height: `${totalHeight}px`, position: 'relative', width: '100%' }}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                onClearSelection();
              }
            }}
            onContextMenu={(e) => {
              if (e.target === e.currentTarget) {
                handleTableContextMenu(e);
              }
            }}
          >
            {recycledSlots.map(({ slot, index: rowPos }) => {
              const entry = entries[rowPos];
              if (!entry) return null;
              const cleanupCandidate = cleanupCandidatesByRow?.get(entry.index);
              const rowQaIssues = qaIssuesByRow?.get(entry.index);
              const isEditingRow = editingCell?.index === entry.index;

              return (
                <SubtitleTableRow
                  key={slot}
                  entry={entry}
                  rowPosition={rowPos}
                  isSelected={selectedSet.has(entry.index)}
                  isTranslating={activeTranslatingSet.has(entry.index)}
                  isPlayingThis={playingDubRowIndex === entry.index}
                  showOriginalCol={showOriginalCol}
                  showDubCols={showDubCols}
                  gridColsClass={gridColsClass}
                  editingField={isEditingRow ? editingCell.field : null}
                  editValue={isEditingRow ? editValue : ''}
                  editInputRef={editInputRef}
                  rowIssues={rowQaIssues}
                  cleanupCandidate={cleanupCandidate}
                  translateLabel={t}
                  noTranslationLabel={t('subtitles.noTranslationPlaceholder', {
                    defaultValue: '(no translation)',
                  })}
                  fallbackOriginalTooltip={t('subtitles.dubbingFallbackOriginalTooltip')}
                  dubStopTooltip={t('subtitles.dubStopRowTooltip')}
                  dubPlayTooltip={t('subtitles.dubPlayRowTooltip')}
                  dubRetryTooltip={t('subtitles.dubRetryRowTooltip')}
                  dubGenerateTooltip={t('subtitles.dubGenerateRowTooltip')}
                  hasGenerateSingleDubRow={Boolean(onGenerateSingleDubRow)}
                  onRowClick={handleRowClick}
                  onRowContextMenu={handleRowContextMenu}
                  onStartEditing={startEditing}
                  onEditValueChange={setEditValue}
                  onCommitEdit={commitEdit}
                  onCancelEdit={cancelEdit}
                  onSelectSingle={handleSelectSingle}
                  onPlayDubAudio={onPlayDubAudio}
                  onStopDubAudio={onStopDubAudio}
                  onGenerateSingleDubRow={onGenerateSingleDubRow}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Floating Context Menu (Agent Monitor Style) */}
      {contextMenu && contextMenu.target === 'row' && (
        <div
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="fixed z-50 bg-[var(--menu-bg)] border border-[var(--border-strong)] rounded-lg shadow-2xl p-1.5 text-xs flex flex-col gap-1 w-68 select-none animate-in fade-in zoom-in-95"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-2 py-1 text-[10px] text-[var(--fg-dim)] uppercase font-bold border-b border-[var(--border)] flex items-center justify-between">
            <span>
              {t('subtitles.selectionActions', {
                defaultValue: 'Actions for selection ({{count}})',
                count: effectiveIndices.length,
              })}
            </span>
            <span className="font-mono text-[var(--accent)] text-[10px]">
              #{effectiveIndices.length > 1 ? `${effectiveIndices[0]}..${effectiveIndices[effectiveIndices.length - 1]}` : effectiveIndices[0]}
            </span>
          </div>

          {onPlayDubAudio &&
            contextMenu.index !== undefined &&
            entries.find((e) => e.index === contextMenu.index)?.audio_file && (
              <button
                type="button"
                onClick={() => {
                  onPlayDubAudio(contextMenu.index!);
                  setContextMenu(null);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-start transition cursor-pointer"
              >
                <Volume2 size={13} color="var(--accent)" />
                <span>{t('subtitles.dubbingPlayAudioBtn')}</span>
              </button>
            )}

          {onTranslateSelected && (
            <button
              type="button"
              onClick={() => {
                onTranslateSelected(effectiveIndices);
                setContextMenu(null);
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-start transition cursor-pointer"
            >
              <Play size={13} color="var(--c-working)" />
              <span>{t('subtitles.translateSelected', { defaultValue: 'Translate selected' })}</span>
            </button>
          )}

          <button
            type="button"
            disabled={!canShiftUp}
            onClick={() => {
              if (canShiftUp) {
                onShiftTranslationsUp(effectiveIndices);
                setContextMenu(null);
              }
            }}
            className={`flex items-center gap-2 px-2.5 py-1.5 rounded text-start transition ${
              canShiftUp
                ? 'hover:bg-[var(--panel-hover)] text-[var(--fg)] cursor-pointer'
                : 'opacity-40 cursor-not-allowed text-[var(--fg-dim)]'
            }`}
          >
            <ArrowUp size={13} color="var(--c-working)" />
            <span>{t('subtitles.shiftUp', { defaultValue: 'Shift translation up (Up)' })}</span>
          </button>

          <button
            type="button"
            disabled={!canShiftDown}
            onClick={() => {
              if (canShiftDown) {
                onShiftTranslationsDown(effectiveIndices);
                setContextMenu(null);
              }
            }}
            className={`flex items-center gap-2 px-2.5 py-1.5 rounded text-start transition ${
              canShiftDown
                ? 'hover:bg-[var(--panel-hover)] text-[var(--fg)] cursor-pointer'
                : 'opacity-40 cursor-not-allowed text-[var(--fg-dim)]'
            }`}
          >
            <ArrowDown size={13} color="var(--c-working)" />
            <span>{t('subtitles.shiftDown', { defaultValue: 'Shift translation down (Down)' })}</span>
          </button>

          <div className="border-t border-[var(--border)] my-0.5" />

          <button
            type="button"
            onClick={() => {
              onDeleteTranslations(effectiveIndices);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--c-awaiting_permission)] text-start transition cursor-pointer"
          >
            <Eraser size={13} />
            <span>{t('subtitles.clearTranslations', { defaultValue: 'Clear translations' })}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onDeleteEntries(effectiveIndices);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--c-errored)] text-start transition font-semibold cursor-pointer"
          >
            <Trash2 size={13} />
            <span>{t('subtitles.deleteEntries', { defaultValue: 'Permanently delete selected subtitles' })}</span>
          </button>

          {onIgnoreCleanupCandidate &&
            contextMenu.index !== undefined &&
            cleanupCandidatesByRow?.get(contextMenu.index) && (
              <button
                type="button"
                onClick={() => {
                  const cand = cleanupCandidatesByRow.get(contextMenu.index!);
                  if (cand) onIgnoreCleanupCandidate(cand);
                  setContextMenu(null);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-start transition cursor-pointer"
              >
                <EyeOff size={13} className="text-rose-400" />
                <span>{t('subtitles.ignoreCleanupPattern')}</span>
              </button>
            )}

          <div className="border-t border-[var(--border)] my-0.5" />

          {onManualInputSelected && (
            <button
              type="button"
              onClick={() => {
                onManualInputSelected(effectiveIndices);
                setContextMenu(null);
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-start transition cursor-pointer"
            >
              <Edit3 size={13} color="var(--accent)" />
              <span>{t('subtitles.manualInputSelected', { defaultValue: 'Manual fix / edit batch...' })}</span>
            </button>
          )}

          {onBulkPasteFromIndex && contextMenu.index && (
            <button
              type="button"
              onClick={() => {
                onBulkPasteFromIndex(contextMenu.index!);
                setContextMenu(null);
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-start transition cursor-pointer"
            >
              <ClipboardPaste size={13} color="var(--accent)" />
              <span>{t('subtitles.bulkPasteFromHere', { defaultValue: 'Bulk paste from this row...' })}</span>
            </button>
          )}

          <div className="border-t border-[var(--border)] my-0.5" />

          <button
            type="button"
            onClick={async () => {
              const textToCopy = getSelectedEntries()
                .map((e) => e.original_text)
                .join('\n');
              await writeTextToClipboard(textToCopy);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-start transition cursor-pointer"
          >
            <Copy size={13} />
            <span>{t('subtitles.copyOriginal', { defaultValue: 'Copy original text' })}</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              const textToCopy = getSelectedEntries()
                .map((e) => e.translated_text)
                .filter(Boolean)
                .join('\n');
              await writeTextToClipboard(textToCopy);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-start transition cursor-pointer"
          >
            <Copy size={13} />
            <span>{t('subtitles.copyTranslation', { defaultValue: 'Copy translation' })}</span>
          </button>

          <div className="border-t border-[var(--border)] my-0.5" />

          <button
            type="button"
            onClick={() => {
              onSelectAll();
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-start transition cursor-pointer"
          >
            <CheckSquare size={13} color="var(--accent)" />
            <span>{t('subtitles.selectAll', { defaultValue: 'Select all (Ctrl+A)' })}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClearSelection();
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg-dim)] hover:text-[var(--fg)] text-start transition cursor-pointer"
          >
            <Square size={13} />
            <span>{t('subtitles.deselectAll', { defaultValue: 'Deselect all (Esc)' })}</span>
          </button>
        </div>
      )}

      {/* Floating Context Menu for empty table area */}
      {contextMenu && contextMenu.target === 'table' && (
        <div
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="fixed z-50 bg-[var(--menu-bg)] border border-[var(--border-strong)] rounded-lg shadow-2xl p-1.5 text-xs flex flex-col gap-1 w-60 select-none animate-in fade-in zoom-in-95"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-2 py-1 text-[10px] text-[var(--fg-dim)] uppercase font-bold border-b border-[var(--border)]">
            {t('subtitles.title', { defaultValue: 'Subtitle Studio' })}
          </div>
          <button
            type="button"
            onClick={() => {
              onSelectAll();
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-start transition cursor-pointer"
          >
            <CheckSquare size={13} color="var(--accent)" />
            <span>{t('subtitles.selectAll', { defaultValue: 'Select all (Ctrl+A)' })}</span>
          </button>
          {selectedIndices.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onClearSelection();
                setContextMenu(null);
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg-dim)] hover:text-[var(--fg)] text-start transition cursor-pointer"
            >
              <Square size={13} />
              <span>{t('subtitles.deselectAll', { defaultValue: 'Deselect all (Esc)' })}</span>
            </button>
          )}
          {onClearAllTranslations && (
            <>
              <div className="border-t border-[var(--border)] my-0.5" />
              <button
                type="button"
                onClick={() => {
                  onClearAllTranslations();
                  setContextMenu(null);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--c-errored)] text-start transition cursor-pointer"
              >
                <Eraser size={13} />
                <span>{t('subtitles.clearAllTranslations', { defaultValue: 'Clear all translations' })}</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
});
