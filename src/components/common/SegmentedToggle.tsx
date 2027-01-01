import type { ReactNode } from 'react';

export interface SegmentedToggleOption<T extends string | number> {
  value: T;
  label: ReactNode;
  title?: string;
}

export interface SegmentedToggleProps<T extends string | number> {
  value: T;
  options: readonly SegmentedToggleOption<T>[];
  onChange: (value: T) => void;
  size?: 'sm' | 'xs';
  className?: string;
}

/** Renders a compact segmented button group for mutually exclusive options. */
export function SegmentedToggle<T extends string | number>({
  value,
  options,
  onChange,
  size = 'sm',
  className = '',
}: SegmentedToggleProps<T>) {
  const containerSizeClass = size === 'xs' ? 'text-[10px]' : 'text-[10.5px]';
  const buttonPaddingClass = size === 'xs' ? 'px-1.5 py-0.5' : 'px-2 py-0.5 text-[10.5px]';

  return (
    <div
      className={`inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] ${containerSizeClass} ${className}`.trim()}
    >
      {options.map((opt) => {
        const isSelected = value === opt.value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            aria-pressed={isSelected}
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={`${buttonPaddingClass} rounded border font-medium transition-all cursor-pointer ${
              isSelected
                ? 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/40 font-semibold'
                : 'border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
