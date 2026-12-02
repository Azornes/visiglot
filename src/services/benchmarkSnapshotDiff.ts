import {
  buildSnapshotSummariesFromStore,
  OCR_ENGINE_BENCHMARKS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  type OcrEngineBenchmarkProfile,
  type TranslatorEngineBenchmarkProfile,
  type UserMeasuredBenchmarksStore,
} from './benchmarkEngine.ts';
import { estimateEngineCost } from './benchmarkEnhancements.ts';
import {
  SNAPSHOT_DELTA_STATUS_ORDER,
  classifySnapshotDeltaStatus,
  indexTestedSnapshotRows,
  type SnapshotDeltaStatus,
} from './benchmark/snapshotDiffCore.ts';

export type { SnapshotDeltaStatus };
export type SnapshotEngineKind = 'ocr' | 'translator';

export interface EnhancedSnapshotEngineRow {
  id: string;
  name: string;
  kind: SnapshotEngineKind;
  tested: boolean;
  overallScore: number;
  qualityScore: number;
  warmP50Ms: number;
  p99Ms: number;
  /** OCR ghosting risk percentage (lower is better); null for translators. */
  ghostingRiskPct: number | null;
  /** Estimated USD per 1M chars (translators) or per 1k frames (OCR). */
  costUnitUsd: number;
  /** 0-100 cost-adjusted value score. */
  valueScore: number;
  category?: string;
}

export interface ParsedBenchmarkSnapshot {
  label: string;
  exportedAt: string | null;
  rows: EnhancedSnapshotEngineRow[];
}

export interface EnhancedBenchmarkSnapshotFile {
  format: 'visiglot-benchmark-snapshot-v1';
  label: string;
  exportedAt: string;
  rows: EnhancedSnapshotEngineRow[];
}

export interface DetailedSnapshotEngineDelta {
  id: string;
  name: string;
  kind: SnapshotEngineKind;
  baselineScore: number;
  currentScore: number;
  deltaScore: number;
  baselineQuality: number;
  currentQuality: number;
  deltaQuality: number;
  baselineWarmP50Ms: number;
  currentWarmP50Ms: number;
  deltaWarmP50Ms: number;
  baselineP99Ms: number;
  currentP99Ms: number;
  deltaP99Ms: number;
  baselineGhostingPct: number | null;
  currentGhostingPct: number | null;
  deltaGhostingPct: number | null;
  baselineCostUsd: number;
  currentCostUsd: number;
  deltaCostUsd: number;
  baselineValueScore: number;
  currentValueScore: number;
  deltaValueScore: number;
  status: SnapshotDeltaStatus;
}

export interface DetailedSnapshotDiffReport {
  baselineLabel: string;
  currentLabel: string;
  baselineCount: number;
  currentCount: number;
  sharedCount: number;
  improvedCount: number;
  regressedCount: number;
  unchangedCount: number;
  addedCount: number;
  removedCount: number;
  avgScoreDelta: number;
  avgP50DeltaMs: number;
  avgGhostingDeltaPct: number | null;
  deltas: DetailedSnapshotEngineDelta[];
}

export function round1(value: number): number {
  return Number(value.toFixed(1));
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function estimateOcrGhostingPct(profile?: OcrEngineBenchmarkProfile): number | null {
  if (!profile) return null;
  if (typeof profile.scores?.ghostingFree === 'number' && Number.isFinite(profile.scores.ghostingFree)) {
    return round1(Math.max(0, Math.min(100, 100 - profile.scores.ghostingFree)));
  }
  return null;
}

/**
 * Builds normalized snapshot rows from live OCR and Translator benchmark profiles.
 */
export function buildEnhancedSnapshotRowsFromProfiles(
  ocrProfiles: readonly OcrEngineBenchmarkProfile[],
  translatorProfiles: readonly TranslatorEngineBenchmarkProfile[]
): EnhancedSnapshotEngineRow[] {
  const ocrRows: EnhancedSnapshotEngineRow[] = ocrProfiles.map((e) => {
    const cost = estimateEngineCost({
      engineId: e.id,
      kind: 'ocr',
      qualityScore: e.overallScore,
      category: e.category,
    });
    return {
      id: e.id,
      name: e.name,
      kind: 'ocr',
      tested: Boolean(e.tested),
      overallScore: round1(e.overallScore),
      qualityScore: round1(e.scores?.textAccuracy ?? e.overallScore),
      warmP50Ms: Math.round(e.warmP50Ms || e.avgLatencyMs || 0),
      p99Ms: Math.round(e.p99LatencyMs ?? e.p95LatencyMs ?? e.avgLatencyMs ?? 0),
      ghostingRiskPct: estimateOcrGhostingPct(e),
      costUnitUsd: round2(cost.usdPer1kFrames),
      valueScore: cost.valueScore,
      category: e.category,
    };
  });

  const trRows: EnhancedSnapshotEngineRow[] = translatorProfiles.map((e) => {
    const cost = estimateEngineCost({
      engineId: e.id,
      kind: 'translator',
      qualityScore: e.overallScore,
      category: e.category,
    });
    return {
      id: e.id,
      name: e.name,
      kind: 'translator',
      tested: Boolean(e.tested),
      overallScore: round1(e.overallScore),
      qualityScore: round1(e.supportedQualityScore ?? e.scores?.contextualQuality ?? e.overallScore),
      warmP50Ms: Math.round(e.warmP50Ms || e.avgLatencyMs || 0),
      p99Ms: Math.round(e.p99LatencyMs ?? e.p95LatencyMs ?? e.avgLatencyMs ?? 0),
      ghostingRiskPct: null,
      costUnitUsd: round2(cost.usdPer1MChars),
      valueScore: cost.valueScore,
      category: e.category,
    };
  });

  return [...ocrRows, ...trRows];
}

/**
 * Serializes normalized rows into a lightweight portable snapshot JSON.
 */
export function serializeEnhancedSnapshotJson(
  rows: readonly EnhancedSnapshotEngineRow[],
  label: string,
  exportedAt = new Date().toISOString()
): string {
  const payload: EnhancedBenchmarkSnapshotFile = {
    format: 'visiglot-benchmark-snapshot-v1',
    label,
    exportedAt,
    rows: rows.filter((r) => r.tested),
  };
  return JSON.stringify(payload, null, 2);
}

export function isValidSnapshotRow(
  item: unknown,
  options: { requireTestedBoolean?: boolean } = {}
): item is EnhancedSnapshotEngineRow {
  if (!item || typeof item !== 'object') return false;
  const r = item as Record<string, unknown>;
  if (
    typeof r.id !== 'string' ||
    r.id.length === 0 ||
    typeof r.name !== 'string' ||
    (r.kind !== 'ocr' && r.kind !== 'translator') ||
    typeof r.overallScore !== 'number' ||
    !Number.isFinite(r.overallScore)
  ) {
    return false;
  }
  if (options.requireTestedBoolean && typeof r.tested !== 'boolean') {
    return false;
  }
  return true;
}

/**
 * Parses either a portable `visiglot-benchmark-snapshot-v1` JSON file or a full
 * Visiglot empirical store JSON (`exportAllMeasuredBenchmarksJson()`).
 * Returns `null` when the JSON is malformed or unrecognized.
 */
export function parseSnapshotJsonToEnhancedRows(
  rawJson: string,
  fallbackLabel = 'Snapshot'
): ParsedBenchmarkSnapshot | null {
  if (!rawJson || !rawJson.trim()) return null;
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

    // Format 1: Portable snapshot v1
    if (parsed.format === 'visiglot-benchmark-snapshot-v1' && Array.isArray(parsed.rows)) {
      const validRows: EnhancedSnapshotEngineRow[] = [];
      for (const item of parsed.rows) {
        if (!isValidSnapshotRow(item)) continue;
        const cost = estimateEngineCost({
          engineId: item.id,
          kind: item.kind,
          qualityScore: item.overallScore,
          category: typeof item.category === 'string' ? item.category : undefined,
        });
        validRows.push({
          id: item.id,
          name: item.name,
          kind: item.kind,
          tested: item.tested !== false,
          overallScore: round1(item.overallScore),
          qualityScore: round1(
            typeof item.qualityScore === 'number' ? item.qualityScore : item.overallScore
          ),
          warmP50Ms: Math.round(typeof item.warmP50Ms === 'number' ? item.warmP50Ms : 0),
          p99Ms: Math.round(typeof item.p99Ms === 'number' ? item.p99Ms : 0),
          ghostingRiskPct:
            typeof item.ghostingRiskPct === 'number' && Number.isFinite(item.ghostingRiskPct)
              ? round1(item.ghostingRiskPct)
              : null,
          costUnitUsd:
            typeof item.costUnitUsd === 'number' && Number.isFinite(item.costUnitUsd)
              ? round2(item.costUnitUsd)
              : round2(item.kind === 'ocr' ? cost.usdPer1kFrames : cost.usdPer1MChars),
          valueScore:
            typeof item.valueScore === 'number' && Number.isFinite(item.valueScore)
              ? Math.round(item.valueScore)
              : cost.valueScore,
          category: typeof item.category === 'string' ? item.category : undefined,
        });
      }
      return {
        label: typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label.trim() : fallbackLabel,
        exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
        rows: validRows,
      };
    }

    // Format 2: Full empirical store JSON (has `ocr` and/or `translators` object maps)
    const hasOcrMap = parsed.ocr && typeof parsed.ocr === 'object' && !Array.isArray(parsed.ocr);
    const hasTrMap =
      parsed.translators && typeof parsed.translators === 'object' && !Array.isArray(parsed.translators);
    if (!hasOcrMap && !hasTrMap) return null;

    const store: UserMeasuredBenchmarksStore = {
      translators: (hasTrMap ? parsed.translators : {}) as UserMeasuredBenchmarksStore['translators'],
      ocr: (hasOcrMap ? parsed.ocr : {}) as UserMeasuredBenchmarksStore['ocr'],
      subtitleChunks: (parsed.subtitleChunks ?? {}) as UserMeasuredBenchmarksStore['subtitleChunks'],
      noisyOcrRuns: (parsed.noisyOcrRuns ?? {}) as UserMeasuredBenchmarksStore['noisyOcrRuns'],
      burstReports: (parsed.burstReports ?? {}) as UserMeasuredBenchmarksStore['burstReports'],
      hybridRuns: (parsed.hybridRuns ?? {}) as UserMeasuredBenchmarksStore['hybridRuns'],
      e2eRuns: (parsed.e2eRuns ?? {}) as UserMeasuredBenchmarksStore['e2eRuns'],
      dialoguePackRuns: (parsed.dialoguePackRuns ?? {}) as UserMeasuredBenchmarksStore['dialoguePackRuns'],
      llmJudgeRuns: (parsed.llmJudgeRuns ?? {}) as UserMeasuredBenchmarksStore['llmJudgeRuns'],
      pixelInpaintReports: (parsed.pixelInpaintReports ?? {}) as UserMeasuredBenchmarksStore['pixelInpaintReports'],
      contrastiveRuns: (parsed.contrastiveRuns ?? {}) as UserMeasuredBenchmarksStore['contrastiveRuns'],
      visualBlockTranslations: (parsed.visualBlockTranslations ??
        {}) as UserMeasuredBenchmarksStore['visualBlockTranslations'],
    };

    const summaries = buildSnapshotSummariesFromStore(store);
    const ocrById = new Map(OCR_ENGINE_BENCHMARKS.map((e) => [e.id, e]));
    const trById = new Map(TRANSLATOR_ENGINE_BENCHMARKS.map((e) => [e.id, e]));

    const rows: EnhancedSnapshotEngineRow[] = summaries.map((s) => {
      const cat = s.kind === 'ocr' ? ocrById.get(s.id)?.category : trById.get(s.id)?.category;
      const cost = estimateEngineCost({
        engineId: s.id,
        kind: s.kind,
        qualityScore: s.overallScore,
        category: cat,
      });
      const rawOcrRec = s.kind === 'ocr' ? store.ocr[s.id] : undefined;
      let ghostingPct: number | null = null;
      if (s.kind === 'ocr') {
        const rawScenes = rawOcrRec?.scenes;
        const sceneList: Array<{ ghostingRiskPct?: number }> = Array.isArray(rawScenes)
          ? (rawScenes as Array<{ ghostingRiskPct?: number }>)
          : rawScenes && typeof rawScenes === 'object'
            ? (Object.values(rawScenes) as Array<{ ghostingRiskPct?: number }>)
            : [];
        const ghostValues = sceneList
          .map((sc) => sc?.ghostingRiskPct)
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        if (ghostValues.length > 0) {
          ghostingPct = round1(ghostValues.reduce((acc, v) => acc + v, 0) / ghostValues.length);
        } else {
          ghostingPct = estimateOcrGhostingPct(ocrById.get(s.id));
        }
      }

      return {
        id: s.id,
        name: s.name,
        kind: s.kind,
        tested: s.tested,
        overallScore: round1(s.overallScore),
        qualityScore: round1(s.qualityScore),
        warmP50Ms: Math.round(s.warmP50Ms),
        p99Ms: Math.round(s.p99Ms),
        ghostingRiskPct: ghostingPct,
        costUnitUsd: round2(s.kind === 'ocr' ? cost.usdPer1kFrames : cost.usdPer1MChars),
        valueScore: cost.valueScore,
        category: cat,
      };
    });

    return {
      label: fallbackLabel,
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
      rows,
    };
  } catch {
    return null;
  }
}

/**
 * Computes detailed Before-vs-After diff metrics across OCR and Translator engines.
 */
export function computeDetailedSnapshotDiff(
  baselineRows: readonly EnhancedSnapshotEngineRow[],
  currentRows: readonly EnhancedSnapshotEngineRow[],
  options?: {
    baselineLabel?: string;
    currentLabel?: string;
  }
): DetailedSnapshotDiffReport {
  const baselineLabel = options?.baselineLabel || 'Baseline (A)';
  const currentLabel = options?.currentLabel || 'Current (B)';

  const baseMap = indexTestedSnapshotRows(baselineRows);
  const currMap = indexTestedSnapshotRows(currentRows);

  const allKeys = new Set<string>([...baseMap.keys(), ...currMap.keys()]);
  const deltas: DetailedSnapshotEngineDelta[] = [];

  let improvedCount = 0;
  let regressedCount = 0;
  let unchangedCount = 0;
  let addedCount = 0;
  let removedCount = 0;
  let sharedCount = 0;
  let scoreDeltaSum = 0;
  let p50DeltaSum = 0;
  let ghostingDeltaSum = 0;
  let ghostingDeltaCount = 0;

  for (const key of allKeys) {
    const b = baseMap.get(key);
    const c = currMap.get(key);

    if (!b && c) {
      addedCount++;
      deltas.push({
        id: c.id,
        name: c.name,
        kind: c.kind,
        baselineScore: 0,
        currentScore: c.overallScore,
        deltaScore: round1(c.overallScore),
        baselineQuality: 0,
        currentQuality: c.qualityScore,
        deltaQuality: round1(c.qualityScore),
        baselineWarmP50Ms: 0,
        currentWarmP50Ms: c.warmP50Ms,
        deltaWarmP50Ms: 0,
        baselineP99Ms: 0,
        currentP99Ms: c.p99Ms,
        deltaP99Ms: 0,
        baselineGhostingPct: null,
        currentGhostingPct: c.ghostingRiskPct,
        deltaGhostingPct: null,
        baselineCostUsd: 0,
        currentCostUsd: c.costUnitUsd,
        deltaCostUsd: 0,
        baselineValueScore: 0,
        currentValueScore: c.valueScore,
        deltaValueScore: c.valueScore,
        status: 'added',
      });
      continue;
    }

    if (b && !c) {
      removedCount++;
      deltas.push({
        id: b.id,
        name: b.name,
        kind: b.kind,
        baselineScore: b.overallScore,
        currentScore: 0,
        deltaScore: round1(-b.overallScore),
        baselineQuality: b.qualityScore,
        currentQuality: 0,
        deltaQuality: round1(-b.qualityScore),
        baselineWarmP50Ms: b.warmP50Ms,
        currentWarmP50Ms: 0,
        deltaWarmP50Ms: 0,
        baselineP99Ms: b.p99Ms,
        currentP99Ms: 0,
        deltaP99Ms: 0,
        baselineGhostingPct: b.ghostingRiskPct,
        currentGhostingPct: null,
        deltaGhostingPct: null,
        baselineCostUsd: b.costUnitUsd,
        currentCostUsd: 0,
        deltaCostUsd: 0,
        baselineValueScore: b.valueScore,
        currentValueScore: 0,
        deltaValueScore: -b.valueScore,
        status: 'removed',
      });
      continue;
    }

    if (b && c) {
      const deltaScore = round1(c.overallScore - b.overallScore);
      const deltaQuality = round1(c.qualityScore - b.qualityScore);
      const deltaWarmP50Ms = Math.round(c.warmP50Ms - b.warmP50Ms);
      const deltaP99Ms = Math.round(c.p99Ms - b.p99Ms);
      const deltaGhostingPct =
        b.ghostingRiskPct !== null && c.ghostingRiskPct !== null
          ? round1(c.ghostingRiskPct - b.ghostingRiskPct)
          : null;
      const deltaCostUsd = round2(c.costUnitUsd - b.costUnitUsd);
      const deltaValueScore = Math.round(c.valueScore - b.valueScore);

      sharedCount++;
      scoreDeltaSum += deltaScore;
      p50DeltaSum += deltaWarmP50Ms;
      if (deltaGhostingPct !== null) {
        ghostingDeltaSum += deltaGhostingPct;
        ghostingDeltaCount++;
      }

      const status = classifySnapshotDeltaStatus({
        deltaScore,
        deltaWarmP50Ms,
        extraRegressed: deltaGhostingPct !== null && deltaGhostingPct >= 3.0,
        extraImproved: deltaGhostingPct !== null && deltaGhostingPct <= -3.0,
      });
      if (status === 'regressed') {
        regressedCount++;
      } else if (status === 'improved') {
        improvedCount++;
      } else {
        unchangedCount++;
      }

      deltas.push({
        id: c.id,
        name: c.name,
        kind: c.kind,
        baselineScore: b.overallScore,
        currentScore: c.overallScore,
        deltaScore,
        baselineQuality: b.qualityScore,
        currentQuality: c.qualityScore,
        deltaQuality,
        baselineWarmP50Ms: b.warmP50Ms,
        currentWarmP50Ms: c.warmP50Ms,
        deltaWarmP50Ms,
        baselineP99Ms: b.p99Ms,
        currentP99Ms: c.p99Ms,
        deltaP99Ms,
        baselineGhostingPct: b.ghostingRiskPct,
        currentGhostingPct: c.ghostingRiskPct,
        deltaGhostingPct,
        baselineCostUsd: b.costUnitUsd,
        currentCostUsd: c.costUnitUsd,
        deltaCostUsd,
        baselineValueScore: b.valueScore,
        currentValueScore: c.valueScore,
        deltaValueScore,
        status,
      });
    }
  }

  deltas.sort(
    (a, b) =>
      SNAPSHOT_DELTA_STATUS_ORDER[a.status] - SNAPSHOT_DELTA_STATUS_ORDER[b.status] ||
      Math.abs(b.deltaScore) - Math.abs(a.deltaScore) ||
      Math.abs(b.deltaWarmP50Ms) - Math.abs(a.deltaWarmP50Ms) ||
      a.name.localeCompare(b.name)
  );

  return {
    baselineLabel,
    currentLabel,
    baselineCount: baseMap.size,
    currentCount: currMap.size,
    sharedCount,
    improvedCount,
    regressedCount,
    unchangedCount,
    addedCount,
    removedCount,
    avgScoreDelta: sharedCount > 0 ? round1(scoreDeltaSum / sharedCount) : 0,
    avgP50DeltaMs: sharedCount > 0 ? Math.round(p50DeltaSum / sharedCount) : 0,
    avgGhostingDeltaPct: ghostingDeltaCount > 0 ? round1(ghostingDeltaSum / ghostingDeltaCount) : null,
    deltas,
  };
}

/**
 * Parses a baseline snapshot JSON string (either portable `visiglot-benchmark-snapshot-v1`
 * or full empirical store JSON) and compares it against current live benchmark profiles.
 */
export function compareBenchmarkSnapshotDetailedJson(
  baselineJsonStr: string,
  baselineLabel = 'Baseline (A)'
): DetailedSnapshotDiffReport | null {
  const parsed = parseSnapshotJsonToEnhancedRows(baselineJsonStr, baselineLabel);
  if (!parsed) return null;
  const currentRows = buildEnhancedSnapshotRowsFromProfiles(
    OCR_ENGINE_BENCHMARKS,
    TRANSLATOR_ENGINE_BENCHMARKS
  );
  return computeDetailedSnapshotDiff(parsed.rows, currentRows, {
    baselineLabel: parsed.label,
  });
}

export interface EnhancedMarkdownReportParams {
  schemaVersion: string;
  useCaseTitle: string;
  hardwareLabel: string;
  locale?: string;
  generatedAtIso?: string;
  topOcrs: ReadonlyArray<{
    name: string;
    overallScore: number;
    warmP50Ms: number;
    deviceBucket: string;
    ghostingRiskPct?: number | null;
    valueScore?: number;
  }>;
  topTranslators: ReadonlyArray<{
    name: string;
    overallScore: number;
    warmP50Ms: number;
    chrf: number;
    usdPer1MChars?: number;
    valueScore?: number;
  }>;
  e2eSummary?: {
    ocrName: string;
    translatorName: string;
    combinedScore: number;
    estimatedWarmLatencyMs: number;
  } | null;
  audioSummary?: {
    stt?: { engineId: string; sttScore: number; avgAccuracyPct: number; avgRealTimeFactor: number } | null;
    tts?: { engineId: string; ttsScore: number; avgSynthesisMs: number; avgCharsPerSec: number } | null;
    dubbing?: { engineId: string; asrEngineId: string; dubbingScore: number; slotFitPct: number; avgAsrFidelityPct: number; avgLufs: number } | null;
  } | null;
  diffReport?: DetailedSnapshotDiffReport | null;
}

export interface BuildBenchmarkMarkdownReportParams {
  schemaVersion: string;
  useCaseTitle: string;
  hardwareLabel: string;
  locale?: string;
  generatedAtIso?: string;
  ocrProfiles: readonly OcrEngineBenchmarkProfile[];
  translatorProfiles: readonly TranslatorEngineBenchmarkProfile[];
  includeCostAndGhosting?: boolean;
  e2eSummary?: EnhancedMarkdownReportParams['e2eSummary'];
  audioSummary?: EnhancedMarkdownReportParams['audioSummary'];
  diffReport?: DetailedSnapshotDiffReport | null;
}

/**
 * Selects top tested OCR & Translator profiles, optionally enriches them with cost and ghosting
 * metrics, and formats the Markdown benchmark report.
 */
export function buildBenchmarkMarkdownReport(params: BuildBenchmarkMarkdownReportParams): string {
  const {
    ocrProfiles,
    translatorProfiles,
    includeCostAndGhosting = true,
    ...rest
  } = params;

  const topOcrs = ocrProfiles
    .filter((e) => e.tested)
    .slice()
    .sort((a, b) => b.overallScore - a.overallScore)
    .slice(0, 5)
    .map((o) => {
      const base = {
        name: o.name,
        overallScore: o.overallScore,
        warmP50Ms: o.warmP50Ms || o.avgLatencyMs,
        deviceBucket: o.deviceBucket || 'cpu',
      };
      if (!includeCostAndGhosting) {
        return base;
      }
      const cost = estimateEngineCost({
        engineId: o.id,
        kind: 'ocr',
        qualityScore: o.overallScore,
        category: o.category,
      });
      return {
        ...base,
        ghostingRiskPct: estimateOcrGhostingPct(o),
        valueScore: cost.valueScore,
      };
    });

  const topTranslators = translatorProfiles
    .filter((e) => e.tested)
    .slice()
    .sort((a, b) => b.overallScore - a.overallScore)
    .slice(0, 5)
    .map((tr) => {
      const base = {
        name: tr.name,
        overallScore: tr.overallScore,
        warmP50Ms: tr.warmP50Ms || tr.avgLatencyMs,
        chrf: tr.scores.contextualQuality,
      };
      if (!includeCostAndGhosting) {
        return base;
      }
      const cost = estimateEngineCost({
        engineId: tr.id,
        kind: 'translator',
        qualityScore: tr.overallScore,
        category: tr.category,
      });
      return {
        ...base,
        usdPer1MChars: cost.usdPer1MChars,
        valueScore: cost.valueScore,
      };
    });

  return formatEnhancedMarkdownReport({
    ...rest,
    topOcrs,
    topTranslators,
  });
}

function formatSigned(val: number, suffix = ''): string {
  if (val > 0) return `+${val}${suffix}`;
  return `${val}${suffix}`;
}

/**
 * Generates a clean GitHub/Discord-ready Markdown benchmark report with cost efficiency
 * and optional Before-vs-After snapshot regression diff.
 */
export function formatEnhancedMarkdownReport(params: EnhancedMarkdownReportParams): string {
  const {
    schemaVersion,
    useCaseTitle,
    hardwareLabel,
    locale = 'en',
    generatedAtIso,
    topOcrs,
    topTranslators,
    e2eSummary,
    diffReport,
  } = params;

  const isPl = locale.toLowerCase().startsWith('pl');
  const isDe = locale.toLowerCase().startsWith('de');
  const isAr = locale.toLowerCase().startsWith('ar');

  const lbl = isPl
    ? {
        scenario: 'Scenariusz',
        hardware: 'Środowisko',
        generated: 'Wygenerowano',
        e2e: 'Rekomendacja E2E',
        pts: 'pkt',
        topOcr: 'Top OCR',
        topTr: 'Top Tłumacze MT',
        engine: 'Silnik',
        mode: 'Tryb',
        score: 'Wynik',
        ghosting: 'Przebijanie',
        value: 'Opłacalność',
        cost1M: 'Koszt / 1M',
        free: 'Darmowy',
        diffTitle: 'Porównanie Przed vs Po (Snapshot Diff)',
        diffSummary: (r: DetailedSnapshotDiffReport) =>
          `Baza: \`${r.baselineLabel}\` (${r.baselineCount}) → Aktualny: \`${r.currentLabel}\` (${r.currentCount}) | Poprawa: **${r.improvedCount}** • Regresja: **${r.regressedCount}** • Bez zmian: **${r.unchangedCount}** | Śr. Δ wyniku: **${formatSigned(r.avgScoreDelta)} pkt** • Śr. Δ Warm P50: **${formatSigned(r.avgP50DeltaMs, ' ms')}**`,
        kind: 'Typ',
        status: 'Status',
        statusLabels: {
          improved: 'Poprawa',
          regressed: 'Regresja',
          unchanged: 'Bez zmian',
          added: 'Nowy',
          removed: 'Usunięty',
        },
      }
    : isDe
      ? {
          scenario: 'Szenario',
          hardware: 'Umgebung',
          generated: 'Erstellt',
          e2e: 'E2E-Empfehlung',
          pts: 'Pkt',
          topOcr: 'Top OCR',
          topTr: 'Top Übersetzer',
          engine: 'Engine',
          mode: 'Modus',
          score: 'Wertung',
          ghosting: 'Ghosting',
          value: 'Preis/Leistung',
          cost1M: 'Kosten / 1M',
          free: 'Kostenlos',
          diffTitle: 'Vorher-Nachher-Vergleich (Snapshot Diff)',
          diffSummary: (r: DetailedSnapshotDiffReport) =>
            `Basis: \`${r.baselineLabel}\` (${r.baselineCount}) → Aktuell: \`${r.currentLabel}\` (${r.currentCount}) | Verbessert: **${r.improvedCount}** • Regression: **${r.regressedCount}** • Unverändert: **${r.unchangedCount}** | Ø Δ Wertung: **${formatSigned(r.avgScoreDelta)} Pkt** • Ø Δ Warm P50: **${formatSigned(r.avgP50DeltaMs, ' ms')}**`,
          kind: 'Typ',
          status: 'Status',
          statusLabels: {
            improved: 'Verbessert',
            regressed: 'Regression',
            unchanged: 'Unverändert',
            added: 'Neu',
            removed: 'Entfernt',
          },
        }
      : isAr
        ? {
            scenario: 'السيناريو',
            hardware: 'البيئة',
            generated: 'تاريخ الإنشاء',
            e2e: 'التوصية الشاملة E2E',
            pts: 'نقطة',
            topOcr: 'أفضل محركات OCR',
            topTr: 'أفضل المترجمات',
            engine: 'المحرك',
            mode: 'الوضع',
            score: 'النتيجة',
            ghosting: 'التشويش',
            value: 'القيمة',
            cost1M: 'التكلفة / 1M',
            free: 'مجاني',
            diffTitle: 'مقارنة قبل وبعد (Snapshot Diff)',
            diffSummary: (r: DetailedSnapshotDiffReport) =>
              `المرجع: \`${r.baselineLabel}\` (${r.baselineCount}) → الحالي: \`${r.currentLabel}\` (${r.currentCount}) | تحسّن: **${r.improvedCount}** • تراجع: **${r.regressedCount}** • بدون تغيير: **${r.unchangedCount}**`,
            kind: 'النوع',
            status: 'الحالة',
            statusLabels: {
              improved: 'تحسّن',
              regressed: 'تراجع',
              unchanged: 'ثابت',
              added: 'جديد',
              removed: 'محذوف',
            },
          }
        : {
            scenario: 'Scenario',
            hardware: 'Environment',
            generated: 'Generated',
            e2e: 'Recommended E2E Combo',
            pts: 'pts',
            topOcr: 'Top OCR Engines',
            topTr: 'Top Translators',
            engine: 'Engine',
            mode: 'Mode',
            score: 'Score',
            ghosting: 'Ghosting',
            value: 'Value',
            cost1M: 'Est. / 1M chars',
            free: 'Free',
            diffTitle: 'Before vs After Comparison (Snapshot Diff)',
            diffSummary: (r: DetailedSnapshotDiffReport) =>
              `Baseline: \`${r.baselineLabel}\` (${r.baselineCount}) → Current: \`${r.currentLabel}\` (${r.currentCount}) | Improved: **${r.improvedCount}** • Regressed: **${r.regressedCount}** • Unchanged: **${r.unchangedCount}** | Avg Δ Score: **${formatSigned(r.avgScoreDelta)} pts** • Avg Δ Warm P50: **${formatSigned(r.avgP50DeltaMs, ' ms')}**`,
            kind: 'Kind',
            status: 'Status',
            statusLabels: {
              improved: 'Improved',
              regressed: 'Regressed',
              unchanged: 'Unchanged',
              added: 'Added',
              removed: 'Removed',
            },
          };

  const lines: string[] = [
    `## Visiglot Benchmark Report (${schemaVersion})`,
    `- **${lbl.scenario}:** ${useCaseTitle}`,
    `- **${lbl.hardware}:** ${hardwareLabel}`,
  ];
  if (generatedAtIso) {
    lines.push(`- **${lbl.generated}:** ${generatedAtIso}`);
  }
  lines.push('');

  if (e2eSummary) {
    lines.push(
      `> **${lbl.e2e}:** \`${e2eSummary.ocrName}\` + \`${e2eSummary.translatorName}\` — **${e2eSummary.combinedScore} ${lbl.pts}** (~${e2eSummary.estimatedWarmLatencyMs} ms Warm P50)`,
      ''
    );
  }

  lines.push(
    `### ${lbl.topOcr}`,
    `| # | ${lbl.engine} | ${lbl.mode} | ${lbl.score} | Warm P50 | ${lbl.ghosting} | ${lbl.value} |`,
    '|---|---|---|---|---|---|---|'
  );
  topOcrs.slice(0, 5).forEach((o, i) => {
    const ghostStr = typeof o.ghostingRiskPct === 'number' ? `${o.ghostingRiskPct}%` : '—';
    const valStr = typeof o.valueScore === 'number' ? `${o.valueScore}/100` : '—';
    lines.push(
      `| ${i + 1} | ${o.name} | ${o.deviceBucket.toUpperCase()} | ${o.overallScore} ${lbl.pts} | ${o.warmP50Ms} ms | ${ghostStr} | ${valStr} |`
    );
  });

  lines.push(
    '',
    `### ${lbl.topTr}`,
    `| # | ${lbl.engine} | ${lbl.score} | chrF++ | Warm P50 | ${lbl.cost1M} | ${lbl.value} |`,
    '|---|---|---|---|---|---|---|'
  );
  topTranslators.slice(0, 5).forEach((tr, i) => {
    const costStr =
      typeof tr.usdPer1MChars === 'number'
        ? tr.usdPer1MChars <= 0
          ? lbl.free
          : `$${tr.usdPer1MChars.toFixed(2)}`
        : '—';
    const valStr = typeof tr.valueScore === 'number' ? `${tr.valueScore}/100` : '—';
    lines.push(
      `| ${i + 1} | ${tr.name} | ${tr.overallScore} ${lbl.pts} | ${tr.chrf}% | ${tr.warmP50Ms} ms | ${costStr} | ${valStr} |`
    );
  });

  if (params.audioSummary && (params.audioSummary.stt || params.audioSummary.tts || params.audioSummary.dubbing)) {
    lines.push('', `### Audio / Speech & Dubbing Lab`, `| Pipeline | ${lbl.engine} | ${lbl.score} | Details |`, '|---|---|---|---|');
    if (params.audioSummary.stt) {
      const s = params.audioSummary.stt;
      lines.push(`| ASR (STT) | ${s.engineId} | ${s.sttScore}/100 | Acc ${s.avgAccuracyPct}% • RTF ${s.avgRealTimeFactor}x |`);
    }
    if (params.audioSummary.tts) {
      const tRes = params.audioSummary.tts;
      lines.push(`| TTS | ${tRes.engineId} | ${tRes.ttsScore}/100 | ${tRes.avgSynthesisMs} ms • ${tRes.avgCharsPerSec} ch/s |`);
    }
    if (params.audioSummary.dubbing) {
      const d = params.audioSummary.dubbing;
      lines.push(`| Dubbing Loop | ${d.engineId} + ${d.asrEngineId} | ${d.dubbingScore}/100 | Fit ${d.slotFitPct}% • ASR ${d.avgAsrFidelityPct}% • ${d.avgLufs} LUFS |`);
    }
  }

  if (diffReport && diffReport.deltas.length > 0) {
    lines.push(
      '',
      `### ${lbl.diffTitle}`,
      lbl.diffSummary(diffReport),
      '',
      `| ${lbl.kind} | ${lbl.engine} | ${lbl.status} | Δ ${lbl.score} | Δ Warm P50 | Δ ${lbl.ghosting} |`,
      '|---|---|---|---|---|---|'
    );
    const interesting = diffReport.deltas.filter((d) => d.status !== 'unchanged');
    const rowsToPrint = (interesting.length > 0 ? interesting : diffReport.deltas).slice(0, 15);
    for (const d of rowsToPrint) {
      const ghostCell = d.deltaGhostingPct !== null ? formatSigned(d.deltaGhostingPct, '%') : '—';
      lines.push(
        `| ${d.kind.toUpperCase()} | ${d.name} | ${lbl.statusLabels[d.status]} | ${formatSigned(d.deltaScore)} ${lbl.pts} | ${formatSigned(d.deltaWarmP50Ms, ' ms')} | ${ghostCell} |`
      );
    }
  }

  return lines.join('\n');
}
