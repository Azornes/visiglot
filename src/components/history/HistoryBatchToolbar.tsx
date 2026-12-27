import React from 'react';
import { Check, CheckSquare, Copy, Download, RotateCcw, Trash2, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { HistoryItem } from '../../types';

export interface HistoryBatchToolbarProps {
  isSelectionMode: boolean;
  selectedCount: number;
  filteredCount: number;
  copiedBatch: boolean;
  onToggleSelectAll: () => void;
  onCopySelected: () => void;
  onExportSelected: () => void;
  onDeleteSelected: () => void;
  onExitSelectionMode: () => void;
  recentlyDeleted: { item: HistoryItem; index: number } | null;
  recentlyDeletedBatch: { items: HistoryItem[] } | null;
  onUndoDelete: () => void;
  onUndoBatchDelete: () => void;
}

export const HistoryBatchToolbar: React.FC<HistoryBatchToolbarProps> = ({
  isSelectionMode,
  selectedCount,
  filteredCount,
  copiedBatch,
  onToggleSelectAll,
  onCopySelected,
  onExportSelected,
  onDeleteSelected,
  onExitSelectionMode,
  recentlyDeleted,
  recentlyDeletedBatch,
  onUndoDelete,
  onUndoBatchDelete,
}) => {
  const { t } = useTranslation();

  return (
    <>
      {isSelectionMode && (
        <div className="absolute bottom-4 inset-x-3 sm:inset-x-6 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 bg-[var(--menu-bg)]/95 border border-[var(--border-strong)] shadow-2xl rounded-2xl px-4 py-2 flex flex-wrap items-center justify-between gap-3 z-40 animate-in slide-in-from-bottom-4 duration-150 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-heading)]">
              <CheckSquare size={14} className="text-[var(--accent)]" />
              <span>{t('history.selectedCount', { count: selectedCount })}</span>
            </span>

            <button
              type="button"
              onClick={onToggleSelectAll}
              className="text-[11px] text-[var(--accent)] hover:underline font-medium px-1.5 py-0.5 rounded hover:bg-[var(--accent)]/10 transition-colors"
            >
              {selectedCount === filteredCount && filteredCount > 0
                ? t('history.deselectAll')
                : `${t('history.selectAll')} (${filteredCount})`}
            </button>

            <div className="hidden lg:flex items-center gap-2 ps-2 border-s border-[var(--border)] text-[10.5px] text-[var(--fg-dim)] select-none">
              <span className="flex items-center gap-1" title={t('history.rangeSelectHint')}>
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono text-[9.5px] text-[var(--fg)]">Shift+Click</kbd>
                <span>{t('history.rangeSelect')}</span>
              </span>
              <span className="flex items-center gap-1" title={t('history.selectAll')}>
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono text-[9.5px] text-[var(--fg)]">Ctrl+A</kbd>
                <span>{t('common.all')}</span>
              </span>
              <span className="flex items-center gap-1" title={t('history.deleteSelectedTooltip', { defaultValue: 'Delete selected entries' })}>
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono text-[9.5px] text-[var(--fg)]">Del</kbd>
                <span>{t('common.delete')}</span>
              </span>
              <span className="flex items-center gap-1" title={t('history.copySelectedTooltip', { defaultValue: 'Copy selected entries to clipboard' })}>
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono text-[9.5px] text-[var(--fg)]">Ctrl+C</kbd>
                <span>{t('common.copy')}</span>
              </span>
              <span className="flex items-center gap-1" title={t('history.exitSelectionTooltip', { defaultValue: 'Clear selection and exit selection mode' })}>
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono text-[9.5px] text-[var(--fg)]">Esc</kbd>
                <span>{t('common.close')}</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={onCopySelected}
              className="btn-secondary flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg disabled:opacity-40"
              title={`${t('history.copySelected')} (Ctrl+C)`}
            >
              {copiedBatch ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
              <span>{t('history.copySelected')}</span>
            </button>

            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={onExportSelected}
              className="btn-secondary flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg disabled:opacity-40"
              title={t('history.exportSelected')}
            >
              <Download size={12} />
              <span>{t('history.exportSelected')}</span>
            </button>

            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={onDeleteSelected}
              className="btn-secondary flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg text-red-400 hover:text-red-300 hover:border-red-500/40 disabled:opacity-40 transition-colors"
              title={`${t('history.deleteSelected')} (Del)`}
            >
              <Trash2 size={12} />
              <span>{t('history.deleteSelected')}</span>
            </button>

            <button
              type="button"
              onClick={onExitSelectionMode}
              className="p-1 rounded-lg text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-white/10 transition-colors ms-1"
              title={`${t('common.cancel')} (Esc)`}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {(recentlyDeleted || recentlyDeletedBatch) && (
        <div
          className={`absolute ${
            isSelectionMode ? 'bottom-16' : 'bottom-5'
          } left-1/2 -translate-x-1/2 bg-[var(--panel)] border border-[var(--border-strong)] text-[var(--fg)] text-xs px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-3 z-50 animate-in slide-in-from-bottom-3 duration-200`}
        >
          <span>
            {recentlyDeletedBatch
              ? t('history.batchDeleted', { count: recentlyDeletedBatch.items.length })
              : t('history.itemDeleted')}
          </span>
          <button
            type="button"
            onClick={recentlyDeletedBatch ? onUndoBatchDelete : onUndoDelete}
            className="flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[var(--accent)] text-white font-medium hover:bg-[var(--accent-hover)] transition-colors text-[11.5px]"
          >
            <RotateCcw size={11} />
            <span>{t('history.undo')}</span>
          </button>
        </div>
      )}
    </>
  );
};
