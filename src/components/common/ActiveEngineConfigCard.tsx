import React from 'react';
import { ArrowRight, CheckCircle2, AlertTriangle, Info, Puzzle, RotateCcw } from 'lucide-react';
import { useTranslation } from '../../i18n';

export type EngineBannerTone = 'ready' | 'warning' | 'neutral';

export interface ActiveEngineStatusSummary {
  /** Engine heading shown flat on panel background above the status callout. */
  sectionTitle?: string;
  /** Concise engine description shown flat beneath sectionTitle above the callout. */
  sectionDescription?: string;
  /** Primary status line shown inside the rounded callout box. */
  title: string;
  /** Secondary status detail shown inside the rounded callout box (e.g., folder path). */
  description?: string;
  /** Optional status pill badge when explicitly helpful. */
  badgeText?: string;
  tone: EngineBannerTone;
  icon?: React.ReactNode;
  codeHint?: string;
  actions?: React.ReactNode;
}

export interface EngineStatusBannerProps {
  summary: ActiveEngineStatusSummary;
  /** Render flat padding block matching the mockup section block. */
  flat?: boolean;
}

export const EngineStatusBanner: React.FC<EngineStatusBannerProps> = ({ summary, flat = true }) => {
  const {
    sectionTitle,
    sectionDescription,
    title,
    description,
    badgeText,
    tone,
    icon,
    codeHint,
    actions,
  } = summary;

  const calloutClass =
    tone === 'ready'
      ? 'rounded-lg border border-emerald-500/35 bg-emerald-500/[0.06] p-3.5 space-y-3 transition-colors'
      : tone === 'warning'
      ? 'rounded-lg border border-amber-500/45 bg-amber-500/[0.08] p-3.5 space-y-3 transition-colors'
      : 'rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/45 p-3.5 space-y-3 transition-colors';

  const iconColorClass =
    tone === 'ready'
      ? 'text-emerald-500'
      : tone === 'warning'
      ? 'text-amber-500'
      : 'text-[var(--accent)]';

  const badgeClass =
    tone === 'ready'
      ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
      : tone === 'warning'
      ? 'bg-amber-500/15 text-amber-500 border-amber-500/30'
      : 'bg-[var(--panel)] text-[var(--fg-dim)] border-[var(--border)]';

  const defaultIcon =
    tone === 'ready' ? (
      <CheckCircle2 size={15} />
    ) : tone === 'warning' ? (
      <AlertTriangle size={15} />
    ) : (
      <Info size={15} />
    );

  return (
    <div className={flat ? 'px-4 py-3.5 space-y-3' : 'space-y-3'}>
      {(sectionTitle || sectionDescription) && (
        <div>
          {sectionTitle && (
            <div className="text-[13px] font-bold text-[var(--fg-heading)] leading-snug">
              {sectionTitle}
            </div>
          )}
          {sectionDescription && (
            <p className="text-[11.5px] text-[var(--fg-dim)] mt-0.5 leading-relaxed">
              {sectionDescription}
            </p>
          )}
        </div>
      )}

      <div className={calloutClass}>
        <div className="flex items-start gap-2.5">
          <div className={`shrink-0 mt-0.5 ${iconColorClass}`}>{icon || defaultIcon}</div>
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-medium text-[var(--fg-heading)] leading-relaxed">
                {title}
              </span>
              {badgeText && (
                <span className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${badgeClass}`}>
                  {badgeText}
                </span>
              )}
            </div>
            {description && (
              <p className="text-[11px] font-mono text-[var(--fg-dim)] truncate leading-relaxed" title={description}>
                {description}
              </p>
            )}
            {codeHint && (
              <code className="block bg-[var(--panel)] px-2.5 py-1.5 rounded border border-[var(--border)]/50 text-[11px] font-mono text-[var(--fg)] select-all mt-1.5">
                {codeHint}
              </code>
            )}
          </div>
        </div>

        {actions && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
};

export interface ActiveEngineConfigCardProps {
  title: string;
  icon?: React.ReactNode;
  onOpenPluginCard?: () => void;
  openCardLabel?: string;
  onResetDefaults?: () => void;
  statusSummary?: ActiveEngineStatusSummary | null;
  children?: React.ReactNode;
  footer?: React.ReactNode;
}

export const ActiveEngineConfigCard: React.FC<ActiveEngineConfigCardProps> = ({
  title,
  icon,
  onOpenPluginCard,
  openCardLabel,
  onResetDefaults,
  statusSummary,
  children,
  footer,
}) => {
  const { t } = useTranslation();

  return (
    <div className="border-t border-[var(--border)]/35 divide-y divide-[var(--border)]/35">
      <div className="px-4 py-2.5 bg-[var(--control-bg)]/35 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          {icon || <Puzzle size={14} className="text-[var(--accent)] shrink-0" />}
          <span className="text-xs font-semibold text-[var(--fg-heading)] truncate">{title}</span>
        </div>
        <div className="flex items-center gap-3.5 shrink-0">
          {onResetDefaults && (
            <button
              type="button"
              onClick={onResetDefaults}
              className="text-[11px] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] flex items-center gap-1 transition-colors cursor-pointer"
              title={String(t('plugin.resetDefaults', { defaultValue: 'Reset defaults for this plugin' }))}
            >
              <RotateCcw size={11} />
              <span>{String(t('plugin.resetDefaults', { defaultValue: 'Reset defaults for this plugin' }))}</span>
            </button>
          )}
          {onOpenPluginCard && (
            <button
              type="button"
              onClick={onOpenPluginCard}
              className="text-[11px] text-[var(--fg-dim)] hover:text-[var(--accent)] flex items-center gap-1 transition-colors cursor-pointer font-medium"
              title={openCardLabel || String(t('plugin.openCard'))}
            >
              <span>{openCardLabel || String(t('plugin.openCard'))}</span>
              <ArrowRight size={11} className="rtl:rotate-180" />
            </button>
          )}
        </div>
      </div>

      {statusSummary && <EngineStatusBanner summary={statusSummary} flat />}

      {children}

      {footer && (
        <div className="px-4 py-2.5 bg-[var(--control-bg)]/20 flex flex-wrap items-center justify-between gap-2">
          {footer}
        </div>
      )}
    </div>
  );
};
