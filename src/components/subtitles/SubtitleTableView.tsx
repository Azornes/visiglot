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
import type { SubtitleQaIssue } from '../../services/subtitleQa';
import type { CleanupCandidate } from '../../services/subtitleCleanup';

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

  const ROW_HEIGHT = 32;
  const OVERSCAN = 12;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setViewportHeight(el.clientHeight || 600);

    const ro = new ResizeObserver((observed) => {
      if (observed[0]?.contentRect.height) {
        setViewportHeight(observed[0].contentRect.height);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scrollRafRef = useRef<number | null>(null);
  const pendingScrollTopRef = useRef(0);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    pendingScrollTopRef.current = e.currentTarget.scrollTop;
    if (scrollRafRef.current === null) {
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null;
        setScrollTop(pendingScrollTopRef.current);
      });
    }
  }, []);

  const selectedSet = useMemo(() => new Set(selectedIndices), [selectedIndices]);
  const activeTranslatingSet = useMemo(
    () => new Set(activeTranslatingIndices),
    [activeTranslatingIndices]
  );

  const totalHeight = entries.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIndex = Math.min(
    entries.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN
  );
  const visibleEntries = entries.slice(startIndex, endIndex);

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

  // Close context menu on outside click only while menu is open
  const isContextMenuOpen = contextMenu !== null;
  useEffect(() => {
    if (!isContextMenuOpen) return;
    const handleWindowClick = () => setContextMenu(null);
    window.addEventListener('click', handleWindowClick);
    return () => window.removeEventListener('click', handleWindowClick);
  }, [isContextMenuOpen]);

  const handleRowClick = (index: number, e: React.MouseEvent) => {
    if (editingCell) return;
    onSelectIndex(index, e.ctrlKey || e.metaKey, e.shiftKey);
  };

  const startEditing = (index: number, field: 'original' | 'translated', initialText: string) => {
    setEditingCell({ index, field });
    setEditValue(initialText);
  };

  const commitEdit = () => {
    if (editingCell) {
      onEditCell(editingCell.index, editingCell.field, editValue);
      setEditingCell(null);
    }
  };

  const cancelEdit = () => {
    setEditingCell(null);
  };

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

  const handleRowContextMenu = (
    index: number,
    field: 'original' | 'translated' | undefined,
    e: React.MouseEvent
  ) => {
    e.preventDefault();
    e.stopPropagation();

    // If right-clicked row is not in current selection, select it
    if (!selectedSet.has(index)) {
      onSelectIndex(index, false, false);
    }

    openContextMenu(e.clientX, e.clientY, 'row', index, field);
  };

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
          startEditing(idx, 'translated', entry.translated_text);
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
  }, [selectedIndices, contextMenu?.index]);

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

  const showDubCols = Boolean(showDubbingColumns || manualDubColumns || hasAnyDubData);
  const gridColsClass = showDubCols
    ? 'grid-cols-[54px_155px_minmax(0,1fr)_minmax(0,1fr)_135px_130px_140px]'
    : 'grid-cols-[54px_180px_1fr_1fr]';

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
        <div>{t('subtitles.colOriginal', { defaultValue: 'Original Text' })}</div>
        <div className="flex items-center justify-between gap-1 pe-1">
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

      {/* Table Body (Virtualized Window) */}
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
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                transform: `translateY(${startIndex * ROW_HEIGHT}px)`,
              }}
              className="divide-y divide-[var(--border)]"
            >
              {visibleEntries.map((entry) => {
                const isSelected = selectedSet.has(entry.index);
                const isTranslating = activeTranslatingSet.has(entry.index);
                const isPlayingThis = playingDubRowIndex === entry.index;

                const cleanupCandidate = cleanupCandidatesByRow?.get(entry.index);

                // Row background color based on status (Agent Monitor palette)
                let rowStyle = 'hover:bg-[var(--panel-hover)]';
                if (isSelected) {
                  rowStyle =
                    'bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] border-l-4 border-l-[var(--accent)] text-[var(--fg-heading)]';
                } else if (isTranslating) {
                  rowStyle = 'bg-[rgba(108,158,221,0.15)] animate-pulse';
                } else if (cleanupCandidate) {
                  rowStyle =
                    'bg-rose-500/12 border-l-4 border-l-rose-500/85 hover:bg-rose-500/20 text-[var(--fg)]';
                } else if (entry.is_edited) {
                  rowStyle =
                    'bg-[rgba(232,130,58,0.08)] text-[var(--c-awaiting_permission)]';
                } else if (entry.is_translated) {
                  rowStyle = 'bg-[rgba(62,207,142,0.06)] text-[var(--fg)]';
                }

                const rowIssues = qaIssuesByRow?.get(entry.index);
                const hasQaError = rowIssues?.some((i) => i.severity === 'error');
                const asrPct =
                  entry.verification_score !== undefined && entry.verification_score !== null
                    ? Math.round(entry.verification_score * 100)
                    : null;
                const cleanupTitle = cleanupCandidate
                  ? t(`subtitles.cleanupReason.${cleanupCandidate.reason}`, {
                      detail: cleanupCandidate.detail || cleanupCandidate.pattern,
                    })
                  : undefined;

                return (
                  <div
                    key={entry.index}
                    id={`sub-row-${entry.index}`}
                    onClick={(e) => handleRowClick(entry.index, e)}
                    onContextMenu={(e) => handleRowContextMenu(entry.index, undefined, e)}
                    style={{ height: `${ROW_HEIGHT}px` }}
                    className={`grid ${gridColsClass} gap-x-1.5 px-2.5 items-center transition cursor-pointer select-none ${rowStyle}`}
                  >
                    {/* Index + QA / Dubbing Audio badge */}
                    <div className="flex items-center justify-center gap-1 text-[var(--fg-dim)] select-none font-semibold text-[11px]">
                      <span>{entry.index}</span>
                      {!showDubCols && entry.audio_file && (
                        <span
                          title={`${entry.audio_duration?.toFixed(2) ?? '?'}s ${entry.timing_quality || ''}`}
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
                      {cleanupCandidate && (
                        <span
                          title={cleanupTitle}
                          className="inline-flex items-center"
                        >
                          <Trash2 size={11} className="text-rose-400" />
                        </span>
                      )}
                      {rowIssues && rowIssues.length > 0 && (
                        <span
                          title={rowIssues.map((i) => i.kind).join(', ')}
                          className="inline-flex items-center"
                        >
                          {hasQaError ? (
                            <AlertCircle size={11} className="text-rose-400" />
                          ) : (
                            <AlertTriangle size={11} className="text-amber-400" />
                          )}
                        </span>
                      )}
                    </div>

                    {/* Timestamp */}
                    <div className="text-[var(--fg-dim)] text-[11px] truncate select-none tabular-nums">
                      {entry.start_time} &rarr; {entry.end_time}
                    </div>

                    {/* Original Text */}
                    <div
                      onDoubleClick={() =>
                        startEditing(entry.index, 'original', entry.original_text)
                      }
                      onContextMenu={(e) =>
                        handleRowContextMenu(entry.index, 'original', e)
                      }
                      className="pr-2 text-[var(--fg)] truncate select-text content-font"
                      title={entry.original_text}
                    >
                      {editingCell?.index === entry.index &&
                      editingCell?.field === 'original' ? (
                        <input
                          ref={editInputRef}
                          type="text"
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          onBlur={commitEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitEdit();
                            if (e.key === 'Escape') cancelEdit();
                          }}
                          className="form-input w-full py-0.5 px-1.5 text-xs content-font"
                        />
                      ) : (
                        <span>{entry.original_text.replace('\n', ' ')}</span>
                      )}
                    </div>

                    {/* Translated Text */}
                    <div
                      onDoubleClick={() =>
                        startEditing(entry.index, 'translated', entry.translated_text)
                      }
                      onContextMenu={(e) =>
                        handleRowContextMenu(entry.index, 'translated', e)
                      }
                      className="pr-1 truncate select-text content-font"
                      title={
                        entry.transcribed_text
                          ? `${entry.translated_text}\n\nASR: ${entry.transcribed_text}`
                          : entry.translated_text
                      }
                    >
                      {editingCell?.index === entry.index &&
                      editingCell?.field === 'translated' ? (
                        <input
                          ref={editInputRef}
                          type="text"
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          onBlur={commitEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitEdit();
                            if (e.key === 'Escape') cancelEdit();
                          }}
                          className="form-input w-full py-0.5 px-1.5 text-xs text-[var(--fg-heading)] content-font"
                        />
                      ) : (
                        <span
                          className={
                            entry.is_translated
                              ? 'text-[var(--fg-heading)]'
                              : 'text-[var(--fg-dim)] opacity-50 italic'
                          }
                        >
                          {entry.is_translated
                            ? entry.translated_text.replace('\n', ' ')
                            : t('subtitles.noTranslationPlaceholder', { defaultValue: '(no translation)' })}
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
                          <span
                            title={entry.voice_name || 'default'}
                            className="text-[var(--fg-dim)] truncate"
                          >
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
                                    onSelectIndex(entry.index, false, false);
                                    onPlayDubAudio?.(entry.index);
                                  }
                                }}
                                title={
                                  isPlayingThis
                                    ? t('subtitles.dubStopRowTooltip')
                                    : t('subtitles.dubPlayRowTooltip')
                                }
                                className="p-1 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] cursor-pointer transition"
                              >
                                {isPlayingThis ? (
                                  <StopSquare size={11} style={{ color: 'var(--c-errored)' }} />
                                ) : (
                                  <Play size={11} style={{ color: 'var(--c-working)' }} />
                                )}
                              </button>
                              <span
                                title={`${entry.audio_duration?.toFixed(2) ?? '?'}s · ${entry.timing_quality || 'ok'}`}
                                className="text-[10.5px] font-mono tabular-nums"
                                style={{
                                  color:
                                    entry.timing_quality === 'too-long' ||
                                    entry.audio_quality === 'critical'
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
                            onGenerateSingleDubRow && (
                              <button
                                type="button"
                                onClick={() => onGenerateSingleDubRow(entry.index)}
                                title={entry.dub_error || t('subtitles.dubRetryRowTooltip')}
                                className="p-1 rounded border border-[var(--c-errored)]/40 bg-[var(--c-errored)]/10 hover:bg-[var(--c-errored)]/20 cursor-pointer"
                              >
                                <RotateCcw size={11} style={{ color: 'var(--c-errored)' }} />
                              </button>
                            )
                          ) : (
                            onGenerateSingleDubRow && (
                              <button
                                type="button"
                                onClick={() => onGenerateSingleDubRow(entry.index)}
                                title={t('subtitles.dubGenerateRowTooltip')}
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
              })}
            </div>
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
                className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-left transition cursor-pointer"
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
              className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-left transition cursor-pointer"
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
            className={`flex items-center gap-2 px-2.5 py-1.5 rounded text-left transition ${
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
            className={`flex items-center gap-2 px-2.5 py-1.5 rounded text-left transition ${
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
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--c-awaiting_permission)] text-left transition cursor-pointer"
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
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--c-errored)] text-left transition font-semibold cursor-pointer"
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
                className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-left transition cursor-pointer"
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
              className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-left transition cursor-pointer"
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
              className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-left transition cursor-pointer"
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
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-left transition cursor-pointer"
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
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-left transition cursor-pointer"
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
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-left transition cursor-pointer"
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
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg-dim)] hover:text-[var(--fg)] text-left transition cursor-pointer"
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
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-left transition cursor-pointer"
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
              className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg-dim)] hover:text-[var(--fg)] text-left transition cursor-pointer"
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
                className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--c-errored)] text-left transition cursor-pointer"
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
