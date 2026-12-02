import {
  evaluateFrameStability,
  evaluateHybridCropMetrics,
  type FrameStabilityReport,
  type GroundTruthBlock,
  type HybridCropEvaluation,
  type HybridCropTrial,
  type VisualBenchmarkScene,
} from '../../services/benchmarkEngine.ts';
import {
  renderSceneCropToBase64Png,
  renderSceneSourceToBase64Png,
} from '../../services/sceneCanvasRenderer.ts';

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

export type StructuredOcrInvoker = (
  imageBase64: string,
  lang: string,
  engine?: string
) => Promise<{
  recognized_text?: string;
  lines?: OcrStructuredLineInput[];
}>;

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
    const res = await ocrImageStructured(png, ocrLang, ocrId);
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
    const detRes = await ocrImageStructured(fullPng, ocrLang, detectorId);
    detectorMs = Math.max(1, Math.round(nowMs() - tDet0));
    detectedCount = Array.isArray(detRes.lines) ? detRes.lines.length : 0;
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
      const cropRes = await ocrImageStructured(cropPng, ocrLang, recognizerId);
      const dur = Math.max(1, Math.round(nowMs() - tCrop0));
      const recognizedText = (
        cropRes.recognized_text ||
        (cropRes.lines || []).map((l) => l.text).join(' ')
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

export interface TextUploadFileLike {
  name: string;
}

export interface TextUploadReaderLike {
  result: string | ArrayBuffer | null;
  onload: (() => void) | null;
  readAsText: (file: File) => void;
}

export interface ReadTextUploadFileParams {
  event: { target: { files: ArrayLike<File> | null; value: string } };
  onLoaded: (text: string, file: TextUploadFileLike) => void;
  createReader?: () => TextUploadReaderLike;
}

/**
 * Reads the first selected file from an input change event as UTF-8 text,
 * clears `event.target.value` for re-selection, and forwards the contents.
 */
export function readTextUploadFile(params: ReadTextUploadFileParams): boolean {
  const { event, onLoaded, createReader = () => new FileReader() } = params;
  const file = event.target.files?.[0];
  if (!file) return false;
  const reader = createReader();
  reader.onload = () => {
    onLoaded(String(reader.result || ''), file);
  };
  reader.readAsText(file);
  event.target.value = '';
  return true;
}
