import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { EngineIcon } from '../common/EngineIcons.tsx';
import type { SelectedEnginePillItem } from './enginePoolHelpers.ts';

export interface EngineModeHeaderControlsProps {
  hideUnready: boolean;
  hiddenCount: number;
  onToggleHideUnready: () => void;
  readyFilterLabel: string;
  allFilterLabel: string;
  hiddenTooltip: string;
  showAllTooltip: string;
  isMulti: boolean;
  selectedCount: number;
  onSetMulti: (isMulti: boolean) => void;
  singleLabel: string;
  multiLabel: string;
  singleTooltip: string;
  multiTooltip: string;
  singleTestId: string;
  multiTestId: string;
}

export const EngineModeHeaderControls: React.FC<EngineModeHeaderControlsProps> = ({
  hideUnready,
  hiddenCount,
  onToggleHideUnready,
  readyFilterLabel,
  allFilterLabel,
  hiddenTooltip,
  showAllTooltip,
  isMulti,
  selectedCount,
  onSetMulti,
  singleLabel,
  multiLabel,
  singleTooltip,
  multiTooltip,
  singleTestId,
  multiTestId,
}) => (
  <div className="flex items-center gap-1.5">
    <button
      type="button"
      aria-pressed={hideUnready}
      onClick={onToggleHideUnready}
      className={`px-1.5 py-0.5 rounded text-[11px] font-medium border flex items-center gap-1 transition-all cursor-pointer ${
        hideUnready
          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35 shadow-xs'
          : 'bg-[var(--bg)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]'
      }`}
      title={hideUnready ? hiddenTooltip : showAllTooltip}
    >
      {hideUnready ? <EyeOff size={11} /> : <Eye size={11} />}
      <span>{hideUnready ? readyFilterLabel : allFilterLabel}</span>
      {hideUnready && hiddenCount > 0 && (
        <span className="px-1.5 py-0 rounded-full bg-emerald-500/20 text-emerald-300 text-[9.5px] font-semibold tabular-nums">
          <bdi dir="ltr">{hiddenCount}</bdi>
        </span>
      )}
    </button>

    <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[11px]">
      <button
        type="button"
        data-testid={singleTestId}
        aria-pressed={!isMulti}
        onClick={() => onSetMulti(false)}
        className={`px-2 py-0.5 rounded border transition-all flex items-center gap-1 font-medium ${
          !isMulti
            ? 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/40 font-semibold'
            : 'border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)]'
        }`}
        title={singleTooltip}
      >
        <span>{singleLabel}</span>
      </button>
      <button
        type="button"
        data-testid={multiTestId}
        aria-pressed={isMulti}
        onClick={() => onSetMulti(true)}
        className={`px-2 py-0.5 rounded border transition-all flex items-center gap-1 font-medium ${
          isMulti
            ? 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/40 font-semibold'
            : 'border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)]'
        }`}
        title={multiTooltip}
      >
        <span>{multiLabel}</span>
        {isMulti && (
          <span className="px-1 py-0 rounded-full bg-[var(--accent)]/20 text-[var(--accent)] text-[9px] font-bold">
            {selectedCount}
          </span>
        )}
      </button>
    </div>
  </div>
);

export interface SelectedEnginePillsProps {
  items: readonly SelectedEnginePillItem[];
  activeListLabel: string;
  removeTitle: string;
  onRemove: (id: string) => void;
}

export const SelectedEnginePills: React.FC<SelectedEnginePillsProps> = ({
  items,
  activeListLabel,
  removeTitle,
  onRemove,
}) => {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 mt-1.5">
      <span className="text-[10px] text-[var(--fg-dim)] font-medium me-0.5">{activeListLabel}</span>
      {items.map((item) => (
        <span
          key={item.id}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[10.5px] font-medium text-[var(--fg-heading)]"
        >
          <EngineIcon id={item.iconId} size={11} />
          <span className="truncate max-w-[120px]">{item.label}</span>
          {items.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove(item.id);
              }}
              className="text-[var(--fg-dim)] hover:text-red-400 cursor-pointer ms-0.5 text-xs leading-none font-bold"
              title={removeTitle}
              aria-label={removeTitle}
            >
              ×
            </button>
          )}
        </span>
      ))}
    </div>
  );
};
