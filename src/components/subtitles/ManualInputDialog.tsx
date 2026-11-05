import React, { useState, useEffect, useRef } from 'react';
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

export const ManualInputDialog: React.FC<ManualInputDialogProps> = ({
  chunk,
  rawResponse,
  errorMessage,
  onSubmit,
  onSkip,
  onCancel,
}) => {
  const [editedText, setEditedText] = useState('');
  const leftScrollRef = useRef<HTMLDivElement | null>(null);
  const rightScrollRef = useRef<HTMLTextAreaElement | null>(null);

  // Initialize edited text by stripping numbers or status lines if possible
  useEffect(() => {
    // If raw response has lines like "1. text", clean it up for easier manual editing
    const lines = rawResponse.split('\n');
    const cleaned = lines
      .map((l) => l.replace(/^\d+\.\s*/, '').trim())
      .filter((l) => l.length > 0)
      .join('\n');

    setEditedText(cleaned || rawResponse);
  }, [rawResponse]);

  // Current lines in text area
  const parsedLines = editedText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const expectedCount = chunk.length;
  const currentCount = parsedLines.length;
  const isMatch = currentCount === expectedCount;

  // Sync scroll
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-6">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-5xl h-[85vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/50">
          <div>
            <h3 className="font-bold text-lg text-white flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-amber-400" />
              Ręczna Korekta Tłumaczenia Paczki (Manual Input)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Wykryto niezgodność liczby linii lub błąd formatu: {errorMessage || 'Wymagana weryfikacja'}
            </p>
          </div>

          <button
            onClick={onCancel}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Validation Counter Banner */}
        <div className="px-6 py-2.5 bg-slate-800/60 border-b border-slate-800 flex items-center justify-between text-xs">
          <div className="flex items-center gap-3">
            <span>Oczekiwano linii: <strong className="text-white">{expectedCount}</strong></span>
            <span>Aktualnie wprowadzono: <strong className={isMatch ? 'text-emerald-400' : 'text-red-400'}>{currentCount}</strong></span>
          </div>

          <div className={`px-2.5 py-1 rounded-full font-semibold flex items-center gap-1.5 ${
            isMatch ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-red-500/20 text-red-400 border border-red-500/30'
          }`}>
            {isMatch ? <Check className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
            {isMatch ? 'Liczba linii poprawna' : `Brak zgodności (${currentCount}/${expectedCount})`}
          </div>
        </div>

        {/* Comparison Body */}
        <div className="flex-1 grid grid-cols-2 divide-x divide-slate-800 overflow-hidden">
          {/* Left: Original Lines */}
          <div className="flex flex-col h-full bg-slate-950/30 overflow-hidden">
            <div className="px-4 py-2 text-xs font-semibold text-slate-400 bg-slate-900 border-b border-slate-800">
              Oryginalny Tekst ({chunk.length} linii)
            </div>
            <div
              ref={leftScrollRef}
              className="flex-1 p-4 overflow-y-auto space-y-2 font-mono text-xs select-text"
            >
              {chunk.map((item, idx) => (
                <div key={item.index} className="flex gap-3 hover:bg-slate-800/40 p-1 rounded">
                  <span className="text-slate-500 w-7 text-right select-none">{idx + 1}.</span>
                  <span className="text-slate-200 flex-1">{item.original_text.replace('\n', ' ')}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Editable Translation Lines */}
          <div className="flex flex-col h-full overflow-hidden">
            <div className="px-4 py-2 text-xs font-semibold text-slate-400 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
              <span>Przetłumaczony Tekst (Edytuj: 1 linia = 1 napis)</span>
              <button
                onClick={() => setEditedText(chunk.map((c) => c.original_text.replace('\n', ' ')).join('\n'))}
                className="text-slate-400 hover:text-slate-200 flex items-center gap-1 hover:underline"
              >
                <RefreshCw className="w-3 h-3" /> Wstaw oryginał
              </button>
            </div>
            <textarea
              ref={rightScrollRef}
              value={editedText}
              onChange={(e) => setEditedText(e.target.value)}
              onScroll={handleRightScroll}
              placeholder="Wpisz lub wklej przetłumaczone linie (każdy napis w osobnej linii)..."
              className="flex-1 p-4 bg-transparent resize-none focus:outline-none font-mono text-xs text-slate-100 placeholder:text-slate-600 leading-relaxed overflow-y-auto"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-3.5 border-t border-slate-800 bg-slate-950/50 flex items-center justify-between">
          <button
            onClick={onSkip}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium transition"
          >
            Pomiń tę paczkę (zostaw nieprzetłumaczoną)
          </button>

          <div className="flex items-center gap-3">
            <button
              onClick={onCancel}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium transition"
            >
              Anuluj
            </button>
            <button
              onClick={handleSubmit}
              disabled={!isMatch}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-emerald-600/20"
            >
              <Check className="w-4 h-4" />
              Zatwierdź i kontynuuj
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
