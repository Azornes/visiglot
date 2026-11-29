import {
  classifyBenchmarkError,
  isBenchmarkConfigError,
  type OcrEngineBenchmarkProfile,
  type TranslationBenchmarkSample,
  type TranslatorEngineBenchmarkProfile,
  type VisualBenchmarkScene,
} from './benchmarkEngine.ts';

export type EngineCostTier = 'free_offline' | 'free_web' | 'paid_api' | 'paid_llm';

export interface EnginePricingSpec {
  tier: EngineCostTier;
  /** USD per 1,000,000 translated characters (for translators). */
  usdPer1MChars: number;
  /** USD per 1,000 OCR frames/images (for OCR engines). */
  usdPer1kFrames: number;
  /** Optional free monthly tier note (e.g. "500k chars/mo free"). */
  freeTierNote?: string;
}

export interface EngineCostEstimate {
  tier: EngineCostTier;
  isFree: boolean;
  usdPer1MChars: number;
  usdPer1kFrames: number;
  /** Estimated USD per 1 hour of Live HUD (180 frames/hr * 65 chars/frame = 11.7k chars/hr). */
  usdPerHourLiveHud: number;
  /** Estimated USD per 1 full movie SRT file (~45,000 chars). */
  usdPerSrtFile: number;
  /** Composite 0–100 value score combining quality and cost efficiency. */
  valueScore: number;
  freeTierNote?: string;
}

const LIVE_HUD_FRAMES_PER_HOUR = 180;
const LIVE_HUD_CHARS_PER_FRAME = 65;
const LIVE_HUD_CHARS_PER_HOUR = LIVE_HUD_FRAMES_PER_HOUR * LIVE_HUD_CHARS_PER_FRAME; // 11,700
const SRT_MOVIE_CHARS = 45_000;

export const OCR_PRICING_CATALOG: Record<string, EnginePricingSpec> = {
  windows_ocr: { tier: 'free_offline', usdPer1MChars: 0, usdPer1kFrames: 0 },
  tesseract: { tier: 'free_offline', usdPer1MChars: 0, usdPer1kFrames: 0 },
  rapid_ocr: { tier: 'free_offline', usdPer1MChars: 0, usdPer1kFrames: 0 },
  pp_ocrv6: { tier: 'free_offline', usdPer1MChars: 0, usdPer1kFrames: 0 },
  'pp_ocrv6:medium': { tier: 'free_offline', usdPer1MChars: 0, usdPer1kFrames: 0 },
  'pp_ocrv6:tiny': { tier: 'free_offline', usdPer1MChars: 0, usdPer1kFrames: 0 },
  pp_doclayout: { tier: 'free_offline', usdPer1MChars: 0, usdPer1kFrames: 0 },
  capture2text: { tier: 'free_offline', usdPer1MChars: 0, usdPer1kFrames: 0 },
  mirage_ocr: { tier: 'free_offline', usdPer1MChars: 0, usdPer1kFrames: 0 },
  google_free: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  google_vision_free: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  ocr_space: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0, freeTierNote: '25k req/mo' },
  google_vision_ocr: {
    tier: 'paid_api',
    usdPer1MChars: 0,
    usdPer1kFrames: 1.5,
    freeTierNote: '1k/mo free',
  },
  baidu: {
    tier: 'paid_api',
    usdPer1MChars: 0,
    usdPer1kFrames: 0.7,
    freeTierNote: '1k/mo free',
  },
};

export const TRANSLATOR_PRICING_CATALOG: Record<string, EnginePricingSpec> = {
  opus_mt: { tier: 'free_offline', usdPer1MChars: 0, usdPer1kFrames: 0 },
  hy_mt3: {
    tier: 'free_offline',
    usdPer1MChars: 0,
    usdPer1kFrames: 0,
    freeTierNote: 'Local GGUF / Ollama',
  },
  GoogleFree: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  fallback: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  bing: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  lingva: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  lingvanex: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  modernmt: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  mymemory: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  pons: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  lara: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  alibaba: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  youdao: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  transmart: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  translatecom: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  systran: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  tartunlp: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  sogou: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  xunjie: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  cloudtranslation: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  linguee: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  cambridge: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  itranslate: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  GrokWeb: { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 },
  DeepL: {
    tier: 'paid_api',
    usdPer1MChars: 25.0,
    usdPer1kFrames: 0,
    freeTierNote: '500k chars/mo free',
  },
  gemini: {
    tier: 'paid_llm',
    usdPer1MChars: 0.35,
    usdPer1kFrames: 0,
    freeTierNote: 'Free tier RPM',
  },
  Grok: { tier: 'paid_llm', usdPer1MChars: 2.5, usdPer1kFrames: 0 },
  CustomLLM: { tier: 'paid_llm', usdPer1MChars: 1.0, usdPer1kFrames: 0 },
  baidu: { tier: 'paid_api', usdPer1MChars: 7.0, usdPer1kFrames: 0, freeTierNote: '1M/mo free' },
  niutrans: { tier: 'paid_api', usdPer1MChars: 6.5, usdPer1kFrames: 0 },
  caiyun: { tier: 'paid_api', usdPer1MChars: 5.0, usdPer1kFrames: 0 },
  papago: { tier: 'paid_api', usdPer1MChars: 15.0, usdPer1kFrames: 0 },
  volcengine: { tier: 'paid_api', usdPer1MChars: 7.0, usdPer1kFrames: 0 },
};

export function resolveEnginePricingSpec(
  engineId: string,
  kind: 'ocr' | 'translator',
  fallbackCategory?: string
): EnginePricingSpec {
  const catalog = kind === 'ocr' ? OCR_PRICING_CATALOG : TRANSLATOR_PRICING_CATALOG;
  const direct = catalog[engineId];
  if (direct) return direct;

  if (fallbackCategory === 'offline') {
    return { tier: 'free_offline', usdPer1MChars: 0, usdPer1kFrames: 0 };
  }
  if (fallbackCategory === 'llm') {
    return { tier: 'paid_llm', usdPer1MChars: 1.0, usdPer1kFrames: 0 };
  }
  if (fallbackCategory === 'api_key') {
    return kind === 'ocr'
      ? { tier: 'paid_api', usdPer1MChars: 0, usdPer1kFrames: 1.2 }
      : { tier: 'paid_api', usdPer1MChars: 12.0, usdPer1kFrames: 0 };
  }
  return { tier: 'free_web', usdPer1MChars: 0, usdPer1kFrames: 0 };
}

export function estimateEngineCost(params: {
  engineId: string;
  kind: 'ocr' | 'translator';
  qualityScore: number;
  category?: string;
}): EngineCostEstimate {
  const spec = resolveEnginePricingSpec(params.engineId, params.kind, params.category);
  const usdPerHourLiveHud =
    params.kind === 'ocr'
      ? (spec.usdPer1kFrames * LIVE_HUD_FRAMES_PER_HOUR) / 1000
      : (spec.usdPer1MChars * LIVE_HUD_CHARS_PER_HOUR) / 1_000_000;
  const usdPerSrtFile =
    params.kind === 'ocr' ? 0 : (spec.usdPer1MChars * SRT_MOVIE_CHARS) / 1_000_000;
  const isFree = spec.usdPer1MChars === 0 && spec.usdPer1kFrames === 0;

  // Value score: free engines keep full quality score (+small offline reliability bonus clamped at 100);
  // paid engines scale softly by log cost so high-quality cheap APIs (e.g. Gemini) stay competitive.
  const costPenalty = isFree
    ? 0
    : Math.min(28, Math.round(Math.log10(1 + usdPerHourLiveHud * 40 + usdPerSrtFile * 12) * 18));
  const valueScore = Math.max(0, Math.min(100, Math.round(params.qualityScore - costPenalty)));

  return {
    tier: spec.tier,
    isFree,
    usdPer1MChars: spec.usdPer1MChars,
    usdPer1kFrames: spec.usdPer1kFrames,
    usdPerHourLiveHud: Number(usdPerHourLiveHud.toFixed(4)),
    usdPerSrtFile: Number(usdPerSrtFile.toFixed(4)),
    valueScore,
    freeTierNote: spec.freeTierNote,
  };
}

export function isFreeOrOfflineEngine(
  engineId: string,
  kind: 'ocr' | 'translator',
  category?: string
): boolean {
  const spec = resolveEnginePricingSpec(engineId, kind, category);
  return spec.tier === 'free_offline' || spec.tier === 'free_web';
}

export function formatUsdEstimate(usd: number, freeLabel = '$0'): string {
  if (!Number.isFinite(usd) || usd <= 0) return freeLabel;
  if (usd < 0.005) return '<$0.01';
  if (usd < 0.1) return `$${usd.toFixed(3)}`;
  if (usd < 10) return `$${usd.toFixed(2)}`;
  return `$${usd.toFixed(1)}`;
}

export type EngineAvailabilityStatus =
  | 'tested'
  | 'needs_api_key'
  | 'blocked_upstream'
  | 'pending_untested';

const NEEDS_KEY_REGEX =
  /\b(api[\s_-]?key|secret[\s_-]?key|access[\s_-]?key|app[\s_-]?id|client[\s_-]?id|unauthorized|401|token|not configured|missing key|brak klucza|brak tokenu|zaloguj|log in)\b/i;

export function classifyEngineAvailabilityStatus(engine: {
  tested: boolean;
  failedOnUserPc?: boolean;
  pendingReason?: string | null;
  category?: string;
}): EngineAvailabilityStatus {
  if (engine.tested) return 'tested';
  const reason = engine.pendingReason || '';
  if (isBenchmarkConfigError(reason) || NEEDS_KEY_REGEX.test(reason)) {
    return 'needs_api_key';
  }

  const errorInfo = classifyBenchmarkError(reason, Boolean(engine.failedOnUserPc));
  if (errorInfo.category === 'missing_config') return 'needs_api_key';
  if (
    errorInfo.category === 'cloudflare_captcha' ||
    errorInfo.category === 'rate_limit' ||
    errorInfo.category === 'script_bug' ||
    errorInfo.category === 'runtime_error'
  ) {
    return 'blocked_upstream';
  }
  if (engine.failedOnUserPc && reason.trim().length > 0) {
    return 'blocked_upstream';
  }
  if (engine.category === 'api_key') {
    return 'needs_api_key';
  }
  return 'pending_untested';
}

export interface EngineAvailabilitySummary {
  ocrTested: number;
  ocrNeedsKey: number;
  ocrBlocked: number;
  ocrUntested: number;
  trTested: number;
  trNeedsKey: number;
  trBlocked: number;
  trUntested: number;
  totalNeedsKey: number;
  totalBlocked: number;
  totalPending: number;
}

type AvailabilityInputEngine = Pick<
  OcrEngineBenchmarkProfile | TranslatorEngineBenchmarkProfile,
  'tested' | 'failedOnUserPc' | 'pendingReason' | 'category'
>;

export function summarizeEngineAvailability(
  ocrEngines: readonly AvailabilityInputEngine[],
  translatorEngines: readonly AvailabilityInputEngine[]
): EngineAvailabilitySummary {
  const summary: EngineAvailabilitySummary = {
    ocrTested: 0,
    ocrNeedsKey: 0,
    ocrBlocked: 0,
    ocrUntested: 0,
    trTested: 0,
    trNeedsKey: 0,
    trBlocked: 0,
    trUntested: 0,
    totalNeedsKey: 0,
    totalBlocked: 0,
    totalPending: 0,
  };

  for (const e of ocrEngines) {
    const st = classifyEngineAvailabilityStatus(e);
    if (st === 'tested') summary.ocrTested++;
    else if (st === 'needs_api_key') summary.ocrNeedsKey++;
    else if (st === 'blocked_upstream') summary.ocrBlocked++;
    else summary.ocrUntested++;
  }
  for (const e of translatorEngines) {
    const st = classifyEngineAvailabilityStatus(e);
    if (st === 'tested') summary.trTested++;
    else if (st === 'needs_api_key') summary.trNeedsKey++;
    else if (st === 'blocked_upstream') summary.trBlocked++;
    else summary.trUntested++;
  }
  summary.totalNeedsKey = summary.ocrNeedsKey + summary.trNeedsKey;
  summary.totalBlocked = summary.ocrBlocked + summary.trBlocked;
  summary.totalPending = summary.ocrUntested + summary.trUntested;
  return summary;
}

export type BenchmarkRepeatMode = 1 | 3;

export interface MultiRunStats {
  runs: number;
  median: number;
  p25: number;
  p75: number;
  iqr: number;
  min: number;
  max: number;
  cvPct: number;
  stabilityTier: 'rock_solid' | 'steady' | 'noisy';
}

function percentileSorted(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function computeMultiRunStats(samples: readonly number[]): MultiRunStats {
  const clean = samples
    .filter((n) => Number.isFinite(n) && n >= 0)
    .sort((a, b) => a - b);
  if (clean.length === 0) {
    return {
      runs: 0,
      median: 0,
      p25: 0,
      p75: 0,
      iqr: 0,
      min: 0,
      max: 0,
      cvPct: 0,
      stabilityTier: 'rock_solid',
    };
  }
  const median = Math.round(percentileSorted(clean, 0.5));
  const p25 = Math.round(percentileSorted(clean, 0.25));
  const p75 = Math.round(percentileSorted(clean, 0.75));
  const iqr = Math.max(0, p75 - p25);
  const mean = clean.reduce((a, b) => a + b, 0) / clean.length;
  const variance =
    clean.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / clean.length;
  const stdDev = Math.sqrt(variance);
  const cvPct = mean > 0 ? Math.round((stdDev / mean) * 100) : 0;
  const stabilityTier: MultiRunStats['stabilityTier'] =
    cvPct <= 15 ? 'rock_solid' : cvPct <= 35 ? 'steady' : 'noisy';

  return {
    runs: clean.length,
    median,
    p25,
    p75,
    iqr,
    min: Math.round(clean[0]),
    max: Math.round(clean[clean.length - 1]),
    cvPct,
    stabilityTier,
  };
}

export interface MeasurementFreshness {
  ageDays: number | null;
  status: 'fresh' | 'aging' | 'stale' | 'unknown';
}

export function computeMeasurementFreshness(
  testedAtIso: string | undefined | null,
  nowMs: number = Date.now()
): MeasurementFreshness {
  if (!testedAtIso) {
    return { ageDays: null, status: 'unknown' };
  }
  const parsed = Date.parse(testedAtIso);
  if (!Number.isFinite(parsed)) {
    return { ageDays: null, status: 'unknown' };
  }
  const ageDays = Math.max(0, Math.floor((nowMs - parsed) / 86_400_000));
  if (ageDays <= 14) return { ageDays, status: 'fresh' };
  if (ageDays <= 30) return { ageDays, status: 'aging' };
  return { ageDays, status: 'stale' };
}

/**
 * Picks 3 diverse high-signal OCR scenes for a ~10-15s Quick Smoke Benchmark of the active pair.
 */
export function selectQuickSmokeOcrScenes(
  scenes: readonly VisualBenchmarkScene[],
  limit = 3
): VisualBenchmarkScene[] {
  const nonEmpty = scenes.filter((s) => !s.isEmptyFrame && s.blocks.length > 0);
  if (nonEmpty.length <= limit) return [...nonEmpty];

  const picked: VisualBenchmarkScene[] = [];
  const pushUnique = (sc: VisualBenchmarkScene | undefined) => {
    if (sc && !picked.some((p) => p.id === sc.id)) picked.push(sc);
  };

  // 1. Primary RPG/HUD synthetic scene (first scene)
  pushUnique(nonEmpty[0]);
  // 2. Dark UI / dense cards or shadow scene
  pushUnique(
    nonEmpty.find((s) => s.backgroundKind === 'dark_ui_cards' && s.id !== picked[0]?.id) ||
      nonEmpty.find((s) => s.blocks.some((b) => b.hasDropShadow) && s.id !== picked[0]?.id)
  );
  // 3. Real-world PNG or CJK scene
  pushUnique(
    nonEmpty.find((s) => s.sceneOrigin === 'real_world') ||
      nonEmpty.find((s) => s.blocks.some((b) => b.lang === 'ja' || b.lang === 'zh'))
  );

  for (const sc of nonEmpty) {
    if (picked.length >= limit) break;
    pushUnique(sc);
  }
  return picked.slice(0, limit);
}

/**
 * Picks 4 diverse translator samples (HUD concise, placeholders/ASS, dialogue, CJK/EN)
 * for a fast Active-Pair Smoke Benchmark.
 */
export function selectQuickSmokeTranslatorSamples(
  samples: readonly TranslationBenchmarkSample[],
  limit = 4
): TranslationBenchmarkSample[] {
  if (samples.length <= limit) return [...samples];
  const picked: TranslationBenchmarkSample[] = [];
  const pushUnique = (s: TranslationBenchmarkSample | undefined) => {
    if (s && !picked.some((p) => p.id === s.id)) picked.push(s);
  };

  pushUnique(samples.find((s) => s.domain === 'inplace_game_hud'));
  pushUnique(samples.find((s) => s.requiredTerms && s.requiredTerms.length > 0));
  pushUnique(samples.find((s) => s.sourceLang === 'ja' || s.sourceLang === 'zh'));
  pushUnique(samples.find((s) => s.domain === 'subtitles_srt_ass' || s.domain === 'manga_ja'));

  for (const s of samples) {
    if (picked.length >= limit) break;
    pushUnique(s);
  }
  return picked.slice(0, limit);
}
