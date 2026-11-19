import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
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
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useClipboard, soundEffects } from '../../shared-ui';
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
  const [hoveredRow, setHoveredRow] = useState<number | null>(null);

  const historyRef = useRef<string[]>([initialText]);
  const historyIndexRef = useRef(0);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const unifiedScrollRef = useRef<HTMLDivElement | null>(null);
  const rightTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  if (prevRawResponse !== rawResponse) {
    setPrevRawResponse(rawResponse);
    const resetText = initialDraftText ?? cleanSubtitleResponseText(rawResponse);
    setEditedText(resetText);
    setCanUndo(false);
    setCanRedo(false);
  }

  useEffect(() => {
    const resetText = initialDraftText ?? cleanSubtitleResponseText(rawResponse);
    historyRef.current = [resetText];
    historyIndexRef.current = 0;
  }, [rawResponse, initialDraftText]);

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
      historyIndexRef.current -= 1;
      const text = historyRef.current[historyIndexRef.current];
      setEditedText(text);
      onDraftChange?.(text);
      setCanUndo(historyIndexRef.current > 0);
      setCanRedo(true);
    }
  }, [onDraftChange]);

  const handleRedo = useCallback(() => {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      historyIndexRef.current += 1;
      const text = historyRef.current[historyIndexRef.current];
      setEditedText(text);
      onDraftChange?.(text);
      setCanUndo(true);
      setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
    }
  }, [onDraftChange]);

  const updateTextWithHistory = useCallback((newText: string) => {
    setEditedText(newText);
    onDraftChange?.(newText);
    pushHistory(newText);
  }, [onDraftChange, pushHistory]);

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setEditedText(val);
    onDraftChange?.(val);

    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      pushHistory(val);
    }, 400);
  };

  const parsedLines = parseSubtitleInputBlock(editedText);

  const expectedCount = chunk.length;
  const currentCount = parsedLines.length;
  const isMatch = currentCount === expectedCount;
  const difference = currentCount - expectedCount;

  // Raw physical lines inside textarea (including blank lines if any)
  const rawLines = editedText.split('\n');
  const rawLineCount = rawLines.length;
  const totalGutterLines = Math.max(expectedCount, rawLineCount);
  const gutterLines = Array.from({ length: totalGutterLines }, (_, i) => i + 1);

  // Detect sequence drift points when there is a mismatch
  const driftResult = useMemo(() => {
    if (isMatch || currentCount === 0) return null;
    const origTexts = chunk.map((e) => e.original_text);
    return alignSubtitleSequences(origTexts, parsedLines);
  }, [chunk, parsedLines, isMatch, currentCount]);

  const probableDriftIndices = useMemo(() => {
    if (!driftResult || !driftResult.driftPoints) return new Set<number>();
    return new Set(driftResult.driftPoints.map((d) => d.originalIndex));
  }, [driftResult]);

  const handleAutoAlign = useCallback(() => {
    const origTexts = chunk.map((e) => e.original_text);
    const result = alignSubtitleSequences(origTexts, parsedLines);
    if (result.hasGapsInserted || result.alignedTranslations.length === expectedCount) {
      const newText = result.alignedTranslations.join('\n');
      updateTextWithHistory(newText);
      soundEffects.playSuccessChime();
    }
  }, [chunk, parsedLines, expectedCount, updateTextWithHistory]);

  const handleInsertRowAt = useCallback(
    (lineIndex: number) => {
      const lines = editedText.split('\n');
      while (lines.length < lineIndex) {
        lines.push('');
      }
      lines.splice(lineIndex, 0, '');
      const newText = lines.join('\n');
      updateTextWithHistory(newText);
      soundEffects.playSuccessChime();
    },
    [editedText, updateTextWithHistory]
  );

  const handleDeleteRowAt = useCallback(
    (lineIndex: number) => {
      const lines = editedText.split('\n');
      if (lineIndex < lines.length) {
        lines.splice(lineIndex, 1);
        const newText = lines.join('\n');
        updateTextWithHistory(newText);
        soundEffects.playSuccessChime();
      }
    },
    [editedText, updateTextWithHistory]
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

  const handleSubmit = useCallback(() => {
    if (isMatch) {
      onSubmit(parsedLines);
    }
  }, [isMatch, onSubmit, parsedLines]);

  // Keyboard shortcuts: Escape to cancel, Ctrl+Enter to submit, Ctrl+Z (Undo), Ctrl+Y / Ctrl+Shift+Z (Redo)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        if (isMatch) {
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
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMatch, handleSubmit, onCancel, handleUndo, handleRedo]);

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
    const textToCopy = chunk
      .map((entry, idx) => `${idx + 1}. ${entry.original_text.replace(/\r?\n/g, ' ')}`)
      .join('\n');
    void copy(textToCopy, 'manual-dialog-orig');
    soundEffects.playSuccessChime();
  };

  const handleInsertOriginal = () => {
    const originalJoined = chunk
      .map((entry) => entry.original_text.replace(/\r?\n/g, ' '))
      .join('\n');
    updateTextWithHistory(originalJoined);
  };

  const handleStripNumbers = () => {
    const cleaned = cleanSubtitleResponseText(editedText);
    updateTextWithHistory(cleaned);
  };

  const handleLeftLineClick = (lineIndex: number) => {
    if (window.getSelection()?.toString()) return;
    if (!rightTextareaRef.current) return;

    const lines = editedText.split('\n');
    if (lineIndex < lines.length) {
      let charPos = 0;
      for (let i = 0; i < lineIndex; i++) {
        charPos += lines[i].length + 1; // +1 for newline character
      }
      rightTextareaRef.current.focus();
      rightTextareaRef.current.setSelectionRange(charPos, charPos + (lines[lineIndex]?.length || 0));
    } else {
      const missingCount = lineIndex - lines.length + 1;
      const newText = editedText + '\n'.repeat(missingCount);
      updateTextWithHistory(newText);
      setTimeout(() => {
        if (!rightTextareaRef.current) return;
        rightTextareaRef.current.focus();
        rightTextareaRef.current.setSelectionRange(newText.length, newText.length);
      }, 0);
    }
  };

  const handleTextareaClick = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    if (window.getSelection()?.toString()) return;
    const textarea = e.currentTarget;
    const rect = textarea.getBoundingClientRect();
    const offsetY = e.clientY - rect.top - 8; // subtract py-2 (8px)
    if (offsetY <= 0) return;
    const clickedLine = Math.floor(offsetY / LINE_HEIGHT_PX);
    const lines = editedText.split('\n');

    if (clickedLine >= lines.length && clickedLine < expectedCount) {
      const missingCount = clickedLine - lines.length + 1;
      const newText = editedText + '\n'.repeat(missingCount);
      updateTextWithHistory(newText);
      setTimeout(() => {
        if (!rightTextareaRef.current) return;
        rightTextareaRef.current.focus();
        rightTextareaRef.current.setSelectionRange(newText.length, newText.length);
      }, 0);
    }
  };

  const isCopiedOriginal = isCopied('manual-dialog-orig');
  const isCopiedPrompt = isCopied('manual-dialog-prompt');

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-card)] shadow-md select-none">
      {/* Sub-view Header */}
      <div className="px-5 py-3 border-b border-[var(--border)] bg-[var(--panel)] flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-[var(--control-bg)] border border-[var(--border)] shrink-0">
            <AlertCircle size={18} color="var(--c-awaiting_permission)" />
          </div>
          <div className="flex flex-col min-w-0">
            <h2 className="text-sm font-bold text-[var(--fg-heading)] truncate">
              {t('subtitles.manualInputTitle', { defaultValue: 'Manual Batch Translation Correction (Manual Input)' })}
            </h2>
            <p className="text-xs text-[var(--fg-dim)] truncate">
              {t('subtitles.manualInputSubtitle', {
                defaultValue: 'Line count mismatch detected: {{error}}',
                error: errorMessage || t('subtitles.correctionRequired', { defaultValue: 'Correction required' }),
              })}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="icon-btn"
          style={{ width: '28px', height: '28px' }}
          title={t('common.close', { defaultValue: 'Close' })}
          aria-label={t('common.close', { defaultValue: 'Close' })}
        >
          <X size={15} />
        </button>
      </div>

      {/* Validation Counter Banner */}
      <div className="px-5 py-2.5 bg-[var(--control-bg)] border-b border-[var(--border)] flex items-center justify-between text-xs shrink-0 select-none">
        <div className="flex items-center gap-4 text-[var(--fg-dim)]">
          <span>
            {t('subtitles.expectedLines', { defaultValue: 'Expected lines: {{count}}', count: expectedCount })}{' '}
            <strong className="text-[var(--fg-heading)]">{expectedCount}</strong>
          </span>
          <span>
            {t('subtitles.enteredLines', { defaultValue: 'Currently entered: {{count}}', count: currentCount })}{' '}
            <strong className={isMatch ? 'text-[var(--c-new)]' : 'text-[var(--c-errored)]'}>
              {currentCount}
            </strong>
          </span>
          {!isMatch && (
            <span
              className={`font-medium ${
                difference < 0 ? 'text-[var(--c-processing)]' : 'text-[var(--c-errored)]'
              }`}
            >
              ({difference < 0
                ? t('subtitles.missingLinesCount', {
                    defaultValue: 'missing {{count}}',
                    count: Math.abs(difference),
                  })
                : t('subtitles.extraLinesCount', {
                    defaultValue: 'extra {{count}}',
                    count: difference,
                  })})
            </span>
          )}

          {!isMatch && driftResult?.hasGapsInserted && (
            <button
              type="button"
              onClick={handleAutoAlign}
              className="btn-secondary text-[11px] py-0.5 px-2.5 h-6 flex items-center gap-1.5 font-medium border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--panel-hover)] cursor-pointer rounded shadow-sm"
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
        </div>

        <div
          className={`settings-badge ${isMatch ? 'active' : 'disabled'}`}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
        >
          <span className={`dot-indicator ${isMatch ? 'dot-idle' : 'dot-needs'}`} />
          <span>
            {isMatch
              ? t('subtitles.lineCountValid', { defaultValue: 'Line count valid' })
              : t('subtitles.lineCountMismatch', {
                  defaultValue: 'Mismatch ({{current}}/{{expected}})',
                  current: currentCount,
                  expected: expectedCount,
                })}
          </span>
        </div>
      </div>

      {/* Sticky Column Headers */}
      <div className="grid grid-cols-2 divide-x divide-[var(--border)] border-b border-[var(--border)] bg-[var(--panel)] shrink-0 select-none">
        {/* Left Header */}
        <div className="px-4 py-2 text-xs font-semibold text-[var(--fg-dim)] flex items-center justify-between">
          <span className="uppercase tracking-wider">
            {t('subtitles.originalLines', {
              defaultValue: 'Original lines ({{count}}):',
              count: expectedCount,
            })}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="btn-secondary text-[11px] py-0.5 px-2.5 h-6 flex items-center gap-1.5 font-medium border-[var(--accent)]/40 hover:border-[var(--accent)] text-[var(--fg)] cursor-pointer"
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
              className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1.5 cursor-pointer"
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
        <div className="px-4 py-2 text-xs font-semibold text-[var(--fg-dim)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="uppercase tracking-wider">
              {t('subtitles.editableTranslation', {
                defaultValue: 'Editable Translation ({{current}} / {{expected}}):',
                current: currentCount,
                expected: expectedCount,
              })}
            </span>
            <span className="text-[10px] text-[var(--fg-dim)] lowercase font-normal">
              {t('subtitles.oneLinePerEntry', { defaultValue: '1 line = 1 entry' })}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Undo & Redo Buttons */}
            <div className="flex items-center gap-1 border-r border-[var(--border)] pr-1.5 mr-0.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1 disabled:opacity-30 disabled:cursor-not-allowed"
                title={t('subtitles.undoTooltip', { defaultValue: 'Undo (Ctrl+Z)' })}
              >
                <RotateCcw size={11} />
                <span>{t('subtitles.undo', { defaultValue: 'Undo' })}</span>
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1 disabled:opacity-30 disabled:cursor-not-allowed"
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
              className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1 border-[var(--accent)]/40 hover:border-[var(--accent)] text-[var(--accent)] disabled:opacity-30 disabled:cursor-not-allowed"
              title={t('subtitles.autoAlignTooltip', { defaultValue: 'Automatically align lines by sequence and punctuation' })}
            >
              <Wand2 size={11} />
              <span>{t('subtitles.autoAlignShort', { defaultValue: 'Align' })}</span>
            </button>

            <button
              type="button"
              onClick={handleInsertOriginal}
              className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1"
              title={t('subtitles.insertOriginal', { defaultValue: 'Insert original' })}
            >
              <RefreshCw size={11} />
              <span>{t('subtitles.insertOriginal', { defaultValue: 'Insert original' })}</span>
            </button>
            <button
              type="button"
              onClick={handleStripNumbers}
              className="btn-secondary text-[11px] py-0.5 px-2 h-6 flex items-center gap-1"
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
        className="flex-1 overflow-y-auto overflow-x-hidden bg-[var(--bg)] select-text"
      >
        <div className="grid grid-cols-2 divide-x divide-[var(--border)] min-h-full">
          {/* Left Column Content (Original Lines) */}
          <div className="bg-[var(--bg)] overflow-x-auto py-2 font-mono text-xs focus:outline-none">
            <div className="min-w-full w-max">
              {chunk.map((entry, idx) => {
                const isHovered = hoveredRow === idx;
                const isEven = idx % 2 === 0;
                const isProbableDrift = probableDriftIndices.has(idx);

                return (
                  <div
                    key={entry.index}
                    onMouseEnter={() => setHoveredRow(idx)}
                    onMouseLeave={() => setHoveredRow(null)}
                    onClick={() => handleLeftLineClick(idx)}
                    className={`h-6 flex items-center px-3 whitespace-pre transition-colors duration-75 cursor-pointer ${
                      isProbableDrift
                        ? 'bg-amber-500/15 border-l-2 border-amber-500'
                        : isHovered
                        ? 'bg-[var(--panel-hover)]'
                        : isEven
                        ? 'bg-transparent'
                        : 'bg-[var(--control-bg)]/25'
                    }`}
                    title={`#${idx + 1} (${entry.start_time} - ${entry.end_time})\n${entry.original_text}${
                      isProbableDrift ? `\n⚠️ ${t('subtitles.probableGapTooltip')}` : ''
                    }`}
                  >
                    <span className="text-[var(--fg-dim)] select-none mr-2 w-7 text-right flex-shrink-0 font-medium">
                      {idx + 1}.
                    </span>
                    <span className="text-[10px] text-[var(--accent)] font-mono select-none px-1 rounded bg-[var(--control-bg)] mr-2 flex-shrink-0 opacity-80">
                      {entry.start_time.split(',')[0]}
                    </span>
                    {isProbableDrift && (
                      <span
                        className="text-[10px] text-amber-400 font-semibold flex items-center gap-0.5 px-1 rounded bg-amber-500/20 mr-1.5 select-none shrink-0"
                        title={t('subtitles.probableGapTooltip')}
                      >
                        <AlertTriangle size={10} />
                        <span>{t('subtitles.probableGapBadge', { defaultValue: 'gap?' })}</span>
                      </span>
                    )}
                    <span className="text-[var(--fg)] pr-4">
                      {entry.original_text.replace(/\r?\n/g, ' ')}
                    </span>
                  </div>
                );
              })}

              {rawLineCount > expectedCount && (
                <div style={{ height: `${(rawLineCount - expectedCount) * LINE_HEIGHT_PX}px` }} />
              )}
            </div>
          </div>

          {/* Right Column Content (Gutter + Textarea) */}
          <div className="bg-[var(--bg-card)] flex overflow-x-auto min-w-0">
            <div className="w-16 select-none py-2 bg-[var(--control-bg)]/40 border-r border-[var(--border)] font-mono text-xs flex-shrink-0">
              {gutterLines.map((num, idx) => {
                const isHovered = hoveredRow === idx;
                const isExtra = idx >= expectedCount;
                const isMissing = idx >= rawLineCount && idx < expectedCount;
                const isEven = idx % 2 === 0;
                const isProbableDrift = probableDriftIndices.has(idx);

                return (
                  <div
                    key={idx}
                    onMouseEnter={() => setHoveredRow(idx)}
                    onMouseLeave={() => setHoveredRow(null)}
                    className={`h-6 flex items-center justify-between px-1 font-mono transition-colors duration-75 ${
                      isProbableDrift
                        ? 'bg-amber-500/15'
                        : isHovered
                        ? 'bg-[var(--panel-hover)]'
                        : isEven
                        ? 'bg-transparent'
                        : 'bg-[var(--control-bg)]/25'
                    }`}
                  >
                    {isHovered ? (
                      <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => handleInsertRowAt(idx)}
                          className="w-3.5 h-3.5 rounded flex items-center justify-center bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[var(--fg-dim)] transition-colors cursor-pointer"
                          title={t('subtitles.insertLineHere')}
                        >
                          <Plus size={9} />
                        </button>
                        {idx < rawLineCount && (
                          <button
                            type="button"
                            onClick={() => handleDeleteRowAt(idx)}
                            className="w-3.5 h-3.5 rounded flex items-center justify-center bg-[var(--control-bg)] hover:bg-[var(--c-errored)] hover:text-white border border-[var(--border)] text-[var(--fg-dim)] transition-colors cursor-pointer"
                            title={t('subtitles.deleteLineHere')}
                          >
                            <Minus size={9} />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div
                        className="w-5 flex items-center shrink-0"
                        title={isProbableDrift ? t('subtitles.probableGapTooltip') : undefined}
                      >
                        {isProbableDrift && (
                          <AlertTriangle size={11} className="text-amber-400 mr-0.5 shrink-0" />
                        )}
                      </div>
                    )}

                    <span
                      onClick={() => handleLeftLineClick(idx)}
                      className={`text-[11px] cursor-pointer ml-auto pr-1 ${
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
              })}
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
              className="flex-1 p-0 py-2 px-3 bg-transparent border-none outline-none font-mono text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)] overflow-y-hidden overflow-x-auto resize-none whitespace-pre"
              style={{
                lineHeight: `${LINE_HEIGHT_PX}px`,
                height: `${Math.max(expectedCount, rawLineCount) * LINE_HEIGHT_PX + 16}px`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Sub-view Footer */}
      <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--panel)] flex items-center justify-between shrink-0 select-none">
        <button
          type="button"
          onClick={onSkip}
          className="btn-secondary"
          title={t('subtitles.skipBatchTooltip', {
            defaultValue: 'Skip this batch (leaves lines untranslated)',
          })}
        >
          <RefreshCw size={14} />
          <span>{t('subtitles.skipBatch', { defaultValue: 'Skip batch' })}</span>
        </button>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="btn-secondary"
          >
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!isMatch}
            className="btn-primary"
          >
            <Check size={14} />
            <span>{t('subtitles.submitAndContinue', { defaultValue: 'Approve & continue' })}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
