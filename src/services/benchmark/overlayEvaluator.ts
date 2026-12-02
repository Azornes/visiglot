import { solveBlockLayout, getTopTrimOffsetPx } from '../../layoutSolver.ts';
import { stripPluginPrefixes } from '../../utils/pluginSchemas.ts';
import type { DetectedLine, Rect } from '../../types/index.ts';
import { matchOcrLinesToBlocks } from '../benchmarkMetrics.ts';
import { evaluateEmptyFrameFalsePositives } from '../benchmarkCredibility.ts';
import { evaluateReadingOrderAccuracy } from '../benchmarkAdvanced.ts';
import {
  computeCer,
  computeBoundingBoxIoU,
  computeRectOverflowPct,
} from './pureMetrics.ts';
import type {
  BlockOverlayEvaluation,
  GroundTruthBlock,
  OcrEngineBenchmarkProfile,
  TranslatorEngineBenchmarkProfile,
  UserMeasuredBenchmarksStore,
  VisualBenchmarkScene,
  VisualOverlayEvaluation,
} from './benchmarkTypes.ts';

export interface ResolvedBlockTranslation {
  text: string;
  sourceEngineId: string;
  isFallbackReference: boolean;
}

export interface OverlayEvaluatorContext {
  translatorBenchmarks: TranslatorEngineBenchmarkProfile[];
  getMergedStore: () => UserMeasuredBenchmarksStore;
  getOcrBenchmarkById: (id: string) => OcrEngineBenchmarkProfile;
  getTranslatorBenchmarkById: (id: string) => TranslatorEngineBenchmarkProfile;
  findBestPlainTextMatch: (
    groundTruth: string,
    plainLines: string[],
    fullPlainText: string
  ) => { bestText: string; bestAcc: number };
}

export function resolveBlockTranslationWithProvenanceWithContext(
  ctx: Pick<OverlayEvaluatorContext, 'translatorBenchmarks' | 'getMergedStore'>,
  block: GroundTruthBlock,
  translatorId: string,
  sceneId?: string
): ResolvedBlockTranslation {
  const cleanId = stripPluginPrefixes(translatorId).toLowerCase();
  const matchedProfile = ctx.translatorBenchmarks.find(
    (e) =>
      e.id.toLowerCase() === cleanId ||
      (cleanId === 'google' && e.id === 'GoogleFree') ||
      (cleanId === 'google_free_translator' && e.id === 'GoogleFree') ||
      (cleanId === 'deepl_translator' && e.id === 'DeepL') ||
      (cleanId === 'custom_llm' && e.id === 'CustomLLM') ||
      (cleanId === 'custom_llm_translator' && e.id === 'CustomLLM') ||
      (cleanId === 'opus_mt_translator' && e.id === 'opus_mt')
  );
  const requestedId = matchedProfile?.id || translatorId;
  const store = ctx.getMergedStore();
  const rawEngine = store.translators[requestedId] || store.translators[translatorId];

  if (sceneId) {
    const liveBlockText =
      store.visualBlockTranslations?.[requestedId]?.[sceneId]?.[block.id] ??
      store.visualBlockTranslations?.[translatorId]?.[sceneId]?.[block.id];
    if (liveBlockText && liveBlockText.trim().length > 0) {
      return {
        text: liveBlockText.trim(),
        sourceEngineId: requestedId,
        isFallbackReference: false,
      };
    }
  }

  // If this block corresponds to WISHLIST ON STEAM STORE and we have a real sample_hud_button measurement, use it!
  if (
    block.id === 'blk_btn_wishlist' &&
    rawEngine?.samples?.sample_hud_button?.success &&
    rawEngine.samples.sample_hud_button.translatedText
  ) {
    return {
      text: rawEngine.samples.sample_hud_button.translatedText,
      sourceEngineId: requestedId,
      isFallbackReference: false,
    };
  }

  const direct = block.translations[requestedId] || block.translations[translatorId];
  if (direct && direct.trim().length > 0) {
    return {
      text: direct,
      sourceEngineId: requestedId,
      isFallbackReference: false,
    };
  }

  if (block.translations.GoogleFree) {
    return {
      text: block.translations.GoogleFree,
      sourceEngineId: 'GoogleFree',
      isFallbackReference: requestedId !== 'GoogleFree',
    };
  }

  const firstEntry = Object.entries(block.translations)[0];
  if (firstEntry) {
    return {
      text: firstEntry[1],
      sourceEngineId: firstEntry[0],
      isFallbackReference: firstEntry[0] !== requestedId,
    };
  }

  return {
    text: block.sourceText,
    sourceEngineId: 'source_echo',
    isFallbackReference: true,
  };
}

/**
 * Evaluates a VisualBenchmarkScene for a specific (OCR Engine + Translator Engine) pair:
 * - When real OCR scene data exists in the empirical store, uses exact `DetectedLine[]` coordinates and text.
 * - Otherwise marks `hasRealOcrSceneData: false` and evaluates against ground-truth baseline boxes.
 */
export function evaluateOverlayAndGhostingWithContext(
  ctx: OverlayEvaluatorContext,
  scene: VisualBenchmarkScene,
  ocrEngineId: string,
  translatorEngineId: string,
  fontSizeOffset = 0
): VisualOverlayEvaluation {
  const ocrProfile = ctx.getOcrBenchmarkById(ocrEngineId);
  const transProfile = ctx.getTranslatorBenchmarkById(translatorEngineId);
  const store = ctx.getMergedStore();

  const rawOcrScene = store.ocr[ocrProfile.id]?.scenes?.[scene.id];
  const hasRealTranslatorData = transProfile.tested;

  if (scene.isEmptyFrame || scene.blocks.length === 0) {
    const hasEmptyMeasurement = Boolean(rawOcrScene && rawOcrScene.success);
    const fpEval = hasEmptyMeasurement
      ? evaluateEmptyFrameFalsePositives({
          sceneId: scene.id,
          sceneTitle: scene.title,
          lines: rawOcrScene?.lines,
          recognizedText: rawOcrScene?.recognizedText,
        })
      : null;
    const score = fpEval ? fpEval.falsePositiveScore : 100;
    return {
      sceneId: scene.id,
      ocrEngineId: ocrProfile.id,
      translatorEngineId: transProfile.id,
      hasRealOcrSceneData: hasEmptyMeasurement,
      hasRealOcrBoundingBoxes: false,
      usesRustLayoutGeometry: false,
      hasRealTranslatorData,
      translationFallbackCount: 0,
      usesLiveBlockTranslations: false,
      overallVisualScore: score,
      avgCerPct: fpEval && fpEval.falsePositiveDetected ? 100 : 0,
      avgBboxIoUPct: score,
      avgGhostingBleedPct: 0,
      avgSafeOverflowPct: 0,
      collisionCount: 0,
      separationScore: 100,
      overMergeCount: 0,
      avgTypographyScore: score,
      avgInpaintingCleanliness: 100,
      estimatedTotalLatencyMs: ocrProfile.avgLatencyMs + transProfile.avgLatencyMs,
      estimatedWarmTotalLatencyMs:
        (ocrProfile.warmP50Ms || ocrProfile.avgLatencyMs) +
        (transProfile.warmP50Ms || transProfile.avgLatencyMs),
      blocks: [],
    };
  }

  const hasBoxLines = Boolean(
    rawOcrScene && rawOcrScene.success && rawOcrScene.lines && rawOcrScene.lines.length > 0
  );
  const hasPlainTextOnly = Boolean(
    !hasBoxLines &&
      rawOcrScene &&
      rawOcrScene.success &&
      (rawOcrScene.recognizedText || '').trim().length > 0
  );
  const hasRealOcrSceneData = hasBoxLines || hasPlainTextOnly;
  const plainTextLines = hasPlainTextOnly
    ? (rawOcrScene?.recognizedText || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : [];

  const blockEvaluations: BlockOverlayEvaluation[] = [];
  const sceneMatchReport =
    hasBoxLines && rawOcrScene
      ? matchOcrLinesToBlocks(scene.blocks, rawOcrScene.lines)
      : null;

  for (let i = 0; i < scene.blocks.length; i++) {
    const gt = scene.blocks[i];
    const shadowExtraDx = gt.hasDropShadow ? (gt.shadowOffsetPx?.dx ?? 3) : 0;
    const shadowExtraDy = gt.hasDropShadow ? (gt.shadowOffsetPx?.dy ?? 3) : 0;

    const fullOriginalVisualFootprint: Rect = {
      x: gt.tightBounds.x,
      y: gt.tightBounds.y,
      w: gt.tightBounds.w + shadowExtraDx,
      h: gt.tightBounds.h + shadowExtraDy,
    };

    let detectedTightBounds: Rect;
    let recognizedText: string;
    let isRealOcrMeasurement = false;
    let usesRustLayoutGeometry = false;
    let realInpaintBounds: Rect | null = null;
    let realSafeBounds: Rect | null = null;
    let overMergedWith: string[] = [];
    let fragmentCount = 0;
    let hasIconNoise = false;

    if (sceneMatchReport) {
      const agg = sceneMatchReport.matchesByBlockId[gt.id];
      if (agg && agg.unionRect) {
        detectedTightBounds = agg.realTightBounds ?? {
          x: agg.unionRect.x,
          y: agg.unionRect.y,
          w: Math.max(12, agg.unionRect.w),
          h: Math.max(8, agg.unionRect.h),
        };
        recognizedText = agg.recognizedText;
        overMergedWith = agg.overMergedWith;
        fragmentCount = agg.fragmentCount;
        hasIconNoise = agg.hasIconNoise;
        realInpaintBounds = agg.realInpaintBounds ?? null;
        realSafeBounds = agg.realSafeBounds ?? null;
        usesRustLayoutGeometry = Boolean(agg.realInpaintBounds || agg.realSafeBounds);
        isRealOcrMeasurement = true;
      } else {
        detectedTightBounds = { x: gt.tightBounds.x, y: gt.tightBounds.y, w: 12, h: 8 };
        recognizedText = '';
        isRealOcrMeasurement = true;
      }
    } else if (hasPlainTextOnly && rawOcrScene) {
      const match = ctx.findBestPlainTextMatch(
        gt.sourceText,
        plainTextLines,
        rawOcrScene.recognizedText || ''
      );
      detectedTightBounds = { ...gt.tightBounds };
      recognizedText = match.bestAcc >= 25 ? match.bestText : '';
      isRealOcrMeasurement = true;
    } else if (ocrProfile.tested) {
      const padX = ocrProfile.bboxProfile.padX;
      const padY = ocrProfile.bboxProfile.padY;
      detectedTightBounds = {
        x: Math.round(gt.tightBounds.x - Math.min(0, padX)),
        y: Math.round(gt.tightBounds.y - Math.min(0, padY)),
        w: Math.max(16, Math.round(gt.tightBounds.w + padX * 2)),
        h: Math.max(10, Math.round(gt.tightBounds.h + padY * 2)),
      };
      recognizedText = gt.sourceText;
    } else {
      detectedTightBounds = { ...gt.tightBounds };
      recognizedText = gt.sourceText;
    }

    const inpaintPad = ocrProfile.supportsWordBoxes
      ? Math.max(3, Math.min(12, Math.round(detectedTightBounds.h * 0.12)))
      : 1;

    const inpaintBounds: Rect = realInpaintBounds ?? {
      x: Math.max(0, detectedTightBounds.x - inpaintPad),
      y: Math.max(0, detectedTightBounds.y - inpaintPad),
      w: detectedTightBounds.w + inpaintPad * 2,
      h: detectedTightBounds.h + inpaintPad * 2,
    };
    const effectiveSafeBounds: Rect = realSafeBounds ?? gt.safeBounds;

    const resolvedTrans = resolveBlockTranslationWithProvenanceWithContext(
      ctx,
      gt,
      translatorEngineId,
      scene.id
    );
    const translatedText = resolvedTrans.text;

    const detectedLine: DetectedLine = {
      text: recognizedText || gt.sourceText,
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
      safe_bounds: effectiveSafeBounds,
      block_kind: gt.blockKind,
      alignment: gt.alignment,
      inpaint_bounds: inpaintBounds,
    };

    const solvedLayout = solveBlockLayout(detectedLine, fontSizeOffset);
    const topTrimOffsetPx = getTopTrimOffsetPx(solvedLayout.fontSizePx, gt.isBold);

    const cerPct = computeCer(recognizedText, gt.sourceText);
    const bboxIoUPct = hasPlainTextOnly
      ? 0
      : computeBoundingBoxIoU(detectedTightBounds, gt.tightBounds);
    const safeBoundsOverflowPct = computeRectOverflowPct(
      solvedLayout.renderBox,
      effectiveSafeBounds
    );

    const uncoveredOutsideInpaintPct = computeRectOverflowPct(
      fullOriginalVisualFootprint,
      inpaintBounds
    );

    const widthCoverageRatio = Math.min(
      1,
      solvedLayout.renderBox.w / Math.max(1, gt.tightBounds.w)
    );
    const exposedWingRatio = Math.max(0, 1 - widthCoverageRatio);
    const engineResidualFactor = ocrProfile.tested
      ? (100 - ocrProfile.scores.ghostingFree) / 100
      : 0;
    const wingHaloBleedPct = exposedWingRatio * engineResidualFactor * 35;

    const rawGhostingPct = Math.min(
      100,
      uncoveredOutsideInpaintPct * 1.15 + wingHaloBleedPct + (cerPct > 5 ? cerPct * 0.2 : 0)
    );
    const ghostingBleedPct = Number(rawGhostingPct.toFixed(1));

    const ghostingRegions: Rect[] = [];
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
          fontScaleRetentionPct -
            stretchPenalty -
            lineWrapPenalty -
            alignmentMatchBonus -
            safeBoundsOverflowPct * 0.6
        )
      )
    );

    const inpaintingCleanlinessScore = Math.max(
      0,
      Math.min(100, Math.round(100 - ghostingBleedPct * 1.4))
    );

    blockEvaluations.push({
      blockId: gt.id,
      sourceText: gt.sourceText,
      recognizedText,
      translatedText,
      translationSourceEngineId: resolvedTrans.sourceEngineId,
      isTranslationFallback: resolvedTrans.isFallbackReference,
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
      safeBounds: effectiveSafeBounds,
      solvedLayout,
      topTrimOffsetPx,
      isRealOcrMeasurement,
      usesRustLayoutGeometry,
      overMergedWith,
      fragmentCount,
      hasIconNoise,
    });
  }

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

  const separationScore = sceneMatchReport ? sceneMatchReport.separationScore : 100;
  const overMergeCount = sceneMatchReport ? sceneMatchReport.overMergeCount : 0;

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
          collisionCount * 10 -
          overMergeCount * 8
        ).toFixed(1)
      )
    )
  );

  const readingOrderEval =
    hasBoxLines &&
    rawOcrScene &&
    (scene.sceneOrigin === 'tategaki_sfx' ||
      scene.blocks.some((b) => b.writingMode === 'vertical-rl' || Boolean(b.rotationDeg)))
      ? evaluateReadingOrderAccuracy(
          scene.blocks,
          rawOcrScene.lines,
          scene.expectedReadingDirection ??
            (scene.blocks.some((b) => b.writingMode === 'vertical-rl')
              ? 'vertical-rl'
              : 'horizontal-tb')
        )
      : null;

  const translationFallbackCount = blockEvaluations.filter((b) => b.isTranslationFallback).length;
  const usesLiveBlockTranslations = Boolean(
    store.visualBlockTranslations?.[transProfile.id]?.[scene.id] &&
      Object.keys(store.visualBlockTranslations[transProfile.id][scene.id]).length > 0
  );

  return {
    sceneId: scene.id,
    ocrEngineId: ocrProfile.id,
    translatorEngineId: transProfile.id,
    hasRealOcrSceneData,
    hasRealOcrBoundingBoxes: hasBoxLines,
    usesRustLayoutGeometry: blockEvaluations.some((b) => b.usesRustLayoutGeometry),
    hasRealTranslatorData,
    translationFallbackCount,
    usesLiveBlockTranslations,
    overallVisualScore,
    avgCerPct,
    avgBboxIoUPct,
    avgGhostingBleedPct,
    avgSafeOverflowPct,
    collisionCount,
    separationScore,
    overMergeCount,
    avgTypographyScore,
    avgInpaintingCleanliness,
    estimatedTotalLatencyMs: ocrProfile.avgLatencyMs + transProfile.avgLatencyMs,
    estimatedWarmTotalLatencyMs:
      (ocrProfile.warmP50Ms || ocrProfile.avgLatencyMs) +
      (transProfile.warmP50Ms || transProfile.avgLatencyMs),
    readingOrderAccuracyPct: readingOrderEval ? readingOrderEval.readingOrderAccuracyPct : null,
    readingOrderInversions: readingOrderEval ? readingOrderEval.inversionsCount : 0,
    blocks: blockEvaluations,
  };
}
