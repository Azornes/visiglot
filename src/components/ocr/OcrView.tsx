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
  Plus,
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
  AlertTriangle,
  Zap,
  Sliders,
  Info,
  RefreshCw,
  X,
  Search,
  Unlink,
  Terminal,
  Cpu,
  ScrollText,
  MessageSquare,
} from 'lucide-react';
import { logger } from '../../services/logger';
import type {
  AppSettings,
  ClipboardCapturedPayload,
  DynamicOcrInfo,
  DynamicTranslatorInfo,
  FullScreenCaptureResult,
  HookProcessInfo,
  HookStatus,
  MultiOcrResult,
  MultiTranslationResult,
  ScreenBounds,
  DetectedLine,
  TextColorProfile,
  TextHookEventPayload,
} from '../../types';
import { api } from '../../api/tauri';
import { AudioRecorder, isWebSpeechSupported, startWebSpeechRecognition } from '../../utils/audioRecorder';
import { soundEffects } from '../../utils/soundEffects';
import { LanguageSelect } from '../common/LanguageSelect';
import { SearchableSelect, type SearchableSelectGroup } from '../common/SearchableSelect';
import { EngineIcon } from '../common/EngineIcons';
import { getLanguageDisplayName, loadLanguagePresets, type LanguagePreset } from '../../utils/languages';
import { getOcrDisplayName, getOcrMeta, getTranslatorDisplayName, getTranslatorMeta, groupTranslators } from '../../utils/engineCategories';
import { ScreenSelectorModal } from './ScreenSelectorModal';
import { LanguagePresetsModal } from './LanguagePresetsModal';

interface OcrViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onAddHistory: (item: OcrItemHistory) => void;
  onStatusChange?: (status: string) => void;
  initialOcrText?: string | null;
  onClearInitialOcrText?: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info', details?: unknown) => void;
  onOpenLogViewer?: () => void;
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
  onShowToast,
  onOpenLogViewer,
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
  const [statusMessage, setStatusMessageState] = useState('Gotowy do pracy');

  const setStatusMessage = (msg: string) => {
    setStatusMessageState(msg);
    if (msg.startsWith('Błąd') || msg.includes('Błąd:') || msg.includes('Error:')) {
      logger.error('OCR', msg);
      onShowToast?.(msg, 'error');
    }
  };

  useEffect(() => {
    onStatusChange?.(statusMessage || 'Gotowy do pracy');
  }, [statusMessage, onStatusChange]);

  const [copiedOcr, setCopiedOcr] = useState(false);
  const [copiedTrans, setCopiedTrans] = useState(false);
  const [copiedMultiProvider, setCopiedMultiProvider] = useState<string | null>(null);

  // Language presets state and real-time synchronization
  const [languagePresets, setLanguagePresets] = useState<LanguagePreset[]>(() => loadLanguagePresets());
  const [showPresetModal, setShowPresetModal] = useState(false);

  useEffect(() => {
    const handler = (e: Event) => {
      const customEvent = e as CustomEvent<LanguagePreset[]>;
      if (customEvent.detail) {
        setLanguagePresets(customEvent.detail);
      }
    };
    window.addEventListener('language-presets-updated', handler);
    return () => window.removeEventListener('language-presets-updated', handler);
  }, []);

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
      supportsInPlace: true,
    },
    {
      id: 'google_free',
      label: 'Google Free',
      desc: 'Szybki endpoint API',
      unreadyReason: 'Wymaga połączenia z siecią',
      tag: 'Web Free',
      badgeStyle: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
      hasCaptcha: true,
      supportsInPlace: true,
    },
    {
      id: 'tesseract',
      label: 'Tesseract',
      desc: 'Lokalny binarny silnik',
      unreadyReason: 'Brak tesseract.exe (ustaw w Ustawieniach)',
      tag: 'Offline',
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
      supportsInPlace: false,
    },
    {
      id: 'rapid_ocr',
      label: 'RapidOCR',
      desc: 'ONNX Runtime',
      unreadyReason: 'Wymaga Python / biblioteki rapidocr',
      tag: 'Offline',
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
      supportsInPlace: false,
    },
    {
      id: 'baidu',
      label: 'Baidu AIP',
      desc: 'REST API Chiny',
      unreadyReason: 'Brak klucza API (podaj w Ustawieniach)',
      tag: 'Klucz API',
      badgeStyle: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
      hasCaptcha: false,
      supportsInPlace: false,
    },
    {
      id: 'capture2text',
      label: 'Capture2Text',
      desc: 'Narzędzie zewnętrzne',
      unreadyReason: 'Brak Capture2Text_CLI.exe (podaj w Ustawieniach)',
      tag: 'Offline',
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
      supportsInPlace: false,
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
        supportsInPlace: d.id === 'google_vision_free',
      })),
  ], [dynamicOcrEngines]);

  const isCurrentInPlaceSupported = useMemo(() => {
    if (isMultiOcr) {
      return selectedMultiOcrEngines.some(
        (id) => id === 'windows_ocr' || id === 'google_free' || id === 'google_vision'
      );
    }
    return ['windows_ocr', 'google_free', 'google_vision'].includes(activeSingleOcrEngine);
  }, [isMultiOcr, selectedMultiOcrEngines, activeSingleOcrEngine]);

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
        icon: <EngineIcon id="google" size={14} />,
        options: [
          {
            value: 'GoogleFree',
            label: 'Google Translate',
            description: 'Darmowy endpoint webowy, ultra-szybki',
            badge: '.DLL',
            badgeType: 'dll',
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
        icon: <EngineIcon id="deepl" size={14} />,
        options: [
          {
            value: 'DeepL',
            label: 'DeepL API',
            description: 'Najwyższa jakość tłumaczeń (Free / Pro)',
            badge: '.DLL',
            badgeType: 'dll',
            iconId: 'deepl',
            keywords: ['deepl', 'api', 'tlumacz', 'pro'],
          },
          {
            value: 'Grok',
            label: 'Grok API (x.ai)',
            description: 'Zaawansowany model językowy x.ai',
            badge: '.DLL',
            badgeType: 'dll',
            iconId: 'groq',
            keywords: ['grok', 'xai', 'api'],
          },
          ...apiKeyDynamic.map((t) => ({
            value: t.id,
            label: t.name,
            description: `Zewnętrzne API v${t.version}`,
            badge: 'API KEY',
            badgeType: 'api' as const,
            iconId: t.id,
            keywords: ['api', t.id, t.name],
          })),
        ],
      },
      {
        label: 'Sztuczna Inteligencja (LLM & Offline)',
        icon: <EngineIcon id="custom_llm" size={14} />,
        options: [
          {
            value: 'CustomLLM',
            label: 'OpenAI & Custom LLM',
            description: 'Ollama, LM Studio (100% Offline) oraz chmura OpenAI/Claude',
            badge: '.DLL',
            badgeType: 'dll',
            iconId: 'custom_llm',
            keywords: ['ollama', 'openai', 'llm', 'chatgpt', 'offline', 'lm studio'],
          },
          {
            value: 'Multi',
            label: 'Multi-Translators Pool',
            description: 'Pula agregująca z automatycznym fallbackiem',
            badge: 'POOL',
            badgeType: 'default',
            iconId: 'multi',
            keywords: ['multi', 'pool', 'fallback', 'agregator'],
          },
          ...llmDynamic.map((t) => ({
            value: t.id,
            label: t.name,
            description: `Model LLM v${t.version}`,
            badge: `AI v${t.version}`,
            badgeType: 'dynamic' as const,
            iconId: t.id,
            keywords: ['llm', 'ai', t.id, t.name],
          })),
        ],
      },
      {
        label: 'Inne Opcje',
        icon: <EngineIcon id="disabled" size={14} />,
        options: [
          {
            value: 'Disabled',
            label: 'Wyłączone (Tylko OCR)',
            description: 'Wyłącza automatyczne tłumaczenie tekstu',
            badge: 'WYŁĄCZONE',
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
      onShowToast?.('Pomyślnie rozwiązano reCAPTCHA! Sesja Google Vision aktywna.', 'success');
      logger.info('reCAPTCHA', 'Pomyślnie rozwiązano Google reCAPTCHA. Sesja aktywna.');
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
  const [detectedLines, setDetectedLines] = useState<DetectedLine[]>([]);
  const [detectedColorProfile, setDetectedColorProfile] = useState<TextColorProfile | undefined>();

  // Input source mode
  const [inputMode, setInputMode] = useState<'screen' | 'text' | 'clipboard' | 'voice' | 'game_hook'>('screen');

  // Game Text Hooker state
  const [hookStatus, setHookStatus] = useState<HookStatus>({ is_attached: false });
  const [showHookModal, setShowHookModal] = useState(false);
  const [hookableProcesses, setHookableProcesses] = useState<HookProcessInfo[]>([]);
  const [hookProcessSearch, setHookProcessSearch] = useState('');
  const [isFetchingProcesses, setIsFetchingProcesses] = useState(false);
  const [antiCheatWarningProc, setAntiCheatWarningProc] = useState<HookProcessInfo | null>(null);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<TextHookEventPayload>('text_hook_received', async (event) => {
      const { text, process_name } = event.payload;
      if (!text) return;
      setOcrText(text);
      setStatusMessage(`🎮 Przechwycono z gry [${process_name}]`);

      if (settings.translation.active_provider !== 'Disabled') {
        try {
          const trans = await api.translateText(
            text,
            settings.translation.source_language,
            settings.translation.target_language,
            settings.translation.active_provider
          );
          setTranslatedText(trans);
          if (settings.translation.game_mode) {
            await api.showGameHud(trans);
          }
        } catch (err) {
          console.error('Błąd automatycznego tłumaczenia tekstu z gry:', err);
        }
      }
    }).then((unsub) => {
      unlisten = unsub;
    });

    api.getTextHookStatus().then(setHookStatus).catch(() => {});

    return () => {
      if (unlisten) unlisten();
    };
  }, [settings.translation]);

  const refreshHookableProcesses = async () => {
    try {
      setIsFetchingProcesses(true);
      const list = await api.getHookableProcesses();
      setHookableProcesses(list);
    } catch (err) {
      console.error('Błąd pobierania procesów:', err);
      setStatusMessage(`Błąd pobierania procesów gier: ${err}`);
    } finally {
      setIsFetchingProcesses(false);
    }
  };

  const handleAttachProcess = async (proc: HookProcessInfo) => {
    try {
      await api.attachTextHook(proc.pid, proc.name);
      const status = await api.getTextHookStatus();
      setHookStatus(status);
      setShowHookModal(false);
      setStatusMessage(`🟢 Podłączono do gry: ${proc.name} (PID: ${proc.pid})`);
    } catch (err) {
      console.error('Błąd podłączania pod proces:', err);
      setStatusMessage(`Błąd podłączania: ${err}`);
    }
  };

  const handleDetachProcess = async () => {
    try {
      await api.detachTextHook();
      setHookStatus({ is_attached: false });
      setStatusMessage('⚪ Odłączono od procesu gry.');
    } catch (err) {
      console.error('Błąd odłączania:', err);
    }
  };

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
        await handleOcrResult(
          res.recognized_text,
          res.image_base64,
          ocrMs,
          res.multi_results,
          res.bounds,
          res.lines,
          res.color_profile
        );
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
        await handleOcrResult(
          res.recognized_text,
          res.image_base64,
          ocrMs,
          res.multi_results,
          res.bounds,
          res.lines,
          res.color_profile
        );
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
      await handleOcrResult(
        res.recognized_text,
        res.image_base64,
        ocrMs,
        res.multi_results,
        res.bounds,
        res.lines,
        res.color_profile
      );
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
    bounds?: ScreenBounds,
    lines?: DetectedLine[],
    colorProfile?: TextColorProfile
  ) => {
    if (bounds) {
      setHudCoords(bounds);
    }
    if (lines) {
      setDetectedLines(lines);
    }
    if (colorProfile) {
      setDetectedColorProfile(colorProfile);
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
      await runTranslation(recognized, bounds, lines, colorProfile);
    } else {
      soundEffects.playSuccessChime();
      setStatusMessage(
        isMultiOcr && multiResults?.length
          ? `Multi-OCR zakończone (${multiResults.length} silników, ${ocrMs}ms)`
          : `OCR zakończony sukcesem ${ocrMs ? `(${ocrMs}ms)` : ''}`
      );
      if (settings.translation.game_mode) {
        api.showGameHud(
          recognized,
          hudCoords.x,
          hudCoords.y,
          hudCoords.width,
          hudCoords.height,
          settings.translation.game_hud_mode || 'inplace',
          lines || detectedLines,
          colorProfile || detectedColorProfile
        ).catch(console.error);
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

  const translateLineSmart = async (
    rawText: string,
    sourceLang: string,
    targetLang: string
  ): Promise<string> => {
    const trimmed = rawText.trim();
    if (!trimmed) return rawText;

    // 1. Language bypass: If target is Polish and text already contains Polish diacritics, keep unchanged!
    if (targetLang.toLowerCase().startsWith('pl') && /[ąćęłńóśźż]/i.test(trimmed)) {
      return trimmed;
    }

    // 1b. Language bypass: If text is already in Polish, keep unchanged!
    // Catches Polish prose, sentences, and website metadata even if English OCR stripped diacritics.
    const isPolishProse =
      /\b(?:jestem|jest|nie|jak|ale|oraz|przez|tylko|które|ktore|który|ktory|których|ktorych|będzie|bedzie|może|moze|kiedy|tutaj|teraz|bardzo|został|zostala|zostalo|według|wedlug|pracy|pracować|człowiek|roboty|odpowiedzi|odpowiedź|udostępnij|udostepnij|zgłoś|zglos|obserwuj|wspierający|wspierajacy|użytkownik|uzytkownik|zamknięte|zamkniete|poprawiony|sezon|odcinków|odcinkow|gatunek|premiera|produkcja|malowniczym|miejscu|komisariatu|śmierć|smierc|raju|przeglądaj|przegladaj)\b/i.test(trimmed);

    if (targetLang.toLowerCase().startsWith('pl') && isPolishProse) {
      return trimmed;
    }

    // 2. Pure literal handles, relative file paths, domains, dotfiles, code folders, versions, query filters
    const isPureHandle =
      /^r\/\s*[A-Za-z0-9_]+$/i.test(trimmed) ||
      /^u\/\s*[A-Za-z0-9_]+$/i.test(trimmed) ||
      /^@[A-Za-z0-9_]+$/i.test(trimmed) ||
      /^#[A-Za-z0-9_]+$/i.test(trimmed) ||
      /^https?:\/\/\S+$/i.test(trimmed) ||
      /^\.[A-Za-z0-9_-]+$/.test(trimmed) ||
      /^[A-Za-z0-9_.-]+\/$/i.test(trimmed) || // Single directory names (agents/, skills/, runners/)
      /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/i.test(trimmed) || // Relative repo file paths (docs/troubleshooting/..., public/release-notes)
      /^(?:https?:\/\/)?(?:[A-Za-z0-9_-]+\.)+[A-Za-z]{2,}(?::\d+)?(?:\/\S*)?$/i.test(trimmed) || // Domains/URLs (handy.computer, github.com)
      /^[A-Za-z0-9_.-]+\s*\.\s*(?:com|org|net|io|rs|ts|tsx|js|py|html|png|jpg|mp4|exe|dll|json|toml|lock|md|txt|svg|css|sh|bat|ya?ml|ini|cfg)$/i.test(trimmed) ||
      /^(?:src|tests|docs|tools|scripts|crates|packages|dist|build|target|bin|lib|src-tauri|tauri|cargo|rustc|handy|cjpais|agents|skills|runners|automations|webhooks|scorers|benchmarks)$/i.test(trimmed) ||
      /^(?:ShareX|Handy|Wikipedia|Google|Asus|ROG|Ryzen|Intel|NVIDIA|CapCut|Pathogenic|Singularity|GeminiPRO|GeminiAI|GitHub|YAML)$/i.test(trimmed) ||
      /^v?\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9_.-]+)?$/i.test(trimmed) || // Version strings (v0.10.0, 0.10.0)
      /^(?:(?:is|state|author|assignee|label|milestone|type|repo|org|project):[A-Za-z0-9_.-]+\s*)+$/i.test(trimmed) || // Search queries (is:issue state:open)
      /^[a-z]+(?:[A-Z][a-z0-9]+)+[.:;]?$/.test(trimmed) || // camelCase code identifiers (schemaVersion, mcpServers, cloudProviders, roleArn, agentDefaults, warpId)
      /^[a-z0-9]+(?:-[a-z0-9]+)+[.:;]?$/i.test(trimmed) || // kebab-case identifiers (web-server-factory, web-factory, web-server, web-client)
      /^[A-Z0-9_]{3,}[.:;]?$/.test(trimmed) || // SCREAMING_SNAKE_CASE (DEPLOY_API_TOKEN, YOUR_MCP_SERVER_ID, YAML)
      /^arn:[a-z0-9-]+:[a-z0-9-]+:.*$/i.test(trimmed) || // AWS ARN
      /^(?:schemaVersion|mcpServers|cloudProviders|roleArn|agentDefaults|warpId|warpld|repositories|secrets|integrations|alias|sentry|aws)[.:;]?$/i.test(trimmed) || // Code keys / config sections
      /^[-•]?\s*[A-Za-z0-9_.-]+(?:\s*[:;=~•-]\s*|\s+)[A-Za-z0-9_./:-]+$/.test(trimmed); // Single-token key-value code pairs or bullet items

    if (isPureHandle) {
      return trimmed;
    }

    // 2b. Already Polish UI strings or search engine breadcrumbs (prevents translating Polish to Polish)
    if (
      /^t[i|ł]umaczenie strony/i.test(trimmed) ||
      /^wi[e|ę]cej wynik[o|ó]w/i.test(trimmed) ||
      /^wy[s|ś]wietl/i.test(trimmed) ||
      /^do[l|ł][a|ą]cz$/i.test(trimmed) ||
      /^(?:wszystkie|obejrzane|nowość|nowosc)$/i.test(trimmed) ||
      /^\d+[\s\d,.]*\s*(?:tys|mln|mld)\.?\s*(?:wyświetleń|subskrybentów|kontrybucji|gości)?/i.test(trimmed)
    ) {
      return trimmed;
    }

    // 3. Pure punctuation, numbers, timestamps, durations (e.g. "2019-10-01 00:50:08", "40:38", "37:55", "108.78 GB", "1 - 28", "133 razy")
    if (
      !/[A-Za-z\p{L}]/u.test(trimmed) ||
      /^\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}(?::\d{2})?)?$/.test(trimmed) ||
      /^\d{1,2}:\d{2}(?::\d{2})?$/.test(trimmed)
    ) {
      return trimmed;
    }

    // 4. Software UI dictionary for idiomatic developer and community terminology
    if (targetLang.toLowerCase().startsWith('pl')) {
      const devUiMap: Record<string, string> = {
        'report': 'Zgłoś',
        'reply': 'Odpowiedz',
        'share': 'Udostępnij',
        'comment': 'Komentuj',
        'comments': 'Komentarze',
        'site news': 'Aktualności serwisu',
        'more articles': 'Więcej artykułów',
        'upload': 'Prześlij',
        'collections': 'Kolekcje',
        'mods': 'Mody',
        'mod': 'Mod',
        'games': 'Gry',
        'game': 'Gra',
        'community': 'Społeczność',
        'supporter': 'Wspierający',
        'member': 'Użytkownik',
        'premium': 'Premium',
        'account closed': 'Konto zamknięte',
        'changelog': 'Historia zmian',
        'downloads': 'Pobieranie',
        'screenshots': 'Zrzuty ekranu',
        'about': 'O projekcie',
        'a bo ut': 'O projekcie',
        'new issue': 'Nowe zgłoszenie',
        'open': 'Otwarte',
        'opm': 'Otwarte',
        'closed': 'Zamknięte',
        'author': 'Autor',
        'labels': 'Etykiety',
        'milestones': 'Kamienie milowe',
        'assignees': 'Przypisani',
        'newest': 'Najnowsze',
        'oldest': 'Najstarsze',
        'dismiss': 'Odrzuć',
        'views': 'Widoki',
        'view': 'Widok',
        'mentioned': 'Wspomniane',
        'assigned to me': 'Przypisane do mnie',
        'created by me': 'Utworzone przeze mnie',
        'recent activity': 'Ostatnia aktywność',
        'fork': 'Fork',
        'forks': 'Forki',
        'pull requests': 'Pull requesty',
        'pull request': 'Pull request',
        'issues': 'Zgłoszenia',
        'issue': 'Zgłoszenie',
        'actions': 'Akcje',
        'insights': 'Statystyki',
        'security': 'Bezpieczeństwo',
        'discussions': 'Dyskusje',
        'projects': 'Projekty',
        'code': 'Kod',
        '<> code': '<> Kod',
        '< code': '< Kod',
        'przeg ląd aj': 'Przeglądaj',
        'przegladaj': 'Przeglądaj',
        'przeglądaj': 'Przeglądaj',
        'public': 'Publiczny',
        'stars': 'Gwiazdki',
        'star': 'Gwiazdka',
        'watching': 'Obserwowane',
        'watch': 'Obserwuj',
        'releases': 'Wydania',
        'release': 'Wydanie',
        'tags': 'Tagi',
        'tag': 'Tag',
        'branches': 'Gałęzie',
        'branch': 'Gałąź',
        'commits': 'Commity',
        'commit': 'Commit',
        'overview': 'Przegląd',
        'packages': 'Pakiety',
        'repositories': 'Repozytoria',
        'repository': 'Repozytorium',
        'add file': 'Dodaj plik',
        'go to file': 'Przejdź do pliku',
        'latest': 'Najnowsze',
      };
      const lower = trimmed.toLowerCase();
      if (devUiMap[lower]) {
        return devUiMap[lower];
      }
      const countMatch = trimmed.match(/^([A-Za-z\s]+)\s+(\d+(?:[.,]\d+)?[kKmM]?)$/);
      if (countMatch) {
        const word = countMatch[1].trim().toLowerCase();
        const num = countMatch[2];
        if (devUiMap[word]) {
          return `${devUiMap[word]} ${num}`;
        }
      }
    }

    // 4. Lines starting with a handle followed by text (e.g. "r/GeminiPRO 360 members", "u/silvxxz OP • 14 godz. temu")
    const handlePrefixMatch = trimmed.match(/^((?:r|u)\/[A-Za-z0-9_]+|@[A-Za-z0-9_]+)\s+(.+)$/i);
    if (handlePrefixMatch) {
      const handle = handlePrefixMatch[1];
      const rest = handlePrefixMatch[2];
      try {
        const restTrans = await api.translateText(rest, sourceLang, targetLang);
        return `${handle} ${restTrans.trim() || rest}`;
      } catch {
        return trimmed;
      }
    }

    // 5. General translation
    try {
      const trans = await api.translateText(trimmed, sourceLang, targetLang);
      return trans.trim() || trimmed;
    } catch {
      return trimmed;
    }
  };

  async function runTranslation(
    text: string,
    overrideBounds?: ScreenBounds,
    overrideLines?: DetectedLine[],
    overrideColorProfile?: TextColorProfile
  ) {
    if (!text || !text.trim()) {
      setStatusMessage('Brak tekstu do przetłumaczenia');
      return;
    }

    const coords = overrideBounds || hudCoords;
    const linesToUse = overrideLines || detectedLines;
    const colorProfileToUse = overrideColorProfile || detectedColorProfile;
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
            let enrichedLines = linesToUse;
            if (linesToUse && linesToUse.length > 1) {
              try {
                enrichedLines = await Promise.all(
                  linesToUse.map(async (l) => {
                    const trimmed = l.text.trim();
                    if (!trimmed) return l;
                    try {
                      const lTrans = await translateLineSmart(
                        trimmed,
                        settings.translation.source_language,
                        settings.translation.target_language
                      );
                      return { ...l, translated_text: lTrans.trim() || l.text };
                    } catch {
                      return { ...l, translated_text: l.text };
                    }
                  })
                );
              } catch {
                enrichedLines = linesToUse;
              }
            } else if (linesToUse && linesToUse.length === 1) {
              enrichedLines = [{ ...linesToUse[0], translated_text: firstSuccess.text }];
            }

            api.showGameHud(
              firstSuccess.text,
              coords.x,
              coords.y,
              coords.width,
              coords.height,
              settings.translation.game_hud_mode || 'inplace',
              enrichedLines,
              colorProfileToUse
            ).catch(console.error);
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
        let enrichedLines = linesToUse;
        if (linesToUse && linesToUse.length > 1) {
          try {
            enrichedLines = await Promise.all(
              linesToUse.map(async (l) => {
                const trimmed = l.text.trim();
                if (!trimmed) return l;
                try {
                  const lTrans = await translateLineSmart(
                    trimmed,
                    settings.translation.source_language,
                    settings.translation.target_language
                  );
                  return { ...l, translated_text: lTrans.trim() || l.text };
                } catch {
                  return { ...l, translated_text: l.text };
                }
              })
            );
          } catch {
            enrichedLines = linesToUse;
          }
        } else if (linesToUse && linesToUse.length === 1) {
          enrichedLines = [{ ...linesToUse[0], translated_text: trans }];
        }

        api.showGameHud(
          trans,
          coords.x,
          coords.y,
          coords.width,
          coords.height,
          settings.translation.game_hud_mode || 'inplace',
          enrichedLines,
          colorProfileToUse
        ).catch(console.error);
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
    <div className="flex flex-col h-full overflow-y-auto p-3 gap-2.5">
      {/* Interactive Selection Canvas Modal */}
      {captureModalData && (
        <ScreenSelectorModal
          captureData={captureModalData}
          onSelect={handleRegionSelected}
          onCancel={() => setCaptureModalData(null)}
        />
      )}

      {/* Top 3 Cards in High-Density Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 items-stretch">
        {/* Card 1: OCR Engines */}
        <div className="dense-card flex flex-col h-full min-w-0">
          <div className="dense-card-header">
            <div className="dense-card-title">
              <Layers size={15} color="var(--accent)" />
              <h3>Silniki OCR</h3>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Filter Button: Only Configured / All */}
              <button
                type="button"
                onClick={toggleHideUnreadyOcr}
                className={`px-1.5 py-0.5 rounded text-[11px] font-medium border flex items-center gap-1 transition-all cursor-pointer ${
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
                {hideUnreadyOcr ? <EyeOff size={11} /> : <Eye size={11} />}
                <span>{hideUnreadyOcr ? 'Gotowe' : 'Wszystkie'}</span>
                {hideUnreadyOcr && hiddenCount > 0 && (
                  <span className="px-1 py-0 rounded-full bg-emerald-500/25 text-emerald-300 text-[9px] font-bold">
                    -{hiddenCount}
                  </span>
                )}
              </button>

              {/* Segmented Mode Switch: Single vs Multi-Engine */}
              <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[11px]">
                <button
                  type="button"
                  onClick={() => handleToggleMultiOcr(false)}
                  className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 font-medium ${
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
                  className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 font-medium ${
                    isMultiOcr
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title="Porównanie współbieżne wielu silników OCR"
                >
                  <span>Multi</span>
                  {isMultiOcr && (
                    <span className="px-1 py-0 rounded-full bg-white/20 text-[9px]">
                      {selectedMultiOcrEngines.length}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
            {/* OCR Engines 2-Column Grid */}
            <div className="grid grid-cols-2 gap-1.5 text-xs">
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
                    title={`${engine.label} - ${!isReady ? engine.unreadyReason : engine.desc}`}
                    className={`group relative flex items-center gap-2 px-2 py-1.5 rounded-lg border transition-all cursor-pointer select-none text-left ${
                      isSelected
                        ? 'bg-[var(--accent)]/10 border-[var(--accent)] shadow-xs ring-1 ring-[var(--accent)]/40'
                        : isReady
                        ? 'bg-[var(--control-bg)]/40 border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-hover)]/70'
                        : 'bg-[var(--control-bg)]/20 border-dashed border-[var(--border)]/70 opacity-75 hover:opacity-100 hover:border-amber-500/40'
                    }`}
                  >
                    {/* Compact Brand Icon Container */}
                    <div className="w-6 h-6 rounded flex items-center justify-center shrink-0 bg-[var(--bg)] border border-[var(--border)]/60 shadow-xs">
                      <EngineIcon id={engine.id} size={13} />
                    </div>

                    {/* Engine Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1 leading-tight">
                        <span className="font-semibold text-[11.5px] text-[var(--fg-heading)] truncate">
                          {engine.label}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {engine.supportsInPlace ? (
                            <span
                              className="text-[7.5px] font-mono px-1 py-0.2 rounded border bg-purple-500/15 text-purple-300 border-purple-500/30 flex items-center gap-0.5 leading-none shrink-0"
                              title="Wspiera inteligentne wklejanie w miejsce tekstu (In-Place Gaming HUD) z dopasowaniem tła i fontu"
                            >
                              <Gamepad2 size={7.5} /> In-Place
                            </span>
                          ) : (
                            <span
                              className="text-[7.5px] font-mono px-1 py-0.2 rounded border bg-zinc-500/15 text-zinc-400 border-zinc-500/20 flex items-center gap-0.5 leading-none shrink-0"
                              title="Działa w trybie pływającego dymka HUD (silnik zwraca płaski tekst bez koordynatów słów)"
                            >
                              <MessageSquare size={7.5} /> Dymek
                            </span>
                          )}
                          {engine.hasCaptcha && (
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                try {
                                  logger.info('reCAPTCHA', 'Otwieranie okna mini-resolvera Google reCAPTCHA...');
                                  await api.openGoogleCaptchaResolver('online');
                                  setStatusMessage('Otwarto lekki Mini-Resolver reCAPTCHA.');
                                  onShowToast?.('Otwarto lekki Mini-Resolver reCAPTCHA. Rozwiąż captcha w oknie.', 'info');
                                } catch (err: unknown) {
                                  const msg = err instanceof Error ? err.message : String(err);
                                  logger.error('reCAPTCHA', `Błąd otwierania resolvera reCAPTCHA: ${msg}`, err);
                                  setStatusMessage(`Błąd reCAPTCHA: ${msg}`);
                                  onShowToast?.(`Błąd resolvera reCAPTCHA: ${msg}`, 'error', err);
                                }
                              }}
                              className="p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--accent)]"
                              title="Rozwiąż reCAPTCHA w osobnym oknie"
                            >
                              <ShieldCheck size={11} color="var(--accent)" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 leading-none">
                        {isReady ? (
                          <span className={`text-[8.5px] font-mono px-1 py-0.2 rounded border leading-none ${engine.badgeStyle}`}>
                            {engine.tag}
                          </span>
                        ) : (
                          <span
                            className="text-[8.5px] font-mono px-1 py-0.2 rounded border bg-amber-500/15 text-amber-400 border-amber-500/25 flex items-center gap-0.5 leading-none"
                            title={engine.unreadyReason}
                          >
                            <AlertCircle size={8} /> Brak
                          </span>
                        )}
                        <span
                          className={`text-[9.5px] truncate ${
                            isReady ? 'text-[var(--fg-dim)] opacity-80' : 'text-amber-400/80 font-medium'
                          }`}
                        >
                          {!isReady ? engine.unreadyReason : engine.desc}
                        </span>
                      </div>
                    </div>

                    {/* Custom Selection Indicator */}
                    <div className="shrink-0 pl-0.5">
                      {isMultiOcr ? (
                        <div
                          className={`w-3.5 h-3.5 rounded border flex items-center justify-center transition-all ${
                            isSelected
                              ? 'bg-[var(--accent)] border-[var(--accent)] text-white shadow-xs'
                              : 'border-[var(--border-strong)] bg-transparent opacity-40 group-hover:opacity-70'
                          }`}
                        >
                          {isSelected && <Check size={10} strokeWidth={3} />}
                        </div>
                      ) : (
                        <div
                          className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center transition-all ${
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

            {/* OCR Mode / Status Banner pinned at bottom */}
            <div className="mt-auto px-2 py-1 rounded bg-[var(--control-bg)]/40 border border-[var(--border)]/70 flex items-center justify-between text-[10.5px] text-[var(--fg-dim)]">
              <span className="flex items-center gap-1.5 truncate">
                <Cpu size={11} className="text-[var(--accent)] shrink-0" />
                <span className="truncate">
                  {isMultiOcr
                    ? `Tryb Multi: ${selectedMultiOcrEngines.length} silników równolegle`
                    : `Silnik: ${getOcrDisplayName(activeSingleOcrEngine)} (${ocrAvailability[activeSingleOcrEngine] !== false ? 'Gotowy do pracy' : 'Wymaga konfiguracji'})`}
                </span>
              </span>
              {hideUnreadyOcr && hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={toggleHideUnreadyOcr}
                  className="text-[var(--accent)] hover:underline font-medium text-[10px] ml-1 shrink-0 cursor-pointer"
                >
                  +{hiddenCount}
                </button>
              )}
            </div>
          </div>

          {/* Card 1 Footer */}
          <div className="dense-card-footer">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] shrink-0">
              <Crop size={13} color="var(--accent)" />
              <span>Obszar ROI:</span>
            </div>
            <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10.5px]">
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
                  className={`px-2 py-0.5 rounded text-[10.5px] transition-all font-medium ${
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

        {/* Card 2: Input Mode & HUD Presentation */}
        <div className="dense-card flex flex-col h-full min-w-0">
          <div className="dense-card-header">
            <div className="dense-card-title">
              <Monitor size={15} color="var(--accent)" />
              <h3>Źródło i Prezentacja</h3>
            </div>
            <span className="pill calm text-[10px] flex items-center gap-1 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span>
                {inputMode === 'screen'
                  ? 'Ekran (ROI)'
                  : inputMode === 'text'
                  ? 'Pole tekstu'
                  : inputMode === 'clipboard'
                  ? 'Schowek'
                  : inputMode === 'game_hook'
                  ? (hookStatus.is_attached ? `Gra: ${hookStatus.process_name || 'Połączono'}` : 'Gra (Hook)')
                  : 'Głos / STT'}
              </span>
            </span>
          </div>

          <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
            {/* Input Mode Grid */}
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              {[
                {
                  id: 'screen' as const,
                  label: 'Ekran (ROI)',
                  desc: 'Zrzut celownikiem',
                  icon: <Monitor size={13} />,
                  title: 'Zaznacz celownikiem lub użyj zapisanego obszaru ekranu',
                },
                {
                  id: 'game_hook' as const,
                  label: 'Gra / Text Hooker',
                  desc: hookStatus.is_attached
                    ? (hookStatus.process_name || 'Podłączono')
                    : 'Zamiast OCR',
                  icon: <Gamepad2 size={13} color={hookStatus.is_attached ? '#10b981' : undefined} />,
                  title: 'Przechwytuj tekst bezpośrednio z procesu gry lub Named Pipe (zamiast OCR)',
                },
                {
                  id: 'clipboard' as const,
                  label: 'Schowek',
                  desc: 'Ze schowka Windows',
                  icon: <Clipboard size={13} />,
                  title: 'Pobierz aktualny tekst schowka Windows i przetłumacz',
                },
                {
                  id: 'voice' as const,
                  label: 'Głos / Mikrofon',
                  desc: isRecording ? `Nagrywa: ${recordingSeconds}s` : 'Speech-to-Text',
                  icon: <Mic size={13} color={isRecording ? '#ef4444' : undefined} />,
                  title: 'Mów do mikrofonu, transkrybuj przez AI Whisper i tłumacz na żywo',
                },
                {
                  id: 'text' as const,
                  label: 'Pole tekstu',
                  desc: 'Wpisz lub wklej',
                  icon: <Radio size={13} />,
                  title: 'Przetłumacz wpisany lub wklejony tekst bez robienia zrzutu',
                },
              ].map((mode) => {
                const isSelected = inputMode === mode.id;
                const isVoiceActive = mode.id === 'voice' && isRecording;

                return (
                  <div
                    key={mode.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setInputMode(mode.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setInputMode(mode.id);
                      }
                    }}
                    title={mode.title}
                    className={`group relative flex items-center gap-2 p-1.5 min-h-[44px] rounded-lg border transition-all cursor-pointer select-none text-left ${
                      mode.id === 'text' ? 'col-span-2' : ''
                    } ${
                      isVoiceActive
                        ? 'bg-red-500/15 border-red-500/60 ring-1 ring-red-500/40'
                        : isSelected
                        ? 'bg-[var(--accent)]/10 border-[var(--accent)] shadow-xs ring-1 ring-[var(--accent)]/40'
                        : 'bg-[var(--control-bg)]/40 border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-hover)]/70'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 rounded flex items-center justify-center shrink-0 border shadow-xs transition-colors ${
                        isVoiceActive
                          ? 'bg-red-500 border-red-400 text-white animate-pulse'
                          : isSelected
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                          : 'bg-[var(--bg)] border-[var(--border)]/60 text-[var(--accent)]'
                      }`}
                    >
                      {mode.icon}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1 leading-tight">
                        <span className="font-semibold text-[11.5px] text-[var(--fg-heading)] truncate">
                          {mode.label}
                        </span>
                        {isVoiceActive && <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping shrink-0" />}
                      </div>
                      <span
                        className={`text-[9.5px] block truncate mt-0.5 ${
                          isVoiceActive ? 'text-red-400 font-mono font-medium' : 'text-[var(--fg-dim)] opacity-80'
                        }`}
                      >
                        {mode.desc}
                      </span>
                    </div>

                    <div className="shrink-0 pl-0.5">
                      <div
                        className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center transition-all ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white shadow-xs'
                            : 'border-[var(--border-strong)] bg-transparent opacity-40 group-hover:opacity-70'
                        }`}
                      >
                        {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Input Mode Helper Banner */}
            <div className="mt-auto px-2 py-1 rounded bg-[var(--control-bg)]/40 border border-[var(--border)]/70 flex items-center justify-between text-[10.5px]">
              <span className="text-[var(--fg-dim)] flex items-center gap-1.5 truncate">
                <Info size={11} className="text-[var(--accent)] shrink-0" />
                <span className="truncate">
                  {inputMode === 'screen'
                    ? 'Celownik ROI: Zaznacz obszar myszą na ekranie lub użyj zapisanego profilu'
                    : inputMode === 'game_hook'
                    ? (hookStatus.is_attached ? `Podłączono do: ${hookStatus.process_name}` : 'Przechwytywanie tekstu bezpośrednio z silnika gry')
                    : inputMode === 'clipboard'
                    ? 'Schowek Windows: Automatyczne pobranie tekstu lub grafiki ze schowka'
                    : inputMode === 'voice'
                    ? 'Speech-to-Text: Zamiana mowy na tekst przez silnik Whisper AI'
                    : 'Tylko tekst: Tłumaczenie wpisanego tekstu bez robienia zrzutu ekranu'}
                </span>
              </span>
            </div>
          </div>

          {/* Card 2 Footer */}
          <div className="dense-card-footer">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg-dim)] shrink-0">
              <Sliders size={12} color="var(--accent)" />
              <span>Opcje wyjścia:</span>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Schowek toggle */}
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    translation: {
                      ...settings.translation,
                      results_to_clipboard: !settings.translation.results_to_clipboard,
                    },
                  })
                }
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10.5px] font-medium transition-all cursor-pointer ${
                  settings.translation.results_to_clipboard
                    ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--fg-heading)] shadow-2xs'
                    : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title="Automatycznie kopiuj przetłumaczony tekst do schowka Windows"
              >
                <Clipboard size={11} className={settings.translation.results_to_clipboard ? 'text-[var(--accent)]' : 'opacity-60'} />
                <span>Schowek</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full transition-colors ${
                    settings.translation.results_to_clipboard ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
                  }`}
                />
              </button>

              {/* Game HUD toggle */}
              <div
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10.5px] font-medium transition-all ${
                  settings.translation.game_mode
                    ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--fg-heading)] shadow-2xs'
                    : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title="Pływające okno tłumaczenia HUD z matowym szkłem nad grą"
              >
                <button
                  type="button"
                  onClick={() => {
                    const nextState = !settings.translation.game_mode;
                    if (!nextState) {
                      api.hideGameHud().catch(() => {});
                    }
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        game_mode: nextState,
                      },
                    });
                  }}
                  className="flex items-center gap-1.5 cursor-pointer"
                >
                  <Gamepad2 size={11} className={settings.translation.game_mode ? 'text-[var(--accent)]' : 'opacity-60'} />
                  <span>Game HUD</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full transition-colors ${
                      settings.translation.game_mode ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
                    }`}
                  />
                </button>

                {settings.translation.game_mode && (
                  <div className="inline-flex p-0.2 rounded bg-[var(--panel)] border border-[var(--border)] text-[9px] ml-0.5">
                    <button
                      type="button"
                      title="Wkleja w miejsce tekstu na ekranie (In-Place Gaming HUD - wymaga Windows OCR lub Google Free)"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateSettings({
                          ...settings,
                          translation: {
                            ...settings.translation,
                            game_hud_mode: 'inplace',
                          },
                        });
                      }}
                      className={`px-1.5 py-0.2 rounded font-medium transition flex items-center gap-1 ${
                        (settings.translation.game_hud_mode || 'inplace') === 'inplace'
                          ? 'bg-[var(--accent)] text-white shadow-2xs'
                          : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                      }`}
                    >
                      <Gamepad2 size={9} />
                      <span>Wklej</span>
                    </button>
                    <button
                      type="button"
                      title="Pływający dymek HUD nad zaznaczonym obszarem (działa z każdym silnikiem)"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateSettings({
                          ...settings,
                          translation: {
                            ...settings.translation,
                            game_hud_mode: 'floating',
                          },
                        });
                      }}
                      className={`px-1.5 py-0.2 rounded font-medium transition flex items-center gap-1 ${
                        settings.translation.game_hud_mode === 'floating'
                          ? 'bg-[var(--accent)] text-white shadow-2xs'
                          : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                      }`}
                    >
                      <MessageSquare size={9} />
                      <span>Dymek</span>
                    </button>
                  </div>
                )}

                {/* Warning / indicator if In-Place mode selected but active OCR engine does not support it */}
                {settings.translation.game_mode && (settings.translation.game_hud_mode || 'inplace') === 'inplace' && !isCurrentInPlaceSupported && (
                  <span
                    className="inline-flex items-center gap-0.5 text-[8.5px] text-amber-300 bg-amber-500/10 border border-amber-500/25 px-1.5 py-0.2 rounded cursor-help font-mono"
                    title="Wybrany silnik OCR zwraca płaski tekst bez koordynatów słów – nakładka wyświetli się w dymku. Aby wklejać bezpośrednio na grafikę, wybierz Windows OCR lub Google Free."
                  >
                    <AlertTriangle size={8.5} className="text-amber-400 shrink-0" />
                    <span>Dymek (brak koord.)</span>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: Translation Provider & Language Selection */}
        {(() => {
          const transMeta = getTranslatorMeta(settings.translation.active_provider);

          return (
            <div className="dense-card flex flex-col h-full min-w-0">
              <div className="dense-card-header">
                <div className="dense-card-title">
                  <Sparkles size={15} color="var(--accent)" />
                  <h3>Dostawca & Języki</h3>
                </div>
                <span className="pill calm text-[10px] flex items-center gap-1 font-medium" title={transMeta.description}>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>{transMeta.badgeLabel}</span>
                </span>
              </div>

              <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
                <div className="flex flex-col gap-2 min-w-0">
                  <div className="flex flex-col min-w-0">
                    <SearchableSelect
                      id="ocr-translation-provider"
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
                      variant="card-tile"
                    />
                  </div>

                  {/* Language Pair Selectors */}
                  <div className="flex flex-col gap-1 w-full min-w-0">
                    <div className="flex items-center justify-between gap-1.5 text-xs">
                      <label htmlFor="ocr-source-lang" className="flex-1 min-w-0 form-label text-[10.5px] font-medium text-[var(--fg-dim)] truncate cursor-pointer mb-0">
                        Z języka (Źródłowy):
                      </label>
                      <span className="w-8 shrink-0" aria-hidden="true" />
                      <label htmlFor="ocr-target-lang" className="flex-1 min-w-0 form-label text-[10.5px] font-medium text-[var(--fg-dim)] truncate cursor-pointer mb-0">
                        Na język (Docelowy):
                      </label>
                    </div>

                    <div className="flex items-center gap-1.5 w-full min-w-0">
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
                          selectClassName="!h-[36px]"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={swapLanguages}
                        className="w-8 h-[36px] rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40 hover:bg-[var(--accent)]/15 hover:border-[var(--accent)] text-[var(--fg-dim)] hover:text-[var(--accent)] flex items-center justify-center transition-all cursor-pointer shrink-0 shadow-xs active:scale-95"
                        title="Zamień języki miejscami"
                      >
                        <ArrowRightLeft size={13} />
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
                          selectClassName="!h-[36px]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Quick Language Presets */}
                  <div className="flex items-center gap-1 flex-wrap min-w-0 pt-0.5">
                    <span className="text-[10px] text-[var(--fg-dim)] font-medium shrink-0 flex items-center gap-1">
                      <Sparkles size={10} className="text-[var(--accent)]" />
                      Presety:
                    </span>
                    {languagePresets.map((preset) => {
                      const isActive =
                        settings.translation.source_language === preset.from &&
                        settings.translation.target_language === preset.to;

                      return (
                        <button
                          key={preset.id || `${preset.from}-${preset.to}-${preset.label}`}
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
                          title={`${preset.from.toUpperCase()} ➔ ${preset.to.toUpperCase()}`}
                          className={`px-2 py-0.5 rounded text-[10.5px] font-medium border transition-all cursor-pointer ${
                            isActive
                              ? 'bg-[var(--accent)] text-white border-[var(--accent)] shadow-xs'
                              : 'bg-[var(--control-bg)]/40 border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-hover)]/70'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => setShowPresetModal(true)}
                      className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-dashed border-[var(--border)] hover:border-[var(--accent)] bg-[var(--control-bg)]/20 hover:bg-[var(--accent)]/10 text-[var(--fg-dim)] hover:text-[var(--accent)] flex items-center gap-1 transition-all cursor-pointer"
                      title="Zarządzaj presetami językowymi (dodaj bieżącą parę, usuń, edytuj)"
                    >
                      <Plus size={10} />
                      <span>Dodaj</span>
                    </button>
                  </div>
                </div>

                {/* Translator Info Banner pinned at bottom */}
                <div className="mt-auto px-2 py-1 rounded bg-[var(--control-bg)]/40 border border-[var(--border)]/70 flex items-center justify-between text-[10.5px]">
                  <span className="text-[var(--fg-dim)] flex items-center gap-1.5 truncate">
                    <Sparkles size={11} className="text-[var(--accent)] shrink-0" />
                    <span className="truncate">
                      {getTranslatorDisplayName(settings.translation.active_provider)} ({transMeta.badgeLabel}) • {transMeta.description}
                    </span>
                  </span>
                </div>
              </div>

              {/* Card 3 Footer */}
              <div className="dense-card-footer">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg-dim)] shrink-0">
                  <Zap size={12} color="var(--accent)" />
                  <span>Szybki skrót:</span>
                  <div className="flex items-center gap-0.5 font-mono text-[10px] text-[var(--fg)]">
                    <kbd className="px-1 py-0.2 bg-[var(--bg)] rounded border border-[var(--border)] font-semibold shadow-2xs">Ctrl</kbd>
                    <span className="opacity-60">+</span>
                    <kbd className="px-1 py-0.2 bg-[var(--bg)] rounded border border-[var(--border)] font-semibold shadow-2xs">Alt</kbd>
                    <span className="opacity-60">+</span>
                    <kbd className="px-1 py-0.2 bg-[var(--bg)] rounded border border-[var(--border)] font-semibold shadow-2xs">X</kbd>
                  </div>
                </div>

                {inputMode === 'voice' ? (
                  <button
                    type="button"
                    onClick={toggleVoiceRecording}
                    disabled={isLoading}
                    className={`h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 shadow-sm transition-all cursor-pointer ${
                      isRecording
                        ? 'bg-red-600 hover:bg-red-700 text-white animate-pulse'
                        : 'btn-primary hover:brightness-110 active:scale-95'
                    }`}
                    title="Dyktowanie głosem (Whisper AI)"
                  >
                    {isRecording ? (
                      <>
                        <MicOff size={11} />
                        <span>Zatrzymaj ({recordingSeconds}s{audioVolume > 0 ? `, ${audioVolume}%` : ''})</span>
                      </>
                    ) : (
                      <>
                        <Mic size={11} />
                        <span>Dyktuj głosowo</span>
                      </>
                    )}
                  </button>
                ) : inputMode === 'game_hook' ? (
                  hookStatus.is_attached ? (
                    <button
                      type="button"
                      onClick={handleDetachProcess}
                      className="h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 bg-red-600/85 hover:bg-red-600 text-white shadow-sm transition-all cursor-pointer"
                      title="Odłącz od procesu gry"
                    >
                      <Unlink size={11} />
                      <span>Odłącz ({hookStatus.process_name || `PID ${hookStatus.pid}`})</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setShowHookModal(true);
                        refreshHookableProcesses();
                      }}
                      className="btn-primary h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 shadow-sm transition-all hover:brightness-110 active:scale-95 cursor-pointer"
                      title="Wybierz proces gry do podpięcia hookera tekstu"
                    >
                      <Gamepad2 size={12} />
                      <span>Podłącz do gry...</span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={handleStart}
                    disabled={isLoading}
                    className="btn-primary h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 shadow-sm transition-all hover:brightness-110 active:scale-95 cursor-pointer"
                    title="Uruchom rozpoznawanie OCR i tłumaczenie (lub naciśnij Ctrl + Alt + X)"
                  >
                    {isLoading ? (
                      <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Play size={11} fill="currentColor" />
                    )}
                    <span>Uruchom rozpoznawanie</span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Main Dual Text Editors in High-Density Studio Layout */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 flex-1 min-h-[360px]">
        {/* Left Card: OCR Text */}
        <div className="dense-card flex flex-col h-full">
          <div className="dense-card-header">
            <div className="dense-card-title">
              <Layers size={14} color="var(--accent)" />
              <h3 className="text-xs font-semibold">Rozpoznany Tekst</h3>
              <span className="text-[11px] text-[var(--fg-dim)] font-mono">
                ({countWords(ocrText)} słów • {ocrText.length} zn.)
              </span>
            </div>

            <div className="flex items-center gap-1">
              {/* Multi-Engine OCR Toggle Button */}
              <button
                type="button"
                onClick={() => handleToggleMultiOcr(!isMultiOcr)}
                className={`font-toggle-btn flex items-center gap-1 px-1.5 py-0.5 text-xs ${isMultiOcr ? 'active' : ''}`}
                style={isMultiOcr ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : undefined}
                title="Włącz/wyłącz tryb porównywania wielu silników OCR jednocześnie"
              >
                <Layers size={12} />
                <span>{isMultiOcr ? 'Multi-Engine' : 'Single'}</span>
              </button>

              <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />

              {/* Typography controls */}
              <button
                type="button"
                onClick={() => setFontSize((f) => (f === 'lg' ? 'base' : 'sm'))}
                disabled={fontSize === 'sm'}
                className="font-toggle-btn px-1.5 py-0.5 text-xs"
                title="Mniejsza czcionka"
              >
                A⁻
              </button>
              <button
                type="button"
                onClick={() => setFontSize((f) => (f === 'sm' ? 'base' : 'lg'))}
                disabled={fontSize === 'lg'}
                className="font-toggle-btn px-1.5 py-0.5 text-xs"
                title="Większa czcionka"
              >
                A⁺
              </button>
              <button
                type="button"
                onClick={() => setIsMono((m) => !m)}
                className={`font-toggle-btn px-1.5 py-0.5 text-xs ${isMono ? 'active' : ''}`}
                title={isMono ? 'Zmień na font bezszeryfowy' : 'Zmień na font maszynowy (monospace)'}
              >
                {isMono ? 'Mono' : 'Sans'}
              </button>

              <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />

              {/* Swap texts button */}
              {(ocrText || translatedText) && (
                <button
                  type="button"
                  onClick={handleSwapTexts}
                  className="icon-btn"
                  style={{ width: '26px', height: '26px' }}
                  title="Zamień teksty i parę językową miejscami"
                >
                  <ArrowRightLeft size={12} color="var(--accent)" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleVoiceRecording}
                className={`icon-btn ${isRecording ? 'text-red-500 bg-red-500/15 border border-red-500/40 animate-pulse' : ''}`}
                style={{ width: '26px', height: '26px' }}
                title={isRecording ? 'Zatrzymaj nagrywanie mowy' : 'Dyktuj z mikrofonu (Speech-to-Text)'}
              >
                {isRecording ? <MicOff size={12} color="#ef4444" /> : <Mic size={12} />}
              </button>

              <button
                type="button"
                onClick={() => speakText(ocrText)}
                disabled={!ocrText.trim()}
                className="icon-btn"
                style={{ width: '26px', height: '26px' }}
                title="Czytaj na głos (TTS)"
              >
                <Volume2 size={12} />
              </button>

              <button
                type="button"
                onClick={() => copyToClipboard(ocrText, true)}
                disabled={!ocrText.trim()}
                className="icon-btn"
                style={{ width: 'auto', minWidth: '26px', height: '26px', padding: copiedOcr ? '0 5px' : undefined }}
                title="Kopiuj do schowka"
              >
                {copiedOcr ? (
                  <span className="copied-badge text-[10px]">
                    <Check size={10} /> Skopiowano
                  </span>
                ) : (
                  <Copy size={12} />
                )}
              </button>

              <button
                type="button"
                onClick={async () => {
                  if (!ocrText) return;
                  try {
                    const cleaned = await api.cleanText(ocrText, settings.ocr.text_clean);
                    setOcrText(cleaned);
                    setStatusMessage('Oczyszczono tekst regułami RegEx i filtrami OCR');
                  } catch (err) {
                    console.error('Błąd czyszczenia tekstu:', err);
                  }
                }}
                disabled={!ocrText}
                className="icon-btn"
                style={{ width: '26px', height: '26px' }}
                title="Oczyść tekst regułami RegEx i filtrami szumu OCR"
              >
                <Sparkles size={12} color="var(--accent)" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setOcrText('');
                  setMultiOcrResults([]);
                }}
                disabled={!ocrText && multiOcrResults.length === 0}
                className="icon-btn"
                style={{ width: '26px', height: '26px' }}
                title="Wyczyść tekst OCR"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>

          {/* Multi-Engine OCR Selector Bar */}
          {isMultiOcr && (
            <div className="px-3 py-1.5 bg-[var(--bg-card)] border-b border-[var(--border)] flex flex-wrap items-center gap-1 text-[11px]">
              <span className="text-[var(--fg-dim)] font-medium mr-1 flex items-center gap-1">
                <Layers size={11} color="var(--accent)" /> Silniki OCR ({selectedMultiOcrEngines.length}/6):
              </span>
              {availableOcrEngines.map((p) => {
                const isSelected = selectedMultiOcrEngines.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleMultiOcrEngine(p.id)}
                    className={`px-1.5 py-0.2 rounded text-[10.5px] font-medium transition-all ${
                      isSelected
                        ? 'bg-[var(--accent)] text-white shadow-xs'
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

          <div className="relative p-3 flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-auto">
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
                      Kliknij przycisk <strong className="text-[var(--accent)]">URUCHOM</strong>, naciśnij <kbd>{settings.ui?.global_hotkey || 'Ctrl+Alt+Q'}</kbd> lub zacznij pisać tutaj ręcznie.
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

          <div className="dense-card-footer">
            {statusMessage && (statusMessage.startsWith('Błąd') || statusMessage.includes('Błąd:')) ? (
              <button
                type="button"
                onClick={() => {
                  logger.copyToClipboard(statusMessage);
                  onOpenLogViewer?.();
                }}
                className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-red-950/40 border border-red-500/40 text-red-300 text-[11px] hover:bg-red-900/50 transition-colors max-w-[280px] text-left"
                title="Kliknij, aby otworzyć dziennik zdarzeń i skopiować treść błędu"
              >
                <AlertCircle size={12} className="text-red-400 shrink-0" />
                <span className="truncate flex-1 font-medium">{statusMessage}</span>
                <span className="text-[10px] font-semibold text-red-200 shrink-0 flex items-center gap-0.5 underline">
                  <ScrollText size={11} />
                  <span>Logi</span>
                </span>
              </button>
            ) : (
              <span
                className="text-[11px] text-[var(--fg-dim)] truncate max-w-[280px]"
                title={statusMessage || undefined}
              >
                {isMultiOcr ? (
                  <>Silniki OCR: <strong className="text-[var(--fg-heading)]">{selectedMultiOcrEngines.length}</strong></>
                ) : (
                  <>Silnik OCR: <strong className="text-[var(--fg-heading)]">{getOcrDisplayName(activeSingleOcrEngine)}</strong></>
                )}
                {perfMetrics?.ocrMs ? ` (${perfMetrics.ocrMs}ms)` : ''}
              </span>
            )}
            <div className="flex items-center gap-1.5">
              {lastCapturedImage && (
                <button
                  type="button"
                  onClick={handleReRunOcr}
                  disabled={isLoading}
                  className="btn-secondary"
                  style={{ padding: '3px 8px', fontSize: '11px' }}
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
                style={{ padding: '3px 10px', fontSize: '11px' }}
              >
                Przetłumacz ten tekst
              </button>
            </div>
          </div>
        </div>

        {/* Right Card: Translated Text */}
        <div className="dense-card flex flex-col h-full">
          <div className="dense-card-header">
            <div className="dense-card-title">
              <Sparkles size={14} color="var(--accent)" />
              <h3 className="text-xs font-semibold">Przetłumaczony Tekst</h3>
              <span className="text-[11px] text-[var(--fg-dim)] font-mono">
                ({countWords(translatedText)} słów • {translatedText.length} zn.)
              </span>
            </div>

            <div className="flex items-center gap-1">
              {/* Multi-Engine Toggle Button */}
              <button
                type="button"
                onClick={() => setIsMultiEngine(!isMultiEngine)}
                className={`font-toggle-btn flex items-center gap-1 px-1.5 py-0.5 text-xs ${isMultiEngine ? 'active' : ''}`}
                style={isMultiEngine ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : undefined}
                title="Włącz/wyłącz tryb porównywania wielu silników jednocześnie"
              >
                <Layers size={12} />
                <span>{isMultiEngine ? 'Multi-Engine' : 'Single'}</span>
              </button>

              <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />

              {/* Typography controls */}
              <button
                type="button"
                onClick={() => setFontSize((f) => (f === 'lg' ? 'base' : 'sm'))}
                disabled={fontSize === 'sm'}
                className="font-toggle-btn px-1.5 py-0.5 text-xs"
                title="Mniejsza czcionka"
              >
                A⁻
              </button>
              <button
                type="button"
                onClick={() => setFontSize((f) => (f === 'sm' ? 'base' : 'lg'))}
                disabled={fontSize === 'lg'}
                className="font-toggle-btn px-1.5 py-0.5 text-xs"
                title="Większa czcionka"
              >
                A⁺
              </button>
              <button
                type="button"
                onClick={() => setIsMono((m) => !m)}
                className={`font-toggle-btn px-1.5 py-0.5 text-xs ${isMono ? 'active' : ''}`}
                title={isMono ? 'Zmień na font bezszeryfowy' : 'Zmień na font maszynowy (monospace)'}
              >
                {isMono ? 'Mono' : 'Sans'}
              </button>

              <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />

              <button
                type="button"
                onClick={() => speakText(translatedText)}
                disabled={!translatedText.trim()}
                className="icon-btn"
                style={{ width: '26px', height: '26px' }}
                title="Czytaj na głos (TTS)"
              >
                <Volume2 size={12} />
              </button>

              <button
                type="button"
                onClick={() => copyToClipboard(translatedText, false)}
                disabled={!translatedText.trim()}
                className="icon-btn"
                style={{ width: 'auto', minWidth: '26px', height: '26px', padding: copiedTrans ? '0 5px' : undefined }}
                title="Kopiuj do schowka"
              >
                {copiedTrans ? (
                  <span className="copied-badge text-[10px]">
                    <Check size={10} /> Skopiowano
                  </span>
                ) : (
                  <Copy size={12} />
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
                style={{ width: '26px', height: '26px' }}
                title="Wyczyść tłumaczenie"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>

          {/* Multi-Engine Selector Bar */}
          {isMultiEngine && (
            <div className="px-3 py-1.5 bg-[var(--bg-card)] border-b border-[var(--border)] flex flex-wrap items-center gap-1 text-[11px]">
              <span className="text-[var(--fg-dim)] font-medium mr-1 flex items-center gap-1">
                <Layers size={11} color="var(--accent)" /> Silniki ({selectedMultiProviders.length}/6):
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
                    className={`px-1.5 py-0.2 rounded text-[10.5px] font-medium transition-all ${
                      isSelected
                        ? 'bg-[var(--accent)] text-white shadow-xs'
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

          <div className="relative p-3 flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-auto">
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
                    <Sparkles size={28} opacity={0.3} color="var(--accent)" />
                    <span className="font-semibold text-xs text-[var(--fg-heading)]">Tłumaczenie pojawi się tutaj natychmiast</span>
                    <span className="text-[11px] max-w-xs leading-relaxed text-[var(--fg-dim)]">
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

          <div className="dense-card-footer">
            <span className="text-[11px] text-[var(--fg-dim)]">
              {isMultiEngine ? (
                <>Aktywne silniki: <strong className="text-[var(--fg-heading)]">{selectedMultiProviders.length}</strong></>
              ) : (
                <>Dostawca: <strong className="text-[var(--fg-heading)]">{settings.translation.active_provider}</strong></>
              )}
              {perfMetrics?.transMs ? ` (${perfMetrics.transMs}ms)` : ''}
            </span>
            <span className="text-[11px] text-[var(--fg-dim)]">
              {getLanguageDisplayName(settings.translation.source_language)} &rarr; {getLanguageDisplayName(settings.translation.target_language)}
            </span>
          </div>
        </div>
      </div>

      {/* Game Text Hooker Process Selection Modal */}
      {showHookModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-xl shadow-2xl max-w-lg w-full flex flex-col max-h-[80vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between p-3.5 border-b border-[var(--border)] bg-[var(--bg-card)]">
              <div className="flex items-center gap-2">
                <Gamepad2 size={16} color="var(--accent)" />
                <h3 className="font-semibold text-sm text-[var(--fg-heading)]">
                  Wybierz proces gry (Text Hooker)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowHookModal(false)}
                className="icon-btn p-1 text-[var(--fg-dim)] hover:text-[var(--fg)]"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-3 border-b border-[var(--border)] bg-[var(--bg)]/50 flex items-center gap-2">
              <div className="relative flex-1">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]" />
                <input
                  type="text"
                  value={hookProcessSearch}
                  onChange={(e) => setHookProcessSearch(e.target.value)}
                  placeholder="Filtruj procesy (np. visual_novel, yuzu, unity)..."
                  className="w-full pl-8 pr-2.5 py-1.5 bg-[var(--bg)] border border-[var(--border)] rounded-md text-xs text-[var(--fg)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <button
                type="button"
                onClick={refreshHookableProcesses}
                disabled={isFetchingProcesses}
                className="btn-secondary h-[30px] px-2.5 text-xs flex items-center gap-1.5 shrink-0"
                title="Odśwież listę procesów"
              >
                <RefreshCw size={12} className={isFetchingProcesses ? 'animate-spin' : ''} />
                <span>Odśwież</span>
              </button>
            </div>

            {/* Named Pipe info tip */}
            <div className="px-3 py-2 bg-[var(--accent)]/10 border-b border-[var(--accent)]/20 text-[11px] text-[var(--fg-dim)] flex items-center gap-2">
              <Terminal size={13} color="var(--accent)" className="shrink-0" />
              <span>
                Obsługa <strong>Named Pipe</strong>: Działa natywnie z <code>\\.\pipe\ocr_translator_hook</code> oraz <code>\\.\pipe\textractor</code> (Textractor / Luna / Injector DLL).
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1 min-h-[220px]">
              {isFetchingProcesses ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-[var(--fg-dim)]">
                  <RefreshCw size={20} className="animate-spin text-[var(--accent)]" />
                  <span>Skanowanie aktywnych okien i procesów...</span>
                </div>
              ) : (() => {
                const filtered = hookableProcesses.filter(
                  (p) =>
                    p.name.toLowerCase().includes(hookProcessSearch.toLowerCase()) ||
                    p.title.toLowerCase().includes(hookProcessSearch.toLowerCase()) ||
                    p.pid.toString().includes(hookProcessSearch)
                );

                if (filtered.length === 0) {
                  return (
                    <div className="py-10 text-center text-xs text-[var(--fg-dim)]">
                      Nie znaleziono procesów odpowiadających filtrowi. Upewnij się, że gra jest uruchomiona i widoczna w pasku zadań.
                    </div>
                  );
                }

                return filtered.map((proc) => {
                  const isCurrent = hookStatus.pid === proc.pid;
                  return (
                    <div
                      key={proc.pid}
                      onClick={() => {
                        if (proc.is_anticheat_protected) {
                          setAntiCheatWarningProc(proc);
                        } else {
                          handleAttachProcess(proc);
                        }
                      }}
                      className={`flex items-center justify-between p-2 rounded-lg border cursor-pointer transition-all ${
                        isCurrent
                          ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                          : 'bg-[var(--bg-input)]/40 border-[var(--border)] hover:bg-[var(--bg-input)] hover:border-[var(--accent)]/60'
                      }`}
                    >
                      <div className="flex-1 min-w-0 mr-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-xs text-[var(--fg)] truncate">
                            {proc.title || proc.name}
                          </span>
                          <span className="text-[10px] font-mono px-1 py-0.2 rounded bg-[var(--bg)] border border-[var(--border)] text-[var(--fg-dim)]">
                            PID: {proc.pid}
                          </span>
                          {proc.is_anticheat_protected && (
                            <span
                              className="inline-flex items-center gap-1 text-[9.5px] px-1.5 py-0.2 rounded font-medium bg-amber-500/15 text-amber-400 border border-amber-500/30"
                              title={`Wykryto system ochrony: ${proc.anticheat_name || 'Anti-Cheat'}. Podpinanie hookera grozi blokadą konta (banem)!`}
                            >
                              <AlertTriangle size={10} />
                              <span>{proc.anticheat_name || 'Anti-Cheat'} (Zalecany OCR)</span>
                            </span>
                          )}
                        </div>
                        <span className="text-[10.5px] text-[var(--fg-dim)] block font-mono truncate">
                          {proc.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={`text-xs font-semibold px-2.5 py-1 rounded transition-colors ${
                          isCurrent
                            ? 'bg-emerald-500 text-white'
                            : proc.is_anticheat_protected
                            ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40'
                            : 'btn-primary'
                        }`}
                      >
                        {isCurrent ? 'Podłączono' : proc.is_anticheat_protected ? 'Ostrzeżenie' : 'Podłącz'}
                      </button>
                    </div>
                  );
                });
              })()}
            </div>

            <div className="p-2.5 border-t border-[var(--border)] bg-[var(--bg-card)] flex justify-end">
              <button
                type="button"
                onClick={() => setShowHookModal(false)}
                className="btn-secondary text-xs px-3 py-1"
              >
                Zamknij
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Anti-Cheat Safety Warning Modal */}
      {antiCheatWarningProc && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-150">
          <div className="bg-[var(--bg-card)] border-2 border-amber-500/60 rounded-xl shadow-2xl max-w-md w-full overflow-hidden flex flex-col animate-in zoom-in-95 duration-150">
            <div className="p-4 bg-amber-500/15 border-b border-amber-500/30 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0">
                <AlertTriangle size={20} className="text-amber-400" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-sm text-[var(--fg-heading)] flex items-center gap-1.5">
                  Ostrzeżenie: Wykryto system Anti-Cheat!
                </h3>
                <span className="text-[11px] font-mono text-amber-400">
                  {antiCheatWarningProc.anticheat_name || 'Ochrona procesu pamięci'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAntiCheatWarningProc(null)}
                className="icon-btn p-1 text-[var(--fg-dim)] hover:text-[var(--fg)]"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs leading-relaxed">
              <p className="text-[var(--fg)]">
                Gra <strong className="text-[var(--fg-heading)] font-semibold">{antiCheatWarningProc.title || antiCheatWarningProc.name}</strong> korzysta z aktywnego systemu ochrony pamięci (<strong>{antiCheatWarningProc.anticheat_name}</strong>).
              </p>

              <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[11.5px] text-red-300">
                ⚠️ <strong>Ryzyko blokady konta (BAN):</strong> Systemy anti-cheat traktują odczyt pamięci RAM oraz wstrzykiwanie bibliotek DLL jako próbę oszustwa (cheat/tampering), nawet jeśli celem jest wyłącznie tłumaczenie dialogów!
              </div>

              <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11.5px] text-emerald-300 flex items-start gap-2">
                <ShieldCheck size={16} className="text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-emerald-300 font-semibold mb-0.5">Zalecane bezpieczne rozwiązanie:</strong>
                  <span>
                    Przełącz na tryb <strong>Ekran (OCR)</strong>. OCR wykonuje wyłącznie zrzut pikseli z pulpitu Windows – nie ingeruje w proces gry, nie dotyka pamięci RAM i jest w <strong>100% niewykrywalny</strong> i bezpieczny dla Twojego konta.
                  </span>
                </div>
              </div>
            </div>

            <div className="p-3 border-t border-[var(--border)] bg-[var(--bg)]/40 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setAntiCheatWarningProc(null);
                  setShowHookModal(false);
                  setInputMode('screen');
                  setStatusMessage(`🛡️ Bezpieczny wybór: Przełączono na tryb Ekran (OCR) dla gry ${antiCheatWarningProc.name}`);
                }}
                className="btn-primary w-full py-2 text-xs font-semibold flex items-center justify-center gap-1.5 shadow-md hover:brightness-110 active:scale-98"
              >
                <ShieldCheck size={14} />
                <span>Przełącz na bezpieczny tryb Ekran (OCR) [Zalecane]</span>
              </button>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAntiCheatWarningProc(null)}
                  className="btn-secondary text-xs px-3 py-1.5"
                >
                  Anuluj
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const proc = antiCheatWarningProc;
                    setAntiCheatWarningProc(null);
                    handleAttachProcess(proc);
                  }}
                  className="text-[11px] text-red-400/80 hover:text-red-400 hover:underline px-2 py-1 transition-colors"
                >
                  Rozumiem ryzyko, podłącz hookera mimo to
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Language Presets Management Modal */}
      <LanguagePresetsModal
        isOpen={showPresetModal}
        onClose={() => setShowPresetModal(false)}
        currentFrom={settings.translation.source_language}
        currentTo={settings.translation.target_language}
        presets={languagePresets}
        onSelectPreset={(preset) => {
          onUpdateSettings({
            ...settings,
            translation: {
              ...settings.translation,
              source_language: preset.from,
              target_language: preset.to,
            },
          });
        }}
      />
    </div>
  );
};
