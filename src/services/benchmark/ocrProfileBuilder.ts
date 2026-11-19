import { solveBlockLayout } from '../../layoutSolver.ts';
import type { DynamicExtensionInfo, Rect } from '../../types/index.ts';
import {
  computeLatencyBreakdown,
  matchOcrLinesToBlocks,
  computeOcrCoverageAdjustedScore,
  assessProfileConsistency,
} from '../benchmarkMetrics.ts';
import { BUNDLED_DYNAMIC_OCR_META } from '../bundledDynamicMeta.ts';
import {
  aggregateEmptyFrameStats,
  evaluateRealWorldOcrSceneScores,
  classifyExecutionProvenance,
} from '../benchmarkCredibility.ts';
import { computeP99LatencyMs } from '../benchmarkAdvanced.ts';
import {
  computeTailLatencyStability,
  buildOcrScoreAttribution,
  analyzeOcrSimilarityOverlap,
} from '../benchmarkInsights.ts';
import {
  computeCer,
  computeBoundingBoxIoU,
  computeRectOverflowPct,
} from '../benchmarkScoring.ts';
import { VISUAL_BENCHMARK_SCENES } from '../benchmarkCatalogData.ts';
import { classifyBenchmarkError } from './benchmarkErrorClassifier.ts';
import {
  BENCHMARK_SCHEMA_VERSION,
  classifyOcrDeviceBucket,
  type OcrEngineBenchmarkProfile,
  type RawMeasuredOcrEngine,
  type UserMeasuredBenchmarksStore,
} from './benchmarkTypes.ts';
import {
  OCR_ENGINE_STATIC_META,
  computeSpeedScoreFromLatency,
  type OcrEngineStaticMeta,
} from './engineStaticMeta.ts';

/**
 * Estimates text recognition accuracy (0..100) for plain-text OCR engines (such as
 * Capture2Text CLI or Tesseract plain output) that return text without bounding boxes.
 */
export function findBestPlainTextMatch(
  targetText: string,
  recognizedLines: string[],
  fullText: string
): { bestAcc: number; bestText: string } {
  const normTarget = targetText.trim().replace(/\s+/g, ' ');
  if (!normTarget) return { bestAcc: 0, bestText: '' };

  let bestAcc = 0;
  let bestText = '';
  const consider = (candidate: string) => {
    const clean = candidate.trim();
    if (!clean) return;
    const acc = Math.max(0, 100 - computeCer(clean, normTarget));
    if (acc > bestAcc) {
      bestAcc = acc;
      bestText = clean;
    }
  };

  const targetLineSpan = Math.max(1, targetText.split(/\r?\n/).filter((l) => l.trim()).length);
  for (let i = 0; i < recognizedLines.length; i++) {
    for (let span = 1; span <= Math.min(targetLineSpan + 1, recognizedLines.length - i); span++) {
      consider(recognizedLines.slice(i, i + span).join(' '));
    }
  }

  const fullNorm = fullText.trim().replace(/\s+/g, ' ');
  const exactIdx = fullNorm.toLowerCase().indexOf(normTarget.toLowerCase());
  if (exactIdx !== -1) {
    return {
      bestAcc: 100,
      bestText: fullNorm.slice(exactIdx, exactIdx + normTarget.length),
    };
  }

  const fullWords = fullNorm.split(/\s+/).filter(Boolean);
  const targetWordCount = Math.max(1, normTarget.split(/\s+/).filter(Boolean).length);
  if (fullWords.length > 0 && fullWords.length <= 250) {
    const minWin = Math.max(1, targetWordCount - 1);
    const maxWin = Math.min(fullWords.length, targetWordCount + 1);
    for (let wLen = minWin; wLen <= maxWin; wLen++) {
      for (let i = 0; i <= fullWords.length - wLen; i++) {
        consider(fullWords.slice(i, i + wLen).join(' '));
      }
    }
  }

  return { bestAcc, bestText };
}

export function findBestPlainTextAccuracy(
  targetText: string,
  recognizedLines: string[],
  fullText: string
): number {
  return findBestPlainTextMatch(targetText, recognizedLines, fullText).bestAcc;
}

export function buildOcrProfilesFromStore(
  store: UserMeasuredBenchmarksStore,
  registeredDynamicOcr: readonly DynamicExtensionInfo[],
  userOcr: Record<string, RawMeasuredOcrEngine>
): OcrEngineBenchmarkProfile[] {
  const combinedMeta: OcrEngineStaticMeta[] = [
    ...OCR_ENGINE_STATIC_META.map((m) => ({ ...m })),
  ];
  const seenIds = new Set(combinedMeta.map((m) => m.id.toLowerCase()));

  for (const bundled of BUNDLED_DYNAMIC_OCR_META) {
    const key = bundled.id.toLowerCase();
    if (!seenIds.has(key)) {
      combinedMeta.push({ ...bundled });
      seenIds.add(key);
    }
  }

  for (const ext of registeredDynamicOcr) {
    const existing = combinedMeta.find((m) => m.id.toLowerCase() === ext.id.toLowerCase());
    if (existing) {
      if (ext.name) existing.name = ext.name;
      if (ext.bestFor && ext.bestFor.length > 0) existing.bestFor = ext.bestFor;
      if (ext.weaknesses && ext.weaknesses.length > 0) existing.weaknesses = ext.weaknesses;
      if (ext.version) existing.badge = `JS v${ext.version}`;
    } else {
      combinedMeta.push({
        id: ext.id,
        name: ext.name || ext.id,
        category: 'web_free' as OcrEngineBenchmarkProfile['category'],
        badge: `JS v${ext.version || '1.0'}`,
        vramOrDiskMb: 0,
        supportsWordBoxes: true,
        defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
        bestFor: ext.bestFor && ext.bestFor.length > 0 ? ext.bestFor : ['Rozpoznawanie tekstu OCR'],
        weaknesses: ext.weaknesses || [],
      });
      seenIds.add(ext.id.toLowerCase());
    }
  }

  for (const [id, rawEntry] of Object.entries(userOcr)) {
    const key = id.toLowerCase();
    if (seenIds.has(key)) continue;
    combinedMeta.push({
      id,
      name: rawEntry?.name || id,
      category: 'web_free',
      badge: 'MODUŁ',
      vramOrDiskMb: 0,
      supportsWordBoxes: true,
      defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
      bestFor: ['Rozpoznawanie tekstu OCR'],
      weaknesses: [],
    });
    seenIds.add(key);
  }

  const ocrSimilarityInputs = combinedMeta.map((meta) => {
    const raw = store.ocr[meta.id];
    return {
      id: meta.id,
      tested: Boolean(raw && raw.tested && raw.successCount > 0 && raw.avgLatencyMs),
      role: (meta.id === 'pp_doclayout' ? 'layout_detector' : 'ocr') as 'ocr' | 'layout_detector',
      scenes: raw?.scenes ?? {},
    };
  });
  const ocrSimilarityMap = analyzeOcrSimilarityOverlap(ocrSimilarityInputs);

  return combinedMeta.map((meta) => {
    const raw =
      store.ocr[meta.id] ||
      (meta.id === 'google_vision_free' ? store.ocr['google_free'] : undefined);
    const isTested = Boolean(raw && raw.tested && raw.successCount > 0 && raw.avgLatencyMs);

    if (!isTested || !raw) {
      const testedOnUserPc =
        raw?.testedInEnvironment === 'user_pc_live' ||
        raw?.testedInEnvironment === 'browser_polyfill_sim';
      const provenance = classifyExecutionProvenance(raw?.testedInEnvironment, false);
      const cleanLocalError = raw?.errorReason?.trim() || '';
      const pendingReason = testedOnUserPc
        ? cleanLocalError || 'Test na Twoim komputerze nie powiódł się'
        : meta.defaultPendingReason;
      const errorClassification = classifyBenchmarkError(pendingReason, testedOnUserPc);
      return {
        id: meta.id,
        name: meta.name,
        category: meta.category,
        deviceBucket: classifyOcrDeviceBucket({
          id: meta.id,
          category: meta.category,
          executionProfile: raw?.executionProfile ?? null,
        }),
        badge: meta.badge,
        role: meta.id === 'pp_doclayout' ? 'layout_detector' : 'ocr',
        tested: false,
        failedOnUserPc: testedOnUserPc,
        testedAt: raw?.testedAt ?? null,
        testedInEnvironment: raw?.testedInEnvironment ?? null,
        provenanceKind: provenance.kind,
        provenanceLabel: provenance.label,
        isSimulated: false,
        testedScenesCount: 0,
        totalScenesCount: VISUAL_BENCHMARK_SCENES.length,
        coverageRatio: 0,
        reliabilityScore: 0,
        separationScore: 0,
        executionProfile: raw?.executionProfile ?? null,
        stabilityReport: raw?.stabilityReport ?? null,
        datasetVersion: raw?.datasetVersion ?? null,
        realismLevel: raw?.realismLevel ?? 'clean',
        profileConsistency: assessProfileConsistency({
          id: meta.id,
          tested: false,
          testedScenesCount: 0,
          totalScenesCount: VISUAL_BENCHMARK_SCENES.length,
          executionProfile: raw?.executionProfile ?? null,
          datasetVersion: raw?.datasetVersion ?? null,
          currentSchemaVersion: BENCHMARK_SCHEMA_VERSION,
        }),
        pendingReason,
        errorCategory: errorClassification.category,
        errorClassification,
        avgLatencyMs: 0,
        p95LatencyMs: 0,
        p99LatencyMs: 0,
        warmP50Ms: 0,
        warmP95Ms: 0,
        coldStartMs: null,
        hasColdStartOutlier: false,
        vramOrDiskMb: meta.vramOrDiskMb,
        supportsWordBoxes: meta.supportsWordBoxes,
        hasGeometryData: meta.supportsWordBoxes,
        overallScore: 0,
        syntheticScore: 0,
        scores: {
          textAccuracy: 0,
          boundsIoU: 0,
          ghostingFree: 0,
          layoutFit: 0,
          cjkSupport: 0,
          darkUiSmallText: 0,
          stylizedShadowText: 0,
          speedScore: 0,
        },
        bboxProfile: {
          padX: 0,
          padY: 0,
          jitterPx: 0,
          baseCer: 0,
          cjkCer: 0,
          shadowCer: 0,
        },
        bestFor: meta.bestFor,
        weaknesses: meta.weaknesses,
        emptyFrameTestedCount: 0,
        falsePositiveCount: 0,
        falsePositiveRatePct: 0,
        emptyFrameCleanScore: null,
        realWorldTestedCount: 0,
        realWorldScore: null,
        avgPixelCleanScore100: null,
        avgPixelPsnrDb: null,
        avgPixelSsimPct: null,
        pixelAuditScenesCount: 0,
        tailLatencyRatio: 1,
        isTailUnstable: false,
        tailSeverityLabel: 'Stabilny (1×)',
        scoreAttribution: null,
        similarToOcrId: null,
        ocrSimilarityPct: 0,
      };
    }

    let totalBlocks = 0;
    let boxedBlocks = 0;
    let sumTextAccuracy = 0;
    let sumIoU = 0;
    let sumEmpiricalGhostingFree = 0;
    let sumEmpiricalLayoutFit = 0;
    let sumPadX = 0;
    let sumPadY = 0;
    let cjkAccSum = 0;
    let cjkCount = 0;
    let darkUiAccSum = 0;
    let darkUiCount = 0;
    let shadowAccSum = 0;
    let shadowCount = 0;
    let testedScenesCount = 0;
    let sceneSeparationSum = 0;
    let sceneSeparationCount = 0;
    const sceneDurations: number[] = [];

    for (const scene of VISUAL_BENCHMARK_SCENES) {
      const rawScene = raw.scenes?.[scene.id];
      if (!rawScene || !rawScene.success) continue;
      testedScenesCount++;
      if (rawScene.durationMs > 0) sceneDurations.push(rawScene.durationMs);

      const hasBoxLines = Array.isArray(rawScene.lines) && rawScene.lines.length > 0;
      const matchReport = hasBoxLines ? matchOcrLinesToBlocks(scene.blocks, rawScene.lines) : null;
      if (matchReport) {
        sceneSeparationSum += matchReport.separationScore;
        sceneSeparationCount++;
      }

      const plainLines = !hasBoxLines
        ? (rawScene.recognizedText || '')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
        : [];

      for (const gt of scene.blocks) {
        totalBlocks++;
        let acc = 0;
        let hasMatchedAcc = false;

        if (matchReport) {
          const agg = matchReport.matchesByBlockId[gt.id];
          if (agg && agg.unionRect) {
            const cer = computeCer(agg.recognizedText, gt.sourceText);
            acc = Math.max(0, 100 - cer);
            hasMatchedAcc = true;
            boxedBlocks++;
            const matchedRect = agg.unionRect;
            const iou = computeBoundingBoxIoU(matchedRect, gt.tightBounds);
            sumIoU += iou;
            sumPadX += (matchedRect.w - gt.tightBounds.w) / 2;
            sumPadY += (matchedRect.h - gt.tightBounds.h) / 2;

            const shadowDx = gt.hasDropShadow ? (gt.shadowOffsetPx?.dx ?? 3) : 0;
            const shadowDy = gt.hasDropShadow ? (gt.shadowOffsetPx?.dy ?? 3) : 0;
            const fullOrigFootprint: Rect = {
              x: gt.tightBounds.x,
              y: gt.tightBounds.y,
              w: gt.tightBounds.w + shadowDx,
              h: gt.tightBounds.h + shadowDy,
            };
            const inpaintPad = meta.supportsWordBoxes
              ? Math.max(3, Math.min(12, Math.round(matchedRect.h * 0.12)))
              : 1;
            const inpaintBounds: Rect = agg.realInpaintBounds ?? {
              x: Math.max(0, matchedRect.x - inpaintPad),
              y: Math.max(0, matchedRect.y - inpaintPad),
              w: matchedRect.w + inpaintPad * 2,
              h: matchedRect.h + inpaintPad * 2,
            };
            const effectiveSafeBounds: Rect = agg.realSafeBounds ?? gt.safeBounds;
            const uncoveredPct = computeRectOverflowPct(fullOrigFootprint, inpaintBounds);
            const ghostScore = Math.max(
              0,
              Math.min(100, 100 - uncoveredPct * 1.15 - (100 - iou) * 0.12 - agg.overMergedWith.length * 8)
            );
            sumEmpiricalGhostingFree += ghostScore;

            const mockTranslated =
              gt.translations.GoogleFree || Object.values(gt.translations)[0] || gt.sourceText;
            const solved = solveBlockLayout(
              {
                text: agg.recognizedText || gt.sourceText,
                x: matchedRect.x,
                y: matchedRect.y,
                width: matchedRect.w,
                height: matchedRect.h,
                words: [],
                translated_text: mockTranslated,
                text_color: gt.textColor,
                bg_color: gt.bgColor,
                font_size: gt.fontSize,
                is_bold: gt.isBold,
                line_count: gt.lineCount,
                tight_bounds: agg.realTightBounds ?? matchedRect,
                safe_bounds: effectiveSafeBounds,
                block_kind: gt.blockKind,
                alignment: gt.alignment,
                inpaint_bounds: inpaintBounds,
              },
              0
            );
            const overflowPct = computeRectOverflowPct(solved.renderBox, effectiveSafeBounds);
            const overMergePenalty = agg.overMergedWith.length * 14;
            const wrapPenalty =
              gt.blockKind === 'single_line_widget' && solved.lines.length > 1
                ? 18
                : Math.abs(solved.lines.length - gt.lineCount) * 5;
            const fitScore = Math.max(
              0,
              Math.min(100, 100 - overflowPct * 0.7 - overMergePenalty - wrapPenalty - (cer > 8 ? cer * 0.25 : 0))
            );
            sumEmpiricalLayoutFit += fitScore;
          }
        } else if (rawScene.recognizedText.trim().length > 0) {
          acc = findBestPlainTextAccuracy(gt.sourceText, plainLines, rawScene.recognizedText);
          hasMatchedAcc = true;
        }

        if (hasMatchedAcc) {
          sumTextAccuracy += acc;
        }
        if (gt.lang === 'ja' || gt.lang === 'zh' || gt.lang === 'ko') {
          cjkAccSum += acc;
          cjkCount++;
        }
        if (scene.backgroundKind === 'dark_ui_cards') {
          darkUiAccSum += acc;
          darkUiCount++;
        }
        if (gt.hasDropShadow) {
          shadowAccSum += acc;
          shadowCount++;
        }
      }
    }

    const latBreakdown = computeLatencyBreakdown(sceneDurations, {
      coldStartMs: raw.coldStartMs,
      warmLatencies: raw.warmLatencies,
    });
    const avgLatencyMs = Math.round(raw.avgLatencyMs ?? (latBreakdown.avgMs || 760));
    const warmP50Ms = Math.round(
      raw.warmP50Ms ?? (sceneDurations.length > 0 ? latBreakdown.warmP50Ms : avgLatencyMs)
    );
    const warmP95Ms = Math.round(
      raw.warmP95Ms ?? (sceneDurations.length > 0 ? latBreakdown.warmP95Ms : avgLatencyMs)
    );
    const p95LatencyMs = Math.round(raw.p95LatencyMs ?? warmP95Ms);
    const allOcrSamples = raw.warmLatencies && raw.warmLatencies.length > 0 ? raw.warmLatencies : sceneDurations;
    const p99LatencyMs =
      computeP99LatencyMs(allOcrSamples) ?? Math.max(p95LatencyMs, Math.round(p95LatencyMs * 1.08));

    const hasAnyBoxData = boxedBlocks > 0;
    const hasGeometryData = meta.supportsWordBoxes && hasAnyBoxData;
    const textAccuracy = totalBlocks > 0 ? Math.round(sumTextAccuracy / totalBlocks) : 0;
    const boundsIoU = hasGeometryData ? Math.round(sumIoU / boxedBlocks) : 0;
    const padX = hasGeometryData ? Math.round(sumPadX / boxedBlocks) : 0;
    const padY = hasGeometryData ? Math.round(sumPadY / boxedBlocks) : 0;
    const geometricGhostingFree = hasGeometryData
      ? Math.max(0, Math.min(100, Math.round(sumEmpiricalGhostingFree / boxedBlocks)))
      : 0;
    const pixelReportsForEngine = Object.values(store.pixelInpaintReports ?? {}).filter(
      (r) => r.ocrEngineId === meta.id
    );
    const pixelAuditScenesCount = pixelReportsForEngine.length;
    const avgPixelCleanScore100 =
      pixelAuditScenesCount > 0
        ? Math.round(
            pixelReportsForEngine.reduce((s, r) => s + r.cleanScore100, 0) / pixelAuditScenesCount
          )
        : null;
    const avgPixelPsnrDb =
      pixelAuditScenesCount > 0
        ? Number(
            (
              pixelReportsForEngine.reduce((s, r) => s + r.psnrDb, 0) / pixelAuditScenesCount
            ).toFixed(1)
          )
        : null;
    const avgPixelSsimPct =
      pixelAuditScenesCount > 0
        ? Number(
            (
              pixelReportsForEngine.reduce((s, r) => s + r.ssimPct, 0) / pixelAuditScenesCount
            ).toFixed(1)
          )
        : null;
    const ghostingFree =
      hasGeometryData && avgPixelCleanScore100 !== null
        ? Math.max(0, Math.min(100, Math.round(geometricGhostingFree * 0.65 + avgPixelCleanScore100 * 0.35)))
        : geometricGhostingFree;
    const layoutFit = hasGeometryData
      ? Math.max(0, Math.min(100, Math.round(sumEmpiricalLayoutFit / boxedBlocks)))
      : 0;
    const separationScore =
      hasGeometryData && sceneSeparationCount > 0
        ? Math.round(sceneSeparationSum / sceneSeparationCount)
        : 0;
    const cjkSupport = cjkCount > 0 ? Math.round(cjkAccSum / cjkCount) : textAccuracy;
    const darkUiSmallText = darkUiCount > 0 ? Math.round(darkUiAccSum / darkUiCount) : textAccuracy;
    const stylizedShadowText = shadowCount > 0 ? Math.round(shadowAccSum / shadowCount) : textAccuracy;
    const speedScore = computeSpeedScoreFromLatency(warmP50Ms || avgLatencyMs);

    const rawNonSpeedQuality = hasGeometryData
      ? textAccuracy * 0.26 +
        boundsIoU * 0.19 +
        ghostingFree * 0.17 +
        layoutFit * 0.14 +
        cjkSupport * 0.08 +
        separationScore * 0.06
      : textAccuracy * 0.44 +
        cjkSupport * 0.12 +
        darkUiSmallText * 0.10 +
        stylizedShadowText * 0.08;

    const coverageStats = computeOcrCoverageAdjustedScore(
      rawNonSpeedQuality,
      speedScore,
      testedScenesCount,
      VISUAL_BENCHMARK_SCENES.length
    );

    const emptyStats = aggregateEmptyFrameStats(raw.scenes);
    const rwEval = evaluateRealWorldOcrSceneScores(raw.scenes, {
      computeIoU: computeBoundingBoxIoU,
      findPlainAcc: findBestPlainTextAccuracy,
    });
    const syntheticScore = Number(coverageStats.overallScore.toFixed(1));
    let finalOverallScore = syntheticScore;
    if (rwEval.testedCount > 0) {
      finalOverallScore = syntheticScore * 0.55 + rwEval.realWorldScore * 0.45;
    }
    if (emptyStats.emptyFrameTestedCount > 0 && emptyStats.emptyFrameCleanScore !== null) {
      const hallucinationPenalty = ((100 - emptyStats.emptyFrameCleanScore) / 100) * 10;
      finalOverallScore -= hallucinationPenalty;
    }
    finalOverallScore = Number(Math.max(0, Math.min(100, finalOverallScore)).toFixed(1));

    const envStr = raw.testedInEnvironment ?? 'linux_chromium_canvas_live';
    const provenance = classifyExecutionProvenance(envStr, true);
    const ocrSim = ocrSimilarityMap[meta.id];
    const weaknesses = [...meta.weaknesses];
    if (ocrSim) {
      weaknesses.unshift(
        `Wysokie podobieństwo tekstowe OCR: ${ocrSim.similarityPct}% wspólnych odczytów z ${ocrSim.similarToEngineId}`
      );
    }
    if (provenance.isSimulated) {
      weaknesses.unshift(
        'Pomiar z symulacji przeglądarkowej (Mock Polyfill) — wykluczony z rankingu natywnego'
      );
    }

    const tailStats = computeTailLatencyStability(warmP50Ms || avgLatencyMs, p95LatencyMs);
    const scoreAttribution = buildOcrScoreAttribution({
      overallScore: finalOverallScore,
      syntheticScore,
      realWorldScore: rwEval.testedCount > 0 ? rwEval.realWorldScore : null,
      realWorldTestedCount: rwEval.testedCount,
      hasGeometryData,
      textAccuracy,
      boundsIoU,
      ghostingFree,
      falsePositiveRatePct: emptyStats.falsePositiveRatePct,
      emptyFrameTestedCount: emptyStats.emptyFrameTestedCount,
      emptyFrameCleanScore: emptyStats.emptyFrameCleanScore,
      testedScenesCount,
      totalScenesCount: VISUAL_BENCHMARK_SCENES.length,
      warmP50Ms: warmP50Ms || avgLatencyMs,
      p95LatencyMs,
      pixelAuditScenesCount,
    });

    return {
      id: meta.id,
      name: meta.name,
      category: meta.category,
      deviceBucket: classifyOcrDeviceBucket({
        id: meta.id,
        category: meta.category,
        executionProfile: raw.executionProfile ?? null,
      }),
      badge: meta.badge,
      role: meta.id === 'pp_doclayout' ? 'layout_detector' : 'ocr',
      tested: true,
      failedOnUserPc: false,
      testedAt: raw.testedAt ?? null,
      testedInEnvironment: envStr,
      provenanceKind: provenance.kind,
      provenanceLabel: provenance.label,
      isSimulated: provenance.isSimulated,
      testedScenesCount,
      totalScenesCount: VISUAL_BENCHMARK_SCENES.length,
      coverageRatio: coverageStats.coverageRatio,
      reliabilityScore: coverageStats.reliabilityScore,
      separationScore,
      executionProfile: raw.executionProfile ?? null,
      stabilityReport: raw.stabilityReport ?? null,
      datasetVersion: raw.datasetVersion ?? null,
      realismLevel: raw.realismLevel ?? 'clean',
      profileConsistency: assessProfileConsistency({
        id: meta.id,
        tested: true,
        testedScenesCount,
        totalScenesCount: VISUAL_BENCHMARK_SCENES.length,
        warmP50Ms,
        executionProfile: raw.executionProfile ?? null,
        datasetVersion: raw.datasetVersion ?? null,
        currentSchemaVersion: BENCHMARK_SCHEMA_VERSION,
      }),
      pendingReason: null,
      avgLatencyMs,
      p95LatencyMs,
      p99LatencyMs,
      warmP50Ms,
      warmP95Ms,
      coldStartMs: latBreakdown.coldStartMs,
      hasColdStartOutlier: latBreakdown.hasColdStartOutlier,
      vramOrDiskMb: meta.vramOrDiskMb,
      supportsWordBoxes: meta.supportsWordBoxes,
      hasGeometryData,
      overallScore: finalOverallScore,
      syntheticScore,
      scores: {
        textAccuracy,
        boundsIoU,
        ghostingFree,
        layoutFit,
        cjkSupport,
        darkUiSmallText,
        stylizedShadowText,
        speedScore,
      },
      bboxProfile: {
        padX,
        padY,
        jitterPx: raw.stabilityReport?.avgBoxJitterPx ?? 1.0,
        baseCer: Number(((100 - textAccuracy) / 100).toFixed(3)),
        cjkCer: Number(((100 - cjkSupport) / 100).toFixed(3)),
        shadowCer: Number(((100 - stylizedShadowText) / 100).toFixed(3)),
      },
      bestFor: meta.bestFor,
      weaknesses,
      emptyFrameTestedCount: emptyStats.emptyFrameTestedCount,
      falsePositiveCount: emptyStats.falsePositiveCount,
      falsePositiveRatePct: emptyStats.falsePositiveRatePct,
      emptyFrameCleanScore: emptyStats.emptyFrameCleanScore,
      realWorldTestedCount: rwEval.testedCount,
      realWorldScore: rwEval.testedCount > 0 ? rwEval.realWorldScore : null,
      avgPixelCleanScore100,
      avgPixelPsnrDb,
      avgPixelSsimPct,
      pixelAuditScenesCount,
      tailLatencyRatio: tailStats.tailRatio,
      isTailUnstable: tailStats.isTailUnstable,
      tailSeverityLabel: tailStats.label,
      scoreAttribution,
      similarToOcrId: ocrSim?.similarToEngineId ?? null,
      ocrSimilarityPct: ocrSim?.similarityPct ?? 0,
    };
  });
}
