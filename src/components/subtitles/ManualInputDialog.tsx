import { useState, useRef } from 'react';
import { Check, AlertCircle, RefreshCw } from 'lucide-react';
import { Modal } from '../common/Modal';
import type { SubtitleEntry } from '../../types';

interface ManualInputDialogProps {
  chunk: SubtitleEntry[];
  rawResponse: string;
  errorMessage: string;
  onSubmit: (translations: string[]) => void;
  onSkip: () => void;
  onCancel: () => void;
}

const cleanRawResponseText = (raw: string) => {
  const lines = raw.split('\n');
  const cleaned = lines
    .map((l) => l.replace(/^\d+\.\s*/, '').trim())
    .filter((l) => l.length > 0)
    .join('\n');
  return cleaned || raw;
};

export const ManualInputDialog = ({
  chunk,
  rawResponse,
  errorMessage,
  onSubmit,
  onSkip,
  onCancel,
}: ManualInputDialogProps) => {
  const [prevRawResponse, setPrevRawResponse] = useState(rawResponse);
  const [editedText, setEditedText] = useState(() => cleanRawResponseText(rawResponse));
  const leftScrollRef = useRef<HTMLDivElement | null>(null);
  const rightScrollRef = useRef<HTMLTextAreaElement | null>(null);

  if (prevRawResponse !== rawResponse) {
    setPrevRawResponse(rawResponse);
    setEditedText(cleanRawResponseText(rawResponse));
  }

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
    <Modal
      isOpen={true}
      onClose={onCancel}
      title="Ręczna Korekta Tłumaczenia Paczki (Manual Input)"
      subtitle={`Wykryto niezgodność liczby linii: ${errorMessage || 'Wymagana korekta'}`}
      icon={<AlertCircle size={18} color="var(--c-awaiting_permission)" />}
      maxWidth="980px"
      height="85vh"
      maxHeight="85vh"
      cardClassName="flex flex-col"
      bodyClassName="p-0 flex flex-col flex-1 overflow-hidden"
      footer={
        <div className="flex items-center justify-between w-full">
          <button
            type="button"
            onClick={onSkip}
            className="btn-secondary"
            title="Pomiń tę paczkę (pozostawi linie nieprzetłumaczone)"
          >
            <RefreshCw size={14} />
            <span>Pomiń tę paczkę</span>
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
      }
    >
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
        {/* Left Column: Original Lines */}
        <div
          ref={leftScrollRef}
          className="p-4 overflow-y-auto space-y-2 bg-[var(--bg)] font-mono text-xs select-none"
        >
          <div className="text-[11px] font-semibold text-[var(--fg-dim)] mb-2 uppercase tracking-wider">
            Oryginalne linie ({expectedCount}):
          </div>
          {chunk.map((entry, idx) => (
            <div
              key={entry.index}
              className="p-2 rounded bg-[var(--control-bg)]/50 border border-[var(--border)] leading-relaxed"
            >
              <div className="text-[10px] text-[var(--accent)] mb-0.5">
                #{idx + 1} ({entry.start_time} - {entry.end_time})
              </div>
              <div className="text-[var(--fg)] whitespace-pre-wrap">{entry.original_text}</div>
            </div>
          ))}
        </div>

        {/* Right Column: Editable Response */}
        <div className="p-4 flex flex-col bg-[var(--bg-card)]">
          <div className="text-[11px] font-semibold text-[var(--fg-dim)] mb-2 uppercase tracking-wider flex justify-between">
            <span>Edytowalne Tłumaczenie ({currentCount} / {expectedCount}):</span>
            <span className="text-[10px] text-[var(--fg-dim)] lowercase font-normal">
              1 linia = 1 wpis
            </span>
          </div>

          <textarea
            ref={rightScrollRef}
            onScroll={handleRightScroll}
            value={editedText}
            onChange={(e) => setEditedText(e.target.value)}
            placeholder="Wklej lub popraw linie tłumaczenia..."
            className="w-full flex-1 p-3 bg-[var(--bg-input)] border border-[var(--border)] rounded-lg font-mono text-xs leading-relaxed focus:outline-none focus:border-[var(--accent)] resize-none"
            spellCheck={false}
          />
        </div>
      </div>
    </Modal>
  );
};
