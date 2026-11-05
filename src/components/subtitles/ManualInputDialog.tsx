import { useState, useEffect, useRef } from 'react';
import { X, Check, AlertCircle, RefreshCw } from 'lucide-react';
import type { SubtitleEntry } from '../../types';

interface ManualInputDialogProps {
  chunk: SubtitleEntry[];
  rawResponse: string;
  errorMessage: string;
  onSubmit: (translations: string[]) => void;
  onSkip: () => void;
  onCancel: () => void;
}

export const ManualInputDialog = ({
  chunk,
  rawResponse,
  errorMessage,
  onSubmit,
  onSkip,
  onCancel,
}: ManualInputDialogProps) => {
  const [editedText, setEditedText] = useState('');
  const leftScrollRef = useRef<HTMLDivElement | null>(null);
  const rightScrollRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const lines = rawResponse.split('\n');
    const cleaned = lines
      .map((l) => l.replace(/^\d+\.\s*/, '').trim())
      .filter((l) => l.length > 0)
      .join('\n');

    setEditedText(cleaned || rawResponse);
  }, [rawResponse]);

  const parsedLines = editedText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const expectedCount = chunk.length;
  const currentCount = parsedLines.length;
  const isMatch = currentCount === expectedCount;

  const handleRightScroll = () => {
    if (rightScrollRef.current && leftScrollRef.current) {
      const pct =
        rightScrollRef.current.scrollTop /
        (rightScrollRef.current.scrollHeight - rightScrollRef.current.clientHeight);
      leftScrollRef.current.scrollTop =
        pct * (leftScrollRef.current.scrollHeight - leftScrollRef.current.clientHeight);
    }
  };

  const handleSubmit = () => {
    if (isMatch) {
      onSubmit(parsedLines);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-card" style={{ maxWidth: '980px', height: '85vh', maxHeight: '85vh' }}>
        {/* Header */}
        <div className="modal-header">
          <div>
            <h3>
              <AlertCircle size={18} color="var(--c-awaiting_permission)" />
              Ręczna Korekta Tłumaczenia Paczki (Manual Input)
            </h3>
            <p className="text-xs text-[var(--fg-dim)] mt-0.5">
              Wykryto niezgodność liczby linii: {errorMessage || 'Wymagana korekta'}
            </p>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="icon-btn"
            style={{ width: '28px', height: '28px' }}
          >
            <X size={15} />
          </button>
        </div>

        {/* Validation Counter Banner */}
        <div className="px-5 py-2.5 bg-[var(--control-bg)] border-b border-[var(--border)] flex items-center justify-between text-xs">
          <div className="flex items-center gap-4 text-[var(--fg-dim)]">
            <span>Oczekiwano linii: <strong className="text-[var(--fg-heading)]">{expectedCount}</strong></span>
            <span>Aktualnie wprowadzono: <strong className={isMatch ? 'text-[var(--c-new)]' : 'text-[var(--c-errored)]'}>{currentCount}</strong></span>
          </div>

          <div className={`settings-badge ${isMatch ? 'active' : 'disabled'}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <span className={`dot-indicator ${isMatch ? 'dot-idle' : 'dot-needs'}`} />
            <span>{isMatch ? 'Liczba linii poprawna' : `Brak zgodności (${currentCount}/${expectedCount})`}</span>
          </div>
        </div>

        {/* Comparison Body */}
        <div className="flex-1 grid grid-cols-2 divide-x divide-[var(--border)] overflow-hidden">
          {/* Left: Original Lines */}
          <div className="flex flex-col h-full bg-[var(--bg)] overflow-hidden">
            <div className="px-4 py-2 text-xs font-semibold text-[var(--fg-dim)] bg-[var(--panel)] border-b border-[var(--border)]">
              Oryginalny Tekst ({chunk.length} linii)
            </div>
            <div
              ref={leftScrollRef}
              className="flex-1 p-3 overflow-y-auto space-y-2 font-mono text-xs select-text"
            >
              {chunk.map((item, idx) => (
                <div key={item.index} className="flex gap-2.5 hover:bg-[var(--panel-hover)] p-1 rounded transition">
                  <span className="text-[var(--fg-dim)] w-7 text-right select-none">{idx + 1}.</span>
                  <span className="text-[var(--fg)] flex-1">{item.original_text.replace('\n', ' ')}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Editable Translation Lines */}
          <div className="flex flex-col h-full overflow-hidden bg-[var(--bg)]">
            <div className="px-4 py-2 text-xs font-semibold text-[var(--fg-dim)] bg-[var(--panel)] border-b border-[var(--border)] flex items-center justify-between">
              <span>Przetłumaczony Tekst (1 linia = 1 napis)</span>
              <button
                type="button"
                onClick={() => setEditedText(chunk.map((c) => c.original_text.replace('\n', ' ')).join('\n'))}
                className="text-xs text-[var(--accent)] hover:underline flex items-center gap-1"
              >
                <RefreshCw size={11} /> Wstaw oryginał
              </button>
            </div>
            <textarea
              ref={rightScrollRef}
              value={editedText}
              onChange={(e) => setEditedText(e.target.value)}
              onScroll={handleRightScroll}
              placeholder="Wpisz lub wklej przetłumaczone linie (każdy napis w osobnej linii)..."
              className="flex-1 p-3 bg-transparent resize-none border-none outline-none font-mono text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)] leading-relaxed overflow-y-auto"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="modal-footer justify-between">
          <button
            type="button"
            onClick={onSkip}
            className="btn-secondary"
          >
            Pomiń tę paczkę
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="btn-secondary"
            >
              Anuluj
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!isMatch}
              className="btn-primary"
            >
              <Check size={14} />
              <span>Zatwierdź i kontynuuj</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
