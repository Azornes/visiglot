import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, ChevronDown, Check, Info, Layers } from 'lucide-react';
import { EngineIcon } from './EngineIcons';
import { HelpTip } from './HelpTip';
import { TranslatorInfoCard } from './TranslatorInfoCard';
import type { TranslatorEngineInfo } from '../../utils/translatorDetails';

export type SearchableSelectBadgeType =
  | 'dll'
  | 'free'
  | 'api'
  | 'offline'
  | 'dynamic'
  | 'ai'
  | 'neural'
  | 'default'
  | (string & {});

export interface SearchableSelectBadge {
  text: string;
  type?: SearchableSelectBadgeType;
  title?: string;
}

export interface SearchableSelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  badgeType?: SearchableSelectBadgeType;
  badges?: SearchableSelectBadge[];
  icon?: React.ReactNode;
  iconId?: string;
  keywords?: string[];
  disabled?: boolean;
  infoData?: TranslatorEngineInfo;
  readiness?: {
    status: 'ready' | 'needs_config' | 'needs_model' | 'disabled';
    dotColor: string;
    title?: string;
  };
}

export interface SearchableSelectGroup {
  label: string;
  icon?: React.ReactNode;
  iconId?: string;
  options: SearchableSelectOption[];
}

export interface SearchableSelectProps {
  value?: string;
  onChange?: (value: string) => void;
  isMulti?: boolean;
  selectedValues?: string[];
  onMultiChange?: (values: string[]) => void;
  groups?: SearchableSelectGroup[];
  options?: SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
  menuClassName?: string;
  id?: string;
  label?: string;
  hint?: string;
  helpTip?: string;
  variant?: 'default' | 'card-tile';
  hideSearch?: boolean;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  onChange,
  isMulti = false,
  selectedValues,
  onMultiChange,
  groups,
  options,
  placeholder = 'Wybierz pozycję...',
  searchPlaceholder = 'Szukaj silnika lub wpisz nazwę...',
  disabled = false,
  className = '',
  buttonClassName = '',
  menuClassName = '',
  id,
  label,
  hint,
  helpTip,
  variant = 'default',
  hideSearch = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [menuCoords, setMenuCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    placement: 'bottom' | 'top';
  }>({
    top: 0,
    left: 0,
    width: 0,
    maxHeight: 500,
    placement: 'bottom',
  });

  const [activeInfo, setActiveInfo] = useState<{
    info: TranslatorEngineInfo;
    anchorRect: DOMRect;
  } | null>(null);
  const infoHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isInfoCardHoveredRef = useRef<boolean>(false);

  const handleOpenInfo = useCallback((info: TranslatorEngineInfo, target: HTMLElement) => {
    if (infoHoverTimerRef.current) {
      clearTimeout(infoHoverTimerRef.current);
      infoHoverTimerRef.current = null;
    }
    const rect = target.getBoundingClientRect();
    setActiveInfo({ info, anchorRect: rect });
  }, []);

  const handleCloseInfo = useCallback(() => {
    if (infoHoverTimerRef.current) {
      clearTimeout(infoHoverTimerRef.current);
    }
    infoHoverTimerRef.current = setTimeout(() => {
      if (!isInfoCardHoveredRef.current) {
        setActiveInfo(null);
      }
    }, 180);
  }, []);

  const handleInfoCardMouseEnter = useCallback(() => {
    isInfoCardHoveredRef.current = true;
    if (infoHoverTimerRef.current) {
      clearTimeout(infoHoverTimerRef.current);
      infoHoverTimerRef.current = null;
    }
  }, []);

  const handleInfoCardMouseLeave = useCallback(() => {
    isInfoCardHoveredRef.current = false;
    handleCloseInfo();
  }, [handleCloseInfo]);

  // Close info card when dropdown is closed or component unmounts
  useEffect(() => {
    if (!isOpen) {
      setActiveInfo(null);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (infoHoverTimerRef.current) {
        clearTimeout(infoHoverTimerRef.current);
      }
    };
  }, []);

  const updateMenuPosition = useCallback(() => {
    if (!buttonRef.current) return;
    const btn = buttonRef.current;
    const rect = btn.getBoundingClientRect();

    // In modern Chromium / WebView2, getBoundingClientRect returns coordinates in visual pixels.
    // When elements are portalled into document.body, they inherit document.documentElement.style.zoom.
    // To position a fixed element inside the zoomed DOM tree accurately, visual coordinates
    // must be converted to the zoomed element's CSS pixels by dividing by zoom.
    const zoom =
      (btn && 'currentCSSZoom' in btn && typeof (btn as any).currentCSSZoom === 'number' && (btn as any).currentCSSZoom > 0
        ? (btn as any).currentCSSZoom
        : undefined) ||
      (typeof document !== 'undefined'
        ? parseFloat(document.documentElement.style.zoom || window.getComputedStyle(document.documentElement).zoom)
        : 1) ||
      1;

    const margin = 16 * zoom;
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;

    const estimatedHeight = hideSearch
      ? Math.min(450, ((groups?.flatMap((g) => g.options).length || options?.length || 5) * 44 + 20)) * zoom
      : 260 * zoom;

    // Minimum sensible height is ~240px; if space below is >= estimatedHeight or more than space above, open bottom
    const placement: 'bottom' | 'top' =
      spaceBelow < estimatedHeight && spaceAbove > spaceBelow ? 'top' : 'bottom';

    const availableSpace = placement === 'bottom' ? spaceBelow : spaceAbove;
    // Cap at 750px or 85% of window height so it never exceeds window, but is as tall as possible
    const visualMaxHeight = Math.max(
      220 * zoom,
      Math.min(availableSpace, Math.floor(window.innerHeight * 0.85), 750 * zoom)
    );

    const minVisualWidth = 320 * zoom;
    const visualWidth = Math.max(rect.width, minVisualWidth);

    let visualLeft = rect.left;
    const rightMargin = 12 * zoom;
    if (visualLeft + visualWidth > window.innerWidth - rightMargin) {
      visualLeft = Math.max(rightMargin, window.innerWidth - visualWidth - rightMargin);
    }

    const visualTop = placement === 'bottom' ? rect.bottom + 6 * zoom : rect.top - 6 * zoom;

    setMenuCoords({
      top: visualTop / zoom,
      left: visualLeft / zoom,
      width: visualWidth / zoom,
      maxHeight: visualMaxHeight / zoom,
      placement,
    });
  }, []);

  // Update position synchronously before paint on open, scroll, or resize
  useLayoutEffect(() => {
    if (isOpen) {
      updateMenuPosition();
      window.addEventListener('resize', updateMenuPosition);
      window.addEventListener('scroll', updateMenuPosition, true);
      return () => {
        window.removeEventListener('resize', updateMenuPosition);
        window.removeEventListener('scroll', updateMenuPosition, true);
      };
    }
  }, [isOpen, updateMenuPosition]);

  // Helper to test if an option value matches the currently selected value (with case/alias tolerance)
  const isValueMatch = useCallback(
    (optValue: string, targetValue?: string): boolean => {
      if (!targetValue) return false;
      if (optValue === targetValue) return true;
      const cleanOpt = optValue.toLowerCase().replace(/[^a-z0-9]/g, '');
      const cleanTarget = targetValue.toLowerCase().replace(/[^a-z0-9]/g, '');
      return cleanOpt.length > 0 && cleanOpt === cleanTarget;
    },
    []
  );

  // Flatten all options for lookups
  const allOptions = useMemo<SearchableSelectOption[]>(() => {
    if (groups && groups.length > 0) {
      return groups.flatMap((g) => g.options);
    }
    return options || [];
  }, [groups, options]);

  // Find currently selected option (Single mode)
  const selectedOption = useMemo<SearchableSelectOption | null>(() => {
    if (!value) return null;
    return allOptions.find((opt) => isValueMatch(opt.value, value)) || null;
  }, [allOptions, value, isValueMatch]);

  // Find all selected options (Multi mode)
  const selectedOptions = useMemo<SearchableSelectOption[]>(() => {
    if (!isMulti || !selectedValues) return [];
    return allOptions.filter((opt) => selectedValues.some((sv) => isValueMatch(opt.value, sv)));
  }, [allOptions, isMulti, selectedValues, isValueMatch]);

  // Filter groups/options based on search query
  const filteredGroups = useMemo<SearchableSelectGroup[]>(() => {
    const q = searchQuery.trim().toLowerCase();

    const matchesQuery = (opt: SearchableSelectOption): boolean => {
      if (!q) return true;
      if (opt.label.toLowerCase().includes(q)) return true;
      if (opt.value.toLowerCase().includes(q)) return true;
      if (opt.description?.toLowerCase().includes(q)) return true;
      if (opt.badge?.toLowerCase().includes(q)) return true;
      if (opt.badges?.some((b) => b.text.toLowerCase().includes(q))) return true;
      if (opt.keywords?.some((k) => k.toLowerCase().includes(q))) return true;
      return false;
    };

    if (groups && groups.length > 0) {
      return groups
        .map((g) => ({
          ...g,
          options: g.options.filter(matchesQuery),
        }))
        .filter((g) => g.options.length > 0);
    }

    if (options && options.length > 0) {
      const filtered = options.filter(matchesQuery);
      return filtered.length > 0
        ? [
            {
              label: '',
              options: filtered,
            },
          ]
        : [];
    }

    return [];
  }, [groups, options, searchQuery]);

  // Flat list of visible selectable options for keyboard navigation
  const visibleOptions = useMemo(() => {
    return filteredGroups.flatMap((g) => g.options.filter((o) => !o.disabled));
  }, [filteredGroups]);

  // Auto-focus search input (or menu if hideSearch) when opening, and scroll to active item
  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      const currentIdx = visibleOptions.findIndex((o) => isValueMatch(o.value, value));
      setHighlightedIndex(currentIdx >= 0 ? currentIdx : 0);
      const timer = setTimeout(() => {
        if (!hideSearch) {
          searchInputRef.current?.focus();
        } else {
          menuRef.current?.focus();
        }
        if (listRef.current) {
          const selectedEl = listRef.current.querySelector('[data-selected="true"]') as HTMLElement | null;
          if (selectedEl) {
            selectedEl.scrollIntoView({ block: 'nearest' });
          }
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen, hideSearch, value, visibleOptions]);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleToggle = () => {
    if (disabled) return;
    if (!isOpen) {
      updateMenuPosition();
      setIsOpen(true);
    } else {
      setIsOpen(false);
    }
  };

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        updateMenuPosition();
        setIsOpen(true);
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlightedIndex((prev) => (prev < visibleOptions.length - 1 ? prev + 1 : 0));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : visibleOptions.length - 1));
        break;
      case 'Enter':
        e.preventDefault();
        if (visibleOptions[highlightedIndex]) {
          const opt = visibleOptions[highlightedIndex];
          if (isMulti) {
            if (opt.disabled) return;
            const current = selectedValues || [];
            const isAlready = current.includes(opt.value);
            const updated = isAlready
              ? current.length > 1
                ? current.filter((v) => v !== opt.value)
                : current
              : [...current, opt.value];
            onMultiChange?.(updated);
          } else {
            onChange?.(opt.value);
            setIsOpen(false);
          }
        }
        break;
      case 'Escape':
        e.preventDefault();
        if (activeInfo) {
          setActiveInfo(null);
        } else {
          setIsOpen(false);
        }
        break;
    }
  };

  const getBadgeStyle = (type?: SearchableSelectOption['badgeType']) => {
    switch (type) {
      case 'dll':
        return 'select-badge-dll';
      case 'free':
        return 'select-badge-free';
      case 'api':
        return 'select-badge-api';
      case 'offline':
        return 'select-badge-offline';
      case 'dynamic':
        return 'select-badge-dynamic';
      case 'ai':
        return 'select-badge-ai';
      case 'neural':
        return 'select-badge-neural';
      default:
        return 'select-badge-default';
    }
  };

  return (
    <div className={`relative flex flex-col ${className}`} ref={containerRef}>
      {label && (
        <label htmlFor={id} className="form-label text-xs font-semibold mb-1.5 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <span>{label}</span>
            {helpTip && <HelpTip text={helpTip} side="bottom" align="left" />}
          </span>
        </label>
      )}

      {/* Trigger Button */}
      {variant === 'card-tile' ? (
        <button
          ref={buttonRef}
          id={id}
          type="button"
          disabled={disabled}
          onClick={handleToggle}
          onKeyDown={handleKeyDown}
          title={
            selectedOption
              ? `${selectedOption.label}${selectedOption.badge ? ` [${selectedOption.badge}]` : ''}${selectedOption.description ? `\n${selectedOption.description}` : ''}\n(Kliknij, aby otworzyć listę i wybrać innego dostawcę)`
              : placeholder
          }
          className={`group w-full flex items-center justify-between gap-3 px-3 py-2 min-h-[50px] rounded-lg border text-left transition-all select-none ${
            isOpen
              ? 'border-[var(--accent)]/70 ring-1 ring-[var(--accent)]/25 bg-[var(--accent)]/10 shadow-xs'
              : 'border-[var(--border)] hover:border-[var(--border-strong)] bg-[var(--control-bg)]/40 hover:bg-[var(--panel-hover)]/70 shadow-xs hover:border-[var(--accent)]/50'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} ${buttonClassName}`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {isMulti ? (
              <>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[var(--accent)] shadow-xs">
                  <Layers size={16} />
                </div>
                <div className="flex flex-col min-w-0 flex-1 leading-tight">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold text-[12.5px] text-[var(--fg-heading)] truncate">
                      Multi-Engine ({selectedValues?.length || 0} {selectedValues?.length === 1 ? 'silnik' : 'silniki'})
                    </span>
                    <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded border uppercase tracking-wider shrink-0 bg-[var(--accent)]/20 text-[var(--accent)] border-[var(--accent)]/35">
                      MULTI
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--fg-dim)] truncate block mt-0.5 opacity-90 leading-normal">
                    {selectedOptions.length > 0
                      ? selectedOptions.map((o) => o.label).join(', ')
                      : placeholder}
                  </span>
                </div>
              </>
            ) : selectedOption ? (
              <>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--bg)] border border-[var(--border)] shadow-xs">
                  {selectedOption.icon ? (
                    selectedOption.icon
                  ) : (
                    <EngineIcon id={selectedOption.iconId || selectedOption.value} size={16} />
                  )}
                </div>
                <div className="flex flex-col min-w-0 flex-1 leading-tight">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold text-[12.5px] text-[var(--fg-heading)] truncate">
                      {selectedOption.label}
                    </span>
                    {selectedOption.badges && selectedOption.badges.length > 0 ? (
                      <div className="flex items-center gap-1 shrink-0 flex-wrap">
                        {selectedOption.badges.map((b, bIdx) => (
                          <span
                            key={bIdx}
                            title={b.title}
                            className={`text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded border uppercase tracking-wider shrink-0 leading-none ${getBadgeStyle(
                              b.type
                            )}`}
                          >
                            {b.text}
                          </span>
                        ))}
                      </div>
                    ) : selectedOption.badge ? (
                      <span
                        className={`text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded border uppercase tracking-wider shrink-0 leading-none ${getBadgeStyle(
                          selectedOption.badgeType
                        )}`}
                      >
                        {selectedOption.badge}
                      </span>
                    ) : null}
                  </div>
                  {selectedOption.description && (
                    <span className="text-[11px] text-[var(--fg-dim)] truncate block mt-0.5 opacity-90 leading-normal">
                      {selectedOption.description}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <span className="text-xs text-[var(--fg-dim)]">{placeholder}</span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 pl-1">
            {selectedOption?.infoData && (
              <span
                role="button"
                tabIndex={0}
                aria-label={`Informacje o ${selectedOption.label}`}
                onMouseEnter={(e) => handleOpenInfo(selectedOption.infoData!, e.currentTarget)}
                onMouseLeave={handleCloseInfo}
                onFocus={(e) => handleOpenInfo(selectedOption.infoData!, e.currentTarget)}
                onBlur={handleCloseInfo}
                onMouseDown={(e) => {
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (activeInfo?.info.id === selectedOption.infoData?.id) {
                    setActiveInfo(null);
                  } else {
                    handleOpenInfo(selectedOption.infoData!, e.currentTarget);
                  }
                }}
                className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--fg-dim)] hover:text-[var(--accent)] hover:bg-[var(--accent)]/15 border border-transparent hover:border-[var(--accent)]/30 transition-all cursor-help shrink-0"
                title=""
              >
                <Info size={14} className="shrink-0" />
              </span>
            )}
            <span className="text-[10.5px] font-semibold text-[var(--accent)] flex items-center gap-1 bg-[var(--accent)]/15 px-2 py-0.5 rounded border border-[var(--accent)]/30 group-hover:bg-[var(--accent)] group-hover:text-white transition-all">
              <span>Zmień</span>
              <ChevronDown
                size={12}
                className={`transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
              />
            </span>
            <div className="w-3.5 h-3.5 rounded-full border border-[var(--accent)] bg-[var(--accent)] text-white shadow-xs flex items-center justify-center shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-white" />
            </div>
          </div>
        </button>
      ) : (
        <button
          ref={buttonRef}
          id={id}
          type="button"
          disabled={disabled}
          onClick={handleToggle}
          onKeyDown={handleKeyDown}
          title={
            selectedOption
              ? `${selectedOption.label}${selectedOption.badge ? ` [${selectedOption.badge}]` : ''}${selectedOption.description ? ` - ${selectedOption.description}` : ''}`
              : placeholder
          }
          className={`group w-full flex items-center justify-between gap-2.5 px-3 py-2 min-h-[42px] rounded-lg border text-left transition-all select-none ${
            isOpen
              ? 'border-[var(--accent)]/70 ring-1 ring-[var(--accent)]/25 bg-[var(--control-bg)]/80 text-[var(--fg-heading)] shadow-xs'
              : 'border-[var(--border)] hover:border-[var(--border-strong)] bg-[var(--control-bg)]/40 hover:bg-[var(--panel-hover)]/70 text-[var(--fg)]'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} ${buttonClassName}`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {isMulti ? (
              <>
                <div className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[var(--accent)] shadow-xs overflow-hidden">
                  <Layers size={14} />
                </div>
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-[13px] font-semibold text-[var(--fg-heading)] truncate">
                    Multi ({selectedValues?.length || 0})
                  </span>
                  <span className="text-xs text-[var(--fg-dim)] truncate">
                    {selectedOptions.length > 0 ? selectedOptions.map((o) => o.label).join(', ') : placeholder}
                  </span>
                </div>
              </>
            ) : selectedOption ? (
              <>
                <div className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 bg-[var(--bg)] border border-[var(--border)] shadow-xs overflow-hidden">
                  {selectedOption.icon ? (
                    selectedOption.icon
                  ) : (
                    <EngineIcon id={selectedOption.iconId || selectedOption.value} size={15} />
                  )}
                </div>
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-[13px] font-semibold text-[var(--fg-heading)] truncate">
                    {selectedOption.label}
                  </span>
                  {selectedOption.badges && selectedOption.badges.length > 0 ? (
                    <div className="flex items-center gap-1 shrink-0 flex-wrap">
                      {selectedOption.badges.map((b, bIdx) => (
                        <span
                          key={bIdx}
                          title={b.title}
                          className={`text-[9.5px] px-2 py-0.5 rounded font-mono font-bold tracking-wider shrink-0 uppercase ${getBadgeStyle(
                            b.type
                          )}`}
                        >
                          {b.text}
                        </span>
                      ))}
                    </div>
                  ) : selectedOption.badge ? (
                    <span
                      className={`text-[9.5px] px-2 py-0.5 rounded font-mono font-bold tracking-wider shrink-0 uppercase ${getBadgeStyle(
                        selectedOption.badgeType
                      )}`}
                    >
                      {selectedOption.badge}
                    </span>
                  ) : null}
                </div>
              </>
            ) : (
              <span className="text-xs text-[var(--fg-dim)]">{placeholder}</span>
            )}
          </div>

          <ChevronDown
            size={15}
            className={`text-[var(--fg-dim)] transition-transform duration-200 shrink-0 group-hover:text-[var(--fg)] ${
              isOpen ? 'rotate-180 text-[var(--accent)]' : ''
            }`}
          />
        </button>
      )}

      {hint && <span className="form-hint mt-1 text-[11px] text-[var(--fg-dim)]">{hint}</span>}

      {/* Floating Dropdown Menu via React Portal directly into document.body (Never clipped by card overflow) */}
      {isOpen &&
        menuCoords.width > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            tabIndex={-1}
            onKeyDown={handleKeyDown}
            data-theme={document.documentElement.getAttribute('data-theme') || undefined}
            className={`fixed z-[99999] bg-[var(--menu-bg)] border border-[var(--border-strong)] rounded-xl overflow-hidden flex flex-col text-[var(--fg)] shadow-2xl backdrop-blur-md outline-none ${menuClassName}`}
            style={{
              top: `${menuCoords.top}px`,
              left: `${menuCoords.left}px`,
              width: `${menuCoords.width}px`,
              transform: menuCoords.placement === 'top' ? 'translateY(-100%)' : 'none',
              maxHeight: `${menuCoords.maxHeight}px`,
              boxShadow: 'var(--shadow-lg)',
            }}
          >
            {/* Live Search Input Bar */}
            {!hideSearch && (
              <div className="p-2.5 border-b border-[var(--border)] bg-[var(--menu-bg)] shrink-0">
                <div className="relative flex items-center">
                  <Search size={15} className="absolute left-3 text-[var(--fg-dim)] pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setHighlightedIndex(0);
                    }}
                    onKeyDown={handleKeyDown}
                    placeholder={searchPlaceholder}
                    className="w-full h-9 bg-[var(--control-bg)] border border-[var(--border)] rounded-lg pl-9 pr-9 text-xs text-[var(--fg-heading)] placeholder:text-[var(--fg-dim)]/70 focus:outline-none focus:border-[var(--accent)]/70 focus:ring-1 focus:ring-[var(--accent)]/20 transition-all"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 text-[var(--fg-dim)] hover:text-[var(--fg-heading)] p-1 rounded-md hover:bg-[var(--panel-hover)] cursor-pointer transition-colors"
                      title="Wyczyść wyszukiwanie"
                    >
                      <X size={13} />
                    </button>
                  ) : (
                    <span className="absolute right-3 text-[10px] font-mono text-[var(--fg-dim)]/50 pointer-events-none hidden sm:inline">
                      ESC
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Options List - Dynamic Full Height to display maximum visible items */}
            <div
              ref={listRef}
              className="searchable-select-menu-list flex-1 min-h-0 overflow-y-auto p-1.5 flex flex-col gap-0.5 bg-[var(--menu-bg)]"
            >
              {filteredGroups.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--fg-dim)] flex flex-col items-center justify-center gap-2">
                  <Search size={22} className="opacity-30" />
                  <span>Brak pozycji pasujących do &ldquo;{searchQuery}&rdquo;</span>
                </div>
              ) : (
                filteredGroups.map((group, groupIdx) => (
                  <div
                    key={groupIdx}
                    className={`flex flex-col ${
                      groupIdx > 0 ? 'mt-3 pt-2.5 border-t border-[var(--border)]/70' : ''
                    }`}
                  >
                    {group.label && (
                      <div className="px-2.5 pt-2 pb-1.5 flex items-center justify-between select-none">
                        <span className="flex items-center gap-2">
                          {(group.icon || group.iconId) && (
                            <span className="text-[var(--accent)] shrink-0">
                              {group.icon ?? (group.iconId ? <EngineIcon id={group.iconId} size={14} /> : null)}
                            </span>
                          )}
                          <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--fg-heading)]">
                            {group.label}
                          </span>
                        </span>
                        <span className="text-[9.5px] px-2 py-0.5 rounded-full font-mono font-medium bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)]">
                          {group.options.length}
                        </span>
                      </div>
                    )}

                    <div className="flex flex-col gap-0.5">
                      {group.options.map((option) => {
                        const isSelected = isMulti
                          ? Boolean(selectedValues?.some((sv) => isValueMatch(option.value, sv)))
                          : isValueMatch(option.value, value);
                        const flatIdx = visibleOptions.findIndex((o) => o.value === option.value);
                        const isHighlighted = flatIdx === highlightedIndex;

                        return (
                          <button
                            key={option.value}
                            type="button"
                            disabled={option.disabled}
                            data-selected={isSelected}
                            title={`${option.label}${option.badge ? ` [${option.badge}]` : ''}${option.description ? `\n${option.description}` : ''}`}
                            onClick={() => {
                              if (isMulti) {
                                if (option.disabled) return;
                                const current = selectedValues || [];
                                const isAlready = current.includes(option.value);
                                const updated = isAlready
                                  ? current.length > 1
                                    ? current.filter((v) => v !== option.value)
                                    : current
                                  : [...current, option.value];
                                onMultiChange?.(updated);
                              } else {
                                onChange?.(option.value);
                                setIsOpen(false);
                              }
                            }}
                            className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg text-left transition-all ${
                              isSelected
                                ? 'bg-[var(--accent)]/15 text-[var(--fg-heading)] border border-[var(--accent)]/50 shadow-xs'
                                : isHighlighted
                                ? 'bg-[var(--panel-hover)] text-[var(--fg-heading)] border border-transparent'
                                : 'hover:bg-[var(--panel-hover)] text-[var(--fg)] border border-transparent'
                            } ${option.disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
                          >
                            {/* Left: Icon + Text (Name & Description) */}
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <div
                                className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 border transition-colors shadow-xs ${
                                  isSelected
                                    ? 'bg-[var(--accent)]/20 border-[var(--accent)]/40 text-[var(--accent)]'
                                    : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-heading)]'
                                }`}
                              >
                                {option.icon ? (
                                  option.icon
                                ) : (
                                  <EngineIcon id={option.iconId || option.value} size={14} />
                                )}
                              </div>

                              <div className="flex flex-col min-w-0 flex-1 justify-center leading-snug">
                                <span className="text-xs font-semibold tracking-tight truncate leading-tight text-[var(--fg-heading)]">
                                  {option.label}
                                </span>
                                {option.description && (
                                  <span
                                    className={`text-[10.5px] truncate mt-0.5 leading-tight ${
                                      isSelected
                                        ? 'text-[var(--fg)] opacity-90'
                                        : 'text-[var(--fg-dim)]'
                                    }`}
                                  >
                                    {option.description}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Right: Info Icon + Badge + Selection Indicator */}
                            <div className="flex items-center gap-1.5 shrink-0 pl-1">
                              {option.infoData && (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  aria-label={`Informacje o ${option.label}`}
                                  onMouseEnter={(e) => handleOpenInfo(option.infoData!, e.currentTarget)}
                                  onMouseLeave={handleCloseInfo}
                                  onFocus={(e) => handleOpenInfo(option.infoData!, e.currentTarget)}
                                  onBlur={handleCloseInfo}
                                  onMouseDown={(e) => {
                                    e.stopPropagation();
                                  }}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (activeInfo?.info.id === option.infoData?.id) {
                                      setActiveInfo(null);
                                    } else {
                                      handleOpenInfo(option.infoData!, e.currentTarget);
                                    }
                                  }}
                                  className="w-5 h-5 rounded-full flex items-center justify-center text-[var(--fg-dim)] hover:text-[var(--accent)] hover:bg-[var(--accent)]/20 border border-transparent hover:border-[var(--accent)]/30 transition-all cursor-help shrink-0"
                                  title=""
                                >
                                  <Info size={13.5} className="shrink-0" />
                                </span>
                              )}

                              {option.badges && option.badges.length > 0 ? (
                                <div className="flex items-center gap-1 shrink-0">
                                  {option.badges.map((b, bIdx) => (
                                    <span
                                      key={bIdx}
                                      title={b.title}
                                      className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-bold tracking-wider uppercase border leading-none shrink-0 ${getBadgeStyle(
                                        b.type
                                      )}`}
                                    >
                                      {b.text}
                                    </span>
                                  ))}
                                </div>
                              ) : option.badge ? (
                                <span
                                  className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-bold tracking-wider uppercase border leading-none shrink-0 ${getBadgeStyle(
                                    option.badgeType
                                  )}`}
                                >
                                  {option.badge}
                                </span>
                              ) : null}

                              <div className="w-4 h-4 flex items-center justify-center shrink-0">
                                {isSelected && (
                                  <Check size={14} strokeWidth={2.5} className="text-[var(--accent)]" />
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Multi-Engine Selection Footer Bar */}
            {isMulti && (
              <div className="p-2 border-t border-[var(--border)] bg-[var(--menu-bg)] flex items-center justify-between text-xs shrink-0 select-none">
                <span className="text-[11px] text-[var(--fg-dim)]">
                  Aktywne silniki: <strong className="text-[var(--fg-heading)]">{selectedValues?.length || 0}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="px-3 py-1 rounded-md bg-[var(--accent)] text-white text-[11px] font-semibold hover:opacity-90 transition-all cursor-pointer shadow-xs"
                >
                  Zatwierdź
                </button>
              </div>
            )}
          </div>,
          document.body
        )}

      {/* Floating Rich Translator Info Card */}
      {activeInfo && (
        <TranslatorInfoCard
          info={activeInfo.info}
          anchorRect={activeInfo.anchorRect}
          menuRect={menuRef.current ? menuRef.current.getBoundingClientRect() : null}
          isOpen={Boolean(activeInfo)}
          onMouseEnter={handleInfoCardMouseEnter}
          onMouseLeave={handleInfoCardMouseLeave}
        />
      )}
    </div>
  );
};
