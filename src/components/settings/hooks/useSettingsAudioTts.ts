import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { AppSettings } from '../../../types';
import { api } from '../../../api/tauri';
import { speakText, cancelSpeech, getWebSpeechVoices } from '../../../utils/speech';
import { useModelDownloader } from '../../../hooks/useModelDownloader';
import {
  type AudioInputDevice,
  checkEdgeModelStatus,
  installEdgeSpeechModel,
  type EdgeModelStatus,
  isEdgeLanguageSupported,
} from '../../../utils/audioRecorder';
import {
  createAppMicLevelTester,
  loadAppAudioInputDevices,
} from '../../../utils/audioCaptureRuntime';
import { normalizeSearchText, soundEffects } from '../../../shared-ui';
import {
  getPluginFieldValue,
  setPluginFieldValue,
  normalizePluginId,
} from '../../../utils/pluginSchemas';
import { logger } from '../../../services/logger';
import {
  createTtsAudioPlayer,
  executeSynthesizedTtsTest,
  isWebSpeechTtsProvider,
  runWebSpeechTtsTest,
  type TestFeedbackState,
} from '../engineTestHelpers';
import { useSttCaptureTest } from './useSttCaptureTest';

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
  const micTesterRef = useRef<ReturnType<typeof createAppMicLevelTester> | null>(null);

  // STT test state
  const [sttFeedback, setSttFeedback] = useState<TestFeedbackState | null>(null);

  // Edge Speech model management
  const [edgeModelStatus, setEdgeModelStatus] = useState<EdgeModelStatus | null>(null);
  const [isCheckingEdgeModel, setIsCheckingEdgeModel] = useState(false);
  const [isInstallingEdgeModel, setIsInstallingEdgeModel] = useState(false);
  const [edgeModelFeedback, setEdgeModelFeedback] = useState<string | null>(null);

  // TTS Test & Model State
  const [isTestingTts, setIsTestingTts] = useState(false);
  const [ttsTestText, setTtsTestText] = useState(() => t('settings.ttsDefaultSampleText'));
  const [ttsFeedback, setTtsFeedback] = useState<TestFeedbackState | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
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
      const devices = await loadAppAudioInputDevices();
      setAudioDevices(devices);
    } catch (e) {
      logger.error('SettingsAudio', 'Failed to list audio input devices', e);
    } finally {
      setIsLoadingDevices(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    loadAppAudioInputDevices()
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
    micTesterRef.current?.cancel();
    setIsTestingMic(false);
    setMicVolume(0);
  }, []);

  const sttTest = useSttCaptureTest({
    logSource: 'SettingsAudio',
    quoteSuccessMessage: true,
    formatBrowserFinalMessage: (text) => t('settings.sttRecognizedTextMsg', { text }),
    onFeedback: setSttFeedback,
    t,
  });
  const { cancelRecording: cancelSttRecording } = sttTest;

  const handleToggleMicTest = async () => {
    if (isTestingMic) {
      stopMicTest();
      return;
    }

    if (sttTest.isRecording) {
      await sttTest.finishRecording({
        providerId: normalizedSpeechProvider,
        providerName: normalizedSpeechProvider,
        lang: formData.speech.language || 'auto',
      });
    }

    const tester = micTesterRef.current ?? createAppMicLevelTester();
    micTesterRef.current = tester;

    try {
      setIsTestingMic(true);
      setMicVolume(0);

      await tester.start({
        deviceId: formData.speech.microphone_device_id,
        preferNative: formData.speech.native_capture_enabled ?? true,
        timeoutMs: 20000,
        onLevel: (vol) => setMicVolume(vol),
        onNativeFallback: (nativeErr) => {
          logger.warn('SettingsAudio', 'Native mic test unavailable, using WebAudio fallback', nativeErr);
        },
        onTimeout: () => {
          setIsTestingMic(false);
          setMicVolume(0);
        },
      });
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
    if (sttTest.isRecording) {
      await sttTest.finishRecording({
        providerId: normalizedSpeechProvider,
        providerName: normalizedSpeechProvider,
        lang: formData.speech.language || 'auto',
      });
      return;
    }

    if (isTestingMic) {
      stopMicTest();
    }

    const provider = normalizedSpeechProvider;
    const isEdge =
      provider === 'EdgeSpeech' ||
      (provider === 'WebSpeech' && Boolean(formData.speech.edge_process_locally));

    await sttTest.startRecording({
      providerId: provider,
      providerName: provider,
      lang: formData.speech.language || 'auto',
      chromeLang: formData.speech.language || 'pl-PL',
      webSpeechLang: formData.speech.language || 'pl-PL',
      edgeCheckLang: formData.speech.language,
      isEdge,
      speechSettings: formData.speech,
    });
  };

  const stopTtsAudio = useCallback(() => {
    cancelSpeech();
    if (ttsAudioRef.current) {
      ttsAudioRef.current.onended = null;
      ttsAudioRef.current.onerror = null;
      ttsAudioRef.current.pause();
      ttsAudioRef.current.currentTime = 0;
      ttsAudioRef.current = null;
    }
    setIsTestingTts(false);
  }, []);

  useEffect(() => {
    return () => {
      stopMicTest();
      cancelSttRecording();
      stopTtsAudio();
    };
  }, [stopMicTest, cancelSttRecording, stopTtsAudio]);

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
      stopTtsAudio();
      return;
    }

    setIsTestingTts(true);
    setTtsFeedback(null);

    const provider = formData.tts.active_provider || 'web_speech';
    const lang = formData.speech.language || 'pl';

    if (isWebSpeechTtsProvider(provider)) {
      runWebSpeechTtsTest({
        text: ttsTestText,
        lang,
        tts: formData.tts,
        onComplete: (fb) => {
          setIsTestingTts(false);
          setTtsFeedback(fb);
        },
        deps: { speakText, t },
      });
      return;
    }

    const res = await executeSynthesizedTtsTest({
      text: ttsTestText,
      lang,
      providerId: provider,
      tts: formData.tts,
      noAudioAction: (rawMessage) => {
        const normalizedMsg = normalizeSearchText(rawMessage);
        const isModelMissing =
          normalizedMsg.includes('nie zostal odnaleziony') ||
          normalizedMsg.includes('not found') ||
          normalizedMsg.includes('pobierz') ||
          normalizedMsg.includes('piper');
        if (!isModelMissing || provider !== 'piper_tts') return undefined;
        return {
          label: t('settings.ttsAutoDownloadPiperBtn', {
            voice: formData.tts.piper_voice || 'pl_PL-gosia-medium',
          }),
          onClick: () =>
            handleDownloadModel(
              'piper_tts',
              formData.tts.piper_voice || 'pl_PL-gosia-medium'
            ),
        };
      },
      deps: {
        synthesizeSpeech: api.synthesizeSpeech,
        t,
      },
    });

    if (!res.ok) {
      setIsTestingTts(false);
      setTtsFeedback(res.feedback);
      return;
    }

    const audio = createTtsAudioPlayer(res.dataUrl, formData.tts, {
      onEnded: () => {
        if (ttsAudioRef.current === audio) {
          ttsAudioRef.current = null;
        }
        setIsTestingTts(false);
        setTtsFeedback(res.feedback);
      },
      onError: (e) => {
        if (ttsAudioRef.current === audio) {
          ttsAudioRef.current = null;
        }
        setIsTestingTts(false);
        setTtsFeedback({
          type: 'error',
          title: t('settings.ttsPlaybackErrorTitle'),
          message: t('settings.ttsPlaybackErrorDesc', { error: String(e) }),
        });
      },
    });
    ttsAudioRef.current = audio;

    try {
      await audio.play();
    } catch (err) {
      if (ttsAudioRef.current === audio) {
        ttsAudioRef.current = null;
      }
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
    isTestingStt: sttTest.isRecording,
    sttTestSeconds: sttTest.seconds,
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
