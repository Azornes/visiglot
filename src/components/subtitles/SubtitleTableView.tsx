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
    index: number;
    field: 'original' | 'translated';
  } | null>(null);

  const editInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingCell && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingCell]);

  // Close context menu on outside click
  useEffect(() => {
    const handleWindowClick = () => setContextMenu(null);
    window.addEventListener('click', handleWindowClick);
    return () => window.removeEventListener('click', handleWindowClick);
  }, []);

  const handleRowClick = (index: number, e: React.MouseEvent) => {
    if (editingCell) return;
    onSelectIndex(index, e.ctrlKey || e.metaKey, e.shiftKey);
  };

  const startEditing = (index: number, field: 'original' | 'translated', initialText: string) => {
    setEditingCell({ index, field });
    setEditValue(initialText);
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

  const handleContextMenu = (index: number, field: 'original' | 'translated', e: React.MouseEvent) => {
    e.preventDefault();
    if (!selectedIndices.includes(index)) {
      onSelectIndex(index, false, false);
    }
    const zoom =
      (typeof document !== 'undefined'
        ? parseFloat(document.documentElement.style.zoom || window.getComputedStyle(document.documentElement).zoom)
        : 1) || 1;
    const maxX = (window.innerWidth / zoom) - 270;
    const maxY = (window.innerHeight / zoom) - 200;
    const clickX = e.clientX / zoom;
    const clickY = e.clientY / zoom;

    setContextMenu({
      x: Math.max(10, Math.min(clickX, maxX)),
      y: Math.max(10, Math.min(clickY, maxY)),
      index,
      field,
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (editingCell) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const current = selectedIndices.length > 0 ? selectedIndices[selectedIndices.length - 1] : 0;
      if (current < entries.length) {
        onSelectIndex(current + 1, false, false);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const current = selectedIndices.length > 0 ? selectedIndices[0] : 1;
      if (current > 1) {
        onSelectIndex(current - 1, false, false);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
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
      className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded-lg overflow-hidden flex flex-col focus:outline-none focus:border-[var(--accent)] shadow-sm"
    >
      {/* Table Header (Agent Monitor Style) */}
      <div className="grid grid-cols-[54px_180px_1fr_1fr] bg-[var(--panel)] text-[11px] font-semibold text-[var(--fg-dim)] uppercase tracking-wider py-1.5 px-2.5 border-b border-[var(--border)] select-none">
        <div className="text-center">#</div>
        <div>Czas (Start &rarr; Koniec)</div>
        <div>Tekst Oryginalny</div>
        <div>Tekst Przetłumaczony</div>
      </div>

      {/* Table Body */}
      <div className="flex-1 overflow-y-auto divide-y divide-[var(--border)] font-mono text-xs select-text">
        {entries.map((entry) => {
          const isSelected = selectedIndices.includes(entry.index);
          const isTranslating = activeTranslatingIndices.includes(entry.index);

          // Row background color based on status (Agent Monitor palette)
          let rowStyle = 'hover:bg-[var(--panel-hover)]';
          if (isSelected) {
            rowStyle = 'bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] border-l-4 border-l-[var(--accent)] text-[var(--fg-heading)]';
          } else if (isTranslating) {
            rowStyle = 'bg-[rgba(108,158,221,0.15)] animate-pulse';
          } else if (entry.is_edited) {
            rowStyle = 'bg-[rgba(232,130,58,0.08)] text-[var(--c-awaiting_permission)]';
          } else if (entry.is_translated) {
            rowStyle = 'bg-[rgba(62,207,142,0.06)] text-[var(--fg)]';
          }

          return (
            <div
              key={entry.index}
              id={`sub-row-${entry.index}`}
              onClick={(e) => handleRowClick(entry.index, e)}
              className={`grid grid-cols-[54px_180px_1fr_1fr] py-1.5 px-2.5 items-center transition cursor-pointer select-none ${rowStyle}`}
            >
              {/* Index */}
              <div className="text-center text-[var(--fg-dim)] select-none font-semibold text-[11px]">
                {entry.index}
              </div>

              {/* Timestamp */}
              <div className="text-[var(--fg-dim)] text-[11px] truncate select-none tabular-nums">
                {entry.start_time} &rarr; {entry.end_time}
              </div>

              {/* Original Text */}
              <div
                onDoubleClick={() => startEditing(entry.index, 'original', entry.original_text)}
                onContextMenu={(e) => handleContextMenu(entry.index, 'original', e)}
                className="pr-3 text-[var(--fg)] truncate select-text content-font"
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
                    className="form-input w-full py-0.5 px-1.5 text-xs content-font"
                  />
                ) : (
                  <span>{entry.original_text.replace('\n', ' ')}</span>
                )}
              </div>

              {/* Translated Text */}
              <div
                onDoubleClick={() => startEditing(entry.index, 'translated', entry.translated_text)}
                onContextMenu={(e) => handleContextMenu(entry.index, 'translated', e)}
                className="pr-2 truncate select-text content-font"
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
                    className="form-input w-full py-0.5 px-1.5 text-xs text-[var(--fg-heading)] content-font"
                  />
                ) : (
                  <span
                    className={
                      entry.is_translated
                        ? 'text-[var(--fg-heading)]'
                        : 'text-[var(--fg-dim)] opacity-50 italic'
                    }
                  >
                    {entry.is_translated
                      ? entry.translated_text.replace('\n', ' ')
                      : '(brak tłumaczenia)'}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Floating Context Menu (Agent Monitor Style) */}
      {contextMenu && (
        <div
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="fixed z-50 bg-[var(--menu-bg)] border border-[var(--border-strong)] rounded-lg shadow-2xl p-1.5 text-xs flex flex-col gap-1 w-64 select-none animate-in fade-in zoom-in-95"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-2 py-1 text-[10px] text-[var(--fg-dim)] uppercase font-bold border-b border-[var(--border)]">
            Akcje dla zaznaczenia ({selectedIndices.length} linii)
          </div>

          <button
            type="button"
            onClick={() => {
              onShiftTranslationsUp(selectedIndices);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-left transition"
          >
            <ArrowUp size={13} color="var(--c-working)" />
            Przesuń tłumaczenie w górę (Up)
          </button>

          <button
            type="button"
            onClick={() => {
              onShiftTranslationsDown(selectedIndices);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--fg)] text-left transition"
          >
            <ArrowDown size={13} color="var(--c-working)" />
            Przesuń tłumaczenie w dół (Down)
          </button>

          <div className="border-t border-[var(--border)] my-0.5" />

          <button
            type="button"
            onClick={() => {
              onDeleteTranslations(selectedIndices);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--c-awaiting_permission)] text-left transition"
          >
            <Trash2 size={13} />
            Wyczyść tłumaczenia
          </button>

          <button
            type="button"
            onClick={() => {
              onDeleteEntries(selectedIndices);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--panel-hover)] rounded text-[var(--c-errored)] text-left transition font-semibold"
          >
            <Trash2 size={13} />
            Usuń zaznaczone napisy (wraz z czasem)
          </button>
        </div>
      )}
    </div>
  );
};
