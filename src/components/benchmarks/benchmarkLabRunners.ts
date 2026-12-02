import {
  detectStubOrEchoTranslation,
  evaluateFrameStability,
  evaluateHybridCropMetrics,
  resolveSceneOcrLang,
  type FrameStabilityReport,
  type GroundTruthBlock,
  type HybridCropEvaluation,
  type HybridCropTrial,
  type RawMeasuredOcrScene,
  type RawMeasuredTranslatorSample,
  type VisualBenchmarkScene,
} from '../../services/benchmarkEngine.ts';
import type { RawMeasuredOcrLine } from '../../services/benchmark/benchmarkTypes.ts';
import {
  computeMultiRunStats,
  type MultiRunStats,
} from '../../services/benchmarkEnhancements.ts';
import {
  renderSceneCropToBase64Png,
  renderSceneSourceToBase64Png,
  renderSceneSourceToBase64PngAsync,
} from '../../services/sceneCanvasRenderer.ts';
import { mergeTranslatorSampleMaps } from './benchmarkPresentation.ts';

export interface OcrStabilityPerturbation {
  offsetX: number;
  offsetY: number;
  noiseSeed: number;
}

export const OCR_STABILITY_PERTURBATIONS: ReadonlyArray<OcrStabilityPerturbation> = [
  { offsetX: 0, offsetY: 0, noiseSeed: 0 },
  { offsetX: 1, offsetY: 0, noiseSeed: 7 },
  { offsetX: 0, offsetY: 1, noiseSeed: 19 },
];

export interface OcrStructuredLineInput {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StructuredOcrPayload<
  TLine extends OcrStructuredLineInput = OcrStructuredLineInput,
> {
  recognized_text?: string;
  lines?: TLine[];
}

export type StructuredOcrInvoker<
  TLine extends OcrStructuredLineInput = OcrStructuredLineInput,
> = (
  imageBase64: string,
  lang: string,
  engine?: string
) => Promise<StructuredOcrPayload<TLine>>;

export interface MeasureStructuredOcrCallParams<
  TLine extends OcrStructuredLineInput = OcrStructuredLineInput,
> {
  imageBase64: string;
  lang: string;
  engineId?: string;
  ocrImageStructured: StructuredOcrInvoker<TLine>;
  lineSeparator?: string;
  nowMs?: () => number;
}

export interface MeasuredStructuredOcrCallResult<
  TLine extends OcrStructuredLineInput = OcrStructuredLineInput,
> {
  durationMs: number;
  rawLines: TLine[];
  normalizedLines: OcrStructuredLineInput[];
  rawRecognizedText: string;
  recognizedText: string;
}

/**
 * Executes a structured OCR call with consistent elapsed timing (>= 1 ms),
 * line array normalization, and trimmed text fallback.
 */
export async function measureStructuredOcrCall<
  TLine extends OcrStructuredLineInput = OcrStructuredLineInput,
>(
  params: MeasureStructuredOcrCallParams<TLine>
): Promise<MeasuredStructuredOcrCallResult<TLine>> {
  const {
    imageBase64,
    lang,
    engineId,
    ocrImageStructured,
    lineSeparator = '\n',
    nowMs = () => performance.now(),
  } = params;

  const t0 = nowMs();
  const res = await ocrImageStructured(imageBase64, lang, engineId);
  const durationMs = Math.max(1, Math.round(nowMs() - t0));
  const rawLines = Array.isArray(res.lines) ? res.lines : [];
  const normalizedLines: OcrStructuredLineInput[] = rawLines.map((l) => ({
    text: l.text,
    x: l.x,
    y: l.y,
    width: l.width,
    height: l.height,
  }));
  const rawRecognizedText = res.recognized_text || '';
  const recognizedText = (
    rawRecognizedText || rawLines.map((l) => l.text).join(lineSeparator)
  ).trim();

  return {
    durationMs,
    rawLines,
    normalizedLines,
    rawRecognizedText,
    recognizedText,
  };
}

export interface RunOcrFrameStabilityCheckParams {
  ocrId: string;
  scene: VisualBenchmarkScene;
  ocrLang: string;
  ocrImageStructured: StructuredOcrInvoker;
  perturbations?: ReadonlyArray<OcrStabilityPerturbation>;
  renderFrame?: (
    scene: VisualBenchmarkScene,
    perturbation: OcrStabilityPerturbation
  ) => string;
  onFrameProgress?: (frameIndex: number, totalFrames: number) => void;
  isCancelled?: () => boolean;
}

/**
 * Runs multi-frame HUD stability perturbations sequentially for an OCR engine
 * and returns the evaluated stability report, or `null` if cancelled mid-run.
 */
export async function runOcrFrameStabilityCheck(
  params: RunOcrFrameStabilityCheckParams
): Promise<FrameStabilityReport | null> {
  const {
    ocrId,
    scene,
    ocrLang,
    ocrImageStructured,
    perturbations = OCR_STABILITY_PERTURBATIONS,
    renderFrame = (targetScene, perturbation) =>
      renderSceneSourceToBase64Png(targetScene, perturbation),
    onFrameProgress,
    isCancelled,
  } = params;

  const frameLineSets: OcrStructuredLineInput[][] = [];
  for (let f = 0; f < perturbations.length; f++) {
    if (isCancelled?.()) {
      return null;
    }
    onFrameProgress?.(f, perturbations.length);
    const png = renderFrame(scene, perturbations[f]);
    const { normalizedLines } = await measureStructuredOcrCall({
      imageBase64: png,
      lang: ocrLang,
      engineId: ocrId,
      ocrImageStructured,
    });
    frameLineSets.push(normalizedLines);
  }

  if (isCancelled?.() || frameLineSets.length !== perturbations.length) {
    return null;
  }

  return evaluateFrameStability(scene.blocks, frameLineSets);
}

export interface RunTwoStageHybridEvaluationParams {
  detectorId: string;
  recognizerId: string;
  scene: VisualBenchmarkScene;
  ocrLang: string;
  realismLevel: 'clean' | 'compressed_hud';
  ocrImageStructured: StructuredOcrInvoker;
  renderFullFrame?: () => Promise<string> | string;
  renderCrop?: (block: GroundTruthBlock, index: number) => Promise<string> | string;
  onCropProgress?: (cropIndex: number, totalCrops: number) => void;
  nowMs?: () => number;
}

export interface TwoStageHybridRunOutput {
  evaluation: HybridCropEvaluation;
  detectedCount: number;
  fullPng: string;
}

/**
 * Executes the 2-stage hybrid OCR pipeline: layout detection on the full scene
 * followed by block-by-block recognizer inference and hybrid metric scoring.
 */
export async function runTwoStageHybridEvaluation(
  params: RunTwoStageHybridEvaluationParams
): Promise<TwoStageHybridRunOutput> {
  const {
    detectorId,
    recognizerId,
    scene,
    ocrLang,
    realismLevel,
    ocrImageStructured,
    renderFullFrame = () => renderSceneSourceToBase64Png(scene, { realismLevel }),
    renderCrop = (block) =>
      renderSceneCropToBase64Png(scene, block.tightBounds, { padPx: 8, realismLevel }),
    onCropProgress,
    nowMs = () => performance.now(),
  } = params;

  const fullPng = await renderFullFrame();
  const tDet0 = nowMs();
  let detectorMs = 0;
  let detectedCount = 0;
  try {
    const det = await measureStructuredOcrCall({
      imageBase64: fullPng,
      lang: ocrLang,
      engineId: detectorId,
      ocrImageStructured,
      nowMs,
    });
    detectorMs = det.durationMs;
    detectedCount = det.rawLines.length;
  } catch {
    detectorMs = Math.max(1, Math.round(nowMs() - tDet0));
  }

  const crops: HybridCropTrial[] = [];
  for (let i = 0; i < scene.blocks.length; i++) {
    const blk = scene.blocks[i];
    onCropProgress?.(i, scene.blocks.length);
    const cropPng = await renderCrop(blk, i);
    const tCrop0 = nowMs();
    try {
      const { durationMs: dur, recognizedText } = await measureStructuredOcrCall({
        imageBase64: cropPng,
        lang: ocrLang,
        engineId: recognizerId,
        ocrImageStructured,
        lineSeparator: ' ',
        nowMs,
      });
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
        durationMs: Math.max(1, Math.round(nowMs() - tCrop0)),
        success: false,
      });
    }
  }

  const separationScore = detectedCount > 0 ? 96 : 92;
  const evaluation = evaluateHybridCropMetrics({
    detectorId,
    recognizerId,
    sceneId: scene.id,
    detectorMs,
    separationScore,
    crops,
  });

  return { evaluation, detectedCount, fullPng };
}

export interface RunManagedLabTaskParams<T> {
  engineId?: string | null;
  startProgressText?: string;
  setTestingEngineId?: (engineId: string | null) => void;
  setTestingProgressText: (text: string) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onPlayErrorTone?: () => void;
  onError?: (errorMessage: string) => void;
  formatErrorToast?: (errorMessage: string) => string;
  run: () => Promise<T>;
}

/**
 * Wraps an interactive benchmark lab task with standard testing-state setup,
 * error tone/toast reporting, and guaranteed progress cleanup.
 */
export async function runManagedLabTask<T>(
  params: RunManagedLabTaskParams<T>
): Promise<T | undefined> {
  const {
    engineId,
    startProgressText,
    setTestingEngineId,
    setTestingProgressText,
    onShowToast,
    onPlayErrorTone,
    onError,
    formatErrorToast,
    run,
  } = params;

  if (engineId !== undefined) {
    setTestingEngineId?.(engineId);
  }
  if (startProgressText !== undefined) {
    setTestingProgressText(startProgressText);
  }

  try {
    return await run();
  } catch (err) {
    if (!formatErrorToast && !onError) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    onPlayErrorTone?.();
    onError?.(msg);
    if (formatErrorToast) {
      onShowToast?.(formatErrorToast(msg), 'error');
    }
    return undefined;
  } finally {
    if (engineId !== undefined) {
      setTestingEngineId?.(null);
    }
    setTestingProgressText('');
  }
}

export interface RunTranslatorPackBenchmarkParams<TRes> {
  translatorId: string;
  sourceLang: string;
  targetLang: string;
  prompt: string;
  startProgressText: string;
  setTestingEngineId: (engineId: string | null) => void;
  setTestingProgressText: (text: string) => void;
  translateText: (
    text: string,
    sourceLang: string,
    targetLang: string,
    engine?: string
  ) => Promise<string>;
  evaluate: (rawResponse: string, durationMs: number) => TRes;
  saveResult: (result: TRes) => void;
  setResult: (result: TRes) => void;
  syncEmpiricalStoreToSettings: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onPlaySuccessChime?: () => void;
  onPlayErrorTone?: () => void;
  formatSuccessToast: (result: TRes) => string;
  formatErrorToast: (errorMessage: string) => string;
  nowMs?: () => number;
}

/**
 * Runs a single-call prompt translation pack benchmark (chunk, dialogue,
 * HUD batch, ASS audit, or glossary), persists the result, and shows feedback.
 */
export async function runTranslatorPackBenchmark<TRes>(
  params: RunTranslatorPackBenchmarkParams<TRes>
): Promise<TRes | undefined> {
  const {
    translatorId,
    sourceLang,
    targetLang,
    prompt,
    startProgressText,
    setTestingEngineId,
    setTestingProgressText,
    translateText,
    evaluate,
    saveResult,
    setResult,
    syncEmpiricalStoreToSettings,
    onShowToast,
    onPlaySuccessChime,
    onPlayErrorTone,
    formatSuccessToast,
    formatErrorToast,
    nowMs = () => performance.now(),
  } = params;

  return runManagedLabTask({
    engineId: translatorId,
    startProgressText,
    setTestingEngineId,
    setTestingProgressText,
    onShowToast,
    onPlayErrorTone,
    formatErrorToast,
    run: async () => {
      const t0 = nowMs();
      const rawResponse = await translateText(prompt, sourceLang, targetLang, translatorId);
      const durationMs = Math.max(1, Math.round(nowMs() - t0));
      const result = evaluate(rawResponse || '', durationMs);
      saveResult(result);
      setResult(result);
      syncEmpiricalStoreToSettings();
      onPlaySuccessChime?.();
      onShowToast?.(formatSuccessToast(result), 'success');
      return result;
    },
  });
}

export type LabToastFeedback =
  | string
  | {
      message: string;
      type?: 'success' | 'error' | 'info';
    };

export interface RunSequentialLabBenchmarkParams<TItem, TTrial, TRes> {
  engineId?: string | null;
  items: ReadonlyArray<TItem>;
  startProgressText?: string;
  setTestingEngineId?: (engineId: string | null) => void;
  setTestingProgressText: (text: string) => void;
  formatItemProgress?: (item: TItem, index: number, total: number) => string;
  runItem: (item: TItem, index: number) => Promise<TTrial>;
  delayBetweenItemsMs?: number;
  evaluate: (trials: TTrial[], durationMs: number) => TRes;
  saveResult?: (result: TRes) => void;
  setResult: (result: TRes) => void;
  incrementCatalogRevision?: () => void;
  syncEmpiricalStoreToSettings?: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onPlaySuccessChime?: () => void;
  onPlayErrorTone?: () => void;
  onError?: (errorMessage: string) => void;
  formatSuccessToast?: (result: TRes) => LabToastFeedback;
  formatErrorToast?: (errorMessage: string) => string;
  nowMs?: () => number;
  waitMs?: (ms: number) => Promise<void>;
}

/**
 * Executes a sequential multi-sample benchmark suite inside `runManagedLabTask`,
 * updating per-item progress, collecting trials, persisting/storing the result,
 * and firing empirical sync + audio/toast feedback.
 */
export async function runSequentialLabBenchmark<TItem, TTrial, TRes>(
  params: RunSequentialLabBenchmarkParams<TItem, TTrial, TRes>
): Promise<TRes | undefined> {
  const {
    engineId,
    items,
    startProgressText,
    setTestingEngineId,
    setTestingProgressText,
    formatItemProgress,
    runItem,
    delayBetweenItemsMs,
    evaluate,
    saveResult,
    setResult,
    incrementCatalogRevision,
    syncEmpiricalStoreToSettings,
    onShowToast,
    onPlaySuccessChime,
    onPlayErrorTone,
    onError,
    formatSuccessToast,
    formatErrorToast,
    nowMs = () => performance.now(),
    waitMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = params;

  return runManagedLabTask({
    engineId,
    startProgressText,
    setTestingEngineId,
    setTestingProgressText,
    onShowToast,
    onPlayErrorTone,
    onError,
    formatErrorToast,
    run: async () => {
      const tStart = nowMs();
      const trials: TTrial[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (formatItemProgress) {
          setTestingProgressText(formatItemProgress(item, i, items.length));
        }
        trials.push(await runItem(item, i));
        if (delayBetweenItemsMs && delayBetweenItemsMs > 0 && i < items.length - 1) {
          await waitMs(delayBetweenItemsMs);
        }
      }

      const durationMs = Math.max(1, Math.round(nowMs() - tStart));
      const result = evaluate(trials, durationMs);
      saveResult?.(result);
      setResult(result);
      incrementCatalogRevision?.();
      syncEmpiricalStoreToSettings?.();
      onPlaySuccessChime?.();
      if (formatSuccessToast) {
        const toast = formatSuccessToast(result);
        if (typeof toast === 'string') {
          onShowToast?.(toast, 'success');
        } else {
          onShowToast?.(toast.message, toast.type ?? 'success');
        }
      }
      return result;
    },
  });
}

export interface TranslatorCorpusSampleInput {
  rawSampleKey: string;
  sourceText: string;
  sourceLang: string;
  targetLang: string;
}

export interface RunTranslatorCorpusEvaluationParams<
  TSample extends TranslatorCorpusSampleInput = TranslatorCorpusSampleInput,
> {
  translatorId: string;
  samples: ReadonlyArray<TSample>;
  existingSamples?: Record<string, RawMeasuredTranslatorSample>;
  repeatCount?: number;
  earlyAbortZeroSuccessAtIndex?: number;
  passLangsToStubCheck?: boolean;
  includeStubDetail?: boolean;
  emptyOutputMessage?: string;
  stubErrorMessage?: string;
  defaultErrorMessage?: string;
  isCancelled?: () => boolean;
  onSampleProgress?: (sample: TSample, index: number, total: number) => void;
  translateText: (
    text: string,
    sourceLang: string,
    targetLang: string,
    translatorId: string
  ) => Promise<string | null | undefined>;
  nowMs?: () => number;
}

export interface RunTranslatorCorpusEvaluationResult {
  newSamples: Record<string, RawMeasuredTranslatorSample>;
  merged: ReturnType<typeof mergeTranslatorSampleMaps>;
  newSuccessCount: number;
  lastError: string | null;
  wasCancelled: boolean;
  multiRunStats: MultiRunStats | null;
}

export async function runTranslatorCorpusEvaluation<
  TSample extends TranslatorCorpusSampleInput = TranslatorCorpusSampleInput,
>(
  params: RunTranslatorCorpusEvaluationParams<TSample>
): Promise<RunTranslatorCorpusEvaluationResult> {
  const {
    translatorId,
    samples,
    existingSamples,
    repeatCount = 1,
    earlyAbortZeroSuccessAtIndex,
    passLangsToStubCheck = true,
    includeStubDetail = true,
    emptyOutputMessage,
    stubErrorMessage = 'Empty or untranslated output',
    defaultErrorMessage = 'Connection error',
    isCancelled,
    onSampleProgress,
    translateText,
    nowMs = () => performance.now(),
  } = params;

  const effectiveRepeats = Math.max(1, repeatCount);
  const newSamples: Record<string, RawMeasuredTranslatorSample> = {};
  const multiRunDurations: number[] = [];
  let newSuccessCount = 0;
  let lastError: string | null = null;

  for (let i = 0; i < samples.length; i++) {
    if (isCancelled?.()) break;
    const sample = samples[i];
    onSampleProgress?.(sample, i, samples.length);

    const sampleRunDurations: number[] = [];
    let lastGoodOut = '';
    let failedMsg: string | null = null;

    for (let r = 0; r < effectiveRepeats; r++) {
      if (isCancelled?.()) break;
      const t0 = nowMs();
      try {
        const out = await translateText(
          sample.sourceText,
          sample.sourceLang,
          sample.targetLang,
          translatorId
        );
        if (isCancelled?.()) break;
        const dur = Math.max(1, Math.round(nowMs() - t0));
        const cleanOut = (out || '').trim();
        if (!cleanOut && emptyOutputMessage) {
          throw new Error(emptyOutputMessage);
        }
        const stubCheck = passLangsToStubCheck
          ? detectStubOrEchoTranslation(
              cleanOut,
              sample.sourceText,
              sample.sourceLang,
              sample.targetLang
            )
          : detectStubOrEchoTranslation(cleanOut, sample.sourceText);

        if (stubCheck.isStubOrEcho) {
          const message = includeStubDetail
            ? stubCheck.detail || stubCheck.reason || stubErrorMessage
            : stubCheck.reason || stubErrorMessage;
          throw new Error(message);
        }

        lastGoodOut = cleanOut;
        sampleRunDurations.push(dur);
        multiRunDurations.push(dur);
      } catch (err) {
        const dur = Math.max(1, Math.round(nowMs() - t0));
        failedMsg = err instanceof Error ? err.message : String(err);
        if (sampleRunDurations.length === 0) {
          sampleRunDurations.push(dur);
        }
        break;
      }
    }

    if (isCancelled?.()) break;
    if (lastGoodOut) {
      const durationMs =
        sampleRunDurations.length === 1
          ? sampleRunDurations[0]
          : computeMultiRunStats(sampleRunDurations).median;
      newSamples[sample.rawSampleKey] = {
        success: true,
        translatedText: lastGoodOut,
        durationMs,
      };
      newSuccessCount++;
    } else {
      lastError = failedMsg || defaultErrorMessage;
      newSamples[sample.rawSampleKey] = {
        success: false,
        translatedText: '',
        durationMs: sampleRunDurations[0] ?? 1,
        error: lastError,
      };
      if (
        earlyAbortZeroSuccessAtIndex !== undefined &&
        i === earlyAbortZeroSuccessAtIndex &&
        newSuccessCount === 0
      ) {
        break;
      }
    }
  }

  const wasCancelled = Boolean(isCancelled?.());
  const multiRunStats =
    effectiveRepeats > 1 && multiRunDurations.length >= 2
      ? computeMultiRunStats(multiRunDurations)
      : null;
  const merged = mergeTranslatorSampleMaps(existingSamples, newSamples);

  return {
    newSamples,
    merged,
    newSuccessCount,
    lastError,
    wasCancelled,
    multiRunStats,
  };
}

export interface RawOcrDetectedLineInput extends OcrStructuredLineInput {
  inpaint_bounds?: { x: number; y: number; w: number; h: number };
  safe_bounds?: { x: number; y: number; w: number; h: number };
  tight_bounds?: { x: number; y: number; w: number; h: number };
  text_color?: string;
  bg_color?: string;
  words?: Array<{ text: string; x: number; y: number; width: number; height: number }>;
}

/**
 * Normalizes backend OCR line payloads into `RawMeasuredOcrLine[]` for benchmark storage.
 */
export function mapRawOcrLines<TLine extends RawOcrDetectedLineInput>(
  rawLines: ReadonlyArray<TLine>
): RawMeasuredOcrLine[] {
  return rawLines.map((l) => ({
    text: l.text,
    x: l.x,
    y: l.y,
    width: l.width,
    height: l.height,
    ...(l.inpaint_bounds ? { inpaint_bounds: l.inpaint_bounds } : {}),
    ...(l.safe_bounds ? { safe_bounds: l.safe_bounds } : {}),
    ...(l.tight_bounds ? { tight_bounds: l.tight_bounds } : {}),
    ...(l.text_color ? { text_color: l.text_color } : {}),
    ...(l.bg_color ? { bg_color: l.bg_color } : {}),
    words: (l.words || []).map((w) => ({
      text: w.text,
      x: w.x,
      y: w.y,
      width: w.width,
      height: w.height,
    })),
  }));
}

export interface RunOcrCorpusEvaluationParams<
  TLine extends RawOcrDetectedLineInput = RawOcrDetectedLineInput,
> {
  engineId: string;
  scenes: ReadonlyArray<VisualBenchmarkScene>;
  existingScenes?: Record<string, RawMeasuredOcrScene>;
  realismLevel: 'clean' | 'compressed_hud';
  repeatCount?: number;
  allowEarlyFatalAbort?: boolean;
  isFatalError?: (msg: string) => boolean;
  isCancelled?: () => boolean;
  onSceneProgress?: (scene: VisualBenchmarkScene, index: number, total: number) => void;
  renderSceneBase64?: (scene: VisualBenchmarkScene) => Promise<string> | string;
  ocrImageStructured: StructuredOcrInvoker<TLine>;
  nowMs?: () => number;
}

export interface RunOcrCorpusEvaluationResult {
  mergedScenes: Record<string, RawMeasuredOcrScene>;
  warmLatencies: number[];
  newSuccessCount: number;
  lastError: string | null;
  wasCancelled: boolean;
  multiRunStats: MultiRunStats | null;
}

/**
 * Executes OCR scene corpus evaluation with optional repeat median aggregation,
 * empty-frame guard, early fatal abort, and multi-run statistics.
 */
export async function runOcrCorpusEvaluation<
  TLine extends RawOcrDetectedLineInput = RawOcrDetectedLineInput,
>(
  params: RunOcrCorpusEvaluationParams<TLine>
): Promise<RunOcrCorpusEvaluationResult> {
  const {
    engineId,
    scenes,
    existingScenes = {},
    realismLevel,
    repeatCount = 1,
    allowEarlyFatalAbort = false,
    isFatalError,
    isCancelled,
    onSceneProgress,
    renderSceneBase64 = (scene) => renderSceneSourceToBase64PngAsync(scene, { realismLevel }),
    ocrImageStructured,
    nowMs = () => performance.now(),
  } = params;

  const effectiveRepeats = Math.max(1, repeatCount);
  const mergedScenes: Record<string, RawMeasuredOcrScene> = { ...existingScenes };
  const warmLatencies: number[] = [];
  const multiRunDurations: number[] = [];
  let newSuccessCount = 0;
  let lastError: string | null = null;

  for (let i = 0; i < scenes.length; i++) {
    if (isCancelled?.()) break;
    const scene = scenes[i];
    onSceneProgress?.(scene, i, scenes.length);

    const base64Png = await renderSceneBase64(scene);
    const ocrLang = resolveSceneOcrLang(scene);
    const sceneRunDurations: number[] = [];
    let lastLines: RawMeasuredOcrLine[] = [];
    let lastRecognizedText = '';
    let failedMsg: string | null = null;

    for (let r = 0; r < effectiveRepeats; r++) {
      if (isCancelled?.()) break;
      const t0 = nowMs();
      try {
        const {
          durationMs: dur,
          rawLines,
          recognizedText,
        } = await measureStructuredOcrCall({
          imageBase64: base64Png,
          lang: ocrLang,
          engineId,
          ocrImageStructured,
          nowMs,
        });
        if (isCancelled?.()) break;

        if (!scene.isEmptyFrame && rawLines.length === 0 && !recognizedText) {
          throw new Error(
            engineId === 'pp_doclayout'
              ? 'PP-DocLayout-S detected no layout regions on this scene'
              : 'OCR engine returned no text or bounding lines'
          );
        }

        sceneRunDurations.push(dur);
        multiRunDurations.push(dur);
        lastLines = mapRawOcrLines(rawLines);
        lastRecognizedText = recognizedText;
      } catch (err) {
        const dur = Math.max(1, Math.round(nowMs() - t0));
        failedMsg = err instanceof Error ? err.message : String(err);
        if (sceneRunDurations.length === 0) {
          sceneRunDurations.push(dur);
        }
        break;
      }
    }

    if (isCancelled?.()) break;
    if (!failedMsg && sceneRunDurations.length > 0) {
      const stats = computeMultiRunStats(sceneRunDurations);
      warmLatencies.push(stats.median);
      mergedScenes[scene.id] = {
        success: true,
        durationMs: stats.median,
        recognizedText: lastRecognizedText,
        lines: lastLines,
      };
      newSuccessCount++;
    } else {
      const msg = failedMsg || 'OCR error';
      lastError = msg;
      mergedScenes[scene.id] = {
        success: false,
        durationMs: sceneRunDurations[0] ?? 1,
        recognizedText: '',
        lines: [],
        error: msg,
      };

      if (i === 0 && allowEarlyFatalAbort && isFatalError?.(msg)) {
        break;
      }
    }
  }

  const wasCancelled = Boolean(isCancelled?.());
  const multiRunStats =
    effectiveRepeats > 1 && multiRunDurations.length >= 2
      ? computeMultiRunStats(multiRunDurations)
      : null;

  return {
    mergedScenes,
    warmLatencies,
    newSuccessCount,
    lastError,
    wasCancelled,
    multiRunStats,
  };
}



