import { memo, useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Check,
  AlertCircle,
  RefreshCw,
  Copy,
  Eraser,
  X,
  RotateCcw,
  RotateCw,
  Sparkles,
  Wand2,
  Plus,
  Minus,
  AlertTriangle,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useClipboard, useVirtualList, soundEffects } from '../../shared-ui';
import { useLazyTooltip } from '../../hooks/useLazyTooltip';
import type { SubtitleEntry } from '../../types';
import {
  cleanSubtitleResponseText,
  parseSubtitleInputBlock,
  buildSubtitlePrompt,
  alignSubtitleSequences,
} from '../../services/subtitleOperations';

interface ManualInputDialogProps {
  chunk: SubtitleEntry[];
  rawResponse: string;
  errorMessage: string;
  initialDraftText?: string;
  onDraftChange?: (text: string) => void;
  onSubmit: (translations: string[]) => void;
  onSkip: () => void;
  onCancel: () => void;
  targetLang?: string;
  promptProfile?: string;
  customPrompt?: string;
}

const LINE_HEIGHT_PX = 24;
const DRIFT_DEBOUNCE_MS = 350;
const MAX_LIVE_DRIFT_CELLS = 25_000_000;

function countNewlineRows(text: string): number {
  let count = 1;
  for (let idx = text.indexOf('\n'); idx !== -1; idx = text.indexOf('\n', idx + 1)) {
    count++;
  }
  return count;
}

interface ManualInputLeftRowProps {
  entry: SubtitleEntry;
  idx: number;
  isEven: boolean;
  isProbableDrift: boolean;
  isActiveMismatch: boolean;
  shortStartTime: string;
  flatOrig: string;
  probableGapTooltip: string;
  probableGapBadge: string;
  onRowClick: (idx: number) => void;
}

const ManualInputLeftRow = memo(
  ({
    entry,
    idx,
    isEven,
    isProbableDrift,
    isActiveMismatch,
    shortStartTime,
    flatOrig,
    probableGapTooltip,
    probableGapBadge,
    onRowClick,
  }: ManualInputLeftRowProps) => {
    const rowTooltipRef = useLazyTooltip<HTMLDivElement>(true, () => {
      return `#${idx + 1} (${entry.start_time} - ${entry.end_time})\n${entry.original_text}${
        isProbableDrift ? `\n⚠️ ${probableGapTooltip}` : ''
      }`;
    });

    return (
      <div
        ref={rowTooltipRef}
        data-tooltip-lazy="1"
        data-row-idx={idx}
        onClick={() => onRowClick(idx)}
        style={{ contain: 'layout style' }}
        className={`h-6 flex items-center px-2 whitespace-pre cursor-pointer ${
          isActiveMismatch
            ? 'bg-[var(--accent)]/20 border-s-4 border-[var(--accent)]'
            : isProbableDrift
              ? 'bg-amber-500/20 border-s-2 border-amber-500'
              : `${isEven ? 'bg-transparent' : 'bg-[var(--control-bg)]/25'} data-[hovered=true]:bg-[var(--panel-hover)]`
        }`}
      >
        <span className="text-[var(--fg-dim)] select-none me-2 w-7 text-end flex-shrink-0 font-medium">
          {idx + 1}.
        </span>
        <span className="text-[10px] text-[var(--accent)] font-mono select-none px-1 rounded bg-[var(--control-bg)] me-2 flex-shrink-0 opacity-80">
          {shortStartTime}
        </span>
        {isProbableDrift && (
          <span
            className="text-[10px] text-amber-400 font-semibold flex items-center gap-0.5 px-1 rounded bg-amber-500/20 me-1.5 select-none shrink-0"
            title={probableGapTooltip}
          >
            <AlertTriangle size={10} />
            <span>{probableGapBadge}</span>
          </span>
        )}
        <span className="text-[var(--fg)] pe-4">{flatOrig}</span>
      </div>
    );
  }
);

export const ManualInputDialog = ({
  chunk,
  rawResponse,
  errorMessage,
  initialDraftText,
  onDraftChange,
  onSubmit,
  onSkip,
  onCancel,
  targetLang,
  promptProfile,
  customPrompt,
}: ManualInputDialogProps) => {
  const { t } = useTranslation();
  const { copy, isCopied } = useClipboard();

  const initialText = initialDraftText ?? cleanSubtitleResponseText(rawResponse);
  const [prevRawResponse, setPrevRawResponse] = useState(rawResponse);
  const [editedText, setEditedText] = useState(initialText);
  const [driftSourceText, setDriftSourceText] = useState(initialText);

  const editedTextRef = useRef(editedText);

  const historyRef = useRef<string[]>([initialText]);
  const historyIndexRef = useRef(0);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const driftDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const unifiedScrollRef = useRef<HTMLDivElement | null>(null);
  const rightTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const leftColumnRef = useRef<HTMLDivElement | null>(null);
  const gutterColumnRef = useRef<HTMLDivElement | null>(null);
  const hoveredRowRef = useRef<number | null>(null);

  if (prevRawResponse !== rawResponse) {
    setPrevRawResponse(rawResponse);
    const resetText = initialDraftText ?? cleanSubtitleResponseText(rawResponse);
    setEditedText(resetText);
    setDriftSourceText(resetText);
    setCanUndo(false);
    setCanRedo(false);
  }

  useEffect(() => {
    editedTextRef.current = editedText;
  }, [editedText]);

  useEffect(() => {
    const resetText = initialDraftText ?? cleanSubtitleResponseText(rawResponse);
    historyRef.current = [resetText];
    historyIndexRef.current = 0;
  }, [rawResponse, initialDraftText]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (driftDebounceTimerRef.current) clearTimeout(driftDebounceTimerRef.current);
    };
  }, []);

  const clearPendingTimers = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (driftDebounceTimerRef.current) {
      clearTimeout(driftDebounceTimerRef.current);
      driftDebounceTimerRef.current = null;
    }
  }, []);

  const pushHistory = useCallback((newText: string) => {
    if (newText === historyRef.current[historyIndexRef.current]) return;
    const nextHistory = historyRef.current.slice(0, historyIndexRef.current + 1);
    nextHistory.push(newText);
    if (nextHistory.length > 50) nextHistory.shift();
    historyRef.current = nextHistory;
    historyIndexRef.current = nextHistory.length - 1;
    setCanUndo(historyIndexRef.current > 0);
    setCanRedo(false);
  }, []);

  const handleUndo = useCallback(() => {
    if (historyIndexRef.current > 0) {
      clearPendingTimers();
      historyIndexRef.current -= 1;
      const text = historyRef.current[historyIndexRef.current];
      editedTextRef.current = text;
      setEditedText(text);
      setDriftSourceText(text);
      onDraftChange?.(text);
      setCanUndo(historyIndexRef.current > 0);
      setCanRedo(true);
    }
  }, [clearPendingTimers, onDraftChange]);

  const handleRedo = useCallback(() => {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      clearPendingTimers();
      historyIndexRef.current += 1;
      const text = historyRef.current[historyIndexRef.current];
      editedTextRef.current = text;
      setEditedText(text);
      setDriftSourceText(text);
      onDraftChange?.(text);
      setCanUndo(true);
      setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
    }
  }, [clearPendingTimers, onDraftChange]);

  const updateTextWithHistory = useCallback(
    (newText: string) => {
      clearPendingTimers();
      editedTextRef.current = newText;
      setEditedText(newText);
      setDriftSourceText(newText);
      onDraftChange?.(newText);
      pushHistory(newText);
    },
    [clearPendingTimers, onDraftChange, pushHistory]
  );

  const handleTextareaChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const val = e.target.value;
      editedTextRef.current = val;
      setEditedText(val);
      onDraftChange?.(val);

      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        pushHistory(val);
      }, 400);

      if (driftDebounceTimerRef.current) clearTimeout(driftDebounceTimerRef.current);
      driftDebounceTimerRef.current = setTimeout(() => {
        setDriftSourceText(val);
      }, DRIFT_DEBOUNCE_MS);
    },
    [onDraftChange, pushHistory]
  );

  const parsedLines = useMemo(() => parseSubtitleInputBlock(editedText), [editedText]);

  const expectedCount = chunk.length;
  const currentCount = parsedLines.length;
  const isMatch = currentCount === expectedCount;
  const difference = currentCount - expectedCount;

  // Raw physical line count inside textarea (including blank lines if any)
  const rawLineCount = useMemo(() => countNewlineRows(editedText), [editedText]);
  const totalGutterLines = Math.max(expectedCount, rawLineCount);

  const origTexts = useMemo(() => chunk.map((e) => e.original_text), [chunk]);
  const flattenedOriginals = useMemo(
    () => chunk.map((e) => e.original_text.replace(/\r?\n/g, ' ')),
    [chunk]
  );

  const driftParsedLines = useMemo(
    () => (driftSourceText === editedText ? parsedLines : parseSubtitleInputBlock(driftSourceText)),
    [driftSourceText, editedText, parsedLines]
  );
  const isDriftMatch = driftParsedLines.length === expectedCount;

  // Detect sequence drift points when there is a mismatch (debounced while typing)
  const driftResult = useMemo(() => {
    if (isMatch || isDriftMatch || driftParsedLines.length === 0) return null;
    if (expectedCount * driftParsedLines.length > MAX_LIVE_DRIFT_CELLS) return null;
    return alignSubtitleSequences(origTexts, driftParsedLines);
  }, [origTexts, driftParsedLines, isMatch, isDriftMatch, expectedCount]);

  const probableDriftIndices = useMemo(() => {
    if (!driftResult || !driftResult.driftPoints) return new Set<number>();
    return new Set(driftResult.driftPoints.map((d) => d.originalIndex));
  }, [driftResult]);

  const mismatchIndices = useMemo(() => {
    if (isMatch) return [];
    const seen = new Set<number>();
    if (driftResult?.driftPoints) {
      for (const dp of driftResult.driftPoints) {
        if (dp.originalIndex >= 0 && dp.originalIndex < expectedCount) {
          seen.add(dp.originalIndex);
        }
      }
    }
    if (seen.size === 0) {
      if (difference < 0 && expectedCount > 0) {
        seen.add(Math.min(Math.max(0, currentCount), expectedCount - 1));
      } else if (difference > 0) {
        seen.add(expectedCount);
      }
    }
    return Array.from(seen).sort((a, b) => a - b);
  }, [isMatch, driftResult, expectedCount, difference, currentCount]);

  const [activeMismatchPos, setActiveMismatchPos] = useState(0);
  const safeMismatchPos =
    mismatchIndices.length > 0 ? Math.min(activeMismatchPos, mismatchIndices.length - 1) : 0;
  const activeMismatchLine =
    !isMatch && mismatchIndices.length > 0 ? mismatchIndices[safeMismatchPos] : null;

  const focusAndScrollToLine = useCallback((lineIndex: number) => {
    const scrollContainer = unifiedScrollRef.current;
    if (scrollContainer) {
      const targetTop = Math.max(
        0,
        lineIndex * LINE_HEIGHT_PX - Math.floor(scrollContainer.clientHeight * 0.35)
      );
      scrollContainer.scrollTop = targetTop;
    }

    const textarea = rightTextareaRef.current;
    if (!textarea) return;
    const lines = editedTextRef.current.split('\n');
    const clampedLine = Math.min(lineIndex, Math.max(0, lines.length - 1));
    let charPos = 0;
    for (let i = 0; i < clampedLine; i++) {
      charPos += lines[i].length + 1;
    }
    const lineLen = lines[clampedLine]?.length || 0;
    textarea.focus({ preventScroll: true });
    textarea.setSelectionRange(charPos, charPos + lineLen);
  }, []);

  const jumpToMismatchAt = useCallback(
    (nextPos: number) => {
      if (mismatchIndices.length === 0) return;
      const len = mismatchIndices.length;
      const wrapped = ((nextPos % len) + len) % len;
      setActiveMismatchPos(wrapped);
      focusAndScrollToLine(mismatchIndices[wrapped]);
    },
    [mismatchIndices, focusAndScrollToLine]
  );

  const handleAutoAlign = useCallback(() => {
    const result = alignSubtitleSequences(origTexts, parsedLines);
    if (result.hasGapsInserted || result.alignedTranslations.length === expectedCount) {
      const newText = result.alignedTranslations.join('\n');
      updateTextWithHistory(newText);
      soundEffects.playSuccessChime();
    }
  }, [origTexts, parsedLines, expectedCount, updateTextWithHistory]);

  const handleInsertRowAt = useCallback(
    (lineIndex: number) => {
      const lines = editedTextRef.current.split('\n');
      while (lines.length < lineIndex) {
        lines.push('');
      }
      lines.splice(lineIndex, 0, '');
      const newText = lines.join('\n');
      updateTextWithHistory(newText);
      soundEffects.playSuccessChime();
    },
    [updateTextWithHistory]
  );

  const handleDeleteRowAt = useCallback(
    (lineIndex: number) => {
      const lines = editedTextRef.current.split('\n');
      if (lineIndex < lines.length) {
        lines.splice(lineIndex, 1);
        const newText = lines.join('\n');
        updateTextWithHistory(newText);
        soundEffects.playSuccessChime();
      }
    },
    [updateTextWithHistory]
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const clipboardText = e.clipboardData.getData('text');
      if (!clipboardText) return;

      const aligned = parseSubtitleInputBlock(clipboardText, {
        stripLineNumbers: true,
        filterEmpty: false,
        preserveNumberedGaps: true,
        expectedCount,
      });

      if (aligned.length === expectedCount) {
        e.preventDefault();
        const newText = aligned.join('\n');
        updateTextWithHistory(newText);
        soundEffects.playSuccessChime();
      }
    },
    [expectedCount, updateTextWithHistory]
  );

  const isMatchRef = useRef(isMatch);
  const parsedLinesRef = useRef(parsedLines);

  useEffect(() => {
    isMatchRef.current = isMatch;
    parsedLinesRef.current = parsedLines;
  }, [isMatch, parsedLines]);

  const handleSubmit = useCallback(() => {
    if (isMatchRef.current) {
      onSubmit(parsedLinesRef.current);
    }
  }, [onSubmit]);

  // Keyboard shortcuts: Escape to cancel, Ctrl+Enter to submit, Ctrl+Z (Undo), Ctrl+Y / Ctrl+Shift+Z (Redo)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        if (isMatchRef.current) {
          e.preventDefault();
          handleSubmit();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          e.preventDefault();
          handleRedo();
        } else {
          e.preventDefault();
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'F8' && mismatchIndices.length > 0) {
        e.preventDefault();
        jumpToMismatchAt(e.shiftKey ? safeMismatchPos - 1 : safeMismatchPos + 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSubmit, onCancel, handleUndo, handleRedo, mismatchIndices.length, jumpToMismatchAt, safeMismatchPos]);

  const handleCopyPrompt = () => {
    const promptText = buildSubtitlePrompt(chunk, {
      targetLang,
      promptProfile,
      customPrompt,
    });
    void copy(promptText, 'manual-dialog-prompt');
    soundEffects.playSuccessChime();
  };

  const handleCopyOriginal = () => {
    const textToCopy = flattenedOriginals
      .map((text, idx) => `${idx + 1}. ${text}`)
      .join('\n');
    void copy(textToCopy, 'manual-dialog-orig');
    soundEffects.playSuccessChime();
  };

  const handleInsertOriginal = () => {
    const originalJoined = flattenedOriginals.join('\n');
    updateTextWithHistory(originalJoined);
  };

  const handleStripNumbers = () => {
    const cleaned = cleanSubtitleResponseText(editedTextRef.current);
    updateTextWithHistory(cleaned);
  };

  const handleLeftLineClick = useCallback(
    (lineIndex: number) => {
      if (window.getSelection()?.toString()) return;
      if (!rightTextareaRef.current) return;

      const currentText = editedTextRef.current;
      const lines = currentText.split('\n');
      if (lineIndex < lines.length) {
        let charPos = 0;
        for (let i = 0; i < lineIndex; i++) {
          charPos += lines[i].length + 1; // +1 for newline character
        }
        rightTextareaRef.current.focus();
        rightTextareaRef.current.setSelectionRange(charPos, charPos + (lines[lineIndex]?.length || 0));
      } else {
        const missingCount = lineIndex - lines.length + 1;
        const newText = currentText + '\n'.repeat(missingCount);
        updateTextWithHistory(newText);
        setTimeout(() => {
          if (!rightTextareaRef.current) return;
          rightTextareaRef.current.focus();
          rightTextareaRef.current.setSelectionRange(newText.length, newText.length);
        }, 0);
      }
    },
    [updateTextWithHistory]
  );

  const handleTextareaClick = useCallback(
    (e: React.MouseEvent<HTMLTextAreaElement>) => {
      const textarea = e.currentTarget;
      if (textarea.selectionStart !== textarea.selectionEnd) return;
      if (window.getSelection()?.toString()) return;

      const rect = textarea.getBoundingClientRect();
      const offsetY = e.clientY - rect.top - 8; // subtract py-2 (8px)
      if (offsetY <= 0) return;

      const clickedLine = Math.floor(offsetY / LINE_HEIGHT_PX);
      const currentText = editedTextRef.current;
      const lineCount = countNewlineRows(currentText);

      if (clickedLine >= lineCount && clickedLine < expectedCount) {
        const missingCount = clickedLine - lineCount + 1;
        const newText = currentText + '\n'.repeat(missingCount);
        updateTextWithHistory(newText);
        setTimeout(() => {
          if (!rightTextareaRef.current) return;
          rightTextareaRef.current.focus();
          rightTextareaRef.current.setSelectionRange(newText.length, newText.length);
        }, 0);
      }
    },
    [expectedCount, updateTextWithHistory]
  );

  // Imperative DOM hover sync across left column and gutter — avoids React re-renders on mouse move
  const setHoveredRowAttr = useCallback((idx: number | null, active: boolean) => {
    if (idx === null) return;
    const selector = `[data-row-idx="${idx}"]`;
    const leftEl = leftColumnRef.current?.querySelector(selector);
    const gutterEl = gutterColumnRef.current?.querySelector(selector);
    if (active) {
      leftEl?.setAttribute('data-hovered', 'true');
      gutterEl?.setAttribute('data-hovered', 'true');
    } else {
      leftEl?.removeAttribute('data-hovered');
      gutterEl?.removeAttribute('data-hovered');
    }
  }, []);

  const handleDelegatedMouseOver = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const rowEl = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-row-idx]');
      const nextIdx = rowEl ? Number(rowEl.dataset.rowIdx) : null;
      const validIdx = nextIdx !== null && !Number.isNaN(nextIdx) ? nextIdx : null;
      if (hoveredRowRef.current === validIdx) return;
      setHoveredRowAttr(hoveredRowRef.current, false);
      hoveredRowRef.current = validIdx;
      setHoveredRowAttr(validIdx, true);
    },
    [setHoveredRowAttr]
  );

  const handleDelegatedMouseLeave = useCallback(() => {
    if (hoveredRowRef.current === null) return;
    setHoveredRowAttr(hoveredRowRef.current, false);
    hoveredRowRef.current = null;
  }, [setHoveredRowAttr]);

  // Keep all rows mounted up to 1500 lines (like Excel) so fast scrolling never flashes blank;
  // above 1500 lines, virtualize with a generous 80-row overscan buffer.
  const {
    startIndex,
    endIndex,
    offsetTop,
    totalHeight,
    onScroll: handleVirtualScroll,
  } = useVirtualList({
    containerRef: unifiedScrollRef,
    itemCount: totalGutterLines,
    itemHeight: LINE_HEIGHT_PX,
    overscan: 80,
    threshold: 1500,
  });

  const leftEndIndex = Math.min(endIndex, expectedCount - 1);
  const hasVisibleLeftRows = expectedCount > 0 && startIndex <= leftEndIndex;
  const leftTopPadding = hasVisibleLeftRows ? offsetTop : 0;
  const leftRenderedHeight = hasVisibleLeftRows
    ? (leftEndIndex - startIndex + 1) * LINE_HEIGHT_PX
    : 0;
  const leftBottomPadding = Math.max(0, totalHeight - leftTopPadding - leftRenderedHeight);

  const hasVisibleGutterRows = totalGutterLines > 0 && startIndex <= endIndex;
  const gutterTopPadding = hasVisibleGutterRows ? offsetTop : 0;
  const gutterRenderedHeight = hasVisibleGutterRows
    ? (endIndex - startIndex + 1) * LINE_HEIGHT_PX
    : 0;
  const gutterBottomPadding = Math.max(0, totalHeight - gutterTopPadding - gutterRenderedHeight);

  const probableGapTooltip = t('subtitles.probableGapTooltip');
  const probableGapBadge = t('subtitles.probableGapBadge', { defaultValue: 'gap?' });
  const insertLineHereTitle = t('subtitles.insertLineHere');
  const deleteLineHereTitle = t('subtitles.deleteLineHere');

  // Left column rows only re-render when visible slice, chunk, or drift detection changes (not per keystroke)
  const leftRowsContent = useMemo(() => {
    if (!hasVisibleLeftRows) return null;
    return chunk.slice(startIndex, leftEndIndex + 1).map((entry, offset) => {
      const idx = startIndex + offset;
      const isEven = idx % 2 === 0;
      const isProbableDrift = probableDriftIndices.has(idx);
      const isActiveMismatch = activeMismatchLine === idx;
      const commaIdx = entry.start_time.indexOf(',');
      const shortStartTime = commaIdx === -1 ? entry.start_time : entry.start_time.slice(0, commaIdx);
      const flatOrig = flattenedOriginals[idx];

      return (
        <ManualInputLeftRow
          key={entry.index}
          entry={entry}
          idx={idx}
          isEven={isEven}
          isProbableDrift={isProbableDrift}
          isActiveMismatch={isActiveMismatch}
          shortStartTime={shortStartTime}
          flatOrig={flatOrig}
          probableGapTooltip={probableGapTooltip}
          probableGapBadge={probableGapBadge}
          onRowClick={handleLeftLineClick}
        />
      );
    });
  }, [
    hasVisibleLeftRows,
    startIndex,
    leftEndIndex,
    chunk,
    probableDriftIndices,
    activeMismatchLine,
    flattenedOriginals,
    handleLeftLineClick,
    probableGapTooltip,
    probableGapBadge,
  ]);

  const gutterRowsContent = useMemo(() => {
    if (!hasVisibleGutterRows) return null;
    const count = endIndex - startIndex + 1;
    return Array.from({ length: count }, (_, offset) => {
      const idx = startIndex + offset;
      const num = idx + 1;
      const isExtra = idx >= expectedCount;
      const isMissing = idx >= rawLineCount && idx < expectedCount;
      const isEven = idx % 2 === 0;
      const isProbableDrift = probableDriftIndices.has(idx);
      const isActiveMismatch = activeMismatchLine === idx;

      return (
        <div
          key={idx}
          data-row-idx={idx}
          style={{ contain: 'layout style' }}
          className={`group/gutter h-6 flex items-center justify-between px-1 font-mono ${
            isActiveMismatch
              ? 'bg-[var(--accent)]/25'
              : isProbableDrift
                ? 'bg-amber-500/20'
                : `${isEven ? 'bg-transparent' : 'bg-[var(--control-bg)]/25'} data-[hovered=true]:bg-[var(--panel-hover)] hover:bg-[var(--panel-hover)]`
          }`}
        >
          <div
            className="hidden group-data-[hovered=true]/gutter:flex group-hover/gutter:flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => handleInsertRowAt(idx)}
              className="w-3.5 h-3.5 rounded flex items-center justify-center bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[var(--fg-dim)] cursor-pointer"
              title={insertLineHereTitle}
              aria-label={insertLineHereTitle}
            >
              <Plus size={9} />
            </button>
            {idx < rawLineCount && (
              <button
                type="button"
                onClick={() => handleDeleteRowAt(idx)}
                className="w-3.5 h-3.5 rounded flex items-center justify-center bg-[var(--control-bg)] hover:bg-[var(--c-errored)] hover:text-white border border-[var(--border)] text-[var(--fg-dim)] cursor-pointer"
                title={deleteLineHereTitle}
                aria-label={deleteLineHereTitle}
              >
                <Minus size={9} />
              </button>
            )}
          </div>

          <div
            className="w-5 flex group-data-[hovered=true]/gutter:hidden group-hover/gutter:hidden items-center shrink-0"
            title={isProbableDrift ? probableGapTooltip : undefined}
          >
            {isProbableDrift && (
              <AlertTriangle size={11} className="text-amber-400 me-0.5 shrink-0" />
            )}
          </div>

          <span
            onClick={() => handleLeftLineClick(idx)}
            className={`text-[11px] cursor-pointer ms-auto pe-1 ${
              isMissing
                ? 'text-[var(--c-errored)] font-semibold'
                : isExtra
                ? 'text-[var(--c-processing)] font-semibold'
                : 'text-[var(--fg-dim)]'
            }`}
          >
            {isExtra ? `+${num}` : num}
          </span>
        </div>
      );
    });
  }, [
    hasVisibleGutterRows,
    startIndex,
    endIndex,
    expectedCount,
    rawLineCount,
    probableDriftIndices,
    activeMismatchLine,
    handleInsertRowAt,
    handleDeleteRowAt,
    handleLeftLineClick,
    insertLineHereTitle,
    deleteLineHereTitle,
    probableGapTooltip,
  ]);

  const rightBackdropRows = useMemo(() => {
    if (!hasVisibleGutterRows) return null;
    const count = endIndex - startIndex + 1;
    return Array.from({ length: count }, (_, offset) => {
      const idx = startIndex + offset;
      const isExtra = idx >= expectedCount;
      const isMissing = idx >= rawLineCount && idx < expectedCount;
      const isProbableDrift = probableDriftIndices.has(idx);
      const isActiveMismatch = activeMismatchLine === idx;
      const isEven = idx % 2 === 0;

      let rowBg = isEven ? '' : 'bg-[var(--control-bg)]/15';
      if (isActiveMismatch) {
        rowBg = 'bg-[var(--accent)]/18 border-s-2 border-[var(--accent)]';
      } else if (isProbableDrift) {
        rowBg = 'bg-amber-500/15 border-s-2 border-amber-500/75';
      } else if (isExtra || isMissing) {
        rowBg = 'bg-[var(--c-errored)]/10 border-s-2 border-[var(--c-errored)]/60';
      }

      return <div key={idx} className={`h-6 w-full ${rowBg}`} />;
    });
  }, [
    hasVisibleGutterRows,
    startIndex,
    endIndex,
    expectedCount,
    rawLineCount,
    probableDriftIndices,
    activeMismatchLine,
  ]);

  const isCopiedOriginal = isCopied('manual-dialog-orig');
  const isCopiedPrompt = isCopied('manual-dialog-prompt');

  const differenceText =
    difference < 0
      ? t('subtitles.missingLinesCount', {
          defaultValue: 'missing {{count}}',
          count: Math.abs(difference),
        })
      : t('subtitles.extraLinesCount', {
          defaultValue: 'extra {{count}}',
          count: difference,
        });

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden bg-[var(--bg-card)] select-none">
      {/* Compact Top Bar: Title, Status, Gap Auto-Align & Close */}
      <div className="px-3 py-1.5 border-b border-[var(--border)] bg-[var(--panel)] flex items-center justify-between gap-2 shrink-0 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="w-6 h-6 rounded-md flex items-center justify-center bg-[var(--control-bg)] border border-[var(--border)] shrink-0"
            title={
              isMatch
                ? t('subtitles.lineCountValid', { defaultValue: 'Line count valid' })
                : t('subtitles.manualInputSubtitle', {
                    defaultValue: 'Line count mismatch detected: {{error}}',
                    error: errorMessage || t('subtitles.correctionRequired', { defaultValue: 'Correction required' }),
                  })
            }
          >
            {isMatch ? (
              <Check size={14} className="text-[var(--c-new)]" />
            ) : (
              <AlertCircle size={14} color="var(--c-awaiting_permission)" />
            )}
          </div>
          <h2 className="text-xs font-bold text-[var(--fg-heading)] truncate">
            {t('subtitles.manualInputTitle', { defaultValue: 'Manual Batch Translation Correction (Manual Input)' })}
          </h2>
          {!isMatch && errorMessage && (
            <span
              className="hidden lg:inline-block text-[11px] text-[var(--fg-dim)] truncate max-w-[300px] border-s border-[var(--border)] ps-2"
              title={errorMessage}
            >
              {errorMessage}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isMatch && mismatchIndices.length > 0 && (
            <div className="inline-flex items-center rounded border border-[var(--c-awaiting_permission)]/50 bg-[var(--c-awaiting_permission)]/12 h-6 overflow-hidden text-[11px]">
              <button
                type="button"
                data-testid="manual-mismatch-prev-btn"
                onClick={() => jumpToMismatchAt(safeMismatchPos - 1)}
                title={t('subtitles.manualMismatchPrevTooltip')}
                aria-label={t('subtitles.manualMismatchPrevTooltip')}
                className="px-1.5 h-full flex items-center text-[var(--c-awaiting_permission)] hover:bg-[var(--c-awaiting_permission)]/20 cursor-pointer"
              >
                <ChevronUp size={13} />
              </button>
              <button
                type="button"
                data-testid="manual-mismatch-jump-btn"
                onClick={() => jumpToMismatchAt(safeMismatchPos)}
                title={t('subtitles.manualMismatchJumpTooltip', {
                  line: (activeMismatchLine ?? 0) + 1,
                })}
                aria-label={t('subtitles.manualMismatchJumpTooltip', {
                  line: (activeMismatchLine ?? 0) + 1,
                })}
                className="px-2 h-full inline-flex items-center gap-1 border-x border-[var(--c-awaiting_permission)]/30 font-mono text-[var(--fg-heading)] hover:bg-[var(--c-awaiting_permission)]/20 cursor-pointer whitespace-nowrap"
              >
                <AlertTriangle size={11} className="text-[var(--c-awaiting_permission)] shrink-0" />
                <span>
                  {t('subtitles.manualMismatchCounter', {
                    current: safeMismatchPos + 1,
                    total: mismatchIndices.length,
                    line: (activeMismatchLine ?? 0) + 1,
                  })}
                </span>
              </button>
              <button
                type="button"
                data-testid="manual-mismatch-next-btn"
                onClick={() => jumpToMismatchAt(safeMismatchPos + 1)}
                title={t('subtitles.manualMismatchNextTooltip')}
                aria-label={t('subtitles.manualMismatchNextTooltip')}
                className="px-1.5 h-full flex items-center text-[var(--c-awaiting_permission)] hover:bg-[var(--c-awaiting_permission)]/20 cursor-pointer"
              >
                <ChevronDown size={13} />
              </button>
            </div>
          )}

          {!isMatch && driftResult?.hasGapsInserted && (
            <button
              type="button"
              onClick={handleAutoAlign}
              className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1.5 font-medium border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--panel-hover)] cursor-pointer rounded shadow-sm whitespace-nowrap"
              title={t('subtitles.autoAlignTooltip')}
            >
              <Wand2 size={12} className="text-[var(--accent)]" />
              <span>{t('subtitles.autoAlign', { defaultValue: 'Auto-align' })}</span>
              <span className="text-[10px] opacity-80">
                ({t('subtitles.probableGapCount', {
                  count: driftResult.driftPoints.length,
                  defaultValue: '{{count}} gaps detected',
                })})
              </span>
            </button>
          )}

          <div
            className={`settings-badge ${isMatch ? 'active' : 'disabled'} whitespace-nowrap`}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
          >
            <span className={`dot-indicator ${isMatch ? 'dot-idle' : 'dot-needs'}`} />
            <span>
              {isMatch
                ? t('subtitles.lineCountValid', { defaultValue: 'Line count valid' })
                : `${t('subtitles.lineCountMismatch', {
                    defaultValue: 'Mismatch ({{current}}/{{expected}})',
                    current: currentCount,
                    expected: expectedCount,
                  })} · ${differenceText}`}
            </span>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="icon-btn shrink-0"
            style={{ width: '24px', height: '24px' }}
            title={t('common.close', { defaultValue: 'Close' })}
            aria-label={t('common.close', { defaultValue: 'Close' })}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Sticky Column Headers */}
      <div className="grid grid-cols-2 divide-x divide-[var(--border)] border-b border-[var(--border)] bg-[var(--panel)]/60 shrink-0 select-none">
        {/* Left Header */}
        <div className="px-2.5 py-1.5 text-xs font-semibold text-[var(--fg-dim)] flex items-center justify-between gap-2 min-w-0">
          <span className="uppercase tracking-wider truncate">
            {t('subtitles.originalLines', {
              defaultValue: 'Original lines ({{count}}):',
              count: expectedCount,
            })}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1.5 font-medium border-[var(--accent)]/40 hover:border-[var(--accent)] text-[var(--fg)] cursor-pointer whitespace-nowrap"
              title={t('subtitles.copyPromptTooltip')}
            >
              {isCopiedPrompt ? (
                <Check size={12} className="text-[var(--c-new)]" />
              ) : (
                <Sparkles size={12} className="text-[var(--accent)]" />
              )}
              <span>
                {isCopiedPrompt
                  ? t('common.copied', { defaultValue: 'Copied!' })
                  : t('subtitles.copyPrompt', { defaultValue: 'Copy Prompt (AI)' })}
              </span>
            </button>

            <button
              type="button"
              onClick={handleCopyOriginal}
              className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title={t('subtitles.copyLinesOnly', { defaultValue: 'Copy lines only' })}
            >
              {isCopiedOriginal ? (
                <Check size={12} className="text-[var(--c-new)]" />
              ) : (
                <Copy size={12} />
              )}
              <span>
                {isCopiedOriginal
                  ? t('common.copied', { defaultValue: 'Copied!' })
                  : t('subtitles.copyOriginal', { defaultValue: 'Copy original' })}
              </span>
            </button>
          </div>
        </div>

        {/* Right Header */}
        <div className="px-2.5 py-1.5 text-xs font-semibold text-[var(--fg-dim)] flex items-center justify-between gap-2 min-w-0">
          <span className="uppercase tracking-wider truncate">
            {t('subtitles.editableTranslation', {
              defaultValue: 'Editable Translation ({{current}} / {{expected}}):',
              current: currentCount,
              expected: expectedCount,
            })}
          </span>

          <div className="flex items-center gap-1 shrink-0">
            {/* Undo & Redo Buttons */}
            <div className="flex items-center gap-1 border-e border-[var(--border)] pe-1 me-0.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1 disabled:opacity-30 disabled:cursor-not-allowed whitespace-nowrap"
                title={t('subtitles.undoTooltip', { defaultValue: 'Undo (Ctrl+Z)' })}
              >
                <RotateCcw size={11} />
                <span>{t('subtitles.undo', { defaultValue: 'Undo' })}</span>
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1 disabled:opacity-30 disabled:cursor-not-allowed whitespace-nowrap"
                title={t('subtitles.redoTooltip', { defaultValue: 'Redo (Ctrl+Y / Ctrl+Shift+Z)' })}
              >
                <RotateCw size={11} />
                <span>{t('subtitles.redo', { defaultValue: 'Redo' })}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleAutoAlign}
              disabled={isMatch}
              className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1 border-[var(--accent)]/40 hover:border-[var(--accent)] text-[var(--accent)] disabled:opacity-30 disabled:cursor-not-allowed whitespace-nowrap"
              title={t('subtitles.autoAlignTooltip', { defaultValue: 'Detects missing lines and aligns translation with original' })}
            >
              <Wand2 size={11} />
              <span>{t('subtitles.autoAlignShort', { defaultValue: 'Align' })}</span>
            </button>

            <button
              type="button"
              onClick={handleInsertOriginal}
              className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1 whitespace-nowrap"
              title={t('subtitles.insertOriginal', { defaultValue: 'Insert original' })}
            >
              <RefreshCw size={11} />
              <span>{t('subtitles.insertOriginal', { defaultValue: 'Insert original' })}</span>
            </button>
            <button
              type="button"
              onClick={handleStripNumbers}
              className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1 whitespace-nowrap"
              title={t('subtitles.cleanNumbers', { defaultValue: 'Strip numbering' })}
            >
              <Eraser size={11} />
              <span>{t('subtitles.cleanNumbers', { defaultValue: 'Strip numbering' })}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Unified Vertical Scroll Container */}
      <div
        ref={unifiedScrollRef}
        onScroll={handleVirtualScroll}
        className="flex-1 overflow-y-auto overflow-x-hidden bg-[var(--bg)] select-text"
      >
        <div className="grid grid-cols-2 divide-x divide-[var(--border)] min-h-full">
          {/* Left Column Content (Original Lines, Virtualized) */}
          <div className="bg-[var(--bg)] overflow-x-auto py-2 font-mono text-xs focus:outline-none">
            <div
              ref={leftColumnRef}
              onMouseOver={handleDelegatedMouseOver}
              onMouseLeave={handleDelegatedMouseLeave}
              className="min-w-full w-max"
              style={{
                paddingTop: `${leftTopPadding}px`,
                paddingBottom: `${leftBottomPadding}px`,
              }}
            >
              {leftRowsContent}
            </div>
          </div>

          {/* Right Column Content (Virtualized Gutter + Textarea) */}
          <div className="bg-[var(--bg-card)] flex overflow-x-auto min-w-0">
            <div className="w-16 select-none py-2 bg-[var(--control-bg)]/40 border-e border-[var(--border)] font-mono text-xs flex-shrink-0">
              <div
                ref={gutterColumnRef}
                onMouseOver={handleDelegatedMouseOver}
                onMouseLeave={handleDelegatedMouseLeave}
                style={{
                  paddingTop: `${gutterTopPadding}px`,
                  paddingBottom: `${gutterBottomPadding}px`,
                }}
              >
                {gutterRowsContent}
              </div>
            </div>

            <div className="relative flex-1 min-w-0">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 py-2 overflow-hidden"
                style={{
                  paddingTop: `${gutterTopPadding + 8}px`,
                  paddingBottom: `${gutterBottomPadding + 8}px`,
                }}
              >
                {rightBackdropRows}
              </div>

              <textarea
                ref={rightTextareaRef}
                value={editedText}
                onChange={handleTextareaChange}
                onClick={handleTextareaClick}
                onPaste={handlePaste}
                placeholder={t('subtitles.placeholderManualInput', {
                  defaultValue: 'Paste or fix translation lines...',
                })}
                wrap="off"
                spellCheck={false}
                className="relative z-10 w-full p-0 py-2 px-2.5 bg-transparent border-none outline-none font-mono text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)] overflow-y-hidden overflow-x-auto resize-none whitespace-pre"
                style={{
                  lineHeight: `${LINE_HEIGHT_PX}px`,
                  height: `${totalGutterLines * LINE_HEIGHT_PX + 16}px`,
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Sub-view Footer with Line Counts, 1-line Rule Hint, and Submit Action */}
      <div className="px-3 py-2 border-t border-[var(--border)] bg-[var(--panel)] flex items-center justify-between gap-3 shrink-0 select-none">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onSkip}
            className="btn-secondary whitespace-nowrap shrink-0"
            title={t('subtitles.skipBatchTooltip', {
              defaultValue: 'Skip this batch (leaves lines untranslated)',
            })}
          >
            <RefreshCw size={14} />
            <span>{t('subtitles.skipBatch', { defaultValue: 'Skip batch' })}</span>
          </button>

          <span className="hidden sm:inline-flex items-center text-[11px] text-[var(--fg-dim)] px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] whitespace-nowrap">
            {t('subtitles.oneLinePerEntry', { defaultValue: '1 line = 1 entry' })}
          </span>
        </div>

        <div className="flex items-center gap-2.5 min-w-0">
          <div className="hidden md:flex items-center gap-2.5 text-[11px] text-[var(--fg-dim)] me-1 whitespace-nowrap">
            <span>
              {t('subtitles.expectedLines', { defaultValue: 'Expected lines: {{count}}', count: expectedCount })}
            </span>
            <span className="opacity-40">•</span>
            <span className={isMatch ? 'text-[var(--c-new)] font-semibold' : 'text-[var(--c-errored)] font-semibold'}>
              {t('subtitles.enteredLines', { defaultValue: 'Currently entered: {{count}}', count: currentCount })}
            </span>
            {!isMatch && (
              <span
                className={`font-semibold ${
                  difference < 0 ? 'text-[var(--c-processing)]' : 'text-[var(--c-errored)]'
                }`}
              >
                ({differenceText})
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="btn-secondary whitespace-nowrap shrink-0"
          >
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!isMatch}
            className="btn-primary whitespace-nowrap shrink-0"
          >
            <Check size={14} />
            <span>{t('subtitles.submitAndContinue', { defaultValue: 'Approve & continue' })}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
