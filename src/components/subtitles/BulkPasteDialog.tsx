import { useState } from 'react';
import { ClipboardPaste, Check } from 'lucide-react';
import { Modal } from '../common/Modal';
import { parseSubtitleInputBlock } from '../../services/subtitleOperations';

interface BulkPasteDialogProps {
  startIndex: number;
  totalSubtitles: number;
  onSubmit: (translations: string[]) => void;
  onClose: () => void;
}

export const BulkPasteDialog = ({
  startIndex,
  totalSubtitles,
  onSubmit,
  onClose,
}: BulkPasteDialogProps) => {
  const [text, setText] = useState('');

  const lines = parseSubtitleInputBlock(text, { preserveNumberedGaps: true });

  const availableSlots = totalSubtitles - startIndex;
  const countToApply = Math.min(lines.length, availableSlots);

  const handleApply = () => {
    if (lines.length > 0) {
      onSubmit(lines);
      onClose();
    }
  };

  return (
    <Modal
      onClose={onClose}
      title="Masowe Wklejanie Tłumaczeń (Bulk Paste)"
      icon={<ClipboardPaste size={18} color="var(--accent)" />}
      maxWidth="640px"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-secondary">
            Anuluj
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={lines.length === 0}
            className="btn-primary"
          >
            <Check size={14} />
            <span>Wklej i zaktualizuj</span>
          </button>
        </>
      }
    >
      <p className="text-xs text-[var(--fg-dim)] leading-relaxed">
        Wklej blok przetłumaczonego tekstu. Każda linia zostanie przypisana do kolejnego napisu, poczynając od wiersza <strong className="text-[var(--accent)] font-mono">#{startIndex + 1}</strong>.
      </p>

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Wklej przetłumaczone linie tutaj (jedna linia = jeden napis)..."
        rows={12}
        className="form-input font-mono text-xs w-full leading-relaxed"
      />

      <div className="flex items-center justify-between text-xs text-[var(--fg-dim)] pt-1">
        <span>Rozpoznano linii: <strong className="text-[var(--fg-heading)]">{lines.length}</strong></span>
        <span>Zostanie zaktualizowanych napisów: <strong className="text-[var(--c-new)]">{countToApply}</strong></span>
      </div>
    </Modal>
  );
};
