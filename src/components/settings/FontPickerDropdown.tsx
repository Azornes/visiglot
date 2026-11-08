import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface FontOption {
  label: string;
  value: string;
}

interface FontPickerDropdownProps {
  value: string;
  onChange: (val: string) => void;
  systemFonts?: string[];
  topOptions?: FontOption[];
  ariaLabel?: string;
}

export const FontPickerDropdown: React.FC<FontPickerDropdownProps> = ({
  value,
  onChange,
  systemFonts = [],
  topOptions = [{ label: 'System', value: 'system' }],
  ariaLabel = 'Wybierz czcionkę',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [coords, setCoords] = useState<{
    top: number;
    right: number;
    openUpwards: boolean;
    maxHeight: number;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUp = spaceBelow < 300 && spaceAbove > spaceBelow;

    setCoords({
      top: openUp ? rect.top - 6 : rect.bottom + 6,
      right: Math.max(12, window.innerWidth - rect.right),
      openUpwards: openUp,
      maxHeight: Math.max(160, Math.min(380, (openUp ? spaceAbove : spaceBelow) - 16)),
    });
  }, []);

  const handleToggle = () => {
    if (!isOpen) {
      updatePosition();
      setIsOpen(true);
    } else {
      setIsOpen(false);
      setSearch('');
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleScrollOrResize = (e: Event) => {
      // If scroll happens inside the dropdown itself, don't close
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      setIsOpen(false);
      setSearch('');
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current && !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setIsOpen(false);
        setSearch('');
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setSearch('');
      }
    };

    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Current display label
  const currentLabel = useMemo(() => {
    const matchedTop = topOptions.find((o) => o.value === value);
    if (matchedTop) return matchedTop.label;
    if (value && value !== 'system') return value;
    return topOptions[0]?.label || 'System';
  }, [value, topOptions]);

  // Filtered system fonts
  const filteredFonts = useMemo(() => {
    if (!search.trim()) return systemFonts;
    const q = search.toLowerCase();
    return systemFonts.filter((f) => f.toLowerCase().includes(q));
  }, [systemFonts, search]);

  return (
    <div ref={containerRef} className="relative inline-block text-left">
      {/* Trigger Button - ChatGPT Style with generous width so text is not cut off */}
      <button
        type="button"
        onClick={handleToggle}
        className="flex items-center justify-between gap-2 py-1.5 px-3 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] hover:border-[var(--border-strong)] text-[var(--fg)] outline-none cursor-pointer transition-all shadow-2xs hover:bg-[var(--panel-hover)] text-xs font-medium min-w-[120px] max-w-[340px]"
        title={ariaLabel}
        aria-haspopup="true"
        aria-expanded={isOpen}
      >
        <span className="truncate max-w-[300px]">{currentLabel}</span>
        <ChevronDown
          size={13}
          className={`text-[var(--fg-dim)] transition-transform duration-150 shrink-0 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Floating Dropdown Menu via React Portal - never clipped by cards or overflow */}
      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            className={`fixed ${
              coords.openUpwards ? '-translate-y-full' : ''
            } z-[99999] min-w-[280px] max-w-[360px] bg-[var(--topbar-bg)] border border-[var(--border)] rounded-xl shadow-2xl p-1.5 animate-in fade-in zoom-in-95 duration-100 flex flex-col`}
            style={{
              top: coords.top,
              right: coords.right,
              maxHeight: coords.maxHeight,
              boxShadow: '0 16px 40px rgba(0,0,0,0.55), 0 4px 14px rgba(0,0,0,0.3)',
            }}
          >
            {/* Top Options (e.g. System, Taka sama jak interfejsu) */}
            <div className="flex flex-col gap-0.5 shrink-0">
              {topOptions.map((opt) => {
                const isSelected = value === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setIsOpen(false);
                      setSearch('');
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left ${
                      isSelected
                        ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-semibold'
                        : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isSelected && (
                      <Check size={14} className="text-[var(--accent)] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            {systemFonts.length > 0 && (
              <>
                {/* Divider */}
                <div className="my-1 border-t border-[var(--border)]/40 shrink-0" />

                {/* Optional Search if long list */}
                {systemFonts.length > 15 && (
                  <div className="px-1.5 pb-1 shrink-0">
                    <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--bg)] border border-[var(--border)] text-[var(--fg)] text-xs">
                      <Search size={12} className="text-[var(--fg-dim)] shrink-0" />
                      <input
                        type="text"
                        placeholder="Szukaj czcionki..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="w-full bg-transparent border-none outline-none text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)]"
                        autoFocus
                      />
                    </div>
                  </div>
                )}

                {/* Scrollable System Fonts List */}
                <div className="flex-1 overflow-y-auto min-h-0 flex flex-col gap-0.5 pr-0.5 custom-scrollbar">
                  {filteredFonts.length === 0 ? (
                    <div className="px-2.5 py-2 text-xs text-[var(--fg-dim)] text-center">
                      Brak wyników
                    </div>
                  ) : (
                    filteredFonts.map((font) => {
                      const isSelected = value === font;
                      return (
                        <button
                          key={font}
                          type="button"
                          onClick={() => {
                            onChange(font);
                            setIsOpen(false);
                            setSearch('');
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer text-left shrink-0 ${
                            isSelected
                              ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-semibold'
                              : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                          }`}
                          style={{ fontFamily: `"${font}", sans-serif` }}
                        >
                          <span className="truncate">{font}</span>
                          {isSelected && (
                            <Check size={14} className="text-[var(--accent)] shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};

export interface FontStyleOption {
  label: string;
  value: string;
  weight?: number;
  style?: string;
}

interface FontStylePickerDropdownProps {
  value: string;
  onChange: (val: string) => void;
  options: FontStyleOption[];
  fontFamily?: string;
  ariaLabel?: string;
}

export const FontStylePickerDropdown: React.FC<FontStylePickerDropdownProps> = ({
  value,
  onChange,
  options,
  fontFamily,
  ariaLabel = 'Wybierz styl czcionki',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    right: number;
    openUpwards: boolean;
    maxHeight: number;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;

    setCoords({
      top: openUp ? rect.top - 6 : rect.bottom + 6,
      right: Math.max(12, window.innerWidth - rect.right),
      openUpwards: openUp,
      maxHeight: Math.max(120, Math.min(300, (openUp ? spaceAbove : spaceBelow) - 16)),
    });
  }, []);

  const handleToggle = () => {
    if (!isOpen) {
      updatePosition();
      setIsOpen(true);
    } else {
      setIsOpen(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleScrollOrResize = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      setIsOpen(false);
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current && !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const currentOption =
    options.find(
      (o) =>
        o.value.toLowerCase() === value.toLowerCase() ||
        o.label.toLowerCase() === value.toLowerCase()
    ) || options[0];

  const effectiveFontFamily =
    fontFamily && fontFamily !== 'system' ? `"${fontFamily}", sans-serif` : undefined;

  return (
    <div ref={containerRef} className="relative inline-block text-left">
      <button
        type="button"
        onClick={handleToggle}
        className="flex items-center justify-between gap-2 py-1.5 px-3 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] hover:border-[var(--border-strong)] text-[var(--fg)] outline-none cursor-pointer transition-all shadow-2xs hover:bg-[var(--panel-hover)] text-xs font-medium min-w-[95px]"
        style={{
          fontFamily: effectiveFontFamily,
          fontWeight: currentOption?.weight,
          fontStyle: currentOption?.style as any,
        }}
        title={ariaLabel}
        aria-haspopup="true"
        aria-expanded={isOpen}
      >
        <span className="truncate">{currentOption?.label || value || 'Regular'}</span>
        <ChevronDown
          size={13}
          className={`text-[var(--fg-dim)] transition-transform duration-150 shrink-0 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            className={`fixed ${
              coords.openUpwards ? '-translate-y-full' : ''
            } z-[99999] min-w-[130px] max-w-[220px] bg-[var(--topbar-bg)] border border-[var(--border)] rounded-xl shadow-2xl p-1.5 animate-in fade-in zoom-in-95 duration-100 flex flex-col gap-0.5 overflow-y-auto custom-scrollbar`}
            style={{
              top: coords.top,
              right: coords.right,
              maxHeight: coords.maxHeight,
              boxShadow: '0 16px 40px rgba(0,0,0,0.55), 0 4px 14px rgba(0,0,0,0.3)',
            }}
          >
            {options.map((opt) => {
              const isSelected =
                currentOption?.value.toLowerCase() === opt.value.toLowerCase() ||
                currentOption?.label.toLowerCase() === opt.label.toLowerCase();
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setIsOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left shrink-0 ${
                    isSelected
                      ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-semibold'
                      : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                  }`}
                  style={{
                    fontFamily: effectiveFontFamily,
                    fontWeight: opt.weight,
                    fontStyle: opt.style as any,
                  }}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && (
                    <Check size={14} className="text-[var(--accent)] shrink-0" />
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
};
