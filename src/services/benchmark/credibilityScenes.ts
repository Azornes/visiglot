import type { BlockKind, HorizontalAlign, Rect } from '../../types/index.ts';
import { bt } from '../benchmarkI18n.ts';

// ---------------------------------------------------------------------------
// 1. Scene Origins, Real-World Raster PNG Pack & Empty-Frame FP Pack
// ---------------------------------------------------------------------------

export type SceneOrigin =
  | 'synthetic'
  | 'real_world'
  | 'empty_frame'
  | 'tategaki_sfx'
  | 'scale_stress'
  | 'diacritics_rtl';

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
  cleanAssetUrl?: string;
  isEmptyFrame?: boolean;
  blocks: CredibilityBlockSpec[];
}

export const REAL_WORLD_BENCHMARK_SCENES: CredibilitySceneSpec[] = [
  {
    id: 'rw_rpg_quest_hud',
    get title() { return bt('benchmarks.labsMeta.rw_rpg_quest_hud_title'); },
    get categoryLabel() { return bt('benchmarks.labsMeta.rw_rpg_quest_hud_cat'); },
    get description() { return bt('benchmarks.labsMeta.rw_rpg_quest_hud_desc'); },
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
    get title() { return bt('benchmarks.labsMeta.rw_manga_screentone_spread_title'); },
    get categoryLabel() { return bt('benchmarks.labsMeta.rw_manga_screentone_spread_cat'); },
    get description() { return bt('benchmarks.labsMeta.rw_manga_screentone_spread_desc'); },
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
    get title() { return bt('benchmarks.labsMeta.rw_arpg_inventory_glass_title'); },
    get categoryLabel() { return bt('benchmarks.labsMeta.rw_arpg_inventory_glass_cat'); },
    get description() { return bt('benchmarks.labsMeta.rw_arpg_inventory_glass_desc'); },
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
    get title() { return bt('benchmarks.labsMeta.empty_hud_chrome_notext_title'); },
    get categoryLabel() { return bt('benchmarks.labsMeta.empty_hud_chrome_notext_cat'); },
    get description() { return bt('benchmarks.labsMeta.empty_hud_chrome_notext_desc'); },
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
    get title() { return bt('benchmarks.labsMeta.empty_manga_halftone_notext_title'); },
    get categoryLabel() { return bt('benchmarks.labsMeta.empty_manga_halftone_notext_cat'); },
    get description() { return bt('benchmarks.labsMeta.empty_manga_halftone_notext_desc'); },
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
