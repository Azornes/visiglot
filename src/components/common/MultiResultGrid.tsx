import React, { useMemo, useState } from 'react';
import { Diff, Scale } from 'lucide-react';
import { MultiResultCard } from './MultiResultCard';
import type { MultiResultGridItem } from '../../utils/multiResults';
import { computeWordDiff, type WordDiffResult } from '../../utils/wordDiff';
import { useTranslation } from '../../i18n';

export type { MultiResultGridItem };

export interface MultiResultGridProps {
  items: MultiResultGridItem[];
  emptyState: React.ReactNode;
  isMonoFont?: boolean;
  isCopied: (copyId: string) => boolean;
  onCopy: (text: string, copyId: string) => void;
  onSpeak?: (text: string) => void;
  onSetAsMain: (item: MultiResultGridItem) => void;
  onAddToGlossary?: (item: MultiResultGridItem) => void;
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
  onAddToGlossary,
  copyIdPrefix,
  emptyPlaceholder,
  defaultErrorMessage,
}) => {
  const { t } = useTranslation();
  const [showDiff, setShowDiff] = useState(false);
  const [selectedBaselineId, setSelectedBaselineId] = useState<string | null>(null);

  const successfulItems = useMemo(
    () => items.filter((item) => item.success && item.text.trim().length > 0),
    [items]
  );

  const canCompare = successfulItems.length >= 2;

  const activeBaseline = useMemo(() => {
    if (!canCompare) return null;
    if (selectedBaselineId) {
      const explicit = successfulItems.find((item) => item.id === selectedBaselineId);
      if (explicit) return explicit;
    }
    return successfulItems.find((item) => item.isMain) ?? successfulItems[0] ?? null;
  }, [canCompare, selectedBaselineId, successfulItems]);

  const diffMap = useMemo(() => {
    const map = new Map<string, WordDiffResult>();
    if (!showDiff || !activeBaseline) return map;
    for (const item of successfulItems) {
      if (item.id === activeBaseline.id) continue;
      map.set(item.id, computeWordDiff(activeBaseline.text, item.text));
    }
    return map;
  }, [showDiff, activeBaseline, successfulItems]);

  if (items.length === 0) {
    return <>{emptyState}</>;
  }

  return (
    <div className="flex flex-col gap-2.5 h-full">
      {canCompare && activeBaseline && (
        <div
          data-testid="multi-diff-toolbar"
          className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-card)] text-[11px]"
        >
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              data-testid="multi-diff-toggle"
              aria-pressed={showDiff}
              onClick={() => setShowDiff((prev) => !prev)}
              className={`px-2 py-0.5 rounded border text-[11px] font-medium transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                showDiff
                  ? 'bg-[var(--accent)] text-white border-[var(--accent)] shadow-xs'
                  : 'bg-[var(--bg)] text-[var(--fg)] border-[var(--border)] hover:border-[var(--accent)]'
              }`}
              title={t('multiDiff.highlightTooltip')}
            >
              <Diff size={12} className="shrink-0" />
              <span>{t('multiDiff.highlightDifferences')}</span>
            </button>
            <span className="text-[var(--fg-dim)] inline-flex items-center gap-1">
              <Scale size={11} className="text-[var(--accent)] shrink-0" />
              <span>
                {t('multiDiff.baseLabel')}{' '}
                <strong className="text-[var(--fg-heading)] capitalize">
                  {activeBaseline.title}
                </strong>
              </span>
            </span>
          </div>
          {showDiff && (
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              {t('multiDiff.legendHint')}
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 flex-1 min-h-0">
        {items.map((item) => {
          const copyKey = `${copyIdPrefix}-${item.id}`;
          const isBaseline = Boolean(activeBaseline && activeBaseline.id === item.id);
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
              onAddToGlossary={onAddToGlossary ? () => onAddToGlossary(item) : undefined}
              isBaseline={isBaseline}
              canSetBaseline={canCompare}
              onSetAsBaseline={() => {
                setSelectedBaselineId(item.id);
                if (!showDiff) setShowDiff(true);
              }}
              showDiff={showDiff}
              diffResult={diffMap.get(item.id) ?? null}
              baselineTitle={activeBaseline?.title}
              emptyPlaceholder={emptyPlaceholder}
              defaultErrorMessage={defaultErrorMessage}
            />
          );
        })}
      </div>
    </div>
  );
};
