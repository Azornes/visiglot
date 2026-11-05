import React, { useState } from 'react';
import { X, ClipboardPaste, Check } from 'lucide-react';

interface BulkPasteDialogProps {
  startIndex: number;
  totalSubtitles: number;
  onSubmit: (translations: string[]) => void;
  onClose: () => void;
}

export const BulkPasteDialog: React.FC<BulkPasteDialogProps> = ({
  startIndex,
  totalSubtitles,
  onSubmit,
  onClose,
}) => {
  const [text, setText] = useState('');

  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const availableSlots = totalSubtitles - startIndex;
  const countToApply = Math.min(lines.length, availableSlots);

  const handleApply = () => {
    if (lines.length > 0) {
      onSubmit(lines);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-6">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl flex flex-col shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/50">
          <div className="flex items-center gap-2 font-bold text-white">
            <ClipboardPaste className="w-5 h-5 text-blue-400" />
            Masowe Wklejanie Tłumaczeń (Bulk Paste)
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 flex flex-col gap-4">
          <p className="text-xs text-slate-300">
            Wklej blok przetłumaczonego tekstu. Każda linia zostanie przypisana do kolejnego napisu, poczynając od wiersza <strong className="text-orange-400">#{startIndex + 1}</strong>.
          </p>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Wklej przetłumaczone linie tutaj..."
            rows={12}
            className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
          />

          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Rozpoznano linii: <strong className="text-white">{lines.length}</strong></span>
            <span>Zostanie zaktualizowanych napisów: <strong className="text-emerald-400">{countToApply}</strong></span>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-800 bg-slate-950/50 flex justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium transition"
          >
            Anuluj
          </button>
          <button
            onClick={handleApply}
            disabled={lines.length === 0}
            className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-blue-600/20"
          >
            <Check className="w-4 h-4" />
            Wklej i zaktualizuj
          </button>
        </div>
      </div>
    </div>
  );
};
