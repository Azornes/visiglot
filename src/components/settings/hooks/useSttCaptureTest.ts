import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppSettings } from '../../../types';
import {
  isEdgeLanguageSupported,
  isWebSpeechSupported,
  type WebSpeechStartOptions,
} from '../../../utils/audioRecorder';
import { createAppSttCaptureController } from '../../../utils/audioCaptureRuntime';
import {
  isBrowserWebSpeechProvider,
  isChromeSpeechProvider,
} from '../../../utils/audioCaptureSession';
import { logger } from '../../../services/logger';
import { buildSttStopFeedback, type TestFeedbackState } from '../engineTestHelpers';

export interface UseSttCaptureTestOptions {
  logSource: string;
  includeAudioPreview?: boolean;
  quoteSuccessMessage?: boolean;
  playSuccess?: () => void;
  playError?: () => void;
  formatBrowserFinalMessage?: (text: string) => string;
  onFeedback: (feedback: TestFeedbackState | null) => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
}

export interface StartSttCaptureParams {
  providerId: string;
  providerName: string;
  lang: string;
  chromeLang: string;
  webSpeechLang: string;
  edgeCheckLang?: string;
  isEdge: boolean;
  speechSettings?: Partial<AppSettings['speech']>;
  edgeOptions?: WebSpeechStartOptions;
  beforeStart?: () => Promise<void>;
  onBeforeStartNew?: () => void;
}

export function useSttCaptureTest({
  logSource,
  includeAudioPreview = false,
  quoteSuccessMessage = false,
  playSuccess,
  playError,
  formatBrowserFinalMessage,
  onFeedback,
  t,
}: UseSttCaptureTestOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const controllerRef = useRef<ReturnType<typeof createAppSttCaptureController> | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const cancelRecording = useCallback(() => {
    clearTimer();
    controllerRef.current?.cancel();
    setIsRecording(false);
    setSeconds(0);
  }, [clearTimer]);

  const stopTimerAndRecordingUi = useCallback(() => {
    clearTimer();
    setIsRecording(false);
  }, [clearTimer]);

  useEffect(() => {
    return () => {
      cancelRecording();
    };
  }, [cancelRecording]);

  const finishRecording = useCallback(
    async (params: { providerId: string; providerName: string; lang: string }) => {
      stopTimerAndRecordingUi();

      const controller = controllerRef.current;
      const backend = controller?.getActiveBackend();
      if (!controller || !backend) return;

      if (backend === 'chrome_speech' || backend === 'web_speech') {
        await controller.stop().catch(() => {});
        return;
      }

      setIsTranscribing(true);
      onFeedback({
        type: 'info',
        title: t('settings.sttTranscribingTitle'),
        message: t('settings.sttTranscribingDesc', { provider: params.providerName }),
      });

      try {
        const res = await controller.stop({
          lang: params.lang,
          provider: params.providerId,
        });
        if (!res) return;

        onFeedback(
          buildSttStopFeedback({
            res,
            providerName: params.providerName,
            includeAudioPreview,
            quoteSuccessMessage,
            playSuccess,
            playError,
            t,
          })
        );
      } catch (err) {
        playError?.();
        onFeedback({
          type: 'error',
          title: t('settings.sttErrorTitle', { provider: params.providerName }),
          message: String(err),
        });
      } finally {
        setIsTranscribing(false);
      }
    },
    [
      includeAudioPreview,
      onFeedback,
      playError,
      playSuccess,
      quoteSuccessMessage,
      stopTimerAndRecordingUi,
      t,
    ]
  );

  const startRecording = useCallback(
    async (params: StartSttCaptureParams) => {
      const {
        providerId,
        providerName,
        lang,
        chromeLang,
        webSpeechLang,
        edgeCheckLang = webSpeechLang,
        isEdge,
        speechSettings,
        edgeOptions,
        beforeStart,
        onBeforeStartNew,
      } = params;

      onBeforeStartNew?.();
      onFeedback({
        type: 'info',
        title: t('settings.sttListeningTitle'),
        message: t('settings.sttListeningDesc'),
      });
      setIsRecording(true);
      setSeconds(0);

      clearTimer();
      timerRef.current = window.setInterval(() => {
        setSeconds((prev) => prev + 1);
      }, 1000);

      if (isBrowserWebSpeechProvider(providerId)) {
        if (!isWebSpeechSupported()) {
          stopTimerAndRecordingUi();
          playError?.();
          onFeedback({
            type: 'error',
            title: t('settings.sttWebSpeechUnsupportedTitle'),
            message: t('settings.sttWebSpeechUnsupportedDesc'),
          });
          return;
        }

        if (isEdge && !isEdgeLanguageSupported(edgeCheckLang)) {
          stopTimerAndRecordingUi();
          playError?.();
          onFeedback({
            type: 'error',
            title: t('settings.sttEdgeLangUnsupportedTitle'),
            message: t('settings.edgeLangUnsupported', {
              lang: edgeCheckLang || 'auto',
            }),
          });
          return;
        }
      }

      if (beforeStart) {
        await beforeStart();
      }

      const controller = controllerRef.current ?? createAppSttCaptureController();
      controllerRef.current = controller;

      try {
        await controller.start({
          provider: providerId,
          lang,
          chromeLang,
          webSpeechLang,
          deviceId: speechSettings?.microphone_device_id,
          preferNative: speechSettings?.native_capture_enabled ?? true,
          edgeOptions,
          stopOnWebSpeechFinal: true,
          stopOnWebSpeechError: true,
          onChromeSpeechEvent: (payload) => {
            if (payload.type === 'final' && payload.text) {
              playSuccess?.();
              onFeedback({
                type: 'success',
                title: t('settings.sttChromeSuccessTitle'),
                message: formatBrowserFinalMessage
                  ? formatBrowserFinalMessage(payload.text)
                  : payload.text,
                ...(includeAudioPreview ? { copyText: payload.text } : {}),
              });
              void finishRecording({ providerId, providerName, lang });
            } else if (payload.type === 'error') {
              playError?.();
              onFeedback({
                type: 'error',
                title: t('settings.sttChromeErrorTitle'),
                message: payload.error || t('common.unknownError'),
              });
              void finishRecording({ providerId, providerName, lang });
            }
          },
          onWebSpeechInterim: (interim) => {
            onFeedback({
              type: 'info',
              title: isEdge
                ? t('settings.sttEdgeLiveTitle')
                : t('settings.sttWebSpeechLiveTitle'),
              message: interim,
            });
          },
          onWebSpeechFinal: (finalText) => {
            stopTimerAndRecordingUi();
            playSuccess?.();
            onFeedback({
              type: 'success',
              title: isEdge
                ? t('settings.sttEdgeSuccessTitle')
                : t('settings.sttWebSpeechSuccessTitle'),
              message: formatBrowserFinalMessage
                ? formatBrowserFinalMessage(finalText)
                : finalText,
              ...(includeAudioPreview ? { copyText: finalText } : {}),
            });
          },
          onWebSpeechError: (err) => {
            stopTimerAndRecordingUi();
            playError?.();
            onFeedback({
              type: 'error',
              title: t('settings.sttGenericErrorTitle'),
              message: err,
            });
          },
          onNativeFallback: (nativeErr) => {
            logger.warn(
              logSource,
              'Native STT capture unavailable, using WebAudio fallback',
              nativeErr
            );
          },
        });
      } catch (err) {
        stopTimerAndRecordingUi();
        playError?.();
        onFeedback({
          type: 'error',
          title: isChromeSpeechProvider(providerId)
            ? t('settings.sttChromeStartErrorTitle')
            : t('settings.sttMicOpenErrorTitle'),
          message: String(err),
        });
      }
    },
    [
      clearTimer,
      finishRecording,
      formatBrowserFinalMessage,
      includeAudioPreview,
      logSource,
      onFeedback,
      playError,
      playSuccess,
      stopTimerAndRecordingUi,
      t,
    ]
  );

  return {
    isRecording,
    isTranscribing,
    seconds,
    startRecording,
    finishRecording,
    cancelRecording,
  };
}
