import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  Eye,
  FlaskConical,
  Gamepad2,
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
import { PolishTtsCatalogCard } from './PolishTtsCatalogCard';
import { DialogueAttributionBenchmarkCard } from './DialogueAttributionBenchmarkCard';
import {
  BENCHMARK_USE_CASES,
  computeHudFrameBudget,
  getRecommendedEnginesForUseCase,
  type BenchmarkErrorCategory,
  type BenchmarkErrorClassification,
  type BenchmarkUseCaseId,
  type HybridCropEvaluation,
  type OcrEngineBenchmarkProfile,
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
import { PodiumEngineCard, type PodiumMetaItem } from './PodiumEngineCard';
import {
  computeActiveVsRecommendedDelta,
  computeRankComparison,
  formatAccuracyVerdict,
  formatBgCleanScoreVerdict,
  formatDeltaPoints,
  formatLocaleDecimal,
  formatSpeedVerdict,
  partitionClonedTranslators,
  resolveCanonicalActiveOcrId,
  resolveCanonicalActiveTranslatorId,
  summarizeFreshnessRange,
} from './benchmarkPresentation';
import { BookmarkPlus } from 'lucide-react';
import {
  createProfileFromBenchmarkCombo,
  loadGameProfiles,
  saveActiveGameProfileId,
  saveGameProfiles,
  upsertGameProfile,
} from '../../utils/gameProfiles';
import { AdvisorHybridAndDictionaryCards } from './AdvisorHybridAndDictionaryCards';
import { AdvisorPendingEnginesSection } from './AdvisorPendingEnginesSection';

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
  onSaveComboAsProfile?: (ocrId: string, translatorId: string, useCaseTitle: string) => void;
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
  onOpenRunnerTab?: () => void;
  onOpenVoicesArena?: () => void;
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
  onSaveComboAsProfile,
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
  onOpenRunnerTab,
  onOpenVoicesArena,
}) => {
  const { t, i18n } = useTranslation();
  const [expandedDetailsIds, setExpandedDetailsIds] = useState<Record<string, boolean>>({});
  const [showAllOcr, setShowAllOcr] = useState(false);
  const [showAllTranslators, setShowAllTranslators] = useState(false);
  const [showClones, setShowClones] = useState(false);
  const [freeOfflineOnly, setFreeOfflineOnly] = useState(false);
  const [savedProfileFlash, setSavedProfileFlash] = useState<string | null>(null);

  const handleSaveComboProfile = (ocrId: string, translatorId: string, useCaseTitle: string) => {
    if (onSaveComboAsProfile) {
      onSaveComboAsProfile(ocrId, translatorId, useCaseTitle);
    } else {
      const existing = loadGameProfiles();
      const created = createProfileFromBenchmarkCombo({
        name: useCaseTitle,
        ocrEngine: ocrId,
        translationProvider: translatorId,
        sourceLang: settings.translation.source_language,
        targetLang: settings.translation.target_language,
        gameMode: true,
        gameHudMode: settings.translation.game_hud_mode === 'floating' ? 'floating' : 'inplace',
      });
      const updated = upsertGameProfile(existing, created);
      const saved = updated.find(
        (p) => p.name.trim().toLowerCase() === created.name.trim().toLowerCase()
      );
      saveGameProfiles(updated);
      saveActiveGameProfileId(saved?.id ?? created.id);
    }
    setSavedProfileFlash(useCaseTitle);
    window.setTimeout(() => setSavedProfileFlash(null), 2600);
  };

  const selectedUseCase = useMemo(
    () =>
      BENCHMARK_USE_CASES.find((u) => u.id === selectedUseCaseId) ||
      BENCHMARK_USE_CASES[0],
    [selectedUseCaseId]
  );

  const recommendedForUseCase = useMemo(
    () => getRecommendedEnginesForUseCase(selectedUseCaseId),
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

  const activeOcrDisplayName = useMemo(() => {
    const match =
      useCaseRanking.ocrRanked.find((item) => item.engine.id === activeOcrId)?.engine ??
      useCaseRanking.ocrPending.find((e) => e.id === activeOcrId);
    return t(`benchmarks.ocrName.${activeOcrId.replace(/:/g, '_')}`, {
      defaultValue: match?.name || activeOcrId,
    });
  }, [activeOcrId, t, useCaseRanking.ocrRanked, useCaseRanking.ocrPending]);

  const activeTranslatorDisplayName = useMemo(() => {
    const match =
      useCaseRanking.translatorRanked.find(
        (item) => item.engine.id.toLowerCase() === activeTranslatorId.toLowerCase()
      )?.engine ??
      useCaseRanking.translatorPending.find(
        (e) => e.id.toLowerCase() === activeTranslatorId.toLowerCase()
      ) ??
      useCaseRanking.dictionaryEngines?.find(
        (e) => e.id.toLowerCase() === activeTranslatorId.toLowerCase()
      );
    return match?.name || activeTranslatorId;
  }, [
    activeTranslatorId,
    useCaseRanking.translatorRanked,
    useCaseRanking.translatorPending,
    useCaseRanking.dictionaryEngines,
  ]);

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

  const heroPair = useMemo(() => {
    const e2eCombo = useCaseRanking.recommendedE2eCombo;
    const heroOcrItem =
      (e2eCombo && filteredOcrRanked.find((x) => x.engine.id === e2eCombo.ocrId)) ||
      filteredOcrRanked[0];
    const heroTranslatorItem =
      (e2eCombo &&
        filteredTranslatorRanked.find((x) => x.engine.id === e2eCombo.translatorId)) ||
      filteredTranslatorRanked[0];
    return { e2eCombo, heroOcrItem, heroTranslatorItem };
  }, [useCaseRanking.recommendedE2eCombo, filteredOcrRanked, filteredTranslatorRanked]);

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
        recommendedOverride:
          heroPair.e2eCombo && heroPair.heroOcrItem && heroPair.heroTranslatorItem
            ? {
                ocrId: heroPair.heroOcrItem.engine.id,
                translatorId: heroPair.heroTranslatorItem.engine.id,
                combinedScore: heroPair.e2eCombo.combinedScore,
                totalLatencyMs: heroPair.e2eCombo.estimatedWarmLatencyMs,
              }
            : undefined,
      }),
    [activeOcrId, activeTranslatorId, useCaseRanking.ocrRanked, useCaseRanking.translatorRanked, heroPair]
  );

  const translatorPartition = useMemo(
    () =>
      partitionClonedTranslators(
        filteredTranslatorRanked,
        showClones,
        activeTranslatorId
      ),
    [filteredTranslatorRanked, showClones, activeTranslatorId]
  );

  const visibleOcrList = showAllOcr
    ? filteredOcrRanked
    : filteredOcrRanked.slice(0, 3);
  const visibleTranslatorList = showAllTranslators
    ? translatorPartition.visible
    : translatorPartition.visible.slice(0, 3);

  const topOcrBaseline = filteredOcrRanked[0]
    ? {
        score: filteredOcrRanked[0].taskScore,
        ms: filteredOcrRanked[0].engine.warmP50Ms || filteredOcrRanked[0].engine.avgLatencyMs,
      }
    : null;
  const topTranslatorBaseline = translatorPartition.visible[0]
    ? {
        score: translatorPartition.visible[0].taskScore,
        ms:
          translatorPartition.visible[0].engine.warmP50Ms ||
          translatorPartition.visible[0].engine.avgLatencyMs,
      }
    : null;

  const globalFreshness = useMemo(() => {
    const ages = [
      ...visibleOcrList.map((x) => computeMeasurementFreshness(x.engine.testedAt).ageDays),
      ...visibleTranslatorList.map((x) => computeMeasurementFreshness(x.engine.testedAt).ageDays),
    ];
    return summarizeFreshnessRange(ages);
  }, [visibleOcrList, visibleTranslatorList]);

  const hasNoTestedPair =
    filteredOcrRanked.length === 0 || filteredTranslatorRanked.length === 0;

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Use-Case Scenario Selector */}
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2">
            <Target size={14} className="text-[var(--fg-dim)] shrink-0" />
            <h2 className="text-[13px] font-bold text-[var(--fg-heading)] tracking-tight">
              {t('benchmarks.selectScenario', {
                defaultValue: '1. Choose task',
              })}
            </h2>
          </div>
          <div className="flex items-center flex-wrap gap-3">
            <div
              data-testid="advisor-free-offline-filter"
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--control-bg)] text-[11px] font-medium text-[var(--fg)]"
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
                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--control-bg)] text-[11px] font-medium text-[var(--fg)]"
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
            <span className="text-[11px] text-[var(--fg-dim)] min-w-0 max-w-full break-words">
              {t('benchmarks.activeConfigLabel', {
                defaultValue: 'Active in app:',
              })}{' '}
              <strong className="text-[var(--fg-heading)] font-semibold" title={`${activeOcrId} + ${activeTranslatorId}`}>
                <bdi dir="ltr">{activeOcrDisplayName} + {activeTranslatorDisplayName}</bdi>
              </strong>
            </span>
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl px-3 py-2.5">
        <div className="flex flex-wrap gap-1.5">
          {BENCHMARK_USE_CASES.map((uc) => {
            const isSelected = uc.id === selectedUseCaseId;
            const fullTitle = t(uc.titleKey, { defaultValue: uc.defaultTitle });
            const shortTitle = t(`benchmarks.useCasesShort.${uc.id}`, {
              defaultValue: fullTitle,
            });
            return (
              <button
                key={uc.id}
                type="button"
                data-testid={`usecase-btn-${uc.id}`}
                title={fullTitle}
                aria-label={fullTitle}
                onClick={() => onSelectUseCase(uc.id)}
                className={`px-2.5 py-1.5 rounded-lg border text-start transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--accent)]/12 border-[var(--accent)]/60 text-[var(--fg-heading)] font-semibold'
                    : 'bg-[var(--control-bg)]/50 border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)] font-medium'
                }`}
              >
                <span
                  className={`shrink-0 ${
                    isSelected ? 'text-[var(--accent)]' : 'text-[var(--fg-dim)]'
                  }`}
                >
                  {getUseCaseIcon(uc.iconName, 13)}
                </span>
                <span className="text-[11px] leading-tight whitespace-nowrap">
                  {shortTitle}
                </span>
              </button>
            );
          })}
        </div>
        </div>
      </section>

      {/* 2. Hero Recommendation Banner (2-column, borderless interior surfaces) */}
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2">
            <Zap size={14} className="text-[var(--fg-dim)] shrink-0" />
            <h2 className="text-[13px] font-bold text-[var(--fg-heading)] tracking-tight">
              {t('benchmarks.recommendedSectionHeading', {
                defaultValue: '2. Recommended combo',
              })}
            </h2>
          </div>
        </div>

      {heroPair.heroOcrItem && heroPair.heroTranslatorItem ? (() => {
        const { e2eCombo, heroOcrItem, heroTranslatorItem } = heroPair;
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
        const hudBudget = computeHudFrameBudget({
          ocrWarmMs: heroOcrItem.engine.warmP50Ms || heroOcrItem.engine.avgLatencyMs,
          translatorWarmMs:
            heroTranslatorItem.engine.warmP50Ms || heroTranslatorItem.engine.avgLatencyMs,
          coldStartMs: heroOcrItem.engine.coldStartMs,
        });
        const ocrBarCls =
          hudBudget.tier === 'smooth_hud'
            ? 'bg-emerald-500'
            : hudBudget.tier === 'readable_hud'
              ? 'bg-[var(--fg)]'
              : 'bg-amber-500';
        const trBarCls =
          hudBudget.tier === 'smooth_hud'
            ? 'bg-emerald-300'
            : hudBudget.tier === 'readable_hud'
              ? 'bg-[var(--fg-dim)]'
              : 'bg-amber-300';
        const tierBadgeCls =
          hudBudget.tier === 'smooth_hud'
            ? 'text-emerald-400'
            : hudBudget.tier === 'slow_hud'
              ? 'text-amber-300'
              : 'text-[var(--fg)]';
        const budgetCap = Math.max(hudBudget.budgetTargetMs, 1);
        const ocrTrackPct = Math.min(100, (hudBudget.ocrWarmMs / budgetCap) * 100);
        const trTrackPct = Math.min(
          Math.max(0, 100 - ocrTrackPct),
          (hudBudget.translatorWarmMs / budgetCap) * 100
        );

        return (
        <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Left column: Scenario title, engine pair, comparison with active */}
          <div className="lg:col-span-7 flex flex-col justify-between gap-3 min-w-0">
            <div className="flex flex-col gap-1.5 min-w-0">
              <h3 className="text-[19px] font-bold text-[var(--fg-heading)] leading-snug tracking-tight">
                {t(selectedUseCase.titleKey, {
                  defaultValue: selectedUseCase.defaultTitle,
                })}
              </h3>
              <p className="text-[12.5px] text-[var(--fg-dim)] leading-relaxed">
                {t(selectedUseCase.descriptionKey, {
                  defaultValue: selectedUseCase.defaultDescription,
                })}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--fg-dim)] pt-1">
                <span className="font-medium me-0.5">
                  {t('benchmarks.prioritiesLabel', { defaultValue: 'Priorities:' })}
                </span>
                {selectedUseCase.keyMetrics.map((m, idx) => (
                  <span
                    key={m}
                    className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--control-bg)]/70 text-[var(--fg)]"
                  >
                    {t(`benchmarks.useCases.${selectedUseCase.id}.metrics.${idx}`, {
                      defaultValue: m,
                    })}
                  </span>
                ))}
              </div>
            </div>

            {/* Borderless tonal engine pair strip */}
            <div className="flex flex-wrap items-center gap-3.5 bg-[var(--control-bg)]/50 rounded-xl px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[var(--panel)] flex items-center justify-center shrink-0">
                  <EngineIcon id={heroOcrItem.engine.id} size={20} />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-[10.5px] text-[var(--fg-dim)] tabular-nums">
                    <bdi dir="ltr">OCR · {heroOcrItem.taskScore}/100</bdi>
                  </span>
                  <span className="text-[13px] font-bold text-[var(--fg-heading)] truncate">
                    {t(`benchmarks.ocrName.${heroOcrItem.engine.id.replace(/:/g, '_')}`, {
                      defaultValue: heroOcrItem.engine.name,
                    })}
                  </span>
                </div>
              </div>

              <span className="text-[var(--fg-dim)] font-bold shrink-0">+</span>

              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[var(--panel)] flex items-center justify-center shrink-0">
                  <EngineIcon id={heroTranslatorItem.engine.id} size={20} />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-[10.5px] text-[var(--fg-dim)] tabular-nums">
                    {t('benchmarks.translatorLabel', { defaultValue: 'Translator' })} ·{' '}
                    <bdi dir="ltr">{heroTranslatorItem.taskScore}/100</bdi>
                  </span>
                  <span className="text-[13px] font-bold text-[var(--fg-heading)] truncate">
                    {heroTranslatorItem.engine.name}
                  </span>
                </div>
              </div>
            </div>

            {/* Active vs Recommended comparison + ghost quick test */}
            {activeDelta && (
              <div
                data-testid="active-vs-recommended-delta"
                className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] pt-1"
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                  {activeDelta.isAlreadyOptimal ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                      <Check size={13} />
                      <span>
                        {t('benchmarks.alreadyOptimal', {
                          defaultValue: 'You already use the top tested setup for this task',
                        })}
                      </span>
                    </span>
                  ) : activeDelta.scoreDelta !== null && activeDelta.latencyDeltaMs !== null ? (
                    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 tabular-nums">
                      <span className="text-[var(--fg-dim)]">
                        {t('benchmarks.currentVsCompact', {
                          score: formatDeltaPoints(activeDelta.activeCombinedScore ?? 0, i18n.language),
                          defaultValue: `vs current (${formatDeltaPoints(activeDelta.activeCombinedScore ?? 0, i18n.language)} pts):`,
                        })}
                      </span>
                      <span className={activeDelta.scoreDelta > 1.5 ? 'text-emerald-400 font-semibold' : activeDelta.scoreDelta < -1.5 ? 'text-amber-400 font-semibold' : 'text-[var(--fg)] font-medium'}>
                        {activeDelta.scoreDelta > 0
                          ? `+${formatDeltaPoints(activeDelta.scoreDelta, i18n.language)} ${t('benchmarks.ptsShort', { defaultValue: 'pts' })}`
                          : activeDelta.scoreDelta < 0
                            ? `${formatDeltaPoints(activeDelta.scoreDelta, i18n.language)} ${t('benchmarks.ptsShort', { defaultValue: 'pts' })}`
                            : t('benchmarks.equalQuality', { defaultValue: 'Equal quality' })}
                      </span>
                      <span aria-hidden="true" className="opacity-40">·</span>
                      <span className={activeDelta.latencyDeltaMs <= 0 ? 'text-emerald-400 font-semibold' : 'text-[var(--fg-dim)]'}>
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
                      {Math.abs(activeDelta.scoreDelta) <= 1.5 && (
                        <span
                          className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]"
                          title={t('benchmarks.deltaNearTieHint', {
                            defaultValue: 'Your current setup performs almost identically — keeping it is completely fine',
                          })}
                        >
                          {t('benchmarks.deltaNearTieVerdict', {
                            defaultValue: '≈ Tied',
                          })}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="text-[var(--fg-dim)]">
                      {t('benchmarks.untestedOnPc', {
                        defaultValue: 'Active setup not yet tested on this PC',
                      })}{' '}
                      (<span className="font-medium text-[var(--fg)]">{activeOcrDisplayName} + {activeTranslatorDisplayName}</span>)
                    </span>
                  )}
                </div>

                {onQuickTestActivePair && (
                  <button
                    type="button"
                    data-testid="quick-test-active-pair-btn"
                    disabled={isQuickTestingActivePair || Boolean(testingEngineId) || isBatchRunning}
                    onClick={onQuickTestActivePair}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-[var(--border)] disabled:opacity-50 text-[var(--fg)] hover:text-[var(--fg-heading)] font-medium text-[11px] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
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
            )}
          </div>

          {/* Right column: Score, HUD frame budget, primary CTA */}
          <div className="lg:col-span-5 bg-[var(--control-bg)]/45 rounded-xl p-3.5 flex flex-col justify-between gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              {e2eCombo ? (
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[24px] font-bold leading-none font-mono tabular-nums text-[var(--fg-heading)]">
                      {formatLocaleDecimal(e2eCombo.combinedScore, i18n.language)}
                    </span>
                    <span className="text-[12px] text-[var(--fg-dim)] font-medium">
                      {t('benchmarks.ptsShort', { defaultValue: 'pts' })}
                    </span>
                  </div>
                  <span
                    data-testid="hero-e2e-badge"
                    title={
                      e2eCombo.source === 'measured_e2e'
                        ? `${t('benchmarks.measuredE2eLabel', { defaultValue: 'Measured E2E' })} (${e2eCombo.measuredE2eScenesCount})`
                        : t('benchmarks.modeledE2eLabel', { defaultValue: 'Modeled E2E' })
                    }
                    className="text-[10.5px] text-[var(--fg-dim)] tabular-nums"
                  >
                    <span>{t('benchmarks.pipelineE2eShort', { defaultValue: 'Pipeline E2E' })}:</span>{' '}
                    <span dir="ltr" style={{ unicodeBidi: 'isolate' }} className="inline-block">
                      {`~${e2eCombo.estimatedWarmLatencyMs} ms`}
                    </span>
                    {e2eCombo.source === 'measured_e2e'
                      ? ` (${t('benchmarks.measuredE2eLabel', { defaultValue: 'Measured E2E' })})`
                      : ` (${t('benchmarks.estimatedShort', { defaultValue: 'Est.' })})`}
                    {e2eCombo.ocrCleanerResiliencePct !== null
                      ? ` · Cleaner ${e2eCombo.ocrCleanerResiliencePct}%`
                      : ''}
                  </span>
                </div>
              ) : (
                <div />
              )}

              <span
                data-testid="hero-cost-badge"
                className={`text-[11px] font-medium px-2 py-0.5 rounded-full tabular-nums inline-flex items-center gap-1 ${
                  combinedHudCostUsd === 0
                    ? 'bg-[var(--panel)] text-[var(--fg-dim)]'
                    : 'bg-amber-500/12 text-amber-300'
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
            </div>

            {/* Clean HUD frame budget gauge */}
            <div data-testid="hero-hud-budget-bar" className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                <span className="text-[var(--fg-dim)]">
                  {t('benchmarks.hudFrameBudgetLabel', {
                    defaultValue: 'Live HUD frame budget (Warm P50)',
                  })}
                </span>
                <span className={`font-mono font-semibold tabular-nums ${tierBadgeCls}`}>
                  <bdi dir="ltr">{hudBudget.totalWarmMs} / {budgetCap} ms</bdi>
                </span>
              </div>
              <div
                className="relative w-full h-2 rounded-full bg-[var(--panel)] overflow-hidden flex"
                title={t(`benchmarks.hudTier.${hudBudget.tier}`, {
                  defaultValue: hudBudget.tierLabel,
                })}
              >
                <div
                  className={`h-full ${ocrBarCls} transition-all`}
                  style={{ width: `${ocrTrackPct}%` }}
                  title={`OCR: ${hudBudget.ocrWarmMs} ms (${hudBudget.ocrSharePct}%)`}
                />
                <div
                  className={`h-full ${trBarCls} transition-all`}
                  style={{ width: `${trTrackPct}%` }}
                  title={`${t('benchmarks.translatorLabel', { defaultValue: 'Translator' })}: ${hudBudget.translatorWarmMs} ms (${hudBudget.translatorSharePct}%)`}
                />
                <div
                  className="absolute top-0 bottom-0 w-px bg-[var(--fg-dim)]/45 pointer-events-none"
                  style={{ insetInlineStart: '50%' }}
                  title="500 ms"
                  aria-hidden="true"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[var(--fg-dim)] tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${ocrBarCls}`} aria-hidden="true" />
                  <bdi dir="ltr">
                    OCR: <strong className="font-mono text-[var(--fg)]">{hudBudget.ocrWarmMs} ms ({hudBudget.ocrSharePct}%)</strong>
                  </bdi>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${trBarCls}`} aria-hidden="true" />
                  <span>{t('benchmarks.translatorLabel', { defaultValue: 'Translator' })}:</span>
                  <strong className="font-mono text-[var(--fg)]">
                    <bdi dir="ltr">{hudBudget.translatorWarmMs} ms ({hudBudget.translatorSharePct}%)</bdi>
                  </strong>
                </span>
                {hudBudget.coldStartMs !== null && (
                  <span
                    className="inline-flex items-center gap-1"
                    title={t('benchmarks.coldStartTooltip', {
                      defaultValue: 'One-time model load time on first run after app start',
                    })}
                  >
                    <span>{t('benchmarks.coldShort', { defaultValue: 'Cold' })}:</span>
                    <span className="font-mono text-[var(--fg)]">
                      <bdi dir="ltr">{formatLocaleDecimal(hudBudget.coldStartMs / 1000, i18n.language, 1)}</bdi>{' '}
                      {t('benchmarks.secondsShort', { defaultValue: 's' })}
                    </span>
                  </span>
                )}
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex flex-col gap-2">
              <button
                type="button"
                data-testid="apply-recommended-combo-btn"
                onClick={() =>
                  onApplyCombo(
                    heroOcrItem.engine.id,
                    heroTranslatorItem.engine.id
                  )
                }
                className="btn-primary w-full px-4 py-2.5 rounded-lg font-bold text-[12.5px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-xs"
              >
                <Zap size={14} />
                <span>
                  {t('benchmarks.applyComboBtn', {
                    defaultValue: 'Activate this combo',
                  })}
                </span>
              </button>

              <div className="flex items-center gap-2">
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
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-[var(--border)] disabled:opacity-50 text-[var(--fg)] hover:text-[var(--fg-heading)] font-medium text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FlaskConical size={13} />
                    <span>
                      {t('benchmarks.testE2ePairBtn', {
                        defaultValue: 'Test E2E Pair',
                      })}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="save-combo-as-profile-btn"
                  onClick={() =>
                    handleSaveComboProfile(
                      heroOcrItem.engine.id,
                      heroTranslatorItem.engine.id,
                      t(selectedUseCase.titleKey, {
                        defaultValue: selectedUseCase.defaultTitle,
                      })
                    )
                  }
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] hover:text-[var(--fg-heading)] font-medium text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  title={t('benchmarks.saveAsProfileTooltip', {
                    defaultValue: 'Save this OCR + Translator pair as a Game Profile',
                  })}
                >
                  {savedProfileFlash ? (
                    <>
                      <Check size={13} className="text-emerald-400" />
                      <span className="text-emerald-400">
                        {t('benchmarks.savedAsProfileBtn', {
                          defaultValue: 'Saved Profile',
                        })}
                      </span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus size={13} />
                      <span>
                        {t('benchmarks.saveAsProfileBtn', {
                          defaultValue: 'Save as Profile',
                        })}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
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
      </section>

      {/* 3. Two-Column Simplified Podium (TOP 3 highlighted + Expandable Details) */}
      <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <Eye size={14} className="text-[var(--fg-dim)] shrink-0" />
          <h2 className="text-[13px] font-bold text-[var(--fg-heading)] tracking-tight">
            {t('benchmarks.compareEnginesHeading', {
              defaultValue: '3. Compare individual engines',
            })}
          </h2>
        </div>
        {globalFreshness?.mostlyStale && (
          <div
            data-testid="global-freshness-banner"
            className="text-[10.5px] text-[var(--fg)] inline-flex flex-wrap items-center gap-1.5"
          >
            <AlertTriangle size={12} className="text-amber-400 shrink-0" />
            <span>
              {t('benchmarks.globalFreshnessBanner', {
                minDays: globalFreshness.minDays,
                maxDays: globalFreshness.maxDays,
                defaultValue: `Shown measurements are ${globalFreshness.minDays}–${globalFreshness.maxDays} days old (>30d) — consider refreshing.`,
              })}
            </span>
            {onOpenRunnerTab && (
              <button
                type="button"
                data-testid="advisor-refresh-stale-btn"
                onClick={onOpenRunnerTab}
                className="px-2 py-0.5 rounded bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg-heading)] font-semibold cursor-pointer transition-colors"
              >
                {t('benchmarks.refreshNowBtn', { defaultValue: 'Refresh' })}
              </button>
            )}
          </div>
        )}
      </div>
      <div
        data-testid="tested-podium-grid"
        className={`grid grid-cols-1 lg:grid-cols-2 gap-4 ${
          podiumLayout.shouldStretchColumns && showAllOcr === showAllTranslators
            ? 'items-stretch'
            : 'items-start'
        }`}
      >
        {/* OCR Column */}
        <div
          data-testid="tested-ocr-column"
          className={`bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3 ${
            podiumLayout.shouldStretchColumns && showAllOcr === showAllTranslators
              ? 'h-full'
              : !showAllOcr && showAllTranslators
                ? 'lg:sticky lg:top-4 lg:self-start'
                : ''
          }`}
        >
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <Eye size={16} className="text-[var(--accent)]" />
              <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.topOcrTitle', {
                  defaultValue: 'Best OCR Engines for Task',
                })}{' '}
                ({filteredOcrRanked.length})
              </h3>
              {useCaseRanking.layoutDetectors.length > 0 && !freeOfflineOnly && (
                <span
                  className="text-[10.5px] text-[var(--fg-dim)]"
                  title={t('benchmarks.advisor.layoutRoleNote', {
                    defaultValue:
                      'Layout detector shown separately in the Hybrid 2-Stage card below',
                  })}
                >
                  {t('benchmarks.layoutDetectorCountSuffix', {
                    count: useCaseRanking.layoutDetectors.length,
                    defaultValue: `(+${useCaseRanking.layoutDetectors.length} layout)`,
                  })}
                </span>
              )}
            </div>
            <span
              className={`text-[10.5px] font-semibold ${
                globalFreshness?.mostlyStale ? 'text-amber-300' : 'text-emerald-400'
              }`}
            >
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
              const isRecommendedForUseCase =
                idx === 0 &&
                recommendedForUseCase.ocrIds.some(
                  (id) => id === engine.id || engine.id.startsWith(`${id}:`)
                );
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
              const bgVerdict = formatBgCleanScoreVerdict(engine.scores.ghostingFree);

              const ocrMetaItems: PodiumMetaItem[] = [
                {
                  key: 'device',
                  testId: `ocr-device-bucket-${engine.id}`,
                  label:
                    engine.deviceBucket === 'cloud'
                      ? t('benchmarks.catCloud', { defaultValue: 'Cloud' })
                      : t('benchmarks.measuredOnDevice', {
                          device: engine.deviceBucket.toUpperCase(),
                          defaultValue: `Measured: ${engine.deviceBucket.toUpperCase()}`,
                        }),
                  tone: 'muted',
                },
              ];
              if (!engine.hasGeometryData) {
                ocrMetaItems.push({
                  key: 'text-only',
                  testId: `advisor-ocr-text-only-${engine.id}`,
                  tone: 'warning',
                  label: t('benchmarks.textOnlyBadge', { defaultValue: 'Text only' }),
                });
              }
              if (engine.isTailUnstable) {
                ocrMetaItems.push({
                  key: 'tail',
                  testId: `advisor-tail-badge-${engine.id}`,
                  tone: 'warning',
                  title: engine.tailSeverityLabel,
                  label: t('benchmarks.unstableP95Badge', {
                    ratio: engine.tailLatencyRatio,
                    defaultValue: `Unstable P95 (${engine.tailLatencyRatio}×)`,
                  }),
                });
              }
              if (
                !globalFreshness?.mostlyStale &&
                freshness.status === 'stale' &&
                freshness.ageDays !== null
              ) {
                ocrMetaItems.push({
                  key: 'stale',
                  testId: `advisor-ocr-stale-${engine.id}`,
                  tone: 'warning',
                  title: t('benchmarks.freshnessStaleHint', {
                    defaultValue: 'Stale (>30d), refresh recommended',
                  }),
                  label: t('benchmarks.freshnessDaysAgo', {
                    days: freshness.ageDays,
                    defaultValue: `${freshness.ageDays}d ago`,
                  }),
                });
              }

              return (
                <PodiumEngineCard
                  key={engine.id}
                  kind="ocr"
                  rankIndex={idx}
                  engineId={engine.id}
                  engineName={engine.name}
                  taskScore={taskScore}
                  isCurrent={isCurrent}
                  isRecommended={isRecommendedForUseCase}
                  costBadge={{
                    isFree: costEst.isFree,
                    label: costEst.isFree
                      ? t('benchmarks.costFreeBadge', { defaultValue: '$0' })
                      : formatUsdEstimate(costEst.usdPerHourLiveHud) + '/h',
                  }}
                  isTailUnstable={engine.isTailUnstable}
                  tailLatencyRatio={engine.tailLatencyRatio}
                  tailSeverityLabel={engine.tailSeverityLabel}
                  freshness={freshness}
                  suppressStaleBadge={Boolean(globalFreshness?.mostlyStale)}
                  compact={idx > 0}
                  rankComparison={
                    idx > 0 && topOcrBaseline
                      ? computeRankComparison(topOcrBaseline.score, topOcrBaseline.ms, taskScore, warmMs)
                      : null
                  }
                  metaItems={ocrMetaItems}
                  metrics={[
                    {
                      label: t('benchmarks.metricRecognition', { defaultValue: 'Recognition' }),
                      value: `${engine.scores.textAccuracy}%`,
                      verdict: t(accVerdict.labelKey, { defaultValue: accVerdict.defaultLabel }),
                      verdictTone:
                        accVerdict.tier === 'high'
                          ? 'good'
                          : accVerdict.tier === 'low'
                            ? 'danger'
                            : accVerdict.tier === 'fair'
                              ? 'warning'
                              : 'neutral',
                    },
                    {
                      label: t('benchmarks.metricSpeed', { defaultValue: 'Speed' }),
                      value: `${warmMs} ms`,
                      verdict: t(speedVerdict.labelKey, { defaultValue: speedVerdict.defaultLabel }),
                      verdictTone:
                        speedVerdict.tier === 'instant'
                          ? 'good'
                          : speedVerdict.tier === 'slow'
                            ? 'warning'
                            : 'neutral',
                    },
                    {
                      label: t('benchmarks.metricBgClean', { defaultValue: 'Background' }),
                      value: `${engine.scores.ghostingFree}%`,
                      verdict: t(bgVerdict.labelKey, { defaultValue: bgVerdict.defaultLabel }),
                      verdictTone:
                        bgVerdict.tier === 'clean'
                          ? 'good'
                          : bgVerdict.tier === 'trace'
                            ? 'warning'
                            : bgVerdict.tier === 'bleed'
                              ? 'danger'
                              : 'neutral',
                    },
                  ]}
                  bestFor={(() => {
                    const keyId = engine.id.toLowerCase().replace(/:/g, '_');
                    const mappedKey = keyId === 'baidu' ? 'baidu_ocr' : keyId;
                    const benKey = `benchmarks.engineBenefits.${mappedKey}.b0`;
                    const translated = t(benKey, { defaultValue: '' });
                    if (translated && translated !== benKey) {
                      return [translated, ...engine.bestFor.slice(1)];
                    }
                    const dynKey = `bundledMeta.${keyId}.b0`;
                    const dynTranslated = t(dynKey, { defaultValue: '' });
                    if (dynTranslated && dynTranslated !== dynKey) {
                      return [dynTranslated, ...engine.bestFor.slice(1)];
                    }
                    return engine.bestFor;
                  })()}
                  weaknesses={engine.weaknesses}
                  footerExtraActions={
                    consistency.missingCount > 0 || consistency.warningKind === 'device_mismatch' ? (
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
                        title={
                          consistency.warningKind === 'device_mismatch'
                            ? t('benchmarks.refreshDeviceTooltip', {
                                recorded: engine.deviceBucket.toUpperCase(),
                                active: activeProf.device.toUpperCase(),
                                defaultValue: `Measured on ${engine.deviceBucket.toUpperCase()}, but current app setting is ${activeProf.device.toUpperCase()}. Click to re-measure.`,
                              })
                            : undefined
                        }
                        className="text-[10.5px] font-medium px-2 py-0.5 rounded-md border border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 cursor-pointer transition-colors whitespace-nowrap"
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
                    ) : undefined
                  }
                  isDetailsOpen={isDetailsOpen}
                  onToggleDetails={() => toggleDetails(detailsKey)}
                  onUse={() => onApplySingleOcr(engine.id)}
                  provenanceLabel={engine.provenanceLabel}
                  isSimulated={engine.isSimulated}
                  provenanceKind={engine.provenanceKind}
                  detailBadgesLeading={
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
                  }
                  detailBadgesTrailing={
                    <>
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
                          className="font-medium px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)]"
                        >
                          Similar OCR: {engine.similarToOcrId} ({engine.ocrSimilarityPct}%)
                        </span>
                      )}
                    </>
                  }
                  scoreAttribution={engine.scoreAttribution}
                  detailCells={[
                    {
                      label: t('benchmarks.detailBoundsIoU', { defaultValue: 'Bounds IoU' }),
                      value: engine.hasGeometryData
                        ? `${engine.scores.boundsIoU}%`
                        : t('benchmarks.noGeometryShort', { defaultValue: 'N/A (no boxes)' }),
                      valueClassName: engine.hasGeometryData
                        ? 'text-[var(--fg-heading)]'
                        : 'text-amber-400',
                    },
                    {
                      label: t('benchmarks.detailSynthVsRw', { defaultValue: 'Synthetic vs RW PNG' }),
                      value: (
                        <>
                          {engine.syntheticScore ?? '—'} {t('benchmarks.ptsShort', { defaultValue: 'pts' })} •{' '}
                          {engine.realWorldScore !== null && engine.realWorldScore !== undefined
                            ? `${engine.realWorldScore} ${t('benchmarks.ptsShort', { defaultValue: 'pts' })}`
                            : '—'}
                        </>
                      ),
                    },
                    {
                      label: t('benchmarks.detailScenesCold', { defaultValue: 'Scenes / Cold' }),
                      value: (
                        <>
                          {engine.testedScenesCount}/{engine.totalScenesCount}
                          {engine.coldStartMs ? ` • ${formatLocaleDecimal(engine.coldStartMs / 1000, i18n.language, 1)} s` : ''}
                        </>
                      ),
                    },
                    {
                      label: t('benchmarks.detailFpEmptySep', { defaultValue: 'Empty FP / Sep' }),
                      value: (
                        <>
                          {(engine.emptyFrameTestedCount ?? 0) > 0 && engine.emptyFrameCleanScore !== null
                            ? `${engine.emptyFrameCleanScore}/100`
                            : '—'}{' '}
                          • Sep {engine.separationScore ?? 100}%
                        </>
                      ),
                    },
                  ]}
                  extraDetailBanner={
                    (engine.pixelAuditScenesCount ?? 0) > 0 && engine.avgPixelPsnrDb !== null ? (
                      <div className="text-[10px] font-mono text-[var(--fg)] bg-[var(--control-bg)]/70 border border-[var(--border)] rounded-lg px-2 py-1 tabular-nums">
                        {t('benchmarks.advisor.pixelInpaintingSummary', {
                          count: engine.pixelAuditScenesCount,
                          psnr: engine.avgPixelPsnrDb,
                          ssim: engine.avgPixelSsimPct,
                          clean: engine.avgPixelCleanScore100,
                          defaultValue:
                            'Pixel Inpainting ({{count}} scenes): PSNR {{psnr}} dB • SSIM {{ssim}}% • Cleanliness {{clean}}/100',
                        })}
                      </div>
                    ) : undefined
                  }
                  rankedEngineIds={useCaseRanking.ocrRanked.map((x) => x.engine.id)}
                  onInspectEngine={onInspectEngine}
                  onOpenHeadToHeadDiff={onOpenHeadToHeadDiff}
                />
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
            podiumLayout.shouldStretchColumns && showAllOcr === showAllTranslators
              ? 'h-full'
              : showAllOcr && !showAllTranslators
                ? 'lg:sticky lg:top-4 lg:self-start'
                : ''
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <Globe size={16} className="text-[var(--accent)]" />
              <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.topTranslatorTitle', {
                  defaultValue: 'Best Translators for Task',
                })}{' '}
                ({translatorPartition.visible.length})
              </h3>
              {(useCaseRanking.dictionaryEngines?.length ?? 0) > 0 && !freeOfflineOnly && (
                <span
                  className="text-[10.5px] text-[var(--fg-dim)]"
                  title={t('benchmarks.advisor.dictionaryRoleNote', {
                    defaultValue:
                      'Separate role: excluded from full-sentence MT translator rankings',
                  })}
                >
                  {t('benchmarks.dictionaryCountSuffix', {
                    count: useCaseRanking.dictionaryEngines?.length ?? 0,
                    defaultValue: `(+${useCaseRanking.dictionaryEngines?.length ?? 0} dictionary)`,
                  })}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {translatorPartition.totalClonesCount > 0 && (
                <button
                  type="button"
                  data-testid="toggle-translator-clones-btn"
                  onClick={() => setShowClones((v) => !v)}
                  title={t('benchmarks.clonesToggleTooltip', {
                    defaultValue:
                      'Translators that returned near-identical outputs to a higher-ranked engine on test samples',
                  })}
                  className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold transition-colors cursor-pointer ${
                    showClones
                      ? 'bg-[var(--accent)]/12 border-[var(--accent)]/40 text-[var(--accent)]'
                      : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)]'
                  }`}
                >
                  {showClones
                    ? t('benchmarks.hideClonesBtn', {
                        count: translatorPartition.totalClonesCount,
                        defaultValue: `Hide clones (${translatorPartition.totalClonesCount})`,
                      })
                    : t('benchmarks.showClonesBtn', {
                        count: translatorPartition.hiddenClonesCount,
                        defaultValue: `Show clones (${translatorPartition.hiddenClonesCount})`,
                      })}
                </button>
              )}
              <span
                className={`text-[10.5px] font-semibold ${
                  globalFreshness?.mostlyStale ? 'text-amber-300' : 'text-emerald-400'
                }`}
              >
                {t('benchmarks.realMeasurementPill', { defaultValue: '✓ REAL MEASUREMENT' })}
              </span>
            </div>
          </div>

          <div
            data-testid="tested-translator-scroll-list"
            className="flex flex-col gap-2.5"
          >
            {visibleTranslatorList.map((item, idx) => {
              const { engine, taskScore } = item;
              const isCurrent =
                activeTranslatorId.toLowerCase() === engine.id.toLowerCase();
              const isRecommendedForUseCase =
                idx === 0 &&
                recommendedForUseCase.translatorIds.some(
                  (id) => id.toLowerCase() === engine.id.toLowerCase()
                );
              const detailsKey = `trans:${engine.id}`;
              const isDetailsOpen = Boolean(expandedDetailsIds[detailsKey]);
              const warmMs = engine.warmP50Ms || engine.avgLatencyMs;
              const speedVerdict = formatSpeedVerdict(warmMs);
              const qualVerdict = formatAccuracyVerdict(engine.supportedQualityScore);
              const costEst = estimateEngineCost({
                engineId: engine.id,
                kind: 'translator',
                qualityScore: taskScore,
                category: engine.category,
              });
              const freshness = computeMeasurementFreshness(engine.testedAt);

              const trMetaItems: PodiumMetaItem[] = [
                {
                  key: 'category',
                  label:
                    engine.category === 'offline'
                      ? t('benchmarks.catOffline', { defaultValue: 'Offline' })
                      : engine.category === 'api_key'
                        ? t('benchmarks.catApiKey', { defaultValue: 'API key' })
                        : t('benchmarks.catCloud', { defaultValue: 'Cloud' }),
                  tone: 'muted',
                },
              ];
              if (engine.cloneOfEngineId) {
                const cloneTarget =
                  useCaseRanking.translatorRanked
                    .find((x) => x.engine.id === engine.cloneOfEngineId)
                    ?.engine.name.split(' (')[0] || engine.cloneOfEngineId;
                trMetaItems.push({
                  key: 'clone',
                  tone: 'danger',
                  testId: `advisor-clone-badge-${engine.id}`,
                  onClick: () => onInspectEngine?.('translator', engine.id),
                  title: t('benchmarks.cloneBadgeTooltip', {
                    engine: cloneTarget,
                    pct: engine.cloneOverlapPct ?? 100,
                    defaultValue: `${engine.cloneOverlapPct ?? 100}% identical outputs to ${cloneTarget} on test phrases (output similarity check, not necessarily network routing). Click for evidence.`,
                  }),
                  label: t('benchmarks.cloneBadge', {
                    engine: cloneTarget,
                    pct: engine.cloneOverlapPct ?? 100,
                    defaultValue: `Clone: ${cloneTarget} (${engine.cloneOverlapPct ?? 100}%)`,
                  }),
                });
              }
              if (engine.isTailUnstable) {
                trMetaItems.push({
                  key: 'tail',
                  tone: 'warning',
                  testId: `advisor-tail-badge-${engine.id}`,
                  title: engine.tailSeverityLabel,
                  label: t('benchmarks.unstableP95Badge', {
                    ratio: engine.tailLatencyRatio,
                    defaultValue: `Unstable P95 (${engine.tailLatencyRatio}×)`,
                  }),
                });
              }
              if (
                !globalFreshness?.mostlyStale &&
                freshness.status === 'stale' &&
                freshness.ageDays !== null
              ) {
                trMetaItems.push({
                  key: 'stale',
                  tone: 'warning',
                  testId: `advisor-translator-stale-${engine.id}`,
                  title: t('benchmarks.freshnessStaleHint', {
                    defaultValue: 'Stale (>30d), refresh recommended',
                  }),
                  label: t('benchmarks.freshnessDaysAgo', {
                    days: freshness.ageDays,
                    defaultValue: `${freshness.ageDays}d ago`,
                  }),
                });
              }

              return (
                <PodiumEngineCard
                  key={engine.id}
                  kind="translator"
                  rankIndex={idx}
                  engineId={engine.id}
                  engineName={engine.name}
                  taskScore={taskScore}
                  isCurrent={isCurrent}
                  isRecommended={isRecommendedForUseCase}
                  costBadge={{
                    isFree: costEst.isFree,
                    label: costEst.isFree
                      ? costEst.tier === 'free_offline'
                        ? t('benchmarks.costFreeOfflineBadge', { defaultValue: 'Offline $0' })
                        : t('benchmarks.costFreeBadge', { defaultValue: '$0' })
                      : formatUsdEstimate(costEst.usdPerSrtFile) + '/SRT',
                  }}
                  isTailUnstable={engine.isTailUnstable}
                  tailLatencyRatio={engine.tailLatencyRatio}
                  tailSeverityLabel={engine.tailSeverityLabel}
                  freshness={freshness}
                  suppressStaleBadge={Boolean(globalFreshness?.mostlyStale)}
                  compact={idx > 0}
                  rankComparison={
                    idx > 0 && topTranslatorBaseline
                      ? computeRankComparison(
                          topTranslatorBaseline.score,
                          topTranslatorBaseline.ms,
                          taskScore,
                          warmMs
                        )
                      : null
                  }
                  metaItems={trMetaItems}
                  metrics={[
                    {
                      label: t('benchmarks.metricTranslationQuality', {
                        defaultValue: 'Translation quality',
                      }),
                      value: (
                        <>
                          <bdi dir="ltr">{formatLocaleDecimal(engine.supportedQualityScore, i18n.language)}</bdi>{' '}
                          <span className="font-sans font-medium text-[var(--fg-dim)]">
                            {t('benchmarks.ptsShort', { defaultValue: 'pts' })}
                          </span>
                        </>
                      ),
                      verdict: t(qualVerdict.labelKey, { defaultValue: qualVerdict.defaultLabel }),
                      verdictTone:
                        qualVerdict.tier === 'high'
                          ? 'good'
                          : qualVerdict.tier === 'low'
                            ? 'danger'
                            : qualVerdict.tier === 'fair'
                              ? 'warning'
                              : 'neutral',
                      valueTestId: `translator-supported-quality-${engine.id}`,
                    },
                    {
                      label: t('benchmarks.metricSpeed', { defaultValue: 'Speed' }),
                      value: `${warmMs} ms`,
                      verdict: t(speedVerdict.labelKey, { defaultValue: speedVerdict.defaultLabel }),
                      verdictTone:
                        speedVerdict.tier === 'instant'
                          ? 'good'
                          : speedVerdict.tier === 'slow'
                            ? 'warning'
                            : 'neutral',
                    },
                    {
                      label: t('benchmarks.metricHudFit', { defaultValue: 'HUD fit' }),
                      value: `${engine.scores.hudLengthFit}%`,
                      verdictTone: engine.scores.hudLengthFit >= 90 ? 'good' : 'neutral',
                    },
                  ]}
                  bestFor={(() => {
                    const keyId = engine.id.toLowerCase().replace(/:/g, '_');
                    const benKey = `benchmarks.engineBenefits.${keyId}.b0`;
                    const translated = t(benKey, { defaultValue: '' });
                    if (translated && translated !== benKey) {
                      return [translated, ...engine.bestFor.slice(1)];
                    }
                    const dynKey = `bundledMeta.${keyId}.b0`;
                    const dynTranslated = t(dynKey, { defaultValue: '' });
                    if (dynTranslated && dynTranslated !== dynKey) {
                      return [dynTranslated, ...engine.bestFor.slice(1)];
                    }
                    return engine.bestFor;
                  })()}
                  weaknesses={engine.weaknesses}
                  isDetailsOpen={isDetailsOpen}
                  onToggleDetails={() => toggleDetails(detailsKey)}
                  onUse={() => onApplySingleTranslator(engine.id)}
                  provenanceLabel={engine.provenanceLabel}
                  isSimulated={engine.isSimulated}
                  provenanceKind={engine.provenanceKind}
                  detailBadgesTrailing={
                    engine.provenanceLabel && !costEst.isFree ? (
                      <span className="font-bold px-1.5 py-0.5 rounded border bg-amber-500/10 text-amber-300 border-amber-500/30">
                        ${costEst.usdPer1MChars}/1M • {formatUsdEstimate(costEst.usdPerHourLiveHud)}/h HUD • {formatUsdEstimate(costEst.usdPerSrtFile)}/SRT
                      </span>
                    ) : undefined
                  }
                  scoreAttribution={engine.scoreAttribution}
                  detailCells={[
                    {
                      label: t('benchmarks.advisor.completenessLabel', {
                        defaultValue: 'Completeness',
                      }),
                      value: `${engine.scores.reliabilityScore}% (${engine.testedSamplesCount}/${engine.totalSamplesCount})`,
                      valueClassName: 'text-sky-400',
                      valueTestId: `translator-completeness-${engine.id}`,
                    },
                    {
                      label: 'chrF++',
                      value: `${engine.scores.contextualQuality}%`,
                    },
                    {
                      label: t('benchmarks.advisor.assSrtTagsLabel', {
                        defaultValue: 'ASS/SRT Tags',
                      }),
                      value: `${engine.scores.formattingPreservation}%`,
                    },
                    {
                      label: 'CJK',
                      value: `${engine.scores.asianLanguages}%`,
                    },
                  ]}
                  rankedEngineIds={useCaseRanking.translatorRanked.map((x) => x.engine.id)}
                  onInspectEngine={onInspectEngine}
                  onOpenHeadToHeadDiff={onOpenHeadToHeadDiff}
                />
              );
            })}
          </div>

          {translatorPartition.visible.length > 3 && (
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
                      defaultValue: `Show remaining (${translatorPartition.visible.length - 3})`,
                      count: translatorPartition.visible.length - 3,
                    })}
              </span>
              {showAllTranslators ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          )}
        </div>
      </div>
      </section>

      <AdvisorHybridAndDictionaryCards
        showHybridShowcase={HYBRID_SHOWCASE_CASES.includes(selectedUseCaseId)}
        hybridCombo={hybridCombo}
        hybridRunResult={hybridRunResult}
        layoutDetectors={useCaseRanking.layoutDetectors}
        dictionaryEngines={useCaseRanking.dictionaryEngines}
        testingEngineId={testingEngineId}
        isBatchRunning={isBatchRunning}
        isStopping={isStopping}
        onStopTest={onStopTest}
        onRunHybridPipeline={onRunHybridPipeline}
        onOpenInspectorForDocLayout={onOpenInspectorForDocLayout}
        onTestSingleTranslator={onTestSingleTranslator}
      />

      <PolishTtsCatalogCard onOpenVoicesArena={onOpenVoicesArena} />

      <DialogueAttributionBenchmarkCard settings={settings} />

      <AdvisorPendingEnginesSection
        ocrPending={useCaseRanking.ocrPending}
        translatorPending={useCaseRanking.translatorPending}
        hasNoTestedPair={hasNoTestedPair}
        ocrPendingFilter={ocrPendingFilter}
        setOcrPendingFilter={setOcrPendingFilter}
        ocrSearchQuery={ocrSearchQuery}
        setOcrSearchQuery={setOcrSearchQuery}
        ocrCategoryCounts={ocrCategoryCounts}
        filteredOcrPending={filteredOcrPending}
        translatorPendingFilter={translatorPendingFilter}
        setTranslatorPendingFilter={setTranslatorPendingFilter}
        translatorSearchQuery={translatorSearchQuery}
        setTranslatorSearchQuery={setTranslatorSearchQuery}
        translatorCategoryCounts={translatorCategoryCounts}
        filteredTranslatorPending={filteredTranslatorPending}
        renderPendingFilterBar={renderPendingFilterBar}
        renderPendingEngineCard={renderPendingEngineCard}
        onTestSingleOcr={onTestSingleOcr}
        onTestSingleTranslator={onTestSingleTranslator}
        onNavigateSettings={onNavigateSettings}
      />
    </div>
  );
};
