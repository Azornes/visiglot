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
import { formatDeltaPoints, type RankComparison } from './benchmarkPresentation';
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
  verdictTone?: 'good' | 'neutral' | 'warning' | 'danger';
  valueTestId?: string;
}

export interface PodiumDetailCell {
  label: string;
  value: React.ReactNode;
  valueClassName?: string;
  valueTestId?: string;
}

export interface PodiumMetaItem {
  key: string;
  label: React.ReactNode;
  tone?: 'muted' | 'warning' | 'danger';
  title?: string;
  testId?: string;
  onClick?: () => void;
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
  suppressStaleBadge?: boolean;
  compact?: boolean;
  rankComparison?: RankComparison | null;
  metaItems?: readonly PodiumMetaItem[];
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
  suppressStaleBadge = false,
  compact = false,
  rankComparison = null,
  metaItems,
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
  const { t, i18n } = useTranslation();
  const displayEngineName =
    kind === 'ocr'
      ? t(`benchmarks.ocrName.${engineId.replace(/:/g, '_')}`, {
          defaultValue: engineName,
        })
      : engineName;
  const opponentId = resolveHeadToHeadOpponentId(rankedEngineIds, engineId);

  const builtMetaItems: PodiumMetaItem[] = [...(metaItems ?? [])];
  if (!metaItems) {
    if (isTailUnstable) {
      builtMetaItems.push({
        key: 'tail',
        tone: 'warning',
        title: tailSeverityLabel,
        testId: `advisor-tail-badge-${engineId}`,
        label: t('benchmarks.unstableP95Badge', {
          ratio: tailLatencyRatio,
          defaultValue: `Unstable P95 (${tailLatencyRatio}×)`,
        }),
      });
    }
    if (!suppressStaleBadge && freshness?.status === 'stale' && freshness.ageDays !== null) {
      builtMetaItems.push({
        key: 'stale',
        tone: 'warning',
        title: t('benchmarks.freshnessStaleHint', {
          defaultValue: 'Stale (>30d), refresh recommended',
        }),
        testId: `advisor-${kind}-stale-${engineId}`,
        label: t('benchmarks.freshnessDaysAgo', {
          days: freshness.ageDays,
          defaultValue: `${freshness.ageDays}d ago`,
        }),
      });
    }
  }

  return (
    <div
      data-testid={`tested-${kind}-card-${engineId}`}
      className={`bg-[var(--control-bg)]/40 border rounded-xl flex flex-col transition-colors ${
        compact ? 'p-2.5 gap-1.5' : 'p-3 gap-2'
      } ${getPodiumCardBorderClass(
        isCurrent,
        rankIndex
      )}`}
    >
      {/* Card Top Row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <span
            className={`w-6 h-6 rounded-md font-mono font-bold text-[11px] flex items-center justify-center shrink-0 tabular-nums mt-0.5 ${getPodiumRankBadgeClass(
              rankIndex
            )}`}
          >
            <bdi dir="ltr">#{rankIndex + 1}</bdi>
          </span>
          <div className="w-7 h-7 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0 mt-0.5">
            <EngineIcon id={engineId} size={16} />
          </div>
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <span className="text-[12.5px] font-bold text-[var(--fg-heading)] truncate">
                {displayEngineName}
              </span>
              {headerExtraBadgesBeforeActive}
              <span
                data-testid={`advisor-${kind}-cost-${engineId}`}
                className={`text-[10.5px] font-mono font-medium px-1.5 py-0.5 rounded border shrink-0 whitespace-nowrap ${
                  costBadge.isFree
                    ? 'bg-[var(--control-bg)] text-[var(--fg-dim)] border-[var(--border)]'
                    : 'bg-amber-500/12 text-amber-300 border-amber-500/30'
                }`}
              >
                <bdi dir="ltr">{costBadge.label}</bdi>
              </span>
              {isCurrent && (
                <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                  {t('benchmarks.activeLabel', { defaultValue: 'Active' })}
                </span>
              )}
              {isRecommended && !isCurrent && (
                <span
                  data-testid={`advisor-${kind}-recommended-${engineId}`}
                  className="text-[10.5px] font-medium px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg)] border border-[var(--border)]"
                >
                  {t('modelCenter.recommended', { defaultValue: 'Recommended' })}
                </span>
              )}
              {headerExtraBadgesAfterRecommended}
            </div>
            {builtMetaItems.length > 0 && (
              <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[10.5px] text-[var(--fg-dim)]">
                {builtMetaItems.map((item, mIdx) => {
                  const toneCls =
                    item.tone === 'danger'
                      ? 'text-rose-300 font-semibold'
                      : item.tone === 'warning'
                        ? 'text-amber-300 font-medium'
                        : 'text-[var(--fg-dim)]';
                  return (
                    <React.Fragment key={item.key}>
                      {mIdx > 0 && <span aria-hidden="true" className="opacity-40">·</span>}
                      {item.onClick ? (
                        <button
                          type="button"
                          data-testid={item.testId}
                          title={item.title}
                          onClick={item.onClick}
                          className={`${toneCls} hover:underline cursor-pointer`}
                        >
                          {item.label}
                        </button>
                      ) : (
                        <span data-testid={item.testId} title={item.title} className={toneCls}>
                          {item.label}
                        </span>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-start gap-2 shrink-0">
          <div className="flex flex-col items-end gap-0.5">
            <span className="font-mono font-bold text-[19px] leading-none tabular-nums text-[var(--fg-heading)] whitespace-nowrap">
              {taskScore}{' '}
              <span className="text-[11px] font-sans font-medium text-[var(--fg-dim)]">
                {t('benchmarks.ptsShort', { defaultValue: 'pts' })}
              </span>
            </span>
            {rankComparison && (
              <span
                data-testid={`rank-diff-${kind}-${engineId}`}
                className="text-[10.5px] font-mono tabular-nums text-[var(--fg-dim)] whitespace-nowrap"
                title={t('benchmarks.vsTopLabel', {
                  defaultValue: 'Difference vs #1',
                })}
              >
                {rankComparison.isTiedScore ? (
                  t('benchmarks.tiedScoreShort', { defaultValue: '= pts' })
                ) : (
                  <>
                    <span
                      dir="ltr"
                      style={{ direction: 'ltr', unicodeBidi: 'bidi-override' }}
                      className="inline-block"
                    >
                      {rankComparison.scoreDelta > 0 ? '+' : ''}
                      {formatDeltaPoints(rankComparison.scoreDelta, i18n.language)}
                    </span>{' '}
                    {t('benchmarks.ptsShort', { defaultValue: 'pts' })}
                  </>
                )}
                {Math.abs(rankComparison.latencyDeltaMs) >= 15 && (
                  <>
                    {' · '}
                    <span
                      className={
                        rankComparison.latencyDeltaMs < 0
                          ? 'font-sans text-emerald-400 font-semibold'
                          : 'font-sans text-amber-300'
                      }
                    >
                      {rankComparison.latencyDeltaMs < 0
                        ? t('benchmarks.fasterByMs', {
                            ms: Math.abs(rankComparison.latencyDeltaMs),
                            defaultValue: `${Math.abs(rankComparison.latencyDeltaMs)} ms faster`,
                          })
                        : t('benchmarks.slowerByMs', {
                            ms: rankComparison.latencyDeltaMs,
                            defaultValue: `${rankComparison.latencyDeltaMs} ms slower`,
                          })}
                    </span>
                  </>
                )}
              </span>
            )}
          </div>
          {!isCurrent ? (
            <button
              type="button"
              data-testid={`use-${kind}-${engineId}`}
              onClick={onUse}
              className="px-2.5 py-1 min-w-[56px] rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[11px] font-bold text-[var(--fg-heading)] transition-colors cursor-pointer whitespace-nowrap text-center shrink-0"
            >
              {t('benchmarks.useBtn', { defaultValue: 'Use' })}
            </button>
          ) : (
            <span aria-hidden="true" className="min-w-[56px] shrink-0" />
          )}
        </div>
      </div>

      {/* 3 Human-Friendly Metrics (flat, borderless, divider-separated) */}
      <div className={`grid grid-cols-3 divide-x divide-[var(--border)]/45 text-[11px] ${compact ? 'py-0.5' : 'py-1'}`}>
        {metrics.map((metric, mIdx) => {
          const verdictColor =
            metric.verdictTone === 'danger'
              ? 'text-rose-300'
              : metric.verdictTone === 'warning'
                ? 'text-amber-300'
                : metric.verdictTone === 'good'
                  ? 'text-emerald-400'
                  : 'text-[var(--fg-dim)]';
          return (
            <div
              key={mIdx}
              className={`flex flex-col gap-0.5 min-w-0 ${mIdx === 0 ? 'pe-3' : 'px-3'}`}
            >
              <span className="text-[10.5px] text-[var(--fg-dim)] truncate">{metric.label}</span>
              <span
                data-testid={metric.valueTestId}
                className="font-mono font-bold text-[var(--fg-heading)] tabular-nums leading-tight"
              >
                {typeof metric.value === 'string' ? (
                  <bdi dir="ltr">{metric.value}</bdi>
                ) : (
                  metric.value
                )}
              </span>
              {metric.verdict && (
                <span className={`font-sans text-[10.5px] leading-tight truncate ${verdictColor}`}>
                  {metric.verdict}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer Row: Short top benefit + Expand details toggle */}
      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border)]/50 text-[11px] min-h-[26px]">
        <span className="text-[var(--fg-dim)] truncate">{bestFor[0] || ''}</span>

        <div className="flex items-center gap-3 shrink-0">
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
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono">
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
                <span className="text-[var(--fg-dim)] block text-[10.5px]">{cell.label}</span>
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

          {(onInspectEngine || (onOpenHeadToHeadDiff && opponentId) || footerExtraActions) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {footerExtraActions}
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
