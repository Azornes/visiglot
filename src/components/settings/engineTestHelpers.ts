import { stripDataUrlPrefix } from '../../utils/imageClipboard.ts';
import { formatModelBytes } from '../../utils/modelCenter.ts';
import type { SttStopResult } from '../../utils/audioCaptureSession.ts';
import type { AppSettings, OcrResultPayload, TtsAudioResult } from '../../types';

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

export function isWebSpeechTtsProvider(providerId: string): boolean {
  return providerId === 'web_speech' || providerId === 'WebSpeech' || providerId === 'system';
}

export function resolveTtsTestVoice(
  providerId: string,
  tts?: Partial<AppSettings['tts']>
): string | undefined {
  if (providerId === 'piper_tts') {
    return tts?.piper_voice || 'pl_PL-gosia-medium';
  }
  if (providerId === 'openai' || providerId === 'openai_tts') {
    return tts?.openai_voice || 'alloy';
  }
  return tts?.voice;
}

export interface WebSpeechTtsTestDeps {
  speakText: (
    text: string,
    opts: {
      langCode?: string;
      speed?: number;
      pitch?: number;
      volume?: number;
      voice?: string;
      onEnd?: () => void;
      onError?: (err: unknown) => void;
    }
  ) => boolean;
  playError?: () => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
}

export function runWebSpeechTtsTest(params: {
  text: string;
  lang: string;
  tts?: Partial<AppSettings['tts']>;
  onComplete: (feedback: TestFeedbackState) => void;
  deps: WebSpeechTtsTestDeps;
}): boolean {
  const { text, lang, tts, onComplete, deps } = params;
  const started = deps.speakText(text, {
    langCode: lang,
    speed: tts?.speed ?? 1.0,
    pitch: tts?.pitch ?? 1.0,
    volume: tts?.volume ?? 1.0,
    voice: tts?.voice,
    onEnd: () => {
      onComplete({
        type: 'success',
        title: deps.t('settings.ttsPlayedSuccessTitle'),
        message: deps.t('settings.ttsWebSpeechFinishedDesc'),
      });
    },
    onError: (err: unknown) => {
      deps.playError?.();
      onComplete({
        type: 'error',
        title: deps.t('settings.ttsWebSpeechErrorTitle'),
        message: String(err),
      });
    },
  });

  if (!started) {
    deps.playError?.();
    onComplete({
      type: 'error',
      title: deps.t('settings.ttsStartFailedTitle'),
      message: deps.t('settings.ttsWebSpeechUnavailableDesc'),
    });
  }

  return started;
}

export interface SynthesizedTtsTestDeps {
  synthesizeSpeech: (
    text: string,
    lang?: string,
    provider?: string,
    voice?: string,
    speed?: number
  ) => Promise<TtsAudioResult>;
  playError?: () => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
}

export type SynthesizedTtsTestResult =
  | {
      ok: true;
      dataUrl: string;
      audioMeta: string;
      format: string;
      sampleRate: number;
      elapsedMs: number;
      feedback: TestFeedbackState;
    }
  | {
      ok: false;
      noAudio: boolean;
      elapsedMs?: number;
      rawMessage?: string;
      feedback: TestFeedbackState;
    };

export async function executeSynthesizedTtsTest(params: {
  text: string;
  lang: string;
  providerId: string;
  tts?: Partial<AppSettings['tts']>;
  includeAudioPreview?: boolean;
  beforeRun?: () => Promise<void>;
  noAudioAction?: (rawMessage: string) => TestFeedbackAction | undefined;
  deps: SynthesizedTtsTestDeps;
}): Promise<SynthesizedTtsTestResult> {
  const {
    text,
    lang,
    providerId,
    tts,
    includeAudioPreview = false,
    beforeRun,
    noAudioAction,
    deps,
  } = params;

  try {
    if (beforeRun) await beforeRun();
    const voiceToUse = resolveTtsTestVoice(providerId, tts);
    const speed = tts?.speed ?? 1.0;
    const { value: res, elapsedMs } = await timed(() =>
      deps.synthesizeSpeech(text, lang, providerId, voiceToUse, speed)
    );

    if (!res.audio_base64 || !res.audio_base64.trim()) {
      deps.playError?.();
      const rawMessage = res.message || '';
      const action = noAudioAction?.(rawMessage);
      return {
        ok: false,
        noAudio: true,
        elapsedMs,
        rawMessage,
        feedback: {
          type: 'error',
          title: deps.t('settings.ttsNoAudioTitle'),
          message: rawMessage || deps.t('settings.ttsNoAudioDesc'),
          ...(includeAudioPreview ? { durationMs: elapsedMs } : {}),
          ...(action ? { action } : {}),
        },
      };
    }

    const mime = res.format === 'mp3' ? 'audio/mpeg' : 'audio/wav';
    const dataUrl = `data:${mime};base64,${res.audio_base64}`;
    const approxBytes = Math.floor((res.audio_base64.length * 3) / 4);
    const audioMeta = `${res.format.toUpperCase()} • ${res.sample_rate} Hz • ${formatModelBytes(approxBytes)}`;

    return {
      ok: true,
      dataUrl,
      audioMeta,
      format: res.format,
      sampleRate: res.sample_rate,
      elapsedMs,
      feedback: {
        type: 'success',
        title: deps.t('settings.ttsSynthesisSuccessTitle'),
        message: deps.t('settings.ttsSynthesisSuccessDesc', {
          ms: elapsedMs,
          format: res.format.toUpperCase(),
          rate: res.sample_rate,
        }),
        ...(includeAudioPreview
          ? {
              durationMs: elapsedMs,
              audioUrl: dataUrl,
              audioMeta,
            }
          : {}),
      },
    };
  } catch (err) {
    deps.playError?.();
    return {
      ok: false,
      noAudio: false,
      feedback: {
        type: 'error',
        title: deps.t('settings.ttsSynthesisErrorTitle'),
        message: String(err),
      },
    };
  }
}

export function createTtsAudioPlayer(
  dataUrl: string,
  tts: Partial<AppSettings['tts']> | undefined,
  handlers: {
    onEnded: () => void;
    onError: (event: string | Event) => void;
  }
): HTMLAudioElement {
  const audio = new Audio(dataUrl);
  audio.volume = Math.max(0, Math.min(1, tts?.volume ?? 1.0));
  audio.playbackRate = Math.max(0.25, Math.min(4.0, tts?.speed ?? 1.0));
  audio.onended = () => handlers.onEnded();
  audio.onerror = (event) => handlers.onError(event);
  return audio;
}

export function buildSttStopFeedback(params: {
  res: SttStopResult;
  providerName: string;
  includeAudioPreview?: boolean;
  quoteSuccessMessage?: boolean;
  playSuccess?: () => void;
  playError?: () => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
}): TestFeedbackState {
  const {
    res,
    providerName,
    includeAudioPreview = false,
    quoteSuccessMessage = false,
    playSuccess,
    playError,
    t,
  } = params;

  const audioUrl =
    includeAudioPreview && res.wavBase64
      ? `data:audio/wav;base64,${res.wavBase64}`
      : undefined;

  if (res.backend === 'native' && res.sampleCount === 0) {
    playError?.();
    return {
      type: 'error',
      title: t('settings.sttNoTextTitle'),
      message: t('settings.sttNoTextDesc'),
      ...(audioUrl ? { audioUrl } : {}),
    };
  }

  const trimmed = res.transcript.trim();
  if (!trimmed) {
    playError?.();
    return {
      type: 'error',
      title: t('settings.sttNoTextTitle'),
      message: t('settings.sttNoTextDesc'),
      ...(includeAudioPreview
        ? { durationMs: res.transcribeElapsedMs, audioUrl }
        : {}),
    };
  }

  playSuccess?.();
  return {
    type: 'success',
    title: t('settings.sttSuccessTitle', { provider: providerName }),
    message: quoteSuccessMessage ? `"${trimmed}"` : trimmed,
    ...(includeAudioPreview
      ? {
          durationMs: res.transcribeElapsedMs,
          copyText: trimmed,
          audioUrl,
          audioMeta: res.durationMs ? `${(res.durationMs / 1000).toFixed(1)} s • WAV` : undefined,
        }
      : {}),
  };
}

export interface TtsPlayCallbacks {
  onEnded?: () => void;
  onPlaybackError?: (event: string | Event) => void;
  onPlayRejected?: (err: unknown) => void;
}

export async function executeTtsProviderTest(params: {
  text: string;
  lang: string;
  providerId: string;
  tts?: Partial<AppSettings['tts']>;
  includeAudioPreview?: boolean;
  beforeRun?: () => Promise<void>;
  noAudioAction?: (rawMessage: string) => TestFeedbackAction | undefined;
  setPlaying: (playing: boolean) => void;
  setRunning?: (running: boolean) => void;
  setFeedback: (fb: TestFeedbackState | null) => void;
  playDataUrl: (
    dataUrl: string,
    tts: Partial<AppSettings['tts']> | undefined,
    callbacks?: TtsPlayCallbacks
  ) => Promise<void>;
  setFeedbackBeforePlay?: boolean;
  deps: WebSpeechTtsTestDeps & SynthesizedTtsTestDeps;
}): Promise<void> {
  const {
    text,
    lang,
    providerId,
    tts,
    includeAudioPreview = false,
    beforeRun,
    noAudioAction,
    setPlaying,
    setRunning,
    setFeedback,
    playDataUrl,
    setFeedbackBeforePlay = false,
    deps,
  } = params;

  if (isWebSpeechTtsProvider(providerId)) {
    setPlaying(true);
    setFeedback(null);
    runWebSpeechTtsTest({
      text,
      lang,
      tts,
      onComplete: (fb) => {
        setPlaying(false);
        setFeedback(fb);
      },
      deps,
    });
    return;
  }

  setRunning?.(true);
  if (!setRunning) {
    setPlaying(true);
  }
  setFeedback(null);

  try {
    const res = await executeSynthesizedTtsTest({
      text,
      lang,
      providerId,
      tts,
      includeAudioPreview,
      beforeRun,
      noAudioAction,
      deps,
    });

    if (!res.ok) {
      if (!setRunning) {
        setPlaying(false);
      }
      setFeedback(res.feedback);
      return;
    }

    if (setFeedbackBeforePlay) {
      setFeedback(res.feedback);
    }
    setPlaying(true);
    await playDataUrl(
      res.dataUrl,
      tts,
      setFeedbackBeforePlay
        ? undefined
        : {
            onEnded: () => setFeedback(res.feedback),
            onPlaybackError: (e) => {
              setFeedback({
                type: 'error',
                title: deps.t('settings.ttsPlaybackErrorTitle'),
                message: deps.t('settings.ttsPlaybackErrorDesc', { error: String(e) }),
              });
            },
            onPlayRejected: (err) => {
              setFeedback({
                type: 'error',
                title: deps.t('settings.ttsSynthesisErrorTitle'),
                message: String(err),
              });
            },
          }
    );
  } finally {
    setRunning?.(false);
  }
}
