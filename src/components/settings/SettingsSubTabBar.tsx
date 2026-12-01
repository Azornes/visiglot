import React from 'react';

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
}

/**
 * Compact segmented sub-tab bar separating active engine/model config from
 * app-wide feature behavior and hardware/runtime settings.
 */
export function SettingsSubTabBar<TId extends string = string>({
  items,
  activeId,
  onChange,
}: SettingsSubTabBarProps<TId>) {
  return (
    <div
      role="tablist"
      className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/55"
    >
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
              isActive
                ? 'bg-[var(--accent)] text-white font-semibold shadow-2xs'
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
