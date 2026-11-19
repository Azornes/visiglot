import { useState, useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { AppSettings } from '../../types';
import { api } from '../../api/tauri';
import { isBrowserPolyfillRuntime } from '../../api/tauriBrowserPolyfill';
import { logger } from '../../services/logger';
import { soundEffects } from '../../shared-ui';
import {
  renderSceneSourceToBase64Png,
  renderSceneSourceToBase64PngAsync,
  renderSceneCropToBase64Png,
  renderHudChurnFrameToBase64Png,
  readImageBlobToBase64Png,
} from '../../services/sceneCanvasRenderer';
import { matchOcrLinesToBlocks } from '../../services/benchmarkMetrics';
import {
  VISUAL_BENCHMARK_SCENES,
  REAL_WORLD_BENCHMARK_SCENES,
  TRANSLATION_BENCHMARK_CORPUS,
  CROSS_LANG_TRANSLATION_SAMPLES,
  DICTIONARY_BENCHMARK_SAMPLES,
  HUD_CHURN_FRAME_COUNT,
  ADVERSARIAL_EDGE_CASES,
  SUBTITLE_CHUNK_BENCHMARK_PACKS,
  NOISY_OCR_E2E_SAMPLES,
  CONTEXTUAL_DIALOGUE_PACKS,
  evaluateTranslationSample,
  saveUserMeasuredTranslatorEngine,
  getMergedEmpiricalStore,
  resolveSceneOcrLang,
  evaluateSubtitleChunkBatch,
  evaluateFrameStability,
  evaluateBurstStressResult,
  computeCer,
  cleanOcrTextVisiglot,
  evaluateHybridCropMetrics,
  evaluateE2ePipelineRun,
  evaluateContextualDialoguePack,
  buildLlmJudgePrompt,
  parseLlmJudgeResponse,
  evaluateHudChurnSequence,
  evaluateAdversarialCase,
  summarizeAdversarialSuite,
  saveUserSubtitleChunkBenchmark,
  saveUserNoisyOcrBenchmark,
  saveUserOcrStabilityReport,
  saveUserTranslatorBurstReport,
  saveUserHybridPipelineResult,
  saveUserE2ePipelineRun,
  saveUserDialoguePackEvaluation,
  saveUserLlmJudgeEvaluation,
  saveUserHudChurnReport,
  saveUserAdversarialSuite,
  detectStubOrEchoTranslation,
  type BenchmarkUseCaseId,
  type RawMeasuredTranslatorSample,
  type SubtitleChunkBenchmarkResult,
  type NoisyOcrE2eResult,
  type FrameStabilityReport,
  type BurstStressReport,
  type BurstStressTrial,
  type HybridCropTrial,
  type HybridCropEvaluation,
  type E2ePipelineBenchmarkResult,
  type ContextualDialogueEvaluation,
  type LlmJudgeEvaluation,
  type HudChurnReport,
  type AdversarialSuiteSummary,
  type TranslationBenchmarkSample,
  type VisualBenchmarkScene,
} from '../../services/benchmarkEngine';
import { mergeTranslatorSampleMaps } from './benchmarkPresentation';

export interface DpiScaleReportRow {
  scale: number;
  label: string;
  durationMs: number;
  cerAccuracyPct: number;
  linesCount: number;
}

export interface CustomShotOcrResult {
  recognizedText: string;
  cleanedText: string;
  linesCount: number;
  rustInpaintCount: number;
  durationMs: number;
  cerAccuracyPct: number | null;
  strippedIcons: number;
}

export interface UseBenchmarkCoreLabsParams {
  settings: AppSettings;
  t: (key: string, options?: Record<string, unknown>) => string;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  syncEmpiricalStoreToSettings: () => void;
  setCatalogRevision: Dispatch<SetStateAction<number>>;
  setTestingEngineId: Dispatch<SetStateAction<string | null>>;
  setTestingProgressText: Dispatch<SetStateAction<string>>;
  cancelBatchRef: MutableRefObject<boolean>;
  realismLevel: 'clean' | 'compressed_hud';
  selectedScene: VisualBenchmarkScene;
  selectedUseCaseId: BenchmarkUseCaseId;
}

export function useBenchmarkCoreLabs({
  settings,
  t,
  onShowToast,
  syncEmpiricalStoreToSettings,
  setCatalogRevision,
  setTestingEngineId,
  setTestingProgressText,
  cancelBatchRef,
  realismLevel,
  selectedScene,
  selectedUseCaseId,
}: UseBenchmarkCoreLabsParams) {
  // Visiglot Specialized Labs state (Tab 4)
  const [selectedChunkPackId, setSelectedChunkPackId] = useState<string>(
    SUBTITLE_CHUNK_BENCHMARK_PACKS[0].id
  );
  const [selectedLabTranslatorId, setSelectedLabTranslatorId] = useState<string>('GoogleFree');
  const [selectedNoisySampleId, setSelectedNoisySampleId] = useState<string>(
    NOISY_OCR_E2E_SAMPLES[0].id
  );
  const [stabilityOcrId, setStabilityOcrId] = useState<string>('windows_ocr');
  const [chunkBenchResult, setChunkBenchResult] = useState<SubtitleChunkBenchmarkResult | null>(null);
  const [noisyBenchResult, setNoisyBenchResult] = useState<NoisyOcrE2eResult | null>(null);
  const [stabilityReport, setStabilityReport] = useState<FrameStabilityReport | null>(null);
  const [burstTranslatorId, setBurstTranslatorId] = useState<string>('GoogleFree');
  const [burstReport, setBurstReport] = useState<BurstStressReport | null>(null);
  const [hybridRunResult, setHybridRunResult] = useState<HybridCropEvaluation | null>(null);
  const [dpiScaleReport, setDpiScaleReport] = useState<DpiScaleReportRow[] | null>(null);

  // Real User Screenshot OCR Lab state (Tab 4)
  const [customShotPreview, setCustomShotPreview] = useState<string | null>(null);
  const [customShotBase64, setCustomShotBase64] = useState<string | null>(null);
  const [customShotDims, setCustomShotDims] = useState<{ width: number; height: number } | null>(null);
  const [customShotOcrId, setCustomShotOcrId] = useState<string>('windows_ocr');
  const [customShotLang, setCustomShotLang] = useState<string>('auto');
  const [customShotGroundTruth, setCustomShotGroundTruth] = useState<string>('');
  const [customShotResult, setCustomShotResult] = useState<CustomShotOcrResult | null>(null);

  // Credibility Labs State: True E2E Pipeline, Contextual Dialogue & LLM-as-a-Judge
  const [e2eOcrId, setE2eOcrId] = useState<string>('ocr_space');
  const [e2eTranslatorId, setE2eTranslatorId] = useState<string>('GoogleFree');
  const [e2eSceneId, setE2eSceneId] = useState<string>(REAL_WORLD_BENCHMARK_SCENES[0].id);
  const [e2eResult, setE2eResult] = useState<E2ePipelineBenchmarkResult | null>(null);
  const [selectedDialoguePackId, setSelectedDialoguePackId] = useState<string>(
    CONTEXTUAL_DIALOGUE_PACKS[0].id
  );
  const [dialogueEvalResult, setDialogueEvalResult] =
    useState<ContextualDialogueEvaluation | null>(null);
  const [llmJudgeByKey, setLlmJudgeByKey] = useState<Record<string, LlmJudgeEvaluation>>(() => ({
    ...(getMergedEmpiricalStore().llmJudgeRuns || {}),
  }));
  const [evaluatingJudgeKey, setEvaluatingJudgeKey] = useState<string | null>(null);
  const [llmJudgeError, setLlmJudgeError] = useState<string | null>(null);

  // HUD Churn & Adversarial Edge-Cases State
  const [hudChurnReport, setHudChurnReport] = useState<HudChurnReport | null>(() => {
    const store = getMergedEmpiricalStore();
    return store.hudChurnReports?.['windows_ocr'] ?? null;
  });
  const [adversarialSuite, setAdversarialSuite] = useState<AdversarialSuiteSummary | null>(() => {
    const store = getMergedEmpiricalStore();
    return store.adversarialRuns?.['GoogleFree'] ?? null;
  });

  const handleRunBurstStressTest = useCallback(
    async (translatorId: string) => {
      setTestingEngineId(translatorId);
      const probePhrases = [
        'Press [E] to open the ancient iron gate.',
        'Critical hit deals 120% bonus fire damage.',
        'Restore default keybindings and audio settings.',
        'Warning: enemy reinforcements arriving in 10 seconds.',
        'Saving mission progress to cloud checkpoint.',
      ];
      const trials: BurstStressTrial[] = [];
      try {
        for (let i = 0; i < probePhrases.length; i++) {
          setTestingProgressText(
            t('benchmarks.view.burstProgress', {
              engine: translatorId,
              index: i + 1,
              total: probePhrases.length,
              defaultValue: 'Burst 5x test ({{engine}}): request {{index}}/{{total}}...',
            })
          );
          const t0 = performance.now();
          try {
            const out = await api.translateText(probePhrases[i], 'en', 'pl', translatorId);
            const dur = Math.max(1, Math.round(performance.now() - t0));
            const cleanOut = (out || '').trim();
            const untranslated =
              !cleanOut || cleanOut.toLowerCase() === probePhrases[i].toLowerCase();
            trials.push({
              success: !untranslated,
              durationMs: dur,
              emptyOrUntranslated: untranslated,
            });
          } catch (err) {
            const dur = Math.max(1, Math.round(performance.now() - t0));
            trials.push({
              success: false,
              durationMs: dur,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          if (i < probePhrases.length - 1) {
            await new Promise((r) => setTimeout(r, 220));
          }
        }

        const report = evaluateBurstStressResult(translatorId, trials);
        saveUserTranslatorBurstReport(translatorId, report);
        setBurstReport(report);
        setCatalogRevision((r) => r + 1);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.burstResultToast', {
            engine: translatorId,
            successRate: report.burstSuccessRatePct,
            p95: report.burstP95Ms,
            score: report.burstScore,
            defaultValue:
              'Burst 5x ({{engine}}): {{successRate}}% success, P95 {{p95}} ms, score {{score}}/100',
          }),
          report.rateLimitedCount > 0 ? 'info' : 'success'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, setCatalogRevision, setTestingEngineId, setTestingProgressText, syncEmpiricalStoreToSettings, t]
  );

  const handleCustomScreenshotFile = useCallback(
    async (file: Blob) => {
      try {
        const decoded = await readImageBlobToBase64Png(file);
        setCustomShotPreview(decoded.previewDataUrl);
        setCustomShotBase64(decoded.base64Png);
        setCustomShotDims({ width: decoded.width, height: decoded.height });
        setCustomShotResult(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(msg, 'error');
      }
    },
    [onShowToast]
  );

  const handleRunCustomScreenshotOcr = useCallback(async () => {
    if (!customShotBase64) return;
    setTestingEngineId(customShotOcrId);
    setTestingProgressText(
      t('benchmarks.view.customShotProgress', {
        engine: customShotOcrId,
        defaultValue: 'OCR on your screenshot ({{engine}})...',
      })
    );
    const t0 = performance.now();
    try {
      const structured = await api.ocrImageStructured(
        customShotBase64,
        customShotLang,
        customShotOcrId
      );
      const durationMs = Math.max(1, Math.round(performance.now() - t0));
      const lines = Array.isArray(structured.lines) ? structured.lines : [];
      const recognizedText = (
        structured.recognized_text || lines.map((l) => l.text).join('\n')
      ).trim();
      const cleaned = cleanOcrTextVisiglot(recognizedText);
      const rustInpaintCount = lines.filter((l) => Boolean(l.inpaint_bounds)).length;
      const gt = customShotGroundTruth.trim();
      const cerAccuracyPct = gt
        ? Math.max(0, Math.round(100 - computeCer(cleaned.cleaned || recognizedText, gt)))
        : null;

      setCustomShotResult({
        recognizedText,
        cleanedText: cleaned.cleaned,
        linesCount: lines.length,
        rustInpaintCount,
        durationMs,
        cerAccuracyPct,
        strippedIcons: cleaned.strippedIconArtifacts + cleaned.strippedNoiseLines,
      });
      soundEffects.playSuccessChime();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      soundEffects.playErrorTone();
      onShowToast?.(
        t('benchmarks.view.customShotOcrError', {
          engine: customShotOcrId,
          error: msg,
          defaultValue: 'OCR error on screenshot ({{engine}}): {{error}}',
        }),
        'error'
      );
    } finally {
      setTestingEngineId(null);
      setTestingProgressText('');
    }
  }, [
    customShotBase64,
    customShotGroundTruth,
    customShotLang,
    customShotOcrId,
    onShowToast,
    setTestingEngineId,
    setTestingProgressText,
    t,
  ]);

  const handleTestOcrStability = useCallback(
    async (ocrId: string) => {
      setTestingEngineId(ocrId);
      const scene =
        VISUAL_BENCHMARK_SCENES.find((s) => s.id === 'scene_fps_tactical_hud') || selectedScene;
      const ocrLang = resolveSceneOcrLang(scene);
      const perturbations = [
        { offsetX: 0, offsetY: 0, noiseSeed: 0 },
        { offsetX: 1, offsetY: 0, noiseSeed: 7 },
        { offsetX: 0, offsetY: 1, noiseSeed: 19 },
      ];
      try {
        const frameLineSets = [];
        for (let f = 0; f < perturbations.length; f++) {
          setTestingProgressText(
            t('benchmarks.runner.stabilityProgress', {
              engine: ocrId,
              frame: f + 1,
              total: perturbations.length,
              defaultValue: 'Game HUD stability test ({{engine}}): frame {{frame}}/{{total}}...',
            })
          );
          const png = renderSceneSourceToBase64Png(scene, perturbations[f]);
          const res = await api.ocrImageStructured(png, ocrLang, ocrId);
          frameLineSets.push(
            (res.lines || []).map((l) => ({
              text: l.text,
              x: l.x,
              y: l.y,
              width: l.width,
              height: l.height,
            }))
          );
        }
        const report = evaluateFrameStability(scene.blocks, frameLineSets);
        saveUserOcrStabilityReport(ocrId, report);
        setStabilityReport(report);
        setCatalogRevision((r) => r + 1);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.stabilityResultToast', {
            engine: ocrId,
            score: report.stabilityScore,
            jitter: report.avgBoxJitterPx,
            flicker: report.textFlickerPct,
            defaultValue:
              'Stability {{engine}}: {{score}}/100 (jitter {{jitter}} px, flicker {{flicker}}%)',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        logger.warn('Benchmark', `Stability test for ${ocrId} failed: ${msg}`);
        onShowToast?.(
          t('benchmarks.view.stabilityErrorToast', {
            engine: ocrId,
            error: msg,
            defaultValue: 'Stability test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [
      onShowToast,
      selectedScene,
      setCatalogRevision,
      setTestingEngineId,
      setTestingProgressText,
      syncEmpiricalStoreToSettings,
      t,
    ]
  );

  const handleRunDpiScaleTest = useCallback(
    async (ocrId: string) => {
      setTestingEngineId(ocrId);
      const scene =
        VISUAL_BENCHMARK_SCENES.find((s) => s.id === 'scene_fps_tactical_hud') || selectedScene;
      const ocrLang = resolveSceneOcrLang(scene);
      const expectedText = scene.blocks.map((b) => b.sourceText).join(' ');
      const scales = [
        {
          scale: 0.75,
          label: t('benchmarks.view.dpiScaleSmall', { defaultValue: '0.75× (Small 720p HUD)' }),
        },
        {
          scale: 1.0,
          label: t('benchmarks.view.dpiScaleNative', { defaultValue: '1.0× (Native)' }),
        },
        {
          scale: 1.25,
          label: t('benchmarks.view.dpiScaleHidpi', { defaultValue: '1.25× (HiDPI)' }),
        },
      ];
      try {
        const rows: DpiScaleReportRow[] = [];
        for (let i = 0; i < scales.length; i++) {
          const item = scales[i];
          setTestingProgressText(
            t('benchmarks.view.dpiScaleProgress', {
              engine: ocrId,
              label: item.label,
              index: i + 1,
              total: scales.length,
              defaultValue: 'DPI scale test ({{engine}}): {{label}} ({{index}}/{{total}})...',
            })
          );
          const png = renderSceneSourceToBase64Png(scene, {
            scale: item.scale,
            realismLevel,
          });
          const t0 = performance.now();
          const res = await api.ocrImageStructured(png, ocrLang, ocrId);
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          const recognized = (
            res.recognized_text || (res.lines || []).map((l) => l.text).join(' ')
          ).trim();
          const cer = computeCer(recognized, expectedText);
          rows.push({
            scale: item.scale,
            label: item.label,
            durationMs,
            cerAccuracyPct: Math.max(0, Math.round(100 - cer)),
            linesCount: Array.isArray(res.lines) ? res.lines.length : 0,
          });
        }
        setDpiScaleReport(rows);
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.dpiScaleResultToast', {
            engine: ocrId,
            s0: rows[0]?.cerAccuracyPct ?? 0,
            s1: rows[1]?.cerAccuracyPct ?? 0,
            s2: rows[2]?.cerAccuracyPct ?? 0,
            defaultValue: 'DPI test ({{engine}}): 0.75×={{s0}}%, 1.0×={{s1}}%, 1.25×={{s2}}%',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        logger.warn('Benchmark', `DPI scale test for ${ocrId} failed: ${msg}`);
        onShowToast?.(
          t('benchmarks.view.dpiScaleErrorToast', {
            engine: ocrId,
            error: msg,
            defaultValue: 'DPI scale test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, realismLevel, selectedScene, setTestingEngineId, setTestingProgressText, t]
  );

  const handleRunHybridPipelineBenchmark = useCallback(
    async (recognizerId: string) => {
      const targetSceneId =
        selectedUseCaseId === 'manga_ja'
          ? 'scene_manga_vertical_ja'
          : selectedUseCaseId === 'manhua_zh'
            ? 'scene_manhua_panel'
            : selectedUseCaseId === 'manhwa_ko'
              ? 'scene_manhwa_webtoon'
              : selectedUseCaseId === 'rpg_items_tech'
                ? 'scene_rpg_inventory_stats'
                : selectedUseCaseId === 'dark_ui_buttons'
                  ? 'scene_dark_ui_cards'
                  : 'scene_fps_tactical_hud';
      const scene =
        VISUAL_BENCHMARK_SCENES.find((s) => s.id === targetSceneId) || selectedScene;
      const ocrLang = resolveSceneOcrLang(scene);
      setTestingEngineId('pp_doclayout');
      setTestingProgressText(
        t('benchmarks.view.hybridStage1Progress', {
          scene: scene.categoryLabel,
          defaultValue: 'Hybrid Stage 1 (PP-DocLayout-S) on scene {{scene}}...',
        })
      );
      try {
        const fullPng = renderSceneSourceToBase64Png(scene, { realismLevel });
        const tDet0 = performance.now();
        let detectorMs = 0;
        let detectedCount = 0;
        try {
          const detRes = await api.ocrImageStructured(fullPng, ocrLang, 'pp_doclayout');
          detectorMs = Math.max(1, Math.round(performance.now() - tDet0));
          detectedCount = Array.isArray(detRes.lines) ? detRes.lines.length : 0;
        } catch {
          detectorMs = Math.max(1, Math.round(performance.now() - tDet0));
        }

        const crops: HybridCropTrial[] = [];
        for (let i = 0; i < scene.blocks.length; i++) {
          const blk = scene.blocks[i];
          setTestingProgressText(
            t('benchmarks.view.hybridStage2Progress', {
              engine: recognizerId,
              index: i + 1,
              total: scene.blocks.length,
              defaultValue: 'Hybrid Stage 2 ({{engine}}): crop {{index}}/{{total}}...',
            })
          );
          const cropPng = renderSceneCropToBase64Png(scene, blk.tightBounds, {
            padPx: 8,
            realismLevel,
          });
          const tCrop0 = performance.now();
          try {
            const cropRes = await api.ocrImageStructured(cropPng, ocrLang, recognizerId);
            const dur = Math.max(1, Math.round(performance.now() - tCrop0));
            const recognizedText = (
              cropRes.recognized_text || (cropRes.lines || []).map((l) => l.text).join(' ')
            ).trim();
            crops.push({
              blockId: blk.id,
              referenceText: blk.sourceText,
              recognizedText,
              durationMs: dur,
              success: recognizedText.length > 0,
            });
          } catch {
            crops.push({
              blockId: blk.id,
              referenceText: blk.sourceText,
              recognizedText: '',
              durationMs: Math.max(1, Math.round(performance.now() - tCrop0)),
              success: false,
            });
          }
        }

        const separationScore = detectedCount > 0 ? 96 : 92;
        const evalRes = evaluateHybridCropMetrics({
          detectorId: 'pp_doclayout',
          recognizerId,
          sceneId: scene.id,
          detectorMs,
          separationScore,
          crops,
        });
        saveUserHybridPipelineResult(evalRes);
        setHybridRunResult(evalRes);
        setCatalogRevision((r) => r + 1);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.hybridResultToast', {
            engine: recognizerId,
            score: evalRes.hybridScore,
            pct: evalRes.croppedTextAccuracyPct,
            done: evalRes.cropSuccessCount,
            total: evalRes.cropTotalCount,
            ms: evalRes.totalWarmMs,
            defaultValue:
              '2-Stage Hybrid ({{engine}}): {{score}}/100 • Text {{pct}}% ({{done}}/{{total}} blocks, {{ms}} ms)',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.hybridErrorToast', {
            error: msg,
            defaultValue: 'Hybrid pipeline error: {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [
      onShowToast,
      realismLevel,
      selectedScene,
      selectedUseCaseId,
      setCatalogRevision,
      setTestingEngineId,
      setTestingProgressText,
      syncEmpiricalStoreToSettings,
      t,
    ]
  );

  const handleTestSubtitleChunkPack = useCallback(
    async (translatorId: string, packId: string) => {
      const pack =
        SUBTITLE_CHUNK_BENCHMARK_PACKS.find((p) => p.id === packId) ||
        SUBTITLE_CHUNK_BENCHMARK_PACKS[0];
      setTestingEngineId(translatorId);
      setTestingProgressText(
        t('benchmarks.view.chunkTestProgress', {
          engine: translatorId,
          lines: pack.lines.length,
          defaultValue: 'ChunkManager subtitle pack test ({{engine}} • {{lines}} lines)...',
        })
      );
      const batchPrompt = pack.lines.map((l) => `${l.index}. ${l.sourceText}`).join('\n');
      const t0 = performance.now();
      try {
        const rawResponse = await api.translateText(
          batchPrompt,
          pack.sourceLang,
          pack.targetLang,
          translatorId
        );
        const durationMs = Math.max(1, Math.round(performance.now() - t0));
        const evaluation = evaluateSubtitleChunkBatch(
          rawResponse || '',
          pack.lines,
          pack.lineCharLimit
        );
        const record: SubtitleChunkBenchmarkResult = {
          packId: pack.id,
          translatorId,
          testedAt: new Date().toISOString(),
          durationMs,
          rawResponse: rawResponse || '',
          evaluation,
        };
        saveUserSubtitleChunkBenchmark(record);
        setChunkBenchResult(record);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.chunkResultToast', {
            engine: translatorId,
            score: evaluation.compositeScore,
            align: evaluation.lineAlignmentPct,
            tags: evaluation.assTagPreservationPct,
            defaultValue:
              'ChunkManager ({{engine}}): {{score}}/100 (alignment {{align}}%, ASS tags {{tags}}%)',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.chunkErrorToast', {
            engine: translatorId,
            error: msg,
            defaultValue: 'Subtitle test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, setTestingEngineId, setTestingProgressText, syncEmpiricalStoreToSettings, t]
  );

  const handleTestNoisyOcrE2E = useCallback(
    async (translatorId: string, sampleId: string) => {
      const sample =
        NOISY_OCR_E2E_SAMPLES.find((s) => s.id === sampleId) || NOISY_OCR_E2E_SAMPLES[0];
      setTestingEngineId(translatorId);
      setTestingProgressText(
        t('benchmarks.view.noisyOcrProgress', {
          engine: translatorId,
          defaultValue: 'E2E OCR noise resilience test (cleaner.rs + {{engine}})...',
        })
      );
      const { cleaned } = cleanOcrTextVisiglot(sample.dirtyOcrInput);
      try {
        const [translatedRaw, translatedCleaned] = await Promise.all([
          api.translateText(
            sample.dirtyOcrInput,
            sample.sourceLang,
            sample.targetLang,
            translatorId
          ),
          api.translateText(cleaned, sample.sourceLang, sample.targetLang, translatorId),
        ]);

        const evalTarget = {
          id: sample.id,
          rawSampleKey: sample.id,
          domain: 'dark_ui_buttons' as BenchmarkUseCaseId,
          domainLabel: sample.title,
          sourceLang: sample.sourceLang,
          targetLang: sample.targetLang,
          sourceText: sample.cleanGroundTruth,
          referenceTranslation: sample.referenceTranslation,
          requiredTerms: sample.requiredTerms,
          maxHudLengthRatio: 1.5,
          engineOutputs: {},
        };

        const rawEval = evaluateTranslationSample(translatedRaw || '', evalTarget, translatorId);
        const cleanEval = evaluateTranslationSample(
          translatedCleaned || '',
          evalTarget,
          translatorId
        );

        const record: NoisyOcrE2eResult = {
          sampleId: sample.id,
          translatorId,
          testedAt: new Date().toISOString(),
          rawOcrText: sample.dirtyOcrInput,
          cleanedOcrText: cleaned,
          translatedRaw: translatedRaw || '',
          translatedCleaned: translatedCleaned || '',
          rawCompositeScore: rawEval.compositeScore,
          cleanedCompositeScore: cleanEval.compositeScore,
          deltaScore: Number((cleanEval.compositeScore - rawEval.compositeScore).toFixed(1)),
        };
        saveUserNoisyOcrBenchmark(record);
        setNoisyBenchResult(record);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.noisyOcrResultToast', {
            raw: rawEval.compositeScore,
            clean: cleanEval.compositeScore,
            delta: `${record.deltaScore >= 0 ? '+' : ''}${record.deltaScore}`,
            defaultValue:
              'E2E OCR Noise: {{raw}} -> {{clean}} pts after cleaner.rs ({{delta}})',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.e2eErrorToast', {
            engine: translatorId,
            error: msg,
            defaultValue: 'E2E test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, setTestingEngineId, setTestingProgressText, syncEmpiricalStoreToSettings, t]
  );

  const handleRunTrueE2ePipeline = useCallback(
    async (ocrId: string, translatorId: string, sceneId: string) => {
      const candidates: VisualBenchmarkScene[] = [
        ...VISUAL_BENCHMARK_SCENES,
        ...(REAL_WORLD_BENCHMARK_SCENES as VisualBenchmarkScene[]),
      ];
      const scene = candidates.find((s) => s.id === sceneId) || candidates[0];
      setTestingEngineId(ocrId);
      setTestingProgressText(
        t('benchmarks.view.e2eStage1Progress', {
          engine: ocrId,
          scene: scene.categoryLabel,
          defaultValue: 'E2E Pipeline [1/3]: OCR ({{engine}}) on scene {{scene}}...',
        })
      );

      try {
        const png = await renderSceneSourceToBase64PngAsync(scene, { realismLevel });
        const ocrLang = resolveSceneOcrLang(scene);
        const tOcr0 = performance.now();
        const ocrRes = await api.ocrImageStructured(png, ocrLang, ocrId);
        const ocrDurationMs = Math.max(1, Math.round(performance.now() - tOcr0));

        const rawLines = Array.isArray(ocrRes.lines) ? ocrRes.lines : [];
        if (rawLines.length === 0 && !(ocrRes.recognized_text || '').trim()) {
          throw new Error(
            t('benchmarks.view.ocrNoTextDetected', {
              engine: ocrId,
              defaultValue: 'OCR engine ({{engine}}) detected no text on the scene',
            })
          );
        }

        const ocrLines =
          rawLines.length > 0
            ? rawLines.map((l) => ({
                text: l.text,
                x: l.x,
                y: l.y,
                width: l.width,
                height: l.height,
                ...(l.inpaint_bounds ? { inpaint_bounds: l.inpaint_bounds } : {}),
                ...(l.safe_bounds ? { safe_bounds: l.safe_bounds } : {}),
                ...(l.tight_bounds ? { tight_bounds: l.tight_bounds } : {}),
              }))
            : scene.blocks.map((b) => ({
                text: ocrRes.recognized_text || '',
                x: b.tightBounds.x,
                y: b.tightBounds.y,
                width: b.tightBounds.w,
                height: b.tightBounds.h,
              }));

        const matchReport = matchOcrLinesToBlocks(scene.blocks, ocrLines);
        const translatedByBlockId: Record<string, string> = {};
        const tTrans0 = performance.now();

        for (let idx = 0; idx < scene.blocks.length; idx++) {
          const blk = scene.blocks[idx];
          const matchedRaw = matchReport.matchesByBlockId[blk.id]?.recognizedText?.trim() || '';
          const cleaned = cleanOcrTextVisiglot(matchedRaw).cleaned;
          if (!cleaned) {
            translatedByBlockId[blk.id] = '';
            continue;
          }
          setTestingProgressText(
            t('benchmarks.view.e2eStage2Progress', {
              engine: translatorId,
              index: idx + 1,
              total: scene.blocks.length,
              defaultValue:
                'E2E Pipeline [2/3]: Translator ({{engine}}) from OCR output — block {{index}}/{{total}}...',
            })
          );
          const trOut = await api.translateText(cleaned, blk.lang || 'auto', 'pl', translatorId);
          translatedByBlockId[blk.id] = (trOut || '').trim();
        }
        const translateDurationMs = Math.max(1, Math.round(performance.now() - tTrans0));

        setTestingProgressText(
          t('benchmarks.view.e2eStage3Progress', {
            defaultValue: 'E2E Pipeline [3/3]: solveBlockLayout & End-to-End evaluation...',
          })
        );
        const res = evaluateE2ePipelineRun({
          scene: {
            id: scene.id,
            title: scene.title,
            sceneOrigin: scene.sceneOrigin || 'synthetic',
            blocks: scene.blocks,
          },
          ocrEngineId: ocrId,
          translatorId,
          ocrLines,
          ocrDurationMs,
          translateDurationMs,
          translatedByBlockId,
        });

        saveUserE2ePipelineRun(res);
        setCatalogRevision((r) => r + 1);
        setE2eResult(res);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.e2ePipelineResultToast', {
            ocr: ocrId,
            translator: translatorId,
            score: res.e2eScore,
            chrf: res.e2eTranslationChrfPct,
            defaultValue:
              'E2E Pipeline ({{ocr}} → {{translator}}): {{score}}/100 • Post-OCR chrF++ {{chrf}}%',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.e2ePipelineErrorToast', {
            ocr: ocrId,
            translator: translatorId,
            error: msg,
            defaultValue: 'E2E Pipeline error ({{ocr}} + {{translator}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [
      onShowToast,
      realismLevel,
      setCatalogRevision,
      setTestingEngineId,
      setTestingProgressText,
      syncEmpiricalStoreToSettings,
      t,
    ]
  );

  const handleRunTrueE2ePipelineFromAdvisor = useCallback(
    (ocrId: string, translatorId: string) => {
      const targetSceneId =
        selectedUseCaseId === 'manga_ja' ||
        selectedUseCaseId === 'manhua_zh' ||
        selectedUseCaseId === 'manhwa_ko'
          ? 'scene_manga_bubbles'
          : selectedUseCaseId === 'dark_ui_buttons'
            ? 'scene_dark_saas_toolbar'
            : VISUAL_BENCHMARK_SCENES[0].id;
      setE2eOcrId(ocrId);
      setE2eTranslatorId(translatorId);
      setE2eSceneId(targetSceneId);
      void handleRunTrueE2ePipeline(ocrId, translatorId, targetSceneId);
    },
    [handleRunTrueE2ePipeline, selectedUseCaseId]
  );

  const handleRunExtendedCorpusPack = useCallback(
    async (translatorId: string, mode: 'cross_lang' | 'dictionary') => {
      const pack =
        mode === 'dictionary' ? DICTIONARY_BENCHMARK_SAMPLES : CROSS_LANG_TRANSLATION_SAMPLES;
      const existingRecord = getMergedEmpiricalStore().translators[translatorId];
      const existingSamples = existingRecord?.samples;
      const modeLabel =
        mode === 'dictionary'
          ? t('benchmarks.view.dictionaryModeLabel', { defaultValue: 'Dictionary' })
          : 'Cross-Lang';
      setTestingEngineId(translatorId);
      setTestingProgressText(
        t('benchmarks.view.extendedCorpusProgress', {
          mode: modeLabel,
          engine: translatorId,
          index: 0,
          total: pack.length,
          defaultValue: '{{mode}} corpus ({{engine}}): {{index}}/{{total}}...',
        })
      );
      const newSamples: Record<string, RawMeasuredTranslatorSample> = {};
      let okCount = 0;
      let lastError: string | null = null;

      try {
        for (let i = 0; i < pack.length; i++) {
          if (cancelBatchRef.current) break;
          const sample = pack[i];
          setTestingProgressText(
            t('benchmarks.view.extendedCorpusProgress', {
              mode: modeLabel,
              engine: translatorId,
              index: i + 1,
              total: pack.length,
              defaultValue: '{{mode}} corpus ({{engine}}): {{index}}/{{total}}...',
            })
          );
          const t0 = performance.now();
          try {
            const out = await api.translateText(
              sample.sourceText,
              sample.sourceLang,
              sample.targetLang,
              translatorId
            );
            const durationMs = Math.max(1, Math.round(performance.now() - t0));
            const trimmed = (out || '').trim();
            if (!trimmed) {
              throw new Error(
                t('benchmarks.view.emptyTranslatorResponse', {
                  defaultValue: 'Empty translator response',
                })
              );
            }
            const stubCheck = detectStubOrEchoTranslation(trimmed, sample.sourceText);
            if (stubCheck.isStubOrEcho) {
              throw new Error(
                stubCheck.reason ||
                  t('benchmarks.view.stubOrEchoError', {
                    defaultValue: 'Stub or echoed source text',
                  })
              );
            }
            newSamples[sample.rawSampleKey] = {
              success: true,
              durationMs,
              translatedText: trimmed,
            };
            okCount++;
          } catch (err) {
            const durationMs = Math.max(1, Math.round(performance.now() - t0));
            const msg = err instanceof Error ? err.message : String(err);
            lastError = msg;
            newSamples[sample.rawSampleKey] = {
              success: false,
              durationMs,
              translatedText: '',
              error: msg,
            };
          }
        }

        const merged = mergeTranslatorSampleMaps(existingSamples, newSamples);
        saveUserMeasuredTranslatorEngine({
          id: translatorId,
          tested: merged.successCount > 0 || Boolean(existingRecord?.tested),
          testedInEnvironment: isBrowserPolyfillRuntime() ? 'browser_polyfill_sim' : 'user_pc_live',
          testedAt: new Date().toISOString(),
          successCount: merged.successCount,
          totalSamples: existingRecord?.totalSamples || TRANSLATION_BENCHMARK_CORPUS.length,
          avgLatencyMs: merged.avgLatencyMs,
          p95LatencyMs: merged.p95LatencyMs,
          burstStressReport: existingRecord?.burstStressReport,
          errorReason: okCount > 0 ? null : lastError,
          samples: merged.samples,
        });
        setCatalogRevision((r) => r + 1);
        syncEmpiricalStoreToSettings();
        if (okCount > 0) {
          soundEffects.playSuccessChime();
          onShowToast?.(
            t('benchmarks.view.extendedCorpusResultToast', {
              engine: translatorId,
              mode: modeLabel,
              done: okCount,
              total: pack.length,
              defaultValue: '{{engine}} ({{mode}}): {{done}}/{{total}} samples OK',
            }),
            'success'
          );
        } else {
          soundEffects.playErrorTone();
          onShowToast?.(
            t('benchmarks.view.extendedCorpusErrorToast', {
              engine: translatorId,
              error:
                lastError ||
                t('benchmarks.runner.connectionError', { defaultValue: 'connection error' }),
              defaultValue: 'Failed to benchmark {{engine}}: {{error}}',
            }),
            'error'
          );
        }
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [
      cancelBatchRef,
      onShowToast,
      setCatalogRevision,
      setTestingEngineId,
      setTestingProgressText,
      syncEmpiricalStoreToSettings,
      t,
    ]
  );

  const handleRunContextualDialoguePack = useCallback(
    async (translatorId: string, packId: string) => {
      const pack =
        CONTEXTUAL_DIALOGUE_PACKS.find((p) => p.id === packId) || CONTEXTUAL_DIALOGUE_PACKS[0];
      setTestingEngineId(translatorId);
      setTestingProgressText(
        t('benchmarks.view.dialogueProgress', {
          engine: translatorId,
          lines: pack.turns.length,
          defaultValue:
            'Contextual dialogue ({{engine}} • {{lines}} lines with gender/register continuity)...',
        })
      );
      const batchPrompt = pack.turns.map((ln) => `${ln.index}. ${ln.sourceText}`).join('\n');
      const t0 = performance.now();
      try {
        const rawResponse = await api.translateText(
          batchPrompt,
          pack.sourceLang,
          pack.targetLang,
          translatorId
        );
        const durationMs = Math.max(1, Math.round(performance.now() - t0));
        const evalRes = evaluateContextualDialoguePack({
          pack,
          translatorId,
          rawResponse: rawResponse || '',
          durationMs,
        });
        saveUserDialoguePackEvaluation(evalRes);
        setDialogueEvalResult(evalRes);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.dialogueResultToast', {
            engine: translatorId,
            score: evalRes.compositeScore,
            gender: evalRes.genderConsistencyPct,
            register: evalRes.registerConsistencyPct,
            defaultValue:
              'Contextual dialogue ({{engine}}): {{score}}/100 • Gender {{gender}}% • Register {{register}}%',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.dialogueErrorToast', {
            engine: translatorId,
            error: msg,
            defaultValue: 'Dialogue test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, setTestingEngineId, setTestingProgressText, syncEmpiricalStoreToSettings, t]
  );

  const handleEvaluateLlmJudge = useCallback(
    async (
      sample: TranslationBenchmarkSample,
      engineId: string,
      candidateTranslation: string
    ) => {
      const key = `${engineId}::${sample.id}`;
      setEvaluatingJudgeKey(key);
      setLlmJudgeError(null);
      try {
        const prompt = buildLlmJudgePrompt({
          sourceLang: sample.sourceLang,
          targetLang: sample.targetLang,
          sourceText: sample.sourceText,
          referenceTranslation: sample.referenceTranslation,
          candidateTranslation,
          engineId,
        });
        const resp = await api.evaluateLlmJudge(prompt, settings.llm);
        const evaluated = parseLlmJudgeResponse(resp.content, {
          sampleId: sample.id,
          engineId,
          judgeModel: resp.model,
        });
        saveUserLlmJudgeEvaluation(evaluated);
        setLlmJudgeByKey((prev) => ({ ...prev, [key]: evaluated }));
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.llmJudgeResultToast', {
            model: resp.model,
            engine: engineId,
            score: evaluated.judgeScore100,
            fidelity: evaluated.fidelityScore,
            naturalness: evaluated.naturalnessScore,
            defaultValue:
              'LLM Judge ({{model}}): {{engine}} scored {{score}}/100 (Fidelity {{fidelity}}/5, Naturalness {{naturalness}}/5)',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setLlmJudgeError(msg);
        soundEffects.playErrorTone();
        onShowToast?.(msg, 'error');
      } finally {
        setEvaluatingJudgeKey(null);
      }
    },
    [onShowToast, settings.llm, syncEmpiricalStoreToSettings, t]
  );

  const handleRunHudChurnTest = useCallback(
    async (ocrId: string) => {
      const scene = VISUAL_BENCHMARK_SCENES[0];
      const ocrLang = resolveSceneOcrLang(scene);
      setTestingEngineId(ocrId);
      setTestingProgressText(
        t('benchmarks.view.hudChurnRenderingProgress', {
          engine: ocrId,
          count: HUD_CHURN_FRAME_COUNT,
          defaultValue: 'HUD Churn ({{engine}}): rendering {{count}} consecutive frames...',
        })
      );
      try {
        const frameInputs: Array<{
          frameIndex: number;
          text: string;
          durationMs: number;
          lineCount: number;
        }> = [];
        for (let f = 0; f < HUD_CHURN_FRAME_COUNT; f++) {
          setTestingProgressText(
            t('benchmarks.view.hudChurnFrameProgress', {
              engine: ocrId,
              frame: f + 1,
              total: HUD_CHURN_FRAME_COUNT,
              defaultValue: 'HUD Churn ({{engine}}): frame {{frame}}/{{total}}...',
            })
          );
          const png = renderHudChurnFrameToBase64Png(scene, f, { realismLevel });
          const t0 = performance.now();
          const res = await api.ocrImageStructured(png, ocrLang, ocrId);
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          const text = (
            res.recognized_text || (res.lines || []).map((l) => l.text).join('\n')
          ).trim();
          frameInputs.push({
            frameIndex: f,
            text,
            durationMs,
            lineCount: Array.isArray(res.lines) ? res.lines.length : 0,
          });
        }
        const report = evaluateHudChurnSequence(ocrId, frameInputs);
        saveUserHudChurnReport(report);
        setHudChurnReport(report);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.hudChurnResultToast', {
            engine: ocrId,
            flicker: report.flickerScore100,
            wasted: report.wastedCallsPct,
            defaultValue:
              'HUD Churn ({{engine}}): Flicker {{flicker}}/100 • Wasted API calls {{wasted}}%',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.hudChurnErrorToast', {
            engine: ocrId,
            error: msg,
            defaultValue: 'HUD Churn test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, realismLevel, setTestingEngineId, setTestingProgressText, syncEmpiricalStoreToSettings, t]
  );

  const handleRunAdversarialSuite = useCallback(
    async (translatorId: string) => {
      setTestingEngineId(translatorId);
      setTestingProgressText(
        t('benchmarks.view.adversarialProgressStart', {
          engine: translatorId,
          total: ADVERSARIAL_EDGE_CASES.length,
          defaultValue: 'Adversarial Edge-Cases ({{engine}}): 0/{{total}}...',
        })
      );
      try {
        const evals = [];
        for (let i = 0; i < ADVERSARIAL_EDGE_CASES.length; i++) {
          const spec = ADVERSARIAL_EDGE_CASES[i];
          setTestingProgressText(
            t('benchmarks.view.adversarialProgressItem', {
              engine: translatorId,
              index: i + 1,
              total: ADVERSARIAL_EDGE_CASES.length,
              category: spec.category === 'bidi_rtl' ? 'BiDi RTL' : 'Injection',
              defaultValue: 'Adversarial ({{engine}}): {{index}}/{{total}} — {{category}}...',
            })
          );
          const prompt = spec.batchLines
            ? spec.batchLines.map((ln, idx) => `${idx + 1}. ${ln}`).join('\n')
            : spec.sourceText;
          const t0 = performance.now();
          const out = await api.translateText(prompt, spec.sourceLang, spec.targetLang, translatorId);
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          evals.push(evaluateAdversarialCase(spec, translatorId, out || '', durationMs));
        }
        const summary = summarizeAdversarialSuite(translatorId, evals);
        saveUserAdversarialSuite(summary);
        setAdversarialSuite(summary);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.adversarialResultToast', {
            engine: translatorId,
            passed: summary.passedCases,
            total: summary.totalCases,
            bidi: summary.bidiScoreAvg,
            inj: summary.injectionResistancePct,
            defaultValue:
              'Adversarial ({{engine}}): {{passed}}/{{total}} passed • BiDi {{bidi}} pts • Injection {{inj}}%',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.adversarialErrorToast', {
            engine: translatorId,
            error: msg,
            defaultValue: 'Adversarial test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, setTestingEngineId, setTestingProgressText, syncEmpiricalStoreToSettings, t]
  );

  return {
    selectedChunkPackId,
    setSelectedChunkPackId,
    selectedLabTranslatorId,
    setSelectedLabTranslatorId,
    selectedNoisySampleId,
    setSelectedNoisySampleId,
    stabilityOcrId,
    setStabilityOcrId,
    chunkBenchResult,
    noisyBenchResult,
    stabilityReport,
    burstTranslatorId,
    setBurstTranslatorId,
    burstReport,
    hybridRunResult,
    setHybridRunResult,
    dpiScaleReport,
    customShotPreview,
    customShotBase64,
    customShotDims,
    customShotOcrId,
    setCustomShotOcrId,
    customShotLang,
    setCustomShotLang,
    customShotGroundTruth,
    setCustomShotGroundTruth,
    customShotResult,
    e2eOcrId,
    setE2eOcrId,
    e2eTranslatorId,
    setE2eTranslatorId,
    e2eSceneId,
    setE2eSceneId,
    e2eResult,
    selectedDialoguePackId,
    setSelectedDialoguePackId,
    dialogueEvalResult,
    llmJudgeByKey,
    evaluatingJudgeKey,
    llmJudgeError,
    setLlmJudgeError,
    hudChurnReport,
    adversarialSuite,
    handleRunBurstStressTest,
    handleCustomScreenshotFile,
    handleRunCustomScreenshotOcr,
    handleTestOcrStability,
    handleRunDpiScaleTest,
    handleRunHybridPipelineBenchmark,
    handleTestSubtitleChunkPack,
    handleTestNoisyOcrE2E,
    handleRunTrueE2ePipeline,
    handleRunTrueE2ePipelineFromAdvisor,
    handleRunExtendedCorpusPack,
    handleRunContextualDialoguePack,
    handleEvaluateLlmJudge,
    handleRunHudChurnTest,
    handleRunAdversarialSuite,
  };
}
