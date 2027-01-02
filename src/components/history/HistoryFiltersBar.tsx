import React from 'react';
import { Calendar, SlidersHorizontal, Star, Tag, X } from 'lucide-react';
import type { HistoryItem } from '../../types';
import { useTranslation } from '../../i18n';
import { EngineIcon } from '../common/EngineIcons';
import { formatProviderChipLabel } from './historyHelpers';

export interface HistoryFiltersBarProps {
  history: HistoryItem[];
  providers: string[];
  allTags: string[];
  todayCount: number;
  favoritesCount: number;
  selectedProvider: string;
  selectedTag: string;
  onlyFavorites: boolean;
  onlyToday: boolean;
  searchTerm: string;
  onSelectProvider: (provider: string) => void;
  onSelectTag: (tag: string) => void;
  onToggleFavorites: () => void;
  onToggleToday: () => void;
  onResetAll: () => void;
  onClearSearchAndFilters: () => void;
}

export const HistoryFiltersBar: React.FC<HistoryFiltersBarProps> = ({
  history,
  providers,
  allTags,
  todayCount,
  favoritesCount,
  selectedProvider,
  selectedTag,
  onlyFavorites,
  onlyToday,
  searchTerm,
  onSelectProvider,
  onSelectTag,
  onToggleFavorites,
  onToggleToday,
  onResetAll,
  onClearSearchAndFilters,
}) => {
  const { t } = useTranslation();

  if (history.length === 0) return null;

  return (
    <div className="px-3 py-1 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)]/60 text-xs bg-[var(--panel)]/60">
      <span className="text-[var(--fg-dim)] text-[11px] font-medium me-1 flex items-center gap-1">
        <SlidersHorizontal size={11} />
        {t('history.filterAll')}:
      </span>

      {/* All Chip */}
      <button
        type="button"
        onClick={onResetAll}
        className={`px-2 py-0.5 rounded text-[11px] transition-all cursor-pointer ${
          selectedProvider === 'all' && !onlyFavorites && !onlyToday
            ? 'bg-[color-mix(in_srgb,var(--accent)_65%,#1f0701)] text-white font-medium shadow-xs'
            : 'bg-[var(--control-bg)] text-[var(--fg)] hover:text-[var(--fg-heading)] border border-[var(--border)]'
        }`}
      >
        {t('common.all')} ({history.length})
      </button>

      {/* Today Chip */}
      <button
        type="button"
        onClick={onToggleToday}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] transition-all cursor-pointer tabular-nums ${
          onlyToday
            ? 'bg-blue-600 text-white font-semibold shadow-xs'
            : `bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-blue-500 border border-[var(--border)] ${
                todayCount === 0 ? 'opacity-60 hover:opacity-100' : ''
              }`
        }`}
      >
        <Calendar size={11} className={onlyToday ? 'text-white' : 'text-blue-500'} />
        <span>{t('history.today')}</span>
        <span className="text-[10px]">({todayCount})</span>
      </button>

      {/* Favorites Chip */}
      <button
        type="button"
        data-testid="history-filter-favorites"
        onClick={onToggleFavorites}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] transition-all cursor-pointer tabular-nums ${
          onlyFavorites
            ? 'bg-amber-500 text-black font-semibold shadow-xs'
            : `bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-amber-500 border border-[var(--border)] ${
                favoritesCount === 0 ? 'opacity-60 hover:opacity-100' : ''
              }`
        }`}
      >
        <Star size={11} className={onlyFavorites ? 'fill-current' : 'text-amber-500'} />
        <span>{t('history.favorites')}</span>
        <span className="text-[10px]">({favoritesCount})</span>
      </button>

      {/* Provider Chips */}
      {providers.map((p) => {
        const count = history.filter((i) => i.provider === p).length;
        const isSelected = selectedProvider === p && !onlyFavorites && !onlyToday;
        const displayLabel = formatProviderChipLabel(p);
        return (
          <button
            key={p}
            type="button"
            data-testid={`history-filter-provider-${p}`}
            title={displayLabel !== p ? p : undefined}
            onClick={() => onSelectProvider(isSelected ? 'all' : p)}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] transition-all cursor-pointer max-w-[200px] tabular-nums ${
              isSelected
                ? 'bg-[color-mix(in_srgb,var(--accent)_65%,#1f0701)] text-white font-medium shadow-xs'
                : 'bg-[var(--control-bg)] text-[var(--fg)] hover:text-[var(--fg-heading)] border border-[var(--border)]'
            }`}
          >
            <EngineIcon id={p} size={11} />
            <span className="truncate">{displayLabel}</span>
            <span className="text-[10px] shrink-0">({count})</span>
          </button>
        );
      })}

      {/* Tag Chips */}
      {allTags.map((tag) => {
        const isTagSelected = selectedTag === tag;
        return (
          <button
            key={`tag-${tag}`}
            type="button"
            data-testid={`history-filter-tag-${tag}`}
            onClick={() => onSelectTag(isTagSelected ? 'all' : tag)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] transition-all cursor-pointer ${
              isTagSelected
                ? 'bg-[color-mix(in_srgb,var(--accent)_65%,#1f0701)] text-white font-medium shadow-xs'
                : 'bg-[var(--control-bg)] text-[var(--fg)] hover:text-[var(--fg-heading)] border border-[var(--border)]'
            }`}
          >
            <Tag size={10} />
            <span><bdi dir="auto">#{tag}</bdi></span>
          </button>
        );
      })}

      {(selectedProvider !== 'all' || selectedTag !== 'all' || onlyFavorites || onlyToday || searchTerm) && (
        <button
          type="button"
          onClick={onClearSearchAndFilters}
          className="ms-auto text-[11px] text-[var(--accent)] hover:underline flex items-center gap-0.5 cursor-pointer"
        >
          <X size={11} />
          {t('history.clearSearch')}
        </button>
      )}
    </div>
  );
};
