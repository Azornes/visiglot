import { solveBlockLayout } from '../layoutSolver.ts';
import type { DetectedLine, Rect } from '../types/index.ts';
import {
  cleanOcrTextVisiglot,
  computePlaceholderPreservation,
  matchOcrLinesToBlocks,
  parseSubtitleChunkResponse,
  type GtBlockLike,
  type OcrLineLike,
} from './benchmarkMetrics.ts';
import {
  computeCer,
  computeChrfScore,
  computeRectOverflowPct,
  levenshteinDistance,
} from './benchmark/pureMetrics.ts';
import type { CredibilitySceneSpec } from './benchmarkCredibility.ts';
import { bt } from './benchmarkI18n.ts';

// ---------------------------------------------------------------------------
// 1. Game HUD Multi-Block Batching Benchmark (1 Call vs N Individual Calls)
// ---------------------------------------------------------------------------

export interface HudBatchBlockItem {
  index: number;
  sourceText: string;
  referenceTranslation: string;
  requiredTerms: string[];
  maxHudLengthRatio: number;
}

export interface HudBatchPack {
  id: string;
  title: string;
  sourceLang: string;
  targetLang: string;
  blocks: HudBatchBlockItem[];
}

export interface HudBatchBenchmarkResult {
  packId: string;
  translatorId: string;
  testedAt: string;
  batchDurationMs: number;
  estimatedSingleSumMs: number;
  latencyReductionPct: number;
  rawResponse: string;
  blocksExpected: number;
  blocksParsed: number;
  batchIntegrityPct: number;
  avgChrfPct: number;
  placeholderPreservationPct: number;
  compositeScore: number;
  alignmentError: string | null;
}

export const HUD_BATCH_BENCHMARK_PACKS: HudBatchPack[] = [
  {
    id: 'hud_batch_rpg_6',
    get title() { return bt('benchmarks.labsMeta.hud_batch_rpg_6_title'); },
    sourceLang: 'en',
    targetLang: 'pl',
    blocks: [
      {
        index: 1,
        sourceText: 'HOLD [E] TO LOOT CHEST',
        referenceTranslation: 'PRZYTRZYMAJ [E], ABY OTWORZYĆ SKRZYNIĘ',
        requiredTerms: ['[E]', 'skrzyni'],
        maxHudLengthRatio: 1.75,
      },
      {
        index: 2,
        sourceText: '+18% Critical Strike Chance',
        referenceTranslation: '+18% Szansy na Trafienie Krytyczne',
        requiredTerms: ['+18%', 'krytycz'],
        maxHudLengthRatio: 1.5,
      },
      {
        index: 3,
        sourceText: 'Quest Updated: Citadel Gate',
        referenceTranslation: 'Aktualizacja zadania: Brama Cytadeli',
        requiredTerms: ['bram', 'cytadel'],
        maxHudLengthRatio: 1.5,
      },
      {
        index: 4,
        sourceText: 'Cooldown: %s sec remaining',
        referenceTranslation: 'Odnowienie: pozostało %s s',
        requiredTerms: ['%s'],
        maxHudLengthRatio: 1.4,
      },
      {
        index: 5,
        sourceText: 'Press [TAB] for Inventory',
        referenceTranslation: 'Naciśnij [TAB] dla Ekwipunku',
        requiredTerms: ['[TAB]', 'ekwipun'],
        maxHudLengthRatio: 1.45,
      },
      {
        index: 6,
        sourceText: 'LOW MANA - DRINK POTION',
        referenceTranslation: 'MAŁO MANY - WYPIJ MIKSTURĘ',
        requiredTerms: ['man', 'mikstur'],
        maxHudLengthRatio: 1.5,
      },
    ],
  },
  {
    id: 'hud_batch_scifi_5',
    get title() { return bt('benchmarks.labsMeta.hud_batch_scifi_5_title'); },
    sourceLang: 'en',
    targetLang: 'pl',
    blocks: [
      {
        index: 1,
        sourceText: 'WARNING: SHIELD OFFLINE',
        referenceTranslation: 'OSTRZEŻENIE: TARCZA NIEAKTYWNA',
        requiredTerms: ['tarcz'],
        maxHudLengthRatio: 1.6,
      },
      {
        index: 2,
        sourceText: 'PRESS [R] TO RELOAD (%d/30)',
        referenceTranslation: 'NACIŚNIJ [R], ABY PRZEŁADOWAĆ (%d/30)',
        requiredTerms: ['[R]', '%d/30'],
        maxHudLengthRatio: 1.55,
      },
      {
        index: 3,
        sourceText: 'EVAC ZONE: 120M NORTH',
        referenceTranslation: 'STREFA EWAKUACJI: 120M PÓŁNOC',
        requiredTerms: ['120m', 'ewakuac'],
        maxHudLengthRatio: 1.55,
      },
      {
        index: 4,
        sourceText: 'SPRINT [SHIFT] • CROUCH [CTRL]',
        referenceTranslation: 'SPRINT [SHIFT] • KUCANIE [CTRL]',
        requiredTerms: ['[SHIFT]', '[CTRL]'],
        maxHudLengthRatio: 1.35,
      },
      {
        index: 5,
        sourceText: 'OBJECTIVE: HACK TERMINAL',
        referenceTranslation: 'CEL: ZŁAM TERMINAL',
        requiredTerms: ['terminal'],
        maxHudLengthRatio: 1.4,
      },
    ],
  },
];

export function evaluateHudBatchTranslation(params: {
  pack: HudBatchPack;
  translatorId: string;
  rawResponse: string;
  batchDurationMs: number;
  singleBlockAvgMs: number;
}): HudBatchBenchmarkResult {
  const { pack, translatorId, rawResponse, batchDurationMs, singleBlockAvgMs } = params;
  const parsed = parseSubtitleChunkResponse(rawResponse, pack.blocks.length);

  const batchIntegrityPct = parsed.aligned
    ? 100
    : Math.max(
        0,
        Math.round(
          (1 - Math.abs(parsed.lines.length - pack.blocks.length) / Math.max(1, pack.blocks.length)) * 65
        )
      );

  let chrfSum = 0;
  let placeholderSum = 0;

  for (let i = 0; i < pack.blocks.length; i++) {
    const blk = pack.blocks[i];
    const hyp = (parsed.lines[i] || '').trim();
    const chrf = hyp ? computeChrfScore(hyp, blk.referenceTranslation) : 0;
    const ph = computePlaceholderPreservation(blk.sourceText, hyp);
    chrfSum += chrf;
    placeholderSum += ph.preservationPct;
  }

  const count = Math.max(1, pack.blocks.length);
  const avgChrfPct = Number((chrfSum / count).toFixed(1));
  const placeholderPreservationPct = Math.round(placeholderSum / count);

  const estimatedSingleSumMs = Math.max(1, Math.round(singleBlockAvgMs * pack.blocks.length));
  const latencyReductionPct =
    estimatedSingleSumMs > 0
      ? Number(
          Math.max(-200, Math.min(99, ((estimatedSingleSumMs - batchDurationMs) / estimatedSingleSumMs) * 100)).toFixed(1)
        )
      : 0;

  const compositeScore = Number(
    Math.max(
      0,
      Math.min(100, batchIntegrityPct * 0.55 + avgChrfPct * 0.3 + placeholderPreservationPct * 0.15)
    ).toFixed(1)
  );

  return {
    packId: pack.id,
    translatorId,
    testedAt: new Date().toISOString(),
    batchDurationMs: Math.round(batchDurationMs),
    estimatedSingleSumMs,
    latencyReductionPct,
    rawResponse,
    blocksExpected: pack.blocks.length,
    blocksParsed: parsed.lines.length,
    batchIntegrityPct,
    avgChrfPct,
    placeholderPreservationPct,
    compositeScore,
    alignmentError: parsed.error,
  };
}

// ---------------------------------------------------------------------------
// 2. OCR EU Diacritics (PL/DE/FR), Cyrillic & Arabic RTL Scenes & Metrics
// ---------------------------------------------------------------------------

export const DIACRITICS_RTL_OCR_SCENES: CredibilitySceneSpec[] = [
  {
    id: 'scene_diacritics_eu_pl_de',
    get title() { return bt('benchmarks.labsMeta.scene_diacritics_eu_pl_de_title'); },
    get categoryLabel() { return bt('benchmarks.labsMeta.scene_diacritics_eu_pl_de_cat'); },
    get description() { return bt('benchmarks.labsMeta.scene_diacritics_eu_pl_de_desc'); },
    width: 760,
    height: 420,
    backgroundKind: 'dark_ui_cards',
    primaryBgHex: '#0f172a',
    secondaryBgHex: '#1e293b',
    accentHex: '#38bdf8',
    sceneOrigin: 'diacritics_rtl',
    blocks: [
      {
        id: 'dr_blk_pl_quest',
        sourceText: 'Zażółć gęślą jaźń: Ścieżka Próżności',
        lang: 'pl',
        tightBounds: { x: 48, y: 48, w: 460, h: 26 },
        safeBounds: { x: 36, y: 38, w: 688, h: 46 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'left',
        textColor: '#f8fafc',
        bgColor: '#0f172a',
        translations: {
          GoogleFree: 'Zażółć gęślą jaźń: Ścieżka Próżności',
        },
      },
      {
        id: 'dr_blk_pl_desc',
        sourceText: 'Współrzędne źródła błędu: zwiększ głośność dźwięku\ni przywróć domyślną wielkość czcionki.',
        lang: 'pl',
        tightBounds: { x: 48, y: 112, w: 540, h: 44 },
        safeBounds: { x: 36, y: 100, w: 688, h: 68 },
        fontSize: 14,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#cbd5e1',
        bgColor: '#0f172a',
        translations: {
          GoogleFree: 'Współrzędne źródła błędu: zwiększ głośność dźwięku\ni przywróć domyślną wielkość czcionki.',
        },
      },
      {
        id: 'dr_blk_de_settings',
        sourceText: 'Größere Schriftgröße: Schließen & Übernehmen',
        lang: 'de',
        tightBounds: { x: 48, y: 204, w: 480, h: 24 },
        safeBounds: { x: 36, y: 192, w: 688, h: 48 },
        fontSize: 15,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#bae6fd',
        bgColor: '#1e293b',
        translations: {
          GoogleFree: 'Większy rozmiar czcionki: Zamknij i zastosuj',
        },
      },
      {
        id: 'dr_blk_fr_notice',
        sourceText: 'Paramètres avancés: créer une sauvegarde complète',
        lang: 'fr',
        tightBounds: { x: 48, y: 288, w: 470, h: 22 },
        safeBounds: { x: 36, y: 276, w: 688, h: 46 },
        fontSize: 14,
        isBold: false,
        lineCount: 1,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#e2e8f0',
        bgColor: '#0f172a',
        translations: {
          GoogleFree: 'Ustawienia zaawansowane: utwórz pełną kopię zapasową',
        },
      },
    ],
  },
  {
    id: 'scene_arabic_cyrillic_rtl',
    get title() { return bt('benchmarks.labsMeta.scene_arabic_cyrillic_rtl_title'); },
    get categoryLabel() { return bt('benchmarks.labsMeta.scene_arabic_cyrillic_rtl_cat'); },
    get description() { return bt('benchmarks.labsMeta.scene_arabic_cyrillic_rtl_desc'); },
    width: 760,
    height: 420,
    backgroundKind: '3d_game_banner',
    primaryBgHex: '#111827',
    secondaryBgHex: '#1f2937',
    accentHex: '#a78bfa',
    sceneOrigin: 'diacritics_rtl',
    blocks: [
      {
        id: 'dr_blk_ru_quest',
        sourceText: 'Задание выполнено: Ключ от Цитадели',
        lang: 'ru',
        tightBounds: { x: 84, y: 50, w: 460, h: 26 },
        safeBounds: { x: 72, y: 36, w: 616, h: 52 },
        fontSize: 17,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'left',
        textColor: '#f8fafc',
        bgColor: '#181414',
        translations: {
          GoogleFree: 'Zadanie ukończone: Klucz do Cytadeli',
        },
      },
      {
        id: 'dr_blk_uk_btn',
        sourceText: 'Продовжити гру • Зберегти прогрес',
        lang: 'uk',
        tightBounds: { x: 84, y: 146, w: 380, h: 22 },
        safeBounds: { x: 64, y: 132, w: 460, h: 48 },
        fontSize: 15,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#e0f2fe',
        bgColor: '#1e293b',
        translations: {
          GoogleFree: 'Kontynuuj grę • Zapisz postęp',
        },
      },
      {
        id: 'dr_blk_ar_rtl_banner',
        sourceText: 'مهمة جديدة: افتح البوابة القديمة',
        lang: 'ar',
        direction: 'rtl',
        tightBounds: { x: 214, y: 248, w: 470, h: 30 },
        safeBounds: { x: 164, y: 234, w: 532, h: 58 },
        fontSize: 19,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'right',
        textColor: '#fde68a',
        bgColor: '#0f172a',
        translations: {
          GoogleFree: 'Nowa misja: Otwórz starożytną bramę',
        },
      },
    ],
  },
];

const NON_ASCII_DIACRITIC_RE = /[ąęćłńóśźżĄĘĆŁŃÓŚŹŻäöüßÄÖÜéàèùçâêîôûëïüÉÀÈÙÇ]/;
const CYRILLIC_ARABIC_RE = /[\u0400-\u04FF\u0600-\u06FF]/;

export interface DiacriticsRtlOcrReport {
  ocrEngineId: string;
  testedAt: string;
  overallCerAccuracyPct: number;
  diacriticAccuracyPct: number;
  diacriticsExpected: number;
  diacriticsPreserved: number;
  diacriticLostSamples: string[];
  cyrillicArabicAccuracyPct: number;
  rtlCharsExpected: number;
  rtlCharsPreserved: number;
  compositeScore: number;
}

export function evaluateDiacriticsAndRtlOcr(params: {
  ocrEngineId: string;
  sceneEvaluations: Array<{
    blocks: readonly GtBlockLike[];
    recognizedLines: readonly OcrLineLike[];
    fallbackRecognizedText?: string;
  }>;
}): DiacriticsRtlOcrReport {
  const { ocrEngineId, sceneEvaluations } = params;
  let cerAccSum = 0;
  let blockCount = 0;

  let diacriticsExpected = 0;
  let diacriticsPreserved = 0;
  const diacriticLostSamples: string[] = [];

  let rtlCharsExpected = 0;
  let rtlCharsPreserved = 0;

  for (const sc of sceneEvaluations) {
    const matchReport =
      sc.recognizedLines.length > 0 ? matchOcrLinesToBlocks(sc.blocks, sc.recognizedLines) : null;

    for (const blk of sc.blocks) {
      let recText = '';
      if (matchReport) {
        recText = matchReport.matchesByBlockId[blk.id]?.recognizedText || '';
      } else if (sc.fallbackRecognizedText) {
        recText = sc.fallbackRecognizedText;
      }

      const cer = computeCer(recText, blk.sourceText);
      cerAccSum += Math.max(0, 100 - cer);
      blockCount++;

      // Count multiset of expected EU diacritic characters & Cyrillic/Arabic glyphs
      const recCounts = new Map<string, number>();
      for (const ch of Array.from(recText)) {
        recCounts.set(ch, (recCounts.get(ch) ?? 0) + 1);
      }

      for (const ch of Array.from(blk.sourceText)) {
        if (NON_ASCII_DIACRITIC_RE.test(ch)) {
          diacriticsExpected++;
          const rem = recCounts.get(ch) ?? 0;
          if (rem > 0) {
            diacriticsPreserved++;
            recCounts.set(ch, rem - 1);
          } else if (diacriticLostSamples.length < 6 && !diacriticLostSamples.includes(ch)) {
            diacriticLostSamples.push(ch);
          }
        }
        if (CYRILLIC_ARABIC_RE.test(ch)) {
          rtlCharsExpected++;
          const rem = recCounts.get(ch) ?? 0;
          if (rem > 0) {
            rtlCharsPreserved++;
            recCounts.set(ch, rem - 1);
          }
        }
      }
    }
  }

  const overallCerAccuracyPct = blockCount > 0 ? Number((cerAccSum / blockCount).toFixed(1)) : 0;
  const diacriticAccuracyPct =
    diacriticsExpected > 0 ? Math.round((diacriticsPreserved / diacriticsExpected) * 100) : 100;
  const cyrillicArabicAccuracyPct =
    rtlCharsExpected > 0 ? Math.round((rtlCharsPreserved / rtlCharsExpected) * 100) : 100;

  const compositeScore = Number(
    (
      overallCerAccuracyPct * 0.4 +
      diacriticAccuracyPct * 0.35 +
      cyrillicArabicAccuracyPct * 0.25
    ).toFixed(1)
  );

  return {
    ocrEngineId,
    testedAt: new Date().toISOString(),
    overallCerAccuracyPct,
    diacriticAccuracyPct,
    diacriticsExpected,
    diacriticsPreserved,
    diacriticLostSamples,
    cyrillicArabicAccuracyPct,
    rtlCharsExpected,
    rtlCharsPreserved,
    compositeScore,
  };
}

// ---------------------------------------------------------------------------
// 3. OCR Noise / Compression / Resolution Degradation Sweep
// ---------------------------------------------------------------------------

export interface DegradationSweepStageSpec {
  id: 'native_clean' | 'jpeg_q55' | 'downscale_075' | 'noisy_alpha';
  label: string;
  scale: number;
  jpegQuality?: number;
  blurPx?: number;
  realismLevel: 'clean' | 'compressed_hud';
}

export const DEGRADATION_SWEEP_STAGES: DegradationSweepStageSpec[] = [
  {
    id: 'native_clean',
    get label() { return bt('benchmarks.labsMeta.degrad_native_clean'); },
    scale: 1.0,
    realismLevel: 'clean',
  },
  {
    id: 'jpeg_q55',
    get label() { return bt('benchmarks.labsMeta.degrad_jpeg_q55'); },
    scale: 1.0,
    jpegQuality: 0.55,
    realismLevel: 'compressed_hud',
  },
  {
    id: 'downscale_075',
    get label() { return bt('benchmarks.labsMeta.degrad_downscale_075'); },
    scale: 0.75,
    realismLevel: 'clean',
  },
  {
    id: 'noisy_alpha',
    get label() { return bt('benchmarks.labsMeta.degrad_noisy_alpha'); },
    scale: 0.85,
    blurPx: 0.6,
    realismLevel: 'compressed_hud',
  },
];

export interface DegradationStageMeasurement {
  stageId: DegradationSweepStageSpec['id'];
  label: string;
  cerAccuracyPct: number;
  durationMs: number;
  linesCount: number;
  retentionVsNativePct: number;
}

export interface DegradationSweepReport {
  ocrEngineId: string;
  sceneId: string;
  testedAt: string;
  stages: DegradationStageMeasurement[];
  breakingPointStageId: string | null;
  breakingPointLabel: string;
  avgAccuracyPct: number;
  resilienceScore100: number;
}

export function evaluateDegradationSweep(params: {
  ocrEngineId: string;
  sceneId: string;
  blocks: readonly GtBlockLike[];
  rawStages: Array<{
    stage: DegradationSweepStageSpec;
    durationMs: number;
    lines: readonly OcrLineLike[];
    recognizedText: string;
  }>;
}): DegradationSweepReport {
  const { ocrEngineId, sceneId, blocks, rawStages } = params;
  let baselineAcc: number | null = null;
  const stages: DegradationStageMeasurement[] = [];

  for (const item of rawStages) {
    const scale = item.stage.scale;
    const matchReport =
      item.lines.length > 0
        ? matchOcrLinesToBlocks(
            blocks,
            item.lines.map((l) => ({
              ...l,
              x: l.x / scale,
              y: l.y / scale,
              width: l.width / scale,
              height: l.height / scale,
            }))
          )
        : null;

    let accSum = 0;
    for (const blk of blocks) {
      const rec = matchReport
        ? matchReport.matchesByBlockId[blk.id]?.recognizedText || ''
        : item.recognizedText;
      const cer = computeCer(rec, blk.sourceText);
      accSum += Math.max(0, 100 - cer);
    }
    const cerAccuracyPct = blocks.length > 0 ? Number((accSum / blocks.length).toFixed(1)) : 0;
    if (baselineAcc === null) baselineAcc = Math.max(1, cerAccuracyPct);
    const retentionVsNativePct = Math.min(100, Math.round((cerAccuracyPct / baselineAcc) * 100));

    stages.push({
      stageId: item.stage.id,
      label: item.stage.label,
      cerAccuracyPct,
      durationMs: Math.round(item.durationMs),
      linesCount: item.lines.length,
      retentionVsNativePct,
    });
  }

  const breakStage = stages.find((st) => st.cerAccuracyPct < 85) || null;
  const avgAccuracyPct =
    stages.length > 0
      ? Number((stages.reduce((s, x) => s + x.cerAccuracyPct, 0) / stages.length).toFixed(1))
      : 0;
  const minAcc = stages.length > 0 ? Math.min(...stages.map((s) => s.cerAccuracyPct)) : 0;
  const resilienceScore100 = Math.round(Math.max(0, Math.min(100, avgAccuracyPct * 0.65 + minAcc * 0.35)));

  return {
    ocrEngineId,
    sceneId,
    testedAt: new Date().toISOString(),
    stages,
    breakingPointStageId: breakStage ? breakStage.stageId : null,
    breakingPointLabel: breakStage ? breakStage.label : bt('benchmarks.labsMeta.degradResilientAll'),
    avgAccuracyPct,
    resilienceScore100,
  };
}

// ---------------------------------------------------------------------------
// 4. Deep Subtitles ASS/SRT Audit (CPS, \pos, \c&H, Vector {\p1}, \N)
// ---------------------------------------------------------------------------

export interface AssSrtAuditLineSpec {
  index: number;
  durationSec: number;
  sourceText: string;
  requiredTags: string[];
  expectedNewlineBreaks: number;
  requiredTerms: string[];
}

export interface AssSrtAuditPack {
  id: string;
  title: string;
  maxCps: number;
  sourceLang: string;
  targetLang: string;
  lines: AssSrtAuditLineSpec[];
}

export interface AssSrtDeepAuditResult {
  packId: string;
  translatorId: string;
  testedAt: string;
  durationMs: number;
  lineAlignmentPct: number;
  tagPreservationPct: number;
  newlineBreakPreservationPct: number;
  cpsCompliancePct: number;
  maxObservedCps: number;
  cpsViolationsCount: number;
  compositeScore: number;
  alignmentError: string | null;
}

export const ASS_SRT_AUDIT_PACKS: AssSrtAuditPack[] = [
  {
    id: 'ass_deep_anime_4',
    get title() { return bt('benchmarks.labsMeta.ass_deep_anime_4_title'); },
    maxCps: 20,
    sourceLang: 'en',
    targetLang: 'pl',
    lines: [
      {
        index: 1,
        durationSec: 1.9,
        sourceText: '{\\pos(640,95)}Wait here!\\NDo not move!',
        requiredTags: ['{\\pos(640,95)}'],
        expectedNewlineBreaks: 1,
        requiredTerms: ['czekaj|zostań', 'ruszaj'],
      },
      {
        index: 2,
        durationSec: 2.2,
        sourceText: '{\\an8\\c&H00FFFF&}Warning: Sector Seven locked',
        requiredTags: ['{\\an8\\c&H00FFFF&}'],
        expectedNewlineBreaks: 0,
        requiredTerms: ['sektor'],
      },
      {
        index: 3,
        durationSec: 1.8,
        sourceText: '{\\p1}m 0 0 l 24 0 l 24 24{\\p0} Check the seal!',
        requiredTags: ['{\\p1}', '{\\p0}'],
        expectedNewlineBreaks: 0,
        requiredTerms: ['pieczę'],
      },
      {
        index: 4,
        durationSec: 2.4,
        sourceText: '{\\i1}Run now\\Nbefore dawn breaks.{\\i0}',
        requiredTags: ['{\\i1}', '{\\i0}'],
        expectedNewlineBreaks: 1,
        requiredTerms: ['świt'],
      },
    ],
  },
];

export function evaluateAssSrtDeepAudit(params: {
  pack: AssSrtAuditPack;
  translatorId: string;
  rawResponse: string;
  durationMs?: number;
}): AssSrtDeepAuditResult {
  const { pack, translatorId, rawResponse, durationMs = 0 } = params;
  const parsed = parseSubtitleChunkResponse(rawResponse, pack.lines.length);
  const lineAlignmentPct = parsed.aligned
    ? 100
    : Math.max(
        0,
        Math.round(
          (1 - Math.abs(parsed.lines.length - pack.lines.length) / Math.max(1, pack.lines.length)) * 65
        )
      );

  let totalTags = 0;
  let keptTags = 0;
  let totalBreakExpectedLines = 0;
  let keptBreakLines = 0;
  let cpsPassCount = 0;
  let maxObservedCps = 0;
  let cpsViolationsCount = 0;

  for (let i = 0; i < pack.lines.length; i++) {
    const spec = pack.lines[i];
    const hyp = (parsed.lines[i] || '').trim();

    for (const tag of spec.requiredTags) {
      totalTags++;
      if (hyp.includes(tag)) keptTags++;
    }

    if (spec.expectedNewlineBreaks > 0) {
      totalBreakExpectedLines++;
      const actualBreaks = (hyp.match(/\\N/g) || []).length;
      if (actualBreaks >= spec.expectedNewlineBreaks) keptBreakLines++;
    }

    const visible = hyp
      .replace(/\{\\p1\}[\s\S]*?\{\\p0\}/g, '')
      .replace(/\{\\[^}]+\}/g, '')
      .replace(/\\N/g, ' ')
      .trim();
    const cps = spec.durationSec > 0 ? visible.length / spec.durationSec : 0;
    if (cps > maxObservedCps) maxObservedCps = cps;
    if (hyp.length > 0 && cps <= pack.maxCps) {
      cpsPassCount++;
    } else {
      cpsViolationsCount++;
    }
  }

  const tagPreservationPct = totalTags > 0 ? Math.round((keptTags / totalTags) * 100) : 100;
  const newlineBreakPreservationPct =
    totalBreakExpectedLines > 0
      ? Math.round((keptBreakLines / totalBreakExpectedLines) * 100)
      : 100;
  const cpsCompliancePct =
    pack.lines.length > 0 ? Math.round((cpsPassCount / pack.lines.length) * 100) : 100;

  const compositeScore = Number(
    (
      lineAlignmentPct * 0.3 +
      tagPreservationPct * 0.3 +
      newlineBreakPreservationPct * 0.2 +
      cpsCompliancePct * 0.2
    ).toFixed(1)
  );

  return {
    packId: pack.id,
    translatorId,
    testedAt: new Date().toISOString(),
    durationMs: Math.round(durationMs),
    lineAlignmentPct,
    tagPreservationPct,
    newlineBreakPreservationPct,
    cpsCompliancePct,
    maxObservedCps: Number(maxObservedCps.toFixed(1)),
    cpsViolationsCount,
    compositeScore,
    alignmentError: parsed.error,
  };
}

// ---------------------------------------------------------------------------
// 5. User Glossary Compliance Benchmark
// ---------------------------------------------------------------------------

export interface GlossaryRuleSpec {
  sourceTerm: string;
  targetRoot: string;
  displayTarget: string;
}

export interface GlossaryLineSpec {
  index: number;
  sourceText: string;
  expectedTerms: GlossaryRuleSpec[];
}

export interface GlossaryCompliancePack {
  id: string;
  title: string;
  sourceLang: string;
  targetLang: string;
  glossary: GlossaryRuleSpec[];
  lines: GlossaryLineSpec[];
}

export interface GlossaryComplianceResult {
  packId: string;
  translatorId: string;
  testedAt: string;
  durationMs: number;
  glossaryAdherencePct: number;
  termsExpected: number;
  termsMatched: number;
  consistentTermsPct: number;
  violations: Array<{ lineIndex: number; sourceTerm: string; expectedTarget: string }>;
  compositeScore: number;
}

export const GLOSSARY_COMPLIANCE_PACKS: GlossaryCompliancePack[] = [
  {
    id: 'glossary_rpg_aetheria',
    get title() { return bt('benchmarks.labsMeta.glossary_rpg_aetheria_title'); },
    sourceLang: 'en',
    targetLang: 'pl',
    glossary: [
      { sourceTerm: 'Aetheria', targetRoot: 'eteri', displayTarget: 'Eteria' },
      { sourceTerm: 'Wardens', targetRoot: 'strażni', displayTarget: 'Strażnicy' },
      { sourceTerm: 'Shadowveil', targetRoot: 'cienist', displayTarget: 'Cienista Zasłona' },
    ],
    lines: [
      {
        index: 1,
        sourceText: 'The Wardens protect Aetheria from Shadowveil.',
        expectedTerms: [
          { sourceTerm: 'Wardens', targetRoot: 'strażni', displayTarget: 'Strażnicy' },
          { sourceTerm: 'Aetheria', targetRoot: 'eteri', displayTarget: 'Eteria' },
          { sourceTerm: 'Shadowveil', targetRoot: 'cienist', displayTarget: 'Cienista Zasłona' },
        ],
      },
      {
        index: 2,
        sourceText: 'Only Wardens can cross the Shadowveil.',
        expectedTerms: [
          { sourceTerm: 'Wardens', targetRoot: 'strażni', displayTarget: 'Strażnicy' },
          { sourceTerm: 'Shadowveil', targetRoot: 'cienist', displayTarget: 'Cienista Zasłona' },
        ],
      },
      {
        index: 3,
        sourceText: 'Aetheria remembers the first Wardens.',
        expectedTerms: [
          { sourceTerm: 'Aetheria', targetRoot: 'eteri', displayTarget: 'Eteria' },
          { sourceTerm: 'Wardens', targetRoot: 'strażni', displayTarget: 'Strażnicy' },
        ],
      },
      {
        index: 4,
        sourceText: 'Shadowveil spreads over northern Aetheria.',
        expectedTerms: [
          { sourceTerm: 'Shadowveil', targetRoot: 'cienist', displayTarget: 'Cienista Zasłona' },
          { sourceTerm: 'Aetheria', targetRoot: 'eteri', displayTarget: 'Eteria' },
        ],
      },
      {
        index: 5,
        sourceText: 'Speak with the Wardens before entering Shadowveil.',
        expectedTerms: [
          { sourceTerm: 'Wardens', targetRoot: 'strażni', displayTarget: 'Strażnicy' },
          { sourceTerm: 'Shadowveil', targetRoot: 'cienist', displayTarget: 'Cienista Zasłona' },
        ],
      },
    ],
  },
];

export function buildGlossaryPrompt(pack: GlossaryCompliancePack): string {
  const dict = pack.glossary
    .map((g) => `${g.sourceTerm} = ${g.displayTarget}`)
    .join('; ');
  const lines = pack.lines.map((l) => `${l.index}. ${l.sourceText}`).join('\n');
  return `[GLOSSARY: ${dict}]\n${lines}`;
}

export function evaluateGlossaryCompliance(params: {
  pack: GlossaryCompliancePack;
  translatorId: string;
  rawResponse: string;
  durationMs?: number;
}): GlossaryComplianceResult {
  const { pack, translatorId, rawResponse, durationMs = 0 } = params;
  // Strip optional echoed [GLOSSARY: ...] line if the translator copied the header
  const cleanedResp = rawResponse.replace(/^\s*\[GLOSSARY:[^\]]+\]\s*\r?\n?/i, '').trim();
  const parsed = parseSubtitleChunkResponse(cleanedResp, pack.lines.length);

  let termsExpected = 0;
  let termsMatched = 0;
  const violations: Array<{ lineIndex: number; sourceTerm: string; expectedTarget: string }> = [];
  const perTermHits = new Map<string, { total: number; hits: number }>();

  for (let i = 0; i < pack.lines.length; i++) {
    const spec = pack.lines[i];
    const hypLower = (parsed.lines[i] || '').toLowerCase();

    for (const rule of spec.expectedTerms) {
      termsExpected++;
      const entry = perTermHits.get(rule.sourceTerm) || { total: 0, hits: 0 };
      entry.total++;
      if (hypLower.includes(rule.targetRoot.toLowerCase())) {
        termsMatched++;
        entry.hits++;
      } else {
        violations.push({
          lineIndex: spec.index,
          sourceTerm: rule.sourceTerm,
          expectedTarget: rule.displayTarget,
        });
      }
      perTermHits.set(rule.sourceTerm, entry);
    }
  }

  const glossaryAdherencePct =
    termsExpected > 0 ? Math.round((termsMatched / termsExpected) * 100) : 100;
  const termEntries = Array.from(perTermHits.values());
  const fullConsistentTerms = termEntries.filter((e) => e.hits === e.total).length;
  const consistentTermsPct =
    termEntries.length > 0 ? Math.round((fullConsistentTerms / termEntries.length) * 100) : 100;
  const alignmentBonus = parsed.aligned ? 100 : 60;

  const compositeScore = Number(
    (glossaryAdherencePct * 0.65 + consistentTermsPct * 0.25 + alignmentBonus * 0.1).toFixed(1)
  );

  return {
    packId: pack.id,
    translatorId,
    testedAt: new Date().toISOString(),
    durationMs: Math.round(durationMs),
    glossaryAdherencePct,
    termsExpected,
    termsMatched,
    consistentTermsPct,
    violations,
    compositeScore,
  };
}

// ---------------------------------------------------------------------------
// 6. Fuzzy Cache Hit Rate Benchmark with cleaner.rs Noise Simulation
// ---------------------------------------------------------------------------

export interface FuzzyCacheFrameSample {
  frameIndex: number;
  groupKey: string;
  noisyOcrText: string;
}

export interface FuzzyCacheScenario {
  id: string;
  title: string;
  frames: FuzzyCacheFrameSample[];
}

export interface FuzzyCacheBenchmarkResult {
  scenarioId: string;
  testedAt: string;
  totalFrames: number;
  uniqueTruthCount: number;
  exactCacheHitPct: number;
  cleanedFuzzyHitPct: number;
  apiCallsSavedPct: number;
  falseHitCount: number;
  compositeScore: number;
}

export const FUZZY_CACHE_SCENARIOS: FuzzyCacheScenario[] = [
  {
    id: 'fuzzy_cache_rpg_jitter_12',
    get title() { return bt('benchmarks.labsMeta.fuzzy_cache_rpg_jitter_12_title'); },
    frames: [
      { frameIndex: 1, groupKey: 'loot', noisyOcrText: 'PRESS [E] TO LOOT' },
      { frameIndex: 2, groupKey: 'loot', noisyOcrText: '| PRESS [E] TO LOOT' },
      { frameIndex: 3, groupKey: 'loot', noisyOcrText: 'Q PRESS [E] TO LOOT ▼' },
      { frameIndex: 4, groupKey: 'loot', noisyOcrText: 'PRESS [E] TO L0OT' },
      { frameIndex: 5, groupKey: 'loot', noisyOcrText: 'PRESS [E]   TO LOOT' },
      { frameIndex: 6, groupKey: 'loot', noisyOcrText: 'PRESS [E] TO LOOOT' },
      { frameIndex: 7, groupKey: 'quest', noisyOcrText: 'TRACKING: ASH CITADEL' },
      { frameIndex: 8, groupKey: 'quest', noisyOcrText: '> TRACKING: ASH CITADEL ▼' },
      { frameIndex: 9, groupKey: 'quest', noisyOcrText: 'TRACKING: ASH ClTADEL' },
      { frameIndex: 10, groupKey: 'quest', noisyOcrText: 'TRACKING: ASH CITADEL |' },
      { frameIndex: 11, groupKey: 'warn', noisyOcrText: 'SHIELD CRITICAL!' },
      { frameIndex: 12, groupKey: 'warn', noisyOcrText: 'SHIELD CR1TICAL!' },
    ],
  },
];

function normalizeForFuzzyCacheKey(raw: string): string {
  return cleanOcrTextVisiglot(raw)
    .cleaned.toLowerCase()
    .replace(/[^a-z0-9\p{L}[\]]+/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function evaluateFuzzyCacheHitRate(
  scenario: FuzzyCacheScenario,
  maxEditDistance = 1
): FuzzyCacheBenchmarkResult {
  const frames = scenario.frames;
  if (frames.length === 0) {
    return {
      scenarioId: scenario.id,
      testedAt: new Date().toISOString(),
      totalFrames: 0,
      uniqueTruthCount: 0,
      exactCacheHitPct: 0,
      cleanedFuzzyHitPct: 0,
      apiCallsSavedPct: 0,
      falseHitCount: 0,
      compositeScore: 0,
    };
  }

  const exactSeen = new Set<string>();
  let exactHits = 0;

  const fuzzyCache: Array<{ key: string; groupKey: string }> = [];
  let fuzzyHits = 0;
  let falseHitCount = 0;

  const truthGroups = new Set<string>();

  for (const frame of frames) {
    truthGroups.add(frame.groupKey);

    if (exactSeen.has(frame.noisyOcrText)) {
      exactHits++;
    } else {
      exactSeen.add(frame.noisyOcrText);
    }

    const norm = normalizeForFuzzyCacheKey(frame.noisyOcrText);
    const normChars = Array.from(norm);
    const matched = fuzzyCache.find((entry) => {
      if (entry.key === norm) return true;
      const entryChars = Array.from(entry.key);
      if (Math.abs(entryChars.length - normChars.length) > maxEditDistance) return false;
      const dist = levenshteinDistance(normChars, entryChars);
      return dist <= maxEditDistance;
    });

    if (matched) {
      fuzzyHits++;
      if (matched.groupKey !== frame.groupKey) {
        falseHitCount++;
      }
    } else {
      fuzzyCache.push({ key: norm, groupKey: frame.groupKey });
    }
  }

  // Ideal max hits = frames.length - uniqueTruthCount
  const maxPossibleHits = Math.max(1, frames.length - truthGroups.size);
  const exactCacheHitPct = Math.min(100, Math.round((exactHits / maxPossibleHits) * 100));
  const cleanedFuzzyHitPct = Math.min(100, Math.round((fuzzyHits / maxPossibleHits) * 100));
  const apiCallsSavedPct = Number(
    Math.max(0, ((fuzzyHits - exactHits) / Math.max(1, frames.length - exactHits)) * 100).toFixed(1)
  );
  const compositeScore = Math.max(
    0,
    Math.min(100, Math.round(cleanedFuzzyHitPct - falseHitCount * 20))
  );

  return {
    scenarioId: scenario.id,
    testedAt: new Date().toISOString(),
    totalFrames: frames.length,
    uniqueTruthCount: truthGroups.size,
    exactCacheHitPct,
    cleanedFuzzyHitPct,
    apiCallsSavedPct,
    falseHitCount,
    compositeScore,
  };
}

// ---------------------------------------------------------------------------
// 7. Visiglot Settings A/B Comparator & Markdown Benchmark Card Exporter
// ---------------------------------------------------------------------------

export interface LayoutSettingsVariant {
  id: string;
  label: string;
  inpaintPaddingDeltaPx: number;
  fontOffsetDeltaPx: number;
  scrimOpacityBoost: number;
}

export interface LayoutSettingsAbSceneRef {
  id: string;
  title: string;
  blocks: Array<{
    id: string;
    sourceText: string;
    tightBounds: Rect;
    safeBounds: Rect;
    fontSize: number;
    isBold: boolean;
    lineCount: number;
    blockKind: DetectedLine['block_kind'];
    alignment: DetectedLine['alignment'];
    textColor: string;
    bgColor: string;
    hasDropShadow?: boolean;
    shadowOffsetPx?: { dx: number; dy: number; blur: number };
    translations: Record<string, string>;
  }>;
}

export interface LayoutSettingsVariantMetrics {
  avgGhostingPct: number;
  avgTypographyScore: number;
  avgOverflowPct: number;
  estimatedPsnrDb: number;
}

export interface LayoutSettingsAbReport {
  scenesEvaluatedCount: number;
  variantA: LayoutSettingsVariant;
  variantB: LayoutSettingsVariant;
  metricsA: LayoutSettingsVariantMetrics;
  metricsB: LayoutSettingsVariantMetrics;
  deltaGhostingPct: number;
  deltaTypographyScore: number;
  deltaOverflowPct: number;
  deltaPsnrDb: number;
  recommendedWinner: 'A' | 'B' | 'tie';
}

export const LAYOUT_SETTINGS_PRESETS: LayoutSettingsVariant[] = [
  {
    id: 'default',
    get label() { return bt('benchmarks.labsMeta.layoutPreset_default'); },
    inpaintPaddingDeltaPx: 0,
    fontOffsetDeltaPx: 0,
    scrimOpacityBoost: 0,
  },
  {
    id: 'wide_inpaint',
    get label() { return bt('benchmarks.labsMeta.layoutPreset_wide_inpaint'); },
    inpaintPaddingDeltaPx: 4,
    fontOffsetDeltaPx: 0,
    scrimOpacityBoost: 0.08,
  },
  {
    id: 'compact_font',
    get label() { return bt('benchmarks.labsMeta.layoutPreset_compact_font'); },
    inpaintPaddingDeltaPx: 2,
    fontOffsetDeltaPx: -2,
    scrimOpacityBoost: 0.05,
  },
  {
    id: 'solid_hud_mask',
    get label() { return bt('benchmarks.labsMeta.layoutPreset_solid_hud_mask'); },
    inpaintPaddingDeltaPx: 5,
    fontOffsetDeltaPx: -1,
    scrimOpacityBoost: 0.15,
  },
];

function evaluateSingleVariantOnScenes(
  scenes: readonly LayoutSettingsAbSceneRef[],
  translatorId: string,
  variant: LayoutSettingsVariant
): LayoutSettingsVariantMetrics {
  let ghostSum = 0;
  let typoSum = 0;
  let overflowSum = 0;
  let count = 0;

  for (const sc of scenes) {
    for (const blk of sc.blocks) {
      const basePad = 3;
      const pad = Math.max(0, basePad + variant.inpaintPaddingDeltaPx);
      const shadowDx = blk.hasDropShadow ? (blk.shadowOffsetPx?.dx ?? 3) : 0;
      const shadowDy = blk.hasDropShadow ? (blk.shadowOffsetPx?.dy ?? 3) : 0;

      const footprint: Rect = {
        x: blk.tightBounds.x,
        y: blk.tightBounds.y,
        w: blk.tightBounds.w + shadowDx,
        h: blk.tightBounds.h + shadowDy,
      };
      const inpaintBounds: Rect = {
        x: Math.max(0, blk.tightBounds.x - pad),
        y: Math.max(0, blk.tightBounds.y - pad),
        w: blk.tightBounds.w + pad * 2,
        h: blk.tightBounds.h + pad * 2,
      };

      const translatedText =
        blk.translations[translatorId] ||
        blk.translations.GoogleFree ||
        Object.values(blk.translations)[0] ||
        blk.sourceText;

      const det: DetectedLine = {
        text: blk.sourceText,
        x: blk.tightBounds.x,
        y: blk.tightBounds.y,
        width: blk.tightBounds.w,
        height: blk.tightBounds.h,
        words: [],
        translated_text: translatedText,
        text_color: blk.textColor,
        bg_color: blk.bgColor,
        font_size: blk.fontSize,
        is_bold: blk.isBold,
        line_count: blk.lineCount,
        tight_bounds: blk.tightBounds,
        safe_bounds: blk.safeBounds,
        block_kind: blk.blockKind || 'paragraph',
        alignment: blk.alignment || 'left',
        inpaint_bounds: inpaintBounds,
      };

      const solved = solveBlockLayout(det, variant.fontOffsetDeltaPx);
      const overflowPct = computeRectOverflowPct(solved.renderBox, blk.safeBounds);
      const uncoveredPct = computeRectOverflowPct(footprint, inpaintBounds);
      const scrimReduction = variant.scrimOpacityBoost * 18;
      const ghostPct = Math.max(0, Math.min(100, uncoveredPct * 1.15 - scrimReduction));

      const scaleRet = Math.min(
        100,
        Math.round((solved.fontSizePx / Math.max(10, blk.fontSize)) * 100)
      );
      const stretchPen = Math.max(0, (100 - solved.fontStretchPct) * 0.8);
      const wrapPen =
        blk.blockKind === 'single_line_widget' && solved.lines.length > 1
          ? 24
          : Math.abs(solved.lines.length - blk.lineCount) * 6;
      const typoScore = Math.max(
        0,
        Math.min(100, Math.round(scaleRet - stretchPen - wrapPen - overflowPct * 0.6))
      );

      ghostSum += ghostPct;
      typoSum += typoScore;
      overflowSum += overflowPct;
      count++;
    }
  }

  const n = Math.max(1, count);
  const avgGhostingPct = Number((ghostSum / n).toFixed(1));
  const avgTypographyScore = Math.round(typoSum / n);
  const avgOverflowPct = Number((overflowSum / n).toFixed(1));
  const estimatedPsnrDb = Number(
    Math.max(24, Math.min(60, 56 - avgGhostingPct * 0.85 + variant.scrimOpacityBoost * 12)).toFixed(1)
  );

  return {
    avgGhostingPct,
    avgTypographyScore,
    avgOverflowPct,
    estimatedPsnrDb,
  };
}

export function evaluateLayoutSettingsAb(params: {
  scenes: readonly LayoutSettingsAbSceneRef[];
  translatorId: string;
  variantA: LayoutSettingsVariant;
  variantB: LayoutSettingsVariant;
}): LayoutSettingsAbReport {
  const { scenes, translatorId, variantA, variantB } = params;
  const metricsA = evaluateSingleVariantOnScenes(scenes, translatorId, variantA);
  const metricsB = evaluateSingleVariantOnScenes(scenes, translatorId, variantB);

  const deltaGhostingPct = Number((metricsB.avgGhostingPct - metricsA.avgGhostingPct).toFixed(1));
  const deltaTypographyScore = metricsB.avgTypographyScore - metricsA.avgTypographyScore;
  const deltaOverflowPct = Number((metricsB.avgOverflowPct - metricsA.avgOverflowPct).toFixed(1));
  const deltaPsnrDb = Number((metricsB.estimatedPsnrDb - metricsA.estimatedPsnrDb).toFixed(1));

  // Higher typography & lower ghosting/overflow wins
  const advantageB = -deltaGhostingPct * 1.4 + deltaTypographyScore * 0.6 - deltaOverflowPct * 0.8;
  const recommendedWinner =
    Math.abs(advantageB) < 0.8 ? 'tie' : advantageB > 0 ? 'B' : 'A';

  return {
    scenesEvaluatedCount: scenes.length,
    variantA,
    variantB,
    metricsA,
    metricsB,
    deltaGhostingPct,
    deltaTypographyScore,
    deltaOverflowPct,
    deltaPsnrDb,
    recommendedWinner,
  };
}

export function buildMarkdownBenchmarkReport(params: {
  schemaVersion: string;
  useCaseTitle: string;
  hardwareLabel: string;
  topOcrs: Array<{ name: string; overallScore: number; warmP50Ms: number; deviceBucket: string }>;
  topTranslators: Array<{ name: string; overallScore: number; warmP50Ms: number; chrf: number }>;
  e2eSummary?: { ocrName: string; translatorName: string; combinedScore: number; estimatedWarmLatencyMs: number } | null;
}): string {
  const { schemaVersion, useCaseTitle, hardwareLabel, topOcrs, topTranslators, e2eSummary } = params;
  const lines: string[] = [
    `## Visiglot Benchmark Card (${schemaVersion})`,
    `- **Scenariusz:** ${useCaseTitle}`,
    `- **Środowisko:** ${hardwareLabel}`,
    '',
  ];
  if (e2eSummary) {
    lines.push(
      `> **Rekomendacja E2E:** \`${e2eSummary.ocrName}\` + \`${e2eSummary.translatorName}\` — **${e2eSummary.combinedScore} pkt** (~${e2eSummary.estimatedWarmLatencyMs} ms Warm)`,
      ''
    );
  }
  lines.push(
    '### Top OCR',
    '| # | Silnik | Tryb | Wynik | Warm P50 |',
    '|---|---|---|---|---|'
  );
  topOcrs.slice(0, 5).forEach((o, i) => {
    lines.push(`| ${i + 1} | ${o.name} | ${o.deviceBucket.toUpperCase()} | ${o.overallScore} pkt | ${o.warmP50Ms} ms |`);
  });
  lines.push(
    '',
    '### Top Tłumacze MT',
    '| # | Silnik | Wynik | chrF++ | Warm P50 |',
    '|---|---|---|---|---|'
  );
  topTranslators.slice(0, 5).forEach((tr, i) => {
    lines.push(`| ${i + 1} | ${tr.name} | ${tr.overallScore} pkt | ${tr.chrf}% | ${tr.warmP50Ms} ms |`);
  });
  return lines.join('\n');
}
