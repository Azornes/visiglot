import { useState, useRef, useEffect } from 'react';
import {
  Play,
  Copy,
  Check,
  Trash2,
  Volume2,
  ArrowRightLeft,
  Sparkles,
  Monitor,
  Gamepad2,
  Clipboard,
  Layers,
  Crop,
  Radio,
  Mic,
  MicOff,
} from 'lucide-react';
import type { AppSettings, DynamicTranslatorInfo, FullScreenCaptureResult } from '../../types';
import { api } from '../../api/tauri';
import { AudioRecorder, isWebSpeechSupported, startWebSpeechRecognition } from '../../utils/audioRecorder';
import { ScreenSelectorModal } from './ScreenSelectorModal';
import { GameHudOverlay } from './GameHudOverlay';

interface OcrViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onAddHistory: (item: OcrItemHistory) => void;
}

export interface OcrItemHistory {
  type: 'ocr' | 'translation' | 'subtitles';
  source_text: string;
  translated_text?: string;
  provider: string;
  source_lang?: string;
  target_lang?: string;
}

export const OcrView = ({
  settings,
  onUpdateSettings,
  onAddHistory,
}: OcrViewProps) => {
  const [ocrText, setOcrText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [capturedImageBase64, setCapturedImageBase64] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Gotowy do pracy');

  const [copiedOcr, setCopiedOcr] = useState(false);
  const [copiedTrans, setCopiedTrans] = useState(false);

  // Screen selection state
  const [captureModalData, setCaptureModalData] = useState<FullScreenCaptureResult | null>(null);
  const [dynamicTranslators, setDynamicTranslators] = useState<DynamicTranslatorInfo[]>([]);

  useEffect(() => {
    api.getDynamicTranslators().then(setDynamicTranslators).catch(console.error);
  }, []);

  // Game Mode HUD state
  const [hudText, setHudText] = useState<string | null>(null);
  const [hudCoords, setHudCoords] = useState<{ x: number; y: number; width: number; height: number }>({
    x: 200,
    y: 200,
    width: 450,
    height: 120,
  });

  // Input source mode
  const [inputMode, setInputMode] = useState<'screen' | 'text' | 'clipboard' | 'voice'>('screen');

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recorderRef = useRef<AudioRecorder | null>(null);
  const webSpeechStopRef = useRef<(() => void) | null>(null);
  const recordingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
      if (recorderRef.current) {
        recorderRef.current.cancel();
      }
      if (webSpeechStopRef.current) {
        webSpeechStopRef.current();
      }
    };
  }, []);

  const startVoiceRecording = async () => {
    setIsRecording(true);
    setAudioVolume(0);
    setRecordingSeconds(0);
    setStatusMessage('Nasłuchiwanie mikrofonu... Mów teraz.');

    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
    }
    recordingTimerRef.current = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);

    const provider = settings.speech?.active_provider || 'GroqWhisper';

    if (provider === 'WebSpeech' && isWebSpeechSupported()) {
      const stop = startWebSpeechRecognition(
        settings.speech?.language || settings.translation.source_language || 'pl-PL',
        (interim) => {
          setStatusMessage(`Rozpoznawanie na żywo: ${interim}`);
        },
        async (final) => {
          setOcrText((prev) => (prev ? `${prev} ${final}` : final));
          if (settings.speech?.auto_translate) {
            await runTranslation(final);
          }
        },
        (err) => {
          setStatusMessage(`Błąd Web Speech: ${err}`);
          stopVoiceRecording();
        }
      );
      webSpeechStopRef.current = stop;
      return;
    }

    try {
      const recorder = new AudioRecorder();
      recorderRef.current = recorder;
      await recorder.start((vol) => setAudioVolume(vol));
    } catch (err: unknown) {
      setIsRecording(false);
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
      setStatusMessage(`Błąd dostępu do mikrofonu: ${err}`);
    }
  };

  const stopVoiceRecording = async () => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    setIsRecording(false);
    setAudioVolume(0);

    if (webSpeechStopRef.current) {
      webSpeechStopRef.current();
      webSpeechStopRef.current = null;
      setStatusMessage('Zakończono dyktowanie Web Speech.');
      return;
    }

    if (!recorderRef.current) return;
    const recorder = recorderRef.current;
    recorderRef.current = null;

    try {
      setIsLoading(true);
      setStatusMessage('Przetwarzanie nagrania i transkrypcja AI (Whisper)...');
      const { base64, durationSec } = await recorder.stop();

      const lang = settings.speech?.language || settings.translation.source_language || 'auto';
      const provider = settings.speech?.active_provider || 'GroqWhisper';

      const transcript = await api.transcribeAudio(base64, 'wav', lang, provider);
      const trimmed = transcript.trim();

      if (!trimmed) {
        setStatusMessage('Nie wykryto mowy w nagraniu.');
        setIsLoading(false);
        return;
      }

      setOcrText((prev) => (prev.trim() ? `${prev.trim()}\n${trimmed}` : trimmed));
      setStatusMessage(`Rozpoznano mowę (${durationSec.toFixed(1)}s): ${trimmed.substring(0, 35)}...`);

      if (settings.speech?.auto_translate) {
        await runTranslation(trimmed);
      }
    } catch (err: unknown) {
      setStatusMessage(`Błąd transkrypcji mowy: ${err}`);
    } finally {
      setIsLoading(false);
    }
  };

  const toggleVoiceRecording = () => {
    if (isRecording) {
      stopVoiceRecording();
    } else {
      startVoiceRecording();
    }
  };

  const handleStart = async () => {
    if (inputMode === 'voice') {
      toggleVoiceRecording();
      return;
    }

    setIsLoading(true);

    try {
      if (inputMode === 'text') {
        setStatusMessage('Tłumaczenie z pola tekstowego...');
        await runTranslation(ocrText);
        setIsLoading(false);
        return;
      }

      if (inputMode === 'clipboard') {
        setStatusMessage('Pobieranie ze schowka...');
        try {
          const clipText = await navigator.clipboard.readText();
          setOcrText(clipText);
          await runTranslation(clipText);
        } catch {
          setStatusMessage('Nie udało się odczytać schowka');
        }
        setIsLoading(false);
        return;
      }

      // Screen mode: check if Saved last area
      if (settings.ocr.last_ocr_area_mode === 'saved') {
        setStatusMessage('Przechwytywanie zapisanego obszaru...');
        const res = await api.ocrLastSavedArea(settings.translation.source_language);
        handleOcrResult(res.recognized_text, res.image_base64);
        setIsLoading(false);
        return;
      }

      // Otherwise, capture full screen and show selection modal
      setStatusMessage('Wybierz obszar na ekranie...');
      const fullScreen = await api.captureFullScreen();
      setCaptureModalData(fullScreen);
      setIsLoading(false);
    } catch (err: unknown) {
      setStatusMessage(`Błąd: ${err}`);
      setIsLoading(false);
    }
  };

  const handleRegionSelected = async (x1: number, y1: number, x2: number, y2: number) => {
    setCaptureModalData(null);
    setIsLoading(true);
    setStatusMessage('Rozpoznawanie tekstu (OCR)...');

    setHudCoords({
      x: Math.min(x1, x2),
      y: Math.min(y1, y2) - 100 > 20 ? Math.min(y1, y2) - 100 : Math.max(y1, y2) + 20,
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1),
    });

    try {
      const res = await api.captureAndOcr(x1, y1, x2, y2, settings.translation.source_language);
      await handleOcrResult(res.recognized_text, res.image_base64);
    } catch (err: unknown) {
      setStatusMessage(`Błąd OCR: ${err}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleOcrResult = async (recognized: string, imgBase64?: string) => {
    setOcrText(recognized);
    if (imgBase64) {
      setCapturedImageBase64(imgBase64);
    }

    if (settings.translation.results_to_clipboard) {
      navigator.clipboard.writeText(recognized);
    }

    if (settings.translation.active_provider !== 'Disabled') {
      setStatusMessage('Tłumaczenie tekstu...');
      await runTranslation(recognized);
    } else {
      setStatusMessage('OCR zakończony sukcesem');
      if (settings.translation.game_mode) {
        setHudText(recognized);
      }
    }
  };

  const runTranslation = async (text: string) => {
    if (!text || !text.trim()) {
      setStatusMessage('Brak tekstu do przetłumaczenia');
      return;
    }

    setIsLoading(true);
    try {
      const trans = await api.translateText(
        text,
        settings.translation.source_language,
        settings.translation.target_language
      );
      setTranslatedText(trans);
      setStatusMessage('Tłumaczenie gotowe');

      if (settings.translation.results_to_clipboard) {
        navigator.clipboard.writeText(trans);
      }

      if (settings.translation.game_mode) {
        setHudText(trans);
      }

      onAddHistory({
        type: 'ocr',
        source_text: text,
        translated_text: trans,
        provider: `${settings.translation.active_provider}`,
        source_lang: settings.translation.source_language,
        target_lang: settings.translation.target_language,
      });
    } catch (err: unknown) {
      setStatusMessage(`Błąd tłumaczenia: ${err}`);
    } finally {
      setIsLoading(false);
    }
  };

  const swapLanguages = () => {
    const from = settings.translation.source_language;
    const to = settings.translation.target_language;
    onUpdateSettings({
      ...settings,
      translation: {
        ...settings.translation,
        source_language: to,
        target_language: from,
      },
    });
  };

  const copyToClipboard = (text: string, isOcr: boolean) => {
    navigator.clipboard.writeText(text);
    if (isOcr) {
      setCopiedOcr(true);
      setTimeout(() => setCopiedOcr(false), 2000);
    } else {
      setCopiedTrans(true);
      setTimeout(() => setCopiedTrans(false), 2000);
    }
  };

  const speakText = (text: string) => {
    if ('speechSynthesis' in window && text) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      window.speechSynthesis.speak(utterance);
    }
  };

  const updateOcrEngine = (engine: keyof typeof settings.ocr, value: boolean) => {
    onUpdateSettings({
      ...settings,
      ocr: {
        ...settings.ocr,
        [engine]: value,
      },
    });
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto p-5 gap-5">
      {/* Interactive Selection Canvas Modal */}
      {captureModalData && (
        <ScreenSelectorModal
          captureData={captureModalData}
          onSelect={handleRegionSelected}
          onCancel={() => setCaptureModalData(null)}
        />
      )}

      {/* Floating Game HUD Overlay */}
      {hudText && (
        <GameHudOverlay
          text={hudText}
          initialX={hudCoords.x}
          initialY={hudCoords.y}
          width={hudCoords.width}
          height={hudCoords.height}
          onClose={() => setHudText(null)}
        />
      )}

      {/* Top 3 Cards in Agent Monitor Grid */}
      <div className="settings-cards-grid">
        {/* Card 1: OCR Engines */}
        <div className="settings-card">
          <div className="settings-card-header">
            <div className="settings-card-title">
              <Layers size={17} color="var(--accent)" />
              <h3>Silniki OCR</h3>
            </div>
            <span className="settings-badge active">Współbieżne</span>
          </div>

          <div className="settings-card-body">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="checkbox-tile compact">
                <input
                  type="checkbox"
                  checked={settings.ocr.windows_local}
                  onChange={(e) => updateOcrEngine('windows_local', e.target.checked)}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title">Windows OCR</span>
                  <span className="tile-desc">Natywny WinRT offline</span>
                </div>
              </label>

              <label className="checkbox-tile compact">
                <input
                  type="checkbox"
                  checked={settings.ocr.google_free}
                  onChange={(e) => updateOcrEngine('google_free', e.target.checked)}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title">Google Free</span>
                  <span className="tile-desc">Szybki endpoint API</span>
                </div>
              </label>

              <label className="checkbox-tile compact">
                <input
                  type="checkbox"
                  checked={settings.ocr.tesseract}
                  onChange={(e) => updateOcrEngine('tesseract', e.target.checked)}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title">Tesseract</span>
                  <span className="tile-desc">Lokalny binarny silnik</span>
                </div>
              </label>

              <label className="checkbox-tile compact">
                <input
                  type="checkbox"
                  checked={settings.ocr.rapid_ocr}
                  onChange={(e) => updateOcrEngine('rapid_ocr', e.target.checked)}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title">RapidOCR</span>
                  <span className="tile-desc">ONNX Runtime</span>
                </div>
              </label>

              <label className="checkbox-tile compact">
                <input
                  type="checkbox"
                  checked={settings.ocr.baidu}
                  onChange={(e) => updateOcrEngine('baidu', e.target.checked)}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title">Baidu AIP</span>
                  <span className="tile-desc">REST API Chiny</span>
                </div>
              </label>

              <label className="checkbox-tile compact">
                <input
                  type="checkbox"
                  checked={settings.ocr.capture2text}
                  onChange={(e) => updateOcrEngine('capture2text', e.target.checked)}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title">Capture2Text</span>
                  <span className="tile-desc">Narzędzie zewnętrzne</span>
                </div>
              </label>
            </div>

            {/* Last OCR Area Mode Selection */}
            <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Crop size={14} color="var(--fg-dim)" />
                <span className="text-xs font-semibold text-[var(--fg-heading)]">Obszar OCR:</span>
              </div>
              <div className="flex gap-1">
                {(['off', 'on', 'saved'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        ocr: { ...settings.ocr, last_ocr_area_mode: mode },
                      })
                    }
                    className={`filter-chip ${settings.ocr.last_ocr_area_mode === mode ? 'active' : ''}`}
                    style={{ padding: '3px 10px', fontSize: '11.5px' }}
                  >
                    {mode === 'off' && 'Wyłączony'}
                    {mode === 'on' && 'Zapisz nowy'}
                    {mode === 'saved' && 'Użyj zapisany'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Input Mode & HUD Presentation */}
        <div className="settings-card">
          <div className="settings-card-header">
            <div className="settings-card-title">
              <Monitor size={17} color="var(--accent)" />
              <h3>Źródło i Prezentacja</h3>
            </div>
            <span className="settings-badge">Konfiguracja</span>
          </div>

          <div className="settings-card-body">
            {/* Input Mode Radios */}
            <div className="flex flex-col gap-2">
              <label className="checkbox-tile" onClick={() => setInputMode('screen')}>
                <input
                  type="radio"
                  name="input_mode"
                  checked={inputMode === 'screen'}
                  onChange={() => setInputMode('screen')}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title flex items-center gap-1.5">
                    <Monitor size={14} /> Przechwytywanie z ekranu (ROI)
                  </span>
                  <span className="tile-desc">Zaznacz celownikiem lub użyj zapisanego obszaru</span>
                </div>
              </label>

              <label className="checkbox-tile" onClick={() => setInputMode('text')}>
                <input
                  type="radio"
                  name="input_mode"
                  checked={inputMode === 'text'}
                  onChange={() => setInputMode('text')}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title flex items-center gap-1.5">
                    <Radio size={14} /> Tylko z pola tekstowego
                  </span>
                  <span className="tile-desc">Przetłumacz wpisany lub wklejony tekst bez robienia zrzutu</span>
                </div>
              </label>

              <label className="checkbox-tile" onClick={() => setInputMode('clipboard')}>
                <input
                  type="radio"
                  name="input_mode"
                  checked={inputMode === 'clipboard'}
                  onChange={() => setInputMode('clipboard')}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title flex items-center gap-1.5">
                    <Clipboard size={14} /> Tylko ze schowka systemowego
                  </span>
                  <span className="tile-desc">Pobierz aktualny tekst schowka Windows i przetłumacz</span>
                </div>
              </label>

              <label className="checkbox-tile" onClick={() => setInputMode('voice')}>
                <input
                  type="radio"
                  name="input_mode"
                  checked={inputMode === 'voice'}
                  onChange={() => setInputMode('voice')}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title flex items-center gap-1.5">
                    <Mic size={14} color={isRecording ? '#ef4444' : 'currentColor'} /> Dyktowanie z mikrofonu (Speech-to-Text)
                  </span>
                  <span className="tile-desc">
                    {isRecording
                      ? `Nagrywanie w toku... (${recordingSeconds}s)`
                      : 'Mów do mikrofonu, transkrybuj przez AI Whisper i tłumacz na żywo'}
                  </span>
                </div>
              </label>
            </div>

            {/* Presentation toggles */}
            <div className="pt-3 border-t border-[var(--border)] flex flex-col gap-2">
              <label className="switch-control justify-between">
                <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                  <Clipboard size={13} color="var(--fg-dim)" /> Wyniki do schowka:
                </span>
                <input
                  type="checkbox"
                  className="switch-input"
                  checked={settings.translation.results_to_clipboard}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        results_to_clipboard: e.target.checked,
                      },
                    })
                  }
                />
                <span className="switch-track" />
              </label>

              <label className="switch-control justify-between">
                <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                  <Gamepad2 size={13} color="var(--accent)" /> Game Mode HUD (obrys nad grami):
                </span>
                <input
                  type="checkbox"
                  className="switch-input"
                  checked={settings.translation.game_mode}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        game_mode: e.target.checked,
                      },
                    })
                  }
                />
                <span className="switch-track" />
              </label>
            </div>
          </div>
        </div>

        {/* Card 3: Translation Provider & Language Selection */}
        <div className="settings-card">
          <div className="settings-card-header">
            <div className="settings-card-title">
              <Sparkles size={17} color="var(--accent)" />
              <h3>Dostawca & Języki</h3>
            </div>
            <span className="settings-badge active">{settings.translation.active_provider}</span>
          </div>

          <div className="settings-card-body justify-between">
            <div className="flex flex-col gap-3">
              <div className="form-group">
                <label className="form-label">Dostawca tłumaczeń:</label>
                <select
                  value={settings.translation.active_provider}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        active_provider: e.target.value,
                      },
                    })
                  }
                  className="sort-select w-full"
                >
                  <optgroup label="Wbudowane silniki">
                    <option value="GoogleFree">Google Translate (Free / Ultra Fast)</option>
                    <option value="DeepL">DeepL API (Free / Pro)</option>
                    <option value="CustomLLM">Custom LLM / OpenAI / Ollama</option>
                    <option value="Grok">Grok API / Selenium</option>
                    <option value="Multi">Multi-Translators Pool</option>
                    <option value="Disabled">Wyłączone (Tylko OCR)</option>
                  </optgroup>
                  {dynamicTranslators.length > 0 && (
                    <optgroup label="Dynamiczne Wtyczki JS (QuickJS)">
                      {dynamicTranslators.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} (v{t.version})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>

              {/* Language Pair Selectors */}
              <div className="flex items-center gap-2">
                <div className="flex-1 form-group">
                  <label className="form-label text-[11px]">Z języka:</label>
                  <input
                    type="text"
                    value={settings.translation.source_language}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        translation: {
                          ...settings.translation,
                          source_language: e.target.value,
                        },
                      })
                    }
                    className="form-input text-xs"
                    placeholder="auto"
                  />
                </div>

                <button
                  type="button"
                  onClick={swapLanguages}
                  className="btn-secondary self-end"
                  style={{ padding: '8px 10px', height: '34px' }}
                  title="Zamień języki miejscami"
                >
                  <ArrowRightLeft size={14} />
                </button>

                <div className="flex-1 form-group">
                  <label className="form-label text-[11px]">Na język:</label>
                  <input
                    type="text"
                    value={settings.translation.target_language}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        translation: {
                          ...settings.translation,
                          target_language: e.target.value,
                        },
                      })
                    }
                    className="form-input text-xs"
                    placeholder="Polish"
                  />
                </div>
              </div>
            </div>

            {/* Primary Action Button (Claude / Agent Monitor styled) */}
            <div className="pt-3 border-t border-[var(--border)]">
              {inputMode === 'voice' ? (
                <button
                  type="button"
                  onClick={toggleVoiceRecording}
                  disabled={isLoading}
                  className={`w-full py-2.5 text-sm font-bold shadow-md rounded-lg flex items-center justify-center gap-2 transition-all ${
                    isRecording
                      ? 'bg-red-600 hover:bg-red-700 text-white animate-pulse'
                      : 'btn-primary'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <MicOff size={16} />
                      <span>ZAKOŃCZ NAGRYWANIE ({recordingSeconds}s)</span>
                    </>
                  ) : (
                    <>
                      <Mic size={16} />
                      <span>ROZPOCZNIJ DYKTOWANIE (MIKROFON)</span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStart}
                  disabled={isLoading}
                  className="btn-primary w-full py-2.5 text-sm font-bold shadow-md"
                >
                  {isLoading ? (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Play size={16} fill="currentColor" />
                  )}
                  <span>URUCHOM ROZPOZNAWANIE (START)</span>
                  <span className="text-[11px] bg-black/20 px-2 py-0.5 rounded ml-1 font-mono">
                    {settings.ui.global_hotkey || 'Ctrl+Alt+X'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Status Bar */}
      <div className="flex items-center justify-between text-xs text-[var(--fg-dim)] px-1">
        <span className="flex items-center gap-2">
          <span className={`dot-indicator ${isRecording ? 'bg-red-500 animate-ping' : 'dot-working'}`} />
          <span>Status:</span>
          <span className="text-[var(--fg-heading)] font-medium">{statusMessage}</span>
        </span>
        <div className="flex items-center gap-3">
          {isRecording && (
            <div className="flex items-center gap-2 px-2.5 py-0.5 bg-red-500/10 border border-red-500/30 rounded-md text-red-400">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
              <span className="font-mono text-xs font-semibold">Mikrofon: {recordingSeconds}s</span>
              <div className="w-20 h-2 bg-black/40 rounded-full overflow-hidden">
                <div
                  className="h-full bg-red-500 transition-all duration-75"
                  style={{ width: `${Math.max(4, audioVolume)}%` }}
                />
              </div>
            </div>
          )}
          {capturedImageBase64 && (
            <span className="text-[var(--c-new)] flex items-center gap-1 font-medium">
              <Check size={14} /> Zrzut ekranu załadowany
            </span>
          )}
        </div>
      </div>

      {/* Main Dual Text Editors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 flex-1 min-h-[360px]">
        {/* Left Card: OCR Text */}
        <div className="settings-card flex flex-col">
          <div className="settings-card-header">
            <div className="settings-card-title">
              <Layers size={15} color="var(--accent)" />
              <h3 className="text-sm">Rozpoznany Tekst (OCR & Mowa)</h3>
              <span className="text-xs text-[var(--fg-dim)]">({ocrText.length} znaków)</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleVoiceRecording}
                className={`icon-btn ${isRecording ? 'text-red-500 bg-red-500/15 border border-red-500/40 animate-pulse' : ''}`}
                style={{ width: '28px', height: '28px' }}
                title={isRecording ? 'Zatrzymaj nagrywanie mowy' : 'Dyktuj z mikrofonu (Speech-to-Text)'}
              >
                {isRecording ? <MicOff size={13} color="#ef4444" /> : <Mic size={13} />}
              </button>
              <button
                type="button"
                onClick={() => speakText(ocrText)}
                className="icon-btn"
                style={{ width: '28px', height: '28px' }}
                title="Czytaj na głos (TTS)"
              >
                <Volume2 size={13} />
              </button>
              <button
                type="button"
                onClick={() => copyToClipboard(ocrText, true)}
                className="icon-btn"
                style={{ width: '28px', height: '28px' }}
                title="Kopiuj do schowka"
              >
                {copiedOcr ? <Check size={13} color="var(--c-new)" /> : <Copy size={13} />}
              </button>
              <button
                type="button"
                onClick={() => setOcrText('')}
                className="icon-btn"
                style={{ width: '28px', height: '28px' }}
                title="Wyczyść tekst"
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>

          <div className="p-3 flex-1 flex flex-col min-h-0">
            <textarea
              value={ocrText}
              onChange={(e) => setOcrText(e.target.value)}
              placeholder="Rozpoznany tekst z ekranu pojawi się tutaj. Możesz również wpisać lub wkleić tekst ręcznie..."
              className="w-full flex-1 bg-transparent resize-none border-none outline-none font-mono text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)] leading-relaxed"
            />
          </div>

          <div className="modal-footer justify-between" style={{ padding: '8px 14px' }}>
            <span className="text-xs text-[var(--fg-dim)]">Wpisz tekst lub wykonaj zrzut</span>
            <button
              type="button"
              onClick={() => runTranslation(ocrText)}
              disabled={!ocrText.trim() || isLoading}
              className="btn-secondary"
              style={{ padding: '5px 12px', fontSize: '12px' }}
            >
              Przetłumacz ten tekst
            </button>
          </div>
        </div>

        {/* Right Card: Translated Text */}
        <div className="settings-card flex flex-col">
          <div className="settings-card-header">
            <div className="settings-card-title">
              <Sparkles size={15} color="var(--accent)" />
              <h3 className="text-sm">Przetłumaczony Tekst</h3>
              <span className="text-xs text-[var(--fg-dim)]">({translatedText.length} znaków)</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => speakText(translatedText)}
                className="icon-btn"
                style={{ width: '28px', height: '28px' }}
                title="Czytaj na głos (TTS)"
              >
                <Volume2 size={13} />
              </button>
              <button
                type="button"
                onClick={() => copyToClipboard(translatedText, false)}
                className="icon-btn"
                style={{ width: '28px', height: '28px' }}
                title="Kopiuj do schowka"
              >
                {copiedTrans ? <Check size={13} color="var(--c-new)" /> : <Copy size={13} />}
              </button>
              <button
                type="button"
                onClick={() => setTranslatedText('')}
                className="icon-btn"
                style={{ width: '28px', height: '28px' }}
                title="Wyczyść tłumaczenie"
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>

          <div className="p-3 flex-1 flex flex-col min-h-0">
            <textarea
              value={translatedText}
              onChange={(e) => setTranslatedText(e.target.value)}
              placeholder="Tłumaczenie pojawi się tutaj natychmiast po wykonaniu operacji..."
              className="w-full flex-1 bg-transparent resize-none border-none outline-none font-mono text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)] leading-relaxed"
            />
          </div>

          <div className="modal-footer justify-between" style={{ padding: '8px 14px' }}>
            <span className="text-xs text-[var(--fg-dim)]">
              Dostawca: <strong className="text-[var(--fg-heading)]">{settings.translation.active_provider}</strong>
            </span>
            <span className="text-xs text-[var(--fg-dim)]">
              {settings.translation.source_language} &rarr; {settings.translation.target_language}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
