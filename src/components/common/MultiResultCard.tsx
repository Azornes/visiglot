import React from 'react';
import { Volume2, Check } from 'lucide-react';
import { CopyButton } from '../../shared-ui';
import { useTranslation } from '../../i18n';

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
  mainButtonLabel?: string;
  emptyPlaceholder?: React.ReactNode;
  defaultErrorMessage?: string;
  className?: string;
}

export const MultiResultCard: React.FC<MultiResultCardProps> = ({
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

  return (
    <div
      className={`p-2.5 rounded-lg border flex flex-col justify-between transition-all shadow-xs ${
        isMain
          ? 'border-[var(--accent)] bg-[var(--accent)]/5 ring-1 ring-[var(--accent)]/30'
          : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--border-strong)]'
      } ${className}`.trim()}
    >
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-[var(--border)]">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-semibold text-xs text-[var(--fg-heading)] capitalize">
            {title}
          </span>
          {badgeLabel && (
            <span className={`pill ${badgeClass} text-[9px] px-1 py-0`}>
              {badgeLabel}
            </span>
          )}
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
              success
                ? 'bg-[rgba(16,185,129,0.12)] text-emerald-500'
                : 'bg-[rgba(239,68,68,0.12)] text-red-500'
            }`}
          >
            {success ? `${durationMs}ms` : t('common.error', { defaultValue: 'Error' })}
          </span>
          {isMain && (
            <span className="pill active text-[9px] px-1.5 py-0">{resolvedMainLabel}</span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {success && (
            <>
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
            {text || <span className="text-[var(--fg-dim)] italic">{resolvedEmptyPlaceholder}</span>}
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
