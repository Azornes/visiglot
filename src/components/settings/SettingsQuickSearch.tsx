import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, X, ArrowRight } from 'lucide-react';
import { useTranslation } from '../../i18n';
import {
  searchSettingsIndex,
  type SearchableSettingsTabId,
} from '../../utils/settingsSearch';

export interface SettingsQuickSearchProps {
  onSelectTab: (tab: SearchableSettingsTabId) => void;
}

export const SettingsQuickSearch: React.FC<SettingsQuickSearchProps> = ({ onSelectTab }) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => searchSettingsIndex(query, t), [query, t]);

  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const handleSelect = (tab: SearchableSettingsTabId) => {
    onSelectTab(tab);
    setQuery('');
    setActiveIndex(0);
    setIsOpen(false);
    inputRef.current?.blur();
  };

  return (
    <div ref={containerRef} className="relative px-3 pt-2.5 pb-1">
      <div className="relative flex items-center">
        <Search
          size={13}
          className="absolute start-2.5 text-[var(--fg-dim)] pointer-events-none"
        />
        <input
          ref={inputRef}
          type="text"
          data-testid="settings-quick-search-input"
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
            setIsOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setIsOpen(false);
              setQuery('');
              setActiveIndex(0);
              inputRef.current?.blur();
            } else if (e.key === 'ArrowDown' && matches.length > 0) {
              e.preventDefault();
              setActiveIndex((prev) => (prev + 1) % matches.length);
            } else if (e.key === 'ArrowUp' && matches.length > 0) {
              e.preventDefault();
              setActiveIndex((prev) => (prev - 1 + matches.length) % matches.length);
            } else if (e.key === 'Enter' && matches[activeIndex]) {
              e.preventDefault();
              handleSelect(matches[activeIndex].entry.tab);
            }
          }}
          placeholder={t('settings.quickSearchPlaceholder')}
          aria-label={t('settings.quickSearchAria')}
          className="w-full ps-8 pe-16 py-1.5 text-xs rounded-lg bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-[var(--fg)] placeholder:text-[var(--fg-dim)]"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setActiveIndex(0);
              inputRef.current?.focus();
            }}
            aria-label={t('common.clear')}
            className="absolute end-2 p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
          >
            <X size={12} />
          </button>
        ) : (
          <kbd
            dir="ltr"
            className="absolute end-2 px-1.5 py-0.5 text-[9.5px] font-mono rounded bg-[var(--panel)] border border-[var(--border)] text-[var(--fg-dim)] pointer-events-none"
          >
            Ctrl+K
          </kbd>
        )}
      </div>

      {isOpen && query.trim().length > 0 && (
        <div
          data-testid="settings-quick-search-results"
          className="absolute start-3 end-3 top-full mt-1 z-50 rounded-lg border border-[var(--border-strong)] bg-[var(--panel)] shadow-xl max-h-72 overflow-y-auto py-1"
        >
          {matches.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-[var(--fg-dim)]">
              {t('settings.quickSearchNoResults')}
            </div>
          ) : (
            matches.slice(0, 8).map((match, idx) => (
              <button
                key={match.entry.id}
                type="button"
                data-testid={`settings-search-result-${match.entry.id}`}
                onClick={() => handleSelect(match.entry.tab)}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`w-full text-start px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                  idx === activeIndex
                    ? 'bg-[var(--accent)]/15 text-[var(--fg-heading)]'
                    : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-medium truncate">{t(match.entry.titleKey)}</div>
                  <div className="text-[10.5px] text-[var(--fg-dim)] truncate">
                    {t(match.entry.descriptionKey)}
                  </div>
                </div>
                <ArrowRight size={12} className="shrink-0 text-[var(--accent)] rtl:rotate-180" />
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};
