import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Globe,
  KeyRound,
  Search,
  X,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import type {
  PluginCatalogFormatFilter,
  PluginCatalogMethodFilter,
  PluginFormatCounts,
  PluginMethodCounts,
} from './pluginCatalogFilters';

export interface PluginCatalogTabItem<T extends string = string> {
  id: T;
  label: string;
  count: number;
}

export interface CatalogDropdownOption<T extends string = string> {
  id: T;
  label: string;
  count: number;
  icon?: React.ReactNode;
}

export interface CatalogFilterDropdownProps<T extends string = string> {
  dropdownKey: string;
  isOpen: boolean;
  onToggle: (key: string) => void;
  onClose: () => void;
  value: T;
  allValue: T;
  onChange: (value: T) => void;
  inactiveLabel: string;
  allLabel: string;
  totalCount: number;
  options: readonly CatalogDropdownOption<T>[];
  changeTooltip?: string;
  clearTooltip?: string;
  activeIcon?: React.ReactNode;
  menuWidthClass?: string;
}

export function CatalogFilterDropdown<T extends string>({
  dropdownKey,
  isOpen,
  onToggle,
  onClose,
  value,
  allValue,
  onChange,
  inactiveLabel,
  allLabel,
  totalCount,
  options,
  changeTooltip,
  clearTooltip,
  activeIcon,
  menuWidthClass = 'w-48',
}: CatalogFilterDropdownProps<T>) {
  const activeOption = value === allValue ? undefined : options.find((opt) => opt.id === value);

  return (
    <div className="relative shrink-0">
      {!activeOption ? (
        <button
          type="button"
          onClick={() => onToggle(dropdownKey)}
          className={`px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 border ${
            isOpen
              ? 'bg-[var(--panel-hover)] border-[var(--accent)] text-[var(--fg)]'
              : 'bg-[var(--control-bg)]/70 border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
          }`}
        >
          <span>{inactiveLabel}</span>
          <ChevronDown
            size={11}
            className={`opacity-60 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          />
        </button>
      ) : (
        <div className="flex items-center rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/40 text-[var(--accent)] font-semibold shadow-xs text-xs">
          <button
            type="button"
            onClick={() => onToggle(dropdownKey)}
            className="px-2.5 py-1.5 flex items-center gap-1.5 cursor-pointer hover:bg-[var(--accent)]/10 rounded-s-xl"
            title={changeTooltip}
          >
            {activeOption.icon ?? activeIcon}
            <span>{activeOption.label}</span>
            <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded-full bg-[var(--accent)]/25 text-[var(--accent)] font-bold">
              {activeOption.count}
            </span>
            <ChevronDown size={11} className="opacity-60" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange(allValue);
              onClose();
            }}
            className="pe-2 ps-0.5 py-1.5 hover:opacity-80 cursor-pointer text-[var(--accent)]"
            title={clearTooltip}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {isOpen && (
        <div
          className={`absolute start-0 top-full mt-1.5 ${menuWidthClass} py-1 rounded-xl bg-[var(--panel)] border border-[var(--border)] shadow-xl z-50 text-xs`}
        >
          <button
            type="button"
            onClick={() => {
              onChange(allValue);
              onClose();
            }}
            className={`w-full px-3 py-1.5 flex items-center justify-between text-start cursor-pointer transition-colors ${
              value === allValue
                ? 'bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
            }`}
          >
            <span>{allLabel}</span>
            <span className="text-[10px] font-mono text-[var(--fg-dim)]">{totalCount}</span>
          </button>
          <div className="h-px bg-[var(--border)]/40 my-1" />
          {options
            .filter((item) => item.count > 0)
            .map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onChange(item.id);
                  onClose();
                }}
                className={`w-full px-3 py-1.5 flex items-center justify-between text-start cursor-pointer transition-colors ${
                  value === item.id
                    ? 'bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                    : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                }`}
              >
                {item.icon ? (
                  <div className="flex items-center gap-2">
                    {item.icon}
                    <span>{item.label}</span>
                  </div>
                ) : (
                  <span>{item.label}</span>
                )}
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">{item.count}</span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

export interface ExtraCatalogFilterConfig {
  key: string;
  value: string;
  allValue: string;
  onChange: (value: string) => void;
  inactiveLabel: string;
  allLabel: string;
  totalCount: number;
  options: readonly CatalogDropdownOption<string>[];
  changeTooltip?: string;
  clearTooltip?: string;
  activeIcon?: React.ReactNode;
  menuWidthClass?: string;
}

export interface PluginCatalogFilterBarProps<TCategory extends string = string> {
  tabs: readonly PluginCatalogTabItem<TCategory>[];
  activeCategory: TCategory;
  onCategoryChange: (category: TCategory) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  searchPlaceholder: string;
  methodFilter: PluginCatalogMethodFilter;
  onMethodChange: (method: PluginCatalogMethodFilter) => void;
  methodCounts: PluginMethodCounts;
  formatFilter: PluginCatalogFormatFilter;
  onFormatChange: (format: PluginCatalogFormatFilter) => void;
  formatCounts: PluginFormatCounts;
  includeBuiltinFormat?: boolean;
  extraDropdown?: ExtraCatalogFilterConfig;
  statusToggle: {
    active: boolean;
    label: string;
    count: number;
    tooltip: string;
    onToggle: () => void;
  };
  filteredCount: number;
  totalInCategoryCount: number;
  isAnyFilterActive: boolean;
  onClearFilters: () => void;
}

export function PluginCatalogFilterBar<TCategory extends string>({
  tabs,
  activeCategory,
  onCategoryChange,
  searchQuery,
  onSearchChange,
  searchPlaceholder,
  methodFilter,
  onMethodChange,
  methodCounts,
  formatFilter,
  onFormatChange,
  formatCounts,
  includeBuiltinFormat = false,
  extraDropdown,
  statusToggle,
  filteredCount,
  totalInCategoryCount,
  isAnyFilterActive,
  onClearFilters,
}: PluginCatalogFilterBarProps<TCategory>) {
  const { t, i18n } = useTranslation();
  const [openDropdownKey, setOpenDropdownKey] = useState<string | null>(null);
  const dropdownsContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownsContainerRef.current &&
        !dropdownsContainerRef.current.contains(e.target as Node)
      ) {
        setOpenDropdownKey(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenDropdownKey(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const toggleDropdown = (key: string) => {
    setOpenDropdownKey((prev) => (prev === key ? null : key));
  };

  const methodOptions: CatalogDropdownOption<PluginCatalogMethodFilter>[] = [
    {
      id: 'local',
      label: t('plugin.methodLocal', { defaultValue: 'Local' }),
      count: methodCounts.local,
      icon: <Cpu size={12} className="text-emerald-400" />,
    },
    {
      id: 'api',
      label: t('plugin.methodApi', { defaultValue: 'API Key' }),
      count: methodCounts.api,
      icon: <KeyRound size={12} className="text-amber-400" />,
    },
    {
      id: 'scraper',
      label: t('plugin.methodScraper', { defaultValue: 'Web Scraper' }),
      count: methodCounts.scraper,
      icon: <Globe size={12} className="text-sky-400" />,
    },
    {
      id: 'llm',
      label: t('plugin.methodLlm', { defaultValue: 'AI / LLM' }),
      count: methodCounts.llm,
      icon: <Bot size={12} className="text-purple-400" />,
    },
  ];

  const formatOptions: CatalogDropdownOption<PluginCatalogFormatFilter>[] = [
    { id: 'native', label: '.DLL', count: formatCounts.native },
    { id: 'dynamic', label: 'QuickJS', count: formatCounts.dynamic },
    ...(includeBuiltinFormat
      ? [
          {
            id: 'builtin' as const,
            label: t('plugin.formatBuiltin'),
            count: formatCounts.builtin ?? 0,
          },
        ]
      : []),
  ];

  return (
    <>
      {/* Primary Category Tabs */}
      <div className="flex items-center gap-1 border-b border-[var(--border)]/70 pb-px overflow-x-auto select-none no-scrollbar">
        {tabs.map((tab) => {
          const isActive = activeCategory === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onCategoryChange(tab.id)}
              className={`px-3.5 py-2 text-xs font-medium transition-all cursor-pointer flex items-center gap-2 border-b-2 -mb-px shrink-0 ${
                isActive
                  ? 'border-[var(--accent)] text-[var(--fg-heading)] font-semibold'
                  : 'border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border)]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full transition-colors ${
                  isActive
                    ? 'bg-[var(--accent)]/20 text-[var(--accent)] font-bold'
                    : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Compact 1-Line Toolbar (Search + Dropdown Filters + Status) */}
      <div ref={dropdownsContainerRef} className="flex items-center gap-2 text-xs flex-wrap">
        <div className="relative flex-1 min-w-[180px]">
          <input
            type="text"
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full ps-8 pe-7 py-1.5 text-xs rounded-xl bg-[var(--control-bg)]/70 border border-[var(--border)] text-[var(--fg)] placeholder-[var(--fg-dim)] outline-none focus:border-[var(--accent)] transition-all"
          />
          <Search
            size={13}
            className="absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute end-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-0.5 cursor-pointer"
              title={t('plugin.clearSearchTooltip', { defaultValue: 'Clear search' })}
            >
              <X size={12} />
            </button>
          )}
        </div>

        <CatalogFilterDropdown
          dropdownKey="method"
          isOpen={openDropdownKey === 'method'}
          onToggle={toggleDropdown}
          onClose={() => setOpenDropdownKey(null)}
          value={methodFilter}
          allValue="all"
          onChange={onMethodChange}
          inactiveLabel={t('plugin.filterMethod', { defaultValue: 'Method' })}
          allLabel={t('plugin.allMethods', { defaultValue: 'All methods' })}
          totalCount={methodCounts.total}
          options={methodOptions}
          changeTooltip={t('plugin.changeMethodTooltip', {
            defaultValue: 'Change execution method',
          })}
          clearTooltip={t('plugin.clearMethodFilterTooltip', {
            defaultValue: 'Clear method filter',
          })}
        />

        <CatalogFilterDropdown
          dropdownKey="format"
          isOpen={openDropdownKey === 'format'}
          onToggle={toggleDropdown}
          onClose={() => setOpenDropdownKey(null)}
          value={formatFilter}
          allValue="all"
          onChange={onFormatChange}
          inactiveLabel={t('plugin.filterFormat', { defaultValue: 'Format' })}
          allLabel={t('plugin.allFormats', { defaultValue: 'All formats' })}
          totalCount={formatCounts.total}
          options={formatOptions}
          changeTooltip={t('plugin.changeFormatTooltip', {
            defaultValue: 'Change plugin format',
          })}
          clearTooltip={t('plugin.clearFormatFilterTooltip', {
            defaultValue: 'Clear format filter',
          })}
          menuWidthClass="w-44"
        />

        {extraDropdown && (
          <CatalogFilterDropdown
            dropdownKey={extraDropdown.key}
            isOpen={openDropdownKey === extraDropdown.key}
            onToggle={toggleDropdown}
            onClose={() => setOpenDropdownKey(null)}
            value={extraDropdown.value}
            allValue={extraDropdown.allValue}
            onChange={extraDropdown.onChange}
            inactiveLabel={extraDropdown.inactiveLabel}
            allLabel={extraDropdown.allLabel}
            totalCount={extraDropdown.totalCount}
            options={extraDropdown.options}
            changeTooltip={extraDropdown.changeTooltip}
            clearTooltip={extraDropdown.clearTooltip}
            activeIcon={extraDropdown.activeIcon}
            menuWidthClass={extraDropdown.menuWidthClass}
          />
        )}

        <button
          type="button"
          onClick={statusToggle.onToggle}
          className={`px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 border shrink-0 ${
            statusToggle.active
              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40 font-semibold shadow-xs'
              : 'bg-[var(--control-bg)]/70 border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
          }`}
          title={statusToggle.tooltip}
        >
          <CheckCircle2
            size={12}
            className={statusToggle.active ? 'text-emerald-400' : 'text-[var(--fg-dim)]'}
          />
          <span>{statusToggle.label}</span>
          <span
            className={`text-[9.5px] font-mono px-1.5 py-0.2 rounded-full transition-colors ${
              statusToggle.active
                ? 'bg-emerald-500/25 text-emerald-300 font-bold'
                : 'bg-[var(--bg)]/70 text-[var(--fg-dim)]'
            }`}
          >
            {statusToggle.count}
          </span>
          {statusToggle.active && (
            <X size={11} className="opacity-70 hover:opacity-100 -me-0.5" />
          )}
        </button>

        <div className="flex items-center gap-2 shrink-0 ms-auto select-none">
          <span className="text-[11px] text-[var(--fg-dim)]">
            {filteredCount === totalInCategoryCount ? (
              <span>
                {filteredCount}{' '}
                {filteredCount === 1 ||
                (i18n.language.startsWith('ar') &&
                  filteredCount % 100 >= 11 &&
                  filteredCount % 100 <= 99)
                  ? t('plugin.singlePlugin', { defaultValue: 'plugin' })
                  : t('plugin.manyPlugins', { defaultValue: 'plugins' })}
              </span>
            ) : (
              <span>
                {t('plugin.showing', { defaultValue: 'Showing' })}{' '}
                <strong className="text-[var(--fg-heading)]">{filteredCount}</strong>{' '}
                {t('plugin.of', { defaultValue: 'of' })} {totalInCategoryCount}
              </span>
            )}
          </span>

          {isAnyFilterActive && (
            <button
              type="button"
              onClick={onClearFilters}
              className="text-[11px] text-[var(--accent)] hover:underline flex items-center gap-1 cursor-pointer font-medium ms-1"
              title={t('plugin.resetAllFilters', {
                defaultValue: 'Reset all filters and search',
              })}
            >
              <X size={12} className="shrink-0" />
              <span>{t('plugin.clearFilters', { defaultValue: 'Clear filters' })}</span>
            </button>
          )}
        </div>
      </div>
    </>
  );
}
