import { useState, useRef, useEffect, type Dispatch, type SetStateAction } from 'react';
import { api } from '../../api/tauri';
import { isBrowserPolyfillRuntime } from '../../api/tauriBrowserPolyfill';
import { isWebSpeechSupported } from '../../utils/audioRecorder';
import { createAppSttCaptureController } from '../../utils/audioCaptureRuntime';
import {
  isBrowserWebSpeechProvider,
  isChromeSpeechProvider,
} from '../../utils/audioCaptureSession';
import { soundEffects } from '../../shared-ui';
import { useRecordingTimer } from '../../hooks/useRecordingTimer';
import {
  playDictationStartCue,
  playDictationStopCue,
  playDictationSuccessCue,
} from '../../utils/speechSoundCues';
import {
  finalizeVoiceTranscript,
  type FinalizeVoiceTranscriptOptions,
} from './voiceTranscriptFinalizer';
import type { AppSettings } from '../../types';
import { logger } from '../../services/logger';

export interface UseOcrVoiceCaptureParams {
  settings: AppSettings;
  setOcrText: Dispatch<SetStateAction<string>>;
  setIsLoading: Dispatch<SetStateAction<boolean>>;
  setStatusMessage: (msg: string) => void;
  runTranslation: (text: string) => Promise<void>;
  t: { (key: string): string; (key: string, opts: Record<string, unknown>): string };
}

export function useOcrVoiceCapture({
  settings,
  setOcrText,
  setIsLoading,
  setStatusMessage,
  runTranslation,
  t,
}: UseOcrVoiceCaptureParams) {
  const [isRecording, setIsRecording] = useState(false);
  const isRecordingRef = useRef(isRecording);
  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);

  const [audioVolume, setAudioVolume] = useState(0);
  const {
    seconds: recordingSeconds,
    startTimer: startRecordingTimer,
    stopTimer: stopRecordingTimer,
  } = useRecordingTimer();
  const [isContinuousVadActive, setIsContinuousVadActive] = useState(false);
  const lastVolumeUpdateTsRef = useRef(0);
  const lastVolumeValueRef = useRef(0);
  const isDictationHotKeyTriggered = useRef(false);
  const isPostProcessDictationRef = useRef(false);
  const vadForceLlmRef = useRef(false);
  const sttControllerRef = useRef<ReturnType<typeof createAppSttCaptureController> | null>(null);
  const nativeContinuousActiveRef = useRef(false);
  const continuousUnlistenersRef = useRef<Array<() => void>>([]);
  const readyCuePlayedRef = useRef(false);

  const clearContinuousListeners = () => {
    for (const u of continuousUnlistenersRef.current) {
      try {
        u();
      } catch {
        // ignore
      }
    }
    continuousUnlistenersRef.current = [];
  };

  const updateAudioVolumeThrottled = (rawVol: number) => {
    const quantized = Math.round(rawVol);
    if (quantized === 0) {
      if (lastVolumeValueRef.current !== 0) {
        lastVolumeValueRef.current = 0;
        lastVolumeUpdateTsRef.current = performance.now();
        setAudioVolume(0);
      }
      return;
    }
    const now = performance.now();
    if (
      quantized === lastVolumeValueRef.current ||
      now - lastVolumeUpdateTsRef.current < 85
    ) {
      return;
    }
    lastVolumeValueRef.current = quantized;
    lastVolumeUpdateTsRef.current = now;
    setAudioVolume(quantized);
  };

  const getWebSpeechErrorMessage = (err: string): string => {
    if (err === 'network') {
      return t('ocr.voiceErrNetwork');
    }
    if (err === 'not-allowed' || err === 'permission-denied') {
      return t('ocr.voiceErrNotAllowed');
    }
    if (err === 'no-speech') {
      return t('ocr.voiceErrNoSpeech');
    }
    if (err === 'audio-capture') {
      return t('ocr.voiceErrAudioCapture');
    }
    if (err === 'language-not-supported') {
      return t('ocr.voiceErrLangUnsupported');
    }
    return t('ocr.voiceErrGeneric', { error: err });
  };

  useEffect(() => {
    return () => {
      stopRecordingTimer();
      clearContinuousListeners();
      sttControllerRef.current?.cancel();
      if (nativeContinuousActiveRef.current) {
        api.stopNativeVadContinuous().catch(() => {});
      }
    };
  }, [stopRecordingTimer]);

  const finalizeTranscript = (options: FinalizeVoiceTranscriptOptions) =>
    finalizeVoiceTranscript(
      {
        settings,
        isHotkeyDictation: isDictationHotKeyTriggered.current,
        setOcrText,
        setStatusMessage,
        runTranslation,
        pasteText: (text) => api.pasteTextToActiveWindow(text),
        playDictationSuccessCue,
        playSuccessChime: () => soundEffects.playSuccessChime(),
        playErrorTone: () => soundEffects.playErrorTone(),
        emptyStatusMessage: t('ocr.voiceStatusNoText'),
      },
      options
    );

  const stopVoiceRecording = async (customMessage?: string) => {
    void playDictationStopCue(settings);
    stopRecordingTimer();
    setIsRecording(false);
    lastVolumeValueRef.current = 0;
    lastVolumeUpdateTsRef.current = 0;
    setAudioVolume(0);

    const controller = sttControllerRef.current;
    const backend = controller?.getActiveBackend();
    if (!controller || !backend) return;

    if (backend === 'chrome_speech') {
      await controller.stop().catch(() => {});
      setStatusMessage(customMessage || t('ocr.voiceStatusChromeStopped'));
      return;
    }

    if (backend === 'web_speech') {
      await controller.stop().catch(() => {});
      setStatusMessage(customMessage || t('ocr.voiceStatusWebSpeechStopped'));
      return;
    }

    void api.notifyDictationProcessingState(true).catch(() => {});
    void api.showDictationOverlay('transcribing').catch(() => {});

    let keepNoticeVisible = false;
    try {
      setIsLoading(true);
      setStatusMessage(t('ocr.voiceStatusTranscribing'));
      const lang = settings.speech?.language || settings.translation.source_language || 'auto';
      const provider = settings.speech?.active_provider || 'GroqWhisper';
      const vadOptions = {
        enabled: settings.speech?.vad_enabled ?? true,
        threshold: settings.speech?.vad_threshold ?? 0.015,
      };
      const forceLlm = isPostProcessDictationRef.current ? true : undefined;
      const res = await controller.stop({
        lang,
        provider,
        vadOptions,
        forceLlmPostProcess: forceLlm,
      });
      if (!res) return;

      if (res.backend === 'native') {
        if (res.inputSilent && res.sampleCount === 0) {
          soundEffects.playErrorTone();
          setStatusMessage(t('ocr.voiceStatusMicSilent'));
          keepNoticeVisible = true;
          void api
            .showDictationOverlay('warning', t('ocr.dictationNoticeMicrophoneSilent'), 'microphone_silent')
            .catch(() => {});
          return;
        }
        if (res.sampleCount === 0) {
          soundEffects.playErrorTone();
          setStatusMessage(
            t('ocr.voiceStatusVadRejected', { seconds: ((res.durationMs ?? 0) / 1000).toFixed(1) })
          );
          return;
        }
      } else if (!res.hasSpeech) {
        soundEffects.playErrorTone();
        setStatusMessage(
          t('ocr.voiceStatusVadRejected', { seconds: (res.rawDurationSec ?? 0).toFixed(1) })
        );
        return;
      }

      const recognizedSeconds =
        res.backend === 'native'
          ? ((res.durationMs ?? 0) / 1000).toFixed(1)
          : (res.durationSec ?? 0).toFixed(1);
      await finalizeTranscript({
        rawText: res.transcript,
        trim: true,
        emptyBehavior: 'error',
        joinMode: 'newline',
        cueMode: 'dictation-setting',
        statusMessage: (text) =>
          t('ocr.voiceStatusRecognized', {
            seconds: recognizedSeconds,
            preview: text.substring(0, 35),
          }),
        autoPasteMode: 'hotkey-or-setting',
        pastedStatusMessage: (text) =>
          t('ocr.voiceStatusPastedActiveWindow', { preview: text.substring(0, 30) }),
      });
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      const errText = String(err);
      setStatusMessage(t('ocr.voiceStatusTranscribeError', { error: errText }));
      keepNoticeVisible = true;
      void api.showDictationOverlay('error', errText).catch(() => {});
    } finally {
      setIsLoading(false);
      isDictationHotKeyTriggered.current = false;
      isPostProcessDictationRef.current = false;
      void api.notifyDictationProcessingState(false).catch(() => {});
      if (!keepNoticeVisible) {
        void api.hideDictationOverlay().catch(() => {});
      }
    }
  };

  const startVoiceRecording = async (
    isDictationMode: boolean = false,
    forceLlmPostProcess: boolean = false
  ) => {
    isDictationHotKeyTriggered.current = isDictationMode;
    isPostProcessDictationRef.current = forceLlmPostProcess;
    setIsRecording(true);

    const provider = settings.speech?.active_provider || 'ChromeWebSpeech';
    const isChrome = isChromeSpeechProvider(provider);
    const isWebSpeech = isBrowserWebSpeechProvider(provider) && isWebSpeechSupported();
    const willAttemptNative =
      !isChrome &&
      !isWebSpeech &&
      !isBrowserPolyfillRuntime() &&
      (settings.speech?.native_capture_enabled ?? true);

    if (!willAttemptNative) {
      void playDictationStartCue(settings);
    }

    const initialStatus = forceLlmPostProcess
      ? t('ocr.voiceStatusDictatingLlmStart')
      : isDictationMode
        ? t('ocr.voiceStatusDictatingStart')
        : t('ocr.voiceStatusListeningStart');
    setStatusMessage(initialStatus);

    startRecordingTimer((next) => {
      setStatusMessage(
        forceLlmPostProcess
          ? t('ocr.voiceStatusDictatingLlmActiveWindow', { seconds: next })
          : isDictationMode
            ? t('ocr.voiceStatusDictatingActiveWindow', { seconds: next })
            : t('ocr.voiceStatusMicDictating', { seconds: next })
      );
    });

    if (isChrome) {
      setStatusMessage(t('ocr.voiceStatusStartingChrome'));
    }

    if (willAttemptNative) {
      readyCuePlayedRef.current = false;
      void api.showDictationOverlay('arming').catch(() => {});
    }

    const controller = sttControllerRef.current ?? createAppSttCaptureController();
    sttControllerRef.current = controller;

    const isEdge =
      provider === 'EdgeSpeech' || (provider === 'WebSpeech' && settings.speech?.edge_process_locally);
    const lang = settings.speech?.language || settings.translation.source_language || 'auto';

    try {
      await controller.start({
        provider,
        lang,
        chromeLang: settings.speech?.language || settings.translation.source_language || 'pl-PL',
        webSpeechLang: settings.speech?.language || settings.translation.source_language || 'pl-PL',
        deviceId: settings.speech?.microphone_device_id,
        preferNative: settings.speech?.native_capture_enabled ?? true,
        allowBrowserWebSpeech: isWebSpeechSupported(),
        listenNativeReady: true,
        listenNativeMicLevel: true,
        listenNativeStreamText: true,
        edgeOptions: {
          processLocally: isEdge ? (settings.speech?.edge_process_locally ?? true) : false,
          quality: settings.speech?.edge_quality || 'dictation',
        },
        stopOnWebSpeechFinal: false,
        stopOnWebSpeechError: false,
        onChromeSpeechEvent: async (payload) => {
          if (payload.type === 'started') {
            setStatusMessage(t('ocr.voiceStatusChromeListening'));
          } else if (payload.type === 'interim' && payload.text) {
            setStatusMessage(t('ocr.voiceStatusChromeLive', { text: payload.text }));
          } else if (payload.type === 'final' && payload.text) {
            await finalizeTranscript({
              rawText: payload.text,
              trim: false,
              emptyBehavior: 'ignore',
              joinMode: 'space',
              cueMode: 'success-chime',
              autoPasteMode: 'hotkey-or-setting',
            });
          } else if (payload.type === 'error') {
            soundEffects.playErrorTone();
            setStatusMessage(
              t('ocr.voiceStatusChromeError', { error: payload.error || t('common.error') })
            );
            void stopVoiceRecording();
          }
        },
        onWebSpeechInterim: (interim) => {
          setStatusMessage(t('ocr.voiceStatusLiveRecognition', { text: interim }));
        },
        onWebSpeechFinal: async (final) => {
          await finalizeTranscript({
            rawText: final,
            trim: false,
            emptyBehavior: 'ignore',
            joinMode: 'space',
            cueMode: 'success-chime',
            autoPasteMode: 'hotkey-or-setting',
          });
        },
        onWebSpeechError: (err) => {
          soundEffects.playErrorTone();
          const friendly = getWebSpeechErrorMessage(err);
          void stopVoiceRecording(friendly);
        },
        onNativeReady: () => {
          if (!readyCuePlayedRef.current) {
            readyCuePlayedRef.current = true;
            void playDictationStartCue(settings);
          }
        },
        onLevel: (vol) => updateAudioVolumeThrottled(vol),
        onStreamText: (ev) => {
          if (ev.text) {
            setStatusMessage(t('ocr.voiceStatusLiveRecognition', { text: ev.text }));
          }
        },
        onNativeFallback: (nativeErr) => {
          void api.hideDictationOverlay().catch(() => {});
          void playDictationStartCue(settings);
          logger.warn('Voice', 'Native capture failed, falling back to WebAudio recorder', nativeErr);
        },
      });
    } catch (err: unknown) {
      setIsRecording(false);
      setAudioVolume(0);
      soundEffects.playErrorTone();
      stopRecordingTimer();
      const errText = String(err);
      setStatusMessage(
        isChrome
          ? t('ocr.voiceStatusChromeLaunchError', { error: errText })
          : t('ocr.voiceStatusMicAccessError', { error: errText })
      );
      if (willAttemptNative) {
        void api.showDictationOverlay('error', errText).catch(() => {});
      }
    }
  };

  const stopContinuousVad = async () => {
    nativeContinuousActiveRef.current = false;
    vadForceLlmRef.current = false;
    setIsContinuousVadActive(false);
    setAudioVolume(0);
    clearContinuousListeners();
    try {
      await api.stopNativeVadContinuous();
    } catch {
      // ignore
    }
    setStatusMessage(t('ocr.voiceStatusVadStopped'));
  };

  const startContinuousVad = async (forceLlmPostProcess: boolean = false) => {
    if (nativeContinuousActiveRef.current) return;
    if (isRecordingRef.current) {
      await stopVoiceRecording();
    }
    vadForceLlmRef.current = forceLlmPostProcess;
    try {
      clearContinuousListeners();
      const unMic = await api.onNativeMicLevel((ev) => {
        updateAudioVolumeThrottled(Math.min(100, Math.round(ev.rms * 350)));
      });
      const unUtt = await api.onNativeVadUtterance(async (ev) => {
        try {
          const lang = settings.speech?.language || settings.translation.source_language || 'auto';
          const provider = settings.speech?.active_provider || 'GroqWhisper';
          const forceLlm = vadForceLlmRef.current ? true : undefined;
          const transcript = await api.transcribeAudio(ev.wav_base64, 'wav', lang, provider, forceLlm);
          await finalizeTranscript({
            rawText: transcript,
            trim: true,
            emptyBehavior: 'ignore',
            joinMode: 'newline',
            cueMode: 'success-chime',
            statusMessage: (text) =>
              t('ocr.voiceStatusRecognized', {
                seconds: (ev.duration_ms / 1000).toFixed(1),
                preview: text.substring(0, 35),
              }),
            autoPasteMode: 'setting-only',
          });
        } catch (err) {
          logger.warn('Voice', 'Continuous VAD transcribe error', err);
        }
      });
      continuousUnlistenersRef.current.push(unMic, unUtt);
      const lang = settings.speech?.language || settings.translation.source_language || 'auto';
      await api.startNativeVadContinuous(lang);
      nativeContinuousActiveRef.current = true;
      setIsContinuousVadActive(true);
      void playDictationStartCue(settings);
      setStatusMessage(t('ocr.voiceStatusVadListening'));
    } catch (err) {
      clearContinuousListeners();
      soundEffects.playErrorTone();
      setStatusMessage(t('ocr.voiceStatusMicAccessError', { error: String(err) }));
    }
  };

  const cancelVoiceRecording = async () => {
    stopRecordingTimer();
    setIsRecording(false);
    setAudioVolume(0);
    lastVolumeValueRef.current = 0;
    lastVolumeUpdateTsRef.current = 0;
    isDictationHotKeyTriggered.current = false;
    isPostProcessDictationRef.current = false;
    sttControllerRef.current?.cancel();
    void api.notifyDictationProcessingState(false).catch(() => {});
    void api.hideDictationOverlay().catch(() => {});
    setStatusMessage(t('ocr.voiceStatusCancelled'));
  };

  const transcribeAudioFile = async (filePath: string) => {
    const trimmedPath = filePath.trim();
    if (!trimmedPath) return;
    const fileName = trimmedPath.split(/[\\/]/).pop() || trimmedPath;
    void api.notifyDictationProcessingState(true).catch(() => {});
    void api.showDictationOverlay('transcribing', fileName).catch(() => {});
    try {
      setIsLoading(true);
      setStatusMessage(t('ocr.voiceStatusTranscribingFile', { name: fileName }));
      const lang = settings.speech?.language || settings.translation.source_language || 'auto';
      const provider = settings.speech?.active_provider || 'GroqWhisper';
      const transcript = await api.transcribeAudioFile(trimmedPath, lang, provider);
      await finalizeTranscript({
        rawText: transcript,
        trim: true,
        emptyBehavior: 'error',
        joinMode: 'newline',
        cueMode: 'dictation-setting',
        statusMessage: (text) =>
          t('ocr.voiceStatusFileTranscribed', {
            name: fileName,
            preview: text.substring(0, 35),
          }),
        autoPasteMode: 'none',
      });
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      setStatusMessage(t('ocr.voiceStatusTranscribeError', { error: String(err) }));
    } finally {
      setIsLoading(false);
      void api.notifyDictationProcessingState(false).catch(() => {});
      void api.hideDictationOverlay().catch(() => {});
    }
  };

  const toggleVoiceRecording = () => {
    if (settings.speech?.speech_trigger_mode === 'vad' && !isBrowserPolyfillRuntime()) {
      if (nativeContinuousActiveRef.current) {
        void stopContinuousVad();
      } else {
        void startContinuousVad();
      }
      return;
    }
    if (isRecording) {
      stopVoiceRecording();
    } else {
      startVoiceRecording(false);
    }
  };

  const startVoiceRecordingRef = useRef(startVoiceRecording);
  const stopVoiceRecordingRef = useRef(stopVoiceRecording);
  const cancelVoiceRecordingRef = useRef(cancelVoiceRecording);
  const startContinuousVadRef = useRef(startContinuousVad);
  const stopContinuousVadRef = useRef(stopContinuousVad);
  const setStatusMessageRef = useRef(setStatusMessage);
  const tRef = useRef(t);
  useEffect(() => {
    startVoiceRecordingRef.current = startVoiceRecording;
    stopVoiceRecordingRef.current = stopVoiceRecording;
    cancelVoiceRecordingRef.current = cancelVoiceRecording;
    startContinuousVadRef.current = startContinuousVad;
    stopContinuousVadRef.current = stopContinuousVad;
    setStatusMessageRef.current = setStatusMessage;
    tRef.current = t;
  });

  useEffect(() => {
    const abortController = new AbortController();
    let unlistenAction: (() => void) | null = null;
    const handleDictationAction = (ev: { action: string; force_llm_post_process?: boolean }) => {
      const forceLlm = Boolean(ev.force_llm_post_process);
      if (ev.action === 'cancel') {
        void cancelVoiceRecordingRef.current();
      } else if (ev.action === 'start') {
        if (!isRecordingRef.current) {
          void startVoiceRecordingRef.current(true, forceLlm);
        }
      } else if (ev.action === 'stop') {
        if (isRecordingRef.current) {
          void stopVoiceRecordingRef.current();
        }
      } else if (ev.action === 'locked') {
        setStatusMessageRef.current(tRef.current('ocr.voiceStatusLocked'));
      } else if (ev.action === 'toggle_vad') {
        if (nativeContinuousActiveRef.current) {
          void stopContinuousVadRef.current();
        } else {
          void startContinuousVadRef.current(forceLlm);
        }
      } else {
        if (isRecordingRef.current) {
          void stopVoiceRecordingRef.current();
        } else {
          void startVoiceRecordingRef.current(true, forceLlm);
        }
      }
    };

    api
      .onDictationHotkeyAction(handleDictationAction)
      .then((unlisten) => {
        if (abortController.signal.aborted) {
          unlisten();
          return;
        }
        unlistenAction = unlisten;
        void api
          .takePendingDictationAction()
          .then((pending) => {
            if (pending && !abortController.signal.aborted) {
              handleDictationAction(pending);
            }
          })
          .catch(() => {});
      });

    return () => {
      abortController.abort();
      if (unlistenAction) {
        unlistenAction();
      }
    };
  }, []);

  return {
    isRecording,
    isContinuousVadActive,
    audioVolume,
    recordingSeconds,
    transcribeAudioFile,
    toggleVoiceRecording,
  };
}
