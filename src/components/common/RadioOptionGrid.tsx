export interface RadioOptionItem<T extends string> {
  value: T;
  title: string;
  description: string;
}

export interface RadioOptionGridProps<T extends string> {
  value: T;
  options: readonly RadioOptionItem<T>[];
  onChange: (value: T) => void;
  className?: string;
}

/** Renders a two-column grid of selectable radio-style option cards. */
export function RadioOptionGrid<T extends string>({
  value,
  options,
  onChange,
  className = '',
}: RadioOptionGridProps<T>) {
  return (
    <div className={`grid grid-cols-2 gap-1.5 ${className}`.trim()}>
      {options.map((opt) => {
        const isSelected = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onChange(opt.value)}
            className={`p-1.5 rounded-lg border text-left flex items-start gap-1.5 transition-all cursor-pointer ${
              isSelected
                ? 'bg-[var(--accent)]/10 border-[var(--accent)] ring-1 ring-[var(--accent)]/40 shadow-xs'
                : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--border-strong)]'
            }`}
          >
            <div
              className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                isSelected
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                  : 'border-[var(--border-strong)] bg-transparent'
              }`}
            >
              {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
            </div>
            <div className="flex-1 min-w-0">
              <span className="block text-[11px] font-semibold text-[var(--fg-heading)] truncate">
                {opt.title}
              </span>
              <span className="block text-[9px] text-[var(--fg-dim)] truncate">
                {opt.description}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
