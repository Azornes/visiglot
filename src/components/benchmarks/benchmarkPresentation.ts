import { stripPluginPrefixes } from '../../utils/pluginSchemas.ts';
import { resolveTranslatorProfileId } from '../../services/benchmark/profileBuilderShared.ts';
import { summarizeLatencySample } from '../../services/benchmarkMetrics.ts';
import { classifyBenchmarkError } from '../../services/benchmark/benchmarkErrorClassifier.ts';
import type {
  BenchmarkErrorCategory,
  BenchmarkErrorClassification,
} from '../../services/benchmark/benchmarkTypes.ts';

export type SpeedTier = 'instant' | 'fast' | 'medium' | 'slow' | 'unknown';
export type AccuracyTier = 'high' | 'good' | 'fair' | 'low';
export type GhostingTier = 'clean' | 'slight' | 'bleed';

export interface SpeedVerdict {
  tier: SpeedTier;
  labelKey: string;
  defaultLabel: string;
}

export interface AccuracyVerdict {
  tier: AccuracyTier;
  labelKey: string;
  defaultLabel: string;
}

export interface GhostingVerdict {
  tier: GhostingTier;
  labelKey: string;
  defaultLabel: string;
}

export interface ActiveVsRecommendedDelta {
  activeOcrId: string;
  activeTranslatorId: string;
  recommendedOcrId: string;
  recommendedTranslatorId: string;
  isAlreadyOptimal: boolean;
  activeOcrTested: boolean;
  activeTranslatorTested: boolean;
  activeCombinedScore: number | null;
  recommendedCombinedScore: number;
  scoreDelta: number | null;
  activeTotalLatencyMs: number | null;
  recommendedTotalLatencyMs: number;
  latencyDeltaMs: number | null;
}

/**
 * Normalizes active OCR engine identifier from AppSettings into benchmark catalog ID.
 */
export function resolveCanonicalActiveOcrId(
  activeEngine: string | undefined,
  ppOcrV6Tier: string | undefined
): string {
  const base = stripPluginPrefixes((activeEngine || 'windows_ocr').trim()) || 'windows_ocr';
  if (base === 'pp_ocrv6') {
    return `pp_ocrv6:${ppOcrV6Tier || 'small'}`;
  }
  return base;
}

/**
 * Normalizes active translator provider identifier (including legacy aliases like google_free_translator).
 */
export function resolveCanonicalActiveTranslatorId(
  activeProvider: string | undefined
): string {
  const raw = stripPluginPrefixes((activeProvider || 'GoogleFree').trim()) || 'GoogleFree';
  return resolveTranslatorProfileId(raw);
}

/**
 * Resolves which engine IDs should appear on the Radar chart by default.
 * Filters user-selected IDs to tested engines and backfills up to `maxCount`
 * from ranked tested IDs so comparison charts are immediately populated.
 */
export function resolveDefaultComparedIds(
  rankedTestedIds: string[],
  selectedIds: string[],
  maxCount = 3
): string[] {
  const testedSet = new Set(rankedTestedIds);
  const validSelected: string[] = [];
  for (const id of selectedIds) {
    if (testedSet.has(id) && !validSelected.includes(id)) {
      validSelected.push(id);
    }
  }
  const target = Math.min(Math.max(1, maxCount), rankedTestedIds.length);
  if (validSelected.length >= Math.min(2, target)) {
    return validSelected.slice(0, 4);
  }
  const merged = [...validSelected];
  for (const id of rankedTestedIds) {
    if (merged.length >= target) break;
    if (!merged.includes(id)) {
      merged.push(id);
    }
  }
  return merged;
}

export function formatSpeedVerdict(latencyMs: number | null | undefined): SpeedVerdict {
  if (latencyMs === null || latencyMs === undefined || latencyMs <= 0 || !Number.isFinite(latencyMs)) {
    return {
      tier: 'unknown',
      labelKey: 'benchmarks.verdict.speedUnknown',
      defaultLabel: 'Not measured',
    };
  }
  if (latencyMs < 160) {
    return {
      tier: 'instant',
      labelKey: 'benchmarks.verdict.speedInstant',
      defaultLabel: 'Instant',
    };
  }
  if (latencyMs < 450) {
    return {
      tier: 'fast',
      labelKey: 'benchmarks.verdict.speedFast',
      defaultLabel: 'Fast',
    };
  }
  if (latencyMs < 1200) {
    return {
      tier: 'medium',
      labelKey: 'benchmarks.verdict.speedMedium',
      defaultLabel: 'Moderate',
    };
  }
  return {
    tier: 'slow',
    labelKey: 'benchmarks.verdict.speedSlow',
    defaultLabel: 'Slow',
  };
}

export function formatAccuracyVerdict(score: number): AccuracyVerdict {
  if (score >= 88) {
    return {
      tier: 'high',
      labelKey: 'benchmarks.verdict.accuracyHigh',
      defaultLabel: 'Excellent',
    };
  }
  if (score >= 75) {
    return {
      tier: 'good',
      labelKey: 'benchmarks.verdict.accuracyGood',
      defaultLabel: 'Good',
    };
  }
  if (score >= 55) {
    return {
      tier: 'fair',
      labelKey: 'benchmarks.verdict.accuracyFair',
      defaultLabel: 'Fair',
    };
  }
  return {
    tier: 'low',
    labelKey: 'benchmarks.verdict.accuracyLow',
    defaultLabel: 'Low',
  };
}

export function formatGhostingVerdict(ghostingBleedPct: number): GhostingVerdict {
  if (ghostingBleedPct <= 2.5) {
    return {
      tier: 'clean',
      labelKey: 'benchmarks.verdict.ghostingClean',
      defaultLabel: 'No bleed-through',
    };
  }
  if (ghostingBleedPct <= 7) {
    return {
      tier: 'slight',
      labelKey: 'benchmarks.verdict.ghostingSlight',
      defaultLabel: 'Slight background trace',
    };
  }
  return {
    tier: 'bleed',
    labelKey: 'benchmarks.verdict.ghostingBleed',
    defaultLabel: 'Original bleeds through',
  };
}

export interface BgCleanScoreVerdict {
  tier: 'clean' | 'slight' | 'trace' | 'bleed';
  labelKey: string;
  defaultLabel: string;
}

/**
 * Calibrated verdict for composite OCR background cleanliness score (0-100),
 * avoiding false "bleeds through" warnings on top-performing real-world engines (80-89%).
 */
export function formatBgCleanScoreVerdict(ghostingFreeScore: number): BgCleanScoreVerdict {
  if (ghostingFreeScore >= 90) {
    return {
      tier: 'clean',
      labelKey: 'benchmarks.verdict.bgClean',
      defaultLabel: 'Clean',
    };
  }
  if (ghostingFreeScore >= 80) {
    return {
      tier: 'slight',
      labelKey: 'benchmarks.verdict.bgSlight',
      defaultLabel: 'Slight trace',
    };
  }
  if (ghostingFreeScore >= 65) {
    return {
      tier: 'trace',
      labelKey: 'benchmarks.verdict.bgTrace',
      defaultLabel: 'Visible trace',
    };
  }
  return {
    tier: 'bleed',
    labelKey: 'benchmarks.verdict.ghostingBleed',
    defaultLabel: 'Original bleeds through',
  };
}

export interface RecommendedDeltaOverride {
  ocrId: string;
  translatorId: string;
  combinedScore: number;
  totalLatencyMs: number;
}

export interface FreshnessRangeSummary {
  minDays: number;
  maxDays: number;
  staleCount: number;
  totalWithAge: number;
  mostlyStale: boolean;
}

export function formatLocaleDecimal(
  value: number,
  locale?: string,
  decimals?: number
): string {
  const formatted =
    typeof decimals === 'number' ? value.toFixed(decimals) : String(value);
  const lang = (locale || '').toLowerCase();
  if (lang.startsWith('pl') || lang.startsWith('de')) {
    return formatted.replace('.', ',');
  }
  return formatted;
}

export function formatDeltaPoints(delta: number, locale?: string): string {
  const rounded = Number(delta.toFixed(1));
  const raw = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  const lang = (locale || '').toLowerCase();
  if (lang.startsWith('pl') || lang.startsWith('de')) {
    return raw.replace('.', ',');
  }
  return raw;
}

export function summarizeFreshnessRange(
  ages: ReadonlyArray<number | null | undefined>,
  staleThresholdDays = 30
): FreshnessRangeSummary | null {
  const valid = ages.filter((d): d is number => typeof d === 'number' && Number.isFinite(d) && d >= 0);
  if (valid.length === 0) return null;
  const minDays = Math.min(...valid);
  const maxDays = Math.max(...valid);
  const staleCount = valid.filter((d) => d > staleThresholdDays).length;
  const mostlyStale = valid.length >= 2 && staleCount / valid.length >= 0.75;
  return {
    minDays,
    maxDays,
    staleCount,
    totalWithAge: valid.length,
    mostlyStale,
  };
}

export interface ClonedPartitionResult<T> {
  visible: T[];
  hiddenClonesCount: number;
  totalClonesCount: number;
}

export interface RankComparison {
  scoreDelta: number;
  latencyDeltaMs: number;
  isTiedScore: boolean;
}

/**
 * Separates cloned translator entries from distinct engines so the podium shows
 * unique backends by default. Never hides the currently active engine.
 */
export function partitionClonedTranslators<
  T extends { engine: { id: string; cloneOfEngineId?: string | null } },
>(
  items: readonly T[],
  showClones: boolean,
  activeTranslatorId?: string
): ClonedPartitionResult<T> {
  const activeLower = activeTranslatorId?.toLowerCase() ?? '';
  let totalClonesCount = 0;
  let hiddenClonesCount = 0;
  const visible: T[] = [];

  for (const item of items) {
    const isClone = Boolean(item.engine.cloneOfEngineId);
    const isActive = activeLower.length > 0 && item.engine.id.toLowerCase() === activeLower;
    if (isClone) totalClonesCount += 1;
    if (isClone && !showClones && !isActive) {
      hiddenClonesCount += 1;
      continue;
    }
    visible.push(item);
  }

  return { visible, hiddenClonesCount, totalClonesCount };
}

export function computeRankComparison(
  topScore: number,
  topMs: number,
  itemScore: number,
  itemMs: number
): RankComparison {
  const scoreDelta = Number((itemScore - topScore).toFixed(1));
  const latencyDeltaMs = Math.round(itemMs - topMs);
  return {
    scoreDelta,
    latencyDeltaMs,
    isTiedScore: Math.abs(scoreDelta) < 0.05,
  };
}

export function computeActiveVsRecommendedDelta(params: {
  activeOcrId: string;
  activeTranslatorId: string;
  ocrRanked: Array<{ id: string; taskScore: number; latencyMs: number }>;
  translatorRanked: Array<{ id: string; taskScore: number; latencyMs: number }>;
  recommendedOverride?: RecommendedDeltaOverride;
}): ActiveVsRecommendedDelta | null {
  const topOcr = params.ocrRanked[0];
  const topTrans = params.translatorRanked[0];
  if (!topOcr || !topTrans) return null;

  const recOcrId = params.recommendedOverride?.ocrId ?? topOcr.id;
  const recTrId = params.recommendedOverride?.translatorId ?? topTrans.id;

  const activeOcrMatch = params.ocrRanked.find(
    (item) => item.id.toLowerCase() === params.activeOcrId.toLowerCase()
  );
  const activeTransMatch = params.translatorRanked.find(
    (item) => item.id.toLowerCase() === params.activeTranslatorId.toLowerCase()
  );

  const recommendedCombinedScore = params.recommendedOverride
    ? Number(params.recommendedOverride.combinedScore.toFixed(1))
    : Math.round((topOcr.taskScore + topTrans.taskScore) / 2);
  const recommendedTotalLatencyMs = params.recommendedOverride
    ? Math.max(0, Math.round(params.recommendedOverride.totalLatencyMs))
    : Math.max(0, Math.round(topOcr.latencyMs + topTrans.latencyMs));

  const isAlreadyOptimal =
    recOcrId.toLowerCase() === params.activeOcrId.toLowerCase() &&
    recTrId.toLowerCase() === params.activeTranslatorId.toLowerCase();

  const bothTested = Boolean(activeOcrMatch && activeTransMatch);
  const activeCombinedScore = bothTested
    ? params.recommendedOverride
      ? Number(((activeOcrMatch!.taskScore + activeTransMatch!.taskScore) / 2).toFixed(1))
      : Math.round((activeOcrMatch!.taskScore + activeTransMatch!.taskScore) / 2)
    : null;
  const activeTotalLatencyMs = bothTested
    ? Math.max(0, Math.round(activeOcrMatch!.latencyMs + activeTransMatch!.latencyMs))
    : null;

  return {
    activeOcrId: params.activeOcrId,
    activeTranslatorId: params.activeTranslatorId,
    recommendedOcrId: recOcrId,
    recommendedTranslatorId: recTrId,
    isAlreadyOptimal,
    activeOcrTested: Boolean(activeOcrMatch),
    activeTranslatorTested: Boolean(activeTransMatch),
    activeCombinedScore,
    recommendedCombinedScore,
    scoreDelta:
      activeCombinedScore !== null
        ? Number((recommendedCombinedScore - activeCombinedScore).toFixed(1))
        : null,
    activeTotalLatencyMs,
    recommendedTotalLatencyMs,
    latencyDeltaMs:
      activeTotalLatencyMs !== null
        ? recommendedTotalLatencyMs - activeTotalLatencyMs
        : null,
  };
}

export function clampSplitPercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(5, Math.min(95, Math.round(value)));
}

export function splitEnginesByTested<T extends { tested: boolean }>(
  items: T[]
): { tested: T[]; pending: T[] } {
  const tested: T[] = [];
  const pending: T[] = [];
  for (const item of items) {
    if (item.tested) tested.push(item);
    else pending.push(item);
  }
  return { tested, pending };
}

export function getScoreBarColorClass(score: number): string {
  if (score >= 88) return 'bg-emerald-500';
  if (score >= 75) return 'bg-sky-500';
  if (score >= 55) return 'bg-amber-500';
  return 'bg-red-500';
}

export function getScoreTextClass(score: number): string {
  if (score >= 88) return 'text-emerald-300';
  if (score >= 75) return 'text-sky-300';
  if (score >= 55) return 'text-amber-300';
  return 'text-red-300';
}

export function getScoreBadgeClass(score: number): string {
  if (score >= 88) return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35';
  if (score >= 75) return 'bg-sky-500/15 text-sky-300 border border-sky-500/35';
  if (score >= 55) return 'bg-amber-500/15 text-amber-300 border border-amber-500/35';
  return 'bg-rose-500/20 text-rose-200 border border-rose-500/40';
}

export interface MeasuredSceneStatusMap {
  [sceneId: string]: { success?: boolean } | undefined;
}

export interface MeasuredTranslatorSampleEntry {
  success: boolean;
  translatedText: string;
  durationMs: number;
  error?: string;
}

export interface MissingOcrGapEntry {
  id: string;
  name: string;
  missingSceneIds: string[];
  missingCoreCount: number;
  missingRealWorldCount: number;
  missingEmptyFrameCount: number;
  missingExtendedCount: number;
}

export interface MissingTranslatorGapEntry {
  id: string;
  name: string;
  missingSampleKeys: string[];
}

export interface MissingBenchmarksSummary {
  testedOcrWithMissingScenes: MissingOcrGapEntry[];
  totalMissingOcrScenes: number;
  testedOcrWithoutStabilityIds: string[];
  testedTranslatorsWithMissingSamples: MissingTranslatorGapEntry[];
  totalMissingTranslatorSamples: number;
  pendingOcrIds: string[];
  pendingTranslatorIds: string[];
  totalMissingQuickItems: number;
  totalPendingEngines: number;
}

export function computeMissingBenchmarksSummary(params: {
  ocrEngines: ReadonlyArray<{ id: string; name: string; tested: boolean }>;
  translatorEngines: ReadonlyArray<{ id: string; name: string; tested: boolean }>;
  recordedOcr: Record<
    string,
    { scenes?: MeasuredSceneStatusMap; stabilityReport?: unknown } | undefined
  >;
  recordedTranslators: Record<
    string,
    { samples?: Record<string, { success?: boolean } | undefined> } | undefined
  >;
  allSceneIds: readonly string[];
  coreSceneIds: readonly string[];
  realWorldSceneIds: readonly string[];
  emptyFrameSceneIds: readonly string[];
  corpusSampleKeys: readonly string[];
}): MissingBenchmarksSummary {
  const coreSet = new Set(params.coreSceneIds);
  const rwSet = new Set(params.realWorldSceneIds);
  const emptySet = new Set(params.emptyFrameSceneIds);

  const testedOcrWithMissingScenes: MissingOcrGapEntry[] = [];
  const testedOcrWithoutStabilityIds: string[] = [];
  const pendingOcrIds: string[] = [];
  let totalMissingOcrScenes = 0;

  for (const ocr of params.ocrEngines) {
    if (!ocr.tested) {
      pendingOcrIds.push(ocr.id);
      continue;
    }
    const raw = params.recordedOcr[ocr.id];
    const scenes = raw?.scenes || {};
    const missingSceneIds = params.allSceneIds.filter((sid) => !scenes[sid]?.success);
    if (missingSceneIds.length > 0) {
      let missingCoreCount = 0;
      let missingRealWorldCount = 0;
      let missingEmptyFrameCount = 0;
      let missingExtendedCount = 0;
      for (const sid of missingSceneIds) {
        if (coreSet.has(sid)) missingCoreCount++;
        else if (rwSet.has(sid)) missingRealWorldCount++;
        else if (emptySet.has(sid)) missingEmptyFrameCount++;
        else missingExtendedCount++;
      }
      testedOcrWithMissingScenes.push({
        id: ocr.id,
        name: ocr.name,
        missingSceneIds,
        missingCoreCount,
        missingRealWorldCount,
        missingEmptyFrameCount,
        missingExtendedCount,
      });
      totalMissingOcrScenes += missingSceneIds.length;
    }
    if (!raw?.stabilityReport) {
      testedOcrWithoutStabilityIds.push(ocr.id);
    }
  }

  const testedTranslatorsWithMissingSamples: MissingTranslatorGapEntry[] = [];
  const pendingTranslatorIds: string[] = [];
  let totalMissingTranslatorSamples = 0;

  for (const tr of params.translatorEngines) {
    if (!tr.tested) {
      pendingTranslatorIds.push(tr.id);
      continue;
    }
    const raw = params.recordedTranslators[tr.id];
    const samples = raw?.samples || {};
    const missingSampleKeys = params.corpusSampleKeys.filter((k) => !samples[k]?.success);
    if (missingSampleKeys.length > 0) {
      testedTranslatorsWithMissingSamples.push({
        id: tr.id,
        name: tr.name,
        missingSampleKeys,
      });
      totalMissingTranslatorSamples += missingSampleKeys.length;
    }
  }

  return {
    testedOcrWithMissingScenes,
    totalMissingOcrScenes,
    testedOcrWithoutStabilityIds,
    testedTranslatorsWithMissingSamples,
    totalMissingTranslatorSamples,
    pendingOcrIds,
    pendingTranslatorIds,
    totalMissingQuickItems:
      totalMissingOcrScenes +
      totalMissingTranslatorSamples +
      testedOcrWithoutStabilityIds.length,
    totalPendingEngines: pendingOcrIds.length + pendingTranslatorIds.length,
  };
}

export function mergeTranslatorSampleMaps(
  existingSamples: Record<string, MeasuredTranslatorSampleEntry> | undefined,
  newSamples: Record<string, MeasuredTranslatorSampleEntry>
): {
  samples: Record<string, MeasuredTranslatorSampleEntry>;
  successCount: number;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
} {
  const merged: Record<string, MeasuredTranslatorSampleEntry> = {
    ...(existingSamples || {}),
  };
  for (const [key, entry] of Object.entries(newSamples)) {
    const prev = merged[key];
    // Preserve prior successful sample if a partial re-probe failed transiently
    if (prev?.success && !entry.success) continue;
    merged[key] = entry;
  }

  const succeededLatencies: number[] = [];
  let successCount = 0;
  for (const entry of Object.values(merged)) {
    if (entry.success) {
      successCount++;
      if (entry.durationMs > 0) {
        succeededLatencies.push(entry.durationMs);
      }
    }
  }
  const summary = summarizeLatencySample(succeededLatencies);
  const avgLatencyMs = summary?.avgMs ?? null;
  const p95LatencyMs = summary?.p95Ms ?? null;

  return { samples: merged, successCount, avgLatencyMs, p95LatencyMs };
}

export type BenchmarkButtonVisualState =
  | 'idle'
  | 'other_disabled'
  | 'testing'
  | 'hover_stop'
  | 'stopping';

/**
 * Pure state resolver for benchmark action buttons.
 * Guarantees that only the active engine shows testing or hover-to-stop states,
 * while other engine buttons remain safely disabled.
 */
export function resolveBenchmarkButtonState(
  engineId: string,
  testingEngineId: string | null,
  isStopping: boolean,
  isBatchRunning: boolean,
  isHovered: boolean
): BenchmarkButtonVisualState {
  const isCurrentTesting = testingEngineId === engineId;
  const isOtherTesting =
    (Boolean(testingEngineId) && !isCurrentTesting) ||
    (Boolean(isBatchRunning) && !isCurrentTesting);

  if (isCurrentTesting) {
    if (isStopping) return 'stopping';
    if (isHovered) return 'hover_stop';
    return 'testing';
  }
  if (isOtherTesting) return 'other_disabled';
  return 'idle';
}

const CHART_SERIES_COLORS = ['#c25937', '#0d9488', '#db2777', '#64748b'];

export function getSeriesColor(index: number): string {
  return CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length];
}

export function formatSignedDelta(value: number | null, suffix = ''): string {
  if (value === null) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value}${suffix}`;
}

export interface PendingEngineLike {
  name: string;
  pendingReason?: string | null;
  failedOnUserPc?: boolean;
  errorClassification?: BenchmarkErrorClassification;
}

export interface CategorizedPendingEngine<T extends PendingEngineLike> {
  engine: T;
  classification: BenchmarkErrorClassification;
}

export interface PendingEnginesViewModel<T extends PendingEngineLike> {
  categorized: Array<CategorizedPendingEngine<T>>;
  categoryCounts: Record<string, number>;
  effectiveFilter: 'all' | BenchmarkErrorCategory;
  filtered: Array<CategorizedPendingEngine<T>>;
}

/**
 * Classifies pending engines, counts items per category, resets stale filters to `'all'`,
 * and applies category + case-insensitive search filtering across name, reason, and label.
 */
export function buildPendingEnginesViewModel<T extends PendingEngineLike>(
  engines: T[],
  filter: 'all' | BenchmarkErrorCategory,
  searchQuery: string
): PendingEnginesViewModel<T> {
  const categorized: Array<CategorizedPendingEngine<T>> = engines.map((eng) => ({
    engine: eng,
    classification:
      eng.errorClassification ||
      classifyBenchmarkError(eng.pendingReason, eng.failedOnUserPc),
  }));

  const categoryCounts: Record<string, number> = { all: categorized.length };
  for (const item of categorized) {
    const cat = item.classification.category;
    categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
  }

  const effectiveFilter: 'all' | BenchmarkErrorCategory =
    filter !== 'all' && (categoryCounts[filter] || 0) === 0 ? 'all' : filter;

  const query = searchQuery.trim() ? searchQuery.toLowerCase() : '';
  const filtered = categorized.filter(({ engine, classification }) => {
    if (effectiveFilter !== 'all' && classification.category !== effectiveFilter) {
      return false;
    }
    if (query) {
      const matchName = engine.name.toLowerCase().includes(query);
      const matchReason = (engine.pendingReason || '').toLowerCase().includes(query);
      const matchCat = classification.label.toLowerCase().includes(query);
      if (!matchName && !matchReason && !matchCat) return false;
    }
    return true;
  });

  return {
    categorized,
    categoryCounts,
    effectiveFilter,
    filtered,
  };
}

export interface BenchmarkFailureToastDescriptor {
  key: string;
  defaultValue: string;
  params: {
    engine: string;
    error: string;
  };
}

/**
 * Formats a concise, truncated error toast descriptor for failed OCR or Translator benchmark runs.
 */
export function buildBenchmarkFailureToastDescriptor(params: {
  kind: 'translator' | 'ocr';
  engineId: string;
  lastError: string | null;
  isConfigError: boolean;
  fallbackErrorText: string;
}): BenchmarkFailureToastDescriptor {
  const cleanErr = params.lastError?.trim() || '';
  const previewErr = cleanErr.length > 220 ? `${cleanErr.slice(0, 217)}...` : cleanErr;

  if (params.kind === 'translator') {
    if (params.isConfigError) {
      return {
        key: 'benchmarks.runner.engineNeedsConfigToast',
        defaultValue:
          'Engine {{engine}} requires configuration (API key / server): {{error}}',
        params: { engine: params.engineId, error: previewErr },
      };
    }
    return {
      key: 'benchmarks.runner.translatorFailedToast',
      defaultValue: 'Test {{engine}} failed on this PC: {{error}}',
      params: { engine: params.engineId, error: previewErr || params.fallbackErrorText },
    };
  }

  if (params.isConfigError) {
    return {
      key: 'benchmarks.runner.ocrNeedsConfigToast',
      defaultValue: 'OCR engine {{engine}} requires configuration: {{error}}',
      params: { engine: params.engineId, error: previewErr },
    };
  }
  return {
    key: 'benchmarks.runner.ocrFailedToast',
    defaultValue: 'OCR test {{engine}} failed on this PC: {{error}}',
    params: { engine: params.engineId, error: previewErr || params.fallbackErrorText },
  };
}

export interface BenchmarkFilterableProfile {
  id: string;
  name: string;
  tested: boolean;
  isSimulated?: boolean;
  failedOnUserPc?: boolean;
  pendingReason?: string | null;
  overallScore: number;
}

export function filterAndSortBenchmarkProfiles<T extends BenchmarkFilterableProfile>(
  profiles: readonly T[],
  options: {
    statusFilter: string;
    searchQuery: string;
    includeSimulated: boolean;
    sortColumn: string;
    sortAsc: boolean;
    getExtraSearchText?: (item: T) => string;
    getSortValue: (item: T, sortColumn: string) => number;
  }
): T[] {
  const q = options.searchQuery.trim().toLowerCase();
  const { statusFilter, includeSimulated, sortColumn, sortAsc, getExtraSearchText, getSortValue } =
    options;

  return profiles
    .filter((e) => {
      if (!includeSimulated && e.tested && e.isSimulated) return false;
      if (statusFilter === 'tested' && !e.tested) return false;
      if (statusFilter === 'pending' && (e.tested || e.failedOnUserPc)) return false;
      if (statusFilter === 'failed' && (!e.failedOnUserPc || e.tested)) return false;
      if (
        (statusFilter === 'missing_config' ||
          statusFilter === 'cloudflare_captcha' ||
          statusFilter === 'rate_limit' ||
          statusFilter === 'script_bug') &&
        (e.tested ||
          classifyBenchmarkError(e.pendingReason, e.failedOnUserPc).category !== statusFilter)
      ) {
        return false;
      }
      if (q) {
        const extra = getExtraSearchText ? getExtraSearchText(e).toLowerCase() : '';
        if (
          !e.name.toLowerCase().includes(q) &&
          !e.id.toLowerCase().includes(q) &&
          (!extra || !extra.includes(q))
        ) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      // Tested engines always come before untested engines
      if (a.tested !== b.tested) return a.tested ? -1 : 1;
      if (!a.tested && !b.tested) return a.name.localeCompare(b.name);
      const diff = getSortValue(a, sortColumn) - getSortValue(b, sortColumn);
      return sortAsc ? diff : -diff;
    });
}
