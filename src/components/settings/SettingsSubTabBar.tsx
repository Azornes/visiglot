import React, { useRef } from 'react';

export interface SettingsSubTabItem<TId extends string = string> {
  id: TId;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number | null;
}

export interface SettingsSubTabBarProps<TId extends string = string> {
  items: readonly SettingsSubTabItem<TId>[];
  activeId: TId;
  onChange: (id: TId) => void;
  ariaLabel?: string;
}

/**
 * Compact segmented sub-tab bar separating active engine/model config from
 * app-wide feature behavior and hardware/runtime settings.
 */
export function SettingsSubTabBar<TId extends string = string>({
  items,
  activeId,
  onChange,
  ariaLabel,
}: SettingsSubTabBarProps<TId>) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (items.length === 0) return;
    const currentIndex = Math.max(
      0,
      items.findIndex((item) => item.id === activeId)
    );
    const isRtl =
      typeof document !== 'undefined' &&
      (document.dir === 'rtl' || document.documentElement.dir === 'rtl');
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIndex = (currentIndex + (isRtl ? -1 : 1) + items.length) % items.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (currentIndex + (isRtl ? 1 : -1) + items.length) % items.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = items.length - 1;
    }
    if (nextIndex === null) return;
    e.preventDefault();
    onChange(items[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/55"
    >
      {items.map((item, idx) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
              isActive
                ? 'bg-[color-mix(in_srgb,var(--accent)_74%,#260a02)] text-white font-semibold shadow-2xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]/60 font-medium'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge !== undefined && item.badge !== null && item.badge !== '' && (
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                  isActive
                    ? 'bg-white/20 text-white'
                    : 'bg-[var(--panel)] text-[var(--fg-dim)] border border-[var(--border)]'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
