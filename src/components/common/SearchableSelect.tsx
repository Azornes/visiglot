import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, ChevronDown, Check } from 'lucide-react';
import { EngineIcon } from './EngineIcons';

export interface SearchableSelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  badgeType?: 'dll' | 'free' | 'api' | 'offline' | 'dynamic' | 'default';
  icon?: React.ReactNode;
  iconId?: string;
  keywords?: string[];
  disabled?: boolean;
}

export interface SearchableSelectGroup {
  label: string;
  icon?: React.ReactNode;
  options: SearchableSelectOption[];
}

export interface SearchableSelectProps {
  value: string;
  onChange: (value: string) => void;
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
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  onChange,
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

    // Minimum sensible height is ~240px; if space below is >= 260px or more than space above, open bottom
    const placement: 'bottom' | 'top' =
      spaceBelow < 260 * zoom && spaceAbove > spaceBelow ? 'top' : 'bottom';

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

  // Flatten all options for lookups
  const allOptions = useMemo<SearchableSelectOption[]>(() => {
    if (groups && groups.length > 0) {
      return groups.flatMap((g) => g.options);
    }
    return options || [];
  }, [groups, options]);

  // Find currently selected option
  const selectedOption = useMemo<SearchableSelectOption | null>(() => {
    return allOptions.find((opt) => opt.value === value) || null;
  }, [allOptions, value]);

  // Filter groups/options based on search query
  const filteredGroups = useMemo<SearchableSelectGroup[]>(() => {
    const q = searchQuery.trim().toLowerCase();

    const matchesQuery = (opt: SearchableSelectOption): boolean => {
      if (!q) return true;
      if (opt.label.toLowerCase().includes(q)) return true;
      if (opt.value.toLowerCase().includes(q)) return true;
      if (opt.description?.toLowerCase().includes(q)) return true;
      if (opt.badge?.toLowerCase().includes(q)) return true;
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

  // Auto-focus search input when opening
  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setHighlightedIndex(0);
      const timer = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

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
          onChange(visibleOptions[highlightedIndex].value);
          setIsOpen(false);
        }
        break;
      case 'Escape':
        e.preventDefault();
        setIsOpen(false);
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
      default:
        return 'select-badge-default';
    }
  };

  return (
    <div className={`relative flex flex-col ${className}`} ref={containerRef}>
      {label && (
        <label htmlFor={id} className="form-label text-xs font-semibold mb-1.5 flex items-center justify-between">
          <span>{label}</span>
        </label>
      )}

      {/* Trigger Button */}
      <button
        ref={buttonRef}
        id={id}
        type="button"
        disabled={disabled}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg border text-left transition-all ${
          isOpen
            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/20 bg-[var(--control-bg)] text-[var(--fg)]'
            : 'border-[var(--border)] hover:border-[var(--accent)]/50 bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)]'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} ${buttonClassName}`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {selectedOption ? (
            <>
              <div className="w-6 h-6 rounded-md bg-[var(--panel)] flex items-center justify-center shrink-0 border border-[var(--border)]">
                {selectedOption.icon ? (
                  selectedOption.icon
                ) : (
                  <EngineIcon id={selectedOption.iconId || selectedOption.value} size={15} />
                )}
              </div>
              <div className="flex flex-col min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-[var(--fg)] truncate">
                    {selectedOption.label}
                  </span>
                  {selectedOption.badge && (
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded border font-semibold shrink-0 uppercase tracking-wider ${getBadgeStyle(
                        selectedOption.badgeType
                      )}`}
                    >
                      {selectedOption.badge}
                    </span>
                  )}
                </div>
              </div>
            </>
          ) : (
            <span className="text-xs text-[var(--fg-dim)]">{placeholder}</span>
          )}
        </div>

        <ChevronDown
          size={14}
          className={`text-[var(--fg-dim)] transition-transform duration-200 shrink-0 ${
            isOpen ? 'rotate-180 text-[var(--accent)]' : ''
          }`}
        />
      </button>

      {hint && <span className="form-hint mt-1 text-[11px] text-[var(--fg-dim)]">{hint}</span>}

      {/* Floating Dropdown Menu via React Portal directly into document.body (Never clipped by card overflow) */}
      {isOpen &&
        menuCoords.width > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            data-theme={document.documentElement.getAttribute('data-theme') || undefined}
            className={`fixed z-[99999] bg-[var(--menu-bg)] border border-[var(--border-strong)] rounded-xl overflow-hidden flex flex-col text-[var(--fg)] shadow-2xl ${menuClassName}`}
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
            <div className="p-2 border-b border-[var(--border)] bg-[var(--panel)] shrink-0">
              <div className="relative flex items-center">
                <Search size={14} className="absolute left-2.5 text-[var(--fg-dim)] pointer-events-none" />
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
                  className="w-full bg-[var(--control-bg)] border border-[var(--border)] rounded-lg pl-8 pr-7 py-1.5 text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)] focus:outline-none focus:border-[var(--accent)] transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-0.5 rounded cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            {/* Options List - Dynamic Full Height to display maximum visible items */}
            <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto p-1.5 flex flex-col gap-0.5 bg-[var(--menu-bg)]">
              {filteredGroups.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--fg-dim)] flex flex-col items-center justify-center gap-1.5">
                  <Search size={20} className="opacity-30" />
                  <span>Brak silników pasujących do &ldquo;{searchQuery}&rdquo;</span>
                </div>
              ) : (
                filteredGroups.map((group, groupIdx) => (
                  <div key={groupIdx} className="flex flex-col">
                    {group.label && (
                      <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--fg-dim)] bg-[var(--panel-hover)] flex items-center justify-between border-y border-[var(--border)] my-1 first:mt-0">
                        <span className="flex items-center gap-1.5">
                          {group.icon}
                          {group.label}
                        </span>
                        <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)] font-mono">
                          {group.options.length}
                        </span>
                      </div>
                    )}

                    {group.options.map((option) => {
                      const isSelected = option.value === value;
                      const flatIdx = visibleOptions.findIndex((o) => o.value === option.value);
                      const isHighlighted = flatIdx === highlightedIndex;

                      return (
                        <button
                          key={option.value}
                          type="button"
                          disabled={option.disabled}
                          onClick={() => {
                            onChange(option.value);
                            setIsOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg text-left transition-all ${
                            isSelected
                              ? 'bg-[var(--accent)]/15 text-[var(--fg-heading)] border border-[var(--accent)]/50 font-medium'
                              : isHighlighted
                              ? 'bg-[var(--panel-hover)] text-[var(--fg-heading)]'
                              : 'hover:bg-[var(--panel-hover)] text-[var(--fg)]'
                          } ${option.disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-6 h-6 rounded-md bg-[var(--panel)] flex items-center justify-center shrink-0 border border-[var(--border)]">
                              {option.icon ? (
                                option.icon
                              ) : (
                                <EngineIcon id={option.iconId || option.value} size={15} />
                              )}
                            </div>
                            <div className="flex flex-col min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className={`text-xs font-medium truncate ${isSelected ? 'text-[var(--accent)] font-semibold' : 'text-[var(--fg-heading)]'}`}>
                                  {option.label}
                                </span>
                                {option.badge && (
                                  <span
                                    className={`text-[9.5px] px-1.5 py-0.2 rounded border font-semibold shrink-0 uppercase tracking-wider ${getBadgeStyle(
                                      option.badgeType
                                    )}`}
                                  >
                                    {option.badge}
                                  </span>
                                )}
                              </div>
                              {option.description && (
                                <span className="text-[10.5px] text-[var(--fg-dim)] truncate mt-0.5">
                                  {option.description}
                                </span>
                              )}
                            </div>
                          </div>

                          {isSelected && (
                            <Check size={14} className="text-[var(--accent)] shrink-0 mr-1" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
