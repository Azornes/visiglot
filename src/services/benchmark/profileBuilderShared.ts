import { solveBlockLayout, type SolvedLayout } from '../../layoutSolver.ts';
import type { DetectedLine, DynamicExtensionInfo, Rect } from '../../types/index.ts';
import { normalizePluginId, stripPluginPrefixes } from '../../utils/pluginSchemas.ts';
import { computeLatencyBreakdown } from '../benchmarkMetrics.ts';
import { classifyExecutionProvenance } from '../benchmarkCredibility.ts';
import { computeP99LatencyMs } from '../benchmarkAdvanced.ts';
import { classifyBenchmarkError } from './benchmarkErrorClassifier.ts';
import { computeSpeedScoreFromLatency } from './engineStaticMeta.ts';
import { computeRectOverflowPct } from './pureMetrics.ts';

export interface BaseEngineStaticMeta {
  id: string;
  name: string;
  badge: string;
  defaultPendingReason: string;
  bestFor: string[];
  weaknesses: string[];
}

export interface MergeEngineCatalogMetaParams<TMeta extends BaseEngineStaticMeta> {
  staticMeta: readonly TMeta[];
  bundledDynamicMeta: readonly TMeta[];
  registeredDynamic: readonly DynamicExtensionInfo[];
  userMeasured: Record<string, { name?: string } | undefined>;
  skipUserId?: (lowercaseId: string) => boolean;
  onMergeDynamic?: (existing: TMeta, ext: DynamicExtensionInfo) => void;
  createFromDynamic: (ext: DynamicExtensionInfo) => TMeta;
  createFromUserMeasured: (id: string, name: string) => TMeta;
}

/**
 * Merges static engine metadata, bundled QuickJS defaults, runtime dynamic manifests,
 * and user-measured engine keys in canonical priority order with case-insensitive ID deduplication.
 */
export function mergeEngineCatalogMeta<TMeta extends BaseEngineStaticMeta>(
  params: MergeEngineCatalogMetaParams<TMeta>
): TMeta[] {
  const combinedMeta: TMeta[] = params.staticMeta.map((m) => ({ ...m }));
  const seenIds = new Set(combinedMeta.map((m) => m.id.toLowerCase()));

  for (const bundled of params.bundledDynamicMeta) {
    const key = bundled.id.toLowerCase();
    if (!seenIds.has(key)) {
      combinedMeta.push({ ...bundled });
      seenIds.add(key);
    }
  }

  for (const ext of params.registeredDynamic) {
    const existing = combinedMeta.find((m) => m.id.toLowerCase() === ext.id.toLowerCase());
    if (existing) {
      if (ext.name) existing.name = ext.name;
      if (ext.bestFor && ext.bestFor.length > 0) existing.bestFor = ext.bestFor;
      if (ext.weaknesses && ext.weaknesses.length > 0) existing.weaknesses = ext.weaknesses;
      if (ext.version) existing.badge = `JS v${ext.version}`;
      params.onMergeDynamic?.(existing, ext);
    } else {
      combinedMeta.push(params.createFromDynamic(ext));
      seenIds.add(ext.id.toLowerCase());
    }
  }

  for (const [id, rawEntry] of Object.entries(params.userMeasured)) {
    const key = id.toLowerCase();
    if (params.skipUserId?.(key) || seenIds.has(key)) continue;
    combinedMeta.push(params.createFromUserMeasured(id, rawEntry?.name || id));
    seenIds.add(key);
  }

  return combinedMeta;
}

export function resolveUntestedEngineMeta(
  raw:
    | {
        testedAt?: string | null;
        testedInEnvironment?: string | null;
        errorReason?: string | null;
        datasetVersion?: string | null;
      }
    | undefined,
  defaultPendingReason: string
) {
  const testedOnUserPc =
    raw?.testedInEnvironment === 'user_pc_live' ||
    raw?.testedInEnvironment === 'browser_polyfill_sim';
  const provenance = classifyExecutionProvenance(raw?.testedInEnvironment, false);
  const cleanLocalError = raw?.errorReason?.trim() || '';
  const pendingReason = testedOnUserPc
    ? cleanLocalError || 'Test na Twoim komputerze nie powiódł się'
    : defaultPendingReason;
  const errorClassification = classifyBenchmarkError(pendingReason, testedOnUserPc);

  return {
    testedOnUserPc,
    testedAt: raw?.testedAt ?? null,
    testedInEnvironment: raw?.testedInEnvironment ?? null,
    provenanceKind: provenance.kind,
    provenanceLabel: provenance.label,
    datasetVersion: raw?.datasetVersion ?? null,
    pendingReason,
    errorCategory: errorClassification.category,
    errorClassification,
  };
}

export function buildBaseUntestedEngineFields(
  untested: ReturnType<typeof resolveUntestedEngineMeta>,
  warmP50Ms = 0
) {
  return {
    tested: false as const,
    failedOnUserPc: untested.testedOnUserPc,
    testedAt: untested.testedAt,
    testedInEnvironment: untested.testedInEnvironment,
    provenanceKind: untested.provenanceKind,
    provenanceLabel: untested.provenanceLabel,
    isSimulated: false as const,
    datasetVersion: untested.datasetVersion,
    pendingReason: untested.pendingReason,
    errorCategory: untested.errorCategory,
    errorClassification: untested.errorClassification,
    avgLatencyMs: 0,
    p95LatencyMs: 0,
    p99LatencyMs: 0,
    warmP50Ms,
    warmP95Ms: 0,
    coldStartMs: null,
    hasColdStartOutlier: false,
    overallScore: 0,
    tailLatencyRatio: 1,
    isTailUnstable: false,
    tailSeverityLabel: 'Stabilny (1×)',
    scoreAttribution: null,
  };
}

export function resolveMeasuredLatencyStats(params: {
  durations: readonly number[];
  p99Samples?: readonly number[];
  raw: {
    avgLatencyMs?: number | null;
    warmP50Ms?: number | null;
    warmP95Ms?: number | null;
    p95LatencyMs?: number | null;
    coldStartMs?: number | null;
  };
  warmLatencies?: readonly number[];
  fallbackAvgMs: number;
  fallbackWarmP95Multiplier?: number;
}) {
  const {
    durations,
    p99Samples = durations,
    raw,
    warmLatencies,
    fallbackAvgMs,
    fallbackWarmP95Multiplier = 1,
  } = params;

  const latBreakdown = computeLatencyBreakdown(durations, {
    coldStartMs: raw.coldStartMs,
    ...(warmLatencies !== undefined ? { warmLatencies } : {}),
  });

  const avgLatencyMs = Math.round(raw.avgLatencyMs ?? (latBreakdown.avgMs || fallbackAvgMs));
  const warmP50Ms = Math.round(
    raw.warmP50Ms ?? (durations.length > 0 ? latBreakdown.warmP50Ms : avgLatencyMs)
  );
  const warmP95Ms = Math.round(
    raw.warmP95Ms ??
      (durations.length > 0
        ? latBreakdown.warmP95Ms
        : Math.round(avgLatencyMs * fallbackWarmP95Multiplier))
  );
  const p95LatencyMs = Math.round(raw.p95LatencyMs ?? warmP95Ms);
  const p99LatencyMs =
    computeP99LatencyMs(p99Samples) ?? Math.max(p95LatencyMs, Math.round(p95LatencyMs * 1.08));
  const speedScore = computeSpeedScoreFromLatency(warmP50Ms || avgLatencyMs);

  return {
    latBreakdown,
    avgLatencyMs,
    warmP50Ms,
    warmP95Ms,
    p95LatencyMs,
    p99LatencyMs,
    speedScore,
  };
}

const BENCHMARK_TRANSLATOR_ALIASES: Record<string, string> = {
  google: 'GoogleFree',
  google_free_translator: 'GoogleFree',
  deepl_translator: 'DeepL',
  custom_llm: 'CustomLLM',
  custom_llm_translator: 'CustomLLM',
  opus_mt_translator: 'opus_mt',
  grok_translator: 'Grok',
  grokweb: 'GrokWeb',
  grok_web_translator: 'GrokWeb',
};

/**
 * Resolves a translator ID or legacy alias to its canonical benchmark/UI profile ID
 * (preserving distinct `Grok` vs `GrokWeb` variants).
 */
export function resolveTranslatorProfileId(translatorId: string): string {
  const cleanId = stripPluginPrefixes(translatorId).toLowerCase();
  if (BENCHMARK_TRANSLATOR_ALIASES[cleanId]) {
    return BENCHMARK_TRANSLATOR_ALIASES[cleanId];
  }
  const canonicalId = normalizePluginId(translatorId, 'translator').toLowerCase();
  return BENCHMARK_TRANSLATOR_ALIASES[canonicalId] ?? translatorId;
}

/**
 * Resolves a translator benchmark profile from a raw engine/plugin ID or legacy alias.
 */
export function findTranslatorProfileByAlias<T extends { id: string }>(
  translatorId: string,
  profiles: readonly T[]
): T | undefined {
  const cleanId = stripPluginPrefixes(translatorId).toLowerCase();
  const direct = profiles.find((e) => e.id.toLowerCase() === cleanId);
  if (direct) return direct;

  const canonicalId = normalizePluginId(translatorId, 'translator').toLowerCase();
  const aliasedId =
    BENCHMARK_TRANSLATOR_ALIASES[cleanId] ?? BENCHMARK_TRANSLATOR_ALIASES[canonicalId];
  return profiles.find(
    (e) =>
      (aliasedId !== undefined && e.id === aliasedId) ||
      e.id.toLowerCase() === canonicalId
  );
}

export interface SceneBlockLayoutTarget {
  sourceText: string;
  tightBounds: Rect;
  safeBounds: Rect;
  fontSize: number;
  isBold: boolean;
  lineCount: number;
  blockKind?: DetectedLine['block_kind'];
  alignment?: DetectedLine['alignment'];
  textColor: string;
  bgColor: string;
  hasDropShadow?: boolean;
  shadowOffsetPx?: { dx: number; dy: number };
}

export function computeAdaptiveInpaintPad(
  rectHeight: number,
  supportsWordBoxes: boolean
): number {
  return supportsWordBoxes
    ? Math.max(3, Math.min(12, Math.round(rectHeight * 0.12)))
    : 1;
}

export function evaluateSceneBlockLayoutCore(params: {
  block: SceneBlockLayoutTarget;
  baseRect?: Rect;
  recognizedText?: string;
  translatedText: string;
  inpaintPadPx: number;
  fontSizeOffsetPx?: number;
  realTightBounds?: Rect | null;
  realSafeBounds?: Rect | null;
  realInpaintBounds?: Rect | null;
}): {
  fullOrigFootprint: Rect;
  inpaintBounds: Rect;
  effectiveSafeBounds: Rect;
  detectedLine: DetectedLine;
  solvedLayout: SolvedLayout;
  safeBoundsOverflowPct: number;
  uncoveredOutsideInpaintPct: number;
} {
  const {
    block,
    baseRect = block.tightBounds,
    recognizedText,
    translatedText,
    inpaintPadPx,
    fontSizeOffsetPx = 0,
    realTightBounds,
    realSafeBounds,
    realInpaintBounds,
  } = params;

  const shadowDx = block.hasDropShadow ? (block.shadowOffsetPx?.dx ?? 3) : 0;
  const shadowDy = block.hasDropShadow ? (block.shadowOffsetPx?.dy ?? 3) : 0;
  const fullOrigFootprint: Rect = {
    x: block.tightBounds.x,
    y: block.tightBounds.y,
    w: block.tightBounds.w + shadowDx,
    h: block.tightBounds.h + shadowDy,
  };

  const inpaintBounds: Rect = realInpaintBounds ?? {
    x: Math.max(0, baseRect.x - inpaintPadPx),
    y: Math.max(0, baseRect.y - inpaintPadPx),
    w: baseRect.w + inpaintPadPx * 2,
    h: baseRect.h + inpaintPadPx * 2,
  };
  const effectiveSafeBounds: Rect = realSafeBounds ?? block.safeBounds;

  const detectedLine: DetectedLine = {
    text: recognizedText || block.sourceText,
    x: baseRect.x,
    y: baseRect.y,
    width: baseRect.w,
    height: baseRect.h,
    words: [],
    translated_text: translatedText,
    text_color: block.textColor,
    bg_color: block.bgColor,
    font_size: block.fontSize,
    is_bold: block.isBold,
    line_count: block.lineCount,
    tight_bounds: realTightBounds ?? baseRect,
    safe_bounds: effectiveSafeBounds,
    block_kind: block.blockKind || 'paragraph',
    alignment: block.alignment || 'left',
    inpaint_bounds: inpaintBounds,
  };

  const solvedLayout = solveBlockLayout(detectedLine, fontSizeOffsetPx);
  const safeBoundsOverflowPct = computeRectOverflowPct(solvedLayout.renderBox, effectiveSafeBounds);
  const uncoveredOutsideInpaintPct = computeRectOverflowPct(fullOrigFootprint, inpaintBounds);

  return {
    fullOrigFootprint,
    inpaintBounds,
    effectiveSafeBounds,
    detectedLine,
    solvedLayout,
    safeBoundsOverflowPct,
    uncoveredOutsideInpaintPct,
  };
}

export function computeOverlayTypographyScore(params: {
  solvedLayout: SolvedLayout;
  block: Pick<SceneBlockLayoutTarget, 'fontSize' | 'lineCount' | 'blockKind' | 'alignment'>;
  fontSizeOffsetPx?: number;
  safeBoundsOverflowPct: number;
  alignmentMismatchPenalty?: number;
}): {
  fontScaleRetentionPct: number;
  typographyScore: number;
} {
  const {
    solvedLayout,
    block,
    fontSizeOffsetPx = 0,
    safeBoundsOverflowPct,
    alignmentMismatchPenalty = 0,
  } = params;

  const fontScaleRetentionPct = Math.min(
    100,
    Math.round((solvedLayout.fontSizePx / Math.max(10, block.fontSize + fontSizeOffsetPx)) * 100)
  );
  const stretchPenalty = Math.max(0, (100 - solvedLayout.fontStretchPct) * 0.8);
  const lineCountDiff = Math.abs(solvedLayout.lines.length - block.lineCount);
  const lineWrapPenalty =
    block.blockKind === 'single_line_widget' && solvedLayout.lines.length > 1
      ? 24
      : lineCountDiff * 6;
  const alignmentPenalty =
    alignmentMismatchPenalty > 0 && solvedLayout.alignment !== block.alignment
      ? alignmentMismatchPenalty
      : 0;

  const typographyScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        fontScaleRetentionPct -
          stretchPenalty -
          lineWrapPenalty -
          alignmentPenalty -
          safeBoundsOverflowPct * 0.6
      )
    )
  );

  return {
    fontScaleRetentionPct,
    typographyScore,
  };
}

/**
 * Computes a rounded mean of numeric values extracted from items, returning `null` when empty.
 */
export function averageRoundedMetric<T>(
  items: readonly T[],
  pick: (item: T) => number,
  decimals = 0
): number | null {
  if (items.length === 0) return null;
  let sum = 0;
  for (const item of items) {
    sum += pick(item);
  }
  const avg = sum / items.length;
  if (decimals <= 0) return Math.round(avg);
  const factor = 10 ** decimals;
  return Math.round(avg * factor) / factor;
}

/**
 * Prepends similarity/clone and browser-simulation warnings to base engine weaknesses.
 */
export function buildEngineWeaknessesWithProvenance(params: {
  baseWeaknesses: readonly string[];
  isSimulated: boolean;
  simulatedMessage: string;
  similarityWarning?: string | null;
}): string[] {
  const weaknesses = [...params.baseWeaknesses];
  if (params.similarityWarning) {
    weaknesses.unshift(params.similarityWarning);
  }
  if (params.isSimulated) {
    weaknesses.unshift(params.simulatedMessage);
  }
  return weaknesses;
}
