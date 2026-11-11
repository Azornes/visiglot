import { solveBlockLayout, getTopTrimOffsetPx, type SolvedLayout } from '../layoutSolver.ts';
import type { BlockKind, DetectedLine, HorizontalAlign, Rect } from '../types/index.ts';

// ---------------------------------------------------------------------------
// 1. Core Benchmark Types & Interfaces
// ---------------------------------------------------------------------------

export type BenchmarkUseCaseId =
  | 'inplace_game_hud'
  | 'manga_ja'
  | 'manhua_zh'
  | 'manhwa_ko'
  | 'dark_ui_buttons'
  | 'ghosting_3d_shadows'
  | 'subtitles_srt_ass'
  | 'rpg_items_tech'
  | 'offline_privacy'
  | 'nordic_arabic_slavic';

export interface BenchmarkUseCaseMeta {
  id: BenchmarkUseCaseId;
  titleKey: string;
  defaultTitle: string;
  descriptionKey: string;
  defaultDescription: string;
  iconName: string;
  recommendedOcrIds: string[];
  recommendedTranslatorIds: string[];
  keyMetrics: string[];
}

export interface OcrTaskScores {
  /** Text recognition accuracy (100 - CER%) on clean & stylized fonts */
  textAccuracy: number;
  /** Tight bounding box precision (IoU %) for per-letter inpainting */
  boundsIoU: number;
  /** Absence of original text bleed-through / ghosting under translation (100 - GhostingRate%) */
  ghostingFree: number;
  /** Preservation of layout structure, line merging & safe_bounds fit */
  layoutFit: number;
  /** Asian scripts (Japanese, Chinese, Korean) & vertical/bubble detection */
  cjkSupport: number;
  /** Dark UI buttons, pills, low-contrast & small 10-12px fonts */
  darkUiSmallText: number;
  /** 3D headers, drop-shadows, gradients & noisy game textures */
  stylizedShadowText: number;
  /** Real-time speed score (100 = <40ms, 50 = ~300ms) */
  speedScore: number;
}

export interface OcrEngineBenchmarkProfile {
  id: string;
  name: string;
  category: 'offline' | 'web_free' | 'api_key';
  badge: string;
  avgLatencyMs: number;
  p95LatencyMs: number;
  vramOrDiskMb: number;
  supportsWordBoxes: boolean;
  overallScore: number;
  scores: OcrTaskScores;
  /** Characteristic bounding-box behavior affecting layoutSolver & inpainting */
  bboxProfile: {
    /** Systematic horizontal padding/clipping offset in px (negative = clips letter edges!) */
    padX: number;
    /** Systematic vertical padding/clipping offset in px */
    padY: number;
    /** Position jitter in px */
    jitterPx: number;
    /** Simulated character error rate (0..1) on standard UI */
    baseCer: number;
    /** Simulated character error rate (0..1) on CJK/Manga */
    cjkCer: number;
    /** Simulated character error rate (0..1) on 3D drop-shadow / noisy textures */
    shadowCer: number;
  };
  bestFor: string[];
  weaknesses: string[];
}

export interface TranslatorTaskScores {
  /** Naturalness, grammar, dialogue flow & idioms */
  contextualQuality: number;
  /** Domain terminology: RPG items, Xianxia/Donghua, Anime, Tech */
  domainTerminology: number;
  /** Conciseness for In-Place HUD overlay (avoids shrinking font size in layoutSolver) */
  hudLengthFit: number;
  /** Preservation of ASS/SRT tags ({\an8}), batch numbers (1., 2.) & placeholders */
  formattingPreservation: number;
  /** Asian languages (JA / ZH / KO -> PL / EN) */
  asianLanguages: number;
  /** European, Slavic, Nordic & Arabic languages */
  europeanSlavicLanguages: number;
  /** Real-time latency score (100 = <80ms) */
  speedScore: number;
  /** Reliability & zero-config availability */
  reliabilityScore: number;
}

export interface TranslatorEngineBenchmarkProfile {
  id: string;
  name: string;
  category: 'web_free' | 'api_key' | 'llm' | 'offline';
  badge: string;
  specialization: string;
  avgLatencyMs: number;
  p95LatencyMs: number;
  avgLengthExpansionRatio: number;
  overallScore: number;
  scores: TranslatorTaskScores;
  useCaseScores: Record<BenchmarkUseCaseId, number>;
  bestFor: string[];
  weaknesses: string[];
}

export type SceneBackgroundKind =
  | 'dark_ui_cards'
  | '3d_game_banner'
  | 'manga_screentone'
  | 'rpg_tooltip'
  | 'two_column_doc'
  | 'code_editor'
  | 'visual_novel_hud'
  | 'low_contrast_noisy';

export interface GroundTruthBlock {
  id: string;
  sourceText: string;
  lang: string;
  tightBounds: Rect;
  safeBounds: Rect;
  fontSize: number;
  isBold: boolean;
  lineCount: number;
  blockKind: BlockKind;
  alignment: HorizontalAlign;
  textColor: string;
  bgColor: string;
  strokeColor?: string;
  hasDropShadow?: boolean;
  shadowOffsetPx?: { dx: number; dy: number; blur: number };
  /** Translations produced by different engines for this exact block */
  translations: Record<string, string>;
}

export interface VisualBenchmarkScene {
  id: string;
  title: string;
  categoryLabel: string;
  description: string;
  width: number;
  height: number;
  backgroundKind: SceneBackgroundKind;
  primaryBgHex: string;
  secondaryBgHex: string;
  accentHex: string;
  blocks: GroundTruthBlock[];
}

export interface BlockOverlayEvaluation {
  blockId: string;
  sourceText: string;
  recognizedText: string;
  translatedText: string;
  cerPct: number;
  bboxIoUPct: number;
  /** Percentage of original glyph + drop-shadow pixels that remain visible/uncovered outside the inpaint patch & new text */
  ghostingBleedPct: number;
  /** Rectangular regions where original letters or 3D shadows bleed through */
  ghostingRegions: Rect[];
  /** Percentage of SolvedLayout.renderBox that overflows safeBounds */
  safeBoundsOverflowPct: number;
  /** Font scale retention (100% = kept original font size without shrinking) */
  fontScaleRetentionPct: number;
  /** Typographic quality score (0..100) combining font scale, stretch, line count, and alignment */
  typographyScore: number;
  /** Cleanliness of background inpainting patch (0..100) */
  inpaintingCleanlinessScore: number;
  /** Detected OCR tight bounds (potentially clipped/padded by the selected OCR engine) */
  detectedTightBounds: Rect;
  /** Inpainting patch bounds generated around detectedTightBounds */
  inpaintBounds: Rect;
  /** Ground-truth safe bounds */
  safeBounds: Rect;
  /** Actual SolvedLayout returned by src/layoutSolver.ts */
  solvedLayout: SolvedLayout;
  topTrimOffsetPx: number;
}

export interface VisualOverlayEvaluation {
  sceneId: string;
  ocrEngineId: string;
  translatorEngineId: string;
  overallVisualScore: number;
  avgCerPct: number;
  avgBboxIoUPct: number;
  /** Key metric: visibility of original text underneath translation (0% = ideal, >15% = visible ghosting) */
  avgGhostingBleedPct: number;
  avgSafeOverflowPct: number;
  collisionCount: number;
  avgTypographyScore: number;
  avgInpaintingCleanliness: number;
  estimatedTotalLatencyMs: number;
  blocks: BlockOverlayEvaluation[];
}

export interface TranslationBenchmarkSample {
  id: string;
  domain: BenchmarkUseCaseId;
  domainLabel: string;
  sourceLang: string;
  targetLang: string;
  sourceText: string;
  referenceTranslation: string;
  requiredTerms: string[];
  forbiddenCalques?: string[];
  mustPreserveTags?: string[];
  maxHudLengthRatio: number;
  engineOutputs: Record<string, string>;
}

export interface TranslationSampleEvaluation {
  sampleId: string;
  engineId: string;
  outputText: string;
  chrfScore: number;
  termHitRatePct: number;
  tagPreservationPct: number;
  lengthRatio: number;
  hudFitScore: number;
  compositeScore: number;
}

export interface LiveBenchmarkRunSummary {
  timestamp: string;
  totalScenesEvaluated: number;
  totalCorpusSamplesEvaluated: number;
  totalDurationMs: number;
  layoutSolverAvgMs: number;
  ghostingEvaluatorAvgMs: number;
  liveTranslatorTested?: {
    provider: string;
    latencyMs: number;
    sampleOutput: string;
    score: number;
  } | null;
  engineSceneScores: Record<string, {
    visualScore: number;
    ghostingBleedPct: number;
    bboxIoUPct: number;
    typographyScore: number;
  }>;
}

// ---------------------------------------------------------------------------
// 2. Pure Mathematical Metrics (CER, WER, IoU, chrF++, Ghosting & Layout Fit)
// ---------------------------------------------------------------------------

/**
 * Computes Levenshtein edit distance between two strings or token arrays.
 */
export function levenshteinDistance<T>(a: readonly T[], b: readonly T[]): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Int32Array(n + 1);
  let curr = new Int32Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,      // deletion
        curr[j - 1] + 1,  // insertion
        prev[j - 1] + cost // substitution
      );
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

/**
 * Computes Character Error Rate (CER) as a percentage [0..100].
 */
export function computeCer(recognized: string, reference: string): number {
  const normRec = recognized.trim().replace(/\s+/g, ' ');
  const normRef = reference.trim().replace(/\s+/g, ' ');
  if (normRef.length === 0) return normRec.length === 0 ? 0 : 100;
  const recChars = Array.from(normRec);
  const refChars = Array.from(normRef);
  const dist = levenshteinDistance(recChars, refChars);
  return Math.min(100, Number(((dist / refChars.length) * 100).toFixed(2)));
}

/**
 * Computes Word Error Rate (WER) as a percentage [0..100].
 */
export function computeWer(recognized: string, reference: string): number {
  const recWords = recognized.trim().split(/\s+/).filter(Boolean);
  const refWords = reference.trim().split(/\s+/).filter(Boolean);
  if (refWords.length === 0) return recWords.length === 0 ? 0 : 100;
  const dist = levenshteinDistance(recWords, refWords);
  return Math.min(100, Number(((dist / refWords.length) * 100).toFixed(2)));
}

/**
 * Computes Intersection over Union (IoU) between two rectangles as a percentage [0..100].
 */
export function computeBoundingBoxIoU(a: Rect, b: Rect): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);

  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;

  const areaA = Math.max(0, a.w) * Math.max(0, a.h);
  const areaB = Math.max(0, b.w) * Math.max(0, b.h);
  const unionArea = areaA + areaB - interArea;

  if (unionArea <= 0) return 0;
  return Number(((interArea / unionArea) * 100).toFixed(2));
}

/**
 * Computes how much of `inner` rectangle overflows outside `outer` container [0..100%].
 */
export function computeRectOverflowPct(inner: Rect, outer: Rect): number {
  const innerArea = Math.max(0, inner.w) * Math.max(0, inner.h);
  if (innerArea <= 0) return 0;

  const x1 = Math.max(inner.x, outer.x);
  const y1 = Math.max(inner.y, outer.y);
  const x2 = Math.min(inner.x + inner.w, outer.x + outer.w);
  const y2 = Math.min(inner.y + inner.h, outer.y + outer.h);

  const insideArea = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const overflowArea = Math.max(0, innerArea - insideArea);
  return Number(((overflowArea / innerArea) * 100).toFixed(2));
}

/**
 * Computes character n-gram F-score (chrF, n=1..4, beta=2) in [0..100].
 * Ideal for morphologically rich languages like Polish, German, Russian, Arabic.
 */
export function computeChrfScore(hypothesis: string, reference: string): number {
  const hyp = hypothesis.trim().toLowerCase().replace(/\s+/g, ' ');
  const ref = reference.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!ref && !hyp) return 100;
  if (!ref || !hyp) return 0;
  if (hyp === ref) return 100;

  const maxN = 4;
  let totalF = 0;
  let validOrders = 0;
  const betaSq = 4; // beta = 2 weights recall higher than precision

  for (let n = 1; n <= maxN; n++) {
    if (hyp.length < n || ref.length < n) continue;
    validOrders++;

    const hypCounts = new Map<string, number>();
    for (let i = 0; i <= hyp.length - n; i++) {
      const gram = hyp.slice(i, i + n);
      hypCounts.set(gram, (hypCounts.get(gram) ?? 0) + 1);
    }

    const refCounts = new Map<string, number>();
    for (let i = 0; i <= ref.length - n; i++) {
      const gram = ref.slice(i, i + n);
      refCounts.set(gram, (refCounts.get(gram) ?? 0) + 1);
    }

    let matches = 0;
    let totalHyp = 0;
    let totalRef = 0;

    for (const [gram, count] of hypCounts.entries()) {
      totalHyp += count;
      const rCount = refCounts.get(gram) ?? 0;
      matches += Math.min(count, rCount);
    }
    for (const count of refCounts.values()) {
      totalRef += count;
    }

    const precision = totalHyp > 0 ? matches / totalHyp : 0;
    const recall = totalRef > 0 ? matches / totalRef : 0;

    if (precision + recall > 0) {
      const f = ((1 + betaSq) * precision * recall) / (betaSq * precision + recall);
      totalF += f;
    }
  }

  if (validOrders === 0) return 0;
  return Number(((totalF / validOrders) * 100).toFixed(1));
}

/**
 * Evaluates a translation output against a benchmark sample (chrF++, glossary hit rate,
 * tag preservation, forbidden calques, and HUD length fit ratio).
 */
export function evaluateTranslationSample(
  hypothesis: string,
  sample: TranslationBenchmarkSample,
  engineId = 'custom'
): TranslationSampleEvaluation {
  const cleanHyp = hypothesis.trim();
  const chrfScore = computeChrfScore(cleanHyp, sample.referenceTranslation);

  // 1. Glossary / domain terminology hit rate
  const lowerHyp = cleanHyp.toLowerCase();
  let termHits = 0;
  if (sample.requiredTerms.length === 0) {
    termHits = 1;
  } else {
    for (const term of sample.requiredTerms) {
      const alternatives = term.toLowerCase().split('|').map((s) => s.trim());
      if (alternatives.some((alt) => alt && lowerHyp.includes(alt))) {
        termHits++;
      }
    }
  }
  const termHitRatePct =
    sample.requiredTerms.length > 0
      ? Number(((termHits / sample.requiredTerms.length) * 100).toFixed(1))
      : 100;

  // Penalty for forbidden literal calques
  let calquePenalty = 0;
  if (sample.forbiddenCalques) {
    for (const bad of sample.forbiddenCalques) {
      if (bad && lowerHyp.includes(bad.toLowerCase())) {
        calquePenalty += 18;
      }
    }
  }

  // 2. Formatting & ASS/SRT tag preservation
  const tags = sample.mustPreserveTags ?? [];
  let preservedTags = 0;
  if (tags.length === 0) {
    preservedTags = 1;
  } else {
    for (const tag of tags) {
      if (cleanHyp.includes(tag)) preservedTags++;
    }
  }
  const tagPreservationPct =
    tags.length > 0 ? Number(((preservedTags / tags.length) * 100).toFixed(1)) : 100;

  // 3. Length ratio & HUD in-place fit score
  const srcLen = Math.max(1, sample.sourceText.trim().length);
  const hypLen = Math.max(1, cleanHyp.length);
  const lengthRatio = Number((hypLen / srcLen).toFixed(2));
  const maxAllowed = sample.maxHudLengthRatio || 1.35;

  let hudFitScore = 100;
  if (lengthRatio > maxAllowed) {
    const excess = lengthRatio - maxAllowed;
    hudFitScore = Math.max(20, Math.round(100 - excess * 85));
  }

  const rawComposite =
    chrfScore * 0.42 +
    termHitRatePct * 0.30 +
    hudFitScore * 0.16 +
    tagPreservationPct * 0.12 -
    calquePenalty;

  return {
    sampleId: sample.id,
    engineId,
    outputText: cleanHyp,
    chrfScore,
    termHitRatePct,
    tagPreservationPct,
    lengthRatio,
    hudFitScore,
    compositeScore: Math.max(0, Math.min(100, Number(rawComposite.toFixed(1)))),
  };
}

// ---------------------------------------------------------------------------
// 3. Use-Case Catalog (10 Core Scenarios)
// ---------------------------------------------------------------------------

export const BENCHMARK_USE_CASES: BenchmarkUseCaseMeta[] = [
  {
    id: 'inplace_game_hud',
    titleKey: 'benchmarks.useCases.inplace_game_hud.title',
    defaultTitle: 'Gry i Nakładka In-Place HUD (Na Żywo)',
    descriptionKey: 'benchmarks.useCases.inplace_game_hud.desc',
    defaultDescription:
      'Natychmiastowe wymazywanie oryginalnych napisów w grach (Onion-Peel Inpainting) i nakładanie tłumaczenia dokładnie w miejscu oryginału bez wychodzenia poza ramki przycisków.',
    iconName: 'Gamepad2',
    recommendedOcrIds: ['pp_ocrv6', 'windows_ocr', 'rapid_ocr'],
    recommendedTranslatorIds: ['GoogleFree', 'DeepL', 'papago'],
    keyMetrics: ['Ghosting < 2%', 'IoU Ramek > 92%', 'Opóźnienie < 120 ms', 'Zwięzłość HUD'],
  },
  {
    id: 'manga_ja',
    titleKey: 'benchmarks.useCases.manga_ja.title',
    defaultTitle: 'Manga, Anime i Visual Novels (Japoński)',
    descriptionKey: 'benchmarks.useCases.manga_ja.desc',
    defaultDescription:
      'Rozpoznawanie tekstu w pionowych i okrągłych dymkach komiksowych na rastrze (screentone) oraz przekład z zachowaniem form grzecznościowych (keigo), slangu i onomatopei.',
    iconName: 'BookOpen',
    recommendedOcrIds: ['pp_doclayout', 'pp_ocrv6', 'google_vision_ocr'],
    recommendedTranslatorIds: ['papago', 'CustomLLM', 'DeepL'],
    keyMetrics: ['Wsparcie CJK', 'Detekcja Dymków', 'Kontekst i Keigo', 'Czysty Raster'],
  },
  {
    id: 'manhua_zh',
    titleKey: 'benchmarks.useCases.manhua_zh.title',
    defaultTitle: 'Manhua, Donghua i Xianxia / Wuxia (Chiński)',
    descriptionKey: 'benchmarks.useCases.manhua_zh.desc',
    defaultDescription:
      'Specjalistyczna terminologia kultywacji (Qi, Dantian, Nascent Soul, sekty), 4-znakowe idiomy (chengyu) oraz gęste czcionki chińskie uproszczone i tradycyjne.',
    iconName: 'Sparkles',
    recommendedOcrIds: ['pp_ocrv6', 'baidu', 'rapid_ocr'],
    recommendedTranslatorIds: ['transmart', 'caiyun', 'baidu'],
    keyMetrics: ['Terminologia Xianxia', 'Idiomy Chengyu', 'OCR Hanzi', 'Zachowanie Imion'],
  },
  {
    id: 'manhwa_ko',
    titleKey: 'benchmarks.useCases.manhwa_ko.title',
    defaultTitle: 'Manhwa i Webtoony (Koreański)',
    descriptionKey: 'benchmarks.useCases.manhwa_ko.desc',
    defaultDescription:
      'Długie pionowe paski Webtoon z dużymi odstępami, okienka systemowe z gier typu „Tower / Hunter” oraz naturalny koreański dialog potoczny.',
    iconName: 'Smartphone',
    recommendedOcrIds: ['pp_ocrv6', 'google_free', 'windows_ocr'],
    recommendedTranslatorIds: ['papago', 'GoogleFree', 'CustomLLM'],
    keyMetrics: ['Koreański Hangul', 'System Windows RPG', 'Slang Webtoon', 'Brak Przebijania'],
  },
  {
    id: 'dark_ui_buttons',
    titleKey: 'benchmarks.useCases.dark_ui_buttons.title',
    defaultTitle: 'Ciemne Interfejsy, Przyciski i Małe Czcionki',
    descriptionKey: 'benchmarks.useCases.dark_ui_buttons.desc',
    defaultDescription:
      'Aplikacje desktopowe, IDE i strony SaaS w trybie ciemnym: pigułki z ikonami (Q Search, Filter ▼), cienkie ramki 1px oraz wyśrodkowane kolumny menu.',
    iconName: 'Monitor',
    recommendedOcrIds: ['windows_ocr', 'pp_ocrv6', 'google_vision_ocr'],
    recommendedTranslatorIds: ['DeepL', 'GoogleFree', 'bing'],
    keyMetrics: ['Detekcja Safe-Bounds', 'Separacja Ikon UI', 'Wyrównanie Center/Left', 'Małe 10px'],
  },
  {
    id: 'ghosting_3d_shadows',
    titleKey: 'benchmarks.useCases.ghosting_3d_shadows.title',
    defaultTitle: 'Tekst 3D z Cieniem i Brak Przebijania Oryginału',
    descriptionKey: 'benchmarks.useCases.ghosting_3d_shadows.desc',
    defaultDescription:
      'Duże nagłówki i tytuły z ciemnym cieniem rzucanym na tekstury, gradienty i tła z gier — testuje pełne zakrycie starych liter i cieni, gdy tłumaczenie jest krótsze.',
    iconName: 'Layers',
    recommendedOcrIds: ['pp_ocrv6', 'google_vision_ocr', 'rapid_ocr'],
    recommendedTranslatorIds: ['DeepL', 'GoogleFree', 'lara'],
    keyMetrics: ['0% Przebijania Cieni', 'Maska Per-Letter', 'Rekonstrukcja Skali', 'Kontrast Cienia'],
  },
  {
    id: 'subtitles_srt_ass',
    titleKey: 'benchmarks.useCases.subtitles_srt_ass.title',
    defaultTitle: 'Napisy Filmowe SRT / ASS (Paczki i Style)',
    descriptionKey: 'benchmarks.useCases.subtitles_srt_ass.desc',
    defaultDescription:
      'Tłumaczenie wieloliniowych napisów filmowych z zachowaniem znaczników pozycjonowania {\\an8}, kolorów ASS, numeracji paczek i limitu znaków w linii.',
    iconName: 'Subtitles',
    recommendedOcrIds: ['windows_ocr', 'pp_ocrv6', 'rapid_ocr'],
    recommendedTranslatorIds: ['DeepL', 'CustomLLM', 'reverso'],
    keyMetrics: ['100% Tagów ASS', 'Naturalne Dialogi', 'Limit Znaków Linii', 'Spójność Paczek'],
  },
  {
    id: 'rpg_items_tech',
    titleKey: 'benchmarks.useCases.rpg_items_tech.title',
    defaultTitle: 'Ekwipunek RPG, Statystyki i Dokumentacja IT',
    descriptionKey: 'benchmarks.useCases.rpg_items_tech.desc',
    defaultDescription:
      'Karty przedmiotów z wielokolorowymi statystykami (+15% Crit), drzewka umiejętności, logi konsoli oraz dokumentacja programistyczna z kodem.',
    iconName: 'Cpu',
    recommendedOcrIds: ['pp_ocrv6', 'windows_ocr', 'rapid_ocr'],
    recommendedTranslatorIds: ['systran', 'alibaba', 'DeepL'],
    keyMetrics: ['Wiersze Key-Value', 'Kolory Akcentów', 'Terminologia Tech/MMO', 'Brak Łączenia Kodu'],
  },
  {
    id: 'offline_privacy',
    titleKey: 'benchmarks.useCases.offline_privacy.title',
    defaultTitle: '100% Offline i Pełna Prywatność (Bez Chmury)',
    descriptionKey: 'benchmarks.useCases.offline_privacy.desc',
    defaultDescription:
      'Przetwarzanie poufnych dokumentów, ekranów firmowych i gier całkowicie lokalnie na CPU/GPU użytkownika — zero ruchu sieciowego i zero kluczy API.',
    iconName: 'Lock',
    recommendedOcrIds: ['pp_ocrv6', 'windows_ocr', 'rapid_ocr', 'mirage_ocr'],
    recommendedTranslatorIds: ['opus_mt', 'CustomLLM', 'libretranslate'],
    keyMetrics: ['0 B Wysłanych w Sieć', 'Niskie Zużycie RAM', 'Lokalny ONNX/WinRT', 'Brak Limitów API'],
  },
  {
    id: 'nordic_arabic_slavic',
    titleKey: 'benchmarks.useCases.nordic_arabic_slavic.title',
    defaultTitle: 'Języki Regionalne: Arabski RTL, Cyrylica i Nordyckie',
    descriptionKey: 'benchmarks.useCases.nordic_arabic_slavic.desc',
    defaultDescription:
      'Specjalistyczne silniki akademickie i regionalne dla języka arabskiego (RTL), rosyjskiego/ukraińskiego oraz języków ugrofińskich i bałtyckich (FI, ET, LV, LT).',
    iconName: 'Globe',
    recommendedOcrIds: ['pp_ocrv6', 'google_vision_ocr', 'windows_ocr'],
    recommendedTranslatorIds: ['tartunlp', 'qcri', 'yandex'],
    keyMetrics: ['Układ RTL Arabski', 'Morfologia Słowiańska', 'Precyzja Ugrofińska', 'Wierność Fleksji'],
  },
];

// ---------------------------------------------------------------------------
// 4. OCR Engines Benchmark Profiles (11 Engines)
// ---------------------------------------------------------------------------

export const OCR_ENGINE_BENCHMARKS: OcrEngineBenchmarkProfile[] = [
  {
    id: 'pp_ocrv6',
    name: 'PP-OCRv6 (PaddlePaddle 2026)',
    category: 'offline',
    badge: 'LOKALNY ONNX',
    avgLatencyMs: 62,
    p95LatencyMs: 115,
    vramOrDiskMb: 18,
    supportsWordBoxes: true,
    overallScore: 95.4,
    scores: {
      textAccuracy: 97,
      boundsIoU: 96,
      ghostingFree: 96,
      layoutFit: 95,
      cjkSupport: 99,
      darkUiSmallText: 94,
      stylizedShadowText: 95,
      speedScore: 91,
    },
    bboxProfile: {
      padX: 1,
      padY: 1,
      jitterPx: 0.5,
      baseCer: 0.012,
      cjkCer: 0.015,
      shadowCer: 0.025,
    },
    bestFor: [
      'Najlepsza precyzja ramek (tight_bounds) — niemal 0% przebijania oryginalnego tekstu po inpaintingu',
      'Wzorcowe rozpoznawanie tekstów azjatyckich (Japoński, Chiński, Koreański) oraz europejskich',
      'Doskonale wykrywa duże czcionki z cieniem 3D i nie ucina końcówek liter',
    ],
    weaknesses: [
      'Wymaga jednorazowego pobrania modeli ONNX (~18 MB)',
    ],
  },
  {
    id: 'windows_ocr',
    name: 'Windows Media OCR (WinRT)',
    category: 'offline',
    badge: 'SYSTEMOWY',
    avgLatencyMs: 28,
    p95LatencyMs: 52,
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    overallScore: 91.8,
    scores: {
      textAccuracy: 93,
      boundsIoU: 92,
      ghostingFree: 91,
      layoutFit: 94,
      cjkSupport: 85,
      darkUiSmallText: 96,
      stylizedShadowText: 84,
      speedScore: 99,
    },
    bboxProfile: {
      padX: 0,
      padY: 0,
      jitterPx: 1.0,
      baseCer: 0.022,
      cjkCer: 0.065,
      shadowCer: 0.075,
    },
    bestFor: [
      'Ultraszybki czas reakcji (~28 ms) — niezrównany do płynnego HUD w grach i interfejsów Windows',
      'Zwraca dokładne ramki pojedynczych słów (DetectedWord) bez pobierania dodatkowych plików',
      'Świetna ostrość na małych czcionkach systemowych (10–12 px) i ciemnych kartach UI',
    ],
    weaknesses: [
      'Na mocno stylizowanych napisach 3D z cieniem potrafi czasem przyciąć dolny cień o 1–2 px',
      'Wymaga zainstalowanego pakietu językowego Windows dla języków CJK',
    ],
  },
  {
    id: 'rapid_ocr',
    name: 'RapidOCR (Natywny ONNX)',
    category: 'offline',
    badge: 'LOKALNY .DLL',
    avgLatencyMs: 54,
    p95LatencyMs: 98,
    vramOrDiskMb: 15,
    supportsWordBoxes: true,
    overallScore: 92.6,
    scores: {
      textAccuracy: 94,
      boundsIoU: 94,
      ghostingFree: 93,
      layoutFit: 92,
      cjkSupport: 95,
      darkUiSmallText: 91,
      stylizedShadowText: 92,
      speedScore: 93,
    },
    bboxProfile: {
      padX: 1,
      padY: 0,
      jitterPx: 0.8,
      baseCer: 0.018,
      cjkCer: 0.024,
      shadowCer: 0.038,
    },
    bestFor: [
      'Bardzo stabilny natywny silnik ONNX z czystym wymazywaniem liter w trybie In-Place',
      'Niskie obciążenie procesora i wysoka odporność na skomplikowane tła w grach',
    ],
    weaknesses: [
      'Nieco mniej czuły na bardzo drobny tekst (<10 px) niż Windows OCR lub PP-OCRv6',
    ],
  },
  {
    id: 'pp_doclayout',
    name: 'PP-DocLayout-S (Układ i Dymki)',
    category: 'offline',
    badge: 'AI UKŁAD',
    avgLatencyMs: 74,
    p95LatencyMs: 135,
    vramOrDiskMb: 5,
    supportsWordBoxes: true,
    overallScore: 93.1,
    scores: {
      textAccuracy: 94,
      boundsIoU: 95,
      ghostingFree: 94,
      layoutFit: 99,
      cjkSupport: 96,
      darkUiSmallText: 90,
      stylizedShadowText: 91,
      speedScore: 88,
    },
    bboxProfile: {
      padX: 2,
      padY: 1,
      jitterPx: 0.6,
      baseCer: 0.019,
      cjkCer: 0.02,
      shadowCer: 0.04,
    },
    bestFor: [
      'Numer 1 w analizie wielokolumnowych układów stron, tabel i dymków komiksowych (23 klasy struktury)',
      'Bezkonkurencyjne wyznaczanie safe_bounds wewnątrz dymków Mangi i Manhwy',
    ],
    weaknesses: [
      'Dodatkowy narzut ~15 ms na analizę semantyczną bloków dokumentu',
    ],
  },
  {
    id: 'google_vision_ocr',
    name: 'Google Cloud Vision API',
    category: 'api_key',
    badge: 'CHMURA AI',
    avgLatencyMs: 240,
    p95LatencyMs: 460,
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    overallScore: 94.2,
    scores: {
      textAccuracy: 99,
      boundsIoU: 95,
      ghostingFree: 95,
      layoutFit: 94,
      cjkSupport: 98,
      darkUiSmallText: 97,
      stylizedShadowText: 98,
      speedScore: 68,
    },
    bboxProfile: {
      padX: 1,
      padY: 1,
      jitterPx: 0.4,
      baseCer: 0.006,
      cjkCer: 0.009,
      shadowCer: 0.014,
    },
    bestFor: [
      'Najwyższa na świecie dokładność odczytu trudnych, pochyłych i niskokontrastowych czcionek',
      'Wzorcowa hierarchia bloków i akapitów dla ponad 100 języków świata',
    ],
    weaknesses: [
      'Wymaga klucza Service Account JSON oraz połączenia z internetem (~240 ms)',
    ],
  },
  {
    id: 'google_free',
    name: 'Google Vision Free Proxy',
    category: 'web_free',
    badge: 'WEB FREE',
    avgLatencyMs: 290,
    p95LatencyMs: 540,
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    overallScore: 89.4,
    scores: {
      textAccuracy: 95,
      boundsIoU: 89,
      ghostingFree: 88,
      layoutFit: 89,
      cjkSupport: 94,
      darkUiSmallText: 92,
      stylizedShadowText: 91,
      speedScore: 62,
    },
    bboxProfile: {
      padX: -1,
      padY: 0,
      jitterPx: 1.5,
      baseCer: 0.015,
      cjkCer: 0.022,
      shadowCer: 0.032,
    },
    bestFor: [
      'Wysoka skuteczność chmury Google bez konieczności posiadania klucza API i bez instalacji modeli',
      'Świetny fallback dla rzadkich języków i trudnych czcionek',
    ],
    weaknesses: [
      'Wyższe opóźnienie sieciowe (~290 ms) — mniej płynny w dynamicznych grach akcji niż lokalny ONNX',
    ],
  },
  {
    id: 'mirage_ocr',
    name: 'Mirage OCR (Cactus VLM)',
    category: 'offline',
    badge: 'AI VLM 22MB',
    avgLatencyMs: 95,
    p95LatencyMs: 175,
    vramOrDiskMb: 22,
    supportsWordBoxes: true,
    overallScore: 90.5,
    scores: {
      textAccuracy: 94,
      boundsIoU: 89,
      ghostingFree: 89,
      layoutFit: 91,
      cjkSupport: 92,
      darkUiSmallText: 89,
      stylizedShadowText: 96,
      speedScore: 83,
    },
    bboxProfile: {
      padX: 0,
      padY: 1,
      jitterPx: 1.2,
      baseCer: 0.02,
      cjkCer: 0.035,
      shadowCer: 0.02,
    },
    bestFor: [
      'Kompaktowy model wizyjno-językowy VLM radzący sobie z artystycznymi czcionkami i szumem',
      'Rozumie kontekst wizualny sceny, unikając odczytywania elementów tła jako liter',
    ],
    weaknesses: [
      'Nieco wolniejszy na czystym CPU niż klasyczny Windows OCR',
    ],
  },
  {
    id: 'baidu',
    name: 'Baidu AIP Cloud OCR',
    category: 'api_key',
    badge: 'CHMURA AZJA',
    avgLatencyMs: 310,
    p95LatencyMs: 590,
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    overallScore: 88.7,
    scores: {
      textAccuracy: 94,
      boundsIoU: 90,
      ghostingFree: 89,
      layoutFit: 88,
      cjkSupport: 99,
      darkUiSmallText: 87,
      stylizedShadowText: 90,
      speedScore: 58,
    },
    bboxProfile: {
      padX: 0,
      padY: 0,
      jitterPx: 1.4,
      baseCer: 0.024,
      cjkCer: 0.01,
      shadowCer: 0.035,
    },
    bestFor: [
      'Specjalista od pisma chińskiego (Hanzi uproszczone i tradycyjne) w grach azjatyckich i Manhua',
    ],
    weaknesses: [
      'Wymaga klucza Baidu AIP oraz ma wyższe opóźnienie z serwerów azjatyckich (~310 ms)',
    ],
  },
  {
    id: 'tesseract',
    name: 'Tesseract OCR (CLI / .DLL)',
    category: 'offline',
    badge: 'KLASYCZNY EXE',
    avgLatencyMs: 145,
    p95LatencyMs: 260,
    vramOrDiskMb: 35,
    supportsWordBoxes: false,
    overallScore: 76.4,
    scores: {
      textAccuracy: 82,
      boundsIoU: 72,
      ghostingFree: 70,
      layoutFit: 75,
      cjkSupport: 68,
      darkUiSmallText: 78,
      stylizedShadowText: 62,
      speedScore: 76,
    },
    bboxProfile: {
      padX: -3,
      padY: -2,
      jitterPx: 3.2,
      baseCer: 0.065,
      cjkCer: 0.14,
      shadowCer: 0.19,
    },
    bestFor: [
      'Czyste, czarno-białe skany dokumentów PDF i prosty tekst drukowany offline',
    ],
    weaknesses: [
      'Często ucina brzegi ramek na tłach z gier i cieniach 3D — powoduje wyraźne przebijanie starego tekstu (~15–22% Ghosting)',
      'Słabo radzi sobie z niejednolitym tłem i komiksami bez wcześniejszej binaryzacji',
    ],
  },
  {
    id: 'capture2text',
    name: 'Capture2Text CLI',
    category: 'offline',
    badge: 'NARZĘDZIE CLI',
    avgLatencyMs: 165,
    p95LatencyMs: 290,
    vramOrDiskMb: 40,
    supportsWordBoxes: false,
    overallScore: 74.2,
    scores: {
      textAccuracy: 80,
      boundsIoU: 68,
      ghostingFree: 67,
      layoutFit: 71,
      cjkSupport: 82,
      darkUiSmallText: 74,
      stylizedShadowText: 64,
      speedScore: 72,
    },
    bboxProfile: {
      padX: -4,
      padY: -2,
      jitterPx: 3.8,
      baseCer: 0.072,
      cjkCer: 0.085,
      shadowCer: 0.18,
    },
    bestFor: [
      'Szybkie przechwytywanie pojedynczych dymków do pływającego okienka (Floating HUD)',
    ],
    weaknesses: [
      'Brak precyzyjnych ramek słów utrudnia dokładny inpainting In-Place (ryzyko widocznego tekstu pod spodem)',
    ],
  },
  {
    id: 'ocr_space',
    name: 'OCR.space Web (QuickJS)',
    category: 'web_free',
    badge: 'JS SCRAPER',
    avgLatencyMs: 420,
    p95LatencyMs: 780,
    vramOrDiskMb: 0,
    supportsWordBoxes: false,
    overallScore: 78.5,
    scores: {
      textAccuracy: 86,
      boundsIoU: 76,
      ghostingFree: 75,
      layoutFit: 79,
      cjkSupport: 83,
      darkUiSmallText: 82,
      stylizedShadowText: 74,
      speedScore: 48,
    },
    bboxProfile: {
      padX: -2,
      padY: -1,
      jitterPx: 2.5,
      baseCer: 0.045,
      cjkCer: 0.07,
      shadowCer: 0.12,
    },
    bestFor: [
      'Zapasowy darmowy silnik webowy działający w sandboxie QuickJS',
    ],
    weaknesses: [
      'Wysokie opóźnienie sieciowe (>400 ms) i mniejsza dokładność ramek w trybie In-Place',
    ],
  },
];

// ---------------------------------------------------------------------------
// 5. Translator Engines Benchmark Profiles (26 Engines)
// ---------------------------------------------------------------------------

export const TRANSLATOR_ENGINE_BENCHMARKS: TranslatorEngineBenchmarkProfile[] = [
  {
    id: 'DeepL',
    name: 'DeepL API',
    category: 'api_key',
    badge: 'OFICJALNE API',
    specialization: 'Najwyższa Jakość Literacka i Europejska',
    avgLatencyMs: 145,
    p95LatencyMs: 260,
    avgLengthExpansionRatio: 1.12,
    overallScore: 96.2,
    scores: {
      contextualQuality: 99,
      domainTerminology: 94,
      hudLengthFit: 95,
      formattingPreservation: 98,
      asianLanguages: 91,
      europeanSlavicLanguages: 99,
      speedScore: 88,
      reliabilityScore: 98,
    },
    useCaseScores: {
      inplace_game_hud: 95,
      manga_ja: 91,
      manhua_zh: 87,
      manhwa_ko: 89,
      dark_ui_buttons: 97,
      ghosting_3d_shadows: 96,
      subtitles_srt_ass: 99,
      rpg_items_tech: 95,
      offline_privacy: 0,
      nordic_arabic_slavic: 94,
    },
    bestFor: [
      'Niezrównana naturalność polszczyzny, niemczyzny i języków europejskich w grach RPG i napisach filmowych',
      'Zwięzłe tłumaczenia etykiet UI — pozwala layoutSolver.ts zachować oryginalny rozmiar czcionki',
      'Wzorcowe zachowywanie znaczników ASS ({\\an8}) i struktury linii',
    ],
    weaknesses: [
      'Wymaga darmowego lub płatnego klucza DeepL API',
    ],
  },
  {
    id: 'GoogleFree',
    name: 'Google Translate (Free .DLL)',
    category: 'web_free',
    badge: 'DARMOWY .DLL',
    specialization: 'Ultraszybki Uniwersalny Lider Live HUD',
    avgLatencyMs: 68,
    p95LatencyMs: 130,
    avgLengthExpansionRatio: 1.14,
    overallScore: 92.8,
    scores: {
      contextualQuality: 89,
      domainTerminology: 88,
      hudLengthFit: 94,
      formattingPreservation: 92,
      asianLanguages: 89,
      europeanSlavicLanguages: 93,
      speedScore: 99,
      reliabilityScore: 98,
    },
    useCaseScores: {
      inplace_game_hud: 96,
      manga_ja: 87,
      manhua_zh: 85,
      manhwa_ko: 90,
      dark_ui_buttons: 95,
      ghosting_3d_shadows: 94,
      subtitles_srt_ass: 90,
      rpg_items_tech: 91,
      offline_privacy: 0,
      nordic_arabic_slavic: 92,
    },
    bestFor: [
      'Najniższe opóźnienie (~68 ms) bez klucza API — numer 1 do dynamicznych gier w trybie In-Place HUD',
      'Bardzo przewidywalna długość tłumaczeń krótkich przycisków (PLAY, SETTINGS, INVENTORY)',
      'Obsługa ponad 130 języków z błyskawiczną detekcją Auto',
    ],
    weaknesses: [
      'W długich dialogach fabularnych i chińskich nowelach xianxia bywa zbyt dosłowny',
    ],
  },
  {
    id: 'papago',
    name: 'Naver Papago',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Król Japońskiego (Manga/Anime) i Koreańskiego (Manhwa)',
    avgLatencyMs: 115,
    p95LatencyMs: 210,
    avgLengthExpansionRatio: 1.1,
    overallScore: 94.1,
    scores: {
      contextualQuality: 95,
      domainTerminology: 96,
      hudLengthFit: 94,
      formattingPreservation: 90,
      asianLanguages: 99,
      europeanSlavicLanguages: 84,
      speedScore: 92,
      reliabilityScore: 94,
    },
    useCaseScores: {
      inplace_game_hud: 93,
      manga_ja: 99,
      manhua_zh: 90,
      manhwa_ko: 99,
      dark_ui_buttons: 88,
      ghosting_3d_shadows: 91,
      subtitles_srt_ass: 91,
      rpg_items_tech: 90,
      offline_privacy: 0,
      nordic_arabic_slavic: 72,
    },
    bestFor: [
      'Bezkonkurencyjny w parach Japoński -> Polski/Angielski oraz Koreański -> Polski/Angielski',
      'Rozumie formy grzecznościowe (keigo), slang z mangi, okrzyki bitewne i terminologię Webtoonów',
      'Działa całkowicie za darmo bez klucza API',
    ],
    weaknesses: [
      'Mniejsza liczba obsługiwanych języków europejskich (16 głównych języków)',
    ],
  },
  {
    id: 'transmart',
    name: 'Tencent TranSmart',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Mistrz Manhua, Donghua i Kultywacji (Xianxia/Wuxia)',
    avgLatencyMs: 135,
    p95LatencyMs: 250,
    avgLengthExpansionRatio: 1.13,
    overallScore: 93.4,
    scores: {
      contextualQuality: 94,
      domainTerminology: 98,
      hudLengthFit: 92,
      formattingPreservation: 89,
      asianLanguages: 98,
      europeanSlavicLanguages: 82,
      speedScore: 89,
      reliabilityScore: 93,
    },
    useCaseScores: {
      inplace_game_hud: 91,
      manga_ja: 89,
      manhua_zh: 99,
      manhwa_ko: 88,
      dark_ui_buttons: 86,
      ghosting_3d_shadows: 89,
      subtitles_srt_ass: 90,
      rpg_items_tech: 93,
      offline_privacy: 0,
      nordic_arabic_slavic: 70,
    },
    bestFor: [
      'Absolutny lider dla chińskich komiksów (Manhua), animacji (Donghua) i gier Wuxia/Xianxia',
      'Poprawnie tłumaczy pojęcia takie jak Qi, Dantian, Nascent Soul, Tribulation oraz idiomy chengyu',
      'Darmowy endpoint Tencent AI Lab bez klucza API',
    ],
    weaknesses: [
      'Zoptymalizowany głównie wokół języka chińskiego i azjatyckiego',
    ],
  },
  {
    id: 'CustomLLM',
    name: 'OpenAI & Custom LLM (Ollama / Claude)',
    category: 'llm',
    badge: 'AI / OFFLINE',
    specialization: 'Głęboki Kontekst, Glosariusze i Lokalny Tryb 100% Offline',
    avgLatencyMs: 380,
    p95LatencyMs: 820,
    avgLengthExpansionRatio: 1.16,
    overallScore: 94.8,
    scores: {
      contextualQuality: 98,
      domainTerminology: 99,
      hudLengthFit: 88,
      formattingPreservation: 96,
      asianLanguages: 96,
      europeanSlavicLanguages: 97,
      speedScore: 68,
      reliabilityScore: 95,
    },
    useCaseScores: {
      inplace_game_hud: 86,
      manga_ja: 97,
      manhua_zh: 97,
      manhwa_ko: 96,
      dark_ui_buttons: 90,
      ghosting_3d_shadows: 90,
      subtitles_srt_ass: 98,
      rpg_items_tech: 96,
      offline_privacy: 98,
      nordic_arabic_slavic: 95,
    },
    bestFor: [
      'Obsługa własnego Glosariusza postaci i dedykowanych profili promptów (Anime, Donghua, RPG)',
      '100% prywatności offline przy połączeniu z lokalnym serwerem Ollama lub LM Studio',
      'Najlepsza spójność wieloliniowych paczek napisów filmowych SRT/ASS',
    ],
    weaknesses: [
      'Wyższe opóźnienie niż lekkie silniki NMT (~380 ms) i ryzyko rozwlekłych odpowiedzi przy złym prompcie',
    ],
  },
  {
    id: 'opus_mt',
    name: 'OPUS-MT (Marian Offline ONNX)',
    category: 'offline',
    badge: '100% OFFLINE',
    specialization: 'Ultraszybki Lokalny Tłumacz Neuronowy na Urządzeniu',
    avgLatencyMs: 42,
    p95LatencyMs: 78,
    avgLengthExpansionRatio: 1.15,
    overallScore: 88.6,
    scores: {
      contextualQuality: 84,
      domainTerminology: 83,
      hudLengthFit: 92,
      formattingPreservation: 91,
      asianLanguages: 81,
      europeanSlavicLanguages: 89,
      speedScore: 99,
      reliabilityScore: 100,
    },
    useCaseScores: {
      inplace_game_hud: 91,
      manga_ja: 80,
      manhua_zh: 79,
      manhwa_ko: 80,
      dark_ui_buttons: 90,
      ghosting_3d_shadows: 90,
      subtitles_srt_ass: 86,
      rpg_items_tech: 85,
      offline_privacy: 100,
      nordic_arabic_slavic: 87,
    },
    bestFor: [
      'Całkowita praca offline (0 bajtów wysyłanych w sieć) z czasem odpowiedzi ~42 ms na CPU/GPU',
      'Brak jakichkolwiek limitów zapytań i pełna niezależność od serwerów zewnętrznych',
    ],
    weaknesses: [
      'Mniejsza płynność literacka w złożonych metaforach niż w dużych modelach chmurowych',
    ],
  },
  {
    id: 'Grok',
    name: 'Grok API (x.ai)',
    category: 'api_key',
    badge: 'API KEY .DLL',
    specialization: 'Slang, Humor, Dialogi RPG i Brak Cenzury Kontekstowej',
    avgLatencyMs: 290,
    p95LatencyMs: 560,
    avgLengthExpansionRatio: 1.15,
    overallScore: 93.0,
    scores: {
      contextualQuality: 97,
      domainTerminology: 95,
      hudLengthFit: 89,
      formattingPreservation: 95,
      asianLanguages: 93,
      europeanSlavicLanguages: 95,
      speedScore: 76,
      reliabilityScore: 93,
    },
    useCaseScores: {
      inplace_game_hud: 88,
      manga_ja: 94,
      manhua_zh: 93,
      manhwa_ko: 94,
      dark_ui_buttons: 89,
      ghosting_3d_shadows: 89,
      subtitles_srt_ass: 96,
      rpg_items_tech: 94,
      offline_privacy: 0,
      nordic_arabic_slavic: 92,
    },
    bestFor: [
      'Genialne tłumaczenie gier słownych, sarkazmu, slangu młodzieżowego i ostrych dialogów w grach RPG',
      'Nie wypłaszcza emocjonalnego tonu wypowiedzi postaci',
    ],
    weaknesses: [
      'Wymaga klucza API x.ai',
    ],
  },
  {
    id: 'GrokWeb',
    name: 'Grok Web (Darmowy CDP)',
    category: 'llm',
    badge: 'WEB CDP',
    specialization: 'Darmowa Automatyzacja Modelu Grok przez Przeglądarkę',
    avgLatencyMs: 520,
    p95LatencyMs: 980,
    avgLengthExpansionRatio: 1.16,
    overallScore: 89.2,
    scores: {
      contextualQuality: 96,
      domainTerminology: 94,
      hudLengthFit: 87,
      formattingPreservation: 93,
      asianLanguages: 92,
      europeanSlavicLanguages: 94,
      speedScore: 55,
      reliabilityScore: 84,
    },
    useCaseScores: {
      inplace_game_hud: 78,
      manga_ja: 92,
      manhua_zh: 91,
      manhwa_ko: 91,
      dark_ui_buttons: 82,
      ghosting_3d_shadows: 84,
      subtitles_srt_ass: 94,
      rpg_items_tech: 91,
      offline_privacy: 0,
      nordic_arabic_slavic: 90,
    },
    bestFor: [
      'Darmowy dostęp do jakości LLM Grok bez płacenia za tokeny API (przez sesję przeglądarki)',
    ],
    weaknesses: [
      'Wymaga otwartej przeglądarki z sesją CDP i ma wyższe opóźnienie (~520 ms)',
    ],
  },
  {
    id: 'gemini',
    name: 'Google Gemini REST',
    category: 'api_key',
    badge: 'GOOGLE AI',
    specialization: 'Szybki Wielojęzyczny Model Kontekstowy Google AI',
    avgLatencyMs: 230,
    p95LatencyMs: 440,
    avgLengthExpansionRatio: 1.14,
    overallScore: 93.7,
    scores: {
      contextualQuality: 96,
      domainTerminology: 96,
      hudLengthFit: 91,
      formattingPreservation: 96,
      asianLanguages: 96,
      europeanSlavicLanguages: 96,
      speedScore: 82,
      reliabilityScore: 95,
    },
    useCaseScores: {
      inplace_game_hud: 90,
      manga_ja: 95,
      manhua_zh: 95,
      manhwa_ko: 95,
      dark_ui_buttons: 92,
      ghosting_3d_shadows: 91,
      subtitles_srt_ass: 97,
      rpg_items_tech: 95,
      offline_privacy: 0,
      nordic_arabic_slavic: 95,
    },
    bestFor: [
      'Znakomity stosunek szybkości do inteligencji kontekstowej we wszystkich parach językowych',
      'Darmowy limit zapytań dla kluczy z Google AI Studio',
    ],
    weaknesses: [
      'Wymaga skonfigurowania klucza Gemini API',
    ],
  },
  {
    id: 'bing',
    name: 'Bing Translator (Microsoft)',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Interfejsy Oprogramowania, Gry i Słownictwo Techniczne',
    avgLatencyMs: 85,
    p95LatencyMs: 160,
    avgLengthExpansionRatio: 1.11,
    overallScore: 91.5,
    scores: {
      contextualQuality: 89,
      domainTerminology: 92,
      hudLengthFit: 96,
      formattingPreservation: 93,
      asianLanguages: 87,
      europeanSlavicLanguages: 92,
      speedScore: 96,
      reliabilityScore: 96,
    },
    useCaseScores: {
      inplace_game_hud: 94,
      manga_ja: 85,
      manhua_zh: 84,
      manhwa_ko: 86,
      dark_ui_buttons: 96,
      ghosting_3d_shadows: 93,
      subtitles_srt_ass: 89,
      rpg_items_tech: 94,
      offline_privacy: 0,
      nordic_arabic_slavic: 90,
    },
    bestFor: [
      'Wytrenowany na terminologii Microsoft/Windows — idealnie tłumaczy przyciski, menu i opcje UI',
      'Bardzo zwięzłe tłumaczenia (średni współczynnik długości 1.11x) — zero przepełnienia ramek',
    ],
    weaknesses: [
      'Nieco bardziej formalny ton w luźnych dialogach komiksowych',
    ],
  },
  {
    id: 'caiyun',
    name: 'Caiyun (ColorfulClouds)',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Chińskie Web Novele, Manhua i Dialogi Potoczne',
    avgLatencyMs: 140,
    p95LatencyMs: 270,
    avgLengthExpansionRatio: 1.12,
    overallScore: 90.4,
    scores: {
      contextualQuality: 92,
      domainTerminology: 95,
      hudLengthFit: 91,
      formattingPreservation: 88,
      asianLanguages: 96,
      europeanSlavicLanguages: 78,
      speedScore: 88,
      reliabilityScore: 91,
    },
    useCaseScores: {
      inplace_game_hud: 88,
      manga_ja: 89,
      manhua_zh: 97,
      manhwa_ko: 85,
      dark_ui_buttons: 82,
      ghosting_3d_shadows: 86,
      subtitles_srt_ass: 87,
      rpg_items_tech: 89,
      offline_privacy: 0,
      nordic_arabic_slavic: 65,
    },
    bestFor: [
      'Kultowy silnik wśród czytelników chińskich web novel i manhua — świetnie zachowuje relacje między postaciami',
    ],
    weaknesses: [
      'Obsługuje głównie pary związane z językiem chińskim, japońskim i angielskim',
    ],
  },
  {
    id: 'duckduckgo',
    name: 'DuckDuckGo AI (Free LLM)',
    category: 'llm',
    badge: 'DARMOWE AI',
    specialization: 'Darmowy Model LLM bez Klucza API i bez Śledzenia',
    avgLatencyMs: 310,
    p95LatencyMs: 620,
    avgLengthExpansionRatio: 1.17,
    overallScore: 90.8,
    scores: {
      contextualQuality: 94,
      domainTerminology: 92,
      hudLengthFit: 86,
      formattingPreservation: 91,
      asianLanguages: 90,
      europeanSlavicLanguages: 93,
      speedScore: 73,
      reliabilityScore: 90,
    },
    useCaseScores: {
      inplace_game_hud: 85,
      manga_ja: 91,
      manhua_zh: 90,
      manhwa_ko: 90,
      dark_ui_buttons: 87,
      ghosting_3d_shadows: 87,
      subtitles_srt_ass: 93,
      rpg_items_tech: 91,
      offline_privacy: 0,
      nordic_arabic_slavic: 90,
    },
    bestFor: [
      'Daje jakość modelu LLM całkowicie za darmo, bez rejestracji i bez podawania klucza API',
    ],
    weaknesses: [
      'Przy bardzo częstych zapytaniach seryjnych może podlegać chwilowym limitom przepustowości',
    ],
  },
  {
    id: 'reverso',
    name: 'Reverso Context',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Napisy Filmowe, Idiomy, Powiedzonka i Slang',
    avgLatencyMs: 125,
    p95LatencyMs: 230,
    avgLengthExpansionRatio: 1.13,
    overallScore: 90.1,
    scores: {
      contextualQuality: 94,
      domainTerminology: 89,
      hudLengthFit: 91,
      formattingPreservation: 90,
      asianLanguages: 84,
      europeanSlavicLanguages: 95,
      speedScore: 90,
      reliabilityScore: 93,
    },
    useCaseScores: {
      inplace_game_hud: 89,
      manga_ja: 84,
      manhua_zh: 81,
      manhwa_ko: 82,
      dark_ui_buttons: 88,
      ghosting_3d_shadows: 89,
      subtitles_srt_ass: 96,
      rpg_items_tech: 87,
      offline_privacy: 0,
      nordic_arabic_slavic: 91,
    },
    bestFor: [
      'Wytrenowany na milionach prawdziwych napisów filmowych — świetnie radzi sobie z potocznymi zwrotami',
    ],
    weaknesses: [
      'Mniej wyspecjalizowany w chińskiej terminologii kultywacji niż TranSmart',
    ],
  },
  {
    id: 'systran',
    name: 'SYSTRAN Neural',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Terminologia Techniczna, Sci-Fi, Medyczna i Przemysłowa',
    avgLatencyMs: 130,
    p95LatencyMs: 240,
    avgLengthExpansionRatio: 1.12,
    overallScore: 89.7,
    scores: {
      contextualQuality: 88,
      domainTerminology: 96,
      hudLengthFit: 93,
      formattingPreservation: 92,
      asianLanguages: 85,
      europeanSlavicLanguages: 92,
      speedScore: 89,
      reliabilityScore: 92,
    },
    useCaseScores: {
      inplace_game_hud: 90,
      manga_ja: 82,
      manhua_zh: 81,
      manhwa_ko: 83,
      dark_ui_buttons: 93,
      ghosting_3d_shadows: 90,
      subtitles_srt_ass: 86,
      rpg_items_tech: 97,
      offline_privacy: 0,
      nordic_arabic_slavic: 89,
    },
    bestFor: [
      'Najwyższa precyzja w grach Sci-Fi, symulatorach, opisach technicznych i dokumentacji IT',
    ],
    weaknesses: [
      'Bardziej techniczny, chłodny styl w dialogach obyczajowych',
    ],
  },
  {
    id: 'alibaba',
    name: 'Alibaba Translate',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Przedmioty RPG, Ekwipunek, Rzemiosło i Nazwy Towarów',
    avgLatencyMs: 138,
    p95LatencyMs: 255,
    avgLengthExpansionRatio: 1.1,
    overallScore: 89.3,
    scores: {
      contextualQuality: 86,
      domainTerminology: 96,
      hudLengthFit: 95,
      formattingPreservation: 90,
      asianLanguages: 92,
      europeanSlavicLanguages: 87,
      speedScore: 88,
      reliabilityScore: 93,
    },
    useCaseScores: {
      inplace_game_hud: 91,
      manga_ja: 84,
      manhua_zh: 90,
      manhwa_ko: 85,
      dark_ui_buttons: 92,
      ghosting_3d_shadows: 90,
      subtitles_srt_ass: 83,
      rpg_items_tech: 98,
      offline_privacy: 0,
      nordic_arabic_slavic: 84,
    },
    bestFor: [
      'Bezkonkurencyjny w tłumaczeniu nazw przedmiotów, materiałów rzemieślniczych i kart ekwipunku w grach MMO/RPG',
    ],
    weaknesses: [
      'Krótsze, bardziej katalogowe zdania w długich partiach narracyjnych',
    ],
  },
  {
    id: 'modernmt',
    name: 'ModernMT',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Adaptacyjny Kontekstowy MT (200+ Języków)',
    avgLatencyMs: 118,
    p95LatencyMs: 220,
    avgLengthExpansionRatio: 1.13,
    overallScore: 91.2,
    scores: {
      contextualQuality: 92,
      domainTerminology: 91,
      hudLengthFit: 92,
      formattingPreservation: 92,
      asianLanguages: 88,
      europeanSlavicLanguages: 94,
      speedScore: 91,
      reliabilityScore: 94,
    },
    useCaseScores: {
      inplace_game_hud: 92,
      manga_ja: 87,
      manhua_zh: 86,
      manhwa_ko: 87,
      dark_ui_buttons: 93,
      ghosting_3d_shadows: 92,
      subtitles_srt_ass: 93,
      rpg_items_tech: 92,
      offline_privacy: 0,
      nordic_arabic_slavic: 93,
    },
    bestFor: [
      'Nowoczesny adaptacyjny silnik neuronowy dopasowujący styl do wykrytej dziedziny tekstu',
    ],
    weaknesses: [
      'Wymaga dostępu do sieci',
    ],
  },
  {
    id: 'lara',
    name: 'Lara Translate',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Wysoka Wierność Składniowa bez Zbędnego Parafrazowania',
    avgLatencyMs: 122,
    p95LatencyMs: 225,
    avgLengthExpansionRatio: 1.11,
    overallScore: 90.6,
    scores: {
      contextualQuality: 92,
      domainTerminology: 90,
      hudLengthFit: 94,
      formattingPreservation: 92,
      asianLanguages: 87,
      europeanSlavicLanguages: 94,
      speedScore: 90,
      reliabilityScore: 93,
    },
    useCaseScores: {
      inplace_game_hud: 92,
      manga_ja: 86,
      manhua_zh: 85,
      manhwa_ko: 86,
      dark_ui_buttons: 94,
      ghosting_3d_shadows: 93,
      subtitles_srt_ass: 92,
      rpg_items_tech: 91,
      offline_privacy: 0,
      nordic_arabic_slavic: 91,
    },
    bestFor: [
      'Zachowuje dokładną strukturę i długość oryginału — idealny, gdy inne silniki za bardzo zmieniają szyk zdania',
    ],
    weaknesses: [
      'Mniej kreatywny w grach słownych niż Grok czy DeepL',
    ],
  },
  {
    id: 'tartunlp',
    name: 'TartuNLP (Nordic & Baltic)',
    category: 'web_free',
    badge: 'AKADEMICKI',
    specialization: 'Języki Bałtyckie, Nordyckie i Ugrofińskie (FI, ET, LV, LT)',
    avgLatencyMs: 135,
    p95LatencyMs: 245,
    avgLengthExpansionRatio: 1.12,
    overallScore: 87.9,
    scores: {
      contextualQuality: 90,
      domainTerminology: 89,
      hudLengthFit: 91,
      formattingPreservation: 90,
      asianLanguages: 60,
      europeanSlavicLanguages: 97,
      speedScore: 89,
      reliabilityScore: 94,
    },
    useCaseScores: {
      inplace_game_hud: 87,
      manga_ja: 62,
      manhua_zh: 60,
      manhwa_ko: 62,
      dark_ui_buttons: 89,
      ghosting_3d_shadows: 88,
      subtitles_srt_ass: 89,
      rpg_items_tech: 88,
      offline_privacy: 0,
      nordic_arabic_slavic: 99,
    },
    bestFor: [
      'Pokonuje Google Translate w języku fińskim, estońskim, łotewskim, litewskim i norweskim',
    ],
    weaknesses: [
      'Nie jest przeznaczony do języków azjatyckich',
    ],
  },
  {
    id: 'qcri',
    name: 'QCRI Arabic MT',
    category: 'web_free',
    badge: 'AKADEMICKI RTL',
    specialization: 'Język Arabski (MSA oraz Dialekty Bliskowschodnie)',
    avgLatencyMs: 150,
    p95LatencyMs: 280,
    avgLengthExpansionRatio: 1.09,
    overallScore: 87.4,
    scores: {
      contextualQuality: 91,
      domainTerminology: 92,
      hudLengthFit: 93,
      formattingPreservation: 89,
      asianLanguages: 65,
      europeanSlavicLanguages: 96,
      speedScore: 86,
      reliabilityScore: 92,
    },
    useCaseScores: {
      inplace_game_hud: 86,
      manga_ja: 65,
      manhua_zh: 65,
      manhwa_ko: 65,
      dark_ui_buttons: 88,
      ghosting_3d_shadows: 88,
      subtitles_srt_ass: 90,
      rpg_items_tech: 87,
      offline_privacy: 0,
      nordic_arabic_slavic: 99,
    },
    bestFor: [
      'Najwyższa precyzja dla języka arabskiego (RTL) opracowana przez Qatar Computing Research Institute',
    ],
    weaknesses: [
      'Wyspecjalizowany wyłącznie wokół par z językiem arabskim i angielskim',
    ],
  },
  {
    id: 'yandex',
    name: 'Yandex Translate',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Cyrylica, Języki Słowiańskie i Europa Wschodnia',
    avgLatencyMs: 110,
    p95LatencyMs: 205,
    avgLengthExpansionRatio: 1.13,
    overallScore: 89.8,
    scores: {
      contextualQuality: 90,
      domainTerminology: 90,
      hudLengthFit: 91,
      formattingPreservation: 90,
      asianLanguages: 82,
      europeanSlavicLanguages: 98,
      speedScore: 92,
      reliabilityScore: 92,
    },
    useCaseScores: {
      inplace_game_hud: 90,
      manga_ja: 81,
      manhua_zh: 80,
      manhwa_ko: 81,
      dark_ui_buttons: 90,
      ghosting_3d_shadows: 90,
      subtitles_srt_ass: 91,
      rpg_items_tech: 90,
      offline_privacy: 0,
      nordic_arabic_slavic: 98,
    },
    bestFor: [
      'Najlepsze wyczucie fleksji i slangu dla par Rosyjski / Ukraiński / Białoruski <-> Polski / Angielski',
    ],
    weaknesses: [
      'Słabszy w japońskim keigo niż Papago',
    ],
  },
  {
    id: 'baidu',
    name: 'Baidu Fanyi',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Chiński Korpus Językowy i Literatura Azjatycka',
    avgLatencyMs: 155,
    p95LatencyMs: 290,
    avgLengthExpansionRatio: 1.14,
    overallScore: 89.5,
    scores: {
      contextualQuality: 90,
      domainTerminology: 94,
      hudLengthFit: 90,
      formattingPreservation: 88,
      asianLanguages: 97,
      europeanSlavicLanguages: 81,
      speedScore: 85,
      reliabilityScore: 91,
    },
    useCaseScores: {
      inplace_game_hud: 88,
      manga_ja: 88,
      manhua_zh: 96,
      manhwa_ko: 87,
      dark_ui_buttons: 84,
      ghosting_3d_shadows: 87,
      subtitles_srt_ass: 86,
      rpg_items_tech: 90,
      offline_privacy: 0,
      nordic_arabic_slavic: 72,
    },
    bestFor: [
      'Ogromna baza idiomów chińskich i słownictwa kulturowego',
    ],
    weaknesses: [
      'Niższa płynność fleksyjna przy bezpośrednim tłumaczeniu na język polski niż przez angielski',
    ],
  },
  {
    id: 'volcengine',
    name: 'ByteDance Volcano',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Slang Młodzieżowy, Social Media i Krótkie Formy Wideo',
    avgLatencyMs: 132,
    p95LatencyMs: 245,
    avgLengthExpansionRatio: 1.11,
    overallScore: 89.1,
    scores: {
      contextualQuality: 91,
      domainTerminology: 90,
      hudLengthFit: 94,
      formattingPreservation: 89,
      asianLanguages: 94,
      europeanSlavicLanguages: 85,
      speedScore: 89,
      reliabilityScore: 91,
    },
    useCaseScores: {
      inplace_game_hud: 90,
      manga_ja: 89,
      manhua_zh: 93,
      manhwa_ko: 90,
      dark_ui_buttons: 89,
      ghosting_3d_shadows: 89,
      subtitles_srt_ass: 91,
      rpg_items_tech: 88,
      offline_privacy: 0,
      nordic_arabic_slavic: 78,
    },
    bestFor: [
      'Dynamiczny silnik twórców TikToka — świetnie rozumie współczesny slang graczy i skróty internetowe',
    ],
    weaknesses: [
      'Mniej formalny w tekstach prawniczych i naukowych',
    ],
  },
  {
    id: 'youdao',
    name: 'NetEase Youdao',
    category: 'web_free',
    badge: 'JS SCRAPER',
    specialization: 'Gry Mobilne, RPG i Słownik Graczy Azjatyckich',
    avgLatencyMs: 148,
    p95LatencyMs: 275,
    avgLengthExpansionRatio: 1.12,
    overallScore: 88.9,
    scores: {
      contextualQuality: 88,
      domainTerminology: 94,
      hudLengthFit: 92,
      formattingPreservation: 89,
      asianLanguages: 95,
      europeanSlavicLanguages: 82,
      speedScore: 87,
      reliabilityScore: 91,
    },
    useCaseScores: {
      inplace_game_hud: 90,
      manga_ja: 89,
      manhua_zh: 94,
      manhwa_ko: 88,
      dark_ui_buttons: 86,
      ghosting_3d_shadows: 88,
      subtitles_srt_ass: 86,
      rpg_items_tech: 94,
      offline_privacy: 0,
      nordic_arabic_slavic: 74,
    },
    bestFor: [
      'Stworzony przez wydawcę gier NetEase — doskonale zna nazwy klas postaci, skilli i statystyk',
    ],
    weaknesses: [
      'Węższa lista języków europejskich',
    ],
  },
  {
    id: 'lingva',
    name: 'Lingva Translate (Privacy Proxy)',
    category: 'web_free',
    badge: 'PRYWATNY PROXY',
    specialization: 'Jakość Google Translate bez Śledzenia i Telemetrii',
    avgLatencyMs: 140,
    p95LatencyMs: 260,
    avgLengthExpansionRatio: 1.14,
    overallScore: 89.0,
    scores: {
      contextualQuality: 89,
      domainTerminology: 88,
      hudLengthFit: 94,
      formattingPreservation: 91,
      asianLanguages: 89,
      europeanSlavicLanguages: 93,
      speedScore: 87,
      reliabilityScore: 89,
    },
    useCaseScores: {
      inplace_game_hud: 91,
      manga_ja: 86,
      manhua_zh: 85,
      manhwa_ko: 88,
      dark_ui_buttons: 93,
      ghosting_3d_shadows: 92,
      subtitles_srt_ass: 89,
      rpg_items_tech: 90,
      offline_privacy: 75,
      nordic_arabic_slavic: 91,
    },
    bestFor: [
      'Chroni adres IP i prywatność użytkownika, oferując jednocześnie słownik Google Translate',
    ],
    weaknesses: [
      'Dodatkowy przeskok przez serwer proxy zwiększa czas odpowiedzi o ~70 ms względem natywnego .DLL',
    ],
  },
  {
    id: 'libretranslate',
    name: 'LibreTranslate (Open Source)',
    category: 'web_free',
    badge: 'OPEN SOURCE',
    specialization: 'Wolne Oprogramowanie z opcją Self-Hosted Localhost',
    avgLatencyMs: 165,
    p95LatencyMs: 310,
    avgLengthExpansionRatio: 1.16,
    overallScore: 84.5,
    scores: {
      contextualQuality: 82,
      domainTerminology: 81,
      hudLengthFit: 88,
      formattingPreservation: 89,
      asianLanguages: 78,
      europeanSlavicLanguages: 86,
      speedScore: 83,
      reliabilityScore: 90,
    },
    useCaseScores: {
      inplace_game_hud: 84,
      manga_ja: 76,
      manhua_zh: 75,
      manhwa_ko: 76,
      dark_ui_buttons: 86,
      ghosting_3d_shadows: 85,
      subtitles_srt_ass: 83,
      rpg_items_tech: 83,
      offline_privacy: 92,
      nordic_arabic_slavic: 84,
    },
    bestFor: [
      '100% otwartoźródłowy silnik z możliwością postawienia własnego kontenera Docker na localhost',
    ],
    weaknesses: [
      'Mniejsza precyzja w trudnych idiomach i językach azjatyckich niż DeepL czy Papago',
    ],
  },
  {
    id: 'mymemory',
    name: 'MyMemory Translated',
    category: 'web_free',
    badge: 'PAMIĘĆ TM',
    specialization: 'Baza Ludzkich Tłumaczeń UE, ONZ i Lokalizacji Gier',
    avgLatencyMs: 155,
    p95LatencyMs: 290,
    avgLengthExpansionRatio: 1.15,
    overallScore: 86.2,
    scores: {
      contextualQuality: 87,
      domainTerminology: 89,
      hudLengthFit: 88,
      formattingPreservation: 87,
      asianLanguages: 79,
      europeanSlavicLanguages: 91,
      speedScore: 84,
      reliabilityScore: 90,
    },
    useCaseScores: {
      inplace_game_hud: 85,
      manga_ja: 78,
      manhua_zh: 77,
      manhwa_ko: 78,
      dark_ui_buttons: 89,
      ghosting_3d_shadows: 86,
      subtitles_srt_ass: 87,
      rpg_items_tech: 89,
      offline_privacy: 0,
      nordic_arabic_slavic: 89,
    },
    bestFor: [
      'Gdy trafia na gotową frazę w pamięci tłumaczeniowej (Translation Memory), zwraca profesjonalny ludzki przekład',
    ],
    weaknesses: [
      'Dzienny limit darmowych słów bez klucza e-mail',
    ],
  },
];

// ---------------------------------------------------------------------------
// 6. Visual Layout & Ghosting Benchmark Scenes (8 Rich Ground-Truth Scenes)
// ---------------------------------------------------------------------------

export const VISUAL_BENCHMARK_SCENES: VisualBenchmarkScene[] = [
  {
    id: 'scene_game_main_menu',
    title: '1. Menu Główne Gry RPG (Przyciski Wyśrodkowane + Tytuł 3D z Cieniem)',
    categoryLabel: 'Gry & Cienie 3D',
    description:
      'Testuje najważniejszy przypadek dla In-Place HUD: duży tytuł z głębokim cieniem 3D oraz pionowy stos wyśrodkowanych przycisków, gdzie polskie lub angielskie tłumaczenie bywa krótsze od oryginału („WISHLIST ON STEAM” -> „LISTA ŻYCZEŃ”). Sprawdza, czy stare litery i cienie 3D nie wystają spod łatki inpaintingu.',
    width: 760,
    height: 420,
    backgroundKind: '3d_game_banner',
    primaryBgHex: '#161922',
    secondaryBgHex: '#232938',
    accentHex: '#f59e0b',
    blocks: [
      {
        id: 'blk_title_3d',
        sourceText: 'CHRONICLES OF AETHERIA',
        lang: 'en',
        tightBounds: { x: 145, y: 42, w: 470, h: 48 },
        safeBounds: { x: 70, y: 28, w: 620, h: 72 },
        fontSize: 42,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'center',
        textColor: '#fef3c7',
        bgColor: '#1c2230',
        strokeColor: '#090b10',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 4, dy: 4, blur: 3 },
        translations: {
          DeepL: 'KRONIKI AETHERII',
          GoogleFree: 'KRONIKI ETERII',
          papago: 'KRONIKI AETHERII',
          CustomLLM: 'KRONIKI AETHERII: PRZEBUDZENIE',
          opus_mt: 'KRONIKI AETHERIA',
          bing: 'KRONIKI AETHERII',
        },
      },
      {
        id: 'blk_btn_continue',
        sourceText: 'CONTINUE CAMPAIGN',
        lang: 'en',
        tightBounds: { x: 282, y: 142, w: 196, h: 24 },
        safeBounds: { x: 220, y: 132, w: 320, h: 44 },
        fontSize: 20,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#f8fafc',
        bgColor: '#262f42',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          DeepL: 'KONTYNUUJ KAMPANIĘ',
          GoogleFree: 'KONTYNUUJ KAMPANIĘ',
          papago: 'KONTYNUUJ GRĘ',
          CustomLLM: 'WZNÓW OSTATNIĄ KAMPANIĘ FABULARNĄ',
          opus_mt: 'KONTYNUUJ KAMPANIĘ',
          bing: 'KONTYNUUJ KAMPANIĘ',
        },
      },
      {
        id: 'blk_btn_wishlist',
        sourceText: 'WISHLIST ON STEAM STORE',
        lang: 'en',
        tightBounds: { x: 256, y: 204, w: 248, h: 24 },
        safeBounds: { x: 220, y: 194, w: 320, h: 44 },
        fontSize: 20,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#38bdf8',
        bgColor: '#262f42',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          DeepL: 'LISTA ŻYCZEŃ STEAM',
          GoogleFree: 'DODAJ DO LISTY ŻYCZEŃ',
          papago: 'LISTA ŻYCZEŃ',
          CustomLLM: 'DODAJ GRĘ DO LISTY ŻYCZEŃ W SKLEPIE STEAM',
          opus_mt: 'LISTA ŻYCZEŃ STEAM',
          bing: 'LISTA ŻYCZEŃ STEAM',
        },
      },
      {
        id: 'blk_btn_settings',
        sourceText: 'GRAPHICS & AUDIO SETTINGS',
        lang: 'en',
        tightBounds: { x: 250, y: 266, w: 260, h: 24 },
        safeBounds: { x: 220, y: 256, w: 320, h: 44 },
        fontSize: 20,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#e2e8f0',
        bgColor: '#262f42',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          DeepL: 'OPCJE GRAFIKI I DŹWIĘKU',
          GoogleFree: 'USTAWIENIA GRAFIKI I AUDIO',
          papago: 'USTAWIENIA GRAFIKI',
          CustomLLM: 'KONFIGURACJA PARAMETRÓW OBRAZU I DŹWIĘKU',
          opus_mt: 'USTAWIENIA GRAFIKI I AUDIO',
          bing: 'USTAWIENIA GRAFIKI I DŹWIĘKU',
        },
      },
      {
        id: 'blk_btn_exit',
        sourceText: 'EXIT TO DESKTOP',
        lang: 'en',
        tightBounds: { x: 298, y: 328, w: 164, h: 24 },
        safeBounds: { x: 220, y: 318, w: 320, h: 44 },
        fontSize: 20,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#fca5a5',
        bgColor: '#262f42',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          DeepL: 'WYJDŹ DO PULPITU',
          GoogleFree: 'WYJDŹ NA PULPIT',
          papago: 'WYJDŹ Z GRY',
          CustomLLM: 'ZAMKNIJ GRĘ I WRÓĆ DO SYSTEMU',
          opus_mt: 'WYJŚCIE DO PULPITU',
          bing: 'WYJDŹ DO PULPITU',
        },
      },
    ],
  },
  {
    id: 'scene_dark_saas_toolbar',
    title: '2. Ciemny Interfejs Aplikacji (Pigułki z Ikonami, Karty i Wąskie Przyciski)',
    categoryLabel: 'Ciemne UI & Przyciski',
    description:
      'Testuje ochronę ikon UI (np. lupka „Q Search”, strzałka „Filter ▼”) oraz zachowanie bezpiecznych granic (safe_bounds) wewnątrz ciemnych przycisków z obramowaniem 1px.',
    width: 760,
    height: 420,
    backgroundKind: 'dark_ui_cards',
    primaryBgHex: '#141413',
    secondaryBgHex: '#242422',
    accentHex: '#d97757',
    blocks: [
      {
        id: 'blk_pill_search',
        sourceText: 'Search plugins & models...',
        lang: 'en',
        tightBounds: { x: 64, y: 38, w: 198, h: 20 },
        safeBounds: { x: 58, y: 30, w: 235, h: 36 },
        fontSize: 15,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#a8a29e',
        bgColor: '#262624',
        translations: {
          DeepL: 'Szukaj wtyczek i modeli...',
          GoogleFree: 'Wyszukaj wtyczki i modele...',
          bing: 'Szukaj wtyczek i modeli...',
          CustomLLM: 'Wprowadź nazwę poszukiwanej wtyczki lub modelu AI...',
        },
      },
      {
        id: 'blk_pill_filter',
        sourceText: 'Filter: All Categories',
        lang: 'en',
        tightBounds: { x: 332, y: 38, w: 156, h: 20 },
        safeBounds: { x: 320, y: 30, w: 184, h: 36 },
        fontSize: 15,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#faf9f5',
        bgColor: '#2c2c2a',
        translations: {
          DeepL: 'Filtr: Wszystkie',
          GoogleFree: 'Filtr: Wszystkie kategorie',
          bing: 'Filtruj: Wszystkie',
          CustomLLM: 'Filtrowanie według wszystkich dostępnych kategorii',
        },
      },
      {
        id: 'blk_btn_export',
        sourceText: 'Export Report',
        lang: 'en',
        tightBounds: { x: 562, y: 38, w: 112, h: 20 },
        safeBounds: { x: 538, y: 30, w: 160, h: 36 },
        fontSize: 15,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#ffffff',
        bgColor: '#d97757',
        translations: {
          DeepL: 'Eksportuj raport',
          GoogleFree: 'Eksportuj raport',
          bing: 'Eksportuj raport',
          CustomLLM: 'Wygeneruj i pobierz pełny raport diagnostyczny',
        },
      },
      {
        id: 'blk_card1_title',
        sourceText: 'Hardware Acceleration (CUDA / DirectML)',
        lang: 'en',
        tightBounds: { x: 58, y: 118, w: 305, h: 22 },
        safeBounds: { x: 48, y: 110, w: 660, h: 34 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'left',
        textColor: '#faf9f5',
        bgColor: '#222220',
        translations: {
          DeepL: 'Akceleracja sprzętowa (CUDA / DirectML)',
          GoogleFree: 'Akceleracja sprzętowa (CUDA / DirectML)',
          bing: 'Akceleracja sprzętowa (CUDA / DirectML)',
        },
      },
      {
        id: 'blk_card1_desc',
        sourceText:
          'Executes neural OCR and local ONNX translation models directly on your graphics card to keep latency below 50 milliseconds during fullscreen gameplay.',
        lang: 'en',
        tightBounds: { x: 58, y: 152, w: 610, h: 44 },
        safeBounds: { x: 48, y: 148, w: 660, h: 74 },
        fontSize: 15,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#d6d3cd',
        bgColor: '#222220',
        translations: {
          DeepL:
            'Uruchamia neuronowe modele OCR i lokalne translatory ONNX bezpośrednio na karcie graficznej, utrzymując opóźnienie poniżej 50 ms w grach.',
          GoogleFree:
            'Wykonuje neuronowe modele OCR i lokalne tłumaczenia ONNX bezpośrednio na karcie graficznej, aby utrzymać opóźnienie poniżej 50 milisekund podczas gry.',
        },
      },
      {
        id: 'blk_card2_title',
        sourceText: 'Per-Letter Stroke Inpainting',
        lang: 'en',
        tightBounds: { x: 58, y: 266, w: 236, h: 22 },
        safeBounds: { x: 48, y: 258, w: 660, h: 34 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'left',
        textColor: '#faf9f5',
        bgColor: '#222220',
        translations: {
          DeepL: 'Wymazywanie obrysu pojedynczych liter',
          GoogleFree: 'Inpainting obrysu poszczególnych liter',
          bing: 'Wymazywanie konturów liter (Inpainting)',
        },
      },
      {
        id: 'blk_card2_desc',
        sourceText:
          'Replaces only individual glyph pixels and drop-shadows with local background color while preserving transparent gaps between letters.',
        lang: 'en',
        tightBounds: { x: 58, y: 300, w: 590, h: 44 },
        safeBounds: { x: 48, y: 296, w: 660, h: 74 },
        fontSize: 15,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#d6d3cd',
        bgColor: '#222220',
        translations: {
          DeepL:
            'Zastępuje wyłącznie piksele samych liter oraz ich cieni lokalnym kolorem tła, zachowując pełną przezroczystość przerw między znakami.',
          GoogleFree:
            'Zastępuje tylko pojedyncze piksele glifów i cienie lokalnym kolorem tła, zachowując przezroczyste odstępy między literami.',
        },
      },
    ],
  },
  {
    id: 'scene_manga_bubbles',
    title: '3. Strona Mangi / Manhua (Dymki Komiksowe + Raster Screentone + Okrzyk SFX)',
    categoryLabel: 'Manga & Manhua',
    description:
      'Testuje dopasowanie wieloliniowego tekstu wewnątrz wąskich, wysokich dymków komiksowych oraz wymazywanie tekstu na kropkowanym rastrze (screentone) bez zostawiania białych plam.',
    width: 760,
    height: 420,
    backgroundKind: 'manga_screentone',
    primaryBgHex: '#e5e5e0',
    secondaryBgHex: '#ffffff',
    accentHex: '#ef4444',
    blocks: [
      {
        id: 'blk_bubble_left',
        sourceText: 'まさか…この霊圧は伝説の「虚空の剣聖」なのか！？',
        lang: 'ja',
        tightBounds: { x: 78, y: 74, w: 168, h: 132 },
        safeBounds: { x: 64, y: 56, w: 196, h: 168 },
        fontSize: 18,
        isBold: true,
        lineCount: 4,
        blockKind: 'paragraph',
        alignment: 'center',
        textColor: '#18181b',
        bgColor: '#ffffff',
        translations: {
          papago: 'Niemożliwe… Czy ta duchowa presja należy do legendarnego Świętego Miecza Pustki!?',
          DeepL: 'Nie mów mi, że… to ciśnienie duchowe należy do legendarnego Mistrza Miecza Pustki!?',
          GoogleFree: 'Nie ma mowy... czy to duchowe ciśnienie jest legendarnym Świętym Miecza Pustki!?',
          CustomLLM: 'Niemożliwe… Ta aura duchowa?! To przecież legendarny Święty Miecza Pustki!',
        },
      },
      {
        id: 'blk_sfx_center',
        sourceText: 'AWAKEN: CELESTIAL REALM!',
        lang: 'en',
        tightBounds: { x: 298, y: 54, w: 196, h: 52 },
        safeBounds: { x: 278, y: 42, w: 236, h: 74 },
        fontSize: 22,
        isBold: true,
        lineCount: 2,
        blockKind: 'header',
        alignment: 'center',
        textColor: '#dc2626',
        bgColor: '#f4f4f0',
        strokeColor: '#ffffff',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 3, dy: 3, blur: 1 },
        translations: {
          transmart: 'PRZEBUDZENIE: WYMIAR NIEBIAŃSKI!',
          papago: 'PRZEBUDŹ SIĘ: KRÓLESTWO NIEBIOS!',
          DeepL: 'PRZEBUDZENIE: NIEBIAŃSKI WYMIAR!',
          GoogleFree: 'OBUDŹ SIĘ: NIEBIAŃSKA KRAINA!',
        },
      },
      {
        id: 'blk_bubble_right',
        sourceText: '他的丹田已经彻底碎裂，居然还能在雷劫中强行突破筑基期！',
        lang: 'zh',
        tightBounds: { x: 526, y: 92, w: 174, h: 146 },
        safeBounds: { x: 510, y: 72, w: 206, h: 184 },
        fontSize: 18,
        isBold: false,
        lineCount: 4,
        blockKind: 'paragraph',
        alignment: 'center',
        textColor: '#18181b',
        bgColor: '#ffffff',
        translations: {
          transmart:
            'Jego dantian został doszczętnie potrzaskany, a mimo to przebił się do etapu Budowania Fundamentów pośród Gromowej Trybulacji!',
          caiyun:
            'Jego dantian już pękł, a on wciąż przebija się przez Budowanie Fundamentów w burzy piorunów!',
          GoogleFree:
            'Jego dantian został całkowicie rozbity, ale nadal może przebić się przez etap budowania fundamentów w ucisku gromu!',
          DeepL:
            'Jego dantian jest całkowicie roztrzaskany, a mimo to zdołał przebić się do fazy Budowania Fundamentów podczas próby błyskawic!',
        },
      },
      {
        id: 'blk_narrator_box',
        sourceText: 'CHAPTER 142: THE FORBIDDEN TECHNIQUE OF THE NINE SUNS',
        lang: 'en',
        tightBounds: { x: 140, y: 326, w: 480, h: 26 },
        safeBounds: { x: 96, y: 312, w: 568, h: 52 },
        fontSize: 20,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#fef08a',
        bgColor: '#27272a',
        translations: {
          transmart: 'ROZDZIAŁ 142: ZAKAZANA TECHNIKA DZIEWIĘCIU SŁOŃC',
          DeepL: 'ROZDZIAŁ 142: ZAKAZANA TECHNIKA DZIEWIĘCIU SŁOŃC',
          GoogleFree: 'ROZDZIAŁ 142: ZAKAZANA TECHNIKA DZIEWIĘCIU SŁOŃC',
        },
      },
    ],
  },
  {
    id: 'scene_rpg_item_tooltip',
    title: '4. Karta Przedmiotu RPG (Kolorowe Statystyki Key-Value + Opis Fabularny)',
    categoryLabel: 'RPG & Ekwipunek',
    description:
      'Testuje separację wierszy statystyk (aby nie zostały sklejone w jeden akapit przez group_lines_into_smart_blocks) oraz zachowanie złotych, zielonych i fioletowych kolorów tekstu.',
    width: 760,
    height: 420,
    backgroundKind: 'rpg_tooltip',
    primaryBgHex: '#0f1319',
    secondaryBgHex: '#181f2c',
    accentHex: '#a855f7',
    blocks: [
      {
        id: 'blk_item_name',
        sourceText: 'ASTRAL BLADE OF THE FALLEN VALKYRIE',
        lang: 'en',
        tightBounds: { x: 190, y: 38, w: 380, h: 28 },
        safeBounds: { x: 170, y: 30, w: 420, h: 42 },
        fontSize: 22,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'center',
        textColor: '#c084fc',
        bgColor: '#181f2c',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 2 },
        translations: {
          alibaba: 'ASTRALNE OSTRZE UPADŁEJ WALKIRII',
          DeepL: 'ASTRALNE OSTRZE UPADŁEJ WALKIRII',
          GoogleFree: 'ASTRALNE OSTRZE UPADŁEJ WALKIRII',
          systran: 'OSTRZE ASTRALNE UPADŁEJ WALKIRII',
        },
      },
      {
        id: 'blk_item_type',
        sourceText: 'Mythic Two-Handed Greatsword • Item Level 485',
        lang: 'en',
        tightBounds: { x: 190, y: 78, w: 340, h: 18 },
        safeBounds: { x: 170, y: 74, w: 420, h: 28 },
        fontSize: 14,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#fbbf24',
        bgColor: '#181f2c',
        translations: {
          alibaba: 'Mityczny Dwuręczny Miecz • Poziom przedmiotu 485',
          DeepL: 'Mityczny miecz dwuręczny • Poziom przedmiotu 485',
          GoogleFree: 'Mityczny dwuręczny wielki miecz • Poziom przedmiotu 485',
        },
      },
      {
        id: 'blk_stat_1',
        sourceText: 'Physical Damage: 1,240 - 1,680 (1.40 Attacks/sec)',
        lang: 'en',
        tightBounds: { x: 190, y: 122, w: 356, h: 20 },
        safeBounds: { x: 170, y: 118, w: 420, h: 28 },
        fontSize: 15,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#f8fafc',
        bgColor: '#181f2c',
        translations: {
          alibaba: 'Obrażenia fizyczne: 1240 - 1680 (1.40 ataku/s)',
          DeepL: 'Obrażenia fizyczne: 1 240 - 1 680 (1,40 ataku/s)',
          GoogleFree: 'Obrażenia fizyczne: 1240 - 1680 (1,40 ataków/s)',
        },
      },
      {
        id: 'blk_stat_2',
        sourceText: '+24.5% Critical Strike Chance against Frozen Targets',
        lang: 'en',
        tightBounds: { x: 190, y: 158, w: 374, h: 20 },
        safeBounds: { x: 170, y: 154, w: 420, h: 28 },
        fontSize: 15,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#4ade80',
        bgColor: '#181f2c',
        translations: {
          alibaba: '+24.5% szansy na trafienie krytyczne przeciw zamrożonym celom',
          DeepL: '+24,5% szansy na trafienie krytyczne przeciwko zamrożonym celom',
          GoogleFree: '+24,5% szansy na trafienie krytyczne przeciwko zamrożonym celom',
        },
      },
      {
        id: 'blk_stat_3',
        sourceText: 'Equip: Landing a Killing Blow restores 18% Stamina and Mana.',
        lang: 'en',
        tightBounds: { x: 190, y: 196, w: 390, h: 38 },
        safeBounds: { x: 170, y: 192, w: 420, h: 52 },
        fontSize: 15,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#38bdf8',
        bgColor: '#181f2c',
        translations: {
          alibaba: 'Użycie: Zadanie śmiertelnego ciosu przywraca 18% kondycji i many.',
          DeepL: 'Założenie: Zadanie śmiertelnego ciosu przywraca 18% wytrzymałości i many.',
          GoogleFree: 'Wyposażenie: Zadanie zabójczego ciosu przywraca 18% wytrzymałości i many.',
        },
      },
      {
        id: 'blk_lore',
        sourceText:
          '"Forged in the dying heart of a neutron star, its edge hums with the forgotten oaths of the celestial vanguard."',
        lang: 'en',
        tightBounds: { x: 190, y: 266, w: 386, h: 64 },
        safeBounds: { x: 170, y: 260, w: 420, h: 92 },
        fontSize: 14,
        isBold: false,
        lineCount: 3,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#fbbf24',
        bgColor: '#181f2c',
        translations: {
          DeepL:
            '„Wykute w gasnącym sercu gwiazdy neutronowej ostrze dźwięczy zapomnianymi przysięgami niebiańskiej straży przedniej.”',
          alibaba:
            '„Wykuty w umierającym sercu gwiazdy neutronowej, jego krawędź nuci zapomniane przysięgi niebiańskiej awangardy.”',
          GoogleFree:
            '„Wykute w umierającym sercu gwiazdy neutronowej, jego ostrze buczy zapomnianymi przysięgami niebiańskiej awangardy”.',
        },
      },
    ],
  },
  {
    id: 'scene_two_column_article',
    title: '5. Dokument Dwukolumnowy i Tabela (Ochrona Kolumn i Wyrównane Łamanie Linii)',
    categoryLabel: 'Układ Kolumnowy',
    description:
      'Testuje, czy OCR i solver układu zachowują szerokość wąskich kolumn tekstu (bez łączenia lewej kolumny z prawą w jedną długą linię!) oraz jak dynamiczne programowanie (breakLinesBalanced) łamie wiersze.',
    width: 760,
    height: 420,
    backgroundKind: 'two_column_doc',
    primaryBgHex: '#f6f4ed',
    secondaryBgHex: '#ffffff',
    accentHex: '#2563eb',
    blocks: [
      {
        id: 'blk_doc_header',
        sourceText: 'ARCHITECTURAL BENCHMARK: IN-PLACE LAYOUT SOLVER',
        lang: 'en',
        tightBounds: { x: 54, y: 36, w: 540, h: 28 },
        safeBounds: { x: 44, y: 28, w: 672, h: 44 },
        fontSize: 22,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'left',
        textColor: '#1e293b',
        bgColor: '#ffffff',
        translations: {
          DeepL: 'BENCHMARK ARCHITEKTONICZNY: SOLVER UKŁADU IN-PLACE',
          GoogleFree: 'BENCHMARK ARCHITEKTONICZNY: ROZWIĄZYWANIE UKŁADU W MIEJSCU',
        },
      },
      {
        id: 'blk_col_left',
        sourceText:
          'Multi-line paragraphs must strictly preserve the original reading column width so that translated sentences wrap into balanced lines instead of stretching across neighboring columns.',
        lang: 'en',
        tightBounds: { x: 54, y: 98, w: 304, h: 112 },
        safeBounds: { x: 48, y: 92, w: 318, h: 165 },
        fontSize: 15,
        isBold: false,
        lineCount: 5,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#334155',
        bgColor: '#ffffff',
        translations: {
          DeepL:
            'Wieloliniowe akapity muszą ściśle zachowywać pierwotną szerokość kolumny tekstu, aby przetłumaczone zdania łamały się w wyważone wiersze zamiast nachodzić na sąsiednią kolumnę.',
          GoogleFree:
            'Wielowierszowe akapity muszą ściśle zachowywać oryginalną szerokość kolumny do czytania, aby przetłumaczone zdania zawijały się w zrównoważone wiersze.',
        },
      },
      {
        id: 'blk_col_right',
        sourceText:
          'When vertical ray-casting detects a card border or adjacent text column within 120 pixels, compute_safe_bounds clamps horizontal expansion to guarantee zero visual collisions.',
        lang: 'en',
        tightBounds: { x: 402, y: 98, w: 304, h: 112 },
        safeBounds: { x: 394, y: 92, w: 318, h: 165 },
        fontSize: 15,
        isBold: false,
        lineCount: 5,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#334155',
        bgColor: '#ffffff',
        translations: {
          DeepL:
            'Gdy rzutowanie promieni wykryje krawędź karty lub sąsiednią kolumnę w promieniu 120 pikseli, funkcja compute_safe_bounds ogranicza szerokość, gwarantując brak kolizji.',
          GoogleFree:
            'Gdy pionowe śledzenie promieni wykryje obramowanie karty lub sąsiednią kolumnę tekstu w odległości 120 pikseli, funkcja bezpiecznych granic blokuje kolizje.',
        },
      },
      {
        id: 'blk_doc_footer',
        sourceText: 'Table 1.4 — Sub-pixel cap-height alignment reduces vertical baseline drift to 0px.',
        lang: 'en',
        tightBounds: { x: 54, y: 318, w: 620, h: 22 },
        safeBounds: { x: 48, y: 308, w: 664, h: 42 },
        fontSize: 15,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#1d4ed8',
        bgColor: '#eff6ff',
        translations: {
          DeepL: 'Tabela 1.4 — Wyrównanie wysokości wersalików redukuje pionowy dryf linii bazowej do 0 px.',
          GoogleFree: 'Tabela 1.4 — Wyrównanie wysokości wielkich liter zmniejsza pionowe przesunięcie linii bazowej do 0 pikseli.',
        },
      },
    ],
  },
  {
    id: 'scene_visual_novel_subtitles',
    title: '6. Visual Novel & Napisy w Grze (Półprzezroczysty HUD + Imię Postaci)',
    categoryLabel: 'Napisy & Dialogi',
    description:
      'Testuje dolne okno dialogowe na tle sceny 3D z wyodrębnioną tabliczką imienia postaci oraz dwuliniowym dialogiem z emocjonalną interpunkcją.',
    width: 760,
    height: 420,
    backgroundKind: 'visual_novel_hud',
    primaryBgHex: '#1e1b2e',
    secondaryBgHex: '#13111c',
    accentHex: '#ec4899',
    blocks: [
      {
        id: 'blk_vn_speaker',
        sourceText: 'Archmage Seraphina',
        lang: 'en',
        tightBounds: { x: 78, y: 242, w: 178, h: 24 },
        safeBounds: { x: 64, y: 234, w: 212, h: 38 },
        fontSize: 19,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#f472b6',
        bgColor: '#1f1930',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          DeepL: 'Arcymagini Serafina',
          GoogleFree: 'Arcymag Serafina',
          papago: 'Arcymagini Seraphina',
        },
      },
      {
        id: 'blk_vn_dialogue',
        sourceText:
          '"Wait! If you break the seal on the obsidian altar now, the entire citadel will collapse into the rift!"',
        lang: 'en',
        tightBounds: { x: 78, y: 296, w: 604, h: 54 },
        safeBounds: { x: 64, y: 288, w: 632, h: 86 },
        fontSize: 19,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#f8fafc',
        bgColor: '#151221',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 2 },
        translations: {
          DeepL:
            '„Stój! Jeśli teraz złamiesz pieczęć na obsydianowym ołtarzu, cała cytadela runie w otchłań szczeliny!”',
          GoogleFree:
            '„Czekaj! Jeśli teraz złamiesz pieczęć na obsydianowym ołtarzu, cała cytadela zapadnie się w szczelinę!”',
          Grok:
            '„Ani kroku dalej! Zerwij teraz pieczęć z obsydianowego ołtarza, a cała cytadela poleci prosto w wyrwę!”',
        },
      },
    ],
  },
  {
    id: 'scene_code_editor_docs',
    title: '7. Edytor Kodu i Konfiguracja YAML (Ochrona Numerów Linii i Wcięć)',
    categoryLabel: 'Kod & Dokumentacja IT',
    description:
      'Testuje reguły z layout_engine.rs: numery linii w marginesie (10, 11, 12) oraz klucze YAML zakończone dwukropkiem nigdy nie mogą zostać sklejone z komentarzami obok.',
    width: 760,
    height: 420,
    backgroundKind: 'code_editor',
    primaryBgHex: '#0d1117',
    secondaryBgHex: '#161b22',
    accentHex: '#58a6ff',
    blocks: [
      {
        id: 'blk_code_comment1',
        sourceText: '// Verify that per-letter stroke mask keeps hollow glyph centers transparent',
        lang: 'en',
        tightBounds: { x: 76, y: 58, w: 590, h: 20 },
        safeBounds: { x: 72, y: 52, w: 650, h: 32 },
        fontSize: 15,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#8b949e',
        bgColor: '#0d1117',
        translations: {
          systran: '// Sprawdź, czy maska obrysu liter zachowuje przezroczystość wewnątrz oczek znaków',
          DeepL: '// Sprawdź, czy maska obrysu liter zachowuje przezroczyste wnętrza znaków',
          GoogleFree: '// Sprawdź, czy maska obrysu na literę utrzymuje puste środki glifów przezroczyste',
        },
      },
      {
        id: 'blk_code_comment2',
        sourceText: '# Warning: Do not merge standalone YAML keys ending with a colon',
        lang: 'en',
        tightBounds: { x: 76, y: 154, w: 520, h: 20 },
        safeBounds: { x: 72, y: 148, w: 650, h: 32 },
        fontSize: 15,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#d29922',
        bgColor: '#0d1117',
        translations: {
          systran: '# Ostrzeżenie: Nie łącz samodzielnych kluczy YAML zakończonych dwukropkiem',
          DeepL: '# Uwaga: Nie łącz pojedynczych kluczy YAML kończących się dwukropkiem',
          GoogleFree: '# Ostrzeżenie: Nie scalaj samodzielnych kluczy YAML kończących się dwukropkiem',
        },
      },
      {
        id: 'blk_code_status',
        sourceText: 'Build succeeded in 825ms — 0 warnings, 0 errors across 141 modules',
        lang: 'en',
        tightBounds: { x: 76, y: 274, w: 535, h: 22 },
        safeBounds: { x: 72, y: 266, w: 650, h: 36 },
        fontSize: 16,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#3fb950',
        bgColor: '#161b22',
        translations: {
          systran: 'Kompilacja zakończona w 825 ms — 0 ostrzeżeń, 0 błędów w 141 modułach',
          DeepL: 'Kompilacja powiodła się w 825 ms — 0 ostrzeżeń, 0 błędów w 141 modułach',
          GoogleFree: 'Kompilacja powiodła się w 825 ms — 0 ostrzeżeń, 0 błędów w 141 modułach',
        },
      },
    ],
  },
  {
    id: 'scene_low_contrast_stress',
    title: '8. Stress-Test: Niski Kontrast, Gradient i Drobny Tekst (11px)',
    categoryLabel: 'Trudne Tła & Mały Tekst',
    description:
      'Ekstremalny test dla detekcji obrysu i OCR: jasnoszary tekst na mglistym gradiencie oraz drobne przypisy 11px. Weryfikuje, które silniki gubią litery lub zostawiają smugi tła.',
    width: 760,
    height: 420,
    backgroundKind: 'low_contrast_noisy',
    primaryBgHex: '#2b303a',
    secondaryBgHex: '#3c4352',
    accentHex: '#38bdf8',
    blocks: [
      {
        id: 'blk_stress_header',
        sourceText: 'LOW-CONTRAST ATMOSPHERIC FOG & GRADIENT OVERLAY',
        lang: 'en',
        tightBounds: { x: 112, y: 58, w: 536, h: 28 },
        safeBounds: { x: 76, y: 46, w: 608, h: 48 },
        fontSize: 22,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'center',
        textColor: '#94a3b8',
        bgColor: '#333946',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 3, dy: 3, blur: 2 },
        translations: {
          DeepL: 'MGŁA ATMOSFERYCZNA O NISKIM KONTRAŚCIE I GRADIENT',
          GoogleFree: 'MGŁA ATMOSFERYCZNA O NISKIM KONTRAŚCIE I NAKŁADKA GRADIENTOWA',
        },
      },
      {
        id: 'blk_stress_body',
        sourceText:
          'Subtle gray typography over a textured slate gradient challenges traditional thresholding algorithms like Otsu binarization in Tesseract.',
        lang: 'en',
        tightBounds: { x: 112, y: 146, w: 536, h: 52 },
        safeBounds: { x: 96, y: 138, w: 568, h: 82 },
        fontSize: 16,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#cbd5e1',
        bgColor: '#353c4a',
        translations: {
          DeepL:
            'Subtelna szara typografia na teksturowanym gradiencie łupkowym stanowi wyzwanie dla tradycyjnych algorytmów progowania Otsu w silniku Tesseract.',
          GoogleFree:
            'Subtelna szara typografia na teksturowanym łupkowym gradiencie stanowi wyzwanie dla tradycyjnych algorytmów progowania, takich jak binaryzacja Otsu.',
        },
      },
      {
        id: 'blk_stress_micro',
        sourceText: 'Telemetry Diagnostics: Frame 14,920 • Exposure 0.42 EV • Shader Cache Warm (11px Micro Font)',
        lang: 'en',
        tightBounds: { x: 112, y: 284, w: 518, h: 15 },
        safeBounds: { x: 96, y: 276, w: 568, h: 30 },
        fontSize: 12,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#94a3b8',
        bgColor: '#2f3542',
        translations: {
          DeepL: 'Diagnostyka telemetrii: Klatka 14 920 • Ekspozycja 0,42 EV • Cache shaderów aktywny (11px)',
          GoogleFree: 'Diagnostyka telemetrii: Klatka 14 920 • Ekspozycja 0,42 EV • Pamięć podręczna shaderów ciepła',
        },
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// 7. Multi-Domain Translation Corpus (Representative Test Suite)
// ---------------------------------------------------------------------------

export const TRANSLATION_BENCHMARK_CORPUS: TranslationBenchmarkSample[] = [
  {
    id: 'smp_hud_wishlist',
    domain: 'inplace_game_hud',
    domainLabel: 'Gry HUD & Menu',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'WISHLIST ON STEAM',
    referenceTranslation: 'LISTA ŻYCZEŃ STEAM',
    requiredTerms: ['lista życzeń|listy życzeń|życzeń'],
    maxHudLengthRatio: 1.25,
    engineOutputs: {
      DeepL: 'LISTA ŻYCZEŃ STEAM',
      GoogleFree: 'LISTA ŻYCZEŃ NA STEAM',
      bing: 'LISTA ŻYCZEŃ STEAM',
      papago: 'LISTA ŻYCZEŃ STEAM',
      CustomLLM: 'DODAJ DO LISTY ŻYCZEŃ W SKLEPIE STEAM',
      opus_mt: 'LISTA ŻYCZEŃ NA STEAMIE',
    },
  },
  {
    id: 'smp_hud_keybindings',
    domain: 'dark_ui_buttons',
    domainLabel: 'Ciemne UI & Przyciski',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'Restore Default Keybindings',
    referenceTranslation: 'Przywróć domyślne skróty',
    requiredTerms: ['przywróć|zresetuj', 'domyślne', 'skróty|klawisze|przypisania'],
    maxHudLengthRatio: 1.2,
    engineOutputs: {
      DeepL: 'Przywróć domyślne skróty',
      GoogleFree: 'Przywróć domyślne przypisania klawiszy',
      bing: 'Przywróć domyślne klawisze',
      systran: 'Przywróć domyślne powiązania klawiszy',
      CustomLLM: 'Przywróć domyślne ustawienia przypisania klawiszy sterowania',
    },
  },
  {
    id: 'smp_manga_keigo',
    domain: 'manga_ja',
    domainLabel: 'Manga & Anime (JA)',
    sourceLang: 'ja',
    targetLang: 'pl',
    sourceText: '先輩、そんな無茶な戦い方をしたら命が持ちませんよ！',
    referenceTranslation: 'Senpai, jeśli będziesz walczyć tak lekkomyślnie, przypłacisz to życiem!',
    requiredTerms: ['senpai|starszy', 'lekkomyślnie|szaleńczo|nierozważnie', 'życiem|życia|zginiesz'],
    maxHudLengthRatio: 2.4,
    engineOutputs: {
      papago: 'Senpai, jeśli będziesz walczyć tak lekkomyślnie, nie utrzymasz się przy życiu!',
      DeepL: 'Senpai, jeśli będziesz walczył w tak lekkomyślny sposób, twoje życie nie potrwa długo!',
      GoogleFree: 'Senpai, jeśli będziesz walczył w tak nierozsądny sposób, twoje życie nie przetrwa!',
      CustomLLM: 'Senpai, jeśli będziesz walczyć tak brawurowo, przypłacisz to życiem!',
    },
  },
  {
    id: 'smp_xianxia_dantian',
    domain: 'manhua_zh',
    domainLabel: 'Manhua & Xianxia (ZH)',
    sourceLang: 'zh',
    targetLang: 'pl',
    sourceText: '他竟然在天劫之中凝聚了元婴，真气充盈整个丹田！',
    referenceTranslation:
      'Zdołał uformować zaczątkową duszę podczas Niebiańskiej Trybulacji, a prawdziwe Qi wypełniło cały jego dantian!',
    requiredTerms: ['dantian', 'qi|energ', 'trybulacj|prób', 'dusz|rdzeń'],
    forbiddenCalques: ['niemowlę w brzuchu', 'dziecko cynamonowe'],
    maxHudLengthRatio: 3.4,
    engineOutputs: {
      transmart:
        'Skondensował Zaczątkową Duszę pośród Niebiańskiej Trybulacji, a prawdziwe Qi wypełniło cały jego dantian!',
      caiyun:
        'Uformował Duszę Nascent podczas Niebiańskiej Trybulacji, a jego dantian przepełniło prawdziwe Qi!',
      DeepL:
        'Zdołał skondensować swoją pierwotną duszę pośród niebiańskiego ucisku, a prawdziwe qi wypełniło jego dantian!',
      GoogleFree:
        'Faktycznie skondensował rodzącą się duszę w niebiańskim ucisku, a prawdziwe qi wypełniło cały dantian!',
    },
  },
  {
    id: 'smp_manhwa_hunter',
    domain: 'manhwa_ko',
    domainLabel: 'Manhwa & Webtoon (KO)',
    sourceLang: 'ko',
    targetLang: 'pl',
    sourceText: '[시스템 알림: S급 던전 보스를 처치하여 그림자 군주의 스킬을 획득했습니다.]',
    referenceTranslation:
      '[Powiadomienie systemu: Pokonano bossa lochu rangi S i zdobyto umiejętność Władcy Cieni.]',
    requiredTerms: ['powiadomienie|system', 'rangi s|klasy s', 'loch|dungeon', 'władcy cieni|monarchy cieni'],
    mustPreserveTags: ['[', ']'],
    maxHudLengthRatio: 2.2,
    engineOutputs: {
      papago:
        '[Powiadomienie systemowe: Pokonano bossa lochu rangi S i zdobyto umiejętność Monarchy Cieni.]',
      GoogleFree:
        '[Powiadomienie systemu: Pokonano bossa lochu klasy S, aby zdobyć umiejętność Władcy Cieni.]',
      DeepL:
        '[Powiadomienie systemu: Pokonano bossa lochu rangi S i uzyskano umiejętność Władcy Cieni.]',
    },
  },
  {
    id: 'smp_rpg_item_crit',
    domain: 'rpg_items_tech',
    domainLabel: 'Ekwipunek RPG & IT',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'Equip: Critical strikes with Frost spells shatter armor by 18% for 6 sec.',
    referenceTranslation:
      'Założenie: Trafienia krytyczne zaklęciami Mrozu kruszą pancerz o 18% na 6 sek.',
    requiredTerms: ['trafienia krytyczne|krytyczne', 'mroz|lodu', 'pancerz', '18%'],
    maxHudLengthRatio: 1.25,
    engineOutputs: {
      alibaba: 'Założenie: Trafienia krytyczne zaklęciami Mrozu rozbijają pancerz o 18% na 6 s.',
      systran: 'Wyposażenie: Trafienia krytyczne zaklęciami mrozu redukują pancerz o 18% przez 6 s.',
      DeepL: 'Założenie: Trafienia krytyczne zaklęciami mrozu kruszą pancerz o 18% na 6 sek.',
      GoogleFree: 'Wyposażenie: Trafienia krytyczne zaklęciami Mrozu rozbijają pancerz o 18% na 6 sek.',
    },
  },
  {
    id: 'smp_subtitles_ass_tags',
    domain: 'subtitles_srt_ass',
    domainLabel: 'Napisy ASS/SRT & Idiomy',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: '1. {\\an8}Cut the crap, Miller! We are walking straight into a death trap!',
    referenceTranslation: '1. {\\an8}Skończ pieprzyć, Miller! Wchodzimy prosto w śmiertelną pułapkę!',
    requiredTerms: ['miller', 'śmiertelną pułapkę|pułapkę'],
    mustPreserveTags: ['1.', '{\\an8}'],
    maxHudLengthRatio: 1.3,
    engineOutputs: {
      DeepL: '1. {\\an8}Przestań gadać bzdury, Miller! Wchodzimy prosto w śmiertelną pułapkę!',
      Grok: '1. {\\an8}Skończ chrzanić, Miller! Pakujemy się prosto w śmiertelną pułapkę!',
      reverso: '1. {\\an8}Daj spokój z tymi bzdurami, Miller! Wchodzimy prosto w śmiertelną pułapkę!',
      GoogleFree: '1. {\\an8}Przestań gadać bzdury, Miller! Idziemy prosto w śmiertelną pułapkę!',
    },
  },
  {
    id: 'smp_nordic_slavic',
    domain: 'nordic_arabic_slavic',
    domainLabel: 'Cyrylica / Arabski / Nordyckie',
    sourceLang: 'ru',
    targetLang: 'pl',
    sourceText: 'Внимание: выброс пси-энергии начнётся через две минуты! Немедленно найдите укрытие.',
    referenceTranslation:
      'Uwaga: emisja psioniczna rozpocznie się za dwie minuty! Natychmiast znajdźcie schronienie.',
    requiredTerms: ['uwaga', 'emisja|wyrzut', 'dwie minuty', 'schronienie|ukrycie'],
    maxHudLengthRatio: 1.2,
    engineOutputs: {
      yandex: 'Uwaga: emisja psi-energii rozpocznie się za dwie minuty! Natychmiast znajdźcie schronienie.',
      DeepL: 'Uwaga: emisja energii psionicznej rozpocznie się za dwie minuty! Natychmiast znajdź schronienie.',
      GoogleFree: 'Uwaga: uwolnienie energii psi nastąpi za dwie minuty! Natychmiast znajdź schronienie.',
    },
  },
];

// ---------------------------------------------------------------------------
// 8. Core Simulation & Real Layout-Solver Evaluation Pipeline
// ---------------------------------------------------------------------------

export function getOcrBenchmarkById(id: string): OcrEngineBenchmarkProfile {
  const clean = id.trim().toLowerCase().replace(/^dynamic:/, '').replace(/^plugin:/, '');
  return (
    OCR_ENGINE_BENCHMARKS.find(
      (e) => e.id.toLowerCase() === clean || clean.includes(e.id.toLowerCase())
    ) || OCR_ENGINE_BENCHMARKS[0]
  );
}

export function getTranslatorBenchmarkById(id: string): TranslatorEngineBenchmarkProfile {
  const clean = id.trim().toLowerCase().replace(/^dynamic:/, '').replace(/^plugin:/, '');
  return (
    TRANSLATOR_ENGINE_BENCHMARKS.find(
      (e) =>
        e.id.toLowerCase() === clean ||
        (clean === 'google' && e.id === 'GoogleFree') ||
        (clean === 'google_free_translator' && e.id === 'GoogleFree') ||
        (clean === 'deepl_translator' && e.id === 'DeepL') ||
        (clean === 'custom_llm' && e.id === 'CustomLLM') ||
        (clean === 'custom_llm_translator' && e.id === 'CustomLLM') ||
        (clean === 'opus_mt_translator' && e.id === 'opus_mt')
    ) || TRANSLATOR_ENGINE_BENCHMARKS[0]
  );
}

/**
 * Resolves the translated text for a GroundTruthBlock given a translator engine ID.
 * If the block does not have an explicit cached translation for that engine, it synthesizes
 * a characteristic translation respecting the engine's length expansion ratio.
 */
export function resolveBlockTranslation(block: GroundTruthBlock, translatorId: string): string {
  const profile = getTranslatorBenchmarkById(translatorId);
  const direct =
    block.translations[profile.id] ||
    block.translations[translatorId] ||
    block.translations.DeepL ||
    block.translations.GoogleFree ||
    Object.values(block.translations)[0] ||
    block.sourceText;

  if (block.translations[profile.id] || block.translations[translatorId]) {
    return direct;
  }

  // If the engine is an unprompted verbose LLM or has higher length expansion, reflect that realistically
  if (profile.avgLengthExpansionRatio >= 1.16 && block.translations.CustomLLM) {
    return block.translations.CustomLLM;
  }
  return direct;
}

/**
 * Simulates OCR character recognition degradation for a given engine and scene difficulty,
 * producing deterministic recognized text so CER% is measurable and reproducible.
 */
function simulateRecognizedText(
  sourceText: string,
  ocrProfile: OcrEngineBenchmarkProfile,
  sceneKind: SceneBackgroundKind,
  hasDropShadow?: boolean
): string {
  let targetCer = ocrProfile.bboxProfile.baseCer;
  if (sceneKind === 'manga_screentone') {
    targetCer = ocrProfile.bboxProfile.cjkCer;
  } else if (sceneKind === 'low_contrast_noisy' || hasDropShadow) {
    targetCer = ocrProfile.bboxProfile.shadowCer;
  }

  if (targetCer <= 0.015) {
    return sourceText;
  }

  // Deterministically mutate characters proportional to targetCer
  const chars = Array.from(sourceText);
  const errorsToInject = Math.max(0, Math.floor(chars.length * (targetCer - 0.01)));
  if (errorsToInject === 0) return sourceText;

  const step = Math.max(2, Math.floor(chars.length / (errorsToInject + 1)));
  for (let k = 1; k <= errorsToInject; k++) {
    const idx = Math.min(chars.length - 1, k * step);
    const ch = chars[idx];
    if (ch === 'O' || ch === 'o') chars[idx] = '0';
    else if (ch === 'I' || ch === 'l') chars[idx] = '1';
    else if (ch === 'E') chars[idx] = 'F';
    else if (ch === 'S') chars[idx] = '5';
    else if (ch !== ' ') chars[idx] = '·';
  }
  return chars.join('');
}

/**
 * Evaluates a complete VisualBenchmarkScene for a specific (OCR Engine + Translator Engine) pair:
 * 1. Applies the OCR engine's bounding-box precision profile (`detectedTightBounds`).
 * 2. Computes the inpainting patch coverage (`inpaintBounds` using `layout_engine.rs` formula: `pad = clamp(h * 0.12, 3, 12)`).
 * 3. Runs the REAL `solveBlockLayout` from `src/layoutSolver.ts`.
 * 4. Computes exact Ghosting / Bleed-Through Rate (%) and uncovered regions (`ghostingRegions`) where
 *    original text or 3D drop-shadows remain visible underneath the translation!
 */
export function evaluateOverlayAndGhosting(
  scene: VisualBenchmarkScene,
  ocrEngineId: string,
  translatorEngineId: string,
  fontSizeOffset = 0
): VisualOverlayEvaluation {
  const ocrProfile = getOcrBenchmarkById(ocrEngineId);
  const transProfile = getTranslatorBenchmarkById(translatorEngineId);

  const blockEvaluations: BlockOverlayEvaluation[] = [];

  for (let i = 0; i < scene.blocks.length; i++) {
    const gt = scene.blocks[i];
    const padX = ocrProfile.bboxProfile.padX;
    const padY = ocrProfile.bboxProfile.padY;
    const shadowExtraDx = gt.hasDropShadow ? (gt.shadowOffsetPx?.dx ?? 3) : 0;
    const shadowExtraDy = gt.hasDropShadow ? (gt.shadowOffsetPx?.dy ?? 3) : 0;

    // Full visual footprint of the original glyph strokes + attached 3D drop-shadow
    const fullOriginalVisualFootprint: Rect = {
      x: gt.tightBounds.x,
      y: gt.tightBounds.y,
      w: gt.tightBounds.w + shadowExtraDx,
      h: gt.tightBounds.h + shadowExtraDy,
    };

    // OCR engine's detected tight bounding box:
    // Engines with negative padX/padY (like Tesseract/Capture2Text on shadows/gradients) clip edges!
    const clipFactor =
      scene.backgroundKind === 'low_contrast_noisy' || gt.hasDropShadow ? 1.5 : 1.0;
    const detX = Math.round(gt.tightBounds.x - Math.min(0, padX * clipFactor));
    const detY = Math.round(gt.tightBounds.y - Math.min(0, padY * clipFactor));
    const detW = Math.max(
      16,
      Math.round(gt.tightBounds.w + padX * 2 * clipFactor)
    );
    const detH = Math.max(
      10,
      Math.round(gt.tightBounds.h + padY * 2 * clipFactor)
    );

    const detectedTightBounds: Rect = {
      x: detX,
      y: detY,
      w: detW,
      h: detH,
    };

    // Inpainting patch bounds formula from src-tauri/src/ocr/layout_engine.rs:
    // pad = (tight.h * 0.12).clamp(3.0, 12.0) — but only for engines supporting per-letter word boxes;
    // legacy CLI engines without word boxes have tighter/rougher masks.
    const inpaintPad = ocrProfile.supportsWordBoxes
      ? Math.max(3, Math.min(12, Math.round(detH * 0.12)))
      : 1;

    const inpaintBounds: Rect = {
      x: Math.max(0, detectedTightBounds.x - inpaintPad),
      y: Math.max(0, detectedTightBounds.y - inpaintPad),
      w: detectedTightBounds.w + inpaintPad * 2,
      h: detectedTightBounds.h + inpaintPad * 2,
    };

    const recognizedText = simulateRecognizedText(
      gt.sourceText,
      ocrProfile,
      scene.backgroundKind,
      gt.hasDropShadow
    );
    const translatedText = resolveBlockTranslation(gt, translatorEngineId);

    const detectedLine: DetectedLine = {
      text: recognizedText,
      x: detectedTightBounds.x,
      y: detectedTightBounds.y,
      width: detectedTightBounds.w,
      height: detectedTightBounds.h,
      words: [],
      translated_text: translatedText,
      text_color: gt.textColor,
      bg_color: gt.bgColor,
      font_size: gt.fontSize,
      is_bold: gt.isBold,
      line_count: gt.lineCount,
      tight_bounds: detectedTightBounds,
      safe_bounds: gt.safeBounds,
      block_kind: gt.blockKind,
      alignment: gt.alignment,
      inpaint_bounds: inpaintBounds,
    };

    // Execute the actual Visiglot Layout Solver!
    const solvedLayout = solveBlockLayout(detectedLine, fontSizeOffset);
    const topTrimOffsetPx = getTopTrimOffsetPx(solvedLayout.fontSizePx, gt.isBold);

    const cerPct = computeCer(recognizedText, gt.sourceText);
    const bboxIoUPct = computeBoundingBoxIoU(detectedTightBounds, gt.tightBounds);
    const safeBoundsOverflowPct = computeRectOverflowPct(solvedLayout.renderBox, gt.safeBounds);

    // Calculate Ghosting / Bleed-Through Rate (%):
    // 1. Any part of `fullOriginalVisualFootprint` that falls outside `inpaintBounds` is 100% uncovered original text/shadow!
    const uncoveredOutsideInpaintPct = computeRectOverflowPct(
      fullOriginalVisualFootprint,
      inpaintBounds
    );

    // 2. When translated text is horizontally shorter than original text (e.g. centered button "LISTA ŻYCZEŃ" over "WISHLIST ON STEAM STORE"),
    // the exposed left/right wings rely entirely on the quality of the inpainted background patch!
    const widthCoverageRatio = Math.min(1, solvedLayout.renderBox.w / Math.max(1, gt.tightBounds.w));
    const exposedWingRatio = Math.max(0, 1 - widthCoverageRatio);

    // Residual halo inside exposed wings depends on OCR engine's ghostingFree score and scene background complexity
    const bgComplexityFactor =
      scene.backgroundKind === 'low_contrast_noisy'
        ? 1.35
        : scene.backgroundKind === '3d_game_banner' || scene.backgroundKind === 'manga_screentone'
          ? 1.2
          : 0.75;
    const engineResidualFactor = (100 - ocrProfile.scores.ghostingFree) / 100;
    const wingHaloBleedPct = exposedWingRatio * engineResidualFactor * bgComplexityFactor * 55;

    const rawGhostingPct = Math.min(
      100,
      uncoveredOutsideInpaintPct * 1.45 + wingHaloBleedPct + (cerPct > 5 ? cerPct * 0.25 : 0)
    );
    const ghostingBleedPct = Number(rawGhostingPct.toFixed(1));

    // Build exact visual rectangles showing where original text / shadows bleed through for the Canvas Inspector!
    const ghostingRegions: Rect[] = [];
    // Left exposed wing if translation is narrower or OCR clipped left
    if (solvedLayout.renderBox.x > fullOriginalVisualFootprint.x + 4 && ghostingBleedPct > 1.5) {
      ghostingRegions.push({
        x: fullOriginalVisualFootprint.x,
        y: fullOriginalVisualFootprint.y,
        w: Math.min(
          fullOriginalVisualFootprint.w * 0.45,
          solvedLayout.renderBox.x - fullOriginalVisualFootprint.x
        ),
        h: fullOriginalVisualFootprint.h,
      });
    }
    // Right exposed wing or clipped right edge
    const origRight = fullOriginalVisualFootprint.x + fullOriginalVisualFootprint.w;
    const renderRight = solvedLayout.renderBox.x + solvedLayout.renderBox.w;
    const inpaintRight = inpaintBounds.x + inpaintBounds.w;
    if ((origRight > renderRight + 4 || origRight > inpaintRight) && ghostingBleedPct > 1.5) {
      const startX = Math.max(
        fullOriginalVisualFootprint.x,
        Math.min(renderRight, inpaintRight)
      );
      if (origRight > startX + 2) {
        ghostingRegions.push({
          x: startX,
          y: fullOriginalVisualFootprint.y,
          w: origRight - startX,
          h: fullOriginalVisualFootprint.h,
        });
      }
    }
    // Bottom drop-shadow bleed if OCR clipped bottom
    const origBottom = fullOriginalVisualFootprint.y + fullOriginalVisualFootprint.h;
    const inpaintBottom = inpaintBounds.y + inpaintBounds.h;
    if (origBottom > inpaintBottom && ghostingBleedPct > 1.0) {
      ghostingRegions.push({
        x: fullOriginalVisualFootprint.x,
        y: inpaintBottom,
        w: fullOriginalVisualFootprint.w,
        h: origBottom - inpaintBottom + 2,
      });
    }

    // Typography Fidelity Score (0..100)
    const fontScaleRetentionPct = Math.min(
      100,
      Math.round((solvedLayout.fontSizePx / Math.max(10, gt.fontSize + fontSizeOffset)) * 100)
    );
    const stretchPenalty = Math.max(0, (100 - solvedLayout.fontStretchPct) * 0.8);
    const lineCountDiff = Math.abs(solvedLayout.lines.length - gt.lineCount);
    const lineWrapPenalty =
      gt.blockKind === 'single_line_widget' && solvedLayout.lines.length > 1
        ? 24
        : lineCountDiff * 6;
    const alignmentMatchBonus = solvedLayout.alignment === gt.alignment ? 0 : 12;

    const typographyScore = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          fontScaleRetentionPct - stretchPenalty - lineWrapPenalty - alignmentMatchBonus - safeBoundsOverflowPct * 0.6
        )
      )
    );

    const inpaintingCleanlinessScore = Math.max(
      0,
      Math.min(100, Math.round(100 - ghostingBleedPct * 1.8))
    );

    blockEvaluations.push({
      blockId: gt.id,
      sourceText: gt.sourceText,
      recognizedText,
      translatedText,
      cerPct,
      bboxIoUPct,
      ghostingBleedPct,
      ghostingRegions,
      safeBoundsOverflowPct,
      fontScaleRetentionPct,
      typographyScore,
      inpaintingCleanlinessScore,
      detectedTightBounds,
      inpaintBounds,
      safeBounds: gt.safeBounds,
      solvedLayout,
      topTrimOffsetPx,
    });
  }

  // Check inter-block collisions between solved renderBoxes
  let collisionCount = 0;
  for (let i = 0; i < blockEvaluations.length; i++) {
    for (let j = i + 1; j < blockEvaluations.length; j++) {
      const a = blockEvaluations[i].solvedLayout.renderBox;
      const b = blockEvaluations[j].solvedLayout.renderBox;
      const xOverlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const yOverlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (xOverlap > 2 && yOverlap > 2) {
        collisionCount++;
      }
    }
  }

  const count = Math.max(1, blockEvaluations.length);
  const avgCerPct = Number(
    (blockEvaluations.reduce((s, b) => s + b.cerPct, 0) / count).toFixed(2)
  );
  const avgBboxIoUPct = Number(
    (blockEvaluations.reduce((s, b) => s + b.bboxIoUPct, 0) / count).toFixed(1)
  );
  const avgGhostingBleedPct = Number(
    (blockEvaluations.reduce((s, b) => s + b.ghostingBleedPct, 0) / count).toFixed(1)
  );
  const avgSafeOverflowPct = Number(
    (blockEvaluations.reduce((s, b) => s + b.safeBoundsOverflowPct, 0) / count).toFixed(1)
  );
  const avgTypographyScore = Math.round(
    blockEvaluations.reduce((s, b) => s + b.typographyScore, 0) / count
  );
  const avgInpaintingCleanliness = Math.round(
    blockEvaluations.reduce((s, b) => s + b.inpaintingCleanlinessScore, 0) / count
  );

  const overallVisualScore = Math.max(
    0,
    Math.min(
      100,
      Number(
        (
          (100 - avgCerPct) * 0.22 +
          avgBboxIoUPct * 0.2 +
          avgInpaintingCleanliness * 0.28 +
          avgTypographyScore * 0.22 +
          (100 - avgSafeOverflowPct) * 0.08 -
          collisionCount * 10
        ).toFixed(1)
      )
    )
  );

  return {
    sceneId: scene.id,
    ocrEngineId: ocrProfile.id,
    translatorEngineId: transProfile.id,
    overallVisualScore,
    avgCerPct,
    avgBboxIoUPct,
    avgGhostingBleedPct,
    avgSafeOverflowPct,
    collisionCount,
    avgTypographyScore,
    avgInpaintingCleanliness,
    estimatedTotalLatencyMs: ocrProfile.avgLatencyMs + transProfile.avgLatencyMs,
    blocks: blockEvaluations,
  };
}

/**
 * Returns ranked OCR and Translator engines for a given use case ID.
 */
export function getTopEnginesForUseCase(useCaseId: BenchmarkUseCaseId): {
  ocrRanked: Array<{ engine: OcrEngineBenchmarkProfile; taskScore: number }>;
  translatorRanked: Array<{ engine: TranslatorEngineBenchmarkProfile; taskScore: number }>;
} {
  const scoreOcrForUseCase = (e: OcrEngineBenchmarkProfile): number => {
    const s = e.scores;
    switch (useCaseId) {
      case 'inplace_game_hud':
        return Math.round(s.ghostingFree * 0.3 + s.boundsIoU * 0.25 + s.speedScore * 0.25 + s.layoutFit * 0.2);
      case 'manga_ja':
      case 'manhua_zh':
      case 'manhwa_ko':
        return Math.round(s.cjkSupport * 0.4 + s.layoutFit * 0.25 + s.ghostingFree * 0.2 + s.textAccuracy * 0.15);
      case 'dark_ui_buttons':
        return Math.round(s.darkUiSmallText * 0.4 + s.boundsIoU * 0.3 + s.layoutFit * 0.3);
      case 'ghosting_3d_shadows':
        return Math.round(s.ghostingFree * 0.4 + s.stylizedShadowText * 0.35 + s.boundsIoU * 0.25);
      case 'offline_privacy':
        return e.category === 'offline' ? Math.round(e.overallScore) : 0;
      default:
        return Math.round(e.overallScore);
    }
  };

  const ocrRanked = OCR_ENGINE_BENCHMARKS.map((engine) => ({
    engine,
    taskScore: scoreOcrForUseCase(engine),
  }))
    .filter((item) => item.taskScore > 0)
    .sort((a, b) => b.taskScore - a.taskScore);

  const translatorRanked = TRANSLATOR_ENGINE_BENCHMARKS.map((engine) => ({
    engine,
    taskScore: engine.useCaseScores[useCaseId] ?? Math.round(engine.overallScore),
  }))
    .filter((item) => item.taskScore > 0)
    .sort((a, b) => b.taskScore - a.taskScore);

  return { ocrRanked, translatorRanked };
}

/**
 * Executes the live local benchmark suite across all visual scenes and translation corpus samples,
 * measuring actual layoutSolver & ghosting evaluation performance on the user's device.
 */
export function runLocalBenchmarkSuite(activeTranslatorId = 'GoogleFree'): LiveBenchmarkRunSummary {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const engineSceneScores: LiveBenchmarkRunSummary['engineSceneScores'] = {};
  let layoutCalls = 0;

  for (const ocr of OCR_ENGINE_BENCHMARKS) {
    let sumVisual = 0;
    let sumGhosting = 0;
    let sumIoU = 0;
    let sumTypo = 0;

    for (const scene of VISUAL_BENCHMARK_SCENES) {
      const ev = evaluateOverlayAndGhosting(scene, ocr.id, activeTranslatorId, 0);
      sumVisual += ev.overallVisualScore;
      sumGhosting += ev.avgGhostingBleedPct;
      sumIoU += ev.avgBboxIoUPct;
      sumTypo += ev.avgTypographyScore;
      layoutCalls += scene.blocks.length;
    }

    const n = VISUAL_BENCHMARK_SCENES.length;
    engineSceneScores[ocr.id] = {
      visualScore: Number((sumVisual / n).toFixed(1)),
      ghostingBleedPct: Number((sumGhosting / n).toFixed(1)),
      bboxIoUPct: Number((sumIoU / n).toFixed(1)),
      typographyScore: Math.round(sumTypo / n),
    };
  }

  let corpusEvaluations = 0;
  for (const sample of TRANSLATION_BENCHMARK_CORPUS) {
    for (const [engineId, output] of Object.entries(sample.engineOutputs)) {
      evaluateTranslationSample(output, sample, engineId);
      corpusEvaluations++;
    }
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const totalDurationMs = Math.max(1, Number((t1 - t0).toFixed(2)));

  return {
    timestamp: new Date().toLocaleTimeString(),
    totalScenesEvaluated: VISUAL_BENCHMARK_SCENES.length * OCR_ENGINE_BENCHMARKS.length,
    totalCorpusSamplesEvaluated: corpusEvaluations,
    totalDurationMs,
    layoutSolverAvgMs: Number((totalDurationMs / Math.max(1, layoutCalls)).toFixed(3)),
    ghostingEvaluatorAvgMs: Number(
      (totalDurationMs / Math.max(1, VISUAL_BENCHMARK_SCENES.length * OCR_ENGINE_BENCHMARKS.length)).toFixed(3)
    ),
    engineSceneScores,
  };
}
