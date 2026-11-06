import { useState, useRef, useEffect, useMemo } from 'react';
import { listen } from '@tauri-apps/api/event';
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
  ShieldCheck,
} from 'lucide-react';
import type {
  AppSettings,
  ClipboardCapturedPayload,
  DynamicOcrInfo,
  DynamicTranslatorInfo,
  FullScreenCaptureResult,
  MultiOcrResult,
  MultiTranslationResult,
  ScreenBounds,
} from '../../types';
import { api } from '../../api/tauri';
import { AudioRecorder, isWebSpeechSupported, startWebSpeechRecognition } from '../../utils/audioRecorder';
import { LanguageSelect } from '../common/LanguageSelect';
import { SearchableSelect, type SearchableSelectGroup } from '../common/SearchableSelect';
import { EngineIcon } from '../common/EngineIcons';
import { getLanguageDisplayName } from '../../utils/languages';
import { getOcrDisplayName, getOcrMeta, getTranslatorMeta, groupTranslators } from '../../utils/engineCategories';
import { ScreenSelectorModal } from './ScreenSelectorModal';

interface OcrViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onAddHistory: (item: OcrItemHistory) => void;
  onStatusChange?: (status: string) => void;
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
  onStatusChange,
}: OcrViewProps) => {
  const [ocrText, setOcrText] = useState('');
  const [translatedText, setTranslatedText] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Gotowy do pracy');

  useEffect(() => {
    onStatusChange?.(statusMessage || 'Gotowy do pracy');
  }, [statusMessage, onStatusChange]);

  const [copiedOcr, setCopiedOcr] = useState(false);
  const [copiedTrans, setCopiedTrans] = useState(false);
  const [copiedMultiProvider, setCopiedMultiProvider] = useState<string | null>(null);

  // Multi-Engine comparison mode
  const [isMultiEngine, setIsMultiEngine] = useState(false);
  const [selectedMultiProviders, setSelectedMultiProviders] = useState<string[]>([
    'GoogleFree',
    'DeepL',
    'dynamic:bing',
  ]);
  const [multiResults, setMultiResults] = useState<MultiTranslationResult[]>([]);

  // Multi-Engine OCR comparison mode
  const [isMultiOcr, setIsMultiOcr] = useState(settings.ocr.is_multi_engine ?? false);
  const [selectedMultiOcrEngines, setSelectedMultiOcrEngines] = useState<string[]>(
    settings.ocr.selected_multi_engines && settings.ocr.selected_multi_engines.length > 0
      ? settings.ocr.selected_multi_engines
      : ['windows_ocr', 'google_free', 'rapid_ocr']
  );
  const [multiOcrResults, setMultiOcrResults] = useState<MultiOcrResult[]>([]);
  const [copiedMultiOcrEngine, setCopiedMultiOcrEngine] = useState<string | null>(null);
  const [lastCapturedImage, setLastCapturedImage] = useState<string | null>(null);

  const activeSingleOcrEngine = settings.ocr.active_engine || 'windows_ocr';

  const toggleMultiOcrEngine = (id: string) => {
    setSelectedMultiOcrEngines((prev) => {
      const updated = prev.includes(id)
        ? prev.length <= 1
          ? prev
          : prev.filter((p) => p !== id)
        : prev.length >= 6
        ? prev
        : [...prev, id];

      onUpdateSettings({
        ...settings,
        ocr: {
          ...settings.ocr,
          selected_multi_engines: updated,
          windows_local: updated.includes('windows_ocr'),
          google_free: updated.includes('google_free'),
          tesseract: updated.includes('tesseract'),
          rapid_ocr: updated.includes('rapid_ocr'),
          baidu: updated.includes('baidu'),
          capture2text: updated.includes('capture2text'),
        },
      });
      return updated;
    });
  };

  const handleToggleMultiOcr = (enabled: boolean) => {
    setIsMultiOcr(enabled);
    onUpdateSettings({
      ...settings,
      ocr: {
        ...settings.ocr,
        is_multi_engine: enabled,
      },
    });
  };

  const setActiveSingleOcrEngine = (engineId: string) => {
    onUpdateSettings({
      ...settings,
      ocr: {
        ...settings.ocr,
        active_engine: engineId,
        windows_local: engineId === 'windows_ocr',
        google_free: engineId === 'google_free',
        tesseract: engineId === 'tesseract',
        rapid_ocr: engineId === 'rapid_ocr',
        baidu: engineId === 'baidu',
        capture2text: engineId === 'capture2text',
      },
    });
  };

  const toggleMultiProvider = (id: string) => {
    setSelectedMultiProviders((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev;
        return prev.filter((p) => p !== id);
      } else {
        if (prev.length >= 6) return prev;
        return [...prev, id];
      }
    });
  };

  // Typography & Readability state
  const [fontSize, setFontSize] = useState<'sm' | 'base' | 'lg'>('base');
  const [isMono, setIsMono] = useState(false);

  // Performance metrics (OCR ms & Translation ms)
  const [perfMetrics, setPerfMetrics] = useState<{ ocrMs?: number; transMs?: number } | null>(null);

  // Screen selection state
  const [captureModalData, setCaptureModalData] = useState<FullScreenCaptureResult | null>(null);
  const [dynamicTranslators, setDynamicTranslators] = useState<DynamicTranslatorInfo[]>([]);
  const [dynamicOcrEngines, setDynamicOcrEngines] = useState<DynamicOcrInfo[]>([]);

  const availableOcrEngines = [
    { id: 'windows_ocr', label: 'Windows OCR', tag: 'Offline' },
    { id: 'google_free', label: 'Google Free', tag: 'Web Free' },
    { id: 'rapid_ocr', label: 'RapidOCR', tag: 'Offline' },
    { id: 'tesseract', label: 'Tesseract', tag: 'Offline' },
    { id: 'baidu', label: 'Baidu AIP', tag: 'API Key' },
    { id: 'capture2text', label: 'Capture2Text', tag: 'Offline' },
    ...dynamicOcrEngines.map((d) => ({
      id: d.id,
      label: d.name,
      tag: 'Wtyczka',
    })),
  ];

  const translationGroups = useMemo<SearchableSelectGroup[]>(() => {
    const { webFreeDynamic, apiKeyDynamic, llmDynamic } = groupTranslators(dynamicTranslators);

    return [
      {
        label: 'Darmowe Silniki Web (Bez Klucza API)',
        icon: <EngineIcon id="google" size={13} />,
        options: [
          {
            value: 'GoogleFree',
            label: 'Google Translate',
            description: 'Darmowy endpoint webowy, ultra-szybki',
            badge: '⚡ .dll',
            badgeType: 'free',
            iconId: 'google',
            keywords: ['google', 'translate', 'free', 'szybki', 'darmowy'],
          },
          ...webFreeDynamic.map((t) => ({
            value: t.id,
            label: t.name,
            description: `Skrypt QuickJS v${t.version}`,
            badge: `JS v${t.version}`,
            badgeType: 'dynamic' as const,
            iconId: t.id,
            keywords: ['js', 'quickjs', t.id, t.name],
          })),
        ],
      },
      {
        label: 'Oficjalne API (Wymaga Własnego Klucza)',
        icon: <EngineIcon id="deepl" size={13} />,
        options: [
          {
            value: 'DeepL',
            label: 'DeepL API',
            description: 'Najwyższa jakość tłumaczeń (Free / Pro)',
            badge: '⚡ .dll',
            badgeType: 'api',
            iconId: 'deepl',
            keywords: ['deepl', 'api', 'tlumacz', 'pro'],
          },
          {
            value: 'Grok',
            label: 'Grok API (x.ai)',
            description: 'Zaawansowany model językowy x.ai',
            badge: '⚡ .dll',
            badgeType: 'api',
            iconId: 'groq',
            keywords: ['grok', 'xai', 'api'],
          },
          ...apiKeyDynamic.map((t) => ({
            value: t.id,
            label: t.name,
            description: `Zewnętrzne API v${t.version}`,
            badge: 'API Key',
            badgeType: 'api' as const,
            iconId: t.id,
            keywords: ['api', t.id, t.name],
          })),
        ],
      },
      {
        label: 'Sztuczna Inteligencja (LLM & Offline)',
        icon: <EngineIcon id="custom_llm" size={13} />,
        options: [
          {
            value: 'CustomLLM',
            label: 'OpenAI & Custom LLM',
            description: 'Ollama, LM Studio (100% Offline) oraz chmura OpenAI/Claude',
            badge: '⚡ .dll',
            badgeType: 'offline',
            iconId: 'custom_llm',
            keywords: ['ollama', 'openai', 'llm', 'chatgpt', 'offline', 'lm studio'],
          },
          {
            value: 'Multi',
            label: 'Multi-Translators Pool',
            description: 'Pula agregująca z automatycznym fallbackiem',
            badge: 'Pool',
            badgeType: 'default',
            iconId: 'multi',
            keywords: ['multi', 'pool', 'fallback', 'agregator'],
          },
          ...llmDynamic.map((t) => ({
            value: t.id,
            label: t.name,
            description: `Model LLM v${t.version}`,
            badge: 'AI JS',
            badgeType: 'dynamic' as const,
            iconId: t.id,
            keywords: ['llm', 'ai', t.id, t.name],
          })),
        ],
      },
      {
        label: 'Inne Opcje',
        options: [
          {
            value: 'Disabled',
            label: 'Wyłączone (Tylko OCR)',
            description: 'Wyłącza automatyczne tłumaczenie tekstu',
            badge: 'Wyłączone',
            badgeType: 'default',
            iconId: 'disabled',
            keywords: ['disabled', 'wylaczone', 'ocr only'],
          },
        ],
      },
    ];
  }, [dynamicTranslators]);

  useEffect(() => {
    api.getDynamicTranslators().then(setDynamicTranslators).catch(console.error);
    api.getDynamicOcrEngines().then(setDynamicOcrEngines).catch(console.error);

    let unlisten: (() => void) | undefined;
    listen('google-captcha-solved', async () => {
      setStatusMessage('Pomyślnie rozwiązano reCAPTCHA! Sesja Google Vision aktywna.');
      try {
        await api.closeGoogleCaptchaResolver();
      } catch {}
    }).then((un) => {
      unlisten = un;
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  // Game Mode HUD state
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
  const chromeSpeechUnlistenRef = useRef<(() => void) | null>(null);
  const recordingTimerRef = useRef<number | null>(null);

  const getWebSpeechErrorMessage = (err: string): string => {
    if (err === 'network') {
      return 'Błąd sieci (network): Web Speech API nie działa w aplikacji desktopowej (WebView2 nie posiada kluczy Google). W Ustawieniach przełącz na Groq Whisper (darmowy).';
    }
    if (err === 'not-allowed' || err === 'permission-denied') {
      return 'Brak uprawnień do mikrofonu. Zezwól na dostęp do mikrofonu w Ustawieniach Prywatności Windows.';
    }
    if (err === 'no-speech') {
      return 'Nie wykryto mowy z mikrofonu.';
    }
    if (err === 'audio-capture') {
      return 'Nie wykryto mikrofonu lub urządzenie jest zajęte przez inną aplikację.';
    }
    if (err === 'language-not-supported') {
      return 'Brak obsługi języka w silniku Windows. W Ustawieniach przełącz dostawcę mowy na Groq Whisper (działa od ręki z wykrywaniem auto).';
    }
    return `Błąd rozpoznawania mowy (${err}).`;
  };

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
      if (chromeSpeechUnlistenRef.current) {
        chromeSpeechUnlistenRef.current();
        api.stopChromeSpeech().catch(() => {});
      }
    };
  }, []);

  const startVoiceRecording = async () => {
    setIsRecording(true);
    setRecordingSeconds(0);
    setStatusMessage('Nasłuchiwanie mikrofonu... Mów teraz.');

    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
    }
    recordingTimerRef.current = window.setInterval(() => {
      setRecordingSeconds((prev) => {
        const next = prev + 1;
        setStatusMessage(`Dyktowanie z mikrofonu (${next}s)...`);
        return next;
      });
    }, 1000);

    const provider = settings.speech?.active_provider || 'ChromeWebSpeech';

    if (provider === 'ChromeWebSpeech') {
      const lang = settings.speech?.language || settings.translation.source_language || 'pl-PL';
      setStatusMessage('Uruchamianie silnika Google Chrome w tle...');

      try {
        const unlisten = await listen<{ type: string; text?: string; error?: string }>(
          'chrome-speech-event',
          async (event) => {
            const payload = event.payload;
            if (payload.type === 'started') {
              setStatusMessage('Google Chrome nasłuchuje (mów do mikrofonu)...');
            } else if (payload.type === 'interim' && payload.text) {
              setStatusMessage(`Google Speech (na żywo): ${payload.text}`);
            } else if (payload.type === 'final' && payload.text) {
              setOcrText((prev) => (prev ? `${prev} ${payload.text}` : payload.text!));
              if (settings.speech?.auto_translate) {
                await runTranslation(payload.text!);
              }
            } else if (payload.type === 'error') {
              setStatusMessage(`Błąd Google Chrome Speech: ${payload.error || 'Błąd'}`);
              stopVoiceRecording();
            }
          }
        );
        chromeSpeechUnlistenRef.current = unlisten;
        await api.startChromeSpeech(lang);
      } catch (err: unknown) {
        setIsRecording(false);
        setAudioVolume(0);
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
        }
        setStatusMessage(`Błąd uruchamiania Google Chrome: ${err}`);
      }
      return;
    }

    if ((provider === 'WebSpeech' || provider === 'EdgeSpeech') && isWebSpeechSupported()) {
      const isEdge = provider === 'EdgeSpeech' || (provider === 'WebSpeech' && settings.speech?.edge_process_locally);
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

    try {
      const recorder = new AudioRecorder();
      recorderRef.current = recorder;
      await recorder.start(
        (vol) => setAudioVolume(vol),
        settings.speech?.microphone_device_id
      );
    } catch (err: unknown) {
      setIsRecording(false);
      setAudioVolume(0);
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
      setStatusMessage(`Błąd dostępu do mikrofonu: ${err}`);
    }
  };

  const stopVoiceRecording = async (customMessage?: string) => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    setIsRecording(false);
    setAudioVolume(0);

    if (chromeSpeechUnlistenRef.current) {
      chromeSpeechUnlistenRef.current();
      chromeSpeechUnlistenRef.current = null;
      api.stopChromeSpeech().catch(() => {});
      setStatusMessage(customMessage || 'Zakończono dyktowanie Google Chrome.');
      return;
    }

    if (webSpeechStopRef.current) {
      webSpeechStopRef.current();
      webSpeechStopRef.current = null;
      setStatusMessage(customMessage || 'Zakończono dyktowanie Web Speech.');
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

      const engineParam = isMultiOcr ? undefined : activeSingleOcrEngine;
      const multiEnginesParam = isMultiOcr
        ? selectedMultiOcrEngines.length > 0
          ? selectedMultiOcrEngines
          : ['windows_ocr', 'google_free', 'rapid_ocr']
        : undefined;

      // Screen mode: check if Saved last area
      if (settings.ocr.last_ocr_area_mode === 'saved') {
        setStatusMessage(
          isMultiOcr
            ? `Przechwytywanie zapisanego obszaru (Multi-OCR ${multiEnginesParam?.length} silników)...`
            : 'Przechwytywanie zapisanego obszaru...'
        );
        const t0 = performance.now();
        const res = await api.ocrLastSavedArea(
          settings.translation.source_language,
          engineParam,
          multiEnginesParam
        );
        const ocrMs = Math.round(performance.now() - t0);
        setPerfMetrics((prev) => ({ ...prev, ocrMs }));
        await handleOcrResult(res.recognized_text, res.image_base64, ocrMs, res.multi_results, res.bounds);
        setIsLoading(false);
        return;
      }

      // Professional multi-monitor native snipping tool (like ShareX)
      setStatusMessage(
        isMultiOcr
          ? `Zaznacz obszar (Multi-OCR ${multiEnginesParam?.length} silników, ESC / PPM anuluje)...`
          : 'Tryb zaznaczania na pełnym ekranie (ESC / PPM anuluje)...'
      );
      const t0 = performance.now();
      const res = await api.startInteractiveSnipping(
        settings.translation.source_language,
        engineParam,
        multiEnginesParam
      );
      if (res) {
        const ocrMs = Math.round(performance.now() - t0);
        setPerfMetrics((prev) => ({ ...prev, ocrMs }));
        await handleOcrResult(res.recognized_text, res.image_base64, ocrMs, res.multi_results, res.bounds);
      } else {
        setStatusMessage('Anulowano zaznaczanie obszaru');
      }
      setIsLoading(false);
    } catch (err: unknown) {
      setStatusMessage(`Błąd: ${err}`);
      setIsLoading(false);
    }
  };

  const handleStartRef = useRef(handleStart);
  useEffect(() => {
    handleStartRef.current = handleStart;
  });

  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    listen('trigger-global-capture', () => {
      handleStartRef.current();
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, []);

  const countWords = (text: string) => {
    const trimmed = text.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  };

  const handleSwapTexts = () => {
    const prevOcr = ocrText;
    const prevTrans = translatedText;
    setOcrText(prevTrans);
    setTranslatedText(prevOcr);
    swapLanguages();
    setStatusMessage('Zamieniono teksty i parę językową');
  };

  const handleRegionSelected = async (x1: number, y1: number, x2: number, y2: number) => {
    setCaptureModalData(null);
    setIsLoading(true);
    setStatusMessage('Rozpoznawanie tekstu (OCR)...');

    setHudCoords({
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1),
    });

    const engineParam = isMultiOcr ? undefined : activeSingleOcrEngine;
    const multiEnginesParam = isMultiOcr
      ? selectedMultiOcrEngines.length > 0
        ? selectedMultiOcrEngines
        : ['windows_ocr', 'google_free', 'rapid_ocr']
      : undefined;

    const t0 = performance.now();
    try {
      const res = await api.captureAndOcr(
        x1,
        y1,
        x2,
        y2,
        settings.translation.source_language,
        engineParam,
        multiEnginesParam
      );
      const ocrMs = Math.round(performance.now() - t0);
      setPerfMetrics((prev) => ({ ...prev, ocrMs }));
      await handleOcrResult(res.recognized_text, res.image_base64, ocrMs, res.multi_results);
    } catch (err: unknown) {
      setStatusMessage(`Błąd OCR: ${err}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleOcrResult = async (
    recognized: string,
    imgBase64?: string,
    ocrMs?: number,
    multiResults?: MultiOcrResult[],
    bounds?: ScreenBounds
  ) => {
    if (bounds) {
      setHudCoords(bounds);
    }
    if (imgBase64) {
      setLastCapturedImage(imgBase64);
    }
    if (multiResults && multiResults.length > 0) {
      setMultiOcrResults(multiResults);
    }
    setOcrText(recognized);

    if (settings.translation.results_to_clipboard) {
      navigator.clipboard.writeText(recognized);
    }

    if (settings.translation.active_provider !== 'Disabled') {
      const ocrInfo =
        isMultiOcr && multiResults?.length
          ? `Multi-OCR (${multiResults.length} silników: ${ocrMs}ms)`
          : `OCR: ${ocrMs ? `${ocrMs}ms` : ''}`;
      setStatusMessage(`${ocrInfo}. Tłumaczenie...`);
      await runTranslation(recognized);
    } else {
      setStatusMessage(
        isMultiOcr && multiResults?.length
          ? `Multi-OCR zakończone (${multiResults.length} silników, ${ocrMs}ms)`
          : `OCR zakończony sukcesem ${ocrMs ? `(${ocrMs}ms)` : ''}`
      );
      if (settings.translation.game_mode) {
        api.showGameHud(recognized, hudCoords.x, hudCoords.y, hudCoords.width, hudCoords.height).catch(console.error);
      }
    }
  };

  const handleReRunOcr = async () => {
    if (!lastCapturedImage) {
      await handleStart();
      return;
    }

    setIsLoading(true);
    const t0 = performance.now();

    if (isMultiOcr) {
      try {
        const activeList =
          selectedMultiOcrEngines.length > 0
            ? selectedMultiOcrEngines
            : ['windows_ocr', 'google_free', 'rapid_ocr'];
        setStatusMessage(`Ponowne rozpoznawanie Multi-OCR (${activeList.length} silników)...`);
        const results = await api.ocrImageMulti(
          lastCapturedImage,
          settings.translation.source_language,
          activeList
        );
        const ocrMs = Math.round(performance.now() - t0);
        setMultiOcrResults(results);

        const firstSuccess = results.find((r) => r.success && r.text.trim());
        if (firstSuccess) {
          await handleOcrResult(firstSuccess.text, lastCapturedImage, ocrMs, results);
        } else {
          setPerfMetrics((prev) => ({ ...prev, ocrMs }));
          setStatusMessage(`Multi-OCR zakończone bez wykrytego tekstu (${ocrMs}ms)`);
        }
      } catch (err: unknown) {
        setStatusMessage(`Błąd ponownego Multi-OCR: ${err}`);
      } finally {
        setIsLoading(false);
      }
      return;
    }

    try {
      setStatusMessage(`Ponowne rozpoznawanie (${getOcrDisplayName(activeSingleOcrEngine)})...`);
      const recognized = await api.ocrImageBase64(
        lastCapturedImage,
        settings.translation.source_language,
        activeSingleOcrEngine
      );
      const ocrMs = Math.round(performance.now() - t0);
      setPerfMetrics((prev) => ({ ...prev, ocrMs }));
      await handleOcrResult(recognized, lastCapturedImage, ocrMs);
    } catch (err: unknown) {
      setStatusMessage(`Błąd ponownego OCR: ${err}`);
    } finally {
      setIsLoading(false);
    }
  };

  const runTranslation = async (text: string, overrideBounds?: ScreenBounds) => {
    if (!text || !text.trim()) {
      setStatusMessage('Brak tekstu do przetłumaczenia');
      return;
    }

    const coords = overrideBounds || hudCoords;
    setIsLoading(true);
    const t0 = performance.now();

    if (isMultiEngine) {
      try {
        const activeList = selectedMultiProviders.length > 0 ? selectedMultiProviders : ['GoogleFree'];
        setStatusMessage(`Tłumaczenie równoległe (${activeList.length} silników)...`);
        const results = await api.translateTextMulti(
          text,
          settings.translation.source_language,
          settings.translation.target_language,
          activeList
        );
        const transMs = Math.round(performance.now() - t0);
        setMultiResults(results);

        const firstSuccess = results.find((r) => r.success && r.text.trim());
        if (firstSuccess) {
          setTranslatedText(firstSuccess.text);
          if (settings.translation.results_to_clipboard) {
            navigator.clipboard.writeText(firstSuccess.text);
          }
          if (settings.translation.game_mode) {
            api.showGameHud(firstSuccess.text, coords.x, coords.y, coords.width, coords.height).catch(console.error);
          }
        }

        setPerfMetrics((prev) => {
          const next = { ...prev, transMs };
          const ocrPart = next.ocrMs ? `OCR: ${next.ocrMs}ms • ` : '';
          setStatusMessage(`Gotowe (${ocrPart}Multi-Engine ${results.length}: ${transMs}ms)`);
          return next;
        });

        onAddHistory({
          type: 'ocr',
          source_text: text,
          translated_text: firstSuccess ? firstSuccess.text : 'Multi-Engine',
          provider: `Multi (${results.map((r) => r.provider).join(', ')})`,
          source_lang: settings.translation.source_language,
          target_lang: settings.translation.target_language,
        });
      } catch (err: unknown) {
        setStatusMessage(`Błąd tłumaczenia wielosilnikowego: ${err}`);
      } finally {
        setIsLoading(false);
      }
      return;
    }

    try {
      const trans = await api.translateText(
        text,
        settings.translation.source_language,
        settings.translation.target_language
      );
      const transMs = Math.round(performance.now() - t0);
      setPerfMetrics((prev) => {
        const next = { ...prev, transMs };
        const ocrPart = next.ocrMs ? `OCR: ${next.ocrMs}ms • ` : '';
        setStatusMessage(`Gotowe (${ocrPart}Tłumaczenie: ${transMs}ms)`);
        return next;
      });
      setTranslatedText(trans);

      if (settings.translation.results_to_clipboard) {
        navigator.clipboard.writeText(trans);
      }

      if (settings.translation.game_mode) {
        api.showGameHud(trans, coords.x, coords.y, coords.width, coords.height).catch(console.error);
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

  // Listen for background clipboard capture events
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<ClipboardCapturedPayload>('clipboard-text-captured', (event) => {
      const { text, autoTranslate } = event.payload;
      if (text && text.trim()) {
        setOcrText(text);
        if (autoTranslate) {
          runTranslation(text);
        } else {
          setStatusMessage(`Przechwycono ze schowka (${text.length} zn.)`);
        }
      }
    }).then((un) => {
      unlisten = un;
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, [runTranslation]);

  const swapLanguages = () => {
    const from = settings.translation.source_language;
    const to = settings.translation.target_language;
    onUpdateSettings({
      ...settings,
      translation: {
        ...settings.translation,
        source_language: to,
        target_language: from === 'auto' ? 'en' : from,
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


      {/* Top 3 Cards in Agent Monitor Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        {/* Card 1: OCR Engines */}
        <div className="settings-card flex flex-col h-full min-w-0">
          <div className="settings-card-header">
            <div className="settings-card-title">
              <Layers size={17} color="var(--accent)" />
              <h3>Silniki OCR</h3>
            </div>
            <button
              type="button"
              onClick={() => handleToggleMultiOcr(!isMultiOcr)}
              className={`font-toggle-btn flex items-center gap-1 px-2 ${isMultiOcr ? 'active' : ''}`}
              style={isMultiOcr ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : undefined}
              title="Przełącz tryb Single (pojedynczy silnik) / Multi-Engine (porównanie wielu silników OCR)"
            >
              <Layers size={12} />
              <span>{isMultiOcr ? 'Multi-Engine' : 'Single'}</span>
            </button>
          </div>

          <div className="settings-card-body flex-1 flex flex-col justify-between">
            <div className="text-[11px] text-[var(--fg-dim)] mb-2 flex items-center justify-between">
              <span>{isMultiOcr ? 'Zaznacz silniki do współbieżnego porównania:' : 'Aktywny silnik OCR:'}</span>
              <span className="font-semibold text-[var(--accent)]">
                {isMultiOcr
                  ? `${selectedMultiOcrEngines.length} aktywnych`
                  : getOcrDisplayName(activeSingleOcrEngine)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label
                className={`checkbox-tile compact cursor-pointer ${
                  !isMultiOcr && activeSingleOcrEngine === 'windows_ocr' ? 'ring-1 ring-[var(--accent)] border-[var(--accent)]' : ''
                }`}
                onClick={() => {
                  if (!isMultiOcr) setActiveSingleOcrEngine('windows_ocr');
                }}
              >
                <input
                  type={isMultiOcr ? 'checkbox' : 'radio'}
                  name="ocr_engine_selection"
                  checked={
                    isMultiOcr
                      ? selectedMultiOcrEngines.includes('windows_ocr')
                      : activeSingleOcrEngine === 'windows_ocr'
                  }
                  onChange={() => {
                    if (isMultiOcr) {
                      toggleMultiOcrEngine('windows_ocr');
                    } else {
                      setActiveSingleOcrEngine('windows_ocr');
                    }
                  }}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title flex items-center justify-between">
                    <span>Windows OCR</span>
                    <span className="pill calm text-[9px] px-1.5 py-0 font-normal">Offline</span>
                  </span>
                  <span className="tile-desc opacity-90">Natywny WinRT offline</span>
                </div>
              </label>

              <div className="flex items-center gap-1.5">
                <label
                  className={`checkbox-tile compact flex-1 cursor-pointer ${
                    !isMultiOcr && activeSingleOcrEngine === 'google_free' ? 'ring-1 ring-[var(--accent)] border-[var(--accent)]' : ''
                  }`}
                  onClick={() => {
                    if (!isMultiOcr) setActiveSingleOcrEngine('google_free');
                  }}
                >
                  <input
                    type={isMultiOcr ? 'checkbox' : 'radio'}
                    name="ocr_engine_selection"
                    checked={
                      isMultiOcr
                        ? selectedMultiOcrEngines.includes('google_free')
                        : activeSingleOcrEngine === 'google_free'
                    }
                    onChange={() => {
                      if (isMultiOcr) {
                        toggleMultiOcrEngine('google_free');
                      } else {
                        setActiveSingleOcrEngine('google_free');
                      }
                    }}
                  />
                  <div className="checkbox-tile-content">
                    <span className="tile-title flex items-center justify-between">
                      <span>Google Free</span>
                      <span className="pill active text-[9px] px-1.5 py-0 font-normal">Web Free</span>
                    </span>
                    <span className="tile-desc opacity-90">Szybki endpoint API</span>
                  </div>
                </label>
                <button
                  type="button"
                  onClick={async (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    try {
                      await api.openGoogleCaptchaResolver('online');
                      setStatusMessage('Otwarto lekki Mini-Resolver reCAPTCHA. Po kliknięciu okno zamknie się samo.');
                    } catch (err) {
                      setStatusMessage(`Błąd: ${err}`);
                    }
                  }}
                  className="btn-secondary"
                  style={{ padding: '6px 8px', height: '100%', borderRadius: '8px' }}
                  title="Otwórz lekki Mini-Resolver Google reCAPTCHA (zamyka się automatycznie po kliknięciu)"
                >
                  <ShieldCheck size={14} color="var(--accent)" />
                </button>
              </div>

              <label
                className={`checkbox-tile compact cursor-pointer ${
                  !isMultiOcr && activeSingleOcrEngine === 'tesseract' ? 'ring-1 ring-[var(--accent)] border-[var(--accent)]' : ''
                }`}
                onClick={() => {
                  if (!isMultiOcr) setActiveSingleOcrEngine('tesseract');
                }}
              >
                <input
                  type={isMultiOcr ? 'checkbox' : 'radio'}
                  name="ocr_engine_selection"
                  checked={
                    isMultiOcr
                      ? selectedMultiOcrEngines.includes('tesseract')
                      : activeSingleOcrEngine === 'tesseract'
                  }
                  onChange={() => {
                    if (isMultiOcr) {
                      toggleMultiOcrEngine('tesseract');
                    } else {
                      setActiveSingleOcrEngine('tesseract');
                    }
                  }}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title flex items-center justify-between">
                    <span>Tesseract</span>
                    <span className="pill calm text-[9px] px-1.5 py-0 font-normal">Offline</span>
                  </span>
                  <span className="tile-desc opacity-90">Lokalny binarny silnik</span>
                </div>
              </label>

              <label
                className={`checkbox-tile compact cursor-pointer ${
                  !isMultiOcr && activeSingleOcrEngine === 'rapid_ocr' ? 'ring-1 ring-[var(--accent)] border-[var(--accent)]' : ''
                }`}
                onClick={() => {
                  if (!isMultiOcr) setActiveSingleOcrEngine('rapid_ocr');
                }}
              >
                <input
                  type={isMultiOcr ? 'checkbox' : 'radio'}
                  name="ocr_engine_selection"
                  checked={
                    isMultiOcr
                      ? selectedMultiOcrEngines.includes('rapid_ocr')
                      : activeSingleOcrEngine === 'rapid_ocr'
                  }
                  onChange={() => {
                    if (isMultiOcr) {
                      toggleMultiOcrEngine('rapid_ocr');
                    } else {
                      setActiveSingleOcrEngine('rapid_ocr');
                    }
                  }}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title flex items-center justify-between">
                    <span>RapidOCR</span>
                    <span className="pill calm text-[9px] px-1.5 py-0 font-normal">Offline</span>
                  </span>
                  <span className="tile-desc opacity-90">ONNX Runtime</span>
                </div>
              </label>

              <label
                className={`checkbox-tile compact cursor-pointer ${
                  !isMultiOcr && activeSingleOcrEngine === 'baidu' ? 'ring-1 ring-[var(--accent)] border-[var(--accent)]' : ''
                }`}
                onClick={() => {
                  if (!isMultiOcr) setActiveSingleOcrEngine('baidu');
                }}
              >
                <input
                  type={isMultiOcr ? 'checkbox' : 'radio'}
                  name="ocr_engine_selection"
                  checked={
                    isMultiOcr
                      ? selectedMultiOcrEngines.includes('baidu')
                      : activeSingleOcrEngine === 'baidu'
                  }
                  onChange={() => {
                    if (isMultiOcr) {
                      toggleMultiOcrEngine('baidu');
                    } else {
                      setActiveSingleOcrEngine('baidu');
                    }
                  }}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title flex items-center justify-between">
                    <span>Baidu AIP</span>
                    <span className="pill awaiting_permission text-[9px] px-1.5 py-0 font-normal">Klucz API</span>
                  </span>
                  <span className="tile-desc opacity-90">REST API Chiny</span>
                </div>
              </label>

              <label
                className={`checkbox-tile compact cursor-pointer ${
                  !isMultiOcr && activeSingleOcrEngine === 'capture2text' ? 'ring-1 ring-[var(--accent)] border-[var(--accent)]' : ''
                }`}
                onClick={() => {
                  if (!isMultiOcr) setActiveSingleOcrEngine('capture2text');
                }}
              >
                <input
                  type={isMultiOcr ? 'checkbox' : 'radio'}
                  name="ocr_engine_selection"
                  checked={
                    isMultiOcr
                      ? selectedMultiOcrEngines.includes('capture2text')
                      : activeSingleOcrEngine === 'capture2text'
                  }
                  onChange={() => {
                    if (isMultiOcr) {
                      toggleMultiOcrEngine('capture2text');
                    } else {
                      setActiveSingleOcrEngine('capture2text');
                    }
                  }}
                />
                <div className="checkbox-tile-content">
                  <span className="tile-title flex items-center justify-between">
                    <span>Capture2Text</span>
                    <span className="pill calm text-[9px] px-1.5 py-0 font-normal">Offline</span>
                  </span>
                  <span className="tile-desc opacity-90">Narzędzie zewnętrzne</span>
                </div>
              </label>
            </div>

            {/* Last OCR Area Mode Selection */}
            <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Crop size={14} color="var(--accent)" />
                <span className="text-xs font-semibold text-[var(--fg-heading)]">Obszar OCR:</span>
              </div>
              <div className="flex gap-1.5">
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
                    className={`filter-chip ${settings.ocr.last_ocr_area_mode === mode ? 'active font-semibold' : ''}`}
                    style={{ padding: '3px 10px', fontSize: '11px' }}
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
        <div className="settings-card flex flex-col h-full min-w-0">
          <div className="settings-card-header">
            <div className="settings-card-title">
              <Monitor size={17} color="var(--accent)" />
              <h3>Źródło i Prezentacja</h3>
            </div>
            <span className="settings-badge">Konfiguracja</span>
          </div>

          <div className="settings-card-body flex-1 flex flex-col justify-between">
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
                    <Monitor size={14} color="var(--accent)" /> Przechwytywanie z ekranu (ROI)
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
                    <Radio size={14} color="var(--accent)" /> Tylko z pola tekstowego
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
                    <Clipboard size={14} color="var(--accent)" /> Tylko ze schowka systemowego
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
                    <Mic size={14} color={isRecording ? '#ef4444' : 'var(--accent)'} /> Dyktowanie z mikrofonu (Speech-to-Text)
                  </span>
                  <span className="tile-desc">
                    {isRecording
                      ? `Nagrywanie w toku... (${recordingSeconds}s)`
                      : 'Mów do mikrofonu, transkrybuj przez AI Whisper i tłumacz na żywo'}
                  </span>
                </div>
              </label>
            </div>

            {/* Presentation toggles styled as clean mini-cards */}
            <div className="pt-3 border-t border-[var(--border)] grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex items-center justify-between p-2 rounded-lg border border-[var(--border)] bg-[rgba(0,0,0,0.22)] cursor-pointer hover:border-[var(--border-strong)] transition">
                <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                  <Clipboard size={13} color="var(--accent)" />
                  <span className="truncate">Do schowka</span>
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

              <label
                className="flex items-center justify-between p-2 rounded-lg border border-[var(--border)] bg-[rgba(0,0,0,0.22)] cursor-pointer hover:border-[var(--border-strong)] transition"
                title="Pływające okno tłumaczenia HUD z matowym szkłem nad grą. Kliknij środkowym przyciskiem myszy, aby zamknąć."
              >
                <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                  <Gamepad2 size={13} color="var(--accent)" />
                  <span className="truncate">Game HUD</span>
                </span>
                <input
                  type="checkbox"
                  className="switch-input"
                  checked={settings.translation.game_mode}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    if (!enabled) {
                      api.hideGameHud().catch(() => {});
                    }
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        game_mode: enabled,
                      },
                    });
                  }}
                />
                <span className="switch-track" />
              </label>
            </div>
          </div>
        </div>

        {/* Card 3: Translation Provider & Language Selection */}
        {(() => {
          const transMeta = getTranslatorMeta(settings.translation.active_provider);

          return (
            <div className="settings-card flex flex-col h-full min-w-0">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Sparkles size={17} color="var(--accent)" />
                  <h3>Dostawca & Języki</h3>
                </div>
                <span className={`pill ${transMeta.badgeClass} text-[10px]`} title={transMeta.description}>
                  {transMeta.badgeLabel}
                </span>
              </div>

              <div className="settings-card-body flex-1 flex flex-col justify-between min-w-0">
                <div className="flex flex-col gap-2.5 min-w-0">
                  <div className="form-group">
                    <SearchableSelect
                      id="ocr-translation-provider"
                      label="Dostawca tłumaczeń:"
                      value={settings.translation.active_provider}
                      onChange={(val) =>
                        onUpdateSettings({
                          ...settings,
                          translation: {
                            ...settings.translation,
                            active_provider: val,
                          },
                        })
                      }
                      groups={translationGroups}
                      placeholder="Wybierz silnik tłumaczenia..."
                      searchPlaceholder="Szukaj tłumacza (Google, DeepL, Grok, LLM)..."
                    />
                  </div>

              {/* Language Pair Selectors */}
              <div className="flex flex-col gap-1.5 w-full min-w-0">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label htmlFor="ocr-source-lang" className="flex-1 min-w-0 form-label text-[11px] truncate cursor-pointer">
                    Z języka (Źródłowy):
                  </label>
                  <span className="w-9 shrink-0" aria-hidden="true" />
                  <label htmlFor="ocr-target-lang" className="flex-1 min-w-0 form-label text-[11px] truncate cursor-pointer">
                    Na język (Docelowy):
                  </label>
                </div>

                <div className="flex items-center gap-2 w-full min-w-0">
                  <div className="flex-1 min-w-0">
                    <LanguageSelect
                      id="ocr-source-lang"
                      includeAuto={true}
                      value={settings.translation.source_language}
                      onChange={(code) =>
                        onUpdateSettings({
                          ...settings,
                          translation: {
                            ...settings.translation,
                            source_language: code,
                          },
                        })
                      }
                      className="w-full"
                      selectClassName="h-[34px]"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={swapLanguages}
                    className="btn-secondary shrink-0 w-9 h-[34px] !p-0 flex items-center justify-center rounded-lg"
                    title="Zamień języki miejscami"
                  >
                    <ArrowRightLeft size={14} />
                  </button>

                  <div className="flex-1 min-w-0">
                    <LanguageSelect
                      id="ocr-target-lang"
                      includeAuto={false}
                      value={settings.translation.target_language}
                      onChange={(code) =>
                        onUpdateSettings({
                          ...settings,
                          translation: {
                            ...settings.translation,
                            target_language: code,
                          },
                        })
                      }
                      className="w-full"
                      selectClassName="h-[34px]"
                    />
                  </div>
                </div>
              </div>

              {/* Quick Language Presets (DeepL / Translator Style) */}
              <div className="flex items-center gap-1.5 flex-wrap pt-0.5 min-w-0">
                <span className="text-[10.5px] text-[var(--fg-dim)] font-medium shrink-0">Presety:</span>
                {[
                  { label: 'Chiński ➔ PL', from: 'zh', to: 'pl' },
                  { label: 'Angielski ➔ PL', from: 'en', to: 'pl' },
                  { label: 'Japoński ➔ PL', from: 'ja', to: 'pl' },
                  { label: 'Koreański ➔ PL', from: 'ko', to: 'pl' },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        translation: {
                          ...settings.translation,
                          source_language: preset.from,
                          target_language: preset.to,
                        },
                      })
                    }
                    className="filter-chip shrink-0"
                    style={{ padding: '2px 7px', fontSize: '10.5px' }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Primary Action Button (Start) with Keycaps */}
            <div className="pt-3 border-t border-[var(--border)] mt-auto">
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
                      <span>ZAKOŃCZ NAGRYWANIE ({recordingSeconds}s{audioVolume > 0 ? `, poziom: ${audioVolume}%` : ''})</span>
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
                  className="btn-primary w-full py-2.5 text-sm font-bold shadow-lg flex items-center justify-center gap-2 transition-all hover:brightness-110 active:scale-[0.99]"
                >
                  {isLoading ? (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Play size={16} fill="currentColor" />
                  )}
                  <span>URUCHOM ROZPOZNAWANIE</span>
                  <div className="flex items-center gap-1 ml-1 opacity-90">
                    <kbd>Ctrl</kbd>
                    <span className="text-[10px] opacity-75">+</span>
                    <kbd>Alt</kbd>
                    <span className="text-[10px] opacity-75">+</span>
                    <kbd>X</kbd>
                  </div>
                </button>
              )}
            </div>
          </div>
        </div>
          );
        })()}
      </div>

      {/* Main Dual Text Editors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 flex-1 min-h-[380px]">
        {/* Left Card: OCR Text */}
        <div className="settings-card flex flex-col h-full">
          <div className="settings-card-header">
            <div className="settings-card-title">
              <Layers size={15} color="var(--accent)" />
              <h3 className="text-sm font-semibold">Rozpoznany Tekst</h3>
              <span className="text-xs text-[var(--fg-dim)] font-mono">
                ({countWords(ocrText)} słów • {ocrText.length} zn.)
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Multi-Engine OCR Toggle Button */}
              <button
                type="button"
                onClick={() => handleToggleMultiOcr(!isMultiOcr)}
                className={`font-toggle-btn flex items-center gap-1 px-2 ${isMultiOcr ? 'active' : ''}`}
                style={isMultiOcr ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : undefined}
                title="Włącz/wyłącz tryb porównywania wielu silników OCR jednocześnie"
              >
                <Layers size={13} />
                <span>{isMultiOcr ? 'Multi-Engine' : 'Single'}</span>
              </button>

              <div className="w-px h-4 bg-[var(--border)] mx-0.5" />

              {/* Typography controls */}
              <button
                type="button"
                onClick={() => setFontSize((f) => (f === 'lg' ? 'base' : 'sm'))}
                disabled={fontSize === 'sm'}
                className="font-toggle-btn"
                title="Mniejsza czcionka"
              >
                A⁻
              </button>
              <button
                type="button"
                onClick={() => setFontSize((f) => (f === 'sm' ? 'base' : 'lg'))}
                disabled={fontSize === 'lg'}
                className="font-toggle-btn"
                title="Większa czcionka"
              >
                A⁺
              </button>
              <button
                type="button"
                onClick={() => setIsMono((m) => !m)}
                className={`font-toggle-btn ${isMono ? 'active' : ''}`}
                title={isMono ? 'Zmień na font bezszeryfowy' : 'Zmień na font maszynowy (monospace)'}
              >
                {isMono ? 'Mono' : 'Sans'}
              </button>

              <div className="w-px h-4 bg-[var(--border)] mx-0.5" />

              {/* Swap texts button */}
              {(ocrText || translatedText) && (
                <button
                  type="button"
                  onClick={handleSwapTexts}
                  className="icon-btn"
                  style={{ width: '28px', height: '28px' }}
                  title="Zamień teksty i parę językową miejscami"
                >
                  <ArrowRightLeft size={13} color="var(--accent)" />
                </button>
              )}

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
                disabled={!ocrText.trim()}
                className="icon-btn"
                style={{ width: '28px', height: '28px' }}
                title="Czytaj na głos (TTS)"
              >
                <Volume2 size={13} />
              </button>

              <button
                type="button"
                onClick={() => copyToClipboard(ocrText, true)}
                disabled={!ocrText.trim()}
                className="icon-btn"
                style={{ width: 'auto', minWidth: '28px', height: '28px', padding: copiedOcr ? '0 6px' : undefined }}
                title="Kopiuj do schowka"
              >
                {copiedOcr ? (
                  <span className="copied-badge">
                    <Check size={11} /> Skopiowano
                  </span>
                ) : (
                  <Copy size={13} />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setOcrText('');
                  setMultiOcrResults([]);
                }}
                disabled={!ocrText && multiOcrResults.length === 0}
                className="icon-btn"
                style={{ width: '28px', height: '28px' }}
                title="Wyczyść tekst OCR"
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>

          {/* Multi-Engine OCR Selector Bar */}
          {isMultiOcr && (
            <div className="px-4 py-2 bg-[var(--bg-card)] border-b border-[var(--border)] flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-[var(--fg-dim)] font-medium mr-1 flex items-center gap-1">
                <Layers size={12} color="var(--accent)" /> Silniki OCR ({selectedMultiOcrEngines.length}/6):
              </span>
              {availableOcrEngines.map((p) => {
                const isSelected = selectedMultiOcrEngines.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleMultiOcrEngine(p.id)}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium transition-all ${
                      isSelected
                        ? 'bg-[var(--accent)] text-white shadow-sm'
                        : 'bg-[var(--bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] border border-[var(--border)]'
                    }`}
                  >
                    {isSelected ? '✓ ' : '+ '}
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="relative p-4 flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-auto">
            {isMultiOcr ? (
              multiOcrResults.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 h-full">
                  {multiOcrResults.map((res) => {
                    const cleanEngine = getOcrDisplayName(res.engine);
                    const meta = getOcrMeta(res.engine);
                    const isCopied = copiedMultiOcrEngine === res.engine;
                    const isMain = ocrText === res.text;
                    return (
                      <div
                        key={res.engine}
                        className={`flex flex-col bg-[var(--bg-card)] border rounded-lg p-3 shadow-xs transition-colors ${
                          isMain
                            ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]'
                            : 'border-[var(--border)] hover:border-[var(--accent)]'
                        }`}
                      >
                        <div className="flex items-center justify-between pb-2 mb-2 border-b border-[var(--border)]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-xs text-[var(--fg-heading)]">
                              {cleanEngine}
                            </span>
                            <span className={`pill ${meta.badgeClass} text-[9px] px-1 py-0`}>
                              {meta.badgeLabel}
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                                res.success
                                  ? 'bg-[rgba(16,185,129,0.12)] text-emerald-500'
                                  : 'bg-[rgba(239,68,68,0.12)] text-red-500'
                              }`}
                            >
                              {res.success ? `${res.duration_ms}ms` : 'Błąd'}
                            </span>
                            {isMain && (
                              <span className="pill active text-[9px] px-1.5 py-0">Główny</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            {res.success && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => speakText(res.text)}
                                  className="icon-btn p-1"
                                  title="Odsłuchaj wymowę (TTS)"
                                >
                                  <Volume2 size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(res.text);
                                    setCopiedMultiOcrEngine(res.engine);
                                    setTimeout(() => setCopiedMultiOcrEngine(null), 1500);
                                  }}
                                  className="icon-btn p-1"
                                  title="Kopiuj ten wynik"
                                >
                                  {isCopied ? <Check size={12} color="var(--accent)" /> : <Copy size={12} />}
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    setOcrText(res.text);
                                    setStatusMessage(`Ustawiono ${cleanEngine} jako główny tekst OCR`);
                                    if (settings.translation.active_provider !== 'Disabled') {
                                      await runTranslation(res.text);
                                    }
                                  }}
                                  className={`text-[10px] px-1.5 py-0.5 rounded border transition ${
                                    isMain
                                      ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                                      : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--accent)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                                  }`}
                                  title="Ustaw ten wynik jako główny i przetłumacz"
                                >
                                  {isMain ? 'Główny ✓' : 'Główny'}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="flex-1 overflow-auto">
                          {res.success ? (
                            <p
                              className={`text-xs leading-relaxed text-[var(--fg)] ${
                                isMono ? 'font-mono' : 'font-sans'
                              } whitespace-pre-wrap select-text`}
                            >
                              {res.text || <span className="text-[var(--fg-dim)] italic">(pusty wynik OCR)</span>}
                            </p>
                          ) : (
                            <p className="text-xs text-red-400 italic">
                              {res.error || 'Wystąpił błąd podczas rozpoznawania tekstu.'}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="editor-empty-state">
                  <Layers size={32} opacity={0.3} color="var(--accent)" />
                  <span className="font-semibold text-xs text-[var(--fg-heading)]">
                    Tryb porównywania silników OCR (Multi-Engine)
                  </span>
                  <span className="text-[11.5px] max-w-sm text-center leading-relaxed text-[var(--fg-dim)]">
                    Wybierz silniki z paska powyżej i wykonaj zrzut ekranu (lub kliknij <strong>URUCHOM</strong>), aby zobaczyć i porównać wyniki obok siebie w czasie rzeczywistym.
                  </span>
                </div>
              )
            ) : (
              <>
                {!ocrText && (
                  <div className="editor-empty-state">
                    <Crop size={32} opacity={0.3} color="var(--accent)" />
                    <span className="font-semibold text-xs text-[var(--fg-heading)]">Pole rozpoznanego tekstu jest puste</span>
                    <span className="text-[11.5px] max-w-xs leading-relaxed text-[var(--fg-dim)]">
                      Kliknij przycisk <strong className="text-[var(--accent)]">URUCHOM</strong>, naciśnij <kbd>Ctrl+Alt+X</kbd> lub zacznij pisać tutaj ręcznie.
                    </span>
                  </div>
                )}
                <textarea
                  value={ocrText}
                  onChange={(e) => setOcrText(e.target.value)}
                  className={`w-full flex-1 bg-transparent resize-none border-none outline-none ${
                    fontSize === 'sm' ? 'text-xs' : fontSize === 'lg' ? 'text-base' : 'text-sm'
                  } ${isMono ? 'font-mono' : 'font-sans'} text-[var(--fg)] placeholder:text-transparent leading-relaxed relative z-1`}
                />
              </>
            )}
          </div>

          <div className="settings-card-footer">
            <span
              className="text-xs text-[var(--fg-dim)] truncate max-w-[280px]"
              title={statusMessage || undefined}
            >
              {isMultiOcr ? (
                <>Silniki OCR: <strong className="text-[var(--fg-heading)]">{selectedMultiOcrEngines.length}</strong></>
              ) : (
                <>Silnik OCR: <strong className="text-[var(--fg-heading)]">{getOcrDisplayName(activeSingleOcrEngine)}</strong></>
              )}
              {perfMetrics?.ocrMs ? ` (${perfMetrics.ocrMs}ms)` : ''}
            </span>
            <div className="flex items-center gap-2">
              {lastCapturedImage && (
                <button
                  type="button"
                  onClick={handleReRunOcr}
                  disabled={isLoading}
                  className="btn-secondary"
                  style={{ padding: '5px 10px', fontSize: '11px' }}
                  title="Ponów OCR na ostatnio przechwyconym obrazie (bez robienia nowego zrzutu)"
                >
                  Ponów OCR
                </button>
              )}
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
        </div>

        {/* Right Card: Translated Text */}
        <div className="settings-card flex flex-col h-full">
          <div className="settings-card-header">
            <div className="settings-card-title">
              <Sparkles size={15} color="var(--accent)" />
              <h3 className="text-sm font-semibold">Przetłumaczony Tekst</h3>
              <span className="text-xs text-[var(--fg-dim)] font-mono">
                ({countWords(translatedText)} słów • {translatedText.length} zn.)
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Multi-Engine Toggle Button */}
              <button
                type="button"
                onClick={() => setIsMultiEngine(!isMultiEngine)}
                className={`font-toggle-btn flex items-center gap-1 px-2 ${isMultiEngine ? 'active' : ''}`}
                style={isMultiEngine ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : undefined}
                title="Włącz/wyłącz tryb porównywania wielu silników jednocześnie"
              >
                <Layers size={13} />
                <span>{isMultiEngine ? 'Multi-Engine' : 'Single'}</span>
              </button>

              <div className="w-px h-4 bg-[var(--border)] mx-0.5" />

              {/* Typography controls */}
              <button
                type="button"
                onClick={() => setFontSize((f) => (f === 'lg' ? 'base' : 'sm'))}
                disabled={fontSize === 'sm'}
                className="font-toggle-btn"
                title="Mniejsza czcionka"
              >
                A⁻
              </button>
              <button
                type="button"
                onClick={() => setFontSize((f) => (f === 'sm' ? 'base' : 'lg'))}
                disabled={fontSize === 'lg'}
                className="font-toggle-btn"
                title="Większa czcionka"
              >
                A⁺
              </button>
              <button
                type="button"
                onClick={() => setIsMono((m) => !m)}
                className={`font-toggle-btn ${isMono ? 'active' : ''}`}
                title={isMono ? 'Zmień na font bezszeryfowy' : 'Zmień na font maszynowy (monospace)'}
              >
                {isMono ? 'Mono' : 'Sans'}
              </button>

              <div className="w-px h-4 bg-[var(--border)] mx-0.5" />

              <button
                type="button"
                onClick={() => speakText(translatedText)}
                disabled={!translatedText.trim()}
                className="icon-btn"
                style={{ width: '28px', height: '28px' }}
                title="Czytaj na głos (TTS)"
              >
                <Volume2 size={13} />
              </button>

              <button
                type="button"
                onClick={() => copyToClipboard(translatedText, false)}
                disabled={!translatedText.trim()}
                className="icon-btn"
                style={{ width: 'auto', minWidth: '28px', height: '28px', padding: copiedTrans ? '0 6px' : undefined }}
                title="Kopiuj do schowka"
              >
                {copiedTrans ? (
                  <span className="copied-badge">
                    <Check size={11} /> Skopiowano
                  </span>
                ) : (
                  <Copy size={13} />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setTranslatedText('');
                  setMultiResults([]);
                }}
                disabled={!translatedText && multiResults.length === 0}
                className="icon-btn"
                style={{ width: '28px', height: '28px' }}
                title="Wyczyść tłumaczenie"
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>

          {/* Multi-Engine Selector Bar */}
          {isMultiEngine && (
            <div className="px-4 py-2 bg-[var(--bg-card)] border-b border-[var(--border)] flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-[var(--fg-dim)] font-medium mr-1 flex items-center gap-1">
                <Layers size={12} color="var(--accent)" /> Silniki ({selectedMultiProviders.length}/6):
              </span>
              {[
                { id: 'GoogleFree', label: 'Google Free' },
                { id: 'DeepL', label: 'DeepL' },
                { id: 'OpenAI', label: 'OpenAI' },
                { id: 'dynamic:bing', label: 'Bing' },
                { id: 'dynamic:reverso', label: 'Reverso' },
                { id: 'dynamic:cambridge', label: 'Cambridge' },
                { id: 'dynamic:duckduckgo', label: 'DuckDuckGo' },
                { id: 'dynamic:lingva', label: 'Lingva' },
                { id: 'dynamic:mymemory', label: 'MyMemory' },
              ].map((p) => {
                const isSelected = selectedMultiProviders.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleMultiProvider(p.id)}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium transition-all ${
                      isSelected
                        ? 'bg-[var(--accent)] text-white shadow-sm'
                        : 'bg-[var(--bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] border border-[var(--border)]'
                    }`}
                  >
                    {isSelected ? '✓ ' : '+ '}
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="relative p-4 flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-auto">
            {isMultiEngine ? (
              multiResults.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 h-full">
                  {multiResults.map((res) => {
                    const cleanProvider = res.provider.replace(/^dynamic:/, '');
                    const isCopied = copiedMultiProvider === res.provider;
                    return (
                      <div
                        key={res.provider}
                        className="flex flex-col bg-[var(--bg-card)] border border-[var(--border)] rounded-lg p-3 shadow-xs hover:border-[var(--accent)] transition-colors"
                      >
                        <div className="flex items-center justify-between pb-2 mb-2 border-b border-[var(--border)]">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-xs text-[var(--fg-heading)] capitalize">
                              {cleanProvider}
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                                res.success
                                  ? 'bg-[rgba(16,185,129,0.12)] text-emerald-500'
                                  : 'bg-[rgba(239,68,68,0.12)] text-red-500'
                              }`}
                            >
                              {res.success ? `${res.duration_ms}ms` : 'Błąd'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            {res.success && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => speakText(res.text)}
                                  className="icon-btn p-1"
                                  title="Odsłuchaj wymowę (TTS)"
                                >
                                  <Volume2 size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(res.text);
                                    setCopiedMultiProvider(res.provider);
                                    setTimeout(() => setCopiedMultiProvider(null), 1500);
                                  }}
                                  className="icon-btn p-1"
                                  title="Kopiuj ten wynik"
                                >
                                  {isCopied ? <Check size={12} color="var(--accent)" /> : <Copy size={12} />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTranslatedText(res.text);
                                    setStatusMessage(`Ustawiono ${cleanProvider} jako główne tłumaczenie`);
                                  }}
                                  className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--accent)] text-[var(--fg-dim)] hover:text-[var(--fg)]"
                                  title="Ustaw ten wynik jako główny tekst"
                                >
                                  Główny
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="flex-1 overflow-auto">
                          {res.success ? (
                            <p
                              className={`text-xs leading-relaxed text-[var(--fg)] ${
                                isMono ? 'font-mono' : 'font-sans'
                              } whitespace-pre-wrap`}
                            >
                              {res.text}
                            </p>
                          ) : (
                            <p className="text-xs text-red-400 italic">
                              {res.error || 'Wystąpił błąd podczas tłumaczenia.'}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="editor-empty-state">
                  <Layers size={32} opacity={0.3} color="var(--accent)" />
                  <span className="font-semibold text-xs text-[var(--fg-heading)]">
                    Tryb porównywania silników (Multi-Engine)
                  </span>
                  <span className="text-[11.5px] max-w-sm text-center leading-relaxed text-[var(--fg-dim)]">
                    Wybierz silniki z paska powyżej i kliknij <strong>Przetłumacz ten tekst</strong>, aby zobaczyć i porównać wyniki obok siebie w czasie rzeczywistym.
                  </span>
                </div>
              )
            ) : (
              <>
                {!translatedText && (
                  <div className="editor-empty-state">
                    <Sparkles size={32} opacity={0.3} color="var(--accent)" />
                    <span className="font-semibold text-xs text-[var(--fg-heading)]">Tłumaczenie pojawi się tutaj natychmiast</span>
                    <span className="text-[11.5px] max-w-xs leading-relaxed text-[var(--fg-dim)]">
                      Dostawca: <strong className="text-[var(--fg-heading)]">{settings.translation.active_provider}</strong>
                      <br />
                      Kierunek: <strong className="text-[var(--accent)]">{getLanguageDisplayName(settings.translation.source_language)} &rarr; {getLanguageDisplayName(settings.translation.target_language)}</strong>
                    </span>
                  </div>
                )}
                <textarea
                  value={translatedText}
                  onChange={(e) => setTranslatedText(e.target.value)}
                  className={`w-full flex-1 bg-transparent resize-none border-none outline-none ${
                    fontSize === 'sm' ? 'text-xs' : fontSize === 'lg' ? 'text-base' : 'text-sm'
                  } ${isMono ? 'font-mono' : 'font-sans'} text-[var(--fg)] placeholder:text-transparent leading-relaxed relative z-1`}
                />
              </>
            )}
          </div>

          <div className="settings-card-footer">
            <span className="text-xs text-[var(--fg-dim)]">
              {isMultiEngine ? (
                <>Aktywne silniki: <strong className="text-[var(--fg-heading)]">{selectedMultiProviders.length}</strong></>
              ) : (
                <>Dostawca: <strong className="text-[var(--fg-heading)]">{settings.translation.active_provider}</strong></>
              )}
              {perfMetrics?.transMs ? ` (${perfMetrics.transMs}ms)` : ''}
            </span>
            <span className="text-xs text-[var(--fg-dim)]">
              {getLanguageDisplayName(settings.translation.source_language)} &rarr; {getLanguageDisplayName(settings.translation.target_language)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
