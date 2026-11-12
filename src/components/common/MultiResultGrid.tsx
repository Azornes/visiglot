import React from 'react';
import { MultiResultCard } from './MultiResultCard';
import type { MultiResultGridItem } from '../../utils/multiResults';

export type { MultiResultGridItem };

export interface MultiResultGridProps {
  items: MultiResultGridItem[];
  emptyState: React.ReactNode;
  isMonoFont?: boolean;
  isCopied: (copyId: string) => boolean;
  onCopy: (text: string, copyId: string) => void;
  onSpeak?: (text: string) => void;
  onSetAsMain: (item: MultiResultGridItem) => void;
  copyIdPrefix: string;
  emptyPlaceholder?: string;
  defaultErrorMessage?: string;
}

export const MultiResultGrid: React.FC<MultiResultGridProps> = ({
  items,
  emptyState,
  isMonoFont = false,
  isCopied,
  onCopy,
  onSpeak,
  onSetAsMain,
  copyIdPrefix,
  emptyPlaceholder = '(brak wyniku)',
  defaultErrorMessage = 'Wystąpił błąd podczas przetwarzania.',
}) => {
  if (items.length === 0) {
    return <>{emptyState}</>;
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 h-full">
      {items.map((item) => {
        const copyKey = `${copyIdPrefix}-${item.id}`;
        return (
          <MultiResultCard
            key={item.id}
            id={item.id}
            title={item.title}
            badgeLabel={item.badgeLabel}
            badgeClass={item.badgeClass}
            success={item.success}
            durationMs={item.durationMs}
            text={item.text}
            error={item.error}
            isMain={item.isMain}
            isMonoFont={isMonoFont}
            isCopied={isCopied(copyKey)}
            onCopy={() => onCopy(item.text, copyKey)}
            onSpeak={onSpeak ? () => onSpeak(item.text) : undefined}
            onSetAsMain={() => onSetAsMain(item)}
            emptyPlaceholder={emptyPlaceholder}
            defaultErrorMessage={defaultErrorMessage}
          />
        );
      })}
    </div>
  );
};
