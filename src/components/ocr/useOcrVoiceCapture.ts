import { useState, useRef, useEffect, type Dispatch, type SetStateAction } from 'react';
import { listen } from '@tauri-apps/api/event';
import { api } from '../../api/tauri';
import { isBrowserPolyfillRuntime } from '../../api/tauriBrowserPolyfill';
import { AudioRecorder, isWebSpeechSupported, startWebSpeechRecognition } from '../../utils/audioRecorder';
import { soundEffects } from '../../shared-ui';
import {
  playDictationStartCue,
  playDictationStopCue,
  playDictationSuccessCue,
} from '../../utils/speechSoundCues';
import type { AppSettings } from '../../types';

export interface UseOcrVoiceCaptureParams {
  settings: AppSettings;
  setOcrText: Dispatch<SetStateAction<string>>;
  setIsLoading: Dispatch<SetStateAction<boolean>>;
  setStatusMessage: (msg: string) => void;
  runTranslation: (text: string) => Promise<void>;
  t: (key: string, opts?: Record<string, unknown>) => string;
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
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [liveStreamText, setLiveStreamText] = useState('');
  const [isContinuousVadActive, setIsContinuousVadActive] = useState(false);
  const lastVolumeUpdateTsRef = useRef(0);
  const lastVolumeValueRef = useRef(0);
  const isDictationHotKeyTriggered = useRef(false);
  const recorderRef = useRef<AudioRecorder | null>(null);
  const nativeCaptureActiveRef = useRef(false);
  const nativeContinuousActiveRef = useRef(false);
  const nativeUnlistenersRef = useRef<Array<() => void>>([]);
  const continuousUnlistenersRef = useRef<Array<() => void>>([]);
  const webSpeechStopRef = useRef<(() => void) | null>(null);
  const chromeSpeechUnlistenRef = useRef<(() => void) | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const readyCuePlayedRef = useRef(false);

  const clearNativeListeners = () => {
    for (const u of nativeUnlistenersRef.current) {
      try {
        u();
      } catch {
        // ignore
      }
    }
    nativeUnlistenersRef.current = [];
  };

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
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
      clearNativeListeners();
      clearContinuousListeners();
      if (nativeCaptureActiveRef.current) {
        api.cancelNativeRecording().catch(() => {});
      }
      if (nativeContinuousActiveRef.current) {
        api.stopNativeVadContinuous().catch(() => {});
      }
      if (recorderRef.current) {
        recorderRef.current.cancel();
      }
      if (webSpeechStopRef.current) {
        webSpeechStopRef.current();
      }
      if (chromeSpeechUnlistenRef.current) {
        chromeSpeechUnlistenRef.current();
        api.stopChromeSpeech().catch(() => {});
      }
    };
  }, []);

  const stopVoiceRecording = async (customMessage?: string) => {
    void playDictationStopCue(settings);
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    setIsRecording(false);
    lastVolumeValueRef.current = 0;
    lastVolumeUpdateTsRef.current = 0;
    setAudioVolume(0);

    if (chromeSpeechUnlistenRef.current) {
      chromeSpeechUnlistenRef.current();
      chromeSpeechUnlistenRef.current = null;
      api.stopChromeSpeech().catch(() => {});
      setStatusMessage(customMessage || t('ocr.voiceStatusChromeStopped'));
      return;
    }

    if (webSpeechStopRef.current) {
      webSpeechStopRef.current();
      webSpeechStopRef.current = null;
      setStatusMessage(customMessage || t('ocr.voiceStatusWebSpeechStopped'));
      return;
    }

    if (nativeCaptureActiveRef.current) {
      nativeCaptureActiveRef.current = false;
      clearNativeListeners();
      void api.notifyDictationProcessingState(true).catch(() => {});
      void api.showDictationOverlay('transcribing').catch(() => {});
      try {
        setIsLoading(true);
        setStatusMessage(t('ocr.voiceStatusTranscribing'));
        const lang = settings.speech?.language || settings.translation.source_language || 'auto';
        const provider = settings.speech?.active_provider || 'GroqWhisper';
        const res = await api.stopNativeRecording(lang);

        if (res.input_silent && res.sample_count === 0) {
          soundEffects.playErrorTone();
          setStatusMessage(t('ocr.voiceStatusMicSilent'));
          setIsLoading(false);
          isDictationHotKeyTriggered.current = false;
          return;
        }
        if (res.sample_count === 0) {
          soundEffects.playErrorTone();
          setStatusMessage(
            t('ocr.voiceStatusVadRejected', { seconds: (res.duration_ms / 1000).toFixed(1) })
          );
          setIsLoading(false);
          isDictationHotKeyTriggered.current = false;
          return;
        }

        const streamed = res.stream_text?.trim();
        const transcript = streamed
          ? streamed
          : await api.transcribeAudio(res.wav_base64, 'wav', lang, provider);
        const trimmed = transcript.trim();

        if (!trimmed) {
          soundEffects.playErrorTone();
          setStatusMessage(t('ocr.voiceStatusNoText'));
          setIsLoading(false);
          isDictationHotKeyTriggered.current = false;
          return;
        }

        playDictationSuccessCue(settings);
        setLiveStreamText('');
        setOcrText((prev) => (prev.trim() ? `${prev.trim()}\n${trimmed}` : trimmed));
        setStatusMessage(
          t('ocr.voiceStatusRecognized', {
            seconds: (res.duration_ms / 1000).toFixed(1),
            preview: trimmed.substring(0, 35),
          })
        );

        if (settings.speech?.auto_translate) {
          await runTranslation(trimmed);
        }

        const shouldPaste = isDictationHotKeyTriggered.current || settings.speech?.auto_paste_active_window;
        if (shouldPaste) {
          try {
            await api.pasteTextToActiveWindow(trimmed);
            setStatusMessage(
              t('ocr.voiceStatusPastedActiveWindow', { preview: trimmed.substring(0, 30) })
            );
          } catch (pasteErr) {
            console.warn('Auto-paste to active window failed:', pasteErr);
          }
        }
      } catch (err: unknown) {
        soundEffects.playErrorTone();
        setStatusMessage(t('ocr.voiceStatusTranscribeError', { error: String(err) }));
      } finally {
        setIsLoading(false);
        isDictationHotKeyTriggered.current = false;
        void api.notifyDictationProcessingState(false).catch(() => {});
        void api.hideDictationOverlay().catch(() => {});
      }
      return;
    }

    if (!recorderRef.current) return;
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (!recorder.isRecording()) {
      recorder.cancel();
      return;
    }
    void api.notifyDictationProcessingState(true).catch(() => {});
    void api.showDictationOverlay('transcribing').catch(() => {});

    try {
      setIsLoading(true);
      setStatusMessage(t('ocr.voiceStatusTranscribing'));
      const vadOptions = {
        enabled: settings.speech?.vad_enabled ?? true,
        threshold: settings.speech?.vad_threshold ?? 0.015,
      };
      const { base64, durationSec, hasSpeech, rawDurationSec } = await recorder.stop(vadOptions);

      if (!hasSpeech) {
        soundEffects.playErrorTone();
        setStatusMessage(
          t('ocr.voiceStatusVadRejected', { seconds: rawDurationSec.toFixed(1) })
        );
        setIsLoading(false);
        isDictationHotKeyTriggered.current = false;
        return;
      }

      const lang = settings.speech?.language || settings.translation.source_language || 'auto';
      const provider = settings.speech?.active_provider || 'GroqWhisper';

      const transcript = await api.transcribeAudio(base64, 'wav', lang, provider);
      const trimmed = transcript.trim();

      if (!trimmed) {
        soundEffects.playErrorTone();
        setStatusMessage(t('ocr.voiceStatusNoText'));
        setIsLoading(false);
        isDictationHotKeyTriggered.current = false;
        return;
      }

      playDictationSuccessCue(settings);
      setOcrText((prev) => (prev.trim() ? `${prev.trim()}\n${trimmed}` : trimmed));
      setStatusMessage(
        t('ocr.voiceStatusRecognized', {
          seconds: durationSec.toFixed(1),
          preview: trimmed.substring(0, 35),
        })
      );

      if (settings.speech?.auto_translate) {
        await runTranslation(trimmed);
      }

      const shouldPaste = isDictationHotKeyTriggered.current || settings.speech?.auto_paste_active_window;
      if (shouldPaste) {
        try {
          await api.pasteTextToActiveWindow(trimmed);
          setStatusMessage(
            t('ocr.voiceStatusPastedActiveWindow', { preview: trimmed.substring(0, 30) })
          );
        } catch (pasteErr) {
          console.warn('Auto-paste to active window failed:', pasteErr);
        }
      }
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      setStatusMessage(t('ocr.voiceStatusTranscribeError', { error: String(err) }));
    } finally {
      setIsLoading(false);
      isDictationHotKeyTriggered.current = false;
      void api.notifyDictationProcessingState(false).catch(() => {});
      void api.hideDictationOverlay().catch(() => {});
    }
  };

  const startVoiceRecording = async (isDictationMode: boolean = false) => {
    isDictationHotKeyTriggered.current = isDictationMode;
    setIsRecording(true);
    setRecordingSeconds(0);

    const provider = settings.speech?.active_provider || 'ChromeWebSpeech';
    const willAttemptNative =
      provider !== 'ChromeWebSpeech' &&
      !((provider === 'WebSpeech' || provider === 'EdgeSpeech') && isWebSpeechSupported()) &&
      !isBrowserPolyfillRuntime() &&
      (settings.speech?.native_capture_enabled ?? true);

    if (!willAttemptNative) {
      void playDictationStartCue(settings);
    }

    const initialStatus = isDictationMode
      ? t('ocr.voiceStatusDictatingStart')
      : t('ocr.voiceStatusListeningStart');
    setStatusMessage(initialStatus);

    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
    }
    recordingTimerRef.current = window.setInterval(() => {
      setRecordingSeconds((prev) => {
        const next = prev + 1;
        setStatusMessage(
          isDictationMode
            ? t('ocr.voiceStatusDictatingActiveWindow', { seconds: next })
            : t('ocr.voiceStatusMicDictating', { seconds: next })
        );
        return next;
      });
    }, 1000);

    if (provider === 'ChromeWebSpeech') {
      const lang = settings.speech?.language || settings.translation.source_language || 'pl-PL';
      setStatusMessage(t('ocr.voiceStatusStartingChrome'));

      try {
        const unlisten = await listen<{ type: string; text?: string; error?: string }>(
          'chrome-speech-event',
          async (event) => {
            const payload = event.payload;
            if (payload.type === 'started') {
              setStatusMessage(t('ocr.voiceStatusChromeListening'));
            } else if (payload.type === 'interim' && payload.text) {
              setStatusMessage(t('ocr.voiceStatusChromeLive', { text: payload.text }));
            } else if (payload.type === 'final' && payload.text) {
              soundEffects.playSuccessChime();
              setOcrText((prev) => (prev ? `${prev} ${payload.text}` : payload.text!));
              if (settings.speech?.auto_translate) {
                await runTranslation(payload.text!);
              }
              if (isDictationHotKeyTriggered.current || settings.speech?.auto_paste_active_window) {
                api.pasteTextToActiveWindow(payload.text!).catch(console.warn);
              }
            } else if (payload.type === 'error') {
              soundEffects.playErrorTone();
              setStatusMessage(
                t('ocr.voiceStatusChromeError', { error: payload.error || t('common.error') })
              );
              stopVoiceRecording();
            }
          }
        );
        chromeSpeechUnlistenRef.current = unlisten;
        await api.startChromeSpeech(lang);
      } catch (err: unknown) {
        setIsRecording(false);
        setAudioVolume(0);
        soundEffects.playErrorTone();
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
        }
        setStatusMessage(t('ocr.voiceStatusChromeLaunchError', { error: String(err) }));
      }
      return;
    }

    if ((provider === 'WebSpeech' || provider === 'EdgeSpeech') && isWebSpeechSupported()) {
      const isEdge =
        provider === 'EdgeSpeech' || (provider === 'WebSpeech' && settings.speech?.edge_process_locally);
      const stop = startWebSpeechRecognition(
        settings.speech?.language || settings.translation.source_language || 'pl-PL',
        (interim) => {
          setStatusMessage(t('ocr.voiceStatusLiveRecognition', { text: interim }));
        },
        async (final) => {
          soundEffects.playSuccessChime();
          setOcrText((prev) => (prev ? `${prev} ${final}` : final));
          if (settings.speech?.auto_translate) {
            await runTranslation(final);
          }
          if (isDictationHotKeyTriggered.current || settings.speech?.auto_paste_active_window) {
            api.pasteTextToActiveWindow(final).catch(console.warn);
          }
        },
        (err) => {
          soundEffects.playErrorTone();
          const friendly = getWebSpeechErrorMessage(err);
          stopVoiceRecording(friendly);
        },
        {
          processLocally: isEdge ? (settings.speech?.edge_process_locally ?? true) : false,
          quality: settings.speech?.edge_quality || 'dictation',
        }
      );
      webSpeechStopRef.current = stop;
      return;
    }

    setLiveStreamText('');
    const useNative =
      !isBrowserPolyfillRuntime() && (settings.speech?.native_capture_enabled ?? true);

    if (useNative) {
      try {
        clearNativeListeners();
        readyCuePlayedRef.current = false;
        void api.showDictationOverlay('arming').catch(() => {});
        const unReady = await api.onNativeRecordingReady(() => {
          if (!readyCuePlayedRef.current) {
            readyCuePlayedRef.current = true;
            void playDictationStartCue(settings);
          }
        });
        const unMic = await api.onNativeMicLevel((ev) => {
          updateAudioVolumeThrottled(Math.min(100, Math.round(ev.rms * 350)));
        });
        const unStream = await api.onNativeStreamText((ev) => {
          if (ev.text) {
            setLiveStreamText(ev.text);
            setStatusMessage(t('ocr.voiceStatusLiveRecognition', { text: ev.text }));
          }
        });
        nativeUnlistenersRef.current.push(unReady, unMic, unStream);
        const lang = settings.speech?.language || settings.translation.source_language || 'auto';
        await api.startNativeRecording(lang, provider);
        nativeCaptureActiveRef.current = true;
        return;
      } catch (nativeErr) {
        clearNativeListeners();
        void api.hideDictationOverlay().catch(() => {});
        void playDictationStartCue(settings);
        console.warn('Native capture failed, falling back to WebAudio recorder:', nativeErr);
      }
    }

    try {
      const recorder = new AudioRecorder();
      recorderRef.current = recorder;
      await recorder.start(
        (vol) => updateAudioVolumeThrottled(vol),
        settings.speech?.microphone_device_id
      );
    } catch (err: unknown) {
      setIsRecording(false);
      setAudioVolume(0);
      soundEffects.playErrorTone();
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
      setStatusMessage(t('ocr.voiceStatusMicAccessError', { error: String(err) }));
    }
  };

  const stopContinuousVad = async () => {
    nativeContinuousActiveRef.current = false;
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

  const startContinuousVad = async () => {
    if (nativeContinuousActiveRef.current) return;
    if (isRecordingRef.current) {
      await stopVoiceRecording();
    }
    try {
      clearContinuousListeners();
      const unMic = await api.onNativeMicLevel((ev) => {
        updateAudioVolumeThrottled(Math.min(100, Math.round(ev.rms * 350)));
      });
      const unUtt = await api.onNativeVadUtterance(async (ev) => {
        try {
          const lang = settings.speech?.language || settings.translation.source_language || 'auto';
          const provider = settings.speech?.active_provider || 'GroqWhisper';
          const transcript = await api.transcribeAudio(ev.wav_base64, 'wav', lang, provider);
          const trimmed = transcript.trim();
          if (!trimmed) return;
          soundEffects.playSuccessChime();
          setOcrText((prev) => (prev.trim() ? `${prev.trim()}\n${trimmed}` : trimmed));
          setStatusMessage(
            t('ocr.voiceStatusRecognized', {
              seconds: (ev.duration_ms / 1000).toFixed(1),
              preview: trimmed.substring(0, 35),
            })
          );
          if (settings.speech?.auto_translate) {
            await runTranslation(trimmed);
          }
          if (settings.speech?.auto_paste_active_window) {
            await api.pasteTextToActiveWindow(trimmed).catch(console.warn);
          }
        } catch (err) {
          console.warn('Continuous VAD transcribe error:', err);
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
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    setIsRecording(false);
    setAudioVolume(0);
    lastVolumeValueRef.current = 0;
    lastVolumeUpdateTsRef.current = 0;
    setLiveStreamText('');
    isDictationHotKeyTriggered.current = false;
    clearNativeListeners();

    if (nativeCaptureActiveRef.current) {
      nativeCaptureActiveRef.current = false;
      await api.cancelNativeRecording().catch(() => {});
    }
    if (recorderRef.current) {
      recorderRef.current.cancel();
      recorderRef.current = null;
    }
    if (webSpeechStopRef.current) {
      webSpeechStopRef.current();
      webSpeechStopRef.current = null;
    }
    if (chromeSpeechUnlistenRef.current) {
      chromeSpeechUnlistenRef.current();
      chromeSpeechUnlistenRef.current = null;
      await api.stopChromeSpeech().catch(() => {});
    }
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
      const trimmed = transcript.trim();
      if (!trimmed) {
        soundEffects.playErrorTone();
        setStatusMessage(t('ocr.voiceStatusNoText'));
        return;
      }
      playDictationSuccessCue(settings);
      setOcrText((prev) => (prev.trim() ? `${prev.trim()}\n${trimmed}` : trimmed));
      setStatusMessage(
        t('ocr.voiceStatusFileTranscribed', {
          name: fileName,
          preview: trimmed.substring(0, 35),
        })
      );
      if (settings.speech?.auto_translate) {
        await runTranslation(trimmed);
      }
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
    let unlistenAction: (() => void) | null = null;
    api
      .onDictationHotkeyAction((ev) => {
        if (ev.action === 'cancel') {
          void cancelVoiceRecordingRef.current();
        } else if (ev.action === 'start') {
          if (!isRecordingRef.current) {
            void startVoiceRecordingRef.current(true);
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
            void startContinuousVadRef.current();
          }
        } else {
          if (isRecordingRef.current) {
            void stopVoiceRecordingRef.current();
          } else {
            void startVoiceRecordingRef.current(true);
          }
        }
      })
      .then((unlisten) => {
        unlistenAction = unlisten;
      });

    return () => {
      if (unlistenAction) {
        unlistenAction();
      }
    };
  }, []);

  return {
    isRecording,
    isContinuousVadActive,
    liveStreamText,
    audioVolume,
    recordingSeconds,
    startVoiceRecording,
    stopVoiceRecording,
    cancelVoiceRecording,
    transcribeAudioFile,
    toggleVoiceRecording,
    startContinuousVad,
    stopContinuousVad,
  };
}
