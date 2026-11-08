import { useState } from 'react';
import { Hash, ArrowRight } from 'lucide-react';
import { Modal } from '../common/Modal';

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
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Skocz do wiersza (Ctrl+G)"
      icon={<Hash size={16} color="var(--accent)" />}
      maxWidth="380px"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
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
    </Modal>
  );
};
