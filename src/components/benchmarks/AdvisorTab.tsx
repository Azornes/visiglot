import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  Eye,
  FlaskConical,
  Gamepad2,
  GitCompare,
  Globe,
  Layers,
  Lock,
  Monitor,
  Smartphone,
  Sparkles,
  Subtitles,
  Target,
  Zap,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { AppSettings } from '../../types';
import { EngineIcon } from '../common/EngineIcons';
import { HelpTip, Switch } from '../../shared-ui';
import {
  BENCHMARK_USE_CASES,
  computeHudFrameBudget,
  groupPendingEnginesByAction,
  PENDING_ACTION_BUCKET_META,
  type BenchmarkErrorCategory,
  type BenchmarkErrorClassification,
  type BenchmarkUseCaseId,
  type HybridCropEvaluation,
  type OcrEngineBenchmarkProfile,
  type PendingActionBucketId,
  type RecommendedE2eCombo,
  type TranslatorEngineBenchmarkProfile,
} from '../../services/benchmarkEngine';
import {
  computeMeasurementFreshness,
  estimateEngineCost,
  formatUsdEstimate,
  isFreeOrOfflineEngine,
} from '../../services/benchmarkEnhancements';
import { computePodiumLayout } from './podiumLayout';
import {
  computeActiveVsRecommendedDelta,
  formatAccuracyVerdict,
  formatGhostingVerdict,
  formatSpeedVerdict,
  getScoreBarColorClass,
  getScoreTextClass,
  resolveCanonicalActiveOcrId,
  resolveCanonicalActiveTranslatorId,
} from './benchmarkPresentation';
import { BenchmarkTestButton } from './BenchmarkTestButton';

export interface AdvisorTabProps {
  settings: AppSettings;
  selectedUseCaseId: BenchmarkUseCaseId;
  onSelectUseCase: (id: BenchmarkUseCaseId) => void;
  useCaseRanking: {
    ocrRanked: Array<{ engine: OcrEngineBenchmarkProfile; taskScore: number }>;
    layoutDetectors: OcrEngineBenchmarkProfile[];
    translatorRanked: Array<{ engine: TranslatorEngineBenchmarkProfile; taskScore: number }>;
    dictionaryEngines?: TranslatorEngineBenchmarkProfile[];
    ocrPending: OcrEngineBenchmarkProfile[];
    translatorPending: TranslatorEngineBenchmarkProfile[];
    recommendedE2eCombo?: RecommendedE2eCombo | null;
  };
  onRunTrueE2ePipelineFromAdvisor?: (ocrId: string, translatorId: string) => void;
  onQuickTestActivePair?: () => void;
  isQuickTestingActivePair?: boolean;
  testingEngineId: string | null;
  isBatchRunning: boolean;
  onStopTest?: () => void;
  isStopping?: boolean;
  includeSimulated?: boolean;
  onToggleIncludeSimulated?: (val: boolean) => void;
  onApplyCombo: (ocrId: string, translatorId: string) => void;
  onApplySingleOcr: (ocrId: string) => void;
  onApplySingleTranslator: (translatorId: string) => void;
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
  onBatchTestPendingOnPc: () => void;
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
  hybridCombo: {
    recognizerId: string;
    recognizerName: string;
    estimatedWarmMs: number;
    projectedSeparationScore: number;
    projectedBoundsIoU: number;
    rationale: string;
  } | null;
  hybridRunResult: HybridCropEvaluation | null;
  onRunHybridPipeline: (recognizerId: string) => void;
  onOpenInspectorForDocLayout: () => void;
  ocrPendingFilter: 'all' | BenchmarkErrorCategory;
  setOcrPendingFilter: (cat: 'all' | BenchmarkErrorCategory) => void;
  ocrSearchQuery: string;
  setOcrSearchQuery: (q: string) => void;
  ocrCategoryCounts: Record<string, number>;
  filteredOcrPending: Array<{
    engine: OcrEngineBenchmarkProfile;
    classification: BenchmarkErrorClassification;
  }>;
  translatorPendingFilter: 'all' | BenchmarkErrorCategory;
  setTranslatorPendingFilter: (cat: 'all' | BenchmarkErrorCategory) => void;
  translatorSearchQuery: string;
  setTranslatorSearchQuery: (q: string) => void;
  translatorCategoryCounts: Record<string, number>;
  filteredTranslatorPending: Array<{
    engine: TranslatorEngineBenchmarkProfile;
    classification: BenchmarkErrorClassification;
  }>;
  renderPendingFilterBar: (
    activeFilter: 'all' | BenchmarkErrorCategory,
    onSelectFilter: (cat: 'all' | BenchmarkErrorCategory) => void,
    searchVal: string,
    onSearchChange: (val: string) => void,
    counts: Record<string, number>,
    totalCount: number
  ) => React.ReactNode;
  renderPendingEngineCard: (
    engine: OcrEngineBenchmarkProfile | TranslatorEngineBenchmarkProfile,
    classification: BenchmarkErrorClassification,
    onTest: () => void,
    testBtnLabel: string
  ) => React.ReactNode;
  onInspectEngine?: (type: 'ocr' | 'translator', engineId: string) => void;
  onOpenHeadToHeadDiff?: (
    type: 'ocr' | 'translator',
    engineAId: string,
    engineBId?: string
  ) => void;
  onNavigateSettings?: () => void;
}

const HYBRID_SHOWCASE_CASES: BenchmarkUseCaseId[] = [
  'inplace_game_hud',
  'manga_ja',
  'manhua_zh',
  'manhwa_ko',
  'rpg_items_tech',
  'dark_ui_buttons',
];

function getUseCaseIcon(iconName: string, size = 15) {
  switch (iconName) {
    case 'Gamepad2':
      return <Gamepad2 size={size} />;
    case 'BookOpen':
      return <BookOpen size={size} />;
    case 'Sparkles':
      return <Sparkles size={size} />;
    case 'Smartphone':
      return <Smartphone size={size} />;
    case 'Monitor':
      return <Monitor size={size} />;
    case 'Layers':
      return <Layers size={size} />;
    case 'Subtitles':
      return <Subtitles size={size} />;
    case 'Cpu':
      return <Cpu size={size} />;
    case 'Lock':
      return <Lock size={size} />;
    default:
      return <Globe size={size} />;
  }
}

export const AdvisorTab: React.FC<AdvisorTabProps> = ({
  settings,
  selectedUseCaseId,
  onSelectUseCase,
  useCaseRanking,
  onRunTrueE2ePipelineFromAdvisor,
  onQuickTestActivePair,
  isQuickTestingActivePair = false,
  testingEngineId,
  isBatchRunning,
  onStopTest = () => {},
  isStopping = false,
  includeSimulated = false,
  onToggleIncludeSimulated,
  onApplyCombo,
  onApplySingleOcr,
  onApplySingleTranslator,
  onTestSingleOcr,
  onTestSingleTranslator,
  onBatchTestPendingOnPc,
  getLiveOcrConsistency,
  getActiveExecutionProfile,
  hybridCombo,
  hybridRunResult,
  onRunHybridPipeline,
  onOpenInspectorForDocLayout,
  ocrPendingFilter,
  setOcrPendingFilter,
  ocrSearchQuery,
  setOcrSearchQuery,
  ocrCategoryCounts,
  filteredOcrPending,
  translatorPendingFilter,
  setTranslatorPendingFilter,
  translatorSearchQuery,
  setTranslatorSearchQuery,
  translatorCategoryCounts,
  filteredTranslatorPending,
  renderPendingFilterBar,
  renderPendingEngineCard,
  onInspectEngine,
  onOpenHeadToHeadDiff,
  onNavigateSettings,
}) => {
  const { t } = useTranslation();
  const [expandedDetailsIds, setExpandedDetailsIds] = useState<Record<string, boolean>>({});
  const [showAllOcr, setShowAllOcr] = useState(false);
  const [showAllTranslators, setShowAllTranslators] = useState(false);
  const [freeOfflineOnly, setFreeOfflineOnly] = useState(false);
  const [isHybridExpanded, setIsHybridExpanded] = useState(false);
  const [showPendingSection, setShowPendingSection] = useState(false);
  const [pendingViewMode, setPendingViewMode] = useState<'buckets' | 'filter'>('buckets');

  const selectedUseCase = useMemo(
    () =>
      BENCHMARK_USE_CASES.find((u) => u.id === selectedUseCaseId) ||
      BENCHMARK_USE_CASES[0],
    [selectedUseCaseId]
  );

  const podiumLayout = useMemo(
    () =>
      computePodiumLayout(
        useCaseRanking.ocrRanked.length,
        useCaseRanking.translatorRanked.length
      ),
    [useCaseRanking.ocrRanked.length, useCaseRanking.translatorRanked.length]
  );

  const activeOcrId = useMemo(
    () =>
      resolveCanonicalActiveOcrId(
        settings.ocr.active_engine,
        settings.ocr.pp_ocrv6_tier
      ),
    [settings.ocr.active_engine, settings.ocr.pp_ocrv6_tier]
  );

  const activeTranslatorId = useMemo(
    () => resolveCanonicalActiveTranslatorId(settings.translation.active_provider),
    [settings.translation.active_provider]
  );

  const activeDelta = useMemo(
    () =>
      computeActiveVsRecommendedDelta({
        activeOcrId,
        activeTranslatorId,
        ocrRanked: useCaseRanking.ocrRanked.map((item) => ({
          id: item.engine.id,
          taskScore: item.taskScore,
          latencyMs: item.engine.warmP50Ms || item.engine.avgLatencyMs,
        })),
        translatorRanked: useCaseRanking.translatorRanked.map((item) => ({
          id: item.engine.id,
          taskScore: item.taskScore,
          latencyMs: item.engine.warmP50Ms || item.engine.avgLatencyMs,
        })),
      }),
    [activeOcrId, activeTranslatorId, useCaseRanking.ocrRanked, useCaseRanking.translatorRanked]
  );

  const toggleDetails = (key: string) => {
    setExpandedDetailsIds((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const filteredOcrRanked = useMemo(
    () =>
      freeOfflineOnly
        ? useCaseRanking.ocrRanked.filter((item) =>
            isFreeOrOfflineEngine(item.engine.id, 'ocr', item.engine.category)
          )
        : useCaseRanking.ocrRanked,
    [useCaseRanking.ocrRanked, freeOfflineOnly]
  );

  const filteredTranslatorRanked = useMemo(
    () =>
      freeOfflineOnly
        ? useCaseRanking.translatorRanked.filter((item) =>
            isFreeOrOfflineEngine(item.engine.id, 'translator', item.engine.category)
          )
        : useCaseRanking.translatorRanked,
    [useCaseRanking.translatorRanked, freeOfflineOnly]
  );

  const visibleOcrList = showAllOcr
    ? filteredOcrRanked
    : filteredOcrRanked.slice(0, 3);
  const visibleTranslatorList = showAllTranslators
    ? filteredTranslatorRanked
    : filteredTranslatorRanked.slice(0, 3);

  const totalPendingCount =
    useCaseRanking.ocrPending.length + useCaseRanking.translatorPending.length;
  const hasNoTestedPair =
    filteredOcrRanked.length === 0 || filteredTranslatorRanked.length === 0;
  const shouldShowPendingContent = showPendingSection || hasNoTestedPair;

  const pendingActionBuckets = useMemo(() => {
    const ocrGrouped = groupPendingEnginesByAction(useCaseRanking.ocrPending);
    const transGrouped = groupPendingEnginesByAction(useCaseRanking.translatorPending);
    return {
      needs_user_config: [
        ...ocrGrouped.needs_user_config.map((e) => ({ kind: 'ocr' as const, engine: e })),
        ...transGrouped.needs_user_config.map((e) => ({ kind: 'translator' as const, engine: e })),
      ],
      needs_web_session: [
        ...ocrGrouped.needs_web_session.map((e) => ({ kind: 'ocr' as const, engine: e })),
        ...transGrouped.needs_web_session.map((e) => ({ kind: 'translator' as const, engine: e })),
      ],
      upstream_blocked: [
        ...ocrGrouped.upstream_blocked.map((e) => ({ kind: 'ocr' as const, engine: e })),
        ...transGrouped.upstream_blocked.map((e) => ({ kind: 'translator' as const, engine: e })),
      ],
    };
  }, [useCaseRanking.ocrPending, useCaseRanking.translatorPending]);

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Use-Case Scenario Selector */}
      <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target size={15} className="text-[var(--accent)]" />
            <h2 className="text-[13px] font-bold text-[var(--fg-heading)]">
              {t('benchmarks.selectScenario', {
                defaultValue: '1. Choose task / use case',
              })}
            </h2>
          </div>
          <div className="flex items-center flex-wrap gap-3">
            <div
              data-testid="advisor-free-offline-filter"
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] font-medium text-[var(--fg)]"
            >
              <Switch
                checked={freeOfflineOnly}
                onChange={setFreeOfflineOnly}
                aria-label={t('benchmarks.freeOfflineOnlyToggle', {
                  defaultValue: 'Free / Offline only',
                })}
              />
              <span>
                {t('benchmarks.freeOfflineOnlyToggle', {
                  defaultValue: 'Free / Offline only',
                })}
              </span>
            </div>
            {onToggleIncludeSimulated && (
              <div
                data-testid="advisor-include-simulated-label"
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
            <span className="text-[11px] text-[var(--fg-dim)]">
              {t('benchmarks.activeConfigLabel', {
                defaultValue: 'Active in app:',
              })}{' '}
              <strong className="text-[var(--fg-heading)] font-mono">
                {activeOcrId} + {activeTranslatorId}
              </strong>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {BENCHMARK_USE_CASES.map((uc) => {
            const isSelected = uc.id === selectedUseCaseId;
            return (
              <button
                key={uc.id}
                type="button"
                data-testid={`usecase-btn-${uc.id}`}
                onClick={() => onSelectUseCase(uc.id)}
                className={`px-2.5 py-2 rounded-lg border text-left transition-colors flex items-center gap-2 cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--accent)]/12 border-[var(--accent)] text-[var(--fg-heading)]'
                    : 'bg-[var(--control-bg)]/50 border-[var(--border)] text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                }`}
              >
                <span
                  className={`p-1.5 rounded-md shrink-0 ${
                    isSelected
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--panel)] text-[var(--accent)]'
                  }`}
                >
                  {getUseCaseIcon(uc.iconName, 14)}
                </span>
                <span className="text-[11px] font-semibold leading-snug line-clamp-2 min-w-0 flex-1">
                  {t(uc.titleKey, { defaultValue: uc.defaultTitle })}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Hero Recommendation Banner + Current vs Recommended Delta */}
      {filteredOcrRanked[0] && filteredTranslatorRanked[0] ? (() => {
        const e2eCombo = useCaseRanking.recommendedE2eCombo;
        const heroOcrItem =
          (e2eCombo && filteredOcrRanked.find((x) => x.engine.id === e2eCombo.ocrId)) ||
          filteredOcrRanked[0];
        const heroTranslatorItem =
          (e2eCombo &&
            filteredTranslatorRanked.find((x) => x.engine.id === e2eCombo.translatorId)) ||
          filteredTranslatorRanked[0];
        const heroOcrCost = estimateEngineCost({
          engineId: heroOcrItem.engine.id,
          kind: 'ocr',
          qualityScore: heroOcrItem.taskScore,
          category: heroOcrItem.engine.category,
        });
        const heroTrCost = estimateEngineCost({
          engineId: heroTranslatorItem.engine.id,
          kind: 'translator',
          qualityScore: heroTranslatorItem.taskScore,
          category: heroTranslatorItem.engine.category,
        });
        const combinedHudCostUsd = heroOcrCost.usdPerHourLiveHud + heroTrCost.usdPerHourLiveHud;

        return (
        <div className="bg-[var(--panel)] border border-[var(--border-strong)] rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex flex-col gap-1.5 flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                  {t('benchmarks.recommendedComboBadge', {
                    defaultValue: 'RECOMMENDED COMBO #1',
                  })}
                </span>
                {e2eCombo && (
                  <span
                    data-testid="hero-e2e-badge"
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border tabular-nums ${
                      e2eCombo.source === 'measured_e2e'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                    }`}
                  >
                    Pipeline E2E: {e2eCombo.combinedScore} {t('benchmarks.ptsShort', { defaultValue: 'pts' })} • ~{e2eCombo.estimatedWarmLatencyMs} ms (
                    {e2eCombo.source === 'measured_e2e'
                      ? `${t('benchmarks.measuredE2eLabel', { defaultValue: 'Measured E2E' })} ${e2eCombo.measuredE2eScenesCount}`
                      : t('benchmarks.modeledE2eLabel', { defaultValue: 'Modeled E2E' })}
                    {e2eCombo.ocrCleanerResiliencePct !== null
                      ? ` • Cleaner ${e2eCombo.ocrCleanerResiliencePct}%`
                      : ''}
                    )
                  </span>
                )}
                <span
                  data-testid="hero-cost-badge"
                  className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border tabular-nums inline-flex items-center gap-1 ${
                    combinedHudCostUsd === 0
                      ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35'
                      : 'bg-amber-500/12 text-amber-300 border-amber-500/35'
                  }`}
                >
                  {combinedHudCostUsd === 0
                    ? heroOcrCost.tier === 'free_offline' && heroTrCost.tier === 'free_offline'
                      ? t('benchmarks.costFreeOffline', { defaultValue: '$0 (Offline)' })
                      : t('benchmarks.costFreeWeb', { defaultValue: '$0 (Free)' })
                    : t('benchmarks.costPerHourHud', {
                        cost: formatUsdEstimate(combinedHudCostUsd),
                        defaultValue: `~${formatUsdEstimate(combinedHudCostUsd)}/h HUD`,
                      })}
                  <HelpTip
                    text={t('benchmarks.costTooltip', {
                      defaultValue:
                        'Estimated API cost based on 180 HUD frames/h (~11.7k chars/h) or 1 full movie SRT (~45k chars).',
                    })}
                    size={11}
                  />
                </span>
                <h3 className="text-[15px] font-bold text-[var(--fg-heading)]">
                  {t(selectedUseCase.titleKey, {
                    defaultValue: selectedUseCase.defaultTitle,
                  })}
                </h3>
              </div>
              <p className="text-[12px] text-[var(--fg-dim)] leading-relaxed">
                {t(selectedUseCase.descriptionKey, {
                  defaultValue: selectedUseCase.defaultDescription,
                })}
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--fg-dim)] pt-0.5">
                {selectedUseCase.keyMetrics.map((m, idx) => (
                  <span key={m} className="inline-flex items-center gap-1 text-[var(--fg)]">
                    <Check size={12} className="text-emerald-400 shrink-0" />
                    <span>
                      {t(`benchmarks.useCases.${selectedUseCase.id}.metrics.${idx}`, {
                        defaultValue: m,
                      })}
                    </span>
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-xl p-3 max-w-full xl:shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0">
                  <EngineIcon id={heroOcrItem.engine.id} size={20} />
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] uppercase font-mono text-[var(--fg-dim)] tabular-nums">
                    OCR • {heroOcrItem.taskScore}/100
                  </span>
                  <span className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                    {heroOcrItem.engine.name}
                  </span>
                </div>
              </div>

              <span className="text-[var(--fg-dim)] font-bold text-center">+</span>

              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0">
                  <EngineIcon id={heroTranslatorItem.engine.id} size={20} />
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] uppercase font-mono text-[var(--fg-dim)] tabular-nums">
                    {t('benchmarks.translatorLabel', { defaultValue: 'Translator' })} • {heroTranslatorItem.taskScore}/100
                  </span>
                  <span className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                    {heroTranslatorItem.engine.name}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {onRunTrueE2ePipelineFromAdvisor && (
                  <button
                    type="button"
                    data-testid="run-advisor-e2e-btn"
                    disabled={Boolean(testingEngineId) || isBatchRunning}
                    onClick={() =>
                      onRunTrueE2ePipelineFromAdvisor(
                        heroOcrItem.engine.id,
                        heroTranslatorItem.engine.id
                      )
                    }
                    className="px-3 py-2 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] font-bold text-[11.5px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <FlaskConical size={13} className="text-sky-400" />
                    <span>
                      {t('benchmarks.testE2ePairBtn', {
                        defaultValue: 'Test E2E Pair',
                      })}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="apply-recommended-combo-btn"
                  onClick={() =>
                    onApplyCombo(
                      heroOcrItem.engine.id,
                      heroTranslatorItem.engine.id
                    )
                  }
                  className="px-3.5 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold text-[12px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Zap size={14} />
                  <span>
                    {t('benchmarks.applyComboBtn', {
                      defaultValue: 'Activate this combo',
                    })}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Live HUD E2E Frame Budget Split Bar */}
          {(() => {
            const hudBudget = computeHudFrameBudget({
              ocrWarmMs: heroOcrItem.engine.warmP50Ms || heroOcrItem.engine.avgLatencyMs,
              translatorWarmMs:
                heroTranslatorItem.engine.warmP50Ms || heroTranslatorItem.engine.avgLatencyMs,
              coldStartMs: heroOcrItem.engine.coldStartMs,
            });
            const tierBadgeCls =
              hudBudget.tier === 'smooth_hud'
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                : hudBudget.tier === 'readable_hud'
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/35';
            return (
              <div
                data-testid="hero-hud-budget-bar"
                className="pt-2.5 border-t border-[var(--border)]/70 flex flex-col gap-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-[var(--fg-heading)]">
                      {t('benchmarks.hudFrameBudgetLabel', {
                        defaultValue: 'Live HUD frame budget (Warm P50):',
                      })}
                    </span>
                    <span className={`px-2 py-0.5 rounded font-mono font-bold border tabular-nums ${tierBadgeCls}`}>
                      {hudBudget.totalWarmMs} ms •{' '}
                      {t(`benchmarks.hudTier.${hudBudget.tier}`, {
                        defaultValue: hudBudget.tierLabel,
                      })}
                    </span>
                    <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                      [
                      {e2eCombo?.source === 'measured_e2e'
                        ? t('benchmarks.measuredE2eLabel', { defaultValue: 'Measured E2E' })
                        : t('benchmarks.estimatedSumLabel', { defaultValue: 'Sum estimate' })}
                      ]
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[10.5px] text-[var(--fg-dim)] tabular-nums">
                    <span>OCR: <strong className="text-[var(--accent)]">{hudBudget.ocrWarmMs} ms ({hudBudget.ocrSharePct}%)</strong></span>
                    <span>
                      {t('benchmarks.translatorLabel', { defaultValue: 'Translator' })}:{' '}
                      <strong className="text-sky-400">{hudBudget.translatorWarmMs} ms ({hudBudget.translatorSharePct}%)</strong>
                    </span>
                    {hudBudget.coldStartMs !== null && (
                      <span className="text-amber-300">
                        Cold Start: {(hudBudget.coldStartMs / 1000).toFixed(1)}s
                      </span>
                    )}
                  </div>
                </div>
                <div className="w-full h-2 rounded-full bg-[var(--control-bg)] overflow-hidden flex border border-[var(--border)]/60">
                  <div
                    className="h-full bg-[var(--accent)] transition-all"
                    style={{ width: `${hudBudget.ocrSharePct}%` }}
                    title={`OCR: ${hudBudget.ocrWarmMs} ms (${hudBudget.ocrSharePct}%)`}
                  />
                  <div
                    className="h-full bg-sky-400 transition-all"
                    style={{ width: `${hudBudget.translatorSharePct}%` }}
                    title={`Translator: ${hudBudget.translatorWarmMs} ms (${hudBudget.translatorSharePct}%)`}
                  />
                </div>
              </div>
            );
          })()}

          {/* Current vs Recommended Delta Comparison Strip + 1-Click Quick Active-Pair Smoke Test */}
          {activeDelta && (
            <div
              data-testid="active-vs-recommended-delta"
              className="pt-2.5 border-t border-[var(--border)]/70 flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
            >
              <span className="text-[var(--fg-dim)] font-medium">
                {t('benchmarks.currentVsRecommended', {
                  defaultValue: 'Your current setup vs Recommended',
                })}
                :
              </span>

              <div className="flex flex-wrap items-center gap-2.5">
                {activeDelta.isAlreadyOptimal ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                    <Check size={14} />
                    <span>
                      {t('benchmarks.alreadyOptimal', {
                        defaultValue: 'You already use the top tested setup for this task',
                      })}
                    </span>
                  </span>
                ) : activeDelta.scoreDelta !== null && activeDelta.latencyDeltaMs !== null ? (
                  <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px]">
                    <span className="text-[var(--fg-dim)] font-sans">
                      {t('benchmarks.currentSetupScoreLabel', { defaultValue: 'Current:' })}{' '}
                      <strong className="text-[var(--fg)]">
                        {activeDelta.activeCombinedScore} {t('benchmarks.ptsShort', { defaultValue: 'pts' })}
                      </strong>
                    </span>
                    <span className="text-emerald-400 font-bold">
                      {activeDelta.scoreDelta > 0
                        ? t('benchmarks.betterByScore', {
                            defaultValue: `+${activeDelta.scoreDelta} pts higher quality`,
                            delta: activeDelta.scoreDelta,
                          })
                        : t('benchmarks.equalQuality', { defaultValue: 'Equal quality' })}
                    </span>
                    <span
                      className={
                        activeDelta.latencyDeltaMs <= 0 ? 'text-sky-400 font-bold' : 'text-amber-400 font-bold'
                      }
                    >
                      {activeDelta.latencyDeltaMs <= 0
                        ? t('benchmarks.fasterByMs', {
                            defaultValue: `${Math.abs(activeDelta.latencyDeltaMs)} ms faster`,
                            ms: Math.abs(activeDelta.latencyDeltaMs),
                          })
                        : t('benchmarks.slowerByMs', {
                            defaultValue: `${activeDelta.latencyDeltaMs} ms slower`,
                            ms: activeDelta.latencyDeltaMs,
                          })}
                    </span>
                  </div>
                ) : (
                  <span className="text-[var(--fg-dim)]">
                    {t('benchmarks.untestedOnPc', {
                      defaultValue: 'Active setup not yet tested on this PC',
                    })}{' '}
                    (<span className="font-mono">{activeOcrId} + {activeTranslatorId}</span>)
                  </span>
                )}

                {onQuickTestActivePair && (
                  <button
                    type="button"
                    data-testid="quick-test-active-pair-btn"
                    disabled={isQuickTestingActivePair || Boolean(testingEngineId) || isBatchRunning}
                    onClick={onQuickTestActivePair}
                    className="px-2.5 py-1 rounded-lg bg-[var(--accent)]/15 hover:bg-[var(--accent)] hover:text-white disabled:opacity-50 border border-[var(--accent)]/40 text-[var(--accent)] font-bold text-[11px] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Zap size={12} />
                    <span>
                      {isQuickTestingActivePair
                        ? t('benchmarks.quickTestActivePairRunning', {
                            defaultValue: 'Testing active pair...',
                          })
                        : t('benchmarks.quickTestActivePairBtn', {
                            defaultValue: 'Quick test active pair (~15s)',
                          })}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        );
      })() : (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
            <div className="flex flex-col gap-0.5">
              <span className="text-[13px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.offlineNeedsPcTestTitle', {
                  title: t(selectedUseCase.titleKey, {
                    defaultValue: selectedUseCase.defaultTitle,
                  }),
                  defaultValue: `This scenario requires testing local Offline engines on your PC`,
                })}
              </span>
              <span className="text-[11.5px] text-[var(--fg-dim)]">
                {t('benchmarks.offlineNeedsPcTestDesc', {
                  defaultValue:
                    'Click the button to run local ONNX / WinRT engines and measure real scores on your hardware.',
                })}
              </span>
            </div>
          </div>
          <button
            type="button"
            disabled={isBatchRunning || Boolean(testingEngineId)}
            onClick={onBatchTestPendingOnPc}
            className="px-3.5 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold text-[12px] flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <FlaskConical size={14} />
            <span>
              {t('benchmarks.testLocalEnginesBtn', {
                defaultValue: 'Test local engines on this PC',
              })}
            </span>
          </button>
        </div>
      )}

      {/* 3. Two-Column Simplified Podium (TOP 3 highlighted + Expandable Details) */}
      <div
        data-testid="tested-podium-grid"
        className={`grid grid-cols-1 lg:grid-cols-2 gap-4 ${
          podiumLayout.shouldStretchColumns ? 'items-stretch' : 'items-start'
        }`}
      >
        {/* OCR Column */}
        <div
          data-testid="tested-ocr-column"
          className={`bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3 ${
            podiumLayout.shouldStretchColumns ? 'h-full' : ''
          }`}
        >
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
            <div className="flex items-center gap-2">
              <Eye size={16} className="text-[var(--accent)]" />
              <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.topOcrTitle', {
                  defaultValue: 'Best OCR Engines for Task',
                })}{' '}
                ({filteredOcrRanked.length})
              </h3>
            </div>
            <span className="text-[10.5px] text-emerald-400 font-mono font-semibold">
              {t('benchmarks.realMeasurementPill', { defaultValue: '✓ REAL MEASUREMENT' })}
            </span>
          </div>

          <div
            data-testid="tested-ocr-scroll-list"
            className="flex flex-col gap-2.5"
          >
            {visibleOcrList.map((item, idx) => {
              const { engine, taskScore } = item;
              const isCurrent = activeOcrId === engine.id;
              const consistency = getLiveOcrConsistency(engine);
              const activeProf = getActiveExecutionProfile(engine.id);
              const detailsKey = `ocr:${engine.id}`;
              const isDetailsOpen = Boolean(expandedDetailsIds[detailsKey]);
              const costEst = estimateEngineCost({
                engineId: engine.id,
                kind: 'ocr',
                qualityScore: taskScore,
                category: engine.category,
              });
              const freshness = computeMeasurementFreshness(engine.testedAt);

              const warmMs = engine.warmP50Ms || engine.avgLatencyMs;
              const speedVerdict = formatSpeedVerdict(warmMs);
              const accVerdict = formatAccuracyVerdict(engine.scores.textAccuracy);
              const ghostVerdict = formatGhostingVerdict(
                Math.max(0, 100 - engine.scores.ghostingFree)
              );

              return (
                <div
                  key={engine.id}
                  data-testid={`tested-ocr-card-${engine.id}`}
                  className={`bg-[var(--control-bg)]/40 border rounded-xl p-3 flex flex-col gap-2.5 transition-colors ${
                    isCurrent
                      ? 'border-[var(--accent)]'
                      : idx === 0
                        ? 'border-emerald-500/40'
                        : 'border-[var(--border)]'
                  }`}
                >
                  {/* Card Top Row — Clean, Decluttered Header (max 3 prominent badges) */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-md font-mono font-bold text-[11px] flex items-center justify-center shrink-0 tabular-nums ${
                          idx === 0
                            ? 'bg-amber-500/20 text-amber-400'
                            : idx === 1
                              ? 'bg-slate-400/20 text-slate-300'
                              : idx === 2
                                ? 'bg-orange-500/20 text-orange-400'
                                : 'bg-[var(--panel)] text-[var(--fg-dim)]'
                        }`}
                      >
                        #{idx + 1}
                      </span>
                      <div className="w-7 h-7 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0">
                        <EngineIcon id={engine.id} size={16} />
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span className="text-[13px] font-bold text-[var(--fg-heading)] truncate">
                          {engine.name}
                        </span>
                        <span
                          data-testid={`ocr-device-bucket-${engine.id}`}
                          className={`text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded border ${
                            engine.deviceBucket === 'gpu'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                              : engine.deviceBucket === 'cloud'
                                ? 'bg-purple-500/15 text-purple-300 border-purple-500/35'
                                : 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                          }`}
                        >
                          {engine.deviceBucket}
                        </span>
                        <span
                          data-testid={`advisor-ocr-cost-${engine.id}`}
                          className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                            costEst.isFree
                              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                              : 'bg-amber-500/12 text-amber-300 border-amber-500/35'
                          }`}
                        >
                          {costEst.isFree
                            ? '$0'
                            : formatUsdEstimate(costEst.usdPerHourLiveHud) + '/h'}
                        </span>
                        {isCurrent && (
                          <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                            {t('benchmarks.activeLabel', { defaultValue: 'Active' })}
                          </span>
                        )}
                        {!engine.hasGeometryData && (
                          <span
                            data-testid={`advisor-ocr-text-only-${engine.id}`}
                            className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded border bg-amber-500/15 text-amber-300 border-amber-500/35"
                          >
                            {t('benchmarks.textOnlyBadge', { defaultValue: 'Text only' })}
                          </span>
                        )}
                        {engine.isTailUnstable && (
                          <span
                            data-testid={`advisor-tail-badge-${engine.id}`}
                            title={engine.tailSeverityLabel}
                            className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35"
                          >
                            {t('benchmarks.unstableP95Badge', {
                              ratio: engine.tailLatencyRatio,
                              defaultValue: `Unstable P95 (${engine.tailLatencyRatio}×)`,
                            })}
                          </span>
                        )}
                        {freshness.status === 'stale' && freshness.ageDays !== null && (
                          <span
                            data-testid={`advisor-ocr-stale-${engine.id}`}
                            title={t('benchmarks.freshnessStaleHint', {
                              defaultValue: 'Stale (>30d) — refresh',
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
                          data-testid={`use-ocr-${engine.id}`}
                          onClick={() => onApplySingleOcr(engine.id)}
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
                    <div className="flex flex-col">
                      <span className="text-[10px] text-[var(--fg-dim)]">
                        {t('benchmarks.metricRecognition', { defaultValue: 'Recognition' })}
                      </span>
                      <span className="font-mono font-bold text-[var(--fg-heading)] tabular-nums">
                        {engine.scores.textAccuracy}%{' '}
                        <span className="font-sans font-normal text-[10px] text-[var(--fg-dim)]">
                          ({t(accVerdict.labelKey, { defaultValue: accVerdict.defaultLabel })})
                        </span>
                      </span>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[10px] text-[var(--fg-dim)]">
                        {t('benchmarks.metricSpeed', { defaultValue: 'Speed' })}
                      </span>
                      <span className="font-mono font-bold text-[var(--fg-heading)] tabular-nums">
                        {warmMs} ms{' '}
                        <span className="font-sans font-normal text-[10px] text-[var(--fg-dim)]">
                          ({t(speedVerdict.labelKey, { defaultValue: speedVerdict.defaultLabel })})
                        </span>
                      </span>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[10px] text-[var(--fg-dim)]">
                        {t('benchmarks.metricBgClean', { defaultValue: 'Background' })}
                      </span>
                      <span className="font-mono font-bold text-[var(--fg-heading)] tabular-nums">
                        {engine.scores.ghostingFree}%{' '}
                        <span className="font-sans font-normal text-[10px] text-[var(--fg-dim)]">
                          ({t(ghostVerdict.labelKey, { defaultValue: ghostVerdict.defaultLabel })})
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Footer Row: Short top benefit + Expand details toggle */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border)]/50 text-[11px]">
                    <span className="text-[var(--fg-dim)] truncate">
                      {engine.bestFor[0] || ''}
                    </span>

                    <div className="flex items-center gap-2 shrink-0">
                      {(consistency.missingCount > 0 || consistency.warningKind === 'device_mismatch') && (
                        <button
                          type="button"
                          disabled={Boolean(testingEngineId) || isBatchRunning}
                          onClick={() =>
                            onTestSingleOcr(engine.id, undefined, false, {
                              onlyMissing:
                                consistency.warningKind !== 'device_mismatch' &&
                                consistency.missingCount > 0,
                            })
                          }
                          className="text-[10.5px] font-bold text-amber-400 hover:underline cursor-pointer"
                        >
                          {consistency.warningKind === 'device_mismatch'
                            ? t('benchmarks.refreshDeviceBtn', {
                                device: activeProf.device.toUpperCase(),
                                defaultValue: `Refresh (${activeProf.device.toUpperCase()})`,
                              })
                            : t('benchmarks.profileMissingBtn', {
                                count: consistency.missingCount,
                                defaultValue: `Profile missing (${consistency.missingCount})`,
                              })}
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid={`toggle-ocr-details-${engine.id}`}
                        onClick={() => toggleDetails(detailsKey)}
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

                  {/* Expandable Technical Details (including secondary badges moved from header) */}
                  {isDetailsOpen && (
                    <div className="pt-2 border-t border-[var(--border)]/50 flex flex-col gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5 text-[9.5px] font-mono">
                        <span
                          data-testid={`advisor-ocr-pixel-audit-${engine.id}`}
                          className={`font-bold px-1.5 py-0.5 rounded border tabular-nums ${
                            (engine.pixelAuditScenesCount ?? 0) > 0
                              ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35'
                              : 'bg-[var(--control-bg)] text-[var(--fg-dim)] border-[var(--border)]'
                          }`}
                        >
                          {t('benchmarks.pixelAuditShort', {
                            done: engine.pixelAuditScenesCount ?? 0,
                            defaultValue: `Pixel audit: ${engine.pixelAuditScenesCount ?? 0}/12`,
                          })}
                        </span>
                        {engine.provenanceLabel && (
                          <span
                            data-testid={`advisor-ocr-provenance-${engine.id}`}
                            className={`font-bold px-1.5 py-0.5 rounded border ${
                              engine.isSimulated
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                : engine.provenanceKind === 'user_pc_live'
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                  : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                            }`}
                          >
                            {engine.provenanceLabel}
                          </span>
                        )}
                        {consistency.warningKind === 'device_mismatch' && (
                          <span
                            data-testid={`ocr-device-warning-${engine.id}`}
                            className="inline-flex items-center gap-1 font-medium text-amber-400"
                          >
                            <AlertTriangle size={11} />
                            <span>{consistency.title}</span>
                          </span>
                        )}
                        {engine.similarToOcrId && (
                          <span
                            data-testid={`advisor-ocr-similarity-${engine.id}`}
                            className="font-bold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/40"
                          >
                            Similar OCR: {engine.similarToOcrId} ({engine.ocrSimilarityPct}%)
                          </span>
                        )}
                      </div>
                      {engine.scoreAttribution && (
                        <div className="p-2 rounded-lg bg-[var(--panel)]/80 border border-[var(--border)]/70 flex flex-col gap-1">
                          <span className="text-[10.5px] font-mono text-[var(--fg-heading)]">
                            {t('benchmarks.advisor.formulaPrefix', { defaultValue: 'Formula:' })}{' '}
                            {engine.scoreAttribution.formulaSummary}
                          </span>
                          {engine.scoreAttribution.bottleneckHint && (
                            <span className="text-[10.5px] text-amber-300">
                              {engine.scoreAttribution.bottleneckHint}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[10.5px] tabular-nums bg-[var(--panel)]/60 rounded-lg p-2">
                        <div>
                          <span className="text-[var(--fg-dim)] block text-[9.5px]">
                            {t('benchmarks.detailBoundsIoU', { defaultValue: 'Bounds IoU' })}
                          </span>
                          <span className={`font-bold ${engine.hasGeometryData ? 'text-[var(--fg-heading)]' : 'text-amber-400'}`}>
                            {engine.hasGeometryData
                              ? `${engine.scores.boundsIoU}%`
                              : t('benchmarks.noGeometryShort', { defaultValue: 'N/A (no boxes)' })}
                          </span>
                        </div>
                        <div>
                          <span className="text-[var(--fg-dim)] block text-[9.5px]">
                            {t('benchmarks.detailSynthVsRw', { defaultValue: 'Synthetic vs RW PNG' })}
                          </span>
                          <span className="font-bold text-[var(--fg-heading)]">
                            {engine.syntheticScore ?? '—'} {t('benchmarks.ptsShort', { defaultValue: 'pts' })} •{' '}
                            {engine.realWorldScore !== null && engine.realWorldScore !== undefined
                              ? `${engine.realWorldScore} ${t('benchmarks.ptsShort', { defaultValue: 'pts' })}`
                              : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[var(--fg-dim)] block text-[9.5px]">
                            {t('benchmarks.detailScenesCold', { defaultValue: 'Scenes / Cold' })}
                          </span>
                          <span className="font-bold text-[var(--fg-heading)]">
                            {engine.testedScenesCount}/{engine.totalScenesCount}
                            {engine.coldStartMs ? ` • ${(engine.coldStartMs / 1000).toFixed(1)}s` : ''}
                          </span>
                        </div>
                        <div>
                          <span className="text-[var(--fg-dim)] block text-[9.5px]">
                            {t('benchmarks.detailFpEmptySep', { defaultValue: 'Empty FP / Sep' })}
                          </span>
                          <span className="font-bold text-[var(--fg-heading)]">
                            {(engine.emptyFrameTestedCount ?? 0) > 0 && engine.emptyFrameCleanScore !== null
                              ? `${engine.emptyFrameCleanScore}/100`
                              : '—'}{' '}
                            • Sep {engine.separationScore ?? 100}%
                          </span>
                        </div>
                      </div>
                      {(engine.pixelAuditScenesCount ?? 0) > 0 && engine.avgPixelPsnrDb !== null && (
                        <div className="text-[10px] font-mono text-sky-300 bg-sky-500/10 border border-sky-500/25 rounded-lg px-2 py-1 tabular-nums">
                          {t('benchmarks.advisor.pixelInpaintingSummary', {
                            count: engine.pixelAuditScenesCount,
                            psnr: engine.avgPixelPsnrDb,
                            ssim: engine.avgPixelSsimPct,
                            clean: engine.avgPixelCleanScore100,
                            defaultValue:
                              'Pixel Inpainting ({{count}} scenes): PSNR {{psnr}} dB • SSIM {{ssim}}% • Cleanliness {{clean}}/100',
                          })}
                        </div>
                      )}
                      <div className="flex flex-col gap-0.5 text-[var(--fg)]">
                        {engine.bestFor.map((point, pIdx) => (
                          <div key={pIdx} className="flex items-start gap-1.5">
                            <Check size={12} className="text-emerald-400 shrink-0 mt-0.5" />
                            <span>{point}</span>
                          </div>
                        ))}
                        {engine.weaknesses[0] && (
                          <div className="flex items-start gap-1.5 text-[var(--fg-dim)]">
                            <AlertTriangle size={11} className="text-amber-400 shrink-0 mt-0.5" />
                            <span>{engine.weaknesses[0]}</span>
                          </div>
                        )}
                      </div>
                      {(onInspectEngine || onOpenHeadToHeadDiff) && (
                        <div className="flex items-center gap-2 pt-1">
                          {onInspectEngine && (
                            <button
                              type="button"
                              data-testid={`advisor-drilldown-${engine.id}`}
                              onClick={() => onInspectEngine('ocr', engine.id)}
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
                          {onOpenHeadToHeadDiff && useCaseRanking.ocrRanked[0] && (
                            <button
                              type="button"
                              data-testid={`advisor-diff-${engine.id}`}
                              onClick={() => {
                                const opp =
                                  useCaseRanking.ocrRanked.find((x) => x.engine.id !== engine.id)?.engine.id ||
                                  engine.id;
                                onOpenHeadToHeadDiff('ocr', engine.id, opp);
                              }}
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
            })}
          </div>

          {filteredOcrRanked.length > 3 && (
            <button
              type="button"
              data-testid="toggle-more-ocr-btn"
              onClick={() => setShowAllOcr((v) => !v)}
              className="mt-auto pt-2 border-t border-[var(--border)]/60 text-[11px] font-semibold text-[var(--accent)] hover:underline flex items-center justify-center gap-1 cursor-pointer"
            >
              <span>
                {showAllOcr
                  ? t('benchmarks.showTopThreeOnly', { defaultValue: 'Show Top 3 only' })
                  : t('benchmarks.showMoreEngines', {
                      defaultValue: `Show remaining (${filteredOcrRanked.length - 3})`,
                      count: filteredOcrRanked.length - 3,
                    })}
              </span>
              {showAllOcr ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          )}
        </div>

        {/* Translator Column */}
        <div
          data-testid="tested-translator-column"
          className={`bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3 ${
            podiumLayout.shouldStretchColumns ? 'h-full' : ''
          }`}
        >
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
            <div className="flex items-center gap-2">
              <Globe size={16} className="text-[var(--accent)]" />
              <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.topTranslatorTitle', {
                  defaultValue: 'Best Translators for Task',
                })}{' '}
                ({filteredTranslatorRanked.length})
              </h3>
            </div>
            <span className="text-[10.5px] text-emerald-400 font-mono font-semibold">
              {t('benchmarks.realMeasurementPill', { defaultValue: '✓ REAL MEASUREMENT' })}
            </span>
          </div>

          <div
            data-testid="tested-translator-scroll-list"
            className="flex flex-col gap-2.5"
          >
            {visibleTranslatorList.map((item, idx) => {
              const { engine, taskScore } = item;
              const isCurrent =
                activeTranslatorId.toLowerCase() === engine.id.toLowerCase();
              const detailsKey = `trans:${engine.id}`;
              const isDetailsOpen = Boolean(expandedDetailsIds[detailsKey]);
              const speedVerdict = formatSpeedVerdict(engine.avgLatencyMs);
              const qualVerdict = formatAccuracyVerdict(engine.supportedQualityScore);
              const costEst = estimateEngineCost({
                engineId: engine.id,
                kind: 'translator',
                qualityScore: taskScore,
                category: engine.category,
              });
              const freshness = computeMeasurementFreshness(engine.testedAt);

              return (
                <div
                  key={engine.id}
                  data-testid={`tested-translator-card-${engine.id}`}
                  className={`bg-[var(--control-bg)]/40 border rounded-xl p-3 flex flex-col gap-2.5 transition-colors ${
                    isCurrent
                      ? 'border-[var(--accent)]'
                      : idx === 0
                        ? 'border-emerald-500/40'
                        : 'border-[var(--border)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-md font-mono font-bold text-[11px] flex items-center justify-center shrink-0 tabular-nums ${
                          idx === 0
                            ? 'bg-amber-500/20 text-amber-400'
                            : idx === 1
                              ? 'bg-slate-400/20 text-slate-300'
                              : idx === 2
                                ? 'bg-orange-500/20 text-orange-400'
                                : 'bg-[var(--panel)] text-[var(--fg-dim)]'
                        }`}
                      >
                        #{idx + 1}
                      </span>
                      <div className="w-7 h-7 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0">
                        <EngineIcon id={engine.id} size={16} />
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span className="text-[13px] font-bold text-[var(--fg-heading)] truncate">
                          {engine.name}
                        </span>
                        <span
                          data-testid={`advisor-translator-cost-${engine.id}`}
                          className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                            costEst.isFree
                              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                              : 'bg-amber-500/12 text-amber-300 border-amber-500/35'
                          }`}
                        >
                          {costEst.isFree
                            ? costEst.tier === 'free_offline'
                              ? 'Offline $0'
                              : '$0'
                            : formatUsdEstimate(costEst.usdPerSrtFile) + '/SRT'}
                        </span>
                        {isCurrent && (
                          <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                            {t('benchmarks.activeLabel', { defaultValue: 'Active' })}
                          </span>
                        )}
                        {engine.cloneOfEngineId && (
                          <button
                            type="button"
                            data-testid={`advisor-clone-badge-${engine.id}`}
                            onClick={() => onInspectEngine?.('translator', engine.id)}
                            className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/35 cursor-pointer"
                          >
                            Clone: {engine.cloneOfEngineId} ({engine.cloneOverlapPct ?? 100}%)
                          </button>
                        )}
                        {engine.isTailUnstable && (
                          <span
                            data-testid={`advisor-tail-badge-${engine.id}`}
                            title={engine.tailSeverityLabel}
                            className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35"
                          >
                            {t('benchmarks.unstableP95Badge', {
                              ratio: engine.tailLatencyRatio,
                              defaultValue: `Unstable P95 (${engine.tailLatencyRatio}×)`,
                            })}
                          </span>
                        )}
                        {freshness.status === 'stale' && freshness.ageDays !== null && (
                          <span
                            data-testid={`advisor-translator-stale-${engine.id}`}
                            title={t('benchmarks.freshnessStaleHint', {
                              defaultValue: 'Stale (>30d) — refresh',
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
                          data-testid={`use-translator-${engine.id}`}
                          onClick={() => onApplySingleTranslator(engine.id)}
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
                    <div className="flex flex-col">
                      <span className="text-[10px] text-[var(--fg-dim)]">
                        {t('benchmarks.metricTranslationQuality', {
                          defaultValue: 'Translation quality',
                        })}
                      </span>
                      <span
                        data-testid={`translator-supported-quality-${engine.id}`}
                        className="font-mono font-bold text-[var(--fg-heading)] tabular-nums"
                      >
                        {engine.supportedQualityScore} {t('benchmarks.ptsShort', { defaultValue: 'pts' })}{' '}
                        <span className="font-sans font-normal text-[10px] text-[var(--fg-dim)]">
                          ({t(qualVerdict.labelKey, { defaultValue: qualVerdict.defaultLabel })})
                        </span>
                      </span>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[10px] text-[var(--fg-dim)]">
                        {t('benchmarks.metricSpeed', { defaultValue: 'Speed' })}
                      </span>
                      <span className="font-mono font-bold text-[var(--fg-heading)] tabular-nums">
                        {engine.avgLatencyMs} ms{' '}
                        <span className="font-sans font-normal text-[10px] text-[var(--fg-dim)]">
                          ({t(speedVerdict.labelKey, { defaultValue: speedVerdict.defaultLabel })})
                        </span>
                      </span>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[10px] text-[var(--fg-dim)]">
                        {t('benchmarks.metricHudFit', { defaultValue: 'HUD fit' })}
                      </span>
                      <span className="font-mono font-bold text-[var(--fg-heading)] tabular-nums">
                        {engine.scores.hudLengthFit}%
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border)]/50 text-[11px]">
                    <span className="text-[var(--fg-dim)] truncate">
                      {engine.bestFor[0] || ''}
                    </span>

                    <button
                      type="button"
                      data-testid={`toggle-translator-details-${engine.id}`}
                      onClick={() => toggleDetails(detailsKey)}
                      className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--accent)] hover:underline cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <span>
                        {isDetailsOpen
                          ? t('benchmarks.hideDetails', { defaultValue: 'Hide details' })
                          : t('benchmarks.showDetails', { defaultValue: 'Measurement details' })}
                      </span>
                      {isDetailsOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                  </div>

                  {isDetailsOpen && (
                    <div className="pt-2 border-t border-[var(--border)]/50 flex flex-col gap-2 text-[11px]">
                      {engine.provenanceLabel && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[9.5px] font-mono">
                          <span
                            data-testid={`advisor-translator-provenance-${engine.id}`}
                            className={`font-bold px-1.5 py-0.5 rounded border ${
                              engine.isSimulated
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                : engine.provenanceKind === 'user_pc_live'
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                  : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                            }`}
                          >
                            {engine.provenanceLabel}
                          </span>
                          {!costEst.isFree && (
                            <span className="font-bold px-1.5 py-0.5 rounded border bg-amber-500/10 text-amber-300 border-amber-500/30">
                              ${costEst.usdPer1MChars}/1M • {formatUsdEstimate(costEst.usdPerHourLiveHud)}/h HUD • {formatUsdEstimate(costEst.usdPerSrtFile)}/SRT
                            </span>
                          )}
                        </div>
                      )}
                      {engine.scoreAttribution && (
                        <div className="p-2 rounded-lg bg-[var(--panel)]/80 border border-[var(--border)]/70 flex flex-col gap-1">
                          <span className="text-[10.5px] font-mono text-[var(--fg-heading)]">
                            {t('benchmarks.advisor.formulaPrefix', { defaultValue: 'Formula:' })}{' '}
                            {engine.scoreAttribution.formulaSummary}
                          </span>
                          {engine.scoreAttribution.bottleneckHint && (
                            <span className="text-[10.5px] text-amber-300">
                              {engine.scoreAttribution.bottleneckHint}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[10.5px] tabular-nums bg-[var(--panel)]/60 rounded-lg p-2">
                        <div>
                          <span className="text-[var(--fg-dim)] block text-[9.5px]">
                            {t('benchmarks.advisor.completenessLabel', {
                              defaultValue: 'Completeness',
                            })}
                          </span>
                          <span
                            data-testid={`translator-completeness-${engine.id}`}
                            className="font-bold text-sky-400"
                          >
                            {engine.scores.reliabilityScore}% ({engine.testedSamplesCount}/{engine.totalSamplesCount})
                          </span>
                        </div>
                        <div>
                          <span className="text-[var(--fg-dim)] block text-[9.5px]">chrF++</span>
                          <span className="font-bold text-[var(--fg-heading)]">{engine.scores.contextualQuality}%</span>
                        </div>
                        <div>
                          <span className="text-[var(--fg-dim)] block text-[9.5px]">
                            {t('benchmarks.advisor.assSrtTagsLabel', {
                              defaultValue: 'ASS/SRT Tags',
                            })}
                          </span>
                          <span className="font-bold text-[var(--fg-heading)]">{engine.scores.formattingPreservation}%</span>
                        </div>
                        <div>
                          <span className="text-[var(--fg-dim)] block text-[9.5px]">CJK</span>
                          <span className="font-bold text-[var(--fg-heading)]">{engine.scores.asianLanguages}%</span>
                        </div>
                      </div>
                      <div className="flex flex-col gap-0.5 text-[var(--fg)]">
                        {engine.bestFor.map((point, pIdx) => (
                          <div key={pIdx} className="flex items-start gap-1.5">
                            <Check size={12} className="text-emerald-400 shrink-0 mt-0.5" />
                            <span>{point}</span>
                          </div>
                        ))}
                        {engine.weaknesses[0] && (
                          <div className="flex items-start gap-1.5 text-[var(--fg-dim)]">
                            <AlertTriangle size={11} className="text-amber-400 shrink-0 mt-0.5" />
                            <span>{engine.weaknesses[0]}</span>
                          </div>
                        )}
                      </div>
                      {(onInspectEngine || onOpenHeadToHeadDiff) && (
                        <div className="flex items-center gap-2 pt-1">
                          {onInspectEngine && (
                            <button
                              type="button"
                              data-testid={`advisor-drilldown-${engine.id}`}
                              onClick={() => onInspectEngine('translator', engine.id)}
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
                          {onOpenHeadToHeadDiff && useCaseRanking.translatorRanked[0] && (
                            <button
                              type="button"
                              data-testid={`advisor-diff-${engine.id}`}
                              onClick={() => {
                                const opp =
                                  useCaseRanking.translatorRanked.find((x) => x.engine.id !== engine.id)?.engine.id ||
                                  engine.id;
                                onOpenHeadToHeadDiff('translator', engine.id, opp);
                              }}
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
            })}
          </div>

          {filteredTranslatorRanked.length > 3 && (
            <button
              type="button"
              data-testid="toggle-more-translator-btn"
              onClick={() => setShowAllTranslators((v) => !v)}
              className="mt-auto pt-2 border-t border-[var(--border)]/60 text-[11px] font-semibold text-[var(--accent)] hover:underline flex items-center justify-center gap-1 cursor-pointer"
            >
              <span>
                {showAllTranslators
                  ? t('benchmarks.showTopThreeOnly', { defaultValue: 'Show Top 3 only' })
                  : t('benchmarks.showMoreEngines', {
                      defaultValue: `Show remaining (${filteredTranslatorRanked.length - 3})`,
                      count: filteredTranslatorRanked.length - 3,
                    })}
              </span>
              {showAllTranslators ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          )}
        </div>
      </div>

      {/* 4. 2-Stage Hybrid Pipeline Card */}
      {hybridCombo &&
        (HYBRID_SHOWCASE_CASES.includes(selectedUseCaseId) ||
          useCaseRanking.layoutDetectors.length > 0) && (
          <div
            data-testid="hybrid-pipeline-card"
            className="bg-[var(--panel)] border border-purple-500/35 rounded-xl p-3 flex flex-col gap-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-7 h-7 rounded-lg bg-purple-500/15 border border-purple-500/35 flex items-center justify-center text-purple-400 shrink-0">
                  <Layers size={15} />
                </div>
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-400">
                    {t('benchmarks.advisor.hybridBadge', { defaultValue: '2-STAGE HYBRID' })}
                  </span>
                  <span className="text-[12px] font-bold text-[var(--fg-heading)]">
                    PP-DocLayout-S + {hybridCombo.recognizerName}
                  </span>
                  <span className="text-[10.5px] font-mono tabular-nums text-[var(--fg-dim)]">
                    {t('benchmarks.advisor.hybridStats', {
                      warmMs: hybridCombo.estimatedWarmMs,
                      sep: hybridCombo.projectedSeparationScore,
                      iou: hybridCombo.projectedBoundsIoU,
                      defaultValue: 'Warm ~{{warmMs}} ms • Separation {{sep}}% • IoU ~{{iou}}%',
                    })}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 max-w-full xl:shrink-0 text-[10.5px] font-mono">
                <button
                  type="button"
                  data-testid="run-hybrid-pipeline-btn"
                  disabled={Boolean(testingEngineId) || isBatchRunning}
                  onClick={() => onRunHybridPipeline(hybridCombo.recognizerId)}
                  className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-bold cursor-pointer transition-colors"
                >
                  {t('benchmarks.advisor.testHybridBtn', { defaultValue: 'Test 2-Stage Hybrid' })}
                </button>
                <button
                  type="button"
                  onClick={onOpenInspectorForDocLayout}
                  className="px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/35 border border-purple-500/40 text-[var(--fg-heading)] font-bold cursor-pointer transition-colors"
                >
                  {t('benchmarks.advisor.inspectorBtn', { defaultValue: 'Inspector' })}
                </button>
                <button
                  type="button"
                  data-testid="toggle-hybrid-details-btn"
                  onClick={() => setIsHybridExpanded((v) => !v)}
                  className="px-2 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <span>{t('benchmarks.advisor.detailsBtn', { defaultValue: 'Details' })}</span>
                  {isHybridExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
              </div>
            </div>

            {isHybridExpanded && (
              <div className="pt-2 border-t border-purple-500/20 flex flex-col gap-1.5">
                <p className="text-[11px] text-[var(--fg-dim)] leading-snug">
                  {hybridCombo.rationale}
                </p>
                {useCaseRanking.layoutDetectors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {useCaseRanking.layoutDetectors.map((det) => (
                      <span
                        key={det.id}
                        data-testid={`layout-detector-chip-${det.id}`}
                        className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--control-bg)] border border-purple-500/30 text-[var(--fg-dim)]"
                      >
                        {t('benchmarks.advisor.layoutDetectorChip', {
                          name: det.name,
                          done: det.testedScenesCount,
                          total: det.totalScenesCount,
                          iou: det.scores.boundsIoU,
                          warmMs: det.warmP50Ms || det.avgLatencyMs,
                          defaultValue:
                            '{{name}}: Coverage {{done}}/{{total}} • IoU {{iou}}% • Warm {{warmMs}}ms',
                        })}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {hybridRunResult && (
              <div
                data-testid="hybrid-run-result-strip"
                className="pt-2 border-t border-purple-500/25 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums"
              >
                <span className="text-[var(--fg-heading)]">
                  {t('benchmarks.advisor.hybridMeasuredLive', {
                    scene: hybridRunResult.sceneId,
                    detector: hybridRunResult.detectorId,
                    recognizer: hybridRunResult.recognizerId,
                    defaultValue: 'Measured live ({{scene}} • {{detector}} + {{recognizer}}):',
                  })}
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-emerald-400 font-bold">
                    {t('benchmarks.advisor.hybridScoreVal', {
                      score: hybridRunResult.hybridScore,
                      defaultValue: 'Score: {{score}}/100',
                    })}
                  </span>
                  <span className="text-[var(--fg)]">
                    {t('benchmarks.advisor.hybridCroppedTextVal', {
                      pct: hybridRunResult.croppedTextAccuracyPct,
                      done: hybridRunResult.cropSuccessCount,
                      total: hybridRunResult.cropTotalCount,
                      defaultValue: 'Cropped text: {{pct}}% ({{done}}/{{total}})',
                    })}
                  </span>
                  <span className="text-[var(--fg)]">
                    {t('benchmarks.advisor.hybridTimeVal', {
                      ms: hybridRunResult.totalWarmMs,
                      defaultValue: 'Time: {{ms}} ms',
                    })}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

      {/* 4b. Dedicated Context Dictionary Engines Card */}
      {(useCaseRanking.dictionaryEngines?.length ?? 0) > 0 && (
        <div
          data-testid="dictionary-engines-card"
          className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen size={15} className="text-purple-400 shrink-0" />
              <h3 className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.dictionarySectionTitle', {
                  defaultValue: 'Context dictionaries & terms (single words)',
                })}
              </h3>
              <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                ({useCaseRanking.dictionaryEngines?.length ?? 0})
              </span>
            </div>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              {t('benchmarks.advisor.dictionaryRoleNote', {
                defaultValue:
                  'Separate role: excluded from full-sentence MT translator rankings',
              })}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {useCaseRanking.dictionaryEngines?.map((dict) => (
              <div
                key={dict.id}
                data-testid={`dictionary-engine-card-${dict.id}`}
                className="p-2.5 rounded-xl bg-[var(--control-bg)]/45 border border-[var(--border)] flex items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0">
                    <EngineIcon id={dict.id} size={15} />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[12px] font-bold text-[var(--fg-heading)] truncate">
                        {dict.name}
                      </span>
                      <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/35">
                        {t('benchmarks.advisor.dictionaryBadge', { defaultValue: 'DICTIONARY' })}
                      </span>
                    </div>
                    <span className="text-[10.5px] text-[var(--fg-dim)] truncate">
                      {dict.dictionaryScore !== null && dict.dictionaryScore !== undefined
                        ? t('benchmarks.advisor.dictionaryQualityVal', {
                            score: dict.dictionaryScore,
                            done: dict.dictionaryTestedCount ?? 0,
                            defaultValue: 'Entry quality: {{score}}/100 ({{done}}/5)',
                          })
                        : dict.specialization}
                    </span>
                  </div>
                </div>

                <BenchmarkTestButton
                  engineId={dict.id}
                  testingEngineId={testingEngineId}
                  isStopping={isStopping}
                  isBatchRunning={isBatchRunning}
                  testActionLabel={
                    dict.tested
                      ? t('common.refresh', { defaultValue: 'Refresh' })
                      : t('benchmarks.advisor.testDictionaryBtn', {
                          defaultValue: 'Test dictionary',
                        })
                  }
                  onTest={() => onTestSingleTranslator(dict.id)}
                  onStopTest={onStopTest}
                  size="sm"
                  className="shrink-0"
                  data-testid={`test-dict-${dict.id}`}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. Collapsible Pending / Untested Engines Section */}
      {totalPendingCount > 0 && (
        <div
          data-testid="pending-engines-section"
          className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FlaskConical size={15} className="text-amber-400 shrink-0" />
              <span className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.pendingSectionTitle', {
                  defaultValue: 'Engines pending testing or requiring configuration ({{count}})',
                  count: totalPendingCount,
                })}
              </span>
              <span className="text-[11px] font-mono text-[var(--fg-dim)] tabular-nums">
                ({useCaseRanking.ocrPending.length} OCR • {useCaseRanking.translatorPending.length}{' '}
                {t('benchmarks.translatorsGroup', { defaultValue: 'Translators' })})
              </span>
            </div>

            <div className="flex items-center gap-2">
              {shouldShowPendingContent && (
                <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--control-bg)] p-0.5 text-[10.5px]">
                  <button
                    type="button"
                    data-testid="pending-mode-buckets"
                    onClick={() => setPendingViewMode('buckets')}
                    className={`px-2 py-0.5 rounded font-bold cursor-pointer transition-colors ${
                      pendingViewMode === 'buckets'
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                    }`}
                  >
                    {t('benchmarks.advisor.pendingBucketsMode', {
                      defaultValue: '3 action groups',
                    })}
                  </button>
                  <button
                    type="button"
                    data-testid="pending-mode-filter"
                    onClick={() => setPendingViewMode('filter')}
                    className={`px-2 py-0.5 rounded font-bold cursor-pointer transition-colors ${
                      pendingViewMode === 'filter'
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                    }`}
                  >
                    {t('benchmarks.advisor.pendingSplitMode', {
                      defaultValue: 'OCR / Translators split',
                    })}
                  </button>
                </div>
              )}

              <button
                type="button"
                data-testid="toggle-pending-section-btn"
                onClick={() => setShowPendingSection((v) => !v)}
                className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg)] flex items-center gap-1 cursor-pointer"
              >
                <span>
                  {shouldShowPendingContent
                    ? t('benchmarks.hideList', { defaultValue: 'Collapse list' })
                    : t('benchmarks.showList', { defaultValue: 'Expand list' })}
                </span>
                {shouldShowPendingContent ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            </div>
          </div>

          {shouldShowPendingContent && pendingViewMode === 'buckets' && (
            <div data-testid="pending-action-buckets" className="flex flex-col gap-4 pt-2 border-t border-[var(--border)]">
              {(
                ['needs_user_config', 'needs_web_session', 'upstream_blocked'] as PendingActionBucketId[]
              ).map((bucketId) => {
                const items = pendingActionBuckets[bucketId];
                const meta = PENDING_ACTION_BUCKET_META[bucketId];
                return (
                  <div
                    key={bucketId}
                    data-testid={`pending-bucket-${bucketId}`}
                    className="rounded-xl border border-[var(--border)] bg-[var(--control-bg)]/25 p-3 flex flex-col gap-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded border ${
                              bucketId === 'needs_user_config'
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                : bucketId === 'needs_web_session'
                                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                                  : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                            }`}
                          >
                            {t('benchmarks.advisor.enginesCountBadge', {
                              count: items.length,
                              defaultValue: '{{count}} engines',
                            })}
                          </span>
                          <h4 className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                            {meta.title}
                          </h4>
                        </div>
                        <span className="text-[11px] text-[var(--fg-dim)]">{meta.subtitle}</span>
                      </div>
                      {bucketId === 'needs_user_config' && onNavigateSettings && (
                        <button
                          type="button"
                          data-testid="bucket-open-settings-btn"
                          onClick={onNavigateSettings}
                          className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-amber-500/40 text-amber-300 text-[10.5px] font-bold cursor-pointer transition-colors"
                        >
                          {t('benchmarks.advisor.openSettingsKeysModels', {
                            defaultValue: 'Open Settings (keys / models)',
                          })}
                        </button>
                      )}
                    </div>

                    {items.length === 0 ? (
                      <span className="text-[11px] text-[var(--fg-dim)] italic">
                        {t('benchmarks.advisor.noEnginesInGroup', {
                          defaultValue: 'No engines in this group.',
                        })}
                      </span>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                        {items.map(({ kind, engine }) => {
                          const classification = engine.errorClassification || {
                            category: 'pending' as const,
                            label: meta.actionHint,
                            badgeLabel:
                              kind === 'ocr'
                                ? 'OCR'
                                : t('benchmarks.translatorLabel', { defaultValue: 'Translator' }),
                            shortHint: meta.actionHint,
                            description: engine.pendingReason || meta.subtitle,
                            actionHint: meta.actionHint,
                            colorClass: 'text-[var(--fg-dim)]',
                            borderClass: 'border-[var(--border)]',
                            bgClass: 'bg-[var(--control-bg)]/40',
                            badgeClass: 'bg-[var(--panel)] text-[var(--fg-dim)]',
                            iconName: 'clock' as const,
                          };
                          return renderPendingEngineCard(
                            engine,
                            classification,
                            () =>
                              kind === 'ocr'
                                ? onTestSingleOcr(engine.id)
                                : onTestSingleTranslator(engine.id),
                            kind === 'ocr'
                              ? t('benchmarks.advisor.testOcrBtn', { defaultValue: 'Test OCR' })
                              : t('benchmarks.advisor.testTranslatorBtn', {
                                  defaultValue: 'Test Translator',
                                })
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {shouldShowPendingContent && pendingViewMode === 'filter' && (
            <div className="flex flex-col gap-5 pt-2 border-t border-[var(--border)]">
              {useCaseRanking.ocrPending.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-2">
                    <Eye size={14} className="text-amber-400" />
                    <h3 className="text-[12px] font-bold text-amber-400 uppercase tracking-wide">
                      {t('benchmarks.ocrEnginesGroup', { defaultValue: 'OCR Engines' })} (
                      {useCaseRanking.ocrPending.length})
                    </h3>
                  </div>

                  {renderPendingFilterBar(
                    ocrPendingFilter,
                    setOcrPendingFilter,
                    ocrSearchQuery,
                    setOcrSearchQuery,
                    ocrCategoryCounts,
                    useCaseRanking.ocrPending.length
                  )}

                  {filteredOcrPending.length === 0 ? (
                    <div className="p-4 rounded-xl bg-[var(--control-bg)]/30 border border-dashed border-[var(--border)] text-center flex flex-col items-center gap-1.5">
                      <span className="text-[11px] text-[var(--fg-dim)]">
                        {t('benchmarks.advisor.noOcrInFilter', {
                          defaultValue: 'No OCR engines in the selected filter category.',
                        })}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setOcrPendingFilter('all');
                          setOcrSearchQuery('');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[10.5px] font-bold cursor-pointer"
                      >
                        {t('benchmarks.advisor.showAllCount', {
                          count: useCaseRanking.ocrPending.length,
                          defaultValue: 'Show all ({{count}})',
                        })}
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                      {filteredOcrPending.map(({ engine, classification }) =>
                        renderPendingEngineCard(
                          engine,
                          classification,
                          () => onTestSingleOcr(engine.id),
                          t('benchmarks.testOnPc', { defaultValue: 'Test on PC' })
                        )
                      )}
                    </div>
                  )}
                </div>
              )}

              {useCaseRanking.translatorPending.length > 0 && (
                <div
                  className={`flex flex-col gap-2.5 ${
                    useCaseRanking.ocrPending.length > 0 ? 'pt-4 border-t border-[var(--border)]' : ''
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Globe size={14} className="text-amber-400" />
                    <h3 className="text-[12px] font-bold text-amber-400 uppercase tracking-wide">
                      {t('benchmarks.advisor.translatorEnginesGroup', {
                        defaultValue: 'Translator Engines',
                      })}{' '}
                      ({useCaseRanking.translatorPending.length})
                    </h3>
                  </div>

                  {renderPendingFilterBar(
                    translatorPendingFilter,
                    setTranslatorPendingFilter,
                    translatorSearchQuery,
                    setTranslatorSearchQuery,
                    translatorCategoryCounts,
                    useCaseRanking.translatorPending.length
                  )}

                  {filteredTranslatorPending.length === 0 ? (
                    <div className="p-4 rounded-xl bg-[var(--control-bg)]/30 border border-dashed border-[var(--border)] text-center flex flex-col items-center gap-1.5">
                      <span className="text-[11px] text-[var(--fg-dim)]">
                        {t('benchmarks.advisor.noTranslatorsInFilter', {
                          defaultValue: 'No translator engines in the selected filter category.',
                        })}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setTranslatorPendingFilter('all');
                          setTranslatorSearchQuery('');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[10.5px] font-bold cursor-pointer"
                      >
                        {t('benchmarks.advisor.showAllCount', {
                          count: useCaseRanking.translatorPending.length,
                          defaultValue: 'Show all ({{count}})',
                        })}
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                      {filteredTranslatorPending.map(({ engine, classification }) =>
                        renderPendingEngineCard(
                          engine,
                          classification,
                          () => onTestSingleTranslator(engine.id),
                          t('benchmarks.testOnPc', { defaultValue: 'Test on PC' })
                        )
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
