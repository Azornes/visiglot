import { useState } from 'react';
import { Hash, X, ArrowRight } from 'lucide-react';

interface GoToLineDialogProps {
  isOpen: boolean;
  onClose: () => void;
  maxLine: number;
  onGoToLine: (lineNumber: number) => void;
}

export const GoToLineDialog = ({
  isOpen,
  onClose,
  maxLine,
  onGoToLine,
}: GoToLineDialogProps) => {
  const [lineInput, setLineInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(lineInput.trim(), 10);
    if (isNaN(num) || num < 1 || num > maxLine) {
      setError(`Podaj numer wiersza w przedziale 1 - ${maxLine}`);
      return;
    }
    setError(null);
    onGoToLine(num);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-xl shadow-2xl max-w-sm w-full overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)] bg-[var(--bg-header)]">
          <div className="flex items-center gap-2">
            <Hash size={16} color="var(--accent)" />
            <h3 className="text-sm font-semibold text-[var(--fg)]">Skocz do wiersza (Ctrl+G)</h3>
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
        <form onSubmit={handleSubmit} className="p-4 flex flex-col gap-3">
          <div className="form-group">
            <label className="form-label text-xs">
              Numer wiersza (1 – {maxLine}):
            </label>
            <input
              type="number"
              min={1}
              max={maxLine}
              autoFocus
              value={lineInput}
              onChange={(e) => {
                setLineInput(e.target.value);
                setError(null);
              }}
              placeholder={`np. ${Math.min(10, maxLine)}`}
              className="form-input font-mono text-sm"
            />
            {error && <span className="text-xs text-red-400 mt-1">{error}</span>}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              Anuluj
            </button>
            <button
              type="submit"
              className="btn-primary text-xs py-1.5 px-3 flex items-center gap-1.5 font-semibold"
            >
              <span>Skocz</span>
              <ArrowRight size={13} />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
