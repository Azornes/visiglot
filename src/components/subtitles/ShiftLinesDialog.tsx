import { useState } from 'react';
import { ArrowUpDown, ArrowDown, ArrowUp, Check, AlertTriangle, Sparkles, ArrowRight } from 'lucide-react';
import { Modal } from '../../shared-ui';
import type { SubtitleEntry } from '../../types';
import { useTranslation } from '../../i18n';

interface ShiftLinesDialogProps {
  isOpen: boolean;
  onClose: () => void;
  entries: SubtitleEntry[];
  selectedIndex?: number;
  onApplyShift: (startIndex: number, direction: 'down' | 'up') => void;
}

export const ShiftLinesDialog = ({
  isOpen,
  onClose,
  entries,
  selectedIndex,
  onApplyShift,
}: ShiftLinesDialogProps) => {
  const { t } = useTranslation();
  const initialLine = selectedIndex !== undefined && selectedIndex >= 0 ? selectedIndex + 1 : 1;
  const [startLine, setStartLine] = useState<number>(initialLine);
  const [direction, setDirection] = useState<'down' | 'up'>('down');

  if (!isOpen) return null;

  const maxLine = entries.length;
  const validStartLine = Math.max(1, Math.min(startLine, maxLine));
  const startIdx = validStartLine - 1;

  // Generate preview of 3 lines
  const previewIndices = [startIdx, startIdx + 1, startIdx + 2].filter((i) => i < entries.length);

  const handleConfirm = () => {
    onApplyShift(startIdx, direction);
    onClose();
  };

  const emptyPlaceholder = t('subtitles.shiftEmptyPlaceholder', { defaultValue: '— (none) —' });
  const newEmptyLineLabel = t('subtitles.shiftNewEmptyLine', { defaultValue: '[NEW EMPTY LINE]' });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('subtitles.shiftLinesTitle', { defaultValue: 'Line Shift Correction (Shift ±1)' })}
      icon={<ArrowUpDown size={15} color="var(--accent)" />}
      maxWidth="520px"
      footer={
        <div className="flex items-center justify-end gap-2 w-full">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary text-xs py-2 px-3"
          >
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </button>
          <button
            type="button"
            data-testid="subtitles-shift-apply-btn"
            onClick={handleConfirm}
            className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5 font-bold"
          >
            <Check size={14} />
            <span>{t('subtitles.applyShift', { defaultValue: 'Apply shift' })}</span>
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-2.5">
        <div className="text-xs text-[var(--fg-dim)] leading-relaxed">
          {t('subtitles.shiftLinesDesc', {
            defaultValue:
              'Useful when an LLM skipped a line or added an extra one, desynchronizing translations relative to the original lines (similar to editsub.py).',
          })}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="form-group">
            <label className="form-label text-xs">
              {t('subtitles.shiftFromLineLabel', { defaultValue: 'Starting from line #:' })}
            </label>
            <input
              type="number"
              min={1}
              max={maxLine}
              value={startLine}
              onChange={(e) => setStartLine(parseInt(e.target.value, 10) || 1)}
              className="form-input font-mono text-sm"
            />
            <span className="text-[11px] text-[var(--fg-dim)]">
              {t('subtitles.shiftRange', { max: maxLine, defaultValue: 'Range: 1 - {{max}}' })}
            </span>
          </div>

          <div className="form-group">
            <label className="form-label text-xs">
              {t('subtitles.shiftDirectionLabel', { defaultValue: 'Shift direction:' })}
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDirection('down')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                  direction === 'down'
                    ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)] font-bold'
                    : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                <ArrowDown size={14} />
                <span>{t('subtitles.shiftDownBtn', { defaultValue: 'Down (+1)' })}</span>
              </button>
              <button
                type="button"
                onClick={() => setDirection('up')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                  direction === 'up'
                    ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)] font-bold'
                    : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                <ArrowUp size={14} />
                <span>{t('subtitles.shiftUpBtn', { defaultValue: 'Up (-1)' })}</span>
              </button>
            </div>
            <span className="text-[11px] text-[var(--fg-dim)]">
              {direction === 'down'
                ? t('subtitles.shiftDownHint', { defaultValue: 'Inserts an empty row and shifts subsequent lines down' })
                : t('subtitles.shiftUpHint', { defaultValue: 'Deletes the row and pulls subsequent lines up' })}
            </span>
          </div>
        </div>

        {/* Live Preview */}
        <div className="border border-[var(--border)] rounded-lg p-3 bg-[var(--control-bg)] flex flex-col gap-2">
          <span className="text-xs font-semibold text-[var(--fg-heading)] flex items-center gap-1">
            <AlertTriangle size={13} color="orange" />{' '}
            {t('subtitles.shiftPreviewFrom', {
              line: validStartLine,
              defaultValue: 'Effect preview from line #{{line}}:',
            })}
          </span>
          <div className="flex flex-col gap-1 text-[11.5px] font-mono">
            {previewIndices.map((idx) => {
              const currentText = entries[idx].translated_text || emptyPlaceholder;
              const isNewEmptyLine = direction === 'down' && idx === startIdx;
              const nextText = direction === 'down'
                ? (isNewEmptyLine ? newEmptyLineLabel : (entries[idx - 1]?.translated_text || emptyPlaceholder))
                : (entries[idx + 1]?.translated_text || emptyPlaceholder);
              return (
                <div key={idx} className="flex items-center gap-2 py-0.5 border-b border-[var(--border)] last:border-0">
                  <span className="text-[var(--fg-dim)] w-8">#{idx + 1}:</span>
                  <span className="text-red-400/80 truncate flex-1 line-through">{currentText}</span>
                  <ArrowRight size={11} className="text-[var(--fg-dim)] shrink-0" />
                  <span className="text-green-400 truncate flex-1 font-semibold inline-flex items-center gap-1">
                    {isNewEmptyLine && <Sparkles size={11} className="text-amber-400 shrink-0" />}
                    <span>{nextText}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
};
