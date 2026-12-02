import { stripDataUrlPrefix } from '../../utils/imageClipboard.ts';
import type { OcrResultPayload } from '../../types';

export interface TestFeedbackAction {
  label: string;
  onClick: () => void;
  icon?: 'hard-drive';
}

export interface TestFeedbackState {
  type: 'success' | 'error' | 'info';
  title: string;
  message: string;
  durationMs?: number;
  previewImageUrl?: string;
  copyText?: string;
  audioUrl?: string;
  audioMeta?: string;
  action?: TestFeedbackAction;
  secondaryAction?: TestFeedbackAction;
}

export interface EngineTestRunnerDeps {
  ocrImageBase64?: (imageBase64: string, lang: string, engine?: string) => Promise<string>;
  startInteractiveSnipping?: (
    lang: string,
    engine?: string,
    multiEngines?: string[]
  ) => Promise<OcrResultPayload | null>;
  translateText?: (
    text: string,
    fromLang: string,
    toLang: string,
    provider?: string
  ) => Promise<string>;
  playSuccess: () => void;
  playError: () => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
}

/**
 * Measures asynchronous execution latency in rounded milliseconds.
 */
export async function timed<T>(task: () => Promise<T>): Promise<{ value: T; elapsedMs: number }> {
  const start = performance.now();
  const value = await task();
  return { value, elapsedMs: Math.round(performance.now() - start) };
}

/**
 * Renders high-contrast sample text onto an offscreen canvas PNG for live OCR engine testing.
 */
export function renderOcrTestImageBase64(text: string): { base64: string; dataUrl: string } {
  const cleanText = text.trim() || 'Visiglot OCR Test 2026';
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  const fontSpec = '600 32px "Segoe UI", "Microsoft YaHei", "Meiryo", Arial, sans-serif';
  ctx.font = fontSpec;
  const lines = cleanText.split(/\r?\n/).filter((l) => l.length > 0);
  const measuredWidths = lines.map((line) => ctx.measureText(line).width);
  const maxTextWidth = Math.max(220, ...measuredWidths);

  const paddingX = 48;
  const paddingY = 36;
  const lineHeight = 44;
  canvas.width = Math.max(420, Math.min(1800, Math.ceil(maxTextWidth + paddingX * 2)));
  canvas.height = Math.max(116, Math.ceil(lines.length * lineHeight + paddingY * 2));

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.font = fontSpec;
  ctx.fillStyle = '#111111';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const startY = canvas.height / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, idx) => {
    ctx.fillText(line, canvas.width / 2, startY + idx * lineHeight);
  });

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = stripDataUrlPrefix(dataUrl);
  return { base64, dataUrl };
}

export async function executeOcrBase64Test(params: {
  base64: string;
  previewImageUrl?: string;
  lang: string;
  engineId: string;
  engineName: string;
  includeCopyText?: boolean;
  beforeRun?: () => Promise<void>;
  deps: EngineTestRunnerDeps;
}): Promise<TestFeedbackState> {
  const {
    base64,
    previewImageUrl,
    lang,
    engineId,
    engineName,
    includeCopyText = false,
    beforeRun,
    deps,
  } = params;
  try {
    if (beforeRun) await beforeRun();
    if (!deps.ocrImageBase64) throw new Error('ocrImageBase64 dependency missing');
    const { value: recognized, elapsedMs } = await timed(() =>
      deps.ocrImageBase64!(base64, lang, engineId)
    );
    const trimmed = recognized.trim();
    if (!trimmed) {
      deps.playError();
      return {
        type: 'error',
        title: deps.t('settings.ocrTestEmptyTitle', { engine: engineName }),
        message: deps.t('settings.ocrTestEmptyDesc'),
        durationMs: elapsedMs,
        previewImageUrl,
      };
    }
    deps.playSuccess();
    return {
      type: 'success',
      title: deps.t('settings.ocrTestSuccessTitle', { engine: engineName }),
      message: trimmed,
      durationMs: elapsedMs,
      previewImageUrl,
      ...(includeCopyText ? { copyText: trimmed } : {}),
    };
  } catch (err) {
    deps.playError();
    return {
      type: 'error',
      title: deps.t('settings.ocrTestErrorTitle', { engine: engineName }),
      message: String(err),
      previewImageUrl,
    };
  }
}

export async function executeOcrSnipTest(params: {
  lang: string;
  engineId: string;
  engineName: string;
  multiEngines?: string[];
  includeCopyText?: boolean;
  beforeRun?: () => Promise<void>;
  deps: EngineTestRunnerDeps;
}): Promise<TestFeedbackState> {
  const {
    lang,
    engineId,
    engineName,
    multiEngines,
    includeCopyText = false,
    beforeRun,
    deps,
  } = params;
  try {
    if (beforeRun) await beforeRun();
    if (!deps.startInteractiveSnipping) {
      throw new Error('startInteractiveSnipping dependency missing');
    }
    const { value: res, elapsedMs } = await timed(() =>
      deps.startInteractiveSnipping!(lang, engineId, multiEngines)
    );
    if (!res) {
      return {
        type: 'info',
        title: deps.t('settings.ocrTestSnipCancelledTitle'),
        message: deps.t('settings.ocrTestSnipCancelledDesc'),
      };
    }
    const previewImageUrl = res.image_base64
      ? `data:image/png;base64,${res.image_base64}`
      : undefined;
    const multiFirst = res.multi_results?.[0];
    if (multiFirst && !multiFirst.success) {
      deps.playError();
      return {
        type: 'error',
        title: deps.t('settings.ocrTestErrorTitle', { engine: engineName }),
        message: multiFirst.error || deps.t('settings.ocrTestEmptyDesc'),
        durationMs: multiFirst.duration_ms || elapsedMs,
        previewImageUrl,
      };
    }
    const trimmed = (res.recognized_text || '').trim();
    if (!trimmed) {
      deps.playError();
      return {
        type: 'error',
        title: deps.t('settings.ocrTestEmptyTitle', { engine: engineName }),
        message: deps.t('settings.ocrTestEmptyDesc'),
        durationMs: elapsedMs,
        previewImageUrl,
      };
    }
    deps.playSuccess();
    return {
      type: 'success',
      title: deps.t('settings.ocrTestSuccessTitle', { engine: engineName }),
      message: trimmed,
      durationMs: elapsedMs,
      previewImageUrl,
      ...(includeCopyText ? { copyText: trimmed } : {}),
    };
  } catch (err) {
    deps.playError();
    return {
      type: 'error',
      title: deps.t('settings.ocrTestErrorTitle', { engine: engineName }),
      message: String(err),
    };
  }
}

export async function executeTranslatorSingleTest(params: {
  sample: string;
  fromLang: string;
  toLang: string;
  providerId: string;
  providerName: string;
  includeCopyText?: boolean;
  beforeRun?: () => Promise<void>;
  deps: EngineTestRunnerDeps;
}): Promise<TestFeedbackState> {
  const {
    sample,
    fromLang,
    toLang,
    providerId,
    providerName,
    includeCopyText = false,
    beforeRun,
    deps,
  } = params;
  const trimmedSample = sample.trim();
  if (!trimmedSample) {
    deps.playError();
    return {
      type: 'error',
      title: deps.t('settings.translationTestEmptyInputTitle'),
      message: deps.t('settings.translationTestEmptyInputDesc'),
    };
  }
  try {
    if (beforeRun) await beforeRun();
    if (!deps.translateText) throw new Error('translateText dependency missing');
    const { value: translated, elapsedMs } = await timed(() =>
      deps.translateText!(trimmedSample, fromLang, toLang, providerId)
    );
    const trimmed = translated.trim();
    if (!trimmed) {
      deps.playError();
      return {
        type: 'error',
        title: deps.t('settings.translationTestEmptyOutputTitle', { provider: providerName }),
        message: deps.t('settings.translationTestEmptyOutputDesc'),
        durationMs: elapsedMs,
      };
    }
    deps.playSuccess();
    return {
      type: 'success',
      title: deps.t('settings.translationTestSuccessTitle', { provider: providerName }),
      message: trimmed,
      durationMs: elapsedMs,
      ...(includeCopyText ? { copyText: trimmed } : {}),
    };
  } catch (err) {
    deps.playError();
    return {
      type: 'error',
      title: deps.t('settings.translationTestErrorTitle', { provider: providerName }),
      message: String(err),
    };
  }
}
