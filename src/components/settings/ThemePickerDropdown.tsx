import React, { useState, useRef, useEffect } from 'react';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import { THEME_PRESETS, getPresetPalette, type ThemePresetId } from '../../utils/themeEngine';

interface ThemePickerDropdownProps {
  currentPresetId: ThemePresetId;
  onSelectPreset: (presetId: ThemePresetId) => void;
  currentMode?: 'dark' | 'light';
}

export const ThemePickerDropdown: React.FC<ThemePickerDropdownProps> = ({
  currentPresetId,
  onSelectPreset,
  currentMode,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isCodexSubmenuOpen, setIsCodexSubmenuOpen] = useState(false);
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

  const mode =
    currentMode ||
    (typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-theme') === 'light'
      ? 'light'
      : 'dark');

  // Close menus on outside click or Escape
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setIsCodexSubmenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setIsCodexSubmenuOpen(false);
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const activePreset =
    THEME_PRESETS.find((p) => p.id === currentPresetId) || THEME_PRESETS[0];
  const activePalette = getPresetPalette(activePreset, mode);

  const standardPresets = THEME_PRESETS.filter((p) => p.category !== 'codex');
  const codexPresets = THEME_PRESETS.filter((p) => p.category === 'codex');
  const isCurrentPresetCodex = codexPresets.some((p) => p.id === currentPresetId);

  return (
    <div
      ref={containerRef}
      className={`relative inline-block text-left ${isOpen ? 'z-[100]' : ''}`}
    >
      {/* Trigger Button - ChatGPT Style with (Aa) Preview Badge */}
      <button
        type="button"
        onClick={() => {
          setIsOpen((prev) => !prev);
          setIsCodexSubmenuOpen(false);
        }}
        className="flex items-center gap-2 py-1.5 px-3 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] hover:border-[var(--border-strong)] text-[var(--fg)] outline-none cursor-pointer transition-all shadow-2xs hover:bg-[var(--panel-hover)]"
        title="Wybierz motyw aplikacji"
        aria-haspopup="true"
        aria-expanded={isOpen}
      >
        {/* Circular (Aa) Preview Badge */}
        <span
          className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 border border-black/20 shadow-xs"
          style={{
            backgroundColor: activePalette.cardBg || activePalette.bg,
            color: activePalette.accent,
          }}
        >
          Aa
        </span>

        <span className="text-xs font-medium max-w-[150px] truncate">
          {activePreset.name.split(' (')[0]}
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
          } z-[100] min-w-[210px] bg-[var(--topbar-bg)] border border-[var(--border)] rounded-xl shadow-2xl p-1.5 animate-in fade-in zoom-in-95 duration-100 flex flex-col gap-0.5`}
          style={{
            boxShadow: '0 14px 34px rgba(0,0,0,0.45), 0 3px 8px rgba(0,0,0,0.25)',
          }}
        >
          {/* Standard Presets List */}
          {standardPresets.map((preset) => {
            const isSelected = preset.id === currentPresetId;
            const pal = getPresetPalette(preset, mode);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  onSelectPreset(preset.id);
                  setIsOpen(false);
                  setIsCodexSubmenuOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left ${
                  isSelected
                    ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-semibold'
                    : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 border border-black/20 shadow-xs"
                    style={{
                      backgroundColor: pal.cardBg || pal.bg,
                      color: pal.accent,
                    }}
                  >
                    Aa
                  </span>
                  <span className="truncate">{preset.name.split(' (')[0]}</span>
                </div>
                {isSelected && (
                  <Check size={14} className="text-[var(--accent)] shrink-0" />
                )}
              </button>
            );
          })}

          {/* Submenu Divider */}
          <div className="my-1 border-t border-[var(--border)]/40" />

          {/* Codex Themes Entry with Hover/Click Submenu */}
          <div
            className="relative"
            onMouseEnter={() => setIsCodexSubmenuOpen(true)}
            onMouseLeave={() => setIsCodexSubmenuOpen(false)}
          >
            <button
              type="button"
              onClick={() => setIsCodexSubmenuOpen((v) => !v)}
              className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left ${
                isCurrentPresetCodex
                  ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-semibold'
                  : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 border border-black/10 shadow-xs"
                  style={{
                    backgroundColor: mode === 'light' ? '#f4f4f4' : '#18181c',
                    color: isCurrentPresetCodex
                      ? activePalette.accent
                      : mode === 'light'
                        ? '#4f46e5'
                        : '#818cf8',
                  }}
                >
                  Aa
                </span>
                <span className="truncate">Motywy Codex</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {isCurrentPresetCodex && (
                  <span className="text-[10px] text-[var(--accent)] font-normal opacity-90 truncate max-w-[70px]">
                    {activePreset.name.split(' (')[0]}
                  </span>
                )}
                <ChevronRight size={13} className="text-[var(--fg-dim)]" />
              </div>
            </button>

            {/* Flyout Submenu for Codex Themes (opens to the left towards the open card area) */}
            {isCodexSubmenuOpen && (
              <div
                className="absolute right-full top-0 mr-1.5 z-50 min-w-[210px] max-h-[380px] overflow-y-auto bg-[var(--topbar-bg)] border border-[var(--border)] rounded-xl shadow-2xl p-1.5 animate-in fade-in zoom-in-95 duration-100 flex flex-col gap-0.5"
                style={{
                  boxShadow: '0 14px 34px rgba(0,0,0,0.45), 0 3px 8px rgba(0,0,0,0.25)',
                }}
              >
                <div className="px-2.5 py-1 text-[10px] font-semibold text-[var(--fg-dim)] uppercase tracking-wider border-b border-[var(--border)]/40 mb-1">
                  Motywy Codex
                </div>
                {codexPresets.map((preset) => {
                  const isSelected = preset.id === currentPresetId;
                  const pal = getPresetPalette(preset, mode);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        onSelectPreset(preset.id);
                        setIsOpen(false);
                        setIsCodexSubmenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left ${
                        isSelected
                          ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-semibold'
                          : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 border border-black/10 shadow-xs"
                          style={{
                            backgroundColor: pal.cardBg || pal.bg,
                            color: pal.accent,
                          }}
                        >
                          Aa
                        </span>
                        <span className="truncate">{preset.name.split(' (')[0]}</span>
                      </div>
                      {isSelected && (
                        <Check size={14} className="text-[var(--accent)] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
