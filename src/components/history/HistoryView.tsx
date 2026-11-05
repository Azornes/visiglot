import { useState } from 'react';
import { History, Trash2, Copy, Check, Search, Calendar, ArrowUpRight } from 'lucide-react';
import type { HistoryItem } from '../../types';

interface HistoryViewProps {
  history: HistoryItem[];
  onClearHistory: () => void;
  onSelectForOcr?: (text: string) => void;
}

export const HistoryView = ({
  history,
  onClearHistory,
  onSelectForOcr,
}: HistoryViewProps) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = history.filter(
    (item) =>
      item.source_text.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (item.translated_text &&
        item.translated_text.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const copyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="flex flex-col h-full p-5 gap-4 overflow-hidden">
      {/* Top Banner */}
      <div className="bg-slate-800/80 rounded-xl p-4 border border-slate-700 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <History className="w-5 h-5 text-blue-400" />
          <div>
            <h3 className="font-semibold text-slate-100 text-sm">Historia Operacji OCR i Tłumaczeń</h3>
            <p className="text-xs text-slate-400">
              Liczba wpisów: <strong className="text-slate-200">{history.length}</strong>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filtruj historię..."
              className="bg-slate-900 border border-slate-700 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500 w-48"
            />
          </div>

          <button
            onClick={onClearHistory}
            disabled={history.length === 0}
            className="p-1.5 hover:bg-slate-700 text-slate-400 hover:text-red-400 rounded-lg text-xs flex items-center gap-1 transition disabled:opacity-40"
            title="Wyczyść całą historię"
          >
            <Trash2 className="w-4 h-4" />
            Wyczyść
          </button>
        </div>
      </div>

      {/* History List */}
      <div className="flex-1 bg-slate-900/80 border border-slate-800 rounded-xl p-4 overflow-y-auto space-y-3">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-slate-500 text-xs gap-2">
            <History className="w-8 h-8 opacity-40" />
            <span>Brak historii operacji</span>
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className="bg-slate-800/80 border border-slate-700/80 rounded-xl p-3.5 text-xs flex flex-col gap-2 hover:border-slate-600 transition"
            >
              <div className="flex items-center justify-between text-[11px] text-slate-400 border-b border-slate-700/50 pb-2">
                <span className="flex items-center gap-1.5 font-medium text-slate-300">
                  <Calendar className="w-3.5 h-3.5 text-slate-500" />
                  {item.timestamp}
                </span>

                <span className="bg-slate-900 text-slate-400 px-2 py-0.5 rounded font-mono text-[10px]">
                  Dostawca: {item.provider}
                </span>
              </div>

              {/* Source & Translated Text */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <div className="bg-slate-950/60 p-2.5 rounded-lg border border-slate-800 flex flex-col justify-between">
                  <div className="text-slate-400 text-[10px] uppercase font-semibold mb-1">
                    Rozpoznany Tekst
                  </div>
                  <div className="text-slate-200 font-mono whitespace-pre-wrap select-text mb-2">
                    {item.source_text}
                  </div>
                  <div className="flex justify-end gap-1">
                    {onSelectForOcr && (
                      <button
                        onClick={() => onSelectForOcr(item.source_text)}
                        className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-cyan-400 transition"
                        title="Użyj tekstu w OCR"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => copyText(`${item.id}-src`, item.source_text)}
                      className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition"
                      title="Kopiuj"
                    >
                      {copiedId === `${item.id}-src` ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {item.translated_text && (
                  <div className="bg-slate-950/60 p-2.5 rounded-lg border border-slate-800 flex flex-col justify-between">
                    <div className="text-slate-400 text-[10px] uppercase font-semibold mb-1 text-emerald-400">
                      Tłumaczenie
                    </div>
                    <div className="text-slate-200 font-mono whitespace-pre-wrap select-text mb-2">
                      {item.translated_text}
                    </div>
                    <div className="flex justify-end">
                      <button
                        onClick={() => copyText(`${item.id}-trans`, item.translated_text!)}
                        className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition"
                        title="Kopiuj"
                      >
                        {copiedId === `${item.id}-trans` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
