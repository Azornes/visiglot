import React, { useState, useRef, useEffect } from 'react';
import { Check, ChevronDown, Palette } from 'lucide-react';

export interface ColorPresetOption {
  label: string;
  value: string;
}

interface ColorPresetDropdownProps {
  value: string;
  onChange: (val: string) => void;
  presets: ColorPresetOption[];
  onCustomClick?: (initialColor?: string) => void;
  customOptionLabel?: string;
  ariaLabel?: string;
  title?: string;
}

export const ColorPresetDropdown: React.FC<ColorPresetDropdownProps> = ({
  value,
  onChange,
  presets,
  onCustomClick,
  customOptionLabel,
  ariaLabel = 'Wybierz kolor',
  title,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [openUpwards, setOpenUpwards] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Dynamic flip: open upwards if near bottom of screen
  useEffect(() => {
    if (!isOpen || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    if (spaceBelow < 320 && spaceAbove > spaceBelow) {
      setOpenUpwards(true);
    } else {
      setOpenUpwards(false);
    }
  }, [isOpen]);

  // Close menu on outside click or Escape
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const matchedPreset = presets.find(
    (p) => p.value.toLowerCase() === value.toLowerCase()
  );

  const displayLabel = matchedPreset
    ? matchedPreset.label
    : customOptionLabel || 'Własny';

  return (
    <div
      ref={containerRef}
      className={`relative inline-block text-left ${isOpen ? 'z-[100]' : ''}`}
    >
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex items-center gap-2 py-1.5 px-3 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] hover:border-[var(--border-strong)] text-[var(--fg)] outline-none cursor-pointer transition-all shadow-2xs hover:bg-[var(--panel-hover)] text-xs"
        title={title || ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        {/* Round Color Circle Dot */}
        <span
          onClick={(e) => {
            if (onCustomClick) {
              e.stopPropagation();
              onCustomClick(value);
            }
          }}
          title="Kliknij, aby otworzyć paletę kolorów"
          className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/25 dark:border-white/25 shadow-xs transition-transform hover:scale-125 cursor-pointer"
          style={{ backgroundColor: value }}
        />

        <span className="text-xs font-medium max-w-[170px] truncate">
          {displayLabel}
        </span>

        <ChevronDown
          size={13}
          className={`text-[var(--fg-dim)] transition-transform duration-150 shrink-0 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Floating Dropdown Menu */}
      {isOpen && (
        <div
          className={`absolute right-0 ${
            openUpwards ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          } z-[100] min-w-[230px] max-h-[380px] overflow-y-auto bg-[var(--topbar-bg)] border border-[var(--border)] rounded-xl shadow-2xl p-1.5 animate-in fade-in zoom-in-95 duration-100 flex flex-col gap-0.5 custom-scrollbar`}
          style={{
            boxShadow: '0 14px 34px rgba(0,0,0,0.45), 0 3px 8px rgba(0,0,0,0.25)',
          }}
          role="listbox"
        >
          {presets.map((preset) => {
            const isSelected = preset.value.toLowerCase() === value.toLowerCase();
            return (
              <button
                key={preset.value}
                type="button"
                onClick={() => {
                  onChange(preset.value);
                  setIsOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left ${
                  isSelected
                    ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-semibold'
                    : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                }`}
                role="option"
                aria-selected={isSelected}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {/* Round Color Circle Dot on Left */}
                  <span
                    onClick={(e) => {
                      if (onCustomClick) {
                        e.stopPropagation();
                        onChange(preset.value);
                        setIsOpen(false);
                        onCustomClick(preset.value);
                      }
                    }}
                    title="Kliknij, aby otworzyć paletę kolorów dla tego koloru"
                    className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/25 dark:border-white/25 shadow-xs transition-transform hover:scale-125 cursor-pointer"
                    style={{ backgroundColor: preset.value }}
                  />
                  <span className="truncate">{preset.label}</span>
                </div>
                {isSelected && (
                  <Check size={14} className="text-[var(--accent)] shrink-0" />
                )}
              </button>
            );
          })}

          {/* If current value is not in preset list, display it as an active custom item */}
          {!matchedPreset && (
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--accent)]/15 text-[var(--accent)] font-semibold cursor-pointer text-left"
              role="option"
              aria-selected={true}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  onClick={(e) => {
                    if (onCustomClick) {
                      e.stopPropagation();
                      setIsOpen(false);
                      onCustomClick(value);
                    }
                  }}
                  title="Kliknij, aby otworzyć paletę kolorów"
                  className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/25 dark:border-white/25 shadow-xs transition-transform hover:scale-125 cursor-pointer"
                  style={{ backgroundColor: value }}
                />
                <span className="truncate">{displayLabel}</span>
              </div>
              <Check size={14} className="text-[var(--accent)] shrink-0" />
            </button>
          )}

          {/* Divider */}
          <div className="my-1 border-t border-[var(--border)]" />

          {/* Custom color picker action */}
          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              onCustomClick?.(value);
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors cursor-pointer text-left"
          >
            <Palette size={14} className="text-[var(--fg-dim)] shrink-0" />
            <span>Wybierz z palety...</span>
          </button>
        </div>
      )}
    </div>
  );
};
