import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  Clock,
  Eye,
  GitCompare,
  Globe,
  Grid3X3,
  Radar,
  Search,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { EngineIcon } from '../common/EngineIcons';
import { HelpTip, Switch, useVirtualList } from '../../shared-ui';
import {
  buildLanguageDomainHeatmap,
  classifyBenchmarkError,
  OCR_ENGINE_BENCHMARKS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  type OcrDeviceBucket,
  type OcrEngineBenchmarkProfile,
  type TranslatorEngineBenchmarkProfile,
} from '../../services/benchmarkEngine';
import {
  estimateEngineCost,
  formatUsdEstimate,
} from '../../services/benchmarkEnhancements';
import {
  EngineRadarChart,
  LatencyQualityScatterChart,
  type RadarSeries,
  type ScatterPoint,
} from './BenchmarkCharts';
import {
  formatAccuracyVerdict,
  formatSpeedVerdict,
  getScoreBadgeClass,
  getScoreBarColorClass,
  getScoreTextClass,
  splitEnginesByTested,
} from './benchmarkPresentation';
import { BenchmarkTestButton } from './BenchmarkTestButton';

export type MatrixDomainMode = 'ocr' | 'translator';
export type MatrixStatusFilter =
  | 'all'
  | 'tested'
  | 'pending'
  | 'failed'
  | 'missing_config'
  | 'cloudflare_captcha'
  | 'rate_limit'
  | 'script_bug';

export interface ChartsMatrixTabProps {
  matrixMode: MatrixDomainMode;
  onChangeMatrixMode: (mode: MatrixDomainMode) => void;
  statusFilter: MatrixStatusFilter;
  onChangeStatusFilter: (status: MatrixStatusFilter) => void;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  sortColumn: string;
  onSort: (col: string) => void;
  testedOcrCount: number;
  testedTranslatorCount: number;
  radarAxes: string[];
  radarSeries: RadarSeries[];
  scatterPoints: ScatterPoint[];
  comparedOcrIds: string[];
  comparedTranslatorIds: string[];
  onToggleComparedOcr: (id: string) => void;
  onToggleComparedTranslator: (id: string) => void;
  filteredOcrList: OcrEngineBenchmarkProfile[];
  filteredTranslatorList: TranslatorEngineBenchmarkProfile[];
  testingEngineId: string | null;
  isBatchRunning: boolean;
  onStopTest: () => void;
  isStopping?: boolean;
  onTestSingleOcr: (
    engineId: string,
    onlySceneId?: string,
    silentToast?: boolean,
    options?: {
      onlyMissing?: boolean;
      onlySceneIds?: string[];
      realismLevel?: 'clean' | 'compressed_hud';
    }
  ) => Promise<boolean>;
  onTestSingleTranslator: (engineId: string, silentToast?: boolean) => Promise<boolean>;
  getLiveOcrConsistency: (engine: OcrEngineBenchmarkProfile) => {
    warningKind: string | null;
    title: string | null;
    message: string | null;
    missingCount: number;
    recordedDevice?: string | null;
  };
  getActiveExecutionProfile: (engineId: string) => {
    device: string;
    tier?: string;
    langMode: string;
  };
  renderPendingStatusBadge: (engine: {
    failedOnUserPc?: boolean;
    pendingReason?: string | null;
  }) => React.ReactNode;
  getTestActionLabel: (engine: {
    id: string;
    tested: boolean;
    failedOnUserPc?: boolean;
  }) => string;
  includeSimulated?: boolean;
  onToggleIncludeSimulated?: (val: boolean) => void;
  onInspectEngine?: (type: 'ocr' | 'translator', engineId: string) => void;
  onOpenHeadToHeadDiff?: (
    type: 'ocr' | 'translator',
    engineAId: string,
    engineBId?: string
  ) => void;
  onNavigateSettings?: () => void;
}

const MetricBarCell: React.FC<{ value: number; suffix?: string }> = ({
  value,
  suffix = '%',
}) => (
  <div className="flex flex-col gap-0.5 min-w-[56px]">
    <span className={`font-mono text-[11.5px] font-semibold tabular-nums whitespace-nowrap ${getScoreTextClass(value)}`}>
      <bdi dir="ltr">{value}</bdi>
      {suffix}
    </span>
    <div className="w-12 h-1 rounded-full bg-[var(--control-bg)] overflow-hidden flex justify-start">
      <div
        className={`h-full rounded-full ${getScoreBarColorClass(value)}`}
        style={{ width: `${Math.min(100, Math.max(4, value))}%` }}
      />
    </div>
  </div>
);

const VirtualSpacerRow: React.FC<{ colSpan: number; height: number }> = ({ colSpan, height }) => (
  <tr aria-hidden="true">
    <td colSpan={colSpan} style={{ height, padding: 0, border: 0 }} />
  </tr>
);

const OverallScoreBadge: React.FC<{
  score: number;
  title?: string;
  suffix?: string;
  className?: string;
}> = ({ score, title, suffix, className = '' }) => (
  <span
    title={title}
    className={`px-2 py-0.5 rounded font-mono font-bold text-[11.5px] tabular-nums whitespace-nowrap ${getScoreBadgeClass(score)} ${className}`.trim()}
  >
    <bdi dir="ltr">{Number.isInteger(score) ? score.toFixed(1) : score}</bdi>
    {suffix}
  </span>
);

const WarmLatencyCell: React.FC<{
  warmMs: number;
  detail: string;
  compact?: boolean;
}> = ({ warmMs, detail, compact = false }) => {
  const detailParts = compact ? detail.split(' • ') : [detail];
  return (
    <td
      className={
        compact
          ? 'py-2 px-1.5 font-mono text-[10.5px] text-[var(--fg)] tabular-nums min-w-[82px]'
          : 'py-2.5 px-2 tabular-nums min-w-[104px] whitespace-nowrap'
      }
    >
      <div className="flex flex-col leading-tight gap-0.5">
        <span className={compact ? 'font-bold whitespace-nowrap' : 'font-mono font-bold text-[var(--fg-heading)]'}>
          <bdi dir="ltr">{warmMs} ms</bdi>
        </span>
        {detailParts.map((part, idx) => (
          <span
            key={idx}
            className={`${compact ? 'text-[9.5px]' : 'text-[10px]'} text-[var(--fg-dim)] whitespace-nowrap`}
          >
            <bdi dir="ltr">{part}</bdi>
          </span>
        ))}
      </div>
    </td>
  );
};

const InspectEngineButton: React.FC<{
  testId: string;
  title: string;
  label: string;
  onClick: () => void;
}> = ({ testId, title, label, onClick }) => (
  <button
    type="button"
    data-testid={testId}
    onClick={onClick}
    title={title}
    className="px-2 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[10px] font-bold text-[var(--fg-heading)] inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
  >
    <Activity size={11} className="text-[var(--accent)]" />
    <span>{label}</span>
  </button>
);

export const ChartsMatrixTab: React.FC<ChartsMatrixTabProps> = ({
  matrixMode,
  onChangeMatrixMode,
  statusFilter,
  onChangeStatusFilter,
  searchQuery,
  onChangeSearchQuery,
  sortColumn,
  onSort,
  testedOcrCount,
  testedTranslatorCount,
  radarAxes,
  radarSeries,
  scatterPoints,
  comparedOcrIds,
  comparedTranslatorIds,
  onToggleComparedOcr,
  onToggleComparedTranslator,
  filteredOcrList,
  filteredTranslatorList,
  testingEngineId,
  isBatchRunning,
  onStopTest,
  isStopping = false,
  onTestSingleOcr,
  onTestSingleTranslator,
  getLiveOcrConsistency,
  getActiveExecutionProfile,
  renderPendingStatusBadge,
  getTestActionLabel,
  includeSimulated = false,
  onToggleIncludeSimulated,
  onInspectEngine,
  onOpenHeadToHeadDiff,
  onNavigateSettings,
}) => {
  const { t } = useTranslation();
  const [tableViewMode, setTableViewMode] = useState<'simple' | 'expert'>('simple');
  const [ocrDeviceFilter, setOcrDeviceFilter] = useState<'all' | OcrDeviceBucket>('all');
  const [showHeatmap, setShowHeatmap] = useState<boolean>(true);
  const sortThClass = (col: string) =>
    `py-2 px-2 cursor-pointer transition-colors ${
      sortColumn === col
        ? 'text-[var(--accent)] font-extrabold'
        : 'hover:text-[var(--fg)]'
    }`;

  // Compute real counts per status for the active domain so 0-count chips never clutter UI
  const statusCounts = useMemo(() => {
    void testedOcrCount;
    void testedTranslatorCount;
    const source =
      matrixMode === 'ocr' ? OCR_ENGINE_BENCHMARKS : TRANSLATOR_ENGINE_BENCHMARKS;
    const counts: Record<string, number> = {
      all: source.length,
      tested: 0,
      failed: 0,
      missing_config: 0,
      cloudflare_captcha: 0,
      script_bug: 0,
      pending: 0,
    };
    for (const item of source) {
      if (item.tested) {
        counts.tested += 1;
      } else {
        if (item.failedOnUserPc) counts.failed += 1;
        else counts.pending += 1;
        const cat = classifyBenchmarkError(item.pendingReason, item.failedOnUserPc).category;
        if (cat in counts) counts[cat] += 1;
      }
    }
    return counts;
  }, [matrixMode, testedOcrCount, testedTranslatorCount]);

  const filterChips = useMemo(
    () =>
      (
        [
          { id: 'all', label: t('benchmarks.filterAll', { defaultValue: 'All' }) },
          { id: 'tested', label: t('benchmarks.testedCount', { defaultValue: 'Tested' }) },
          { id: 'missing_config', label: t('benchmarks.filterConfig', { defaultValue: 'Requires config' }) },
          { id: 'cloudflare_captcha', label: t('benchmarks.filterCloudflare', { defaultValue: 'Cloudflare / CAPTCHA' }) },
          { id: 'script_bug', label: t('benchmarks.filterScriptBug', { defaultValue: 'Script bug' }) },
          { id: 'pending', label: t('benchmarks.filterPending', { defaultValue: 'Pending test' }) },
        ] as const
      ).filter((chip) => chip.id === 'all' || chip.id === 'tested' || (statusCounts[chip.id] || 0) > 0),
    [statusCounts, t]
  );

  const hardwareFilteredOcrList = useMemo(
    () =>
      ocrDeviceFilter === 'all'
        ? filteredOcrList
        : filteredOcrList.filter((e) => e.deviceBucket === ocrDeviceFilter),
    [filteredOcrList, ocrDeviceFilter]
  );

  const ocrPartition = useMemo(
    () => splitEnginesByTested(hardwareFilteredOcrList),
    [hardwareFilteredOcrList]
  );
  const translatorPartition = useMemo(
    () => splitEnginesByTested(filteredTranslatorList),
    [filteredTranslatorList]
  );

  const ocrRows = useMemo(
    () => [...ocrPartition.tested, ...ocrPartition.pending],
    [ocrPartition]
  );
  const translatorRows = useMemo(
    () => [...translatorPartition.tested, ...translatorPartition.pending],
    [translatorPartition]
  );

  const matrixScrollRef = useRef<HTMLDivElement | null>(null);
  const MATRIX_ROW_HEIGHT = 64;
  const activeRowsCount = matrixMode === 'ocr' ? ocrRows.length : translatorRows.length;
  const matrixVirtual = useVirtualList({
    containerRef: matrixScrollRef,
    itemCount: activeRowsCount,
    itemHeight: MATRIX_ROW_HEIGHT,
    overscan: 6,
    threshold: 28,
  });
  const topSpacerHeight = matrixVirtual.offsetTop;
  const bottomSpacerHeight = Math.max(
    0,
    matrixVirtual.totalHeight - matrixVirtual.offsetTop - matrixVirtual.visibleCount * MATRIX_ROW_HEIGHT
  );

  const visibleOcrRows = useMemo(
    () =>
      matrixMode === 'ocr'
        ? matrixVirtual.isVirtualized
          ? matrixVirtual.endIndex >= matrixVirtual.startIndex
            ? ocrRows.slice(matrixVirtual.startIndex, matrixVirtual.endIndex + 1)
            : []
          : ocrRows
        : [],
    [matrixMode, ocrRows, matrixVirtual.isVirtualized, matrixVirtual.startIndex, matrixVirtual.endIndex]
  );
  const visibleTranslatorRows = useMemo(
    () =>
      matrixMode === 'translator'
        ? matrixVirtual.isVirtualized
          ? matrixVirtual.endIndex >= matrixVirtual.startIndex
            ? translatorRows.slice(matrixVirtual.startIndex, matrixVirtual.endIndex + 1)
            : []
          : translatorRows
        : [],
    [matrixMode, translatorRows, matrixVirtual.isVirtualized, matrixVirtual.startIndex, matrixVirtual.endIndex]
  );

  const heatmapMatrix = useMemo(() => {
    void testedOcrCount;
    void testedTranslatorCount;
    return buildLanguageDomainHeatmap(matrixMode, { includeSimulated });
  }, [matrixMode, includeSimulated, testedOcrCount, testedTranslatorCount]);

  const hasAnyTranslatorContrastive = useMemo(
    () =>
      translatorRows.some(
        (e) => e.contrastiveScore !== null && e.contrastiveScore !== undefined
      ),
    [translatorRows]
  );

  const excludedLayoutDetectorsCount = useMemo(
    () =>
      matrixMode === 'ocr'
        ? OCR_ENGINE_BENCHMARKS.filter((o) => o.tested && o.role === 'layout_detector').length
        : 0,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [matrixMode, testedOcrCount]
  );

  const handleTriggerDiff = () => {
    if (!onOpenHeadToHeadDiff) return;
    if (matrixMode === 'ocr') {
      const tested = ocrPartition.tested;
      const engineA = comparedOcrIds[0] || tested[0]?.id || 'windows_ocr';
      const engineB =
        comparedOcrIds.find((id) => id !== engineA) ||
        tested.find((e) => e.id !== engineA)?.id ||
        engineA;
      onOpenHeadToHeadDiff('ocr', engineA, engineB);
    } else {
      const tested = translatorPartition.tested;
      const engineA = comparedTranslatorIds[0] || tested[0]?.id || 'GoogleFree';
      const engineB =
        comparedTranslatorIds.find((id) => id !== engineA) ||
        tested.find((e) => e.id !== engineA)?.id ||
        engineA;
      onOpenHeadToHeadDiff('translator', engineA, engineB);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Mode & Filter Bar */}
      <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            data-testid="matrix-mode-ocr"
            onClick={() => onChangeMatrixMode('ocr')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors border ${
              matrixMode === 'ocr'
                ? 'bg-[var(--panel)] border-[var(--border-strong)] text-[var(--fg-heading)] shadow-xs'
                : 'bg-[var(--control-bg)] border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)]'
            }`}
          >
            <Eye size={14} className={matrixMode === 'ocr' ? 'text-[var(--accent)]' : ''} />
            <span>
              {t('benchmarks.ocrEnginesCount', { defaultValue: 'OCR Engines' })} ({testedOcrCount}/{OCR_ENGINE_BENCHMARKS.length})
            </span>
          </button>

          <button
            type="button"
            data-testid="matrix-mode-translator"
            onClick={() => onChangeMatrixMode('translator')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors border ${
              matrixMode === 'translator'
                ? 'bg-[var(--panel)] border-[var(--border-strong)] text-[var(--fg-heading)] shadow-xs'
                : 'bg-[var(--control-bg)] border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)]'
            }`}
          >
            <Globe size={14} className={matrixMode === 'translator' ? 'text-[var(--accent)]' : ''} />
            <span>
              {t('benchmarks.translatorsCount', { defaultValue: 'Translators' })} ({testedTranslatorCount}/{TRANSLATOR_ENGINE_BENCHMARKS.length})
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {matrixMode === 'ocr' && (
            <div className="flex items-center gap-1 pe-2 border-e border-[var(--border)]">
              <span className="text-[10px] font-semibold text-[var(--fg-dim)] me-0.5">
                {t('benchmarks.filterHardwareLabel', { defaultValue: 'Hardware:' })}
              </span>
              {(
                [
                  { id: 'all', label: t('benchmarks.filterAll', { defaultValue: 'All' }) },
                  { id: 'gpu', label: 'GPU' },
                  { id: 'cpu', label: 'CPU' },
                  { id: 'cloud', label: 'Cloud' },
                ] as const
              ).map((hw) => (
                <button
                  key={hw.id}
                  type="button"
                  data-testid={`ocr-device-filter-${hw.id}`}
                  onClick={() => setOcrDeviceFilter(hw.id)}
                  className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border cursor-pointer transition-colors ${
                    ocrDeviceFilter === hw.id
                      ? 'bg-[var(--panel)] border-[var(--border-strong)] text-[var(--fg-heading)]'
                      : 'bg-[var(--control-bg)] border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  {hw.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1">
            {matrixMode === 'ocr' && (
              <span className="text-[10px] font-semibold text-[var(--fg-dim)] me-0.5">
                {t('benchmarks.filterStatusLabel', { defaultValue: 'Status:' })}
              </span>
            )}
            {filterChips.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => onChangeStatusFilter(st.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                  statusFilter === st.id
                    ? 'bg-[var(--panel)] border-[var(--border-strong)] text-[var(--fg-heading)] font-semibold'
                    : 'bg-[var(--control-bg)] border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search
              size={13}
              className="absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onChangeSearchQuery(e.target.value)}
              placeholder={t('benchmarks.matrixSearchPlaceholder', {
                defaultValue: 'Search engine...',
              })}
              aria-label={t('benchmarks.matrixSearchPlaceholder', {
                defaultValue: 'Search engine...',
              })}
              className="ps-7 pe-3 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11.5px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)] w-40"
            />
          </div>
        </div>
      </div>

      {/* Charts Row: Radar & Scatter */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-5 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radar size={15} className="text-[var(--accent)]" />
              <h3 className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.radarTitle', {
                  count: radarSeries.length,
                  defaultValue: `Profile Comparison (${radarSeries.length})`,
                })}
              </h3>
            </div>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              {t('benchmarks.radarClickHint', { defaultValue: 'Click table rows (max 4)' })}
            </span>
          </div>

          <EngineRadarChart axes={radarAxes} series={radarSeries} />
        </div>

        <div className="lg:col-span-7 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock size={15} className="text-[var(--accent)]" />
              <h3 className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.scatterTitle', {
                  defaultValue: 'Quality vs Response Latency (ms)',
                })}
              </h3>
            </div>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              {t('benchmarks.scatterCornerHint', {
                defaultValue: 'Top-left = fast & high quality',
              })}
            </span>
          </div>

          <LatencyQualityScatterChart
            points={scatterPoints}
            onSelectPoint={(id) =>
              matrixMode === 'ocr'
                ? onToggleComparedOcr(id)
                : onToggleComparedTranslator(id)
            }
          />
        </div>
      </div>

      {/* Matrix Table */}
      <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-2 overflow-x-auto">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex flex-col gap-0.5">
            <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
              {matrixMode === 'ocr'
                ? t('benchmarks.matrixOcrTableTitle', { defaultValue: 'OCR Engine Matrix' })
                : t('benchmarks.matrixTranslatorTableTitle', {
                    defaultValue: 'Translator Engine Matrix',
                  })}
            </h3>
            <span className="text-[11px] text-[var(--fg-dim)]">
              {t('benchmarks.matrixTableSubtitle', {
                defaultValue:
                  'Authentic measurements only. Select up to 4 tested engines to compare on the radar chart.',
              })}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenHeadToHeadDiff && (
              <button
                type="button"
                data-testid="matrix-open-diff-btn"
                onClick={handleTriggerDiff}
                className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[11px] font-bold text-[var(--fg-heading)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <GitCompare size={13} />
                <span>{t('benchmarks.compareAbBtn', { defaultValue: 'Compare A ↔ B' })}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="toggle-heatmap-btn"
              onClick={() => setShowHeatmap((v) => !v)}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                showHeatmap
                  ? 'bg-[var(--panel)] border-[var(--border-strong)] text-[var(--fg-heading)]'
                  : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              <Grid3X3 size={13} />
              <span>{t('benchmarks.heatmapToggleBtn', { defaultValue: 'Language & Domain Map' })}</span>
            </button>

            {onToggleIncludeSimulated && (
              <div
                data-testid="matrix-include-simulated-label"
                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] font-medium text-[var(--fg)]"
              >
                <Switch
                  checked={includeSimulated}
                  onChange={onToggleIncludeSimulated}
                  aria-label={t('benchmarks.includeSimulatedToggle', {
                    defaultValue: 'Include browser simulations (Mock)',
                  })}
                />
                <span>
                  {t('benchmarks.includeSimulatedToggle', {
                    defaultValue: 'Include browser simulations (Mock)',
                  })}
                </span>
              </div>
            )}

            {/* Simple vs Expert Toggle */}
            <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--control-bg)] p-0.5 text-[11px]">
              <button
                type="button"
                data-testid="matrix-view-simple"
                onClick={() => setTableViewMode('simple')}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                  tableViewMode === 'simple'
                    ? 'bg-[var(--panel)] text-[var(--fg-heading)] shadow-xs border border-[var(--border-strong)]'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)] border border-transparent'
                }`}
              >
                {t('benchmarks.simpleView', { defaultValue: 'Simple view' })}
              </button>
              <button
                type="button"
                data-testid="matrix-view-expert"
                onClick={() => setTableViewMode('expert')}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                  tableViewMode === 'expert'
                    ? 'bg-[var(--panel)] text-[var(--fg-heading)] shadow-xs border border-[var(--border-strong)]'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)] border border-transparent'
                }`}
              >
                {t('benchmarks.expertView', { defaultValue: 'Expert view' })}
              </button>
            </div>
          </div>
        </div>

        <div
          ref={matrixScrollRef}
          onScroll={matrixVirtual.onScroll}
          className={matrixVirtual.isVirtualized ? 'max-h-[68vh] overflow-auto' : 'overflow-x-auto'}
        >
        {matrixMode === 'ocr' ? (
          <table className={`w-full text-start border-collapse ${tableViewMode === 'expert' ? 'min-w-[1040px]' : 'min-w-[760px]'}`}>
            <thead>
              <tr className="border-b border-[var(--border)] text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                <th className="py-2 px-2 min-w-[230px]">
                  {t('benchmarks.ocrLabel', { defaultValue: 'OCR Engine' })}
                </th>
                <th
                  className={`${sortThClass('overallScore')} whitespace-nowrap`}
                  onClick={() => onSort('overallScore')}
                >
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    {t('benchmarks.colOverall', { defaultValue: 'Overall' })} <ArrowUpDown size={11} />
                    <HelpTip
                      text={t('benchmarks.charts.ocrOverallHelpTip')}
                      size={11}
                    />
                  </span>
                </th>
                {tableViewMode === 'simple' ? (
                  <>
                    <th
                      className={sortThClass('textAccuracy')}
                      onClick={() => onSort('textAccuracy')}
                    >
                      {t('benchmarks.metricRecognition', { defaultValue: 'Recognition' })}
                    </th>
                    <th
                      className={sortThClass('warmP50Ms')}
                      onClick={() => onSort('warmP50Ms')}
                    >
                      {t('benchmarks.metricSpeed', { defaultValue: 'Speed' })}
                    </th>
                    <th
                      className={sortThClass('ghostingFree')}
                      onClick={() => onSort('ghostingFree')}
                    >
                      {t('benchmarks.metricBgClean', { defaultValue: 'Background' })}
                    </th>
                    <th className="py-2 px-2">
                      {t('benchmarks.colCost', { defaultValue: 'Cost / Value' })}
                    </th>
                  </>
                ) : (
                  <>
                    <th
                      className={sortThClass('textAccuracy')}
                      onClick={() => onSort('textAccuracy')}
                    >
                      <span className="inline-flex items-center gap-1">
                        {t('benchmarks.radarAxisAccuracy', { defaultValue: 'Recognition' })}{' '}
                        <HelpTip text={t('benchmarks.charts.cerHelpTip')} size={11} />
                      </span>
                    </th>
                    <th
                      className={sortThClass('boundsIoU')}
                      onClick={() => onSort('boundsIoU')}
                    >
                      <span className="inline-flex items-center gap-1">
                        IoU <HelpTip text={t('benchmarks.charts.iouHelpTip')} size={11} />
                      </span>
                    </th>
                    <th
                      className={sortThClass('ghostingFree')}
                      onClick={() => onSort('ghostingFree')}
                    >
                      {t('benchmarks.radarAxisGhosting', { defaultValue: 'No Ghosting' })}
                    </th>
                    <th
                      className={sortThClass('layoutFit')}
                      onClick={() => onSort('layoutFit')}
                    >
                      {t('benchmarks.inspectorLayoutKpi', { defaultValue: 'Layout' })}
                    </th>
                    <th
                      className={sortThClass('cjkSupport')}
                      onClick={() => onSort('cjkSupport')}
                    >
                      CJK
                    </th>
                    <th
                      className={sortThClass('separationScore')}
                      onClick={() => onSort('separationScore')}
                    >
                      Sep.
                    </th>
                    <th className="py-2 px-2 whitespace-nowrap">
                      {t('benchmarks.colEmptyFp', { defaultValue: 'Bg clean' })}
                    </th>
                    <th
                      className={`${sortThClass('warmP50Ms')} min-w-[86px]`}
                      onClick={() => onSort('warmP50Ms')}
                    >
                      Warm P50 / P99
                    </th>
                  </>
                )}
                <th className="py-2 px-2 text-end min-w-[118px] whitespace-nowrap sticky end-0 z-10 bg-[var(--panel)] border-s border-[var(--border)]/45">
                  {t('benchmarks.colAction', { defaultValue: 'Action' })}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]/60 text-[12px]">
              {matrixVirtual.isVirtualized && topSpacerHeight > 0 && (
                <VirtualSpacerRow colSpan={tableViewMode === 'simple' ? 7 : 11} height={topSpacerHeight} />
              )}
              {visibleOcrRows.map((e) => {
                const isCompared = comparedOcrIds.includes(e.id);
                const consistency = getLiveOcrConsistency(e);
                const activeProf = getActiveExecutionProfile(e.id);
                const warmMs = e.warmP50Ms || e.avgLatencyMs;
                const speedVerdict = formatSpeedVerdict(warmMs);
                const accVerdict = formatAccuracyVerdict(e.scores.textAccuracy);
                const ocrCost = estimateEngineCost({
                  engineId: e.id,
                  kind: 'ocr',
                  qualityScore: e.overallScore,
                  category: e.category,
                });

                return (
                  <tr
                    key={e.id}
                    onClick={() => e.tested && onToggleComparedOcr(e.id)}
                    className={`transition-colors ${
                      e.tested ? 'cursor-pointer' : 'opacity-90'
                    } ${
                      isCompared
                        ? 'bg-[var(--accent)]/10 hover:bg-[var(--accent)]/15'
                        : 'hover:bg-[var(--panel-hover)]'
                    }`}
                  >
                    <td className="py-2.5 px-2 min-w-[230px]">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          disabled={!e.tested}
                          checked={e.tested && isCompared}
                          onChange={() => {}}
                          aria-label={t('benchmarks.compareRadarAria', { name: e.name })}
                          className="accent-[var(--accent)] cursor-pointer disabled:opacity-30"
                        />
                        <EngineIcon id={e.id} size={16} />
                        <div className="flex flex-col">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-[var(--fg-heading)]">
                              {t(`benchmarks.ocrName.${e.id.replace(/:/g, '_')}`, { defaultValue: e.name })}
                            </span>
                            <span
                              data-testid={`matrix-ocr-bucket-${e.id}`}
                              className={`text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded border ${
                                e.deviceBucket === 'gpu'
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                  : e.deviceBucket === 'cloud'
                                    ? 'bg-purple-500/20 text-purple-200 border-purple-400/45'
                                    : 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                              }`}
                            >
                              {e.deviceBucket}
                            </span>
                            {e.tested && !e.hasGeometryData && (
                              <span
                                data-testid={`ocr-text-only-badge-${e.id}`}
                                className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded border bg-amber-500/15 text-amber-300 border-amber-500/35"
                              >
                                {t('benchmarks.textOnlyBadge', { defaultValue: 'Text only' })}
                              </span>
                            )}
                            {e.tested && (
                              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                {e.provenanceLabel && (
                                  <span
                                    data-testid={`ocr-provenance-${e.id}`}
                                    className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                                      e.isSimulated
                                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                        : e.provenanceKind === 'user_pc_live'
                                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                          : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                                    }`}
                                  >
                                    {e.provenanceLabel}
                                  </span>
                                )}
                                <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                                  {e.testedScenesCount}/{e.totalScenesCount}
                                </span>
                              </span>
                            )}
                            {e.tested && e.similarToOcrId && (
                              <button
                                type="button"
                                data-testid={`ocr-similarity-badge-${e.id}`}
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  onInspectEngine?.('ocr', e.id);
                                }}
                                title={t('benchmarks.charts.ocrSimilarityTooltip', {
                                  pct: e.ocrSimilarityPct ?? 95,
                                  target: e.similarToOcrId,
                                  defaultValue:
                                    '{{pct}}% identical readings vs {{target}}. Open evidence.',
                                })}
                                className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/40 hover:bg-purple-500/30 cursor-pointer"
                              >
                                {t('benchmarks.charts.similarOcrBadge', {
                                  pct: e.ocrSimilarityPct,
                                  defaultValue: 'Similar OCR: {{pct}}%',
                                })}
                              </button>
                            )}
                            {e.tested && e.isTailUnstable && (
                              <span
                                data-testid={`ocr-tail-badge-${e.id}`}
                                title={e.tailSeverityLabel}
                                className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40"
                              >
                                {t('benchmarks.charts.unstableP95Badge', {
                                  ratio: e.tailLatencyRatio,
                                  defaultValue: 'Unstable P95 ({{ratio}}×)',
                                })}
                              </span>
                            )}
                            {consistency.warningKind === 'device_mismatch' && (
                              <span
                                title={consistency.message || undefined}
                                className="text-[9.5px] font-mono text-amber-300 font-semibold"
                              >
                                ({(consistency.recordedDevice || 'cpu').toUpperCase()}≠{activeProf.device.toUpperCase()})
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-[var(--fg-dim)] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span>{t(`benchmarks.ocrBadge.${e.id.replace(/:/g, '_')}`, { defaultValue: e.badge })}</span>
                            {e.tested && consistency.missingCount > 0 && (
                              <button
                                type="button"
                                disabled={Boolean(testingEngineId) || isBatchRunning}
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  void onTestSingleOcr(e.id, undefined, false, { onlyMissing: true });
                                }}
                                className="px-1.5 py-0.2 rounded bg-sky-500/12 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-[9.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                              >
                                {t('benchmarks.fillMissingScenesBtn', {
                                  count: consistency.missingCount,
                                  defaultValue: `Missing (${consistency.missingCount})`,
                                })}
                              </button>
                            )}
                            {tableViewMode === 'expert' && e.tested && e.syntheticScore !== undefined && (
                              <span className="font-mono text-[9.5px] text-[var(--fg-dim)]">
                                {`• Audit ${e.pixelAuditScenesCount ?? 0}/12`}
                              </span>
                            )}
                          </span>
                        </div>
                      </div>
                    </td>

                    {e.tested ? (
                      tableViewMode === 'simple' ? (
                        <>
                          <td className="py-2.5 px-2">
                            <OverallScoreBadge
                              score={e.overallScore}
                              title={e.scoreAttribution?.formulaSummary}
                              suffix={` ${t('benchmarks.ptsShort', { defaultValue: 'pts' })}`}
                            />
                          </td>
                          <td className="py-2.5 px-2 tabular-nums whitespace-nowrap">
                            <div className="flex items-center gap-2 whitespace-nowrap">
                              <MetricBarCell value={e.scores.textAccuracy} />
                              <span className="text-[10.5px] text-[var(--fg-dim)]">
                                {t(accVerdict.labelKey, { defaultValue: accVerdict.defaultLabel })}
                              </span>
                            </div>
                          </td>
                          <WarmLatencyCell
                            warmMs={warmMs}
                            detail={t(speedVerdict.labelKey, { defaultValue: speedVerdict.defaultLabel })}
                          />
                          <td className="py-2.5 px-2">
                            {e.hasGeometryData ? (
                              <MetricBarCell value={e.scores.ghostingFree} />
                            ) : (
                              <span
                                title={t('benchmarks.naNoBoxes')}
                                className="text-[11px] font-mono text-[var(--fg-dim)] whitespace-nowrap"
                              >
                                {t('benchmarks.notApplicableShort', { defaultValue: 'n/a' })}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 font-mono text-[10.5px] tabular-nums whitespace-nowrap">
                            <span
                              title={t('benchmarks.costTooltip', {
                                defaultValue:
                                  'Estimated API cost based on 180 HUD frames/h or 1 full movie SRT.',
                              })}
                              className={`px-1.5 py-0.5 rounded border font-bold ${
                                ocrCost.isFree
                                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                  : 'bg-amber-500/12 text-amber-300 border-amber-500/35'
                              }`}
                            >
                              {ocrCost.isFree
                                ? ocrCost.tier === 'free_offline'
                                  ? t('benchmarks.costFreeOffline', { defaultValue: '$0 (Offline)' })
                                  : t('benchmarks.costFreeWeb', { defaultValue: '$0 (Free)' })
                                : `${formatUsdEstimate(ocrCost.usdPerHourLiveHud)}/h`}
                            </span>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-2 px-2">
                            <div className="flex flex-col gap-0.5">
                              <OverallScoreBadge score={e.overallScore} className="w-fit" />
                              {e.syntheticScore !== undefined && (
                                <div className="flex flex-col leading-tight text-[9px] font-mono text-[var(--fg-dim)] tabular-nums">
                                  <span className="whitespace-nowrap">Syn {e.syntheticScore}</span>
                                  <span className="whitespace-nowrap">
                                    RW{' '}
                                    {e.realWorldScore !== null && e.realWorldScore !== undefined
                                      ? `${e.realWorldScore}`
                                      : '—'}
                                  </span>
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-2"><MetricBarCell value={e.scores.textAccuracy} /></td>
                          <td className="py-2 px-2">
                            {e.hasGeometryData ? (
                              <MetricBarCell value={e.scores.boundsIoU} />
                            ) : (
                              <span
                                data-testid={`matrix-ocr-na-bounds-${e.id}`}
                                className="text-[10px] font-mono text-amber-300 font-semibold whitespace-nowrap"
                              >
                                  {t('benchmarks.naNoBoxes')}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2">
                            <div className="flex flex-col gap-0.5">
                              <MetricBarCell value={e.scores.ghostingFree} />
                              {e.avgPixelPsnrDb !== null && e.avgPixelPsnrDb !== undefined && (
                                <span className="text-[9px] font-mono text-sky-300 tabular-nums">
                                  PSNR {e.avgPixelPsnrDb}dB • SSIM {e.avgPixelSsimPct}%
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-2"><MetricBarCell value={e.scores.layoutFit} /></td>
                          <td className="py-2 px-2"><MetricBarCell value={e.scores.cjkSupport} /></td>
                          <td className="py-2 px-2"><MetricBarCell value={e.separationScore ?? 100} /></td>
                          <td className="py-2 px-2 font-mono text-[11px] tabular-nums whitespace-nowrap">
                            {(e.emptyFrameTestedCount ?? 0) > 0 && e.emptyFrameCleanScore !== null ? (
                              <span
                                className={`whitespace-nowrap font-bold ${
                                  (e.emptyFrameCleanScore ?? 0) >= 75
                                    ? 'text-emerald-300'
                                    : (e.emptyFrameCleanScore ?? 0) >= 55
                                      ? 'text-amber-300'
                                      : 'text-rose-200'
                                }`}
                              >
                                {e.emptyFrameCleanScore}% ({e.falsePositiveCount} FP)
                              </span>
                            ) : (
                              <span className="text-[var(--fg-dim)]">—</span>
                            )}
                          </td>
                          <WarmLatencyCell
                            warmMs={warmMs}
                            compact
                            detail={
                              e.hasColdStartOutlier && e.coldStartMs
                                ? `Cold ${(e.coldStartMs / 1000).toFixed(1)}s • P99 ${e.p99LatencyMs ?? e.p95LatencyMs} ms`
                                : `${t('benchmarks.avgShort')} ${e.avgLatencyMs} • P99 ${e.p99LatencyMs ?? e.p95LatencyMs} ms`
                            }
                          />
                        </>
                      )
                    ) : (
                      <td colSpan={tableViewMode === 'simple' ? 5 : 9} className="py-2 px-2">
                        {renderPendingStatusBadge(e)}
                      </td>
                    )}

                    <td
                      className={`py-2 px-2 text-end min-w-[118px] whitespace-nowrap sticky end-0 z-10 border-s border-[var(--border)]/45 ${
                        isCompared
                          ? 'bg-[color-mix(in_srgb,var(--accent)_10%,var(--panel))]'
                          : 'bg-[var(--panel)]'
                      }`}
                      onClick={(ev) => ev.stopPropagation()}
                    >
                      <div className="inline-flex flex-nowrap items-center justify-end gap-1.5 whitespace-nowrap">
                        {e.tested && onInspectEngine && (
                          <InspectEngineButton
                            testId={`inspect-ocr-${e.id}`}
                            onClick={() => onInspectEngine('ocr', e.id)}
                            title={t('benchmarks.fullDiagnosticsBtn', {
                              defaultValue: 'Full diagnostics & worst cases',
                            })}
                            label={t('benchmarks.diagnosis', { defaultValue: 'Diagnostics' }).replace(':', '')}
                          />
                        )}
                        {!e.tested &&
                        onNavigateSettings &&
                        classifyBenchmarkError(e.pendingReason, e.failedOnUserPc).category === 'missing_config' ? (
                          <button
                            type="button"
                            data-testid={`test-ocr-${e.id}`}
                            onClick={onNavigateSettings}
                            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[10.5px] font-semibold text-[var(--fg-heading)] cursor-pointer transition-colors whitespace-nowrap"
                          >
                            {t('benchmarks.configureBtn', { defaultValue: 'Configure' })}
                          </button>
                        ) : (
                          <BenchmarkTestButton
                            engineId={e.id}
                            testingEngineId={testingEngineId}
                            isStopping={isStopping}
                            isBatchRunning={isBatchRunning}
                            testActionLabel={getTestActionLabel(e)}
                            onTest={() => onTestSingleOcr(e.id)}
                            onStopTest={onStopTest}
                            data-testid={`test-ocr-${e.id}`}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {matrixVirtual.isVirtualized && bottomSpacerHeight > 0 && (
                <VirtualSpacerRow colSpan={tableViewMode === 'simple' ? 7 : 11} height={bottomSpacerHeight} />
              )}
            </tbody>
          </table>
        ) : (
          <table className={`w-full text-start border-collapse ${tableViewMode === 'expert' ? 'min-w-[1060px]' : 'min-w-[760px]'}`}>
            <thead>
              <tr className="border-b border-[var(--border)] text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                <th className="py-2 px-2 min-w-[230px]">
                  {t('benchmarks.translatorLabel', { defaultValue: 'Translator' })}
                </th>
                <th
                  className={`${sortThClass('overallScore')} whitespace-nowrap`}
                  onClick={() => onSort('overallScore')}
                >
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    {t('benchmarks.colOverall', { defaultValue: 'Overall' })} <ArrowUpDown size={11} />
                    <HelpTip
                      text={t('benchmarks.charts.translatorOverallHelpTip')}
                      size={11}
                    />
                  </span>
                </th>
                {tableViewMode === 'simple' ? (
                  <>
                    <th
                      className={sortThClass('supportedQualityScore')}
                      onClick={() => onSort('supportedQualityScore')}
                    >
                      {t('benchmarks.metricTranslationQuality', {
                        defaultValue: 'Translation quality',
                      })}
                    </th>
                    <th
                      className={sortThClass('warmP50Ms')}
                      onClick={() => onSort('warmP50Ms')}
                    >
                      {t('benchmarks.metricSpeed', { defaultValue: 'Speed' })}
                    </th>
                    <th
                      className={sortThClass('hudLengthFit')}
                      onClick={() => onSort('hudLengthFit')}
                    >
                      {t('benchmarks.metricHudFit', { defaultValue: 'HUD fit' })}
                    </th>
                    <th className="py-2 px-2">
                      {t('benchmarks.colCost', { defaultValue: 'Cost / Value' })}
                    </th>
                  </>
                ) : (
                  <>
                    <th
                      className={sortThClass('supportedQualityScore')}
                      onClick={() => onSort('supportedQualityScore')}
                    >
                      {t('benchmarks.metricTranslationQuality', { defaultValue: 'Pair quality' })}
                    </th>
                    <th
                      className={sortThClass('reliabilityScore')}
                      onClick={() => onSort('reliabilityScore')}
                    >
                      {t('benchmarks.coverageShort', { defaultValue: 'Coverage' })}
                    </th>
                    <th
                      className={sortThClass('contextualQuality')}
                      onClick={() => onSort('contextualQuality')}
                    >
                      <bdi dir="ltr">chrF++</bdi>
                    </th>
                    <th
                      className={sortThClass('domainTerminology')}
                      onClick={() => onSort('domainTerminology')}
                    >
                      {t('benchmarks.radarAxisTerms', { defaultValue: 'Terminology' })}
                    </th>
                    <th
                      className={sortThClass('hudLengthFit')}
                      onClick={() => onSort('hudLengthFit')}
                    >
                      {t('benchmarks.metricHudFit', { defaultValue: 'HUD fit' })}
                    </th>
                    <th
                      className={sortThClass('formattingPreservation')}
                      onClick={() => onSort('formattingPreservation')}
                    >
                      {t('benchmarks.radarAxisAss', { defaultValue: 'ASS/SRT' })}
                    </th>
                    <th
                      className={sortThClass('asianLanguages')}
                      onClick={() => onSort('asianLanguages')}
                    >
                      JA / ZH / KO
                    </th>
                    {hasAnyTranslatorContrastive && (
                      <th className="py-2 px-2 whitespace-nowrap">
                        {t('benchmarks.contrastiveShort', { defaultValue: 'Contrast.' })}
                      </th>
                    )}
                    <th
                      className={`${sortThClass('warmP50Ms')} min-w-[86px]`}
                      onClick={() => onSort('warmP50Ms')}
                    >
                      Warm P50 / P99
                    </th>
                  </>
                )}
                <th className="py-2 px-2 text-end min-w-[118px] whitespace-nowrap sticky end-0 z-10 bg-[var(--panel)] border-s border-[var(--border)]/45">
                  {t('benchmarks.colAction', { defaultValue: 'Action' })}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]/60 text-[12px]">
              {matrixVirtual.isVirtualized && topSpacerHeight > 0 && (
                <VirtualSpacerRow
                  colSpan={tableViewMode === 'simple' ? 7 : hasAnyTranslatorContrastive ? 12 : 11}
                  height={topSpacerHeight}
                />
              )}
              {visibleTranslatorRows.map((e) => {
                const isCompared = comparedTranslatorIds.includes(e.id);
                const warmMs = e.warmP50Ms || e.avgLatencyMs;
                const speedVerdict = formatSpeedVerdict(warmMs);
                const qualVerdict = formatAccuracyVerdict(e.supportedQualityScore);
                const trCost = estimateEngineCost({
                  engineId: e.id,
                  kind: 'translator',
                  qualityScore: e.overallScore,
                  category: e.category,
                });

                return (
                  <tr
                    key={e.id}
                    onClick={() => e.tested && onToggleComparedTranslator(e.id)}
                    className={`transition-colors ${
                      e.tested ? 'cursor-pointer' : 'opacity-90'
                    } ${
                      isCompared
                        ? 'bg-[var(--accent)]/10 hover:bg-[var(--accent)]/15'
                        : 'hover:bg-[var(--panel-hover)]'
                    }`}
                  >
                    <td className="py-2.5 px-2 min-w-[230px]">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          disabled={!e.tested}
                          checked={e.tested && isCompared}
                          onChange={() => {}}
                          aria-label={t('benchmarks.compareRadarAria', { name: e.name })}
                          className="accent-[var(--accent)] cursor-pointer disabled:opacity-30"
                        />
                        <EngineIcon id={e.id} size={16} />
                        <div className="flex flex-col">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-[var(--fg-heading)]">
                              {t(`benchmarks.ocrName.${e.id.replace(/:/g, '_')}`, { defaultValue: e.name })}
                            </span>
                            {e.role === 'dictionary' && (
                              <span
                                data-testid={`translator-role-badge-${e.id}`}
                                className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/35"
                              >
                                {t('benchmarks.roleDictionaryBadge')}
                              </span>
                            )}
                            {e.crossLangScore !== null && e.crossLangScore !== undefined && (
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/35 tabular-nums">
                                Cross-Lang {e.crossLangScore}%
                              </span>
                            )}
                            {e.contrastiveScore !== null && e.contrastiveScore !== undefined && (
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 tabular-nums">
                                {t('benchmarks.contrastiveShort')} {e.contrastiveScore}%
                              </span>
                            )}
                            {e.cloneOfEngineId && (() => {
                              const cloneTarget =
                                TRANSLATOR_ENGINE_BENCHMARKS.find(
                                  (tr) => tr.id === e.cloneOfEngineId
                                )?.name.split(' (')[0] || e.cloneOfEngineId;
                              return (
                                <button
                                  type="button"
                                  data-testid={`translator-clone-badge-${e.id}`}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    onInspectEngine?.('translator', e.id);
                                  }}
                                  title={t('benchmarks.cloneTooltip', {
                                    pct: e.cloneOverlapPct ?? 100,
                                    engine: cloneTarget,
                                  })}
                                  className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 border border-rose-500/45 hover:bg-rose-500/35 cursor-pointer"
                                >
                                  {t('benchmarks.cloneBadge', {
                                    engine: cloneTarget,
                                    pct: e.cloneOverlapPct ?? 100,
                                  })}
                                </button>
                              );
                            })()}
                            {e.tested && e.isTailUnstable && (
                              <span
                                data-testid={`translator-tail-badge-${e.id}`}
                                title={e.tailSeverityLabel}
                                className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40"
                              >
                                {t('benchmarks.unstableP95Badge', { ratio: e.tailLatencyRatio })}
                              </span>
                            )}
                            {e.tested && e.provenanceLabel && (
                              <span
                                data-testid={`translator-provenance-${e.id}`}
                                className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                                  e.isSimulated
                                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                    : e.provenanceKind === 'user_pc_live'
                                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                      : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                                }`}
                              >
                                {e.provenanceLabel}
                              </span>
                            )}
                            {e.tested && tableViewMode !== 'expert' && (
                              <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                                {e.testedSamplesCount}/{e.totalSamplesCount}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-[var(--fg-dim)]">
                            {t(`benchmarks.translatorSpec.${e.id.replace(/:/g, '_')}`, {
                              defaultValue: e.specialization,
                            })}
                          </span>
                        </div>
                      </div>
                    </td>

                    {e.tested ? (
                      tableViewMode === 'simple' ? (
                        <>
                          <td className="py-2.5 px-2">
                            <OverallScoreBadge
                              score={e.overallScore}
                              title={e.scoreAttribution?.formulaSummary}
                              suffix={` ${t('benchmarks.ptsShort', { defaultValue: 'pts' })}`}
                            />
                          </td>
                          <td className="py-2.5 px-2 tabular-nums whitespace-nowrap">
                            <div className="flex items-center gap-2 whitespace-nowrap">
                              <MetricBarCell
                                value={e.supportedQualityScore}
                                suffix={` ${t('benchmarks.ptsShort', { defaultValue: 'pts' })}`}
                              />
                              <span className="text-[10.5px] text-[var(--fg-dim)]">
                                {t(qualVerdict.labelKey, { defaultValue: qualVerdict.defaultLabel })}
                              </span>
                            </div>
                          </td>
                          <WarmLatencyCell
                            warmMs={warmMs}
                            detail={t(speedVerdict.labelKey, { defaultValue: speedVerdict.defaultLabel })}
                          />
                          <td className="py-2.5 px-2">
                            <MetricBarCell value={e.scores.hudLengthFit} />
                          </td>
                          <td className="py-2.5 px-2 font-mono text-[10.5px] tabular-nums whitespace-nowrap">
                            <span
                              title={
                                trCost.isFree
                                  ? t('benchmarks.costTooltip', {
                                      defaultValue:
                                        'Estimated API cost based on 180 HUD frames/h or 1 full movie SRT.',
                                    })
                                  : `$${trCost.usdPer1MChars}/1M • ${formatUsdEstimate(trCost.usdPerSrtFile)}/SRT`
                              }
                              className={`px-1.5 py-0.5 rounded border font-bold ${
                                trCost.isFree
                                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                  : 'bg-amber-500/12 text-amber-300 border-amber-500/35'
                              }`}
                            >
                              {trCost.isFree
                                ? trCost.tier === 'free_offline'
                                  ? t('benchmarks.costFreeOffline', { defaultValue: '$0 (Offline)' })
                                  : t('benchmarks.costFreeWeb', { defaultValue: '$0 (Free)' })
                                : `${formatUsdEstimate(trCost.usdPerSrtFile)}/SRT`}
                            </span>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-2 px-2">
                            <OverallScoreBadge score={e.overallScore} />
                          </td>
                          <td className="py-2 px-2">
                            <MetricBarCell
                              value={e.supportedQualityScore}
                              suffix={` ${t('benchmarks.ptsShort', { defaultValue: 'pts' })}`}
                            />
                          </td>
                          <td className="py-2 px-2 font-mono text-[11px] tabular-nums text-sky-200 font-semibold">
                            {e.scores.reliabilityScore}% ({e.testedSamplesCount}/{e.totalSamplesCount})
                          </td>
                          <td className="py-2 px-2"><MetricBarCell value={e.scores.contextualQuality} /></td>
                          <td className="py-2 px-2"><MetricBarCell value={e.scores.domainTerminology} /></td>
                          <td className="py-2 px-2"><MetricBarCell value={e.scores.hudLengthFit} /></td>
                          <td className="py-2 px-2"><MetricBarCell value={e.scores.formattingPreservation} /></td>
                          <td className="py-2 px-2"><MetricBarCell value={e.scores.asianLanguages} /></td>
                          {hasAnyTranslatorContrastive && (
                            <td className="py-2 px-2 font-mono text-[11px] tabular-nums">
                              {e.contrastiveScore !== null && e.contrastiveScore !== undefined ? (
                                <span
                                  className={
                                    e.contrastiveScore >= 80
                                      ? 'text-emerald-300 font-bold'
                                      : 'text-amber-300 font-bold'
                                  }
                                >
                                  {e.contrastiveScore}%
                                </span>
                              ) : (
                                <span className="text-[var(--fg-dim)]">—</span>
                              )}
                            </td>
                          )}
                          <WarmLatencyCell
                            warmMs={warmMs}
                            compact
                            detail={`${t('benchmarks.avgShort')} ${e.avgLatencyMs} • P99 ${e.p99LatencyMs ?? e.p95LatencyMs} ms`}
                          />
                        </>
                      )
                    ) : (
                      <td
                        colSpan={tableViewMode === 'simple' ? 5 : hasAnyTranslatorContrastive ? 10 : 9}
                        className="py-2 px-2"
                      >
                        {renderPendingStatusBadge(e)}
                      </td>
                    )}

                    <td
                      className={`py-2 px-2 text-end min-w-[118px] whitespace-nowrap sticky end-0 z-10 border-s border-[var(--border)]/45 ${
                        isCompared
                          ? 'bg-[color-mix(in_srgb,var(--accent)_10%,var(--panel))]'
                          : 'bg-[var(--panel)]'
                      }`}
                      onClick={(ev) => ev.stopPropagation()}
                    >
                      <div className="inline-flex flex-nowrap items-center justify-end gap-1.5 whitespace-nowrap">
                        {e.tested && onInspectEngine && (
                          <InspectEngineButton
                            testId={`inspect-translator-${e.id}`}
                            onClick={() => onInspectEngine('translator', e.id)}
                            title={t('benchmarks.fullDiagnosticsBtn', {
                              defaultValue: 'Full diagnostics & worst cases',
                            })}
                            label={t('benchmarks.diagnosis', { defaultValue: 'Diagnostics' }).replace(':', '')}
                          />
                        )}
                        {!e.tested &&
                        onNavigateSettings &&
                        classifyBenchmarkError(e.pendingReason, e.failedOnUserPc).category === 'missing_config' ? (
                          <button
                            type="button"
                            data-testid={`test-translator-${e.id}`}
                            onClick={onNavigateSettings}
                            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[10.5px] font-semibold text-[var(--fg-heading)] cursor-pointer transition-colors whitespace-nowrap"
                          >
                            {t('benchmarks.configureBtn', { defaultValue: 'Configure' })}
                          </button>
                        ) : (
                          <BenchmarkTestButton
                            engineId={e.id}
                            testingEngineId={testingEngineId}
                            isStopping={isStopping}
                            isBatchRunning={isBatchRunning}
                            testActionLabel={getTestActionLabel(e)}
                            onTest={() => onTestSingleTranslator(e.id)}
                            onStopTest={onStopTest}
                            data-testid={`test-translator-${e.id}`}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {matrixVirtual.isVirtualized && bottomSpacerHeight > 0 && (
                <VirtualSpacerRow colSpan={tableViewMode === 'simple' ? 7 : 12} height={bottomSpacerHeight} />
              )}
            </tbody>
          </table>
        )}
        </div>
      </div>

      {/* Per-Language & Per-Domain Heatmap */}
      {showHeatmap && heatmapMatrix.rows.length > 0 && (
        <div
          data-testid="benchmark-heatmap-panel"
          className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3 overflow-x-auto"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Grid3X3 size={15} className="text-[var(--accent)]" />
              <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.heatmapToggleBtn', { defaultValue: 'Language & Domain Map' })} (
                {matrixMode === 'ocr' ? 'OCR' : t('benchmarks.translatorLabel', { defaultValue: 'Translator' })})
              </h3>
              {excludedLayoutDetectorsCount > 0 && (
                <span className="text-[10.5px] text-[var(--fg-dim)]">
                  · {t('benchmarks.charts.heatmapLayoutDetectorNote', {
                    count: excludedLayoutDetectorsCount,
                    defaultValue: 'Excludes {{count}} layout detector (box-only)',
                  })}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono tabular-nums text-[var(--fg-dim)]">
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/40"><bdi dir="ltr">≥88</bdi></span>
              <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 border border-sky-500/40"><bdi dir="ltr">75–87</bdi></span>
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-500/40"><bdi dir="ltr">55–74</bdi></span>
              <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 border border-rose-500/40"><bdi dir="ltr">&lt;55</bdi></span>
              <span className="font-sans">({t('benchmarks.charts.heatmapUnitHint', { defaultValue: 'Overall: pts · Columns: % accuracy' })})</span>
            </div>
          </div>

          <table className="w-full text-start border-collapse min-w-[640px] text-[11px]">
            <thead>
              <tr className="border-b border-[var(--border)] text-[10px] uppercase text-[var(--fg-dim)] font-bold">
                <th className="py-1.5 px-2">{t('benchmarks.colEngine', { defaultValue: 'Engine' })}</th>
                <th className="py-1.5 px-2 text-center whitespace-nowrap">{t('benchmarks.colOverall', { defaultValue: 'Overall' })}</th>
                {heatmapMatrix.columns.map((col) => (
                  <th key={col.key} className="py-1.5 px-2 text-center whitespace-nowrap">
                    {t(`benchmarks.heatmapCol.${col.key}`, { defaultValue: col.label })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]/50">
              {heatmapMatrix.rows.map((row) => (
                <tr
                  key={row.engineId}
                  onClick={() => onInspectEngine?.(matrixMode, row.engineId)}
                  className="hover:bg-[var(--panel-hover)] cursor-pointer transition-colors"
                >
                  <td className="py-1.5 px-2 font-semibold text-[var(--fg-heading)] whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <EngineIcon id={row.engineId} size={13} />
                      <span>{t(`benchmarks.ocrName.${row.engineId.replace(/:/g, '_')}`, { defaultValue: row.engineName })}</span>
                    </div>
                  </td>
                  <td className="py-1.5 px-2 text-center font-mono font-bold tabular-nums text-[var(--fg-heading)]">
                    {Number.isInteger(row.overallScore) ? row.overallScore.toFixed(1) : row.overallScore}
                  </td>
                  {heatmapMatrix.columns.map((col) => {
                    const cell = row.cells[col.key];
                    const val = cell?.score;
                    const colorCls =
                      val === null || val === undefined
                        ? 'bg-[var(--control-bg)]/40 text-[var(--fg-dim)] border-[var(--border)]/50'
                        : val >= 88
                          ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40'
                          : val >= 75
                            ? 'bg-sky-500/20 text-sky-200 border-sky-500/40'
                            : val >= 55
                              ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                              : 'bg-rose-500/25 text-rose-100 border-rose-400/50';
                    return (
                      <td key={col.key} className="py-1.5 px-1.5 text-center">
                        <span
                          title={cell?.detail}
                          className={`inline-block min-w-[44px] px-1.5 py-0.5 rounded border font-mono font-bold tabular-nums ${colorCls}`}
                        >
                          {val !== null && val !== undefined ? val : '—'}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
