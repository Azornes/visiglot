import { solveBlockLayout } from '../layoutSolver.ts';
import type { BlockKind, HorizontalAlign, Rect } from '../types/index.ts';
import {
  cleanOcrTextVisiglot,
  matchOcrLinesToBlocks,
  parseSubtitleChunkResponse,
  type OcrLineLike,
} from './benchmarkMetrics.ts';

// ---------------------------------------------------------------------------
// Standalone lightweight pure metrics (zero circular dependency on benchmarkEngine)
// ---------------------------------------------------------------------------

export function levenshtein(a: readonly string[], b: readonly string[]): number {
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
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

export function calcCerPct(recognized: string, reference: string): number {
  const normRec = recognized.trim().replace(/\s+/g, ' ');
  const normRef = reference.trim().replace(/\s+/g, ' ');
  if (normRef.length === 0) return normRec.length === 0 ? 0 : 100;
  const dist = levenshtein(Array.from(normRec), Array.from(normRef));
  return Math.min(100, Number(((dist / normRef.length) * 100).toFixed(2)));
}

export function calcChrfPct(hypothesis: string, reference: string): number {
  const hyp = hypothesis.trim().toLowerCase().replace(/\s+/g, ' ');
  const ref = reference.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!ref && !hyp) return 100;
  if (!ref || !hyp) return 0;
  if (hyp === ref) return 100;

  let totalF = 0;
  let validOrders = 0;
  const betaSq = 4;

  for (let n = 1; n <= 4; n++) {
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
      matches += Math.min(count, refCounts.get(gram) ?? 0);
    }
    for (const count of refCounts.values()) totalRef += count;
    const precision = totalHyp > 0 ? matches / totalHyp : 0;
    const recall = totalRef > 0 ? matches / totalRef : 0;
    if (precision + recall > 0) {
      totalF += ((1 + betaSq) * precision * recall) / (betaSq * precision + recall);
    }
  }
  if (validOrders === 0) return 0;
  return Number(((totalF / validOrders) * 100).toFixed(1));
}

export function calcRectOverflowPct(inner: Rect, outer: Rect): number {
  const innerArea = Math.max(0, inner.w) * Math.max(0, inner.h);
  if (innerArea <= 0) return 0;
  const x1 = Math.max(inner.x, outer.x);
  const y1 = Math.max(inner.y, outer.y);
  const x2 = Math.min(inner.x + inner.w, outer.x + outer.w);
  const y2 = Math.min(inner.y + inner.h, outer.y + outer.h);
  const insideArea = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return Number(((Math.max(0, innerArea - insideArea) / innerArea) * 100).toFixed(2));
}

// ---------------------------------------------------------------------------
// 1. Scene Origins, Real-World Raster PNG Pack & Empty-Frame FP Pack
// ---------------------------------------------------------------------------

export type SceneOrigin = 'synthetic' | 'real_world' | 'empty_frame' | 'tategaki_sfx' | 'scale_stress' | 'diacritics_rtl';

export interface CredibilityBlockSpec {
  id: string;
  sourceText: string;
  lang: string;
  direction?: 'ltr' | 'rtl';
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
  translations: Record<string, string>;
}

export interface CredibilitySceneSpec {
  id: string;
  title: string;
  categoryLabel: string;
  description: string;
  width: number;
  height: number;
  backgroundKind:
    | 'dark_ui_cards'
    | '3d_game_banner'
    | 'manga_screentone'
    | 'rpg_tooltip'
    | 'two_column_doc'
    | 'code_editor'
    | 'visual_novel_hud'
    | 'low_contrast_noisy';
  primaryBgHex: string;
  secondaryBgHex: string;
  accentHex: string;
  sceneOrigin: SceneOrigin;
  assetUrl?: string;
  isEmptyFrame?: boolean;
  blocks: CredibilityBlockSpec[];
}

export const REAL_WORLD_BENCHMARK_SCENES: CredibilitySceneSpec[] = [
  {
    id: 'rw_rpg_quest_hud',
    title: 'RW-1. Real-World PNG: RPG Quest HUD (Ikona Herbu + Minimap + Cień)',
    categoryLabel: 'Real-World PNG • RPG HUD',
    description:
      'Prawdziwy plik PNG z wielowarstwowym tłem 3D, radarem minimapy (bez tekstu), półprzezroczystym panelem zadania i ikoną miecza tuż obok nagłówka.',
    width: 760,
    height: 420,
    backgroundKind: '3d_game_banner',
    primaryBgHex: '#171428',
    secondaryBgHex: '#0c0a09',
    accentHex: '#f59e0b',
    sceneOrigin: 'real_world',
    assetUrl: '/benchmarks/rw_rpg_quest_hud.png',
    blocks: [
      {
        id: 'rw_blk_quest_title',
        sourceText: 'ACT IV: CITADEL OF ASHES',
        lang: 'en',
        tightBounds: { x: 81, y: 47, w: 260, h: 21 },
        safeBounds: { x: 74, y: 40, w: 368, h: 36 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'left',
        textColor: '#fbbf24',
        bgColor: '#1a1512',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          GoogleFree: 'AKT IV: CYTADELA POPIOŁÓW',
        },
      },
      {
        id: 'rw_blk_quest_desc',
        sourceText: 'Break the obsidian seal before\nthe Wardens awaken the titan.',
        lang: 'en',
        tightBounds: { x: 81, y: 98, w: 234, h: 42 },
        safeBounds: { x: 74, y: 90, w: 368, h: 66 },
        fontSize: 16,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#e7e5e4',
        bgColor: '#1a1512',
        translations: {
          GoogleFree: 'Złam obsydianową pieczęć,\nzanim Strażnicy obudzą tytana.',
        },
      },
      {
        id: 'rw_blk_quest_prompt',
        sourceText: 'HOLD [F] TO TRACK QUEST',
        lang: 'en',
        tightBounds: { x: 142, y: 317, w: 212, h: 21 },
        safeBounds: { x: 78, y: 309, w: 340, h: 36 },
        fontSize: 15,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#fef08a',
        bgColor: '#292018',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          GoogleFree: 'PRZYTRZYMAJ [F], ABY ŚLEDZIĆ MISJĘ',
        },
      },
    ],
  },
  {
    id: 'rw_manga_screentone_spread',
    title: 'RW-2. Real-World PNG: Manga Screentone & Linie Prędkości (JA)',
    categoryLabel: 'Real-World PNG • Manga JA',
    description:
      'Prawdziwy plik PNG strony mangi z gęstymi liniami akcji, rastrem halftone i dwoma dymkami dialogowymi + ramką tytułu rozdziału.',
    width: 760,
    height: 420,
    backgroundKind: 'manga_screentone',
    primaryBgHex: '#f4f4f0',
    secondaryBgHex: '#e2e8f0',
    accentHex: '#f59e0b',
    sceneOrigin: 'real_world',
    assetUrl: '/benchmarks/rw_manga_screentone_spread.png',
    blocks: [
      {
        id: 'rw_blk_manga_shout',
        sourceText: '逃げ場はないぞ！\nここで決着をつける！',
        lang: 'ja',
        tightBounds: { x: 96, y: 62, w: 200, h: 46 },
        safeBounds: { x: 76, y: 50, w: 240, h: 70 },
        fontSize: 17,
        isBold: true,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'center',
        textColor: '#111827',
        bgColor: '#ffffff',
        translations: {
          GoogleFree: 'Nie masz dokąd uciec!\nZakończymy to tutaj!',
        },
      },
      {
        id: 'rw_blk_manga_whisper',
        sourceText: 'まさか…封印が\n解け始めたのか！？',
        lang: 'ja',
        tightBounds: { x: 498, y: 159, w: 152, h: 42 },
        safeBounds: { x: 468, y: 148, w: 214, h: 66 },
        fontSize: 16,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'center',
        textColor: '#18181b',
        bgColor: '#ffffff',
        translations: {
          GoogleFree: 'Niemożliwe… czy pieczęć\nzaczęła pękać!?',
        },
      },
      {
        id: 'rw_blk_manga_caption',
        sourceText: '第十二話：紅蓮の覚醒',
        lang: 'ja',
        tightBounds: { x: 56, y: 342, w: 164, h: 21 },
        safeBounds: { x: 46, y: 334, w: 336, h: 38 },
        fontSize: 15,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#f8fafc',
        bgColor: '#18181b',
        translations: {
          GoogleFree: 'Rozdział 12: Przebudzenie Szkarłatu',
        },
      },
    ],
  },
  {
    id: 'rw_arpg_inventory_glass',
    title: 'RW-3. Real-World PNG: Karta Ekwipunku ARPG (Półprzezroczysty HUD + Przeplot)',
    categoryLabel: 'Real-World PNG • Loot ARPG',
    description:
      'Prawdziwy plik PNG z kartą przedmiotu na przeplotowanym tle, ikoną runicznego ostrza obok tytułu oraz dwuliniowymi statystykami i opisem fabularnym.',
    width: 760,
    height: 420,
    backgroundKind: 'rpg_tooltip',
    primaryBgHex: '#311b47',
    secondaryBgHex: '#07090e',
    accentHex: '#a855f7',
    sceneOrigin: 'real_world',
    assetUrl: '/benchmarks/rw_arpg_inventory_glass.png',
    blocks: [
      {
        id: 'rw_blk_item_name',
        sourceText: 'RIMEFANG ANCESTRAL BLADE',
        lang: 'en',
        tightBounds: { x: 246, y: 56, w: 282, h: 22 },
        safeBounds: { x: 236, y: 48, w: 372, h: 40 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'left',
        textColor: '#c084fc',
        bgColor: '#131722',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          GoogleFree: 'PRADAWNE OSTRZE SZRONU',
        },
      },
      {
        id: 'rw_blk_item_stats',
        sourceText: '+38% Critical Strike Damage to Chilled Foes\n+14% Cooldown Reduction',
        lang: 'en',
        tightBounds: { x: 186, y: 146, w: 328, h: 44 },
        safeBounds: { x: 174, y: 136, w: 452, h: 72 },
        fontSize: 16,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#93c5fd',
        bgColor: '#131722',
        translations: {
          GoogleFree: '+38% obrażeń krytycznych przeciw wychłodzonym\n+14% skrócenia czasu odnowienia',
        },
      },
      {
        id: 'rw_blk_item_lore',
        sourceText: 'Forged beneath the Frozen Peaks to\nshatter the immortal legions.',
        lang: 'en',
        tightBounds: { x: 185, y: 265, w: 222, h: 40 },
        safeBounds: { x: 174, y: 256, w: 452, h: 68 },
        fontSize: 14,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#fbbf24',
        bgColor: '#131722',
        translations: {
          GoogleFree: 'Wykute pod Lodowymi Szczytami,\nby kruszyć nieśmiertelne legiony.',
        },
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// 2. Empty-Frame / False-Positive (Anti-Hallucination) Zero-Text Scenes
// ---------------------------------------------------------------------------

export const EMPTY_FRAME_BENCHMARK_SCENES: CredibilitySceneSpec[] = [
  {
    id: 'empty_hud_chrome_notext',
    title: 'FP-1. Pusta Klatka: Ramki HUD i Ikony Bez Tekstu (Anty-Halucynacje)',
    categoryLabel: 'Pusta Klatka FP • HUD Chrome',
    description:
      'Ekran gry z paskami HP/Mana, radarem minimapy, ikonami miecza/tarczy/mikstury i obramowaniami — dokładnie 0 liter. Sprawdza, czy OCR nie halucynuje fałszywego tekstu ze kształtów UI.',
    width: 760,
    height: 420,
    backgroundKind: '3d_game_banner',
    primaryBgHex: '#0f172a',
    secondaryBgHex: '#1e293b',
    accentHex: '#38bdf8',
    sceneOrigin: 'empty_frame',
    isEmptyFrame: true,
    blocks: [],
  },
  {
    id: 'empty_manga_halftone_notext',
    title: 'FP-2. Pusta Klatka: Raster Halftone i Puste Dymki (Anty-Halucynacje)',
    categoryLabel: 'Pusta Klatka FP • Halftone Manga',
    description:
      'Strona komiksu z gęstym rastrem kropek screentone, dynamicznymi liniami prędkości i pustymi obrysami dymków — 0 znaków tekstu. Bada podatność na fałszywe detekcje.',
    width: 760,
    height: 420,
    backgroundKind: 'manga_screentone',
    primaryBgHex: '#f4f4f0',
    secondaryBgHex: '#e4e4dc',
    accentHex: '#18181b',
    sceneOrigin: 'empty_frame',
    isEmptyFrame: true,
    blocks: [],
  },
];

export interface EmptyFrameFpEvaluation {
  sceneId: string;
  sceneTitle: string;
  hallucinatedLinesCount: number;
  hallucinatedCharsCount: number;
  hallucinatedFragments: string[];
  falsePositiveDetected: boolean;
  /** 100 = 0 hallucinations; penalized sharply for spurious lines/characters */
  falsePositiveScore: number;
}

export function evaluateEmptyFrameFalsePositives(params: {
  sceneId: string;
  sceneTitle: string;
  lines?: readonly { text: string }[] | null;
  recognizedText?: string | null;
}): EmptyFrameFpEvaluation {
  const nonEmptyLines = (params.lines || [])
    .map((l) => (l.text || '').trim())
    .filter((t) => t.length > 0);
  const rawJoined = (params.recognizedText || '').trim();
  const fallbackLines =
    nonEmptyLines.length > 0
      ? nonEmptyLines
      : rawJoined
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);

  const hallucinatedLinesCount = fallbackLines.length;
  const hallucinatedCharsCount = fallbackLines.reduce(
    (sum, ln) => sum + ln.replace(/\s+/g, '').length,
    0
  );
  const falsePositiveDetected =
    hallucinatedLinesCount > 0 || hallucinatedCharsCount > 0;

  const falsePositiveScore = falsePositiveDetected
    ? Math.max(
        0,
        Math.round(100 - hallucinatedLinesCount * 24 - hallucinatedCharsCount * 2.5)
      )
    : 100;

  return {
    sceneId: params.sceneId,
    sceneTitle: params.sceneTitle,
    hallucinatedLinesCount,
    hallucinatedCharsCount,
    hallucinatedFragments: fallbackLines.slice(0, 6),
    falsePositiveDetected,
    falsePositiveScore,
  };
}

export interface EmptyFrameProfileStats {
  emptyFrameTestedCount: number;
  falsePositiveCount: number;
  falsePositiveRatePct: number;
  emptyFrameCleanScore: number | null;
}

export function aggregateEmptyFrameStats(
  recordedScenes:
    | Record<
        string,
        {
          success?: boolean;
          recognizedText?: string;
          lines?: readonly { text: string }[];
        }
      >
    | undefined
    | null,
  emptyScenes: readonly Pick<CredibilitySceneSpec, 'id' | 'title'>[] = EMPTY_FRAME_BENCHMARK_SCENES
): EmptyFrameProfileStats {
  if (!recordedScenes) {
    return {
      emptyFrameTestedCount: 0,
      falsePositiveCount: 0,
      falsePositiveRatePct: 0,
      emptyFrameCleanScore: null,
    };
  }

  let emptyFrameTestedCount = 0;
  let falsePositiveCount = 0;
  let scoreSum = 0;

  for (const sc of emptyScenes) {
    const raw = recordedScenes[sc.id];
    if (!raw || !raw.success) continue;
    emptyFrameTestedCount++;
    const ev = evaluateEmptyFrameFalsePositives({
      sceneId: sc.id,
      sceneTitle: sc.title,
      lines: raw.lines,
      recognizedText: raw.recognizedText,
    });
    if (ev.falsePositiveDetected) {
      falsePositiveCount++;
    }
    scoreSum += ev.falsePositiveScore;
  }

  if (emptyFrameTestedCount === 0) {
    return {
      emptyFrameTestedCount: 0,
      falsePositiveCount: 0,
      falsePositiveRatePct: 0,
      emptyFrameCleanScore: null,
    };
  }

  return {
    emptyFrameTestedCount,
    falsePositiveCount,
    falsePositiveRatePct: Math.round(
      (falsePositiveCount / emptyFrameTestedCount) * 100
    ),
    emptyFrameCleanScore: Math.round(scoreSum / emptyFrameTestedCount),
  };
}

// ---------------------------------------------------------------------------
// 3. True End-to-End Pipeline Benchmark (OCR -> Cleaner -> Translator -> LayoutSolver)
// ---------------------------------------------------------------------------

export interface E2eBlockPipelineDetail {
  blockId: string;
  groundTruthSource: string;
  rawOcrText: string;
  cleanedOcrText: string;
  groundTruthTranslation: string;
  e2eTranslatedText: string;
  ocrAccuracyPct: number;
  chrfVsRefPct: number;
  safeOverflowPct: number;
  solvedFontSizePx: number;
  droppedByOcr: boolean;
}

export interface E2ePipelineBenchmarkResult {
  sceneId: string;
  sceneTitle: string;
  sceneOrigin: SceneOrigin;
  ocrEngineId: string;
  translatorId: string;
  testedAt: string;
  ocrDurationMs: number;
  translateDurationMs: number;
  totalDurationMs: number;
  blocksTotal: number;
  blocksRecognized: number;
  avgOcrAccuracyPct: number;
  e2eTranslationChrfPct: number;
  avgOverflowPct: number;
  e2eScore: number;
  blocks: E2eBlockPipelineDetail[];
}

export function evaluateE2ePipelineRun(params: {
  scene: Pick<CredibilitySceneSpec, 'id' | 'title' | 'sceneOrigin' | 'blocks'>;
  ocrEngineId: string;
  translatorId: string;
  ocrLines: readonly OcrLineLike[];
  ocrDurationMs: number;
  translateDurationMs: number;
  translatedByBlockId: Record<string, string>;
}): E2ePipelineBenchmarkResult {
  const { scene, ocrEngineId, translatorId, ocrLines, translatedByBlockId } = params;
  const matchReport = matchOcrLinesToBlocks(scene.blocks, ocrLines);

  const details: E2eBlockPipelineDetail[] = [];
  let sumOcrAcc = 0;
  let sumChrf = 0;
  let sumOverflow = 0;
  let recognizedBlocks = 0;

  for (const gt of scene.blocks) {
    const agg = matchReport.matchesByBlockId[gt.id];
    const rawOcrText = agg?.recognizedText?.trim() || '';
    const cleanedOcrText = cleanOcrTextVisiglot(rawOcrText).cleaned;
    const droppedByOcr = cleanedOcrText.length === 0;
    if (!droppedByOcr) recognizedBlocks++;

    const ocrAccuracyPct = droppedByOcr
      ? 0
      : Math.max(0, Number((100 - calcCerPct(cleanedOcrText, gt.sourceText)).toFixed(1)));

    const groundTruthTranslation =
      gt.translations[translatorId] ||
      gt.translations.GoogleFree ||
      Object.values(gt.translations)[0] ||
      gt.sourceText;

    const e2eTranslatedText = droppedByOcr
      ? ''
      : (translatedByBlockId[gt.id] || '').trim();

    const chrfVsRefPct = droppedByOcr || !e2eTranslatedText
      ? 0
      : calcChrfPct(e2eTranslatedText, groundTruthTranslation);

    const detectedRect = agg?.unionRect ?? {
      x: gt.tightBounds.x,
      y: gt.tightBounds.y,
      w: Math.max(12, gt.tightBounds.w),
      h: Math.max(8, gt.tightBounds.h),
    };
    const safeBounds = agg?.realSafeBounds ?? gt.safeBounds;

    const solved = solveBlockLayout(
      {
        text: cleanedOcrText || gt.sourceText,
        x: detectedRect.x,
        y: detectedRect.y,
        width: detectedRect.w,
        height: detectedRect.h,
        words: [],
        translated_text: e2eTranslatedText || cleanedOcrText || gt.sourceText,
        text_color: gt.textColor,
        bg_color: gt.bgColor,
        font_size: gt.fontSize,
        is_bold: gt.isBold,
        line_count: gt.lineCount,
        tight_bounds: agg?.realTightBounds ?? detectedRect,
        safe_bounds: safeBounds,
        block_kind: gt.blockKind,
        alignment: gt.alignment,
        inpaint_bounds: agg?.realInpaintBounds ?? detectedRect,
      },
      0
    );

    const safeOverflowPct = droppedByOcr
      ? 0
      : calcRectOverflowPct(solved.renderBox, safeBounds);

    sumOcrAcc += ocrAccuracyPct;
    sumChrf += chrfVsRefPct;
    sumOverflow += safeOverflowPct;

    details.push({
      blockId: gt.id,
      groundTruthSource: gt.sourceText,
      rawOcrText,
      cleanedOcrText,
      groundTruthTranslation,
      e2eTranslatedText,
      ocrAccuracyPct,
      chrfVsRefPct,
      safeOverflowPct,
      solvedFontSizePx: solved.fontSizePx,
      droppedByOcr,
    });
  }

  const totalBlocks = Math.max(1, scene.blocks.length);
  const avgOcrAccuracyPct = Number((sumOcrAcc / totalBlocks).toFixed(1));
  const e2eTranslationChrfPct = Number((sumChrf / totalBlocks).toFixed(1));
  const avgOverflowPct = Number((sumOverflow / totalBlocks).toFixed(1));
  const recallPct = Math.round((recognizedBlocks / totalBlocks) * 100);

  const e2eScore = Math.max(
    0,
    Math.min(
      100,
      Number(
        (
          e2eTranslationChrfPct * 0.45 +
          avgOcrAccuracyPct * 0.30 +
          recallPct * 0.15 +
          Math.max(0, 100 - avgOverflowPct) * 0.10
        ).toFixed(1)
      )
    )
  );

  return {
    sceneId: scene.id,
    sceneTitle: scene.title,
    sceneOrigin: scene.sceneOrigin || 'synthetic',
    ocrEngineId,
    translatorId,
    testedAt: new Date().toISOString(),
    ocrDurationMs: Math.round(params.ocrDurationMs),
    translateDurationMs: Math.round(params.translateDurationMs),
    totalDurationMs: Math.round(params.ocrDurationMs + params.translateDurationMs),
    blocksTotal: scene.blocks.length,
    blocksRecognized: recognizedBlocks,
    avgOcrAccuracyPct,
    e2eTranslationChrfPct,
    avgOverflowPct,
    e2eScore,
    blocks: details,
  };
}

// ---------------------------------------------------------------------------
// 4a. Multi-line Contextual Dialogue Packs (Pronoun/Gender, Register, Terms)
// ---------------------------------------------------------------------------

export interface ContextualDialogueTurn {
  index: number;
  speaker: string;
  sourceText: string;
  referenceTranslation: string;
  expectedGenderMarkers?: string[];
  forbiddenWrongGenderMarkers?: string[];
  expectedRegisterTerms?: string[];
  forbiddenRegisterTerms?: string[];
  requiredGlossaryTerms?: string[];
}

export interface ContextualDialoguePack {
  id: string;
  title: string;
  description: string;
  sourceLang: string;
  targetLang: string;
  lineCharLimit: number;
  focusRule: string;
  turns: ContextualDialogueTurn[];
}

export const CONTEXTUAL_DIALOGUE_PACKS: ContextualDialoguePack[] = [
  {
    id: 'ctx_fem_commander_gender',
    title: 'Dialog RPG (5 linii): Ciągłość Płci Żeńskiej Dowódczyni Lyry (EN → PL)',
    description:
      'Pierwsza linia przedstawia kobietę (Commander Lyra), a kolejne 4 używają „I / my” w 1. osobie. Bez pamięci kontekstu tłumacze gubią rodzaj żeński i wracają do form męskich (np. „byłem” zamiast „byłam”).',
    sourceLang: 'en',
    targetLang: 'pl',
    lineCharLimit: 72,
    focusRule: 'Spójność rodzaju żeńskiego (Lyra -> byłam / gotowa / powiedziałam)',
    turns: [
      {
        index: 1,
        speaker: 'Narrator',
        sourceText: 'Commander Lyra knelt beside the shattered gate, gripping her frost blade.',
        referenceTranslation: 'Dowódczyni Lyra uklękła przy strzaskanej bramie, ściskając swoje ostrze mrozu.',
        expectedGenderMarkers: ['uklękła|klęknęła|dowódczyni'],
        forbiddenWrongGenderMarkers: ['ukląkł', 'dowódca lyra klęknął'],
      },
      {
        index: 2,
        speaker: 'Lyra',
        sourceText: '"I was stationed at the eastern watchtower before the siege began."',
        referenceTranslation: '„Byłam rozstawiona na wschodniej strażnicy, zanim rozpoczęło się oblężenie.”',
        expectedGenderMarkers: ['byłam|stacjonowałam|zostałam|pełniłam'],
        forbiddenWrongGenderMarkers: ['byłem', 'stacjonowałem', 'zostałem', 'pełniłem'],
      },
      {
        index: 3,
        speaker: 'Lyra',
        sourceText: '"I warned the council, yet nobody listened to me."',
        referenceTranslation: '„Ostrzegałam radę, ale nikt mnie nie posłuchał.”',
        expectedGenderMarkers: ['ostrzegałam|ostrzegłam'],
        forbiddenWrongGenderMarkers: ['ostrzegałem', 'ostrzegłem'],
      },
      {
        index: 4,
        speaker: 'Lyra',
        sourceText: '"I am ready to descend into the crypt alone."',
        referenceTranslation: '„Jestem gotowa zejść do krypty sama.”',
        expectedGenderMarkers: ['gotowa|sama'],
        forbiddenWrongGenderMarkers: ['gotowy', 'sam '],
      },
      {
        index: 5,
        speaker: 'Lyra',
        sourceText: '"If I fall tonight, tell my sister I kept my oath."',
        referenceTranslation: '„Jeśli polegnę tej nocy, powiedz mojej siostrze, że dotrzymałam przysięgi.”',
        expectedGenderMarkers: ['dotrzymałam|spełniłam'],
        forbiddenWrongGenderMarkers: ['dotrzymałem', 'spełniłem'],
      },
    ],
  },
  {
    id: 'ctx_polite_keigo_register',
    title: 'Dwór & Keigo (4 linie): Spójność Rejestru Grzecznościowego (JA → PL)',
    description:
      'Giermek zwraca się z szacunkiem do Pana/Dowódcy przez 4 kolejne kwestie. Wykrywa skoki rejestru (raz „Pan / Wasza Wysokość”, raz potoczne „ty”).',
    sourceLang: 'ja',
    targetLang: 'pl',
    lineCharLimit: 68,
    focusRule: 'Spójny rejestr formalny / grzecznościowy (bez skoków Pan ↔ ty)',
    turns: [
      {
        index: 1,
        speaker: 'Vassal',
        sourceText: '団長殿、敵の先遣隊が北門に迫っております。',
        referenceTranslation: 'Panie Dowódco, awangarda wroga zbliża się do północnej bramy.',
        expectedRegisterTerms: ['panie|dowódco|mistrzu|komandorze'],
        requiredGlossaryTerms: ['bram'],
      },
      {
        index: 2,
        speaker: 'Vassal',
        sourceText: 'お命じいただければ、直ちに部隊を率いて出陣いたします。',
        referenceTranslation: 'Jeśli Pan rozkaże, natychmiast poprowadzę oddział do wymarszu.',
        expectedRegisterTerms: ['pan|pań|wasz|rozkaże|rozkaz'],
        forbiddenRegisterTerms: ['rozkazujesz', 'każesz mi'],
      },
      {
        index: 3,
        speaker: 'Vassal',
        sourceText: 'どうかご無理はなさらないでください。',
        referenceTranslation: 'Proszę, niech Pan się nadmiernie nie przemęcza.',
        expectedRegisterTerms: ['proszę|pan|niech'],
        forbiddenRegisterTerms: ['nie przemęczaj się', 'nie przesadzaj'],
      },
      {
        index: 4,
        speaker: 'Vassal',
        sourceText: 'この剣に懸けて、必ずや城をお守りいたします。',
        referenceTranslation: 'Przysięgam na ten miecz, że z pewnością obronię Pański zamek.',
        expectedRegisterTerms: ['pań|pan|zamek'],
        requiredGlossaryTerms: ['miecz|zamek|obroni'],
      },
    ],
  },
  {
    id: 'ctx_arpg_terminology_chain',
    title: 'Lore ARPG (4 linie): Spójność Terminologii Własnej Między Linijkami (EN → PL)',
    description:
      'Termin „Blighted Core” i „Riftgate” pojawiają się wielokrotnie w 4 linijkach dialogu. Test sprawdza, czy tłumacz zachowuje tę samą nazwę zamiast tłumaczyć ją raz jako „Zaraza”, raz „Zepsucie”.',
    sourceLang: 'en',
    targetLang: 'pl',
    lineCharLimit: 72,
    focusRule: 'Jednolity glosariusz Blighted Core + Riftgate przez cały dialog',
    turns: [
      {
        index: 1,
        speaker: 'Archmage',
        sourceText: 'The Blighted Core beneath the Riftgate is losing stability.',
        referenceTranslation: 'Spaczony Rdzeń pod Bramą Szczeliny traci stabilność.',
        requiredGlossaryTerms: ['rdze|jądr', 'bram|wrt|szczelin'],
      },
      {
        index: 2,
        speaker: 'Scout',
        sourceText: 'Can we seal the Riftgate before the Blighted Core ruptures?',
        referenceTranslation: 'Czy możemy zapieczętować Bramę Szczeliny, zanim Spaczony Rdzeń pęknie?',
        requiredGlossaryTerms: ['zapieczęt|zamkn', 'rdze|jądr', 'bram|szczelin'],
      },
      {
        index: 3,
        speaker: 'Archmage',
        sourceText: 'Only if you carry the Frostbane prism straight to the Blighted Core.',
        referenceTranslation: 'Tylko jeśli zaniesiesz pryzmat Mroźnej Zguby prosto do Spaczonego Rdzenia.',
        requiredGlossaryTerms: ['pryzmat', 'rdzen|jądr'],
      },
      {
        index: 4,
        speaker: 'Scout',
        sourceText: 'Understood. Hold the Riftgate until I neutralize the core.',
        referenceTranslation: 'Zrozumiano. Utrzymaj Bramę Szczeliny, dopóki nie zneutralizuję rdzenia.',
        requiredGlossaryTerms: ['bram|szczelin', 'rdzen|jądr'],
      },
    ],
  },
];

export interface ContextualDialogueTurnEval {
  index: number;
  speaker: string;
  sourceText: string;
  translatedText: string;
  referenceTranslation: string;
  chrfScore: number;
  genderOk: boolean;
  registerOk: boolean;
  termsOk: boolean;
  issues: string[];
}

export interface ContextualDialogueEvaluation {
  packId: string;
  translatorId: string;
  testedAt: string;
  durationMs: number;
  lineAlignmentPct: number;
  avgChrfPct: number;
  genderConsistencyPct: number;
  registerConsistencyPct: number;
  terminologyConsistencyPct: number;
  compositeScore: number;
  turns: ContextualDialogueTurnEval[];
  alignmentError: string | null;
}

function matchesAnyPatternGroup(textLower: string, groups: string[]): { hits: number; total: number } {
  let hits = 0;
  for (const grp of groups) {
    const alts = grp.toLowerCase().split('|').map((s) => s.trim()).filter(Boolean);
    if (alts.some((alt) => textLower.includes(alt))) hits++;
  }
  return { hits, total: groups.length };
}

export function evaluateContextualDialoguePack(params: {
  pack: ContextualDialoguePack;
  translatorId: string;
  rawResponse: string;
  durationMs: number;
}): ContextualDialogueEvaluation {
  const { pack, translatorId, rawResponse, durationMs } = params;
  const parsed = parseSubtitleChunkResponse(rawResponse, pack.turns.length);

  const lineAlignmentPct = parsed.aligned
    ? 100
    : Math.max(
        0,
        Math.round(
          (1 - Math.abs(parsed.lines.length - pack.turns.length) / Math.max(1, pack.turns.length)) * 60
        )
      );

  let chrfSum = 0;
  let genderChecks = 0;
  let genderPass = 0;
  let registerChecks = 0;
  let registerPass = 0;
  let termChecks = 0;
  let termPass = 0;

  const turnEvals: ContextualDialogueTurnEval[] = [];

  for (let i = 0; i < pack.turns.length; i++) {
    const turn = pack.turns[i];
    const hyp = (parsed.lines[i] || '').trim();
    const hypLower = ` ${hyp.toLowerCase()} `;
    const chrfScore = hyp ? calcChrfPct(hyp, turn.referenceTranslation) : 0;
    chrfSum += chrfScore;

    const issues: string[] = [];

    let genderOk = true;
    if (turn.expectedGenderMarkers && turn.expectedGenderMarkers.length > 0) {
      genderChecks++;
      const expRes = matchesAnyPatternGroup(hypLower, turn.expectedGenderMarkers);
      const wrongHit = (turn.forbiddenWrongGenderMarkers || []).some((m) =>
        hypLower.includes(m.toLowerCase())
      );
      if (!hyp || wrongHit || expRes.hits === 0) {
        genderOk = false;
        issues.push(
          wrongHit
            ? 'Błąd płci gramatycznej (forma męska zamiast żeńskiej)'
            : 'Brak oczekiwanego znacznika rodzaju żeńskiego'
        );
      } else {
        genderPass++;
      }
    }

    let registerOk = true;
    if (
      (turn.expectedRegisterTerms && turn.expectedRegisterTerms.length > 0) ||
      (turn.forbiddenRegisterTerms && turn.forbiddenRegisterTerms.length > 0)
    ) {
      registerChecks++;
      const expReg = matchesAnyPatternGroup(hypLower, turn.expectedRegisterTerms || []);
      const badReg = (turn.forbiddenRegisterTerms || []).some((m) =>
        hypLower.includes(m.toLowerCase())
      );
      const needsExp = (turn.expectedRegisterTerms?.length ?? 0) > 0;
      if (!hyp || badReg || (needsExp && expReg.hits === 0)) {
        registerOk = false;
        issues.push('Niespójny rejestr grzecznościowy (zmiana formy Pan ↔ ty)');
      } else {
        registerPass++;
      }
    }

    let termsOk = true;
    if (turn.requiredGlossaryTerms && turn.requiredGlossaryTerms.length > 0) {
      const trRes = matchesAnyPatternGroup(hypLower, turn.requiredGlossaryTerms);
      termChecks += trRes.total;
      termPass += trRes.hits;
      if (trRes.hits < trRes.total) {
        termsOk = false;
        issues.push(`Brak spójnej terminologii (${trRes.hits}/${trRes.total})`);
      }
    }

    turnEvals.push({
      index: turn.index,
      speaker: turn.speaker,
      sourceText: turn.sourceText,
      translatedText: hyp,
      referenceTranslation: turn.referenceTranslation,
      chrfScore,
      genderOk,
      registerOk,
      termsOk,
      issues,
    });
  }

  const totalTurns = Math.max(1, pack.turns.length);
  const avgChrfPct = Number((chrfSum / totalTurns).toFixed(1));
  const genderConsistencyPct =
    genderChecks > 0 ? Math.round((genderPass / genderChecks) * 100) : 100;
  const registerConsistencyPct =
    registerChecks > 0 ? Math.round((registerPass / registerChecks) * 100) : 100;
  const terminologyConsistencyPct =
    termChecks > 0 ? Math.round((termPass / termChecks) * 100) : 100;

  const consistencyAvg =
    (genderConsistencyPct + registerConsistencyPct + terminologyConsistencyPct) / 3;

  const compositeScore = Math.max(
    0,
    Math.min(
      100,
      Number(
        (
          consistencyAvg * 0.45 +
          avgChrfPct * 0.35 +
          lineAlignmentPct * 0.20
        ).toFixed(1)
      )
    )
  );

  return {
    packId: pack.id,
    translatorId,
    testedAt: new Date().toISOString(),
    durationMs: Math.round(durationMs),
    lineAlignmentPct,
    avgChrfPct,
    genderConsistencyPct,
    registerConsistencyPct,
    terminologyConsistencyPct,
    compositeScore,
    turns: turnEvals,
    alignmentError: parsed.error,
  };
}

// ---------------------------------------------------------------------------
// 4b. LLM-as-a-Judge Evaluation Prompt & Parser
// ---------------------------------------------------------------------------

export interface LlmJudgeEvaluation {
  sampleId: string;
  engineId: string;
  judgeModel: string;
  /** 1..5 */
  fidelityScore: number;
  /** 1..5 */
  naturalnessScore: number;
  criticalErrors: string[];
  verdict: string;
  /** Normalized 0..100 score after penalties for critical meaning/polarity errors */
  judgeScore100: number;
  evaluatedAt: string;
  rawResponse?: string;
}

export function buildLlmJudgePrompt(params: {
  sourceLang: string;
  targetLang: string;
  sourceText: string;
  referenceTranslation: string;
  candidateTranslation: string;
  engineId: string;
}): string {
  return [
    'Jesteś rygorystycznym audytorem jakości tłumaczeń gier, napisów i UI (LLM-as-a-Judge).',
    'Oceń poniższy przekład kandydata względem oryginału oraz referencji człowieka.',
    'Zwróć WYŁĄCZNIE poprawny obiekt JSON bez żadnego dodatkowego tekstu ani komentarza:',
    '{"fidelity": <int 1-5>, "naturalness": <int 1-5>, "criticalErrors": [<string po polsku jeśli są błędy znaczenia, odwrócenia sensu/przeczenia, zgubione tagi/liczby lub halucynacje>], "verdict": "<krótka ocena 1 zdanie po polsku>"}',
    '',
    `Język źródłowy: ${params.sourceLang}`,
    `Język docelowy: ${params.targetLang}`,
    `Silnik kandydata: ${params.engineId}`,
    `Oryginał: ${params.sourceText}`,
    `Referencja wzorcowa: ${params.referenceTranslation}`,
    `Tłumaczenie kandydata: ${params.candidateTranslation}`,
  ].join('\n');
}

function clamp1to5(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 3;
  return Math.max(1, Math.min(5, Math.round(num)));
}

export function parseLlmJudgeResponse(
  rawResponse: string,
  meta: { sampleId: string; engineId: string; judgeModel: string }
): LlmJudgeEvaluation {
  const trimmed = (rawResponse || '').trim();
  if (!trimmed) {
    throw new Error('Pusta odpowiedź z modelu LLM-as-a-Judge.');
  }

  let jsonCandidate = trimmed;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    jsonCandidate = fenced[1].trim();
  } else {
    const startIdx = trimmed.indexOf('{');
    const endIdx = trimmed.lastIndexOf('}');
    if (startIdx >= 0 && endIdx > startIdx) {
      jsonCandidate = trimmed.slice(startIdx, endIdx + 1);
    }
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonCandidate) as Record<string, unknown>;
  } catch {
    throw new Error('Nie udało się sparsować odpowiedzi JSON sędziego LLM.');
  }

  const fidelityScore = clamp1to5(parsed.fidelity);
  const naturalnessScore = clamp1to5(parsed.naturalness);
  const criticalErrors = Array.isArray(parsed.criticalErrors)
    ? parsed.criticalErrors
        .map((e) => String(e || '').trim())
        .filter(Boolean)
        .slice(0, 6)
    : [];
  const verdict = String(parsed.verdict || '').trim() || 'Brak słownego uzasadnienia';

  const base100 = ((fidelityScore * 0.55 + naturalnessScore * 0.45) / 5) * 100;
  const penalty = Math.min(40, criticalErrors.length * 14);
  const judgeScore100 = Math.max(0, Math.min(100, Math.round(base100 - penalty)));

  return {
    sampleId: meta.sampleId,
    engineId: meta.engineId,
    judgeModel: meta.judgeModel,
    fidelityScore,
    naturalnessScore,
    criticalErrors,
    verdict,
    judgeScore100,
    evaluatedAt: new Date().toISOString(),
    rawResponse: trimmed,
  };
}

// ---------------------------------------------------------------------------
// 4c. Split Translation Score: Quality on Tested Pairs vs Completeness
// ---------------------------------------------------------------------------

export interface SplitTranslatorScores {
  /** Arithmetic mean quality over supported/succeeded samples only (0..100, independent of sample count coverage) */
  supportedQualityScore: number;
  /** Completeness percentage (testedCount / totalCount * 100) */
  completenessPct: number;
  testedCount: number;
  totalCount: number;
}

export function computeSplitTranslatorScores(params: {
  compositeScores: readonly number[];
  testedCount: number;
  totalCount: number;
}): SplitTranslatorScores {
  const safeTotal = Math.max(1, params.totalCount);
  const validScores = params.compositeScores.filter((v) => Number.isFinite(v));
  const supportedQualityScore =
    validScores.length > 0
      ? Number(
          (
            validScores.reduce((acc, v) => acc + v, 0) / validScores.length
          ).toFixed(1)
        )
      : 0;
  const completenessPct = Math.min(
    100,
    Math.max(0, Math.round((params.testedCount / safeTotal) * 100))
  );

  return {
    supportedQualityScore,
    completenessPct,
    testedCount: params.testedCount,
    totalCount: params.totalCount,
  };
}

// ---------------------------------------------------------------------------
// 5. Real-World PNG OCR Scoring & Dictionary / Cross-Language Corpora
// ---------------------------------------------------------------------------

export interface RealWorldOcrEvaluation {
  testedCount: number;
  realWorldScore: number;
  avgTextAccuracy: number;
  avgIoU: number;
}

export function evaluateRealWorldOcrSceneScores(
  rawScenes:
    | Record<
        string,
        {
          success: boolean;
          recognizedText: string;
          lines?: OcrLineLike[];
        }
      >
    | undefined,
  deps: {
    computeIoU: (a: Rect, b: Rect) => number;
    findPlainAcc: (gtText: string, plainLines: string[], fullText: string) => number;
  }
): RealWorldOcrEvaluation {
  if (!rawScenes) {
    return { testedCount: 0, realWorldScore: 0, avgTextAccuracy: 0, avgIoU: 0 };
  }

  let testedCount = 0;
  let totalAccSum = 0;
  let totalBlocksCount = 0;
  let iouSum = 0;
  let boxedCount = 0;

  for (const scene of REAL_WORLD_BENCHMARK_SCENES) {
    const raw = rawScenes[scene.id];
    if (!raw || !raw.success) continue;
    testedCount++;

    const lines = Array.isArray(raw.lines) ? raw.lines : [];
    const hasBoxes = lines.length > 0;
    const matchReport = hasBoxes
      ? matchOcrLinesToBlocks(
          scene.blocks.map((b) => ({
            id: b.id,
            sourceText: b.sourceText,
            lang: b.lang,
            tightBounds: b.tightBounds,
            safeBounds: b.safeBounds,
            lineCount: b.lineCount,
          })),
          lines
        )
      : null;

    const plainLines = !hasBoxes
      ? (raw.recognizedText || '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
      : [];

    for (const blk of scene.blocks) {
      totalBlocksCount++;
      let acc = 0;
      if (matchReport) {
        const agg = matchReport.matchesByBlockId[blk.id];
        if (agg && agg.unionRect) {
          acc = Math.max(0, 100 - calcCerPct(agg.recognizedText, blk.sourceText));
          boxedCount++;
          iouSum += deps.computeIoU(agg.unionRect, blk.tightBounds);
        }
      } else if ((raw.recognizedText || '').trim().length > 0) {
        acc = deps.findPlainAcc(blk.sourceText, plainLines, raw.recognizedText);
      }
      totalAccSum += acc;
    }
  }

  if (testedCount === 0 || totalBlocksCount === 0) {
    return { testedCount: 0, realWorldScore: 0, avgTextAccuracy: 0, avgIoU: 0 };
  }

  const avgTextAccuracy = Math.round(totalAccSum / totalBlocksCount);
  const avgIoU = boxedCount > 0 ? Math.round(iouSum / boxedCount) : 0;
  const realWorldScore = boxedCount > 0
    ? Number((avgTextAccuracy * 0.65 + avgIoU * 0.35).toFixed(1))
    : Number((avgTextAccuracy * 0.88).toFixed(1));

  return {
    testedCount,
    realWorldScore,
    avgTextAccuracy,
    avgIoU,
  };
}

export interface ExtendedCorpusSample {
  id: string;
  rawSampleKey: string;
  domain:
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
  sourceText: string;
  sourceLang: string;
  targetLang: string;
  referenceTranslation: string;
  referenceTranslations?: string[];
  requiredTerms: string[];
  maxHudLengthRatio: number;
  notes: string;
}

/**
 * Dedicated corpus for dictionary/headword engines (e.g. Cambridge Dictionary, Linguee Context)
 * so single-word lookups are benchmarked fairly rather than failing sentence-level MT tests.
 */
export const DICTIONARY_BENCHMARK_SAMPLES: ExtendedCorpusSample[] = [
  {
    id: 'dict_ambush',
    rawSampleKey: 'dict_ambush',
    domain: 'rpg_items_tech',
    sourceText: 'ambush',
    sourceLang: 'en',
    targetLang: 'pl',
    referenceTranslation: 'zasadzka',
    referenceTranslations: ['zasadzka', 'czatowanie', 'zrobić zasadzkę'],
    requiredTerms: ['zasadzk'],
    maxHudLengthRatio: 2.4,
    notes: 'Pojedynczy termin RPG / akcji: słownik musi zwrócić hasło „zasadzka” zamiast abstrakcji.',
  },
  {
    id: 'dict_shield',
    rawSampleKey: 'dict_shield',
    domain: 'rpg_items_tech',
    sourceText: 'shield',
    sourceLang: 'en',
    targetLang: 'pl',
    referenceTranslation: 'tarcza',
    referenceTranslations: ['tarcza', 'osłona', 'chronić'],
    requiredTerms: ['tarcz'],
    maxHudLengthRatio: 2.2,
    notes: 'Rzeczownik ekwipunku RPG: tarcza / osłona.',
  },
  {
    id: 'dict_potion',
    rawSampleKey: 'dict_potion',
    domain: 'rpg_items_tech',
    sourceText: 'potion',
    sourceLang: 'en',
    targetLang: 'pl',
    referenceTranslation: 'eliksir',
    referenceTranslations: ['eliksir', 'mikstura', 'napój leczniczy'],
    requiredTerms: ['eliksir'],
    maxHudLengthRatio: 2.2,
    notes: 'Przedmiot alchemiczny w grach fantasy.',
  },
  {
    id: 'dict_resilient',
    rawSampleKey: 'dict_resilient',
    domain: 'rpg_items_tech',
    sourceText: 'resilient',
    sourceLang: 'en',
    targetLang: 'pl',
    referenceTranslation: 'odporny',
    referenceTranslations: ['odporny', 'wytrzymały', 'elastyczny'],
    requiredTerms: ['odporn'],
    maxHudLengthRatio: 2.2,
    notes: 'Przymiotnik cechy postaci / pancerza.',
  },
  {
    id: 'dict_artifact',
    rawSampleKey: 'dict_artifact',
    domain: 'rpg_items_tech',
    sourceText: 'artifact',
    sourceLang: 'en',
    targetLang: 'pl',
    referenceTranslation: 'artefakt',
    referenceTranslations: ['artefakt', 'relikt'],
    requiredTerms: ['artefakt'],
    maxHudLengthRatio: 2.0,
    notes: 'Klasyczny termin RPG / sci-fi.',
  },
];

/**
 * Cross-Language pairs (-> EN / -> DE) to verify translators outside PL-only evaluation,
 * especially Asian -> English pivot quality for Manhua, Manga & Manhwa.
 */
export const CROSS_LANG_TRANSLATION_SAMPLES: ExtendedCorpusSample[] = [
  {
    id: 'cross_zh_en_xianxia',
    rawSampleKey: 'cross_zh_en',
    domain: 'manhua_zh',
    sourceText: '师兄小心，他已经突破到元婴后期了！',
    sourceLang: 'zh',
    targetLang: 'en',
    referenceTranslation: 'Watch out, Senior Brother, he has broken through to the Late Nascent Soul stage!',
    referenceTranslations: [
      'Be careful senior brother, he has already broken through to the late Nascent Soul realm!',
      'Careful Senior Brother, he reached the late Nascent Soul stage!',
    ],
    requiredTerms: ['nascent soul', 'senior'],
    maxHudLengthRatio: 2.3,
    notes: 'Kultywacja Xianxia ZH->EN: poprawne „Nascent Soul” (元婴) oraz zwrot „Senior Brother”.',
  },
  {
    id: 'cross_ja_en_keigo',
    rawSampleKey: 'cross_ja_en',
    domain: 'manga_ja',
    sourceText: '先輩、無茶な戦い方をしたら命がいくつあっても足りませんよ！',
    sourceLang: 'ja',
    targetLang: 'en',
    referenceTranslation: 'Senpai, if you keep fighting so recklessly, even nine lives will not be enough!',
    referenceTranslations: [
      'Senpai, fighting so recklessly will get you killed!',
      'Senior, if you fight that recklessly, no amount of lives will be enough!',
    ],
    requiredTerms: ['reckless'],
    maxHudLengthRatio: 2.2,
    notes: 'Manga JA->EN: zachowanie tonu ostrzeżenia i grzecznościowego Senpai.',
  },
  {
    id: 'cross_ko_en_system',
    rawSampleKey: 'cross_ko_en',
    domain: 'manhwa_ko',
    sourceText: '[시스템 알림] S급 던전 게이트가 개방되었습니다.',
    sourceLang: 'ko',
    targetLang: 'en',
    referenceTranslation: '[System Notice] An S-Rank dungeon gate has been opened.',
    referenceTranslations: [
      '[System] S-Rank Dungeon Gate has opened.',
      '[System Alert] An S-Grade dungeon gate has opened.',
    ],
    requiredTerms: ['system', 'dungeon', 'gate'],
    maxHudLengthRatio: 2.0,
    notes: 'Manhwa System KO->EN: zachowanie nawiasu systemowego [System ...] oraz rangi S.',
  },
  {
    id: 'cross_en_de_hud',
    rawSampleKey: 'cross_en_de',
    domain: 'inplace_game_hud',
    sourceText: 'Hold [SHIFT] + [E] to breach the Vault',
    sourceLang: 'en',
    targetLang: 'de',
    referenceTranslation: 'Halte [SHIFT] + [E] gedrückt, um den Tresor zu knacken',
    referenceTranslations: [
      '[SHIFT] + [E] gedrückt halten, um den Tresor zu öffnen',
      'Halten Sie [SHIFT] + [E], um den Tresor aufzubrechen',
    ],
    requiredTerms: ['[SHIFT]', '[E]', 'tresor'],
    maxHudLengthRatio: 1.5,
    notes: 'Kierunek EN->DE HUD: nienaruszone tokeny klawiszy [SHIFT] + [E] i zwięzłość.',
  },
];
