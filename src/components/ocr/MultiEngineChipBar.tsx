import React from 'react';
import { Check, Layers, Plus } from 'lucide-react';

export interface MultiEngineChipItem {
  id: string;
  label: string;
}

export interface MultiEngineChipBarProps {
  testId: string;
  label: string;
  items: MultiEngineChipItem[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  chipTestIdPrefix?: string;
}

/**
 * Compact wrap bar for toggling multiple OCR engines or translation providers simultaneously.
 */
export const MultiEngineChipBar: React.FC<MultiEngineChipBarProps> = ({
  testId,
  label,
  items,
  selectedIds,
  onToggle,
  chipTestIdPrefix,
}) => (
  <div
    data-testid={testId}
    className="px-3 py-1.5 bg-[var(--bg-card)] border-b border-[var(--border)] flex flex-wrap items-center gap-1 text-[11px]"
  >
    <span className="text-[var(--fg-dim)] font-medium me-1 flex items-center gap-1">
      <Layers size={11} color="var(--accent)" /> {label}
    </span>
    {items.map((item) => {
      const isSelected = selectedIds.includes(item.id);
      return (
        <button
          key={item.id}
          type="button"
          data-testid={chipTestIdPrefix ? `${chipTestIdPrefix}-${item.id}` : undefined}
          aria-pressed={isSelected}
          onClick={() => onToggle(item.id)}
          className={`px-1.5 py-0.2 rounded text-[10.5px] font-medium transition-all inline-flex items-center gap-1 ${
            isSelected
              ? 'bg-[var(--accent)] text-white shadow-xs'
              : 'bg-[var(--bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] border border-[var(--border)]'
          }`}
        >
          {isSelected ? <Check size={11} className="shrink-0" /> : <Plus size={11} className="shrink-0" />}
          <span>{item.label}</span>
        </button>
      );
    })}
  </div>
);
