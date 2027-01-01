import { useState, type ChangeEvent } from 'react';
import { api } from '../../../api/tauri';
import { soundEffects } from '../../../shared-ui';
import type { AppSettings } from '../../../types';
import { readImageFileAsDataUrl, stripDataUrlPrefix } from '../../../utils/imageClipboard';
import { speakText } from '../../../utils/speech';
import { useTtsAudioPlayback } from '../../../hooks/useTtsAudioPlayback';
import {
  executeOcrBase64Test,
  executeOcrSnipTest,
  executeTranslatorSingleTest,
  executeTtsProviderTest,
  renderOcrTestImageBase64,
  type TestFeedbackAction,
  type TestFeedbackState,
} from '../engineTestHelpers';

type TranslateFn = {
  (key: string): string;
  (key: string, opts: Record<string, unknown>): string;
};

export interface SharedBusyFeedbackControl {
  isBusy?: boolean;
  setIsBusy?: (busy: boolean) => void;
  setFeedback?: (fb: TestFeedbackState | null) => void;
}

export interface UseOcrEngineTestOptions extends SharedBusyFeedbackControl {
  engineId: string;
  engineName: string;
  lang: string;
  multiEngines?: string[];
  includeCopyText?: boolean;
  isBlocked?: boolean;
  beforeRun?: () => Promise<void>;
  t: TranslateFn;
}

export function useOcrEngineTest({
  engineId,
  engineName,
  lang,
  multiEngines,
  includeCopyText = false,
  isBlocked = false,
  beforeRun,
  isBusy: externalBusy,
  setIsBusy: setExternalBusy,
  setFeedback: setExternalFeedback,
  t,
}: UseOcrEngineTestOptions) {
  const [ocrText, setOcrText] = useState('Visiglot OCR Test 2026');
  const [localBusy, setLocalBusy] = useState(false);
  const [ocrMode, setOcrMode] = useState<'sample' | 'snip' | 'file' | null>(null);
  const [localFeedback, setLocalFeedback] = useState<TestFeedbackState | null>(null);

  const isTesting = externalBusy ?? localBusy;
  const setTesting = setExternalBusy ?? setLocalBusy;
  const setFeedback = setExternalFeedback ?? setLocalFeedback;

  const runBase64 = async (
    base64: string,
    previewImageUrl: string,
    mode: 'sample' | 'file'
  ) => {
    setTesting(true);
    setOcrMode(mode);
    setFeedback(null);

    try {
      const next = await executeOcrBase64Test({
        base64,
        previewImageUrl,
        lang,
        engineId,
        engineName,
        includeCopyText,
        beforeRun,
        deps: {
          ocrImageBase64: api.ocrImageBase64,
          playSuccess: () => soundEffects.playSuccessChime(),
          playError: () => soundEffects.playErrorTone(),
          t,
        },
      });
      setFeedback(next);
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({
        type: 'error',
        title: t('settings.ocrTestErrorTitle', { engine: engineName }),
        message: String(err),
      });
    } finally {
      setTesting(false);
      setOcrMode(null);
    }
  };

  const runSample = async () => {
    if (isTesting || isBlocked) return;
    try {
      const rendered = renderOcrTestImageBase64(ocrText);
      await runBase64(rendered.base64, rendered.dataUrl, 'sample');
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({
        type: 'error',
        title: t('settings.ocrTestErrorTitle', { engine: engineName }),
        message: String(err),
      });
    }
  };

  const runSnip = async () => {
    if (isTesting || isBlocked) return;
    setTesting(true);
    setOcrMode('snip');
    setFeedback({
      type: 'info',
      title: t('settings.ocrTestSnipHintTitle'),
      message: t('settings.ocrTestSnipHintDesc'),
    });

    try {
      const next = await executeOcrSnipTest({
        lang,
        engineId,
        engineName,
        multiEngines,
        includeCopyText,
        beforeRun,
        deps: {
          startInteractiveSnipping: api.startInteractiveSnipping,
          playSuccess: () => soundEffects.playSuccessChime(),
          playError: () => soundEffects.playErrorTone(),
          t,
        },
      });
      setFeedback(next);
    } finally {
      setTesting(false);
      setOcrMode(null);
    }
  };

  const runFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isTesting || isBlocked) return;
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      const base64 = stripDataUrlPrefix(dataUrl);
      await runBase64(base64, dataUrl, 'file');
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({
        type: 'error',
        title: t('settings.ocrTestErrorTitle', { engine: engineName }),
        message: String(err),
      });
    }
  };

  return {
    ocrText,
    setOcrText,
    ocrMode,
    isTesting,
    feedback: localFeedback,
    runSample,
    runSnip,
    runFile,
  };
}

export interface UseTranslatorEngineTestOptions extends SharedBusyFeedbackControl {
  providerId: string;
  providerName: string;
  fromLang: string;
  toLang: string;
  includeCopyText?: boolean;
  isBlocked?: boolean;
  beforeRun?: () => Promise<void>;
  t: TranslateFn;
}

export function useTranslatorEngineTest({
  providerId,
  providerName,
  fromLang,
  toLang,
  includeCopyText = false,
  isBlocked = false,
  beforeRun,
  isBusy: externalBusy,
  setIsBusy: setExternalBusy,
  setFeedback: setExternalFeedback,
  t,
}: UseTranslatorEngineTestOptions) {
  const [transText, setTransText] = useState(() =>
    t('settings.translationTestDefaultSample', {
      defaultValue: 'Hello! This is a live translation test in Visiglot.',
    })
  );
  const [localBusy, setLocalBusy] = useState(false);
  const [localFeedback, setLocalFeedback] = useState<TestFeedbackState | null>(null);

  const isTesting = externalBusy ?? localBusy;
  const setTesting = setExternalBusy ?? setLocalBusy;
  const setFeedback = setExternalFeedback ?? setLocalFeedback;

  const runSingle = async () => {
    if (isTesting || isBlocked) return;
    setTesting(true);
    setFeedback(null);

    try {
      const next = await executeTranslatorSingleTest({
        sample: transText,
        fromLang,
        toLang,
        providerId,
        providerName,
        includeCopyText,
        beforeRun,
        deps: {
          translateText: api.translateText,
          playSuccess: () => soundEffects.playSuccessChime(),
          playError: () => soundEffects.playErrorTone(),
          t,
        },
      });
      setFeedback(next);
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({
        type: 'error',
        title: t('settings.translationTestErrorTitle', { provider: providerName }),
        message: String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  return {
    transText,
    setTransText,
    isTesting,
    setTesting,
    feedback: localFeedback,
    setFeedback,
    runSingle,
  };
}

export interface UseTtsEngineTestOptions extends SharedBusyFeedbackControl {
  providerId: string;
  lang: string;
  tts?: Partial<AppSettings['tts']>;
  includeAudioPreview?: boolean;
  requireNonEmptyText?: boolean;
  setFeedbackBeforePlay?: boolean;
  beforeRun?: () => Promise<void>;
  noAudioAction?: (rawMessage: string) => TestFeedbackAction | undefined;
  playErrorSound?: boolean;
  t: TranslateFn;
}

export function useTtsEngineTest({
  providerId,
  lang,
  tts,
  includeAudioPreview = false,
  requireNonEmptyText = false,
  setFeedbackBeforePlay = false,
  beforeRun,
  noAudioAction,
  playErrorSound = false,
  isBusy: externalBusy,
  setIsBusy: setExternalBusy,
  setFeedback: setExternalFeedback,
  t,
}: UseTtsEngineTestOptions) {
  const [ttsText, setTtsText] = useState(() => t('settings.ttsDefaultSampleText'));
  const [localFeedback, setLocalFeedback] = useState<TestFeedbackState | null>(null);
  const {
    isPlaying: isPlayingTts,
    setIsPlaying: setIsPlayingTts,
    stopPlayback: stopTtsPlayback,
    playDataUrl: playTtsDataUrl,
  } = useTtsAudioPlayback();

  const setFeedback = setExternalFeedback ?? setLocalFeedback;

  const toggleOrRun = async () => {
    if (isPlayingTts) {
      stopTtsPlayback();
      return;
    }
    if (externalBusy) return;

    const textToSpeak = requireNonEmptyText ? ttsText.trim() : ttsText;
    if (requireNonEmptyText && !textToSpeak) {
      if (playErrorSound) soundEffects.playErrorTone();
      setFeedback({
        type: 'error',
        title: t('settings.ttsSynthesisErrorTitle'),
        message: t('plugin.interactiveTestEmptyTtsInput'),
      });
      return;
    }

    await executeTtsProviderTest({
      text: textToSpeak,
      lang,
      providerId,
      tts,
      includeAudioPreview,
      beforeRun,
      noAudioAction,
      setPlaying: setIsPlayingTts,
      setRunning: setExternalBusy,
      setFeedback,
      playDataUrl: playTtsDataUrl,
      setFeedbackBeforePlay,
      deps: {
        speakText,
        synthesizeSpeech: api.synthesizeSpeech,
        playError: playErrorSound ? () => soundEffects.playErrorTone() : undefined,
        t,
      },
    });
  };

  return {
    ttsText,
    setTtsText,
    isPlayingTts,
    stopTtsPlayback,
    feedback: localFeedback,
    setFeedback,
    toggleOrRun,
  };
}
