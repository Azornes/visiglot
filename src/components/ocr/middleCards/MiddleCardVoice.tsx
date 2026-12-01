import React, { useState, useEffect, useRef } from 'react';
import { Mic, Volume2, Check, Download, FileAudio, History } from 'lucide-react';
import { useTranslation } from '../../../i18n';
import type { AppSettings, NativePluginInfo } from '../../../types';
import { SearchableSelect } from '../../common/SearchableSelect';
import { buildSpeechSelectGroups } from '../../../utils/engineCategories';
import {
  AudioRecorder,
  getAudioInputDevices,
  checkEdgeModelStatus,
  installEdgeSpeechModel,
  type AudioInputDevice,
  type EdgeModelStatus,
} from '../../../utils/audioRecorder';
import { soundEffects } from '../../../shared-ui';
import { api } from '../../../api/tauri';
import { isBrowserPolyfillRuntime } from '../../../api/tauriBrowserPolyfill';

export interface MiddleCardVoiceProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  nativePlugins: NativePluginInfo[];
  isRecording: boolean;
  isContinuousVadActive?: boolean;
  recordingSeconds: number;
  audioVolume: number;
  setStatusMessage: (msg: string) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info', details?: unknown) => void;
  onTranscribeAudioFile?: (filePath: string) => Promise<void>;
  onOpenRecordingsHistory?: () => void;
}

export const MiddleCardVoice: React.FC<MiddleCardVoiceProps> = ({
  settings,
  onUpdateSettings,
  nativePlugins,
  isRecording,
  isContinuousVadActive = false,
  recordingSeconds,
  audioVolume,
  setStatusMessage,
  onShowToast,
  onTranscribeAudioFile,
  onOpenRecordingsHistory,
}) => {
  const { t, i18n } = useTranslation();

  // Microphones list
  const [audioDevices, setAudioDevices] = useState<AudioInputDevice[]>([]);
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [testVolume, setTestVolume] = useState(0);
  const testRecorderRef = useRef<AudioRecorder | null>(null);
  const testNativeUnlistenRef = useRef<(() => void) | null>(null);
  const testTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    const lifecycle = { mounted: true };
    const load = async () => {
      if (!isBrowserPolyfillRuntime()) {
        try {
          const nativeDevices = await api.listNativeAudioDevices();
          if (lifecycle.mounted && nativeDevices.length > 0) {
            setAudioDevices(
              nativeDevices.map((d) => ({
                deviceId: d.name || d.id,
                label: d.is_default ? `${d.name} (Default)` : d.name,
                groupId: 'native',
              }))
            );
            return;
          }
        } catch {
          // fallback below
        }
      }
      const devices = await getAudioInputDevices();
      if (lifecycle.mounted) setAudioDevices(devices);
    };
    load().catch((err) => console.warn('Could not enumerate audio devices:', err));

    return () => {
      lifecycle.mounted = false;
      if (testTimeoutRef.current) clearTimeout(testTimeoutRef.current);
      if (testNativeUnlistenRef.current) {
        testNativeUnlistenRef.current();
        api.stopNativeMicTest().catch(() => {});
      }
      if (testRecorderRef.current) testRecorderRef.current.cancel();
    };
  }, []);

  const speechSelectGroups = React.useMemo(() => {
    const nativeSpeech = nativePlugins.filter((p) => p.has_speech);
    return buildSpeechSelectGroups({
      nativePlugins: nativeSpeech,
      disabledPlugins: settings.disabled_plugins,
      groqApiKey: settings.speech?.groq_api_key,
      openaiApiKey: settings.speech?.openai_api_key,
      hideUnready: false,
      locale: i18n.language,
    });
  }, [nativePlugins, settings.disabled_plugins, settings.speech?.groq_api_key, settings.speech?.openai_api_key, i18n.language]);

  const activeProvider = settings.speech?.active_provider || 'GroqWhisper';
  const whisperModelTier = settings.speech?.whisper_model_tier || 'base';
  const whisperDevice = settings.speech?.whisper_device || 'gpu';
  const isVadActive = Boolean(settings.speech?.vad_enabled || settings.speech?.speech_trigger_mode === 'vad');

  const providerClean = (activeProvider || '').toLowerCase();
  const isEdgeEngine = providerClean === 'edge' || providerClean.includes('edge');
  const isChromeEngine = providerClean.includes('chrome');
  const isWebSpeechEngine = providerClean.includes('webspeech') || providerClean === 'web_speech';
  const isWhistleEngine = providerClean.includes('whistle');
  const isGroqWhisper = providerClean === 'groqwhisper' || (providerClean.includes('groq') && providerClean.includes('whisper'));
  const isOpenAiWhisper = providerClean === 'openaiwhisper' || (providerClean.includes('openai') && providerClean.includes('whisper'));
  const isWhisperEngine =
    providerClean.includes('whisper') ||
    isWhistleEngine ||
    isGroqWhisper ||
    isOpenAiWhisper ||
    providerClean === 'customwhisper';

  // Edge Speech model management
  const [edgeStatus, setEdgeStatus] = useState<EdgeModelStatus | null>(null);
  const [isInstallingEdge, setIsInstallingEdge] = useState(false);

  useEffect(() => {
    if (!isEdgeEngine) return;
    checkEdgeModelStatus(settings.speech?.language || 'pl-PL', (settings.speech?.edge_quality as 'dictation' | 'command') || 'dictation')
      .then(setEdgeStatus)
      .catch(() => {});
  }, [isEdgeEngine, settings.speech?.language, settings.speech?.edge_quality]);

  const handleInstallEdge = async () => {
    setIsInstallingEdge(true);
    try {
      const res = await installEdgeSpeechModel(
        settings.speech?.language || 'pl-PL',
        (settings.speech?.edge_quality as 'dictation' | 'command') || 'dictation'
      );
      if (res.success) {
        setEdgeStatus('available');
        onShowToast?.(
          t('ocr.middleCard.edgePackInstalled', { defaultValue: 'Edge language pack has been installed.' }),
          'success'
        );
      } else {
        onShowToast?.(res.message, 'error');
      }
    } catch (e) {
      onShowToast?.(
        t('ocr.middleCard.edgePackInstallError', {
          error: String(e),
          defaultValue: `Edge pack installation error: ${e}`,
        }),
        'error'
      );
    } finally {
      setIsInstallingEdge(false);
    }
  };

  const displayVolume = isTestingMic ? testVolume : (isRecording || isContinuousVadActive) ? audioVolume : 0;

  // Handler for testing microphone for 4 seconds
  const handleTestMic = async () => {
    if (isTestingMic) {
      if (testTimeoutRef.current) clearTimeout(testTimeoutRef.current);
      if (testNativeUnlistenRef.current) {
        testNativeUnlistenRef.current();
        testNativeUnlistenRef.current = null;
        api.stopNativeMicTest().catch(() => {});
      }
      if (testRecorderRef.current) {
        testRecorderRef.current.cancel();
        testRecorderRef.current = null;
      }
      setIsTestingMic(false);
      setTestVolume(0);
      setStatusMessage(t('ocr.middleCard.micTestStopped', { defaultValue: 'Microphone test ended.' }));
      return;
    }

    try {
      setIsTestingMic(true);
      soundEffects.playRecordStart();
      setStatusMessage(
        t('ocr.middleCard.micTestingStatus', {
          defaultValue: 'Testing microphone... Speak into the mic (watch the meter).',
        })
      );

      if (!isBrowserPolyfillRuntime() && (settings.speech?.native_capture_enabled ?? true)) {
        try {
          const unlisten = await api.onNativeMicLevel((ev) => {
            setTestVolume(Math.min(100, Math.round(ev.rms * 350)));
          });
          testNativeUnlistenRef.current = unlisten;
          await api.startNativeMicTest();
          testTimeoutRef.current = window.setTimeout(() => {
            if (testNativeUnlistenRef.current) {
              testNativeUnlistenRef.current();
              testNativeUnlistenRef.current = null;
            }
            api.stopNativeMicTest().catch(() => {});
            setIsTestingMic(false);
            setTestVolume(0);
            soundEffects.playSuccessChime();
            setStatusMessage(
              t('ocr.middleCard.micTestPassedStatus', {
                defaultValue: 'Microphone test finished. Device works properly!',
              })
            );
            onShowToast?.(
              t('ocr.middleCard.micTestPassedToast', { defaultValue: 'Microphone test succeeded!' }),
              'success'
            );
          }, 4000);
          return;
        } catch {
          if (testNativeUnlistenRef.current) {
            testNativeUnlistenRef.current();
            testNativeUnlistenRef.current = null;
          }
        }
      }

      const recorder = new AudioRecorder();
      testRecorderRef.current = recorder;
      await recorder.start(
        (vol) => setTestVolume(vol),
        settings.speech?.microphone_device_id
      );

      testTimeoutRef.current = window.setTimeout(async () => {
        if (testRecorderRef.current) {
          await testRecorderRef.current.stop();
          testRecorderRef.current = null;
        }
        setIsTestingMic(false);
        setTestVolume(0);
        soundEffects.playSuccessChime();
        setStatusMessage(
          t('ocr.middleCard.micTestPassedStatus', {
            defaultValue: 'Microphone test finished. Device works properly!',
          })
        );
        onShowToast?.(
          t('ocr.middleCard.micTestPassedToast', { defaultValue: 'Microphone test succeeded!' }),
          'success'
        );
      }, 4000);
    } catch (err: unknown) {
      setIsTestingMic(false);
      setTestVolume(0);
      soundEffects.playErrorTone();
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMessage(
        t('ocr.middleCard.micTestErrorStatus', {
          error: msg,
          defaultValue: `Microphone test error: ${msg}`,
        })
      );
      onShowToast?.(
        t('ocr.middleCard.micErrorToast', { error: msg, defaultValue: `Microphone error: ${msg}` }),
        'error'
      );
    }
  };

  return (
    <div className="dense-card flex flex-col h-full min-w-0">
      {/* Header */}
      <div className="dense-card-header">
        <div className="dense-card-title">
          <Mic size={15} color="var(--accent)" />
          <h3>{t('ocr.middleCard.voiceTitle', { defaultValue: 'Speech Engines (STT)' })}</h3>
        </div>

        <div className="flex items-center gap-1.5">
          {isRecording ? (
            <span className="px-1.5 py-0.5 rounded text-[10.5px] font-medium border bg-red-500/15 text-red-400 border-red-500/35 flex items-center gap-1 animate-pulse">
              <Mic size={10} />
              <span>
                {t('ocr.middleCard.recordingSeconds', {
                  seconds: recordingSeconds,
                  defaultValue: `Recording (${recordingSeconds}s)`,
                })}
              </span>
            </span>
          ) : isContinuousVadActive ? (
            <span className="px-1.5 py-0.5 rounded text-[10.5px] font-medium border bg-emerald-500/15 text-emerald-400 border-emerald-500/35 flex items-center gap-1 animate-pulse">
              <Mic size={10} />
              <span>{t('ocr.middleCard.vadListeningBadge')}</span>
            </span>
          ) : isTestingMic ? (
            <span className="px-1.5 py-0.5 rounded text-[10.5px] font-medium border bg-cyan-500/15 text-cyan-400 border-cyan-500/35 flex items-center gap-1 animate-pulse">
              <Volume2 size={10} />
              <span>{t('ocr.middleCard.testMicBadge', { defaultValue: 'Mic test' })}</span>
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded text-[10.5px] font-medium border bg-emerald-500/15 text-emerald-400 border-emerald-500/35 flex items-center gap-1">
              <Check size={10} />
              <span>{t('ocr.middleCard.readyBadge', { defaultValue: 'Ready' })}</span>
            </span>
          )}

          <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10px] font-mono text-[var(--fg-dim)] px-1.5 py-0.5">
            {isEdgeEngine
              ? 'EDGE OFFLINE'
              : isChromeEngine
              ? 'CHROMIUM'
              : isWebSpeechEngine
              ? 'WEBVIEW2'
              : isWhisperEngine
              ? 'WHISPER AI'
              : 'STT'}
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-col gap-1.5 min-w-0">
          {/* Primary selector: Speech recognition engine */}
          <div className="flex flex-col min-w-0">
            <SearchableSelect
              id="speech-engine-provider"
              value={activeProvider}
              onChange={(val) =>
                onUpdateSettings({
                  ...settings,
                  speech: {
                    ...settings.speech,
                    active_provider: val,
                  },
                })
              }
              groups={speechSelectGroups}
              placeholder={t('ocr.middleCard.selectSpeechEngine', { defaultValue: 'Select speech engine...' })}
              searchPlaceholder={t('ocr.middleCard.searchSpeechEnginePlaceholder', {
                defaultValue: 'Search speech engine (Faster-Whisper, Groq, Windows, Edge)...',
              })}
              variant="card-tile"
            />
          </div>

          {/* Input microphone selector */}
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="relative flex-1 min-w-0">
              <select
                id="voice-mic-device"
                aria-label={t('ocr.middleCard.inputMicAria', { defaultValue: 'Input microphone' })}
                value={settings.speech?.microphone_device_id || 'default'}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    speech: {
                      ...settings.speech,
                      microphone_device_id: e.target.value,
                    },
                  })
                }
                className="w-full h-[30px] pl-7 pr-3 bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--border-strong)] rounded-md text-[11px] text-[var(--fg)] outline-none focus:border-[var(--accent)] cursor-pointer truncate"
              >
                <option value="default">
                  {t('ocr.middleCard.defaultMic', { defaultValue: 'Default system microphone' })}
                </option>
                {audioDevices.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label}
                  </option>
                ))}
              </select>
              <Mic size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--accent)] pointer-events-none" />
            </div>
          </div>

          {/* Engine-specific controls */}
          {isEdgeEngine ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0">
                <select
                  id="edge-quality-select"
                  aria-label={t('ocr.middleCard.edgeQualityAria', { defaultValue: 'Edge quality profile' })}
                  value={settings.speech?.edge_quality || 'dictation'}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      speech: {
                        ...settings.speech,
                        edge_quality: e.target.value as 'dictation' | 'command',
                      },
                    })
                  }
                  className="w-full h-[30px] px-2 bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--border-strong)] rounded-md text-[11px] text-[var(--fg)] outline-none focus:border-[var(--accent)] cursor-pointer truncate"
                >
                  <option value="dictation">
                    {t('ocr.middleCard.edgeDictation', { defaultValue: 'Continuous dictation (High accuracy)' })}
                  </option>
                  <option value="command">
                    {t('ocr.middleCard.edgeCommand', { defaultValue: 'Short commands (Low latency)' })}
                  </option>
                </select>
              </div>

              {/* Edge Local (Offline) vs Cloud Toggle */}
              <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10.5px] shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      speech: {
                        ...settings.speech,
                        edge_process_locally: true,
                      },
                    })
                  }
                  className={`px-2 py-0.5 rounded font-medium transition-all cursor-pointer ${
                    settings.speech?.edge_process_locally !== false
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title={t('ocr.middleCard.edgeOfflineTooltip', {
                    defaultValue: 'Process speech locally in Edge on-device (100% offline)',
                  })}
                >
                  Offline
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      speech: {
                        ...settings.speech,
                        edge_process_locally: false,
                      },
                    })
                  }
                  className={`px-2 py-0.5 rounded font-medium transition-all cursor-pointer ${
                    settings.speech?.edge_process_locally === false
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title={t('ocr.middleCard.edgeCloudTooltip', {
                    defaultValue: 'Use Microsoft cloud speech recognition',
                  })}
                >
                  {t('ocr.middleCard.cloudLabel', { defaultValue: 'Cloud' })}
                </button>
              </div>

              {edgeStatus === 'downloadable' && (
                <button
                  type="button"
                  onClick={handleInstallEdge}
                  disabled={isInstallingEdge}
                  className="h-[30px] px-2 rounded bg-[var(--accent)] hover:brightness-110 text-white text-[10.5px] font-medium flex items-center gap-1 shrink-0 cursor-pointer"
                  title={t('ocr.middleCard.edgeDownloadTooltip', {
                    defaultValue: 'Download Edge On-Device language pack',
                  })}
                >
                  <Download size={11} />
                  <span>
                    {isInstallingEdge
                      ? t('common.downloading', { defaultValue: 'Downloading...' })
                      : t('common.download', { defaultValue: 'Download' })}
                  </span>
                </button>
              )}
            </div>
          ) : isChromeEngine ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0">
                <select
                  id="chrome-process-mode-select"
                  aria-label={t('ocr.middleCard.chromeLifecycleAria', { defaultValue: 'Chrome process lifecycle' })}
                  value={settings.speech?.chrome_process_mode || 'close_on_stop'}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      speech: {
                        ...settings.speech,
                        chrome_process_mode: e.target.value as 'close_on_stop' | 'keep_alive' | 'timeout_30s',
                      },
                    })
                  }
                  className="w-full h-[30px] px-2 bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--border-strong)] rounded-md text-[11px] text-[var(--fg)] outline-none focus:border-[var(--accent)] cursor-pointer truncate"
                >
                  <option value="close_on_stop">
                    {t('ocr.middleCard.chromeCloseOnStop', { defaultValue: 'Close process after stop (Less RAM)' })}
                  </option>
                  <option value="keep_alive">
                    {t('ocr.middleCard.chromeKeepAlive', { defaultValue: 'Keep running in background (Instant 0ms start)' })}
                  </option>
                  <option value="timeout_30s">
                    {t('ocr.middleCard.chromeTimeout30s', { defaultValue: 'Sleep after 30s of inactivity' })}
                  </option>
                </select>
              </div>
              <span className="px-2 py-1 rounded text-[10px] font-mono text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 shrink-0">
                Chromium 0ms
              </span>
            </div>
          ) : isWebSpeechEngine ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0 h-[30px] px-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-md text-[11px] text-[var(--fg)] flex items-center truncate">
                {t('ocr.middleCard.webSpeechBuiltinDesc', { defaultValue: 'Built-in WebView2 speech engine (Windows API)' })}
              </div>
              <span className="px-2 py-1 rounded text-[10px] font-mono text-[var(--fg-dim)] bg-[var(--bg)] border border-[var(--border)] shrink-0">
                {t('ocr.middleCard.systemBadge', { defaultValue: 'System' })}
              </span>
            </div>
          ) : isWhistleEngine ? (
            /* Whistle STT (Cactus Compute ~17.9 MB) + CPU/GPU Toggle */
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0 h-[30px] px-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-md text-[11px] text-[var(--fg)] flex items-center justify-between truncate">
                <span className="truncate font-medium">Whistle STT (Cactus ~17.9 MB)</span>
                <span className="text-[10px] text-emerald-400 font-mono shrink-0 ml-1">
                  {t('ocr.middleCard.localOfflineBadge', { defaultValue: 'Local offline' })}
                </span>
              </div>

              {/* Segmented CPU / GPU Toggle */}
              <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10.5px] shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      speech: {
                        ...settings.speech,
                        whisper_device: 'cpu',
                      },
                    })
                  }
                  className={`px-2 py-0.5 rounded font-medium transition-all cursor-pointer ${
                    whisperDevice === 'cpu'
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title={t('ocr.middleCard.cpuSimdTooltip', { defaultValue: 'Run transcription on CPU (SIMD)' })}
                >
                  CPU
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      speech: {
                        ...settings.speech,
                        whisper_device: 'gpu',
                      },
                    })
                  }
                  className={`px-2 py-0.5 rounded font-medium transition-all cursor-pointer ${
                    whisperDevice === 'gpu'
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title={t('ocr.middleCard.gpuAccelTooltip', { defaultValue: 'Run transcription on GPU accelerator' })}
                >
                  GPU
                </button>
              </div>
            </div>
          ) : isGroqWhisper ? (
            /* Groq Cloud Whisper */
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0 h-[30px] px-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-md text-[11px] text-[var(--fg)] flex items-center justify-between truncate">
                <span className="truncate font-medium">Groq Whisper (whisper-large-v3-turbo)</span>
                <span className="text-[10px] text-amber-400 font-mono shrink-0 ml-1">
                  {t('ocr.middleCard.cloudFastBadge', { defaultValue: 'Cloud ~0.15s' })}
                </span>
              </div>
            </div>
          ) : isOpenAiWhisper ? (
            /* OpenAI Cloud Whisper */
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0 h-[30px] px-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-md text-[11px] text-[var(--fg)] flex items-center justify-between truncate">
                <span className="truncate font-medium">OpenAI Whisper (whisper-1)</span>
                <span className="text-[10px] text-sky-400 font-mono shrink-0 ml-1">
                  {t('ocr.middleCard.cloudApiBadge', { defaultValue: 'Cloud API' })}
                </span>
              </div>
            </div>
          ) : (
            /* Whisper AI: Tiny/Base/Small/Medium/Large + CPU/GPU */
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0">
                <select
                  id="whisper-model-tier-select"
                  aria-label={t('ocr.middleCard.whisperVariantAria', { defaultValue: 'Whisper model variant' })}
                  value={whisperModelTier}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      speech: {
                        ...settings.speech,
                        whisper_model_tier: e.target.value,
                      },
                    })
                  }
                  className="w-full h-[30px] px-2 bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--border-strong)] rounded-md text-[11px] text-[var(--fg)] outline-none focus:border-[var(--accent)] cursor-pointer truncate"
                >
                  <option value="tiny">
                    {t('ocr.middleCard.whisperTinyOpt', { defaultValue: 'Whisper Tiny (Ultra-fast ~39 MB)' })}
                  </option>
                  <option value="base">
                    {t('ocr.middleCard.whisperBaseOpt', { defaultValue: 'Whisper Base (Balanced ~74 MB)' })}
                  </option>
                  <option value="small">
                    {t('ocr.middleCard.whisperSmallOpt', { defaultValue: 'Whisper Small (High accuracy ~244 MB)' })}
                  </option>
                  <option value="medium">
                    {t('ocr.middleCard.whisperMediumOpt', { defaultValue: 'Whisper Medium (Expert ~769 MB)' })}
                  </option>
                  <option value="large">
                    {t('ocr.middleCard.whisperLargeOpt', { defaultValue: 'Whisper Large-v3 (Maximum precision ~1.5 GB)' })}
                  </option>
                </select>
              </div>

              {/* Segmented CPU / GPU Toggle */}
              <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10.5px] shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      speech: {
                        ...settings.speech,
                        whisper_device: 'cpu',
                      },
                    })
                  }
                  className={`px-2 py-0.5 rounded font-medium transition-all cursor-pointer ${
                    whisperDevice === 'cpu'
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title={t('ocr.middleCard.cpuTooltip', { defaultValue: 'Run transcription on CPU' })}
                >
                  CPU
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      speech: {
                        ...settings.speech,
                        whisper_device: 'gpu',
                      },
                    })
                  }
                  className={`px-2 py-0.5 rounded font-medium transition-all cursor-pointer ${
                    whisperDevice === 'gpu'
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title={t('ocr.middleCard.gpuCudaTooltip', {
                    defaultValue: 'Run transcription with GPU acceleration (CUDA / DirectML)',
                  })}
                >
                  GPU
                </button>
              </div>
            </div>
          )}

          {/* Microphone VU Meter */}
          <div className="flex items-center gap-2 px-2 py-1 rounded-md bg-[var(--bg)] border border-[var(--border)] text-xs">
            <div className="flex items-center gap-1 text-[10.5px] text-[var(--fg-dim)] font-medium shrink-0">
              <Volume2
                size={12}
                className={displayVolume > 5 ? 'text-emerald-400 animate-pulse' : 'text-[var(--fg-dim)] opacity-60'}
              />
              <span>{t('ocr.middleCard.micLevel', { defaultValue: 'Mic level:' })}</span>
            </div>
            <div className="flex-1 h-2 rounded bg-[var(--panel)] border border-[var(--border)] overflow-hidden relative">
              <div
                className={`h-full transition-all duration-75 rounded ${
                  displayVolume > 75
                    ? 'bg-red-500'
                    : displayVolume > 40
                    ? 'bg-amber-400'
                    : 'bg-emerald-400'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, displayVolume))}%` }}
              />
            </div>
            <span className="font-mono text-[9.5px] text-[var(--fg-dim)] shrink-0 w-8 text-right">
              {displayVolume}%
            </span>
          </div>
        </div>
      </div>

      {/* Footer: Voice activation mode */}
      <div className="dense-card-footer">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] shrink-0">
          <Mic size={13} color="var(--accent)" />
          <span>{t('ocr.middleCard.activationMode', { defaultValue: 'Activation mode:' })}</span>
        </div>

        <div className="inline-flex items-center gap-1">
          <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10.5px]">
            {(
              [
                {
                  id: 'push_to_talk',
                  label: t('ocr.middleCard.modePtt', { defaultValue: 'PTT' }),
                  title: t('ocr.middleCard.pttTooltip', {
                    defaultValue: 'Push-to-Talk: Records while holding the hotkey',
                  }),
                },
                {
                  id: 'hold_or_toggle',
                  label: t('ocr.middleCard.modeHoldToggle', { defaultValue: 'Hold/Tap' }),
                  title: t('ocr.middleCard.holdToggleTooltip', {
                    defaultValue: 'Hold >= 350ms for PTT or quick-tap to lock recording',
                  }),
                },
                {
                  id: 'toggle',
                  label: t('ocr.middleCard.modeToggle', { defaultValue: 'Toggle' }),
                  title: t('ocr.middleCard.toggleTooltip', {
                    defaultValue: 'Press hotkey once to start, again to stop',
                  }),
                },
                {
                  id: 'vad',
                  label: t('ocr.middleCard.vadLabel', { defaultValue: 'VAD' }),
                  title: t('ocr.middleCard.vadTooltip', {
                    defaultValue: 'Continuous listening (VAD): Automatically detects speech pauses',
                  }),
                },
              ] as const
            ).map((opt) => {
              const currentMode = settings.speech?.speech_trigger_mode || (isVadActive ? 'vad' : 'push_to_talk');
              const isSelected = currentMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      speech: {
                        ...settings.speech,
                        speech_trigger_mode: opt.id,
                        vad_enabled: opt.id === 'vad' ? true : (settings.speech?.vad_enabled ?? true),
                      },
                    })
                  }
                  className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title={opt.title}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleTestMic}
            className={`px-2 py-1 rounded text-[10.5px] font-medium transition-all flex items-center gap-1 border cursor-pointer ${
              isTestingMic
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-xs animate-pulse'
                : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]'
            }`}
            title={t('ocr.middleCard.testMicTooltip', {
              defaultValue: 'Test microphone for 4 seconds and monitor signal level',
            })}
          >
            <Volume2 size={11} className={isTestingMic ? 'text-cyan-300' : 'text-[var(--accent)]'} />
            <span>
              {isTestingMic
                ? t('ocr.middleCard.testingMicBtn', { defaultValue: 'Testing...' })
                : t('ocr.middleCard.testMicBtn', { defaultValue: 'Test mic' })}
            </span>
          </button>

          {onTranscribeAudioFile && (
            <button
              type="button"
              onClick={async () => {
                if (isBrowserPolyfillRuntime()) {
                  await onTranscribeAudioFile('preview-sample.mp3');
                  return;
                }
                try {
                  const { open } = await import('@tauri-apps/plugin-dialog');
                  const selected = await open({
                    multiple: false,
                    filters: [
                      {
                        name: 'Audio',
                        extensions: [
                          'mp3',
                          'm4a',
                          'aac',
                          'wav',
                          'flac',
                          'ogg',
                          'oga',
                          'opus',
                          'aif',
                          'aiff',
                          'webm',
                        ],
                      },
                    ],
                  });
                  if (typeof selected === 'string' && selected.trim()) {
                    await onTranscribeAudioFile(selected);
                  }
                } catch (err) {
                  console.warn('Audio file picker failed:', err);
                }
              }}
              className="px-2 py-1 rounded text-[10.5px] font-medium transition-all flex items-center gap-1 border cursor-pointer bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]"
              title={t('ocr.middleCard.transcribeFileTooltip')}
            >
              <FileAudio size={11} className="text-[var(--accent)]" />
              <span>{t('ocr.middleCard.transcribeFileBtn')}</span>
            </button>
          )}

          {onOpenRecordingsHistory && (
            <button
              type="button"
              onClick={onOpenRecordingsHistory}
              className="px-2 py-1 rounded text-[10.5px] font-medium transition-all flex items-center gap-1 border cursor-pointer bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]"
              title={t('ocr.middleCard.recordingsHistoryTooltip')}
            >
              <History size={11} className="text-[var(--accent)]" />
              <span>{t('ocr.middleCard.recordingsHistoryBtn')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
