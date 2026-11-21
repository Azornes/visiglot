import { computeChrfScore } from './benchmark/pureMetrics.ts';

// ---------------------------------------------------------------------------
// 1. Score Attribution & Tail Latency Stability (P95 / P50)
// ---------------------------------------------------------------------------

export interface ScoreAttributionComponent {
  label: string;
  value: string;
  impactNote?: string;
  tone: 'positive' | 'neutral' | 'penalty';
}

export interface ScoreAttributionBreakdown {
  formulaSummary: string;
  bottleneckHint: string | null;
  components: ScoreAttributionComponent[];
}

export interface TailLatencyStability {
  warmP50Ms: number;
  p95LatencyMs: number;
  tailRatio: number;
  isTailUnstable: boolean;
  severity: 'stable' | 'elevated' | 'volatile';
  label: string;
}

export function computeTailLatencyStability(
  warmP50Ms: number,
  p95LatencyMs: number
): TailLatencyStability {
  const safeP50 = Math.max(1, Math.round(warmP50Ms || p95LatencyMs || 1));
  const safeP95 = Math.max(safeP50, Math.round(p95LatencyMs || warmP50Ms || 1));
  const tailRatio = Number((safeP95 / safeP50).toFixed(1));

  if (tailRatio >= 5 && safeP95 >= 900) {
    return {
      warmP50Ms: safeP50,
      p95LatencyMs: safeP95,
      tailRatio,
      isTailUnstable: true,
      severity: 'volatile',
      label: `Niestabilny P95 (${tailRatio}× vs P50)`,
    };
  }
  if (tailRatio >= 3.5 && safeP95 >= 600) {
    return {
      warmP50Ms: safeP50,
      p95LatencyMs: safeP95,
      tailRatio,
      isTailUnstable: true,
      severity: 'elevated',
      label: `Skoki P95 (${tailRatio}× vs P50)`,
    };
  }
  return {
    warmP50Ms: safeP50,
    p95LatencyMs: safeP95,
    tailRatio,
    isTailUnstable: false,
    severity: 'stable',
    label: `Stabilny (${tailRatio}×)`,
  };
}

export function buildOcrScoreAttribution(params: {
  overallScore: number;
  syntheticScore: number;
  realWorldScore: number | null;
  realWorldTestedCount: number;
  hasGeometryData: boolean;
  textAccuracy: number;
  boundsIoU: number;
  ghostingFree: number;
  falsePositiveRatePct: number;
  emptyFrameTestedCount: number;
  emptyFrameCleanScore: number | null;
  testedScenesCount: number;
  totalScenesCount: number;
  warmP50Ms: number;
  p95LatencyMs: number;
  pixelAuditScenesCount: number;
}): ScoreAttributionBreakdown {
  const fpPenaltyPts =
    params.emptyFrameTestedCount > 0 && params.emptyFrameCleanScore !== null
      ? Number((((100 - params.emptyFrameCleanScore) / 100) * 10).toFixed(1))
      : 0;

  const components: ScoreAttributionComponent[] = [
    {
      label: 'Sceny syntetyczne Canvas',
      value: `${params.syntheticScore} pkt`,
      impactNote:
        params.realWorldTestedCount > 0 ? 'waga 55% rankingu' : 'waga 100% (brak RW PNG)',
      tone: params.syntheticScore >= 82 ? 'positive' : 'neutral',
    },
  ];

  if (params.realWorldTestedCount > 0 && params.realWorldScore !== null) {
    components.push({
      label: `Real-World PNG (${params.realWorldTestedCount} scen)`,
      value: `${params.realWorldScore} pkt`,
      impactNote: 'waga 45% rankingu',
      tone: params.realWorldScore >= 85 ? 'positive' : 'neutral',
    });
  }

  components.push({
    label: 'Rozpoznanie tekstu / Geometria',
    value: params.hasGeometryData
      ? `${params.textAccuracy}% • IoU ${params.boundsIoU}%`
      : `${params.textAccuracy}% • Tylko tekst`,
    impactNote: params.hasGeometryData
      ? `Ghost-Free ${params.ghostingFree}%`
      : 'IoU pominięte (brak ramek)',
    tone: params.textAccuracy >= 85 ? 'positive' : 'neutral',
  });

  if (params.emptyFrameTestedCount > 0) {
    components.push({
      label: 'Puste klatki (Halucynacje FP)',
      value: `${params.falsePositiveRatePct}% FP`,
      impactNote: fpPenaltyPts > 0 ? `−${fpPenaltyPts} pkt kary` : '0 pkt kary (idealnie)',
      tone: fpPenaltyPts > 0 ? 'penalty' : 'positive',
    });
  }

  if (params.pixelAuditScenesCount === 0) {
    components.push({
      label: 'Audyt pikselowy PSNR/SSIM',
      value: '0 scen',
      impactNote: 'uruchom w Inspektorze',
      tone: 'neutral',
    });
  }

  const formulaParts: string[] = [];
  if (params.realWorldTestedCount > 0 && params.realWorldScore !== null) {
    formulaParts.push(`55%×${params.syntheticScore} + 45%×${params.realWorldScore}`);
  } else {
    formulaParts.push(`Syn ${params.syntheticScore}`);
  }
  if (fpPenaltyPts > 0) {
    formulaParts.push(`− ${fpPenaltyPts} FP`);
  }
  const formulaSummary = `${formulaParts.join(' ')} = ${params.overallScore} pkt`;

  const tail = computeTailLatencyStability(params.warmP50Ms, params.p95LatencyMs);
  let bottleneckHint: string | null = null;
  if (fpPenaltyPts >= 3) {
    bottleneckHint = `Kary za halucynacje na pustych klatkach (${params.falsePositiveRatePct}% FP) obniżają wynik o ${fpPenaltyPts} pkt.`;
  } else if (params.testedScenesCount < params.totalScenesCount) {
    bottleneckHint = `Niepełne pokrycie scen (${params.testedScenesCount}/${params.totalScenesCount}) obniża wiarygodność rankingu.`;
  } else if (params.hasGeometryData && params.boundsIoU < 65) {
    bottleneckHint = `Niska trafność ramek (IoU ${params.boundsIoU}%) osłabia dopasowanie nakładki i inpaintingu.`;
  } else if (tail.isTailUnstable) {
    bottleneckHint = `Wysoki rozrzut opóźnień P95 (${params.p95LatencyMs} ms vs P50 ${params.warmP50Ms} ms).`;
  }

  return { formulaSummary, bottleneckHint, components };
}

export function buildTranslatorScoreAttribution(params: {
  overallScore: number;
  supportedQualityScore: number;
  avgSampleComposite: number;
  testedCount: number;
  totalCount: number;
  speedScore: number;
  warmP50Ms: number;
  p95LatencyMs: number;
  reliabilityScore: number;
  cloneOfEngineId: string | null;
  cloneOverlapPct: number;
}): ScoreAttributionBreakdown {
  const covRatio = Number((params.testedCount / Math.max(1, params.totalCount)).toFixed(2));
  const weightPct = Math.round((0.55 + 0.25 * covRatio) * 100);
  const tail = computeTailLatencyStability(params.warmP50Ms, params.p95LatencyMs);

  const components: ScoreAttributionComponent[] = [
    {
      label: 'Jakość par (bez kary za braki)',
      value: `${params.supportedQualityScore} pkt`,
      impactNote: `chrF++/term/HUD/tagi`,
      tone: params.supportedQualityScore >= 85 ? 'positive' : 'neutral',
    },
    {
      label: `Kompletność korpusu (${params.testedCount}/${params.totalCount})`,
      value: `${params.reliabilityScore}%`,
      impactNote: `waga jakości ${weightPct}% + 10% niezaw.`,
      tone: params.reliabilityScore >= 95 ? 'positive' : params.reliabilityScore >= 70 ? 'neutral' : 'penalty',
    },
    {
      label: `Szybkość Warm P50 / P95`,
      value: `${params.warmP50Ms} / ${params.p95LatencyMs} ms`,
      impactNote: tail.isTailUnstable ? tail.label : `SpeedScore ${params.speedScore}/100`,
      tone: tail.isTailUnstable ? 'penalty' : params.speedScore >= 85 ? 'positive' : 'neutral',
    },
  ];

  if (params.cloneOfEngineId) {
    components.push({
      label: 'Wykryty wysoki overlap',
      value: `${params.cloneOverlapPct}%`,
      impactNote: `zbieżność z ${params.cloneOfEngineId}`,
      tone: 'penalty',
    });
  }

  const formulaSummary = `${weightPct}%×${params.supportedQualityScore} + 10%×${params.speedScore} (speed) + 10%×${params.reliabilityScore} (pokr.) = ${params.overallScore} pkt`;

  let bottleneckHint: string | null = null;
  if (params.supportedQualityScore - params.overallScore >= 8) {
    bottleneckHint = `Jakość samych próbek to aż ${params.supportedQualityScore} pkt, ale ogólny wynik (${params.overallScore}) spada przez niepełne pokrycie (${params.testedCount}/${params.totalCount}) lub wolną odpowiedź (${params.warmP50Ms} ms).`;
  } else if (tail.isTailUnstable) {
    bottleneckHint = `Niestabilny ogon opóźnień: mediana to ${params.warmP50Ms} ms, ale najwolniejsze 5% zapytań trwa ≥ ${params.p95LatencyMs} ms (${tail.tailRatio}×).`;
  } else if (params.cloneOfEngineId) {
    bottleneckHint = `Silnik zwraca ${params.cloneOverlapPct}% identycznych tłumaczeń jak ${params.cloneOfEngineId}.`;
  }

  return { formulaSummary, bottleneckHint, components };
}

// ---------------------------------------------------------------------------
// 2. OCR Output Similarity / Overlap Detector (Analogous to Translator Clone)
// ---------------------------------------------------------------------------

export interface OcrSimilarityAnalysis {
  engineId: string;
  similarToEngineId: string;
  similarityPct: number;
  comparedScenes: number;
}

const CANONICAL_OCR_PRIORITY = [
  'pp_ocrv6:medium',
  'pp_ocrv6:tiny',
  'pp_ocrv6',
  'windows_ocr',
  'rapid_ocr',
  'ocr_space',
  'google_free',
  'tesseract',
];

function normalizeOcrCompare(text: string): string {
  return (text || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function analyzeOcrSimilarityOverlap(
  profilesScenes: ReadonlyArray<{
    id: string;
    tested: boolean;
    role?: 'ocr' | 'layout_detector';
    scenes: Record<string, { success: boolean; recognizedText: string }>;
  }>
): Record<string, OcrSimilarityAnalysis> {
  const tested = profilesScenes.filter(
    (e) =>
      e.tested &&
      e.role !== 'layout_detector' &&
      Object.values(e.scenes).filter((s) => s?.success && s.recognizedText?.trim()).length >= 4
  );

  const priorityScore = (id: string) => {
    const idx = CANONICAL_OCR_PRIORITY.indexOf(id);
    return idx >= 0 ? idx : 1000;
  };
  const ordered = [...tested].sort((a, b) => {
    const pa = priorityScore(a.id);
    const pb = priorityScore(b.id);
    if (pa !== pb) return pa - pb;
    return a.id.localeCompare(b.id);
  });

  const result: Record<string, OcrSimilarityAnalysis> = {};

  for (let i = 0; i < ordered.length; i++) {
    for (let j = i + 1; j < ordered.length; j++) {
      const canonical = ordered[i];
      const suspect = ordered[j];
      if (result[suspect.id]) continue;

      let compared = 0;
      let simSum = 0;
      for (const [sceneId, sCan] of Object.entries(canonical.scenes)) {
        if (!sceneId.startsWith('scene_') || !sCan?.success) continue;
        const sSusp = suspect.scenes[sceneId];
        if (!sSusp?.success) continue;
        const normC = normalizeOcrCompare(sCan.recognizedText);
        const normS = normalizeOcrCompare(sSusp.recognizedText);
        if (!normC || !normS) continue;
        compared++;
        if (normC === normS) {
          simSum += 100;
        } else {
          simSum += computeChrfScore(normS, normC);
        }
      }

      if (compared >= 4) {
        const similarityPct = Math.round(simSum / compared);
        if (similarityPct >= 92) {
          result[suspect.id] = {
            engineId: suspect.id,
            similarToEngineId: canonical.id,
            similarityPct,
            comparedScenes: compared,
          };
        }
      }
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// 3. Language & Domain Heatmap Types
// ---------------------------------------------------------------------------

export interface HeatmapColumn {
  key: string;
  label: string;
}

export interface HeatmapCell {
  score: number | null;
  count: number;
  detail: string;
}

export interface HeatmapRow {
  engineId: string;
  engineName: string;
  badge: string;
  overallScore: number;
  cells: Record<string, HeatmapCell>;
}

export interface HeatmapMatrix {
  mode: 'ocr' | 'translator';
  columns: HeatmapColumn[];
  rows: HeatmapRow[];
}

// ---------------------------------------------------------------------------
// 4. Head-to-Head Diff A vs B + Clone Evidence & Engine Drilldown Types
// ---------------------------------------------------------------------------

export interface CloneMatchEvidence {
  sampleKey: string;
  sourceText: string;
  suspectOutput: string;
  canonicalOutput: string;
  exactMatch: boolean;
  similarityPct: number;
}

export function extractCloneMatchEvidence(params: {
  suspectSamples: Record<string, { success: boolean; translatedText: string } | undefined>;
  canonicalSamples: Record<string, { success: boolean; translatedText: string } | undefined>;
  corpusItems: ReadonlyArray<{ rawSampleKey: string; id: string; sourceText: string }>;
}): CloneMatchEvidence[] {
  const out: CloneMatchEvidence[] = [];
  for (const smp of params.corpusItems) {
    const sA = params.suspectSamples[smp.rawSampleKey] ?? params.suspectSamples[smp.id];
    const sB = params.canonicalSamples[smp.rawSampleKey] ?? params.canonicalSamples[smp.id];
    const tA = sA?.success ? sA.translatedText.trim() : '';
    const tB = sB?.success ? sB.translatedText.trim() : '';
    if (!tA || !tB) continue;
    const normA = tA.toLowerCase().replace(/\s+/g, ' ');
    const normB = tB.toLowerCase().replace(/\s+/g, ' ');
    const exactMatch = normA === normB;
    const similarityPct = exactMatch ? 100 : Math.round(computeChrfScore(tA, tB));
    out.push({
      sampleKey: smp.rawSampleKey,
      sourceText: smp.sourceText,
      suspectOutput: tA,
      canonicalOutput: tB,
      exactMatch,
      similarityPct,
    });
  }
  return out.sort((a, b) => Number(b.exactMatch) - Number(a.exactMatch) || b.similarityPct - a.similarityPct);
}

export interface EngineDrilldownSampleItem {
  id: string;
  label: string;
  subLabel: string;
  sourceText: string;
  outputText: string;
  referenceText: string;
  score: number;
  durationMs: number;
  issues: string[];
}

export interface EngineDrilldownReport {
  engineType: 'ocr' | 'translator';
  engineId: string;
  engineName: string;
  badge: string;
  tested: boolean;
  provenanceLabel: string;
  overallScore: number;
  warmP50Ms: number;
  p95LatencyMs: number;
  p99LatencyMs: number;
  coldStartMs: number | null;
  tailStability: TailLatencyStability;
  attribution: ScoreAttributionBreakdown | null;
  worstSamples: EngineDrilldownSampleItem[];
  bestSamples: EngineDrilldownSampleItem[];
  cloneOfEngineId?: string | null;
  cloneOverlapPct?: number;
  cloneEvidence?: CloneMatchEvidence[];
  similarToOcrId?: string | null;
  ocrSimilarityPct?: number;
}

export interface HeadToHeadDiffItem {
  id: string;
  label: string;
  sourceText: string;
  referenceText: string;
  outputA: string;
  outputB: string;
  scoreA: number;
  scoreB: number;
  deltaAB: number;
  durationMsA: number;
  durationMsB: number;
}

export interface HeadToHeadDiffReport {
  type: 'ocr' | 'translator';
  engineAId: string;
  engineAName: string;
  engineBId: string;
  engineBName: string;
  comparedCount: number;
  aWinsCount: number;
  bWinsCount: number;
  tiesCount: number;
  avgDeltaAB: number;
  topAWins: HeadToHeadDiffItem[];
  topBWins: HeadToHeadDiffItem[];
  allItems: HeadToHeadDiffItem[];
}

// ---------------------------------------------------------------------------
// 5. Pending Engines Action Buckets
// ---------------------------------------------------------------------------

export type PendingActionBucketId =
  | 'needs_user_config'
  | 'needs_web_session'
  | 'upstream_blocked';

export interface PendingActionBucketMeta {
  id: PendingActionBucketId;
  title: string;
  subtitle: string;
  actionHint: string;
}

export const PENDING_ACTION_BUCKET_META: Record<
  PendingActionBucketId,
  PendingActionBucketMeta
> = {
  needs_user_config: {
    id: 'needs_user_config',
    title: 'Gotowe po konfiguracji (Klucz API / Lokalna ścieżka)',
    subtitle: 'Zadziałają od razu po podaniu klucza API, tokenu lub ścieżki modelu w Ustawieniach.',
    actionHint: 'Wymaga Twojej konfiguracji',
  },
  needs_web_session: {
    id: 'needs_web_session',
    title: 'Wymaga logowania w sesji WebView / Przeglądarce',
    subtitle: 'Darmowy dostęp przez sesję webową po jednorazowym zalogowaniu w oknie wbudowanym.',
    actionHint: 'Zaloguj w WebView',
  },
  upstream_blocked: {
    id: 'upstream_blocked',
    title: 'Zablokowane lub wyłączone po stronie dostawcy (zewnętrzne)',
    subtitle: 'Nie z Twojej winy: bramki WAF/CAPTCHA, brak publicznych serwerów lub zamknięte API.',
    actionHint: 'Awaria/WAF dostawcy',
  },
};

export function classifyPendingActionBucket(params: {
  id: string;
  category?: string;
  pendingReason?: string | null;
  errorCategory?: string;
}): PendingActionBucketId {
  const idLow = (params.id || '').toLowerCase();
  const reason = (params.pendingReason || '').toLowerCase();

  // Interactive web login sessions
  if (
    idLow === 'grokweb' ||
    idLow.includes('web') && /zaloguj|sesj|pola tekstowego|login/.test(reason) ||
    /zaloguj|sesj[ęe]|webview|cookies|logowanie/.test(reason)
  ) {
    return 'needs_web_session';
  }

  // Upstream provider blocks, WAF/CAPTCHA, discontinued free endpoints
  if (
    params.errorCategory === 'waf_blocked' ||
    params.errorCategory === 'cloudflare_captcha' ||
    params.errorCategory === 'rate_limit' ||
    /zablokowa[łl]|cloudflare|captcha|wszystkie instancje.*niedostępne|wyłączy[łl]|wygas[łl]o|rate.?limit|http\s*403|http\s*429|timeout|błąd wykonania skryptu.*(?:nie znalaz[łl]o|nie udało się pobrać|zwróci[łl]o|błędem)/i.test(
      reason
    )
  ) {
    return 'upstream_blocked';
  }

  // User config (API key, token, local binary/exe, model weights, custom server URL)
  if (
    params.errorCategory === 'missing_config' ||
    params.category === 'api_key' ||
    params.category === 'llm' ||
    params.category === 'offline' ||
    /brak.*klucz|brak.*token|api.?key|unauthorized|401|wyłączon|nie znaleziono|ścieżk|serwer|model/i.test(
      reason
    )
  ) {
    return 'needs_user_config';
  }

  return 'upstream_blocked';
}

export function groupPendingEnginesByAction<
  T extends {
    id: string;
    category?: string;
    pendingReason?: string | null;
    errorCategory?: string;
  },
>(engines: readonly T[]): Record<PendingActionBucketId, T[]> {
  const buckets: Record<PendingActionBucketId, T[]> = {
    needs_user_config: [],
    needs_web_session: [],
    upstream_blocked: [],
  };
  for (const e of engines) {
    const bucket = classifyPendingActionBucket(e);
    buckets[bucket].push(e);
  }
  return buckets;
}

// ---------------------------------------------------------------------------
// 6. Live HUD E2E Frame Budget Breakdown
// ---------------------------------------------------------------------------

export interface HudFrameBudget {
  ocrWarmMs: number;
  translatorWarmMs: number;
  totalWarmMs: number;
  coldStartMs: number | null;
  ocrSharePct: number;
  translatorSharePct: number;
  budgetTargetMs: number;
  tier: 'smooth_hud' | 'readable_hud' | 'slow_hud';
  tierLabel: string;
}

export function computeHudFrameBudget(params: {
  ocrWarmMs: number;
  translatorWarmMs: number;
  coldStartMs?: number | null;
  budgetTargetMs?: number;
}): HudFrameBudget {
  const ocrWarmMs = Math.max(1, Math.round(params.ocrWarmMs));
  const translatorWarmMs = Math.max(1, Math.round(params.translatorWarmMs));
  const totalWarmMs = ocrWarmMs + translatorWarmMs;
  const budgetTargetMs = params.budgetTargetMs ?? 1000;
  const ocrSharePct = Math.round((ocrWarmMs / totalWarmMs) * 100);
  const translatorSharePct = Math.max(0, 100 - ocrSharePct);

  const tier: HudFrameBudget['tier'] =
    totalWarmMs <= 500
      ? 'smooth_hud'
      : totalWarmMs <= 1000
        ? 'readable_hud'
        : 'slow_hud';

  const tierLabel =
    tier === 'smooth_hud'
      ? 'Płynny Live HUD (< 500 ms)'
      : tier === 'readable_hud'
        ? 'Komfortowy HUD (500–1000 ms)'
        : 'Opóźniony (> 1000 ms)';

  return {
    ocrWarmMs,
    translatorWarmMs,
    totalWarmMs,
    coldStartMs: params.coldStartMs ?? null,
    ocrSharePct,
    translatorSharePct,
    budgetTargetMs,
    tier,
    tierLabel,
  };
}
