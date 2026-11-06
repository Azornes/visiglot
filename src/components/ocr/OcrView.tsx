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
  Eye,
  EyeOff,
  AlertCircle,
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
import { soundEffects } from '../../utils/soundEffects';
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
  initialOcrText?: string | null;
  onClearInitialOcrText?: () => void;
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
  initialOcrText,
  onClearInitialOcrText,
}: OcrViewProps) => {
  const [ocrText, setOcrText] = useState('');
  const [translatedText, setTranslatedText] = useState('');

  // Preload text transferred from History or external action
  useEffect(() => {
    if (initialOcrText) {
      setOcrText(initialOcrText);
      onClearInitialOcrText?.();
    }
  }, [initialOcrText, onClearInitialOcrText]);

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
    ...dynamicOcrEngines
      .filter(
        (d) =>
          d.enabled &&
          !d.id.toLowerCase().includes('template') &&
          !d.id.toLowerCase().includes('example') &&
          d.id !== 'google_vision_free'
      )
      .map((d) => ({
        id: d.id,
        label: d.name,
        tag: 'Wtyczka',
      })),
  ];

  const ocrEnginesList = useMemo(() => [
    {
      id: 'windows_ocr',
      label: 'Windows OCR',
      desc: 'Natywny WinRT offline',
      unreadyReason: 'Niedostępny',
      tag: 'Offline',
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
    },
    {
      id: 'google_free',
      label: 'Google Free',
      desc: 'Szybki endpoint API',
      unreadyReason: 'Wymaga połączenia z siecią',
      tag: 'Web Free',
      badgeStyle: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
      hasCaptcha: true,
    },
    {
      id: 'tesseract',
      label: 'Tesseract',
      desc: 'Lokalny binarny silnik',
      unreadyReason: 'Brak tesseract.exe (ustaw w Ustawieniach)',
      tag: 'Offline',
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
    },
    {
      id: 'rapid_ocr',
      label: 'RapidOCR',
      desc: 'ONNX Runtime',
      unreadyReason: 'Wymaga Python / biblioteki rapidocr',
      tag: 'Offline',
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
    },
    {
      id: 'baidu',
      label: 'Baidu AIP',
      desc: 'REST API Chiny',
      unreadyReason: 'Brak klucza API (podaj w Ustawieniach)',
      tag: 'Klucz API',
      badgeStyle: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
      hasCaptcha: false,
    },
    {
      id: 'capture2text',
      label: 'Capture2Text',
      desc: 'Narzędzie zewnętrzne',
      unreadyReason: 'Brak Capture2Text_CLI.exe (podaj w Ustawieniach)',
      tag: 'Offline',
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
    },
    ...dynamicOcrEngines
      .filter(
        (d) =>
          d.enabled &&
          !d.id.toLowerCase().includes('template') &&
          !d.id.toLowerCase().includes('example') &&
          d.id !== 'google_vision_free'
      )
      .map((d) => ({
        id: d.id,
        label: d.name,
        desc: d.description || 'Wtyczka OCR',
        unreadyReason: 'Wtyczka wyłączona',
        tag: 'Wtyczka',
        badgeStyle: 'bg-violet-500/15 text-violet-400 border-violet-500/25',
        hasCaptcha: false,
      })),
  ], [dynamicOcrEngines]);

  // OCR Engines Availability State (checks actual EXE presence and API credentials)
  const [ocrAvailability, setOcrAvailability] = useState<Record<string, boolean>>(() => ({
    windows_ocr: true,
    google_free: true,
    rapid_ocr: true,
    tesseract: Boolean(settings.ocr.tesseract_exe_path?.trim()),
    capture2text: Boolean(settings.ocr.capture2text_exe_path?.trim()),
    baidu: Boolean(settings.ocr.baidu_api_key?.trim() && settings.ocr.baidu_secret_key?.trim()),
  }));

  const [hideUnreadyOcr, setHideUnreadyOcr] = useState<boolean>(() => {
    return localStorage.getItem('ocr_hide_unready') === 'true';
  });

  const toggleHideUnreadyOcr = () => {
    setHideUnreadyOcr((prev) => {
      const next = !prev;
      localStorage.setItem('ocr_hide_unready', String(next));
      return next;
    });
  };

  useEffect(() => {
    api.checkOcrEnginesAvailability()
      .then(setOcrAvailability)
      .catch((err) => {
        console.warn('Backend OCR availability check fallback:', err);
      });
  }, [settings.ocr]);

  const visibleOcrEngines = useMemo(() => {
    if (!hideUnreadyOcr) return ocrEnginesList;
    return ocrEnginesList.filter((engine) => ocrAvailability[engine.id] !== false);
  }, [ocrEnginesList, hideUnreadyOcr, ocrAvailability]);

  const hiddenCount = ocrEnginesList.length - visibleOcrEngines.length;

  // Fallback if currently active single engine is hidden by filter
  useEffect(() => {
    if (hideUnreadyOcr && ocrAvailability[activeSingleOcrEngine] === false) {
      const firstReady = ocrEnginesList.find((e) => ocrAvailability[e.id] !== false);
      if (firstReady && firstReady.id !== activeSingleOcrEngine) {
        setActiveSingleOcrEngine(firstReady.id);
      }
    }
  }, [hideUnreadyOcr, ocrAvailability, activeSingleOcrEngine, ocrEnginesList]);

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
  const isRecordingRef = useRef(isRecording);
  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);

  const [audioVolume, setAudioVolume] = useState(0);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const isDictationHotKeyTriggered = useRef(false);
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

  const startVoiceRecording = async (isDictationMode: boolean = false) => {
    isDictationHotKeyTriggered.current = isDictationMode;
    setIsRecording(true);
    setRecordingSeconds(0);
    soundEffects.playRecordStart();

    const initialStatus = isDictationMode
      ? '🎤 Dyktowanie w toku... Mów do mikrofonu (naciśnij skrót ponownie, aby wkleić).'
      : 'Nasłuchiwanie mikrofonu... Mów teraz.';
    setStatusMessage(initialStatus);

    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
    }
    recordingTimerRef.current = window.setInterval(() => {
      setRecordingSeconds((prev) => {
        const next = prev + 1;
        setStatusMessage(
          isDictationMode
            ? `🎤 Dyktowanie do aktywnego okna (${next}s)... Mów teraz`
            : `Dyktowanie z mikrofonu (${next}s)...`
        );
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
        soundEffects.playErrorTone();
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
      soundEffects.playErrorTone();
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
      setStatusMessage(`Błąd dostępu do mikrofonu: ${err}`);
    }
  };

  const stopVoiceRecording = async (customMessage?: string) => {
    soundEffects.playRecordStop();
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
      const vadOptions = {
        enabled: settings.speech?.vad_enabled ?? true,
        threshold: settings.speech?.vad_threshold ?? 0.015,
      };
      const { base64, durationSec, hasSpeech, rawDurationSec } = await recorder.stop(vadOptions);

      if (!hasSpeech) {
        soundEffects.playErrorTone();
        setStatusMessage(
          `Nie wykryto mowy w nagraniu (${rawDurationSec.toFixed(1)}s ciszy/szumu - VAD odrzucił puste audio).`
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
        setStatusMessage('Nie wykryto tekstu mowy w nagraniu.');
        setIsLoading(false);
        isDictationHotKeyTriggered.current = false;
        return;
      }

      soundEffects.playSuccessChime();
      setOcrText((prev) => (prev.trim() ? `${prev.trim()}\n${trimmed}` : trimmed));
      setStatusMessage(`Rozpoznano mowę (${durationSec.toFixed(1)}s): ${trimmed.substring(0, 35)}...`);

      if (settings.speech?.auto_translate) {
        await runTranslation(trimmed);
      }

      // If triggered by dictation hotkey or auto-paste is enabled, paste into the active window!
      const shouldPaste = isDictationHotKeyTriggered.current || settings.speech?.auto_paste_active_window;
      if (shouldPaste) {
        try {
          await api.pasteTextToActiveWindow(trimmed);
          setStatusMessage(`Wklejono tekst pod kursor w aktywnym oknie! (${trimmed.substring(0, 30)}...)`);
        } catch (pasteErr) {
          console.warn('Błąd automatycznego wklejania do aktywnego okna:', pasteErr);
        }
      }
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      setStatusMessage(`Błąd transkrypcji mowy: ${err}`);
    } finally {
      setIsLoading(false);
      isDictationHotKeyTriggered.current = false;
    }
  };

  const toggleVoiceRecording = () => {
    if (isRecording) {
      stopVoiceRecording();
    } else {
      startVoiceRecording(false);
    }
  };

  // Sync ref functions for global listeners
  const startVoiceRecordingRef = useRef(startVoiceRecording);
  const stopVoiceRecordingRef = useRef(stopVoiceRecording);
  useEffect(() => {
    startVoiceRecordingRef.current = startVoiceRecording;
    stopVoiceRecordingRef.current = stopVoiceRecording;
  });

  // Global dictation hotkey listener (Dictate & Paste to active window)
  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    listen('trigger-dictation-toggle', () => {
      if (isRecordingRef.current) {
        stopVoiceRecordingRef.current();
      } else {
        startVoiceRecordingRef.current(true);
      }
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, []);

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
        soundEffects.playShutterSound();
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
        soundEffects.playShutterSound();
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
      soundEffects.playShutterSound();
      const ocrMs = Math.round(performance.now() - t0);
      setPerfMetrics((prev) => ({ ...prev, ocrMs }));
      await handleOcrResult(res.recognized_text, res.image_base64, ocrMs, res.multi_results, res.bounds);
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
      await runTranslation(recognized, bounds);
    } else {
      soundEffects.playSuccessChime();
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
        soundEffects.playSuccessChime();

        onAddHistory({
          type: 'ocr',
          source_text: text,
          translated_text: firstSuccess ? firstSuccess.text : 'Multi-Engine',
          provider: `Multi (${results.map((r) => r.provider).join(', ')})`,
          source_lang: settings.translation.source_language,
          target_lang: settings.translation.target_language,
        });
      } catch (err: unknown) {
        soundEffects.playErrorTone();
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
      soundEffects.playSuccessChime();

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
      soundEffects.playErrorTone();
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

            <div className="flex items-center gap-1.5">
              {/* Filter Button: Only Configured / All */}
              <button
                type="button"
                onClick={toggleHideUnreadyOcr}
                className={`px-2 py-1 rounded-md text-xs font-medium border flex items-center gap-1.5 transition-all cursor-pointer ${
                  hideUnreadyOcr
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35 shadow-xs'
                    : 'bg-[var(--bg)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]'
                }`}
                title={
                  hideUnreadyOcr
                    ? `Ukryto ${hiddenCount} nieskonfigurowanych silników. Kliknij, aby pokazać wszystkie.`
                    : 'Ukryj silniki OCR wymagające konfiguracji (brak pliku exe lub klucza API)'
                }
              >
                {hideUnreadyOcr ? <EyeOff size={12} /> : <Eye size={12} />}
                <span>{hideUnreadyOcr ? 'Tylko gotowe' : 'Wszystkie'}</span>
                {hideUnreadyOcr && hiddenCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/25 text-emerald-300 text-[10px] font-bold">
                    -{hiddenCount}
                  </span>
                )}
              </button>

              {/* Segmented Mode Switch: Single vs Multi-Engine */}
              <div className="inline-flex p-0.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs">
                <button
                  type="button"
                  onClick={() => handleToggleMultiOcr(false)}
                  className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 font-medium ${
                    !isMultiOcr
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title="Pojedynczy silnik OCR (szybki, standardowy)"
                >
                  <span>Single</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleMultiOcr(true)}
                  className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 font-medium ${
                    isMultiOcr
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title="Porównanie współbieżne wielu silników OCR"
                >
                  <span>Multi</span>
                  {isMultiOcr && (
                    <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-[10px]">
                      {selectedMultiOcrEngines.length}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="settings-card-body flex-1 flex flex-col justify-between gap-3">
            <div className="text-[11px] text-[var(--fg-dim)] flex items-center justify-between">
              <span>{isMultiOcr ? 'Wybierz silniki do równoległego porównania:' : 'Wybierz aktywny silnik OCR:'}</span>
              <span className="font-semibold text-[var(--accent)]">
                {isMultiOcr
                  ? `${selectedMultiOcrEngines.length}/6 aktywnych`
                  : getOcrDisplayName(activeSingleOcrEngine)}
              </span>
            </div>

            {/* OCR Engines 2-Column Grid */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              {visibleOcrEngines.map((engine) => {
                const isSelected = isMultiOcr
                  ? selectedMultiOcrEngines.includes(engine.id)
                  : activeSingleOcrEngine === engine.id;
                const isReady = ocrAvailability[engine.id] !== false;

                return (
                  <div
                    key={engine.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (isMultiOcr) {
                        toggleMultiOcrEngine(engine.id);
                      } else {
                        setActiveSingleOcrEngine(engine.id);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (isMultiOcr) {
                          toggleMultiOcrEngine(engine.id);
                        } else {
                          setActiveSingleOcrEngine(engine.id);
                        }
                      }
                    }}
                    className={`group relative flex items-center gap-2.5 p-2 rounded-xl border transition-all cursor-pointer select-none text-left ${
                      isSelected
                        ? 'bg-[var(--accent)]/10 border-[var(--accent)] shadow-xs ring-1 ring-[var(--accent)]/40'
                        : isReady
                        ? 'bg-[var(--control-bg)]/40 border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-hover)]/70'
                        : 'bg-[var(--control-bg)]/20 border-dashed border-[var(--border)]/70 opacity-75 hover:opacity-100 hover:border-amber-500/40'
                    }`}
                  >
                    {/* Brand Icon Container */}
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--bg)] border border-[var(--border)]/60 shadow-xs">
                      <EngineIcon id={engine.id} size={16} />
                    </div>

                    {/* Engine Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1 leading-tight">
                        <span className="font-semibold text-[12px] text-[var(--fg-heading)] truncate">
                          {engine.label}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {engine.hasCaptcha && (
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                try {
                                  await api.openGoogleCaptchaResolver('online');
                                  setStatusMessage('Otwarto lekki Mini-Resolver reCAPTCHA. Po kliknięciu okno zamknie się samo.');
                                } catch (err) {
                                  setStatusMessage(`Błąd: ${err}`);
                                }
                              }}
                              className="p-1 rounded text-[var(--fg-dim)] hover:text-[var(--accent)] hover:bg-[var(--accent)]/15 transition-all"
                              title="Rozwiąż Google reCAPTCHA (gdy Google zwraca błąd 429 lub weryfikację)"
                            >
                              <ShieldCheck size={12} color="var(--accent)" />
                            </button>
                          )}
                          {isReady ? (
                            <span className={`text-[9px] font-medium px-1.5 py-0.2 rounded-full border leading-normal ${engine.badgeStyle}`}>
                              {engine.tag}
                            </span>
                          ) : (
                            <span
                              className="text-[9px] font-medium px-1.5 py-0.2 rounded-full border bg-amber-500/15 text-amber-400 border-amber-500/25 flex items-center gap-1"
                              title={engine.unreadyReason}
                            >
                              <AlertCircle size={9} /> Brak konfig.
                            </span>
                          )}
                        </div>
                      </div>
                      <span
                        className={`text-[10.5px] block truncate mt-0.5 ${
                          isReady ? 'text-[var(--fg-dim)] opacity-85' : 'text-amber-400/80 font-medium'
                        }`}
                        title={!isReady ? engine.unreadyReason : engine.desc}
                      >
                        {!isReady ? engine.unreadyReason : engine.desc}
                      </span>
                    </div>

                    {/* Custom Selection Indicator */}
                    <div className="shrink-0 pl-0.5">
                      {isMultiOcr ? (
                        <div
                          className={`w-4 h-4 rounded border flex items-center justify-center transition-all ${
                            isSelected
                              ? 'bg-[var(--accent)] border-[var(--accent)] text-white shadow-xs'
                              : 'border-[var(--border-strong)] bg-transparent opacity-40 group-hover:opacity-70'
                          }`}
                        >
                          {isSelected && <Check size={11} strokeWidth={3} />}
                        </div>
                      ) : (
                        <div
                          className={`w-4 h-4 rounded-full border flex items-center justify-center transition-all ${
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white shadow-xs'
                              : 'border-[var(--border-strong)] bg-transparent opacity-40 group-hover:opacity-70'
                          }`}
                        >
                          {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Hint bar when unconfigured engines are hidden */}
            {hideUnreadyOcr && hiddenCount > 0 && (
              <div className="text-[11px] text-[var(--fg-dim)] bg-[rgba(0,0,0,0.18)] px-2.5 py-1.5 rounded-lg border border-[var(--border)]/60 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <EyeOff size={12} className="text-emerald-400" />
                  <span>Ukryto {hiddenCount} {hiddenCount === 1 ? 'nieskonfigurowany silnik' : 'nieskonfigurowane silniki'}</span>
                </span>
                <button
                  type="button"
                  onClick={toggleHideUnreadyOcr}
                  className="text-[var(--accent)] hover:underline font-medium cursor-pointer"
                >
                  Pokaż wszystkie
                </button>
              </div>
            )}

            {/* Last OCR Area Mode Selection */}
            <div className="pt-2.5 border-t border-[var(--border)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-heading)] shrink-0">
                <Crop size={14} color="var(--accent)" />
                <span>Obszar ROI:</span>
              </div>
              <div className="inline-flex p-0.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs">
                {(
                  [
                    { mode: 'off', label: 'Zaznacz', title: 'Zaznacz celownikiem nowy obszar za każdym razem' },
                    { mode: 'on', label: 'Zapisz nowy', title: 'Zaznacz celownikiem i zapamiętaj jako domyślny obszar' },
                    { mode: 'saved', label: 'Użyj zapisany', title: 'Błyskawiczny OCR z ostatnio zapisanego obszaru ekranu' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.mode}
                    type="button"
                    title={item.title}
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        ocr: { ...settings.ocr, last_ocr_area_mode: item.mode },
                      })
                    }
                    className={`px-2.5 py-1 rounded-md text-[11px] transition-all font-medium ${
                      settings.ocr.last_ocr_area_mode === item.mode
                        ? 'bg-[var(--accent)] text-white shadow-xs'
                        : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                    }`}
                  >
                    {item.label}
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
