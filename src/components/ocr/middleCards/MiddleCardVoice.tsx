import React, { useState, useEffect, useRef } from 'react';
import { Mic, Volume2, Check, Download } from 'lucide-react';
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

export interface MiddleCardVoiceProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  nativePlugins: NativePluginInfo[];
  isRecording: boolean;
  recordingSeconds: number;
  audioVolume: number;
  setStatusMessage: (msg: string) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info', details?: unknown) => void;
}

export const MiddleCardVoice: React.FC<MiddleCardVoiceProps> = ({
  settings,
  onUpdateSettings,
  nativePlugins,
  isRecording,
  recordingSeconds,
  audioVolume,
  setStatusMessage,
  onShowToast,
}) => {
  const { t } = useTranslation();

  // Microphones list
  const [audioDevices, setAudioDevices] = useState<AudioInputDevice[]>([]);
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [testVolume, setTestVolume] = useState(0);
  const testRecorderRef = useRef<AudioRecorder | null>(null);
  const testTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    const lifecycle = { mounted: true };
    getAudioInputDevices()
      .then((devices) => {
        if (lifecycle.mounted) setAudioDevices(devices);
      })
      .catch((err) => console.warn('Could not enumerate audio devices:', err));

    return () => {
      lifecycle.mounted = false;
      if (testTimeoutRef.current) clearTimeout(testTimeoutRef.current);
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
    });
  }, [nativePlugins, settings.disabled_plugins, settings.speech?.groq_api_key, settings.speech?.openai_api_key]);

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
        onShowToast?.('Pakiet językowy Edge został zainstalowany.', 'success');
      } else {
        onShowToast?.(res.message, 'error');
      }
    } catch (e) {
      onShowToast?.(`Błąd instalacji pakietu Edge: ${e}`, 'error');
    } finally {
      setIsInstallingEdge(false);
    }
  };

  const displayVolume = isTestingMic ? testVolume : isRecording ? audioVolume : 0;

  // Handler for testing microphone for 4 seconds
  const handleTestMic = async () => {
    if (isTestingMic) {
      if (testTimeoutRef.current) clearTimeout(testTimeoutRef.current);
      if (testRecorderRef.current) {
        testRecorderRef.current.cancel();
        testRecorderRef.current = null;
      }
      setIsTestingMic(false);
      setTestVolume(0);
      setStatusMessage('Zakończono test mikrofonu.');
      return;
    }

    try {
      setIsTestingMic(true);
      soundEffects.playRecordStart();
      setStatusMessage('Testowanie mikrofonu... Mów do mikrofonu (obserwuj wskaźnik).');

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
        setStatusMessage('Test mikrofonu zakończony. Urządzenie działa poprawnie!');
        onShowToast?.('Test mikrofonu zakończony sukcesem!', 'success');
      }, 4000);
    } catch (err: unknown) {
      setIsTestingMic(false);
      setTestVolume(0);
      soundEffects.playErrorTone();
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMessage(`Błąd testu mikrofonu: ${msg}`);
      onShowToast?.(`Błąd mikrofonu: ${msg}`, 'error');
    }
  };

  return (
    <div className="dense-card flex flex-col h-full min-w-0">
      {/* Header */}
      <div className="dense-card-header">
        <div className="dense-card-title">
          <Mic size={15} color="var(--accent)" />
          <h3>{t('ocr.middleCard.voiceTitle', 'Silniki Mowy (STT)')}</h3>
        </div>

        <div className="flex items-center gap-1.5">
          {isRecording ? (
            <span className="px-1.5 py-0.5 rounded text-[10.5px] font-medium border bg-red-500/15 text-red-400 border-red-500/35 flex items-center gap-1 animate-pulse">
              <Mic size={10} />
              <span>Nagrywa ({recordingSeconds}s)</span>
            </span>
          ) : isTestingMic ? (
            <span className="px-1.5 py-0.5 rounded text-[10.5px] font-medium border bg-cyan-500/15 text-cyan-400 border-cyan-500/35 flex items-center gap-1 animate-pulse">
              <Volume2 size={10} />
              <span>Test mic</span>
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded text-[10.5px] font-medium border bg-emerald-500/15 text-emerald-400 border-emerald-500/35 flex items-center gap-1">
              <Check size={10} />
              <span>Gotowy</span>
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

      {/* Body: Główny selektor + Środek */}
      <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-col gap-1.5 min-w-0">
          {/* Główny selektor: Silnik rozpoznawania mowy */}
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
              placeholder={t('ocr.middleCard.selectSpeechEngine', 'Wybierz silnik mowy...')}
              searchPlaceholder="Szukaj silnika mowy (Faster-Whisper, Groq, Windows, Edge)..."
              variant="card-tile"
            />
          </div>

          {/* Wybór mikrofonu wejściowego */}
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="relative flex-1 min-w-0">
              <select
                id="voice-mic-device"
                aria-label="Mikrofon wejściowy"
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
                <option value="default">{t('ocr.middleCard.defaultMic', '🎙️ Domyślny mikrofon systemowy')}</option>
                {audioDevices.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label}
                  </option>
                ))}
              </select>
              <Mic size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--accent)] pointer-events-none" />
            </div>
          </div>

          {/* Środek: Konfiguracja specyficzna dla wybranego silnika mowy */}
          {isEdgeEngine ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0">
                <select
                  id="edge-quality-select"
                  aria-label="Profil jakości Edge"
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
                  <option value="dictation">Dyktowanie ciągłe (Wysoka dokładność)</option>
                  <option value="command">Krótkie polecenia (Niskie opóźnienie)</option>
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
                  title="Przetwarzaj mowę lokalnie w Edge na urządzeniu (100% offline)"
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
                  title="Użyj usługi rozpoznawania mowy w chmurze Microsoft"
                >
                  Chmura
                </button>
              </div>

              {edgeStatus === 'downloadable' && (
                <button
                  type="button"
                  onClick={handleInstallEdge}
                  disabled={isInstallingEdge}
                  className="h-[30px] px-2 rounded bg-[var(--accent)] hover:brightness-110 text-white text-[10.5px] font-medium flex items-center gap-1 shrink-0 cursor-pointer"
                  title="Pobierz pakiet językowy Edge On-Device"
                >
                  <Download size={11} />
                  <span>{isInstallingEdge ? 'Pobieranie...' : 'Pobierz'}</span>
                </button>
              )}
            </div>
          ) : isChromeEngine ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0">
                <select
                  id="chrome-process-mode-select"
                  aria-label="Cykl życia procesu Chrome"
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
                  <option value="close_on_stop">Zamykaj proces po zakończeniu (Mniej RAM)</option>
                  <option value="keep_alive">Utrzymuj w tle (Szybki start 0ms)</option>
                  <option value="timeout_30s">Uśpij po 30s bezczynności</option>
                </select>
              </div>
              <span className="px-2 py-1 rounded text-[10px] font-mono text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 shrink-0">
                Chromium 0ms
              </span>
            </div>
          ) : isWebSpeechEngine ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0 h-[30px] px-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-md text-[11px] text-[var(--fg)] flex items-center truncate">
                Wbudowany silnik mowy WebView2 (Windows API)
              </div>
              <span className="px-2 py-1 rounded text-[10px] font-mono text-[var(--fg-dim)] bg-[var(--bg)] border border-[var(--border)] shrink-0">
                Systemowy
              </span>
            </div>
          ) : isWhistleEngine ? (
            /* Whistle STT (Cactus Compute ~17.9 MB) + CPU/GPU Toggle */
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0 h-[30px] px-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-md text-[11px] text-[var(--fg)] flex items-center justify-between truncate">
                <span className="truncate font-medium">Whistle STT (Cactus ~17.9 MB)</span>
                <span className="text-[10px] text-emerald-400 font-mono shrink-0 ml-1">Lokalny offline</span>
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
                  title="Wykonywanie transkrypcji na procesorze CPU (SIMD)"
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
                  title="Wykonywanie transkrypcji na akceleratorze GPU"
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
                <span className="text-[10px] text-amber-400 font-mono shrink-0 ml-1">Chmura ~0.15s</span>
              </div>
            </div>
          ) : isOpenAiWhisper ? (
            /* OpenAI Cloud Whisper */
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0 h-[30px] px-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-md text-[11px] text-[var(--fg)] flex items-center justify-between truncate">
                <span className="truncate font-medium">OpenAI Whisper (whisper-1)</span>
                <span className="text-[10px] text-sky-400 font-mono shrink-0 ml-1">Chmura API</span>
              </div>
            </div>
          ) : (
            /* Whisper AI: Modele Tiny/Base/Small/Medium/Large + CPU/GPU */
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0">
                <select
                  id="whisper-model-tier-select"
                  aria-label="Wariant modelu Whisper"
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
                  <option value="tiny">Whisper Tiny (Ultraszybki ~39 MB)</option>
                  <option value="base">Whisper Base (Zrównoważony ~74 MB)</option>
                  <option value="small">Whisper Small (Wysoka dokładność ~244 MB)</option>
                  <option value="medium">Whisper Medium (Ekspert ~769 MB)</option>
                  <option value="large">Whisper Large-v3 (Maksymalna precyzja ~1.5 GB)</option>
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
                  title="Wykonywanie transkrypcji na procesorze CPU"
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
                  title="Wykonywanie transkrypcji z akceleracją GPU (CUDA / DirectML)"
                >
                  GPU
                </button>
              </div>
            </div>
          )}

          {/* Środek: Wskaźnik wysterowania mikrofonu (VU Meter) */}
          <div className="flex items-center gap-2 px-2 py-1 rounded-md bg-[var(--bg)] border border-[var(--border)] text-xs">
            <div className="flex items-center gap-1 text-[10.5px] text-[var(--fg-dim)] font-medium shrink-0">
              <Volume2
                size={12}
                className={displayVolume > 5 ? 'text-emerald-400 animate-pulse' : 'text-[var(--fg-dim)] opacity-60'}
              />
              <span>{t('ocr.middleCard.micLevel', 'Poziom mic:')}</span>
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

      {/* Dolny pasek akcji: Tryb aktywacji głosu */}
      <div className="dense-card-footer">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] shrink-0">
          <Mic size={13} color="var(--accent)" />
          <span>{t('ocr.middleCard.activationMode', 'Tryb aktywacji:')}</span>
        </div>

        <div className="inline-flex items-center gap-1">
          <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10.5px]">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  speech: {
                    ...settings.speech,
                    speech_trigger_mode: 'push_to_talk',
                    vad_enabled: false,
                  },
                })
              }
              className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-all cursor-pointer ${
                !isVadActive
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
              title="Push-to-Talk: Nagrywa tylko po kliknięciu lub przytrzymaniu skrótu"
            >
              Push-to-Talk
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  speech: {
                    ...settings.speech,
                    speech_trigger_mode: 'vad',
                    vad_enabled: true,
                  },
                })
              }
              className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-all cursor-pointer ${
                isVadActive
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
              title="Ciągły nasłuch (VAD): Automatyczne wykrywanie obecności głosu i wycinanie ciszy"
            >
              Ciągły nasłuch (VAD)
            </button>
          </div>

          <button
            type="button"
            onClick={handleTestMic}
            className={`px-2 py-1 rounded text-[10.5px] font-medium transition-all flex items-center gap-1 border cursor-pointer ${
              isTestingMic
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-xs animate-pulse'
                : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]'
            }`}
            title="Przetestuj mikrofon przez 4 sekundy i zobacz poziom sygnału"
          >
            <Volume2 size={11} className={isTestingMic ? 'text-cyan-300' : 'text-[var(--accent)]'} />
            <span>{isTestingMic ? 'Testuję...' : 'Test mikrofonu'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
