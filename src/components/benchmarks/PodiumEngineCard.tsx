import React from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  GitCompare,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { EngineIcon } from '../common/EngineIcons';
import { getScoreBarColorClass, getScoreTextClass } from './benchmarkPresentation';
import {
  getPodiumCardBorderClass,
  getPodiumRankBadgeClass,
  getProvenanceBadgeClass,
  resolveHeadToHeadOpponentId,
} from './podiumLayout';

export interface PodiumMetricItem {
  label: string;
  value: React.ReactNode;
  verdict?: string;
  valueTestId?: string;
}

export interface PodiumDetailCell {
  label: string;
  value: React.ReactNode;
  valueClassName?: string;
  valueTestId?: string;
}

export interface PodiumEngineCardProps {
  kind: 'ocr' | 'translator';
  rankIndex: number;
  engineId: string;
  engineName: string;
  taskScore: number;
  isCurrent: boolean;
  isRecommended: boolean;
  costBadge: {
    label: string;
    isFree: boolean;
  };
  isTailUnstable?: boolean;
  tailLatencyRatio?: number;
  tailSeverityLabel?: string;
  freshness?: {
    status: string;
    ageDays: number | null;
  };
  headerExtraBadgesBeforeActive?: React.ReactNode;
  headerExtraBadgesAfterRecommended?: React.ReactNode;
  metrics: readonly PodiumMetricItem[];
  bestFor: readonly string[];
  weaknesses: readonly string[];
  footerExtraActions?: React.ReactNode;
  isDetailsOpen: boolean;
  onToggleDetails: () => void;
  onUse: () => void;
  provenanceLabel?: string;
  isSimulated?: boolean;
  provenanceKind?: string;
  detailBadgesLeading?: React.ReactNode;
  detailBadgesTrailing?: React.ReactNode;
  scoreAttribution?: {
    formulaSummary: string;
    bottleneckHint?: string | null;
  } | null;
  detailCells: readonly PodiumDetailCell[];
  extraDetailBanner?: React.ReactNode;
  rankedEngineIds: readonly string[];
  onInspectEngine?: (kind: 'ocr' | 'translator', id: string) => void;
  onOpenHeadToHeadDiff?: (kind: 'ocr' | 'translator', leftId: string, rightId: string) => void;
}

export const PodiumEngineCard: React.FC<PodiumEngineCardProps> = ({
  kind,
  rankIndex,
  engineId,
  engineName,
  taskScore,
  isCurrent,
  isRecommended,
  costBadge,
  isTailUnstable,
  tailLatencyRatio,
  tailSeverityLabel,
  freshness,
  headerExtraBadgesBeforeActive,
  headerExtraBadgesAfterRecommended,
  metrics,
  bestFor,
  weaknesses,
  footerExtraActions,
  isDetailsOpen,
  onToggleDetails,
  onUse,
  provenanceLabel,
  isSimulated = false,
  provenanceKind,
  detailBadgesLeading,
  detailBadgesTrailing,
  scoreAttribution,
  detailCells,
  extraDetailBanner,
  rankedEngineIds,
  onInspectEngine,
  onOpenHeadToHeadDiff,
}) => {
  const { t } = useTranslation();
  const opponentId = resolveHeadToHeadOpponentId(rankedEngineIds, engineId);

  return (
    <div
      data-testid={`tested-${kind}-card-${engineId}`}
      className={`bg-[var(--control-bg)]/40 border rounded-xl p-3 flex flex-col gap-2.5 transition-colors ${getPodiumCardBorderClass(
        isCurrent,
        rankIndex
      )}`}
    >
      {/* Card Top Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-6 h-6 rounded-md font-mono font-bold text-[11px] flex items-center justify-center shrink-0 tabular-nums ${getPodiumRankBadgeClass(
              rankIndex
            )}`}
          >
            #{rankIndex + 1}
          </span>
          <div className="w-7 h-7 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0">
            <EngineIcon id={engineId} size={16} />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            <span className="text-[13px] font-bold text-[var(--fg-heading)] truncate">
              {engineName}
            </span>
            {headerExtraBadgesBeforeActive}
            <span
              data-testid={`advisor-${kind}-cost-${engineId}`}
              className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                costBadge.isFree
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/12 text-amber-300 border-amber-500/35'
              }`}
            >
              {costBadge.label}
            </span>
            {isCurrent && (
              <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                {t('benchmarks.activeLabel', { defaultValue: 'Active' })}
              </span>
            )}
            {isRecommended && (
              <span
                data-testid={`advisor-${kind}-recommended-${engineId}`}
                className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
              >
                {t('modelCenter.recommended', { defaultValue: 'Recommended' })}
              </span>
            )}
            {headerExtraBadgesAfterRecommended}
            {isTailUnstable && (
              <span
                data-testid={`advisor-tail-badge-${engineId}`}
                title={tailSeverityLabel}
                className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35"
              >
                {t('benchmarks.unstableP95Badge', {
                  ratio: tailLatencyRatio,
                  defaultValue: `Unstable P95 (${tailLatencyRatio}×)`,
                })}
              </span>
            )}
            {freshness?.status === 'stale' && freshness.ageDays !== null && (
              <span
                data-testid={`advisor-${kind}-stale-${engineId}`}
                title={t('benchmarks.freshnessStaleHint', {
                  defaultValue: 'Stale (>30d), refresh recommended',
                })}
                className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30"
              >
                {t('benchmarks.freshnessDaysAgo', {
                  days: freshness.ageDays,
                  defaultValue: `${freshness.ageDays}d ago`,
                })}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`font-mono font-bold text-[13px] tabular-nums ${getScoreTextClass(
              taskScore
            )}`}
          >
            {taskScore} {t('benchmarks.ptsShort', { defaultValue: 'pts' })}
          </span>
          {!isCurrent && (
            <button
              type="button"
              data-testid={`use-${kind}-${engineId}`}
              onClick={onUse}
              className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[11px] font-bold text-[var(--fg-heading)] transition-colors cursor-pointer whitespace-nowrap"
            >
              {t('benchmarks.useBtn', { defaultValue: 'Use' })}
            </button>
          )}
        </div>
      </div>

      {/* Visual overall score bar */}
      <div className="w-full h-1 rounded-full bg-[var(--panel)] overflow-hidden">
        <div
          className={`h-full rounded-full ${getScoreBarColorClass(taskScore)}`}
          style={{ width: `${Math.min(100, Math.max(4, taskScore))}%` }}
        />
      </div>

      {/* 3 Human-Friendly Metrics */}
      <div className="grid grid-cols-3 gap-2 pt-0.5 text-[11px]">
        {metrics.map((metric, mIdx) => (
          <div key={mIdx} className="flex flex-col">
            <span className="text-[10px] text-[var(--fg-dim)]">{metric.label}</span>
            <span
              data-testid={metric.valueTestId}
              className="font-mono font-bold text-[var(--fg-heading)] tabular-nums"
            >
              {metric.value}
              {metric.verdict ? (
                <>
                  {' '}
                  <span className="font-sans font-normal text-[10px] text-[var(--fg-dim)]">
                    ({metric.verdict})
                  </span>
                </>
              ) : null}
            </span>
          </div>
        ))}
      </div>

      {/* Footer Row: Short top benefit + Expand details toggle */}
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border)]/50 text-[11px]">
        <span className="text-[var(--fg-dim)] truncate">{bestFor[0] || ''}</span>

        <div className="flex items-center gap-2 shrink-0">
          {footerExtraActions}
          <button
            type="button"
            data-testid={`toggle-${kind}-details-${engineId}`}
            onClick={onToggleDetails}
            className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--accent)] hover:underline cursor-pointer whitespace-nowrap"
          >
            <span>
              {isDetailsOpen
                ? t('benchmarks.hideDetails', { defaultValue: 'Hide details' })
                : t('benchmarks.showDetails', { defaultValue: 'Measurement details' })}
            </span>
            {isDetailsOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>
      </div>

      {/* Expandable Technical Details */}
      {isDetailsOpen && (
        <div className="pt-2 border-t border-[var(--border)]/50 flex flex-col gap-2 text-[11px]">
          {(detailBadgesLeading || provenanceLabel || detailBadgesTrailing) && (
            <div className="flex flex-wrap items-center gap-1.5 text-[9.5px] font-mono">
              {detailBadgesLeading}
              {provenanceLabel && (
                <span
                  data-testid={`advisor-${kind}-provenance-${engineId}`}
                  className={`font-bold px-1.5 py-0.5 rounded border ${getProvenanceBadgeClass(
                    isSimulated,
                    provenanceKind
                  )}`}
                >
                  {provenanceLabel}
                </span>
              )}
              {detailBadgesTrailing}
            </div>
          )}

          {scoreAttribution && (
            <div className="p-2 rounded-lg bg-[var(--panel)]/80 border border-[var(--border)]/70 flex flex-col gap-1">
              <span className="text-[10.5px] font-mono text-[var(--fg-heading)]">
                {t('benchmarks.advisor.formulaPrefix', { defaultValue: 'Formula:' })}{' '}
                {scoreAttribution.formulaSummary}
              </span>
              {scoreAttribution.bottleneckHint && (
                <span className="text-[10.5px] text-amber-300">
                  {scoreAttribution.bottleneckHint}
                </span>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[10.5px] tabular-nums bg-[var(--panel)]/60 rounded-lg p-2">
            {detailCells.map((cell, cIdx) => (
              <div key={cIdx}>
                <span className="text-[var(--fg-dim)] block text-[9.5px]">{cell.label}</span>
                <span
                  data-testid={cell.valueTestId}
                  className={`font-bold ${cell.valueClassName ?? 'text-[var(--fg-heading)]'}`}
                >
                  {cell.value}
                </span>
              </div>
            ))}
          </div>

          {extraDetailBanner}

          <div className="flex flex-col gap-0.5 text-[var(--fg)]">
            {bestFor.map((point, pIdx) => (
              <div key={pIdx} className="flex items-start gap-1.5">
                <Check size={12} className="text-emerald-400 shrink-0 mt-0.5" />
                <span>{point}</span>
              </div>
            ))}
            {weaknesses[0] && (
              <div className="flex items-start gap-1.5 text-[var(--fg-dim)]">
                <AlertTriangle size={11} className="text-amber-400 shrink-0 mt-0.5" />
                <span>{weaknesses[0]}</span>
              </div>
            )}
          </div>

          {(onInspectEngine || (onOpenHeadToHeadDiff && opponentId)) && (
            <div className="flex items-center gap-2 pt-1">
              {onInspectEngine && (
                <button
                  type="button"
                  data-testid={`advisor-drilldown-${engineId}`}
                  onClick={() => onInspectEngine(kind, engineId)}
                  className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Activity size={12} />
                  <span>
                    {t('benchmarks.fullDiagnosticsBtn', {
                      defaultValue: 'Full diagnostics & worst cases',
                    })}
                  </span>
                </button>
              )}
              {onOpenHeadToHeadDiff && opponentId && (
                <button
                  type="button"
                  data-testid={`advisor-diff-${engineId}`}
                  onClick={() => onOpenHeadToHeadDiff(kind, engineId, opponentId)}
                  className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <GitCompare size={12} />
                  <span>
                    {t('benchmarks.compareAbBtn', {
                      defaultValue: 'Compare A ↔ B',
                    })}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
