import React, { useState } from 'react';
import { X, Search, ChevronUp, ChevronDown } from 'lucide-react';

interface FindDialogProps {
  onFind: (text: string, matchCase: boolean, inTranslated: boolean, direction: 'next' | 'prev') => void;
  onClose: () => void;
}

export const FindDialog: React.FC<FindDialogProps> = ({ onFind, onClose }) => {
  const [searchText, setSearchText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [inTranslated, setInTranslated] = useState(true);

  const handleNext = () => {
    if (searchText.trim()) {
      onFind(searchText, matchCase, inTranslated, 'next');
    }
  };

  const handlePrev = () => {
    if (searchText.trim()) {
      onFind(searchText, matchCase, inTranslated, 'prev');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-md p-5 shadow-2xl flex flex-col gap-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2 font-bold text-white text-sm">
            <Search className="w-4 h-4 text-blue-400" />
            Szukaj w napisach (Find)
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          type="text"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleNext();
            if (e.key === 'Escape') onClose();
          }}
          placeholder="Wyszukaj frazę..."
          autoFocus
          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
        />

        <div className="flex items-center gap-4 text-xs text-slate-300">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={matchCase}
              onChange={(e) => setMatchCase(e.target.checked)}
              className="rounded bg-slate-800 border-slate-700 text-blue-500"
            />
            Rozróżniaj wielkość liter
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={inTranslated}
              onChange={(e) => setInTranslated(e.target.checked)}
              className="rounded bg-slate-800 border-slate-700 text-blue-500"
            />
            Szukaj też w tłumaczeniu
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
          <button
            onClick={handlePrev}
            disabled={!searchText.trim()}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 rounded-lg text-xs font-medium flex items-center gap-1 transition"
          >
            <ChevronUp className="w-4 h-4" /> Poprzedni
          </button>
          <button
            onClick={handleNext}
            disabled={!searchText.trim()}
            className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg text-xs font-medium flex items-center gap-1 transition"
          >
            <ChevronDown className="w-4 h-4" /> Znajdź następny
          </button>
        </div>
      </div>
    </div>
  );
};
