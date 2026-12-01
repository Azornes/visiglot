import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { listen } from '@tauri-apps/api/event';
import type { AppSettings } from '../../../types';
import { api } from '../../../api/tauri';
import { isBrowserPolyfillRuntime } from '../../../api/tauriBrowserPolyfill';
import { speakText, cancelSpeech, getWebSpeechVoices } from '../../../utils/speech';
import { useModelDownloader } from '../../../hooks/useModelDownloader';
import {
  getAudioInputDevices,
  type AudioInputDevice,
  AudioRecorder,
  isWebSpeechSupported,
  startWebSpeechRecognition,
  checkEdgeModelStatus,
  installEdgeSpeechModel,
  type EdgeModelStatus,
  isEdgeLanguageSupported,
} from '../../../utils/audioRecorder';
import { soundEffects } from '../../../shared-ui';
import {
  getPluginFieldValue,
  setPluginFieldValue,
  normalizePluginId,
} from '../../../utils/pluginSchemas';
import { logger } from '../../../services/logger';

export interface SettingsAudioFeedback {
  type: 'success' | 'error' | 'info';
  title: string;
  message: string;
  action?: {
    label: string;
    onClick: () => void;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
}

export interface UseSettingsAudioTtsOptions {
  formData: AppSettings;
  setFormData: Dispatch<SetStateAction<AppSettings>>;
  onUpdateSettings: (updated: AppSettings) => void;
  normalizedSpeechProvider: string;
  t: (key: string, params?: Record<string, unknown>) => string;
}

export function useSettingsAudioTts({
  formData,
  setFormData,
  onUpdateSettings,
  normalizedSpeechProvider,
  t,
}: UseSettingsAudioTtsOptions) {
  const [audioDevices, setAudioDevices] = useState<AudioInputDevice[]>([]);
  const [isLoadingDevices, setIsLoadingDevices] = useState(false);

  // Mic volume test state
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [micVolume, setMicVolume] = useState(0);
  const micTesterRef = useRef<AudioRecorder | null>(null);
  const micTestNativeUnlistenRef = useRef<(() => void) | null>(null);
  const micTestTimeoutRef = useRef<number | null>(null);

  // STT test state
  const [isTestingStt, setIsTestingStt] = useState(false);
  const [sttTestSeconds, setSttTestSeconds] = useState(0);
  const sttRecorderRef = useRef<AudioRecorder | null>(null);
  const sttNativeActiveRef = useRef(false);
  const sttWebSpeechStopRef = useRef<(() => void) | null>(null);
  const chromeSpeechUnlistenRef = useRef<(() => void) | null>(null);
  const sttTimerRef = useRef<number | null>(null);
  const [sttFeedback, setSttFeedback] = useState<SettingsAudioFeedback | null>(null);

  // Edge Speech model management
  const [edgeModelStatus, setEdgeModelStatus] = useState<EdgeModelStatus | null>(null);
  const [isCheckingEdgeModel, setIsCheckingEdgeModel] = useState(false);
  const [isInstallingEdgeModel, setIsInstallingEdgeModel] = useState(false);
  const [edgeModelFeedback, setEdgeModelFeedback] = useState<string | null>(null);

  // TTS Test & Model State
  const [isTestingTts, setIsTestingTts] = useState(false);
  const [ttsTestText, setTtsTestText] = useState(() => t('settings.ttsDefaultSampleText'));
  const [ttsFeedback, setTtsFeedback] = useState<SettingsAudioFeedback | null>(null);
  const [systemVoices, setSystemVoices] = useState<SpeechSynthesisVoice[]>(() => {
    const v = getWebSpeechVoices();
    return v && v.length > 0 ? v : [];
  });

  // Model Downloader State
  const [modelDownloadFeedback, setModelDownloadFeedback] = useState<
    Record<string, { type: 'success' | 'error'; title: string; message: string } | null>
  >({});

  const refreshAudioDevices = useCallback(async () => {
    setIsLoadingDevices(true);
    try {
      if (!isBrowserPolyfillRuntime()) {
        try {
          const nativeDevices = await api.listNativeAudioDevices();
          if (nativeDevices.length > 0) {
            setAudioDevices(
              nativeDevices.map((d) => ({
                deviceId: d.name || d.id,
                label: d.is_default ? `${d.name} (Default)` : d.name,
                groupId: 'native',
              }))
            );
            return;
          }
        } catch (nativeErr) {
          logger.warn('SettingsAudio', 'Native mic list failed, falling back to browser enumeration', nativeErr);
        }
      }
      const devices = await getAudioInputDevices();
      setAudioDevices(devices);
    } catch (e) {
      logger.error('SettingsAudio', 'Failed to list audio input devices', e);
    } finally {
      setIsLoadingDevices(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    getAudioInputDevices()
      .then((devices) => {
        if (active) setAudioDevices(devices);
      })
      .catch((e) => {
        logger.error('SettingsAudio', 'Failed to list audio input devices', e);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCheckEdgeModel = async (overrideLang?: string) => {
    const langToCheck = overrideLang || formData.speech.language || 'en-US';
    setIsCheckingEdgeModel(true);
    setEdgeModelFeedback(null);
    try {
      if (!isEdgeLanguageSupported(langToCheck)) {
        setEdgeModelStatus('unavailable');
        setEdgeModelFeedback(t('settings.edgeLangUnsupported', { lang: langToCheck }));
        return;
      }
      const status = await checkEdgeModelStatus(
        langToCheck,
        formData.speech.edge_quality || 'dictation'
      );
      setEdgeModelStatus(status);
      if (status === 'available') {
        setEdgeModelFeedback(t('settings.edgeModelAvailable', { lang: langToCheck }));
      } else if (status === 'downloadable') {
        setEdgeModelFeedback(t('settings.edgeModelDownloadable', { lang: langToCheck }));
      } else {
        setEdgeModelFeedback(t('settings.edgeModelUnavailable', { lang: langToCheck }));
      }
    } catch (e) {
      setEdgeModelFeedback(t('settings.edgeStatusCheckError', { error: String(e) }));
    } finally {
      setIsCheckingEdgeModel(false);
    }
  };

  const handleInstallEdgeModel = async (overrideLang?: string) => {
    const langToInstall = overrideLang || formData.speech.language || 'en-US';
    setIsInstallingEdgeModel(true);
    setEdgeModelFeedback(t('settings.edgeModelInstalling', { lang: langToInstall }));
    try {
      const res = await installEdgeSpeechModel(
        langToInstall,
        formData.speech.edge_quality || 'dictation'
      );
      setEdgeModelFeedback(res.message);
      if (res.success) {
        setEdgeModelStatus('available');
      }
    } catch (e) {
      setEdgeModelFeedback(t('settings.edgeModelInstallError', { error: String(e) }));
    } finally {
      setIsInstallingEdgeModel(false);
    }
  };

  const stopMicTest = useCallback(() => {
    if (micTestTimeoutRef.current) {
      window.clearTimeout(micTestTimeoutRef.current);
      micTestTimeoutRef.current = null;
    }
    if (micTestNativeUnlistenRef.current) {
      micTestNativeUnlistenRef.current();
      micTestNativeUnlistenRef.current = null;
      api.stopNativeMicTest().catch(() => {});
    }
    if (micTesterRef.current) {
      micTesterRef.current.cancel();
      micTesterRef.current = null;
    }
    setIsTestingMic(false);
    setMicVolume(0);
  }, []);

  const finishSttTest = useCallback(async () => {
    if (sttTimerRef.current) {
      clearInterval(sttTimerRef.current);
      sttTimerRef.current = null;
    }
    setIsTestingStt(false);

    if (chromeSpeechUnlistenRef.current) {
      chromeSpeechUnlistenRef.current();
      chromeSpeechUnlistenRef.current = null;
      api.stopChromeSpeech().catch(() => {});
      return;
    }

    if (sttWebSpeechStopRef.current) {
      sttWebSpeechStopRef.current();
      sttWebSpeechStopRef.current = null;
      return;
    }

    if (sttNativeActiveRef.current) {
      sttNativeActiveRef.current = false;
      setSttFeedback({
        type: 'info',
        title: t('settings.sttTranscribingTitle'),
        message: t('settings.sttTranscribingDesc', { provider: normalizedSpeechProvider }),
      });
      try {
        const lang = formData.speech.language || 'auto';
        const provider = normalizedSpeechProvider;
        const res = await api.stopNativeRecording(lang);
        if (res.sample_count === 0) {
          setSttFeedback({
            type: 'error',
            title: t('settings.sttNoTextTitle'),
            message: t('settings.sttNoTextDesc'),
          });
          return;
        }
        const streamed = res.stream_text?.trim();
        const transcript = streamed
          ? streamed
          : await api.transcribeAudio(res.wav_base64, 'wav', lang, provider);
        const trimmed = transcript.trim();
        if (!trimmed) {
          setSttFeedback({
            type: 'error',
            title: t('settings.sttNoTextTitle'),
            message: t('settings.sttNoTextDesc'),
          });
        } else {
          setSttFeedback({
            type: 'success',
            title: t('settings.sttSuccessTitle', { provider: normalizedSpeechProvider }),
            message: `"${trimmed}"`,
          });
        }
      } catch (err) {
        setSttFeedback({
          type: 'error',
          title: t('settings.sttErrorTitle', { provider: normalizedSpeechProvider }),
          message: String(err),
        });
      }
      return;
    }

    if (!sttRecorderRef.current) return;
    const recorder = sttRecorderRef.current;
    sttRecorderRef.current = null;
    if (!recorder.isRecording()) {
      recorder.cancel();
      return;
    }

    setSttFeedback({
      type: 'info',
      title: t('settings.sttTranscribingTitle'),
      message: t('settings.sttTranscribingDesc', { provider: normalizedSpeechProvider }),
    });

    try {
      const { base64 } = await recorder.stop();
      const lang = formData.speech.language || 'auto';
      const provider = normalizedSpeechProvider;

      const transcript = await api.transcribeAudio(base64, 'wav', lang, provider);
      const trimmed = transcript.trim();

      if (!trimmed) {
        setSttFeedback({
          type: 'error',
          title: t('settings.sttNoTextTitle'),
          message: t('settings.sttNoTextDesc'),
        });
      } else {
        setSttFeedback({
          type: 'success',
          title: t('settings.sttSuccessTitle', { provider: normalizedSpeechProvider }),
          message: `"${trimmed}"`,
        });
      }
    } catch (err) {
      setSttFeedback({
        type: 'error',
        title: t('settings.sttErrorTitle', { provider: normalizedSpeechProvider }),
        message: String(err),
      });
    }
  }, [normalizedSpeechProvider, formData.speech.language, t]);

  const handleToggleMicTest = async () => {
    if (isTestingMic) {
      stopMicTest();
      return;
    }

    if (isTestingStt) {
      await finishSttTest();
    }

    try {
      setIsTestingMic(true);
      setMicVolume(0);

      if (!isBrowserPolyfillRuntime() && (formData.speech.native_capture_enabled ?? true)) {
        try {
          const unlisten = await api.onNativeMicLevel((ev) => {
            setMicVolume(Math.min(100, Math.round(ev.rms * 350)));
          });
          micTestNativeUnlistenRef.current = unlisten;
          await api.startNativeMicTest();
          if (micTestTimeoutRef.current) clearTimeout(micTestTimeoutRef.current);
          micTestTimeoutRef.current = window.setTimeout(() => {
            stopMicTest();
          }, 20000);
          return;
        } catch (nativeErr) {
          if (micTestNativeUnlistenRef.current) {
            micTestNativeUnlistenRef.current();
            micTestNativeUnlistenRef.current = null;
          }
          logger.warn('SettingsAudio', 'Native mic test unavailable, using WebAudio fallback', nativeErr);
        }
      }

      const recorder = new AudioRecorder();
      micTesterRef.current = recorder;
      await recorder.start(
        (vol) => setMicVolume(vol),
        formData.speech.microphone_device_id
      );

      if (micTestTimeoutRef.current) clearTimeout(micTestTimeoutRef.current);
      micTestTimeoutRef.current = window.setTimeout(() => {
        stopMicTest();
      }, 20000);
    } catch (err) {
      setIsTestingMic(false);
      logger.error('SettingsAudio', 'Failed to open microphone', err);
      setSttFeedback({
        type: 'error',
        title: t('settings.sttMicOpenErrorTitle'),
        message: String(err),
      });
    }
  };

  const handleToggleSttTest = async () => {
    if (isTestingStt) {
      await finishSttTest();
      return;
    }

    if (isTestingMic) {
      stopMicTest();
    }

    const provider = normalizedSpeechProvider;
    setSttFeedback({
      type: 'info',
      title: t('settings.sttListeningTitle'),
      message: t('settings.sttListeningDesc'),
    });

    setIsTestingStt(true);
    setSttTestSeconds(0);

    if (sttTimerRef.current) clearInterval(sttTimerRef.current);
    sttTimerRef.current = window.setInterval(() => {
      setSttTestSeconds((prev) => prev + 1);
    }, 1000);

    if (provider === 'ChromeWebSpeech' || provider === 'ChromeSpeech') {
      const lang = formData.speech.language || 'pl-PL';
      try {
        const unlisten = await listen<{ type: string; text?: string; error?: string }>(
          'chrome-speech-event',
          (event) => {
            const payload = event.payload;
            if (payload.type === 'final' && payload.text) {
              setSttFeedback({
                type: 'success',
                title: t('settings.sttChromeSuccessTitle'),
                message: t('settings.sttRecognizedTextMsg', { text: payload.text }),
              });
              void finishSttTest();
            } else if (payload.type === 'error') {
              setSttFeedback({
                type: 'error',
                title: t('settings.sttChromeErrorTitle'),
                message: payload.error || t('common.unknownError'),
              });
              void finishSttTest();
            }
          }
        );
        chromeSpeechUnlistenRef.current = unlisten;
        await api.startChromeSpeech(lang);
      } catch (err) {
        setIsTestingStt(false);
        if (sttTimerRef.current) clearInterval(sttTimerRef.current);
        setSttFeedback({
          type: 'error',
          title: t('settings.sttChromeStartErrorTitle'),
          message: String(err),
        });
      }
      return;
    }

    if (provider === 'WebSpeech' || provider === 'EdgeSpeech') {
      if (!isWebSpeechSupported()) {
        setIsTestingStt(false);
        if (sttTimerRef.current) clearInterval(sttTimerRef.current);
        setSttFeedback({
          type: 'error',
          title: t('settings.sttWebSpeechUnsupportedTitle'),
          message: t('settings.sttWebSpeechUnsupportedDesc'),
        });
        return;
      }

      const isEdge =
        provider === 'EdgeSpeech' ||
        (provider === 'WebSpeech' && formData.speech.edge_process_locally);

      if (isEdge && !isEdgeLanguageSupported(formData.speech.language)) {
        setIsTestingStt(false);
        if (sttTimerRef.current) clearInterval(sttTimerRef.current);
        setSttFeedback({
          type: 'error',
          title: t('settings.sttEdgeLangUnsupportedTitle'),
          message: t('settings.edgeLangUnsupported', {
            lang: formData.speech.language || 'auto',
          }),
        });
        return;
      }

      const stop = startWebSpeechRecognition(
        formData.speech.language || 'pl-PL',
        (interim: string) => {
          setSttFeedback({
            type: 'info',
            title: isEdge
              ? t('settings.sttEdgeLiveTitle')
              : t('settings.sttWebSpeechLiveTitle'),
            message: interim,
          });
        },
        (final: string) => {
          setIsTestingStt(false);
          if (sttTimerRef.current) clearInterval(sttTimerRef.current);
          setSttFeedback({
            type: 'success',
            title: isEdge
              ? t('settings.sttEdgeSuccessTitle')
              : t('settings.sttWebSpeechSuccessTitle'),
            message: t('settings.sttRecognizedTextMsg', { text: final }),
          });
        },
        (err: string) => {
          setIsTestingStt(false);
          if (sttTimerRef.current) clearInterval(sttTimerRef.current);
          setSttFeedback({
            type: 'error',
            title: t('settings.sttGenericErrorTitle'),
            message: err,
          });
        }
      );
      sttWebSpeechStopRef.current = stop;
      return;
    }

    if (!isBrowserPolyfillRuntime() && (formData.speech.native_capture_enabled ?? true)) {
      try {
        await api.startNativeRecording(formData.speech.language || 'auto', provider);
        sttNativeActiveRef.current = true;
        return;
      } catch (nativeErr) {
        logger.warn('SettingsAudio', 'Native STT recording unavailable, using WebAudio fallback', nativeErr);
      }
    }

    try {
      const recorder = new AudioRecorder();
      sttRecorderRef.current = recorder;
      await recorder.start(undefined, formData.speech.microphone_device_id);
    } catch (err) {
      setIsTestingStt(false);
      if (sttTimerRef.current) clearInterval(sttTimerRef.current);
      setSttFeedback({
        type: 'error',
        title: t('settings.sttMicOpenErrorTitle'),
        message: String(err),
      });
    }
  };

  const stopSttTest = useCallback(() => {
    if (sttTimerRef.current) {
      clearInterval(sttTimerRef.current);
      sttTimerRef.current = null;
    }
    if (sttNativeActiveRef.current) {
      sttNativeActiveRef.current = false;
      api.cancelNativeRecording().catch(() => {});
    }
    if (sttRecorderRef.current) {
      sttRecorderRef.current.cancel();
      sttRecorderRef.current = null;
    }
    if (sttWebSpeechStopRef.current) {
      sttWebSpeechStopRef.current();
      sttWebSpeechStopRef.current = null;
    }
    if (chromeSpeechUnlistenRef.current) {
      chromeSpeechUnlistenRef.current();
      chromeSpeechUnlistenRef.current = null;
      api.stopChromeSpeech().catch(() => {});
    }
    setIsTestingStt(false);
    setSttTestSeconds(0);
  }, []);

  useEffect(() => {
    return () => {
      stopMicTest();
      stopSttTest();
      cancelSpeech();
    };
  }, [stopMicTest, stopSttTest]);

  const {
    modelStatuses,
    modelDownloading,
    modelProgresses,
    checkModelStatus,
    handleDownloadModel,
  } = useModelDownloader({
    checkStatus: api.checkModelStatus,
    download: api.downloadModel,
    subscribeProgress: api.onModelDownloadProgress,
    seedInitialProgress: true,
    onDownloadStart: (engine, modelId) => {
      const key = `${engine}:${modelId}`;
      setModelDownloadFeedback((prev) => ({ ...prev, [key]: null }));
    },
    onBeforeDownload: async () => {
      await api.saveSettings(formData).catch(() => {});
    },
    onDownloadSuccess: (engine, modelId, updated) => {
      const key = `${engine}:${modelId}`;
      if (updated.resolved_binary_path) {
        const normEng = normalizePluginId(engine);
        if (normEng === 'tesseract_ocr' || normEng === 'capture2text_ocr') {
          const resolvedPath = updated.resolved_binary_path;
          setFormData((prev) => {
            const next = setPluginFieldValue(normEng, 'executable_path', resolvedPath, prev);
            queueMicrotask(() => onUpdateSettings(next));
            return next;
          });
        }
      }

      soundEffects.playSuccessChime();
      const successFeedback = updated.resolved_binary_path
        ? {
            type: 'success' as const,
            title: String(t('settings.toolDownloadedTitle')),
            message: String(
              t('settings.toolDownloadedDesc', {
                binary: updated.binary_name || modelId,
                path: updated.resolved_binary_path,
              })
            ),
          }
        : {
            type: 'success' as const,
            title: t('settings.modelDownloadedTitle'),
            message: t('settings.modelDownloadedDesc', {
              modelId,
              dir: updated.destination_dir,
            }),
          };
      setModelDownloadFeedback((prev) => ({ ...prev, [key]: successFeedback }));
      if (engine === 'piper_tts' || engine === 'pocket_tts') {
        setTtsFeedback(successFeedback);
      }
    },
    onDownloadError: (engine, modelId, err) => {
      const key = `${engine}:${modelId}`;
      soundEffects.playErrorTone();
      const errorFeedback = {
        type: 'error' as const,
        title: t('settings.modelDownloadErrorTitle'),
        message: String(err),
      };
      setModelDownloadFeedback((prev) => ({ ...prev, [key]: errorFeedback }));
      if (engine === 'piper_tts' || engine === 'pocket_tts') {
        setTtsFeedback(errorFeedback);
      }
    },
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const voice = formData.tts.piper_voice || 'pl_PL-gosia-medium';
      checkModelStatus('piper_tts', voice);

      const tier = formData.tts.pocket_tier || '18.2m';
      checkModelStatus('pocket_tts', tier);

      checkModelStatus('rapid_ocr', 'ppocrv6-small');

      const rawPpocrTier = formData.ocr.pp_ocrv6_tier || 'small';
      const ppocrTier = rawPpocrTier === 'base' ? 'medium' : rawPpocrTier;
      checkModelStatus('pp_ocrv6', ppocrTier);

      checkModelStatus('pp_doclayout', 'pp_doclayout_s');
      checkModelStatus('mirage_ocr', 'mirage');
      checkModelStatus('tesseract_ocr', 'tesseract');
      checkModelStatus('capture2text_ocr', 'capture2text');
      checkModelStatus('whistle_stt', 'whistle');

      const opusPair = String(
        getPluginFieldValue('opus_mt_translator', 'pair', {
          ...({} as AppSettings),
          plugin_configs: formData.plugin_configs,
        }) || 'pl-en'
      );
      checkModelStatus('opus_mt_translator', opusPair);
    }, 80);

    return () => window.clearTimeout(timer);
  }, [
    formData.tts.piper_voice,
    formData.tts.pocket_tier,
    formData.ocr.pp_ocrv6_tier,
    formData.tts.piper_models_dir,
    formData.tts.pocket_models_dir,
    formData.ocr.rapid_ocr_models_dir,
    formData.ocr.pp_ocrv6_models_dir,
    formData.ocr.pp_doclayout_model_path,
    formData.ocr.mirage_model_path,
    formData.ocr.mirage_dll_path,
    formData.ocr.tesseract_exe_path,
    formData.ocr.capture2text_exe_path,
    formData.translation.opus_models_dir,
    formData.speech.whistle_models_dir,
    formData.speech.whistle_model_path,
    formData.speech.whistle_dll_path,
    formData.plugin_configs,
    formData.global_models_dir,
    checkModelStatus,
  ]);

  const refreshSystemVoices = useCallback(() => {
    const v = getWebSpeechVoices();
    if (v && v.length > 0) {
      setSystemVoices(v);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = refreshSystemVoices;
      return () => {
        if (window.speechSynthesis.onvoiceschanged === refreshSystemVoices) {
          window.speechSynthesis.onvoiceschanged = null;
        }
      };
    }
  }, [refreshSystemVoices]);

  const handleToggleTtsTest = async () => {
    if (isTestingTts) {
      cancelSpeech();
      setIsTestingTts(false);
      return;
    }

    setIsTestingTts(true);
    setTtsFeedback(null);

    const provider = formData.tts.active_provider || 'web_speech';
    const lang = formData.speech.language || 'pl';

    try {
      if (provider === 'web_speech' || provider === 'WebSpeech' || provider === 'system') {
        const started = speakText(ttsTestText, {
          langCode: lang,
          speed: formData.tts.speed,
          pitch: formData.tts.pitch,
          volume: formData.tts.volume,
          voice: formData.tts.voice,
          onEnd: () => {
            setIsTestingTts(false);
            setTtsFeedback({
              type: 'success',
              title: t('settings.ttsPlayedSuccessTitle'),
              message: t('settings.ttsWebSpeechFinishedDesc'),
            });
          },
          onError: (err: unknown) => {
            setIsTestingTts(false);
            setTtsFeedback({
              type: 'error',
              title: t('settings.ttsWebSpeechErrorTitle'),
              message: String(err),
            });
          },
        });

        if (!started) {
          setIsTestingTts(false);
          setTtsFeedback({
            type: 'error',
            title: t('settings.ttsStartFailedTitle'),
            message: t('settings.ttsWebSpeechUnavailableDesc'),
          });
        }
      } else {
        const t0 = performance.now();
        const voiceToUse =
          provider === 'piper_tts'
            ? formData.tts.piper_voice || 'pl_PL-gosia-medium'
            : provider === 'openai' || provider === 'openai_tts'
            ? formData.tts.openai_voice || 'alloy'
            : formData.tts.voice;

        const res = await api.synthesizeSpeech(
          ttsTestText,
          lang,
          provider,
          voiceToUse,
          formData.tts.speed
        );
        const elapsed = Math.round(performance.now() - t0);

        if (!res.audio_base64) {
          setIsTestingTts(false);
          const normalizedMsg = (res.message || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[\u0142\u0141]/g, 'l')
            .toLowerCase();
          const isModelMissing =
            normalizedMsg.includes('nie zostal odnaleziony') ||
            normalizedMsg.includes('not found') ||
            normalizedMsg.includes('pobierz') ||
            normalizedMsg.includes('piper');

          setTtsFeedback({
            type: 'error',
            title: t('settings.ttsNoAudioTitle'),
            message: res.message || t('settings.ttsNoAudioDesc'),
            action:
              isModelMissing && provider === 'piper_tts'
                ? {
                    label: t('settings.ttsAutoDownloadPiperBtn', {
                      voice: formData.tts.piper_voice || 'pl_PL-gosia-medium',
                    }),
                    onClick: () =>
                      handleDownloadModel(
                        'piper_tts',
                        formData.tts.piper_voice || 'pl_PL-gosia-medium'
                      ),
                  }
                : undefined,
          });
          return;
        }

        const mime = res.format === 'mp3' ? 'audio/mpeg' : 'audio/wav';
        const audio = new Audio(`data:${mime};base64,${res.audio_base64}`);
        audio.volume = Math.max(0, Math.min(1, formData.tts.volume));
        audio.playbackRate = Math.max(0.25, Math.min(4.0, formData.tts.speed));

        audio.onended = () => {
          setIsTestingTts(false);
          setTtsFeedback({
            type: 'success',
            title: t('settings.ttsSynthesisSuccessTitle'),
            message: t('settings.ttsSynthesisSuccessDesc', {
              ms: elapsed,
              format: res.format.toUpperCase(),
              rate: res.sample_rate,
            }),
          });
        };

        audio.onerror = (e) => {
          setIsTestingTts(false);
          setTtsFeedback({
            type: 'error',
            title: t('settings.ttsPlaybackErrorTitle'),
            message: t('settings.ttsPlaybackErrorDesc', { error: String(e) }),
          });
        };

        await audio.play();
      }
    } catch (err) {
      setIsTestingTts(false);
      setTtsFeedback({
        type: 'error',
        title: t('settings.ttsSynthesisErrorTitle'),
        message: String(err),
      });
    }
  };

  return {
    audioDevices,
    isLoadingDevices,
    refreshAudioDevices,
    isTestingMic,
    micVolume,
    handleToggleMicTest,
    isTestingStt,
    sttTestSeconds,
    handleToggleSttTest,
    sttFeedback,
    edgeModelStatus,
    isCheckingEdgeModel,
    isInstallingEdgeModel,
    edgeModelFeedback,
    handleCheckEdgeModel,
    handleInstallEdgeModel,
    isTestingTts,
    ttsTestText,
    setTtsTestText,
    ttsFeedback,
    handleToggleTtsTest,
    systemVoices,
    refreshSystemVoices,
    modelStatuses,
    modelDownloading,
    modelProgresses,
    modelDownloadFeedback,
    handleDownloadModel,
  };
}
