import { useState, useRef, useEffect } from 'react';
import type { SubtitleEntry } from '../../types';
import { ArrowUp, ArrowDown, Trash2 } from 'lucide-react';

interface SubtitleTableViewProps {
  entries: SubtitleEntry[];
  selectedIndices: number[];
  activeTranslatingIndices: number[];
  onSelectIndex: (index: number, isMulti: boolean, isRange: boolean) => void;
  onEditCell: (index: number, field: 'original' | 'translated', value: string) => void;
  onShiftTranslationsUp: (indices: number[]) => void;
  onShiftTranslationsDown: (indices: number[]) => void;
  onDeleteTranslations: (indices: number[]) => void;
  onDeleteEntries: (indices: number[]) => void;
}

export const SubtitleTableView = ({
  entries,
  selectedIndices,
  activeTranslatingIndices,
  onSelectIndex,
  onEditCell,
  onShiftTranslationsUp,
  onShiftTranslationsDown,
  onDeleteTranslations,
  onDeleteEntries,
}: SubtitleTableViewProps) => {
  const [editingCell, setEditingCell] = useState<{
    index: number;
    field: 'original' | 'translated';
  } | null>(null);
  const [editValue, setEditValue] = useState('');

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    field: 'original' | 'translated';
  } | null>(null);

  const editInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingCell && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingCell]);

  // Close context menu on outside click
  useEffect(() => {
    const handleOutsideClick = () => setContextMenu(null);
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  const startEditing = (index: number, field: 'original' | 'translated', initialVal: string) => {
    setEditingCell({ index, field });
    setEditValue(initialVal);
  };

  const commitEdit = () => {
    if (editingCell) {
      onEditCell(editingCell.index, editingCell.field, editValue);
      setEditingCell(null);
    }
  };

  const cancelEdit = () => {
    setEditingCell(null);
  };

  const handleRowClick = (index: number, e: React.MouseEvent) => {
    onSelectIndex(index, e.ctrlKey || e.metaKey, e.shiftKey);
  };

  const handleContextMenu = (index: number, field: 'original' | 'translated', e: React.MouseEvent) => {
    e.preventDefault();
    if (!selectedIndices.includes(index)) {
      onSelectIndex(index, false, false);
    }
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      field,
    });
  };

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (editingCell) return;

    if (e.key === 'Delete') {
      if (selectedIndices.length > 0) {
        onDeleteTranslations(selectedIndices);
      }
    } else if (e.key === 'Enter') {
      if (selectedIndices.length > 0) {
        const idx = selectedIndices[0];
        const entry = entries.find((en) => en.index === idx);
        if (entry) {
          startEditing(idx, 'translated', entry.translated_text);
        }
      }
    }
  };

  return (
    <div
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="flex-1 bg-slate-900 border border-slate-700/80 rounded-xl overflow-hidden flex flex-col focus:outline-none focus:ring-1 focus:ring-blue-500/50 shadow-sm"
    >
      {/* Table Header */}
      <div className="grid grid-cols-[60px_190px_1fr_1fr] bg-slate-800 text-xs font-semibold text-slate-300 py-2.5 px-3 border-b border-slate-700 select-none">
        <div className="text-center">#</div>
        <div>Czas (Start → Koniec)</div>
        <div>Tekst Oryginalny</div>
        <div>Tekst Przetłumaczony</div>
      </div>

      {/* Table Body */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60 font-mono text-xs select-text">
        {entries.map((entry) => {
          const isSelected = selectedIndices.includes(entry.index);
          const isTranslating = activeTranslatingIndices.includes(entry.index);

          // Row background color based on status
          let rowBg = 'hover:bg-slate-800/50';
          if (isSelected) {
            rowBg = 'bg-blue-900/40 border-l-4 border-l-blue-500';
          } else if (isTranslating) {
            rowBg = 'bg-orange-950/40 animate-pulse';
          } else if (entry.is_edited) {
            rowBg = 'bg-amber-950/20 text-amber-200';
          } else if (entry.is_translated) {
            rowBg = 'bg-emerald-950/20 text-emerald-200';
          }

          return (
            <div
              key={entry.index}
              onClick={(e) => handleRowClick(entry.index, e)}
              className={`grid grid-cols-[60px_190px_1fr_1fr] py-2 px-3 items-center transition cursor-pointer select-none ${rowBg}`}
            >
              {/* Index */}
              <div className="text-center text-slate-500 select-none font-semibold">
                {entry.index}
              </div>

              {/* Timestamp */}
              <div className="text-slate-400 text-[11px] truncate select-none">
                {entry.start_time} → {entry.end_time}
              </div>

              {/* Original Text */}
              <div
                onDoubleClick={() => startEditing(entry.index, 'original', entry.original_text)}
                onContextMenu={(e) => handleContextMenu(entry.index, 'original', e)}
                className="pr-3 text-slate-200 truncate select-text"
                title={entry.original_text}
              >
                {editingCell?.index === entry.index && editingCell?.field === 'original' ? (
                  <input
                    ref={editInputRef}
                    type="text"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    onBlur={commitEdit}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitEdit();
                      if (e.key === 'Escape') cancelEdit();
                    }}
                    className="w-full bg-slate-950 border border-blue-500 rounded px-1.5 py-0.5 text-xs text-white focus:outline-none"
                  />
                ) : (
                  <span>{entry.original_text.replace('\n', ' ')}</span>
                )}
              </div>

              {/* Translated Text */}
              <div
                onDoubleClick={() => startEditing(entry.index, 'translated', entry.translated_text)}
                onContextMenu={(e) => handleContextMenu(entry.index, 'translated', e)}
                className="pr-2 truncate select-text"
                title={entry.translated_text}
              >
                {editingCell?.index === entry.index && editingCell?.field === 'translated' ? (
                  <input
                    ref={editInputRef}
                    type="text"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    onBlur={commitEdit}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitEdit();
                      if (e.key === 'Escape') cancelEdit();
                    }}
                    className="w-full bg-slate-950 border border-blue-500 rounded px-1.5 py-0.5 text-xs text-white focus:outline-none"
                  />
                ) : (
                  <span
                    className={
                      entry.is_edited
                        ? 'text-amber-300 font-medium'
                        : entry.is_translated
                        ? 'text-emerald-300'
                        : 'text-slate-600 italic'
                    }
                  >
                    {entry.translated_text
                      ? entry.translated_text.replace('\n', ' ')
                      : '— brak tłumaczenia —'}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Right Click Context Menu */}
      {contextMenu && (
        <div
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className="fixed z-50 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-1.5 min-w-[240px] text-xs text-slate-200 animate-in fade-in"
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.field === 'translated' && (
            <>
              <button
                onClick={() => {
                  onShiftTranslationsUp(selectedIndices);
                  setContextMenu(null);
                }}
                className="w-full text-left px-3.5 py-2 hover:bg-slate-800 flex items-center gap-2"
              >
                <ArrowUp className="w-4 h-4 text-blue-400" />
                Przesuń tłumaczenie w górę (Shift Up)
              </button>

              <button
                onClick={() => {
                  onShiftTranslationsDown(selectedIndices);
                  setContextMenu(null);
                }}
                className="w-full text-left px-3.5 py-2 hover:bg-slate-800 flex items-center gap-2"
              >
                <ArrowDown className="w-4 h-4 text-blue-400" />
                Przesuń tłumaczenie w dół (Shift Down)
              </button>

              <div className="my-1 border-t border-slate-800" />

              <button
                onClick={() => {
                  onDeleteTranslations(selectedIndices);
                  setContextMenu(null);
                }}
                className="w-full text-left px-3.5 py-2 hover:bg-slate-800 text-red-400 flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                Usuń zaznaczone tłumaczenia ({selectedIndices.length})
              </button>
            </>
          )}

          {contextMenu.field === 'original' && (
            <button
              onClick={() => {
                onDeleteEntries(selectedIndices);
                setContextMenu(null);
              }}
              className="w-full text-left px-3.5 py-2 hover:bg-slate-800 text-red-400 flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              Usuń całkowicie napis wraz z czasem ({selectedIndices.length})
            </button>
          )}
        </div>
      )}
    </div>
  );
};
