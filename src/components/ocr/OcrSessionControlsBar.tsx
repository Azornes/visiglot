import React, { useEffect, useRef, useState } from 'react';
import {
  MessageSquareText,
  ShieldCheck,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { isLlmTranslatorProvider } from '../../utils/translationResilience';

export interface OcrSessionControlsBarProps {
  activeProvider: string;
  rollingContextEnabled: boolean;
  rollingContextCount: number;
  onToggleRollingContext: () => void;
  onClearRollingContext: () => void;
  fallbackProviders: string[];
  onUpdateFallbackProviders: (providers: string[]) => void;
  lastFailoverNotice: { from: string; to: string } | null;
}

const FAILOVER_CANDIDATES = [
  { id: 'GoogleFree', label: 'Google Free' },
  { id: 'DeepL', label: 'DeepL' },
  { id: 'OpenAI', label: 'OpenAI' },
  { id: 'CustomLLM', label: 'Custom LLM' },
];

export const OcrSessionControlsBar: React.FC<OcrSessionControlsBarProps> = React.memo(({
  activeProvider,
  rollingContextEnabled,
  rollingContextCount,
  onToggleRollingContext,
  onClearRollingContext,
  fallbackProviders,
  onUpdateFallbackProviders,
  lastFailoverNotice,
}) => {
  const { t } = useTranslation();
  const [showFailoverEditor, setShowFailoverEditor] = useState(false);
  const popoverContainerRef = useRef<HTMLDivElement>(null);

  const isLlmActive = isLlmTranslatorProvider(activeProvider);

  useEffect(() => {
    if (!showFailoverEditor) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        popoverContainerRef.current &&
        !popoverContainerRef.current.contains(e.target as Node)
      ) {
        setShowFailoverEditor(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowFailoverEditor(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showFailoverEditor]);

  const toggleFallbackCandidate = (candidateId: string) => {
    if (fallbackProviders.includes(candidateId)) {
      onUpdateFallbackProviders(fallbackProviders.filter((p) => p !== candidateId));
    } else {
      onUpdateFallbackProviders([...fallbackProviders, candidateId]);
    }
  };

  const failoverSummary =
    fallbackProviders.length > 0
      ? fallbackProviders.join(' → ')
      : t('ocr.failoverNone');

  return (
    <div
        ref={popoverContainerRef}
        data-testid="ocr-session-controls-bar"
        className="relative inline-flex flex-wrap items-center gap-1.5 text-[10px]"
      >
        <div className="w-px h-3.5 bg-[var(--border)] hidden 2xl:block" />

        {/* Rolling Dialogue Context Toggle */}
        <button
          type="button"
          data-testid="ocr-rolling-context-toggle"
          aria-pressed={rollingContextEnabled}
          onClick={onToggleRollingContext}
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border transition cursor-pointer whitespace-nowrap ${
            rollingContextEnabled
              ? 'bg-[var(--accent)]/12 border-[var(--accent)]/35 text-[var(--accent)] font-medium'
              : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
          }`}
          title={t('ocr.rollingContextTooltip')}
        >
          <MessageSquareText size={10} />
          <span>
            {t('ocr.rollingContextLabel')}
            {rollingContextEnabled && rollingContextCount > 0
              ? ` (${rollingContextCount})`
              : ''}
          </span>
          {!isLlmActive && rollingContextEnabled && (
            <span className="text-[9px] font-mono font-semibold">LLM</span>
          )}
        </button>

        {rollingContextEnabled && rollingContextCount > 0 && (
          <button
            type="button"
            data-testid="ocr-rolling-context-clear"
            onClick={onClearRollingContext}
            className="inline-flex items-center p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--fg)] transition cursor-pointer"
            title={t('ocr.rollingContextClearTooltip')}
            aria-label={t('ocr.rollingContextClearBtn')}
          >
            <RotateCcw size={10} />
          </button>
        )}

        {/* Failover Chain Popover Trigger */}
        <div className="relative">
          <button
            type="button"
            data-testid="ocr-failover-toggle"
            aria-expanded={showFailoverEditor}
            onClick={() => setShowFailoverEditor((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border transition cursor-pointer whitespace-nowrap ${
              showFailoverEditor
                ? 'bg-[var(--accent)]/12 border-[var(--accent)]/50 text-[var(--fg-heading)]'
                : 'bg-[var(--control-bg)] border-[var(--border)] hover:border-[var(--accent)]/40 text-[var(--fg)]'
            }`}
            title={`${t('ocr.failoverTooltip')} (${failoverSummary})`}
          >
            <ShieldCheck size={10} className="text-emerald-400 shrink-0" />
            <span className="inline-flex items-center gap-1">
              <span className="text-[var(--fg-dim)]">{t('ocr.failoverLabel')}:</span>
              <strong className="font-mono text-[var(--fg-heading)] max-w-[115px] truncate">
                {failoverSummary}
              </strong>
            </span>
            {showFailoverEditor ? (
              <ChevronDown size={10} className="shrink-0 opacity-75" />
            ) : (
              <ChevronUp size={10} className="shrink-0 opacity-75" />
            )}
          </button>

          {showFailoverEditor && (
            <div
              data-testid="ocr-failover-editor"
              role="dialog"
              aria-label={t('ocr.failoverLabel')}
              className="absolute bottom-full end-0 mb-2 z-40 w-max max-w-[320px] p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--border-strong)] shadow-xl flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-semibold text-[var(--fg-heading)] inline-flex items-center gap-1.5">
                  <ShieldCheck size={11} className="text-emerald-400" />
                  <span>{t('ocr.failoverOrderHint')}</span>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {FAILOVER_CANDIDATES.filter((c) => c.id !== activeProvider).map((candidate) => {
                  const idx = fallbackProviders.indexOf(candidate.id);
                  const selected = idx >= 0;
                  return (
                    <button
                      key={candidate.id}
                      type="button"
                      data-testid={`ocr-failover-chip-${candidate.id}`}
                      aria-pressed={selected}
                      onClick={() => toggleFallbackCandidate(candidate.id)}
                      className={`px-2 py-1 rounded text-[10.5px] border transition cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-semibold'
                          : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                      }`}
                    >
                      {selected ? `${idx + 1}. ` : '+ '}
                      {candidate.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Last Failover Indicator */}
        {lastFailoverNotice && (
          <span
            data-testid="ocr-failover-active-notice"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-medium whitespace-nowrap"
          >
            <AlertTriangle size={10} />
            <span>
              {t('ocr.failoverActiveBadge', {
                from: lastFailoverNotice.from,
                to: lastFailoverNotice.to,
              })}
            </span>
          </span>
        )}
      </div>
    );
});
