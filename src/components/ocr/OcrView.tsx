import { useState } from 'react';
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
} from 'lucide-react';
import type { AppSettings, FullScreenCaptureResult } from '../../types';
import { api } from '../../api/tauri';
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

  // Game Mode HUD state
  const [hudText, setHudText] = useState<string | null>(null);
  const [hudCoords, setHudCoords] = useState<{ x: number; y: number; width: number; height: number }>({
    x: 200,
    y: 200,
    width: 450,
    height: 120,
  });

  // Input source mode
  const [inputMode, setInputMode] = useState<'screen' | 'text' | 'clipboard'>('screen');

  const handleStart = async () => {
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
        } catch (e) {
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
    } catch (err: any) {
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
    } catch (err: any) {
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

  const runTranslation = async (textToTranslate: string) => {
    if (!textToTranslate.trim()) {
      setStatusMessage('Pusty tekst do przetłumaczenia');
      return;
    }

    try {
      const translated = await api.translateText(
        textToTranslate,
        settings.translation.source_language,
        settings.translation.target_language,
        settings.translation.active_provider
      );

      setTranslatedText(translated);
      setStatusMessage('Tłumaczenie gotowe');

      if (settings.translation.results_to_clipboard) {
        navigator.clipboard.writeText(translated);
      }

      if (settings.translation.game_mode) {
        setHudText(translated);
      }

      onAddHistory({
        type: 'ocr',
        source_text: textToTranslate,
        translated_text: translated,
        provider: settings.translation.active_provider,
        source_lang: settings.translation.source_language,
        target_lang: settings.translation.target_language,
      });
    } catch (err: any) {
      setTranslatedText(`Błąd tłumaczenia: ${err}`);
      setStatusMessage(`Błąd tłumaczenia: ${err}`);
    }
  };

  const swapLanguages = () => {
    const from = settings.translation.source_language;
    const to = settings.translation.target_language;
    if (from === 'auto') return;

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

      {/* Top Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Section 1: OCR Engines */}
        <div className="bg-slate-800/80 backdrop-blur rounded-xl p-4 border border-slate-700 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-100 flex items-center gap-2">
                <Layers className="w-4 h-4 text-orange-400" />
                Silniki OCR
              </h3>
              <span className="text-xs text-slate-400">Równoległe lub pojedyncze</span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-sm">
              <label className="flex items-center gap-2 text-slate-200 cursor-pointer hover:text-white">
                <input
                  type="checkbox"
                  checked={settings.ocr.windows_local}
                  onChange={(e) => updateOcrEngine('windows_local', e.target.checked)}
                  className="rounded bg-slate-900 border-slate-600 text-orange-500 focus:ring-0"
                />
                Windows Local
              </label>

              <label className="flex items-center gap-2 text-slate-200 cursor-pointer hover:text-white">
                <input
                  type="checkbox"
                  checked={settings.ocr.google_free}
                  onChange={(e) => updateOcrEngine('google_free', e.target.checked)}
                  className="rounded bg-slate-900 border-slate-600 text-orange-500 focus:ring-0"
                />
                Google Free
              </label>

              <label className="flex items-center gap-2 text-slate-200 cursor-pointer hover:text-white">
                <input
                  type="checkbox"
                  checked={settings.ocr.tesseract}
                  onChange={(e) => updateOcrEngine('tesseract', e.target.checked)}
                  className="rounded bg-slate-900 border-slate-600 text-orange-500 focus:ring-0"
                />
                Tesseract
              </label>

              <label className="flex items-center gap-2 text-slate-200 cursor-pointer hover:text-white">
                <input
                  type="checkbox"
                  checked={settings.ocr.rapid_ocr}
                  onChange={(e) => updateOcrEngine('rapid_ocr', e.target.checked)}
                  className="rounded bg-slate-900 border-slate-600 text-orange-500 focus:ring-0"
                />
                RapidOCR
              </label>

              <label className="flex items-center gap-2 text-slate-200 cursor-pointer hover:text-white">
                <input
                  type="checkbox"
                  checked={settings.ocr.baidu}
                  onChange={(e) => updateOcrEngine('baidu', e.target.checked)}
                  className="rounded bg-slate-900 border-slate-600 text-orange-500 focus:ring-0"
                />
                Baidu AIP
              </label>

              <label className="flex items-center gap-2 text-slate-200 cursor-pointer hover:text-white">
                <input
                  type="checkbox"
                  checked={settings.ocr.capture2text}
                  onChange={(e) => updateOcrEngine('capture2text', e.target.checked)}
                  className="rounded bg-slate-900 border-slate-600 text-orange-500 focus:ring-0"
                />
                Capture2Text
              </label>

              <label className="flex items-center gap-2 text-slate-200 cursor-pointer hover:text-white">
                <input
                  type="checkbox"
                  checked={settings.ocr.google_api}
                  onChange={(e) => updateOcrEngine('google_api', e.target.checked)}
                  className="rounded bg-slate-900 border-slate-600 text-orange-500 focus:ring-0"
                />
                Google Vision API
              </label>
            </div>
          </div>

          {/* Last Area Segmented Button */}
          <div className="mt-4 pt-3 border-t border-slate-700/60">
            <div className="flex items-center justify-between text-xs mb-1.5 text-slate-300">
              <span>Obszar OCR:</span>
              <span className="font-mono text-orange-400">
                {settings.ocr.last_ocr_area_mode === 'saved'
                  ? `Zapisano [${settings.ocr.last_ocr_x},${settings.ocr.last_ocr_y} - ${settings.ocr.last_ocr_x2},${settings.ocr.last_ocr_y2}]`
                  : settings.ocr.last_ocr_area_mode.toUpperCase()}
              </span>
            </div>
            <div className="grid grid-cols-3 bg-slate-900 rounded-lg p-1 text-xs font-medium">
              <button
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    ocr: { ...settings.ocr, last_ocr_area_mode: 'off' },
                  })
                }
                className={`py-1 rounded text-center transition ${
                  settings.ocr.last_ocr_area_mode === 'off'
                    ? 'bg-slate-700 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Off
              </button>
              <button
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    ocr: { ...settings.ocr, last_ocr_area_mode: 'on' },
                  })
                }
                className={`py-1 rounded text-center transition ${
                  settings.ocr.last_ocr_area_mode === 'on'
                    ? 'bg-orange-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                On (Zapisz)
              </button>
              <button
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    ocr: { ...settings.ocr, last_ocr_area_mode: 'saved' },
                  })
                }
                className={`py-1 rounded text-center transition ${
                  settings.ocr.last_ocr_area_mode === 'saved'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Saved
              </button>
            </div>
          </div>
        </div>

        {/* Section 2: Input & Output Options */}
        <div className="bg-slate-800/80 backdrop-blur rounded-xl p-4 border border-slate-700 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="font-semibold text-slate-100 flex items-center gap-2 mb-3">
              <Monitor className="w-4 h-4 text-blue-400" />
              Źródło i Prezentacja
            </h3>

            {/* Input mode selector */}
            <div className="space-y-2 mb-4 text-sm">
              <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                <input
                  type="radio"
                  name="input_mode"
                  checked={inputMode === 'screen'}
                  onChange={() => setInputMode('screen')}
                  className="text-blue-500 focus:ring-0"
                />
                Zrzut fragmentu ekranu
              </label>
              <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                <input
                  type="radio"
                  name="input_mode"
                  checked={inputMode === 'text'}
                  onChange={() => setInputMode('text')}
                  className="text-blue-500 focus:ring-0"
                />
                Tylko z pola tekstowego poniżej
              </label>
              <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                <input
                  type="radio"
                  name="input_mode"
                  checked={inputMode === 'clipboard'}
                  onChange={() => setInputMode('clipboard')}
                  className="text-blue-500 focus:ring-0"
                />
                Tylko ze schowka systemowego
              </label>
            </div>
          </div>

          {/* Output toggles */}
          <div className="pt-3 border-t border-slate-700/60 space-y-2 text-sm">
            <label className="flex items-center justify-between text-slate-200 cursor-pointer">
              <span className="flex items-center gap-2">
                <Clipboard className="w-3.5 h-3.5 text-slate-400" />
                Kopiuj wynik do schowka
              </span>
              <input
                type="checkbox"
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
                className="rounded bg-slate-900 border-slate-600 text-blue-500 focus:ring-0"
              />
            </label>

            <label className="flex items-center justify-between text-slate-200 cursor-pointer">
              <span className="flex items-center gap-2">
                <Gamepad2 className="w-3.5 h-3.5 text-orange-400" />
                Game Mode HUD (Obrys na ekranie)
              </span>
              <input
                type="checkbox"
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
                className="rounded bg-slate-900 border-slate-600 text-orange-500 focus:ring-0"
              />
            </label>
          </div>
        </div>

        {/* Section 3: Translation Provider & Languages */}
        <div className="bg-slate-800/80 backdrop-blur rounded-xl p-4 border border-slate-700 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-100 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-400" />
                Tłumaczenie
              </h3>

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
                className="bg-slate-900 border border-slate-700 text-xs rounded-lg px-2.5 py-1 text-slate-200 focus:outline-none"
              >
                <option value="GoogleFree">Google Free</option>
                <option value="DeepL">DeepL</option>
                <option value="OpenAI">OpenAI / Custom LLM</option>
                <option value="Grok">Grok</option>
                <option value="Multi">Multi-Translators</option>
                <option value="Disabled">Wyłączone (Tylko OCR)</option>
              </select>
            </div>

            {/* Languages Bar */}
            <div className="flex items-center gap-2 mt-4">
              <div className="flex-1">
                <label className="block text-xs text-slate-400 mb-1">Z języka:</label>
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
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
                  placeholder="auto"
                />
              </div>

              <button
                onClick={swapLanguages}
                className="self-end mb-1 p-2 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-lg transition"
                title="Zamień języki miejscami"
              >
                <ArrowRightLeft className="w-4 h-4" />
              </button>

              <div className="flex-1">
                <label className="block text-xs text-slate-400 mb-1">Na język:</label>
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
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
                  placeholder="Polish"
                />
              </div>
            </div>
          </div>

          {/* Primary Action Button */}
          <div className="mt-4 pt-3 border-t border-slate-700/60">
            <button
              onClick={handleStart}
              disabled={isLoading}
              className="w-full py-3 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-bold rounded-xl shadow-lg shadow-orange-500/20 flex items-center justify-center gap-2 transition disabled:opacity-50"
            >
              {isLoading ? (
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <Play className="w-5 h-5 fill-current" />
              )}
              <span>START OCR</span>
              <span className="text-xs bg-black/20 px-2 py-0.5 rounded-full ml-1">
                {settings.ui.global_hotkey || 'Ctrl+Alt+X'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Status Bar */}
      <div className="flex items-center justify-between text-xs text-slate-400 px-2">
        <span>Status: <span className="text-slate-200 font-medium">{statusMessage}</span></span>
        {capturedImageBase64 && (
          <span className="text-emerald-400 flex items-center gap-1">
            <Check className="w-3.5 h-3.5" />
            Zrzut załadowany
          </span>
        )}
      </div>

      {/* Main Dual Editor Area */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 flex-1 min-h-[350px]">
        {/* Left: OCR Text */}
        <div className="bg-slate-800/90 rounded-xl p-4 border border-slate-700 flex flex-col justify-between shadow-sm">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-700/60">
            <div className="flex items-center gap-2">
              <h4 className="font-semibold text-slate-200 text-sm">Rozpoznany Tekst (OCR)</h4>
              <span className="text-xs text-slate-500">({ocrText.length} znaków)</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => speakText(ocrText)}
                className="p-1.5 hover:bg-slate-700 text-slate-400 hover:text-slate-200 rounded transition"
                title="Czytaj na głos"
              >
                <Volume2 className="w-4 h-4" />
              </button>
              <button
                onClick={() => copyToClipboard(ocrText, true)}
                className="p-1.5 hover:bg-slate-700 text-slate-400 hover:text-slate-200 rounded transition"
                title="Kopiuj do schowka"
              >
                {copiedOcr ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
              <button
                onClick={() => setOcrText('')}
                className="p-1.5 hover:bg-slate-700 text-slate-400 hover:text-red-400 rounded transition"
                title="Wyczyść"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          <textarea
            value={ocrText}
            onChange={(e) => setOcrText(e.target.value)}
            placeholder="Rozpoznany tekst pojawi się tutaj, lub wpisz/wklej tekst ręcznie..."
            className="w-full flex-1 bg-transparent resize-none focus:outline-none font-mono text-sm text-slate-100 placeholder:text-slate-600 leading-relaxed"
          />

          <div className="pt-2 border-t border-slate-700/60 flex items-center justify-between">
            <button
              onClick={() => runTranslation(ocrText)}
              disabled={!ocrText.trim() || isLoading}
              className="px-3 py-1 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg text-xs font-medium transition"
            >
              Przetłumacz ten tekst
            </button>
          </div>
        </div>

        {/* Right: Translated Text */}
        <div className="bg-slate-800/90 rounded-xl p-4 border border-slate-700 flex flex-col justify-between shadow-sm">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-700/60">
            <div className="flex items-center gap-2">
              <h4 className="font-semibold text-slate-200 text-sm">Przetłumaczony Tekst</h4>
              <span className="text-xs text-slate-500">({translatedText.length} znaków)</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => speakText(translatedText)}
                className="p-1.5 hover:bg-slate-700 text-slate-400 hover:text-slate-200 rounded transition"
                title="Czytaj na głos"
              >
                <Volume2 className="w-4 h-4" />
              </button>
              <button
                onClick={() => copyToClipboard(translatedText, false)}
                className="p-1.5 hover:bg-slate-700 text-slate-400 hover:text-slate-200 rounded transition"
                title="Kopiuj do schowka"
              >
                {copiedTrans ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
              <button
                onClick={() => setTranslatedText('')}
                className="p-1.5 hover:bg-slate-700 text-slate-400 hover:text-red-400 rounded transition"
                title="Wyczyść"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          <textarea
            value={translatedText}
            onChange={(e) => setTranslatedText(e.target.value)}
            placeholder="Tłumaczenie pojawi się tutaj..."
            className="w-full flex-1 bg-transparent resize-none focus:outline-none font-mono text-sm text-slate-100 placeholder:text-slate-600 leading-relaxed"
          />

          <div className="pt-2 border-t border-slate-700/60 flex items-center justify-end text-xs text-slate-500">
            Dostawca: {settings.translation.active_provider}
          </div>
        </div>
      </div>
    </div>
  );
};
