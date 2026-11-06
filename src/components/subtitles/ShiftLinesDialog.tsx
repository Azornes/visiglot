import { useState } from 'react';
import { ArrowUpDown, ArrowDown, ArrowUp, X, Check, AlertTriangle } from 'lucide-react';
import type { SubtitleEntry } from '../../types';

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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-xl shadow-2xl max-w-lg w-full overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--border)] bg-[var(--bg-header)]">
          <div className="flex items-center gap-2">
            <ArrowUpDown size={15} color="var(--accent)" />
            <h3 className="text-sm font-semibold text-[var(--fg)]">
              Korekta przesunięcia wierszy (Shift ±1)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn"
            style={{ width: '26px', height: '26px' }}
          >
            <X size={14} />
          </button>
        </div>

        {/* Body */}
        <div className="p-3.5 flex flex-col gap-2.5">
          <div className="text-xs text-[var(--fg-dim)] leading-relaxed">
            Przydatne, gdy model LLM pominął jeden wers lub dodał zbędną linijkę, co rozsynchronizowało tłumaczenia względem oryginalnych kwestii (funkcjonalność znana z narzędzia <code>editsub.py</code>).
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="form-group">
              <label className="form-label text-xs">Począwszy od wiersza #:</label>
              <input
                type="number"
                min={1}
                max={maxLine}
                value={startLine}
                onChange={(e) => setStartLine(parseInt(e.target.value, 10) || 1)}
                className="form-input font-mono text-sm"
              />
              <span className="text-[11px] text-[var(--fg-dim)]">Zakres: 1 - {maxLine}</span>
            </div>

            <div className="form-group">
              <label className="form-label text-xs">Kierunek przesunięcia:</label>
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
                  <span>W dół (+1)</span>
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
                  <span>W górę (-1)</span>
                </button>
              </div>
              <span className="text-[11px] text-[var(--fg-dim)]">
                {direction === 'down'
                  ? 'Wstawia pusty wiersz i przesuwa kolejne w dół'
                  : 'Usuwa wiersz i podciąga kolejne w górę'}
              </span>
            </div>
          </div>

          {/* Live Preview */}
          <div className="border border-[var(--border)] rounded-lg p-3 bg-[var(--control-bg)] flex flex-col gap-2">
            <span className="text-xs font-semibold text-[var(--fg-heading)] flex items-center gap-1">
              <AlertTriangle size={13} color="orange" /> Podgląd efektu od wiersza #{validStartLine}:
            </span>
            <div className="flex flex-col gap-1 text-[11.5px] font-mono">
              {previewIndices.map((idx) => {
                const currentText = entries[idx].translated_text || '— (brak) —';
                let nextText = currentText;
                if (direction === 'down') {
                  nextText = idx === startIdx ? '✨ [PUSTY NOWY WIERSZ]' : (entries[idx - 1]?.translated_text || '— (brak) —');
                } else if (direction === 'up') {
                  nextText = entries[idx + 1]?.translated_text || '— (brak) —';
                }
                return (
                  <div key={idx} className="flex items-center gap-2 py-0.5 border-b border-[var(--border)] last:border-0">
                    <span className="text-[var(--fg-dim)] w-8">#{idx + 1}:</span>
                    <span className="text-red-400/80 truncate flex-1 line-through">{currentText}</span>
                    <span className="text-[var(--fg-dim)]">&rarr;</span>
                    <span className="text-green-400 truncate flex-1 font-semibold">{nextText}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary text-xs py-2 px-3"
            >
              Anuluj
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5 font-bold"
            >
              <Check size={14} />
              <span>Zastosuj przesunięcie</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
