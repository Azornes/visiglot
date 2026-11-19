import React from 'react';
import { Volume2, Check, Scale, BookPlus } from 'lucide-react';
import { CopyButton } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import type { WordDiffResult } from '../../utils/wordDiff';

export interface MultiResultCardProps {
  id: string;
  title: string;
  badgeLabel?: string;
  badgeClass?: string;
  success: boolean;
  durationMs: number;
  text: string;
  error?: string | null;
  isMain?: boolean;
  isMonoFont?: boolean;
  isCopied: boolean;
  onCopy: () => void;
  onSpeak?: () => void;
  onSetAsMain: () => void;
  onAddToGlossary?: () => void;
  isBaseline?: boolean;
  canSetBaseline?: boolean;
  onSetAsBaseline?: () => void;
  showDiff?: boolean;
  diffResult?: WordDiffResult | null;
  baselineTitle?: string;
  mainButtonLabel?: string;
  emptyPlaceholder?: React.ReactNode;
  defaultErrorMessage?: string;
  className?: string;
}

export const MultiResultCard: React.FC<MultiResultCardProps> = ({
  id,
  title,
  badgeLabel,
  badgeClass = 'default',
  success,
  durationMs,
  text,
  error,
  isMain = false,
  isMonoFont = false,
  isCopied,
  onCopy,
  onSpeak,
  onSetAsMain,
  onAddToGlossary,
  isBaseline = false,
  canSetBaseline = false,
  onSetAsBaseline,
  showDiff = false,
  diffResult = null,
  baselineTitle,
  mainButtonLabel,
  emptyPlaceholder,
  defaultErrorMessage,
  className = '',
}) => {
  const { t } = useTranslation();
  const resolvedMainLabel = mainButtonLabel ?? t('common.mainResultLabel', { defaultValue: 'Main' });
  const resolvedEmptyPlaceholder =
    emptyPlaceholder ?? t('common.emptyResultPlaceholder', { defaultValue: '(no result)' });
  const resolvedDefaultError =
    defaultErrorMessage ?? t('common.processingError', { defaultValue: 'An error occurred during processing.' });

  const renderDiffHighlights = Boolean(showDiff && !isBaseline && diffResult && text);

  const similarityBadgeTone =
    !diffResult
      ? ''
      : diffResult.similarityPct >= 85
        ? 'bg-[rgba(16,185,129,0.14)] text-emerald-500 border-emerald-500/30'
        : diffResult.similarityPct >= 55
          ? 'bg-[rgba(245,158,11,0.14)] text-amber-500 border-amber-500/30'
          : 'bg-[rgba(244,63,94,0.14)] text-rose-400 border-rose-500/30';

  return (
    <div
      data-testid={`multi-result-card-${id}`}
      className={`p-2.5 rounded-lg border flex flex-col justify-between transition-all shadow-xs ${
        isMain
          ? 'border-[var(--accent)] bg-[var(--accent)]/5 ring-1 ring-[var(--accent)]/30'
          : isBaseline && showDiff
            ? 'border-[var(--accent)]/70 bg-[var(--bg-card)]'
            : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--border-strong)]'
      } ${className}`.trim()}
    >
      <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[var(--border)]">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className="font-semibold text-xs text-[var(--fg-heading)] capitalize">
            {title}
          </span>
          {badgeLabel && (
            <span className={`pill ${badgeClass} text-[9px] px-1 py-0`}>
              {badgeLabel}
            </span>
          )}
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded font-mono whitespace-nowrap ${
              success
                ? 'bg-[rgba(16,185,129,0.12)] text-emerald-500'
                : 'bg-[rgba(239,68,68,0.12)] text-red-500'
            }`}
          >
            {success ? `${durationMs}ms` : t('common.error', { defaultValue: 'Error' })}
          </span>
          {canSetBaseline && isBaseline && (
            <span
              data-testid={`multi-baseline-badge-${id}`}
              className="text-[9.5px] px-1.5 py-0.5 rounded font-semibold border border-[var(--accent)]/40 bg-[var(--accent)]/12 text-[var(--accent)] inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Scale size={10} className="shrink-0" />
              <span>{t('multiDiff.baselineBadge')}</span>
            </span>
          )}
          {renderDiffHighlights && diffResult && (
            <span
              data-testid={`multi-similarity-${id}`}
              className={`text-[10px] px-1.5 py-0.5 rounded font-mono border whitespace-nowrap ${similarityBadgeTone}`}
              title={t('multiDiff.similarityTooltip', {
                pct: diffResult.similarityPct,
                changed: diffResult.changedWords,
                base: baselineTitle || '',
              })}
            >
              {t('multiDiff.similarityShort', { pct: diffResult.similarityPct })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {success && (
            <>
              {onAddToGlossary && text.trim().length > 0 && (
                <button
                  type="button"
                  data-testid={`multi-glossary-btn-${id}`}
                  onClick={onAddToGlossary}
                  className="icon-btn icon-btn-sm"
                  title={t('quickGlossary.buttonTooltip')}
                >
                  <BookPlus size={12} />
                </button>
              )}
              {onSpeak && (
                <button
                  type="button"
                  onClick={onSpeak}
                  className="icon-btn icon-btn-sm icon-btn-info"
                  title={t('common.listenTtsTooltip', { defaultValue: 'Listen to pronunciation (TTS)' })}
                >
                  <Volume2 size={12} />
                </button>
              )}
              <CopyButton
                text={text}
                size={12}
                copiedIconClassName="text-[var(--c-new)]"
                className={`icon-btn icon-btn-sm icon-btn-success ${isCopied ? 'active' : ''}`}
                title={t('common.copyResultTooltip', { defaultValue: 'Copy this result' })}
                onCopied={() => onCopy()}
              />
              {canSetBaseline && onSetAsBaseline && !isBaseline && (
                <button
                  type="button"
                  data-testid={`multi-set-baseline-${id}`}
                  onClick={onSetAsBaseline}
                  aria-pressed={false}
                  className="text-[10px] px-1.5 py-0.5 rounded border transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap bg-[var(--bg)] border-[var(--border)] hover:border-[var(--accent)] text-[var(--fg-dim)] hover:text-[var(--fg)]"
                  title={t('multiDiff.setAsBaselineTooltip')}
                >
                  <Scale size={10} className="shrink-0" />
                  <span>{t('multiDiff.setAsBaselineBtn')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onSetAsMain}
                className={`text-[10px] px-1.5 py-0.5 rounded border transition cursor-pointer inline-flex items-center gap-1 ${
                  isMain
                    ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                    : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--accent)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title={t('common.setAsMainTooltip', { defaultValue: 'Set this result as main' })}
              >
                <span>{resolvedMainLabel}</span>
                {isMain && <Check size={10} className="shrink-0" />}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        {success ? (
          <p
            className={`text-xs leading-relaxed text-[var(--fg)] ${
              isMonoFont ? 'font-mono' : 'font-sans'
            } whitespace-pre-wrap select-text`}
          >
            {renderDiffHighlights && diffResult ? (
              diffResult.segments.map((seg, idx) =>
                seg.type === 'changed' ? (
                  <mark
                    key={idx}
                    data-diff="changed"
                    className="rounded px-0.5 bg-[var(--accent)]/20 text-[var(--fg-heading)] underline decoration-[var(--accent)]/70 underline-offset-2"
                  >
                    {seg.text}
                  </mark>
                ) : (
                  <React.Fragment key={idx}>{seg.text}</React.Fragment>
                )
              )
            ) : (
              text || <span className="text-[var(--fg-dim)] italic">{resolvedEmptyPlaceholder}</span>
            )}
          </p>
        ) : (
          <p className="text-xs text-red-400 italic">
            {error || resolvedDefaultError}
          </p>
        )}
      </div>
    </div>
  );
};
