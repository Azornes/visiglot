import { useCallback, useEffect, useState, useRef, useMemo } from 'react';
import {
  Save,
  Camera,
  Languages,
  Subtitles,
  Monitor,
  Check,
  RotateCcw,
  Sliders,
  Sparkles,
  Bot,
  KeyRound,
  FileCode,
  Mic,
  MicOff,
  Puzzle,
  RefreshCw,
  Activity,
  AlertCircle,
  Volume2,
  Cpu,
  Globe,
  Download,
  Clipboard,
  Keyboard,
  Filter,
  Plus,
  Trash2,
  ScrollText,
  FolderOpen,
  ChevronDown,
  Moon,
  Sun,
  Maximize2,
  ZoomIn,
  ZoomOut,
  Power,
  Clock,
  Zap,
  Compass,
  Shield,
  FileText,
  Terminal,
  Gamepad2,
  MessageSquare,
} from 'lucide-react';
import type { AppSettings, DynamicOcrInfo, DynamicTranslatorInfo, GrokWebStatus, NativePluginInfo, RegexRule, TextCleanSettings } from '../../types';
import { api } from '../../api/tauri';
import { listen } from '@tauri-apps/api/event';
import { open as openUrl } from '@tauri-apps/plugin-shell';
import {
  getAudioInputDevices,
  type AudioInputDevice,
  AudioRecorder,
  isWebSpeechSupported,
  startWebSpeechRecognition,
  checkEdgeModelStatus,
  installEdgeSpeechModel,
  type EdgeModelStatus,
  EDGE_SUPPORTED_LANGUAGES,
  isEdgeLanguageSupported,
} from '../../utils/audioRecorder';
import { LanguageSelect } from '../common/LanguageSelect';
import { SearchableSelect, type SearchableSelectGroup, type SearchableSelectOption } from '../common/SearchableSelect';
import { EngineIcon } from '../common/EngineIcons';
import { groupTranslators } from '../../utils/engineCategories';
import { useTranslation, changeLanguage, SUPPORTED_LOCALES, normalizeLocale } from '../../i18n';
import { getLocaleFlagIcon } from '../FlagIcons';
import { soundEffects } from '../../utils/soundEffects';
import { HelpTip } from '../common/HelpTip';
import { LanguagePresetsModal } from '../ocr/LanguagePresetsModal';
import { loadLanguagePresets, type LanguagePreset } from '../../utils/languages';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onOpenLogViewer?: () => void;
}

const cleanPluginName = (name: string) => name.replace(/\s*\(\.(dll|rs)\)\s*/gi, '').trim();

const BUILTIN_TRANSLATOR_IDS = new Set([
  'google_free_translator',
  'deepl_translator',
  'custom_llm_translator',
  'grok_translator',
  'grok_translator_plugin',
]);

const BUILTIN_SPEECH_IDS = new Set([
  'groq_whisper',
  'openai_whisper',
  'custom_whisper',
]);

export const SettingsView = ({
  settings,
  onUpdateSettings,
  onOpenLogViewer,
}: SettingsViewProps) => {
  const { t, i18n } = useTranslation();
  const selectedLang = normalizeLocale(i18n.language);

  const handleLanguageChange = async (newLocale: string) => {
    const norm = normalizeLocale(newLocale);
    await changeLanguage(norm);
  };

  const [formData, setFormData] = useState<AppSettings>(settings);

  const normalizedSpeechProvider = (() => {
    const p = formData.speech.active_provider;
    if (p === 'plugin:groq_whisper' || p === 'groq_whisper') return 'GroqWhisper';
    if (p === 'plugin:openai_whisper' || p === 'openai_whisper') return 'OpenAIWhisper';
    if (p === 'plugin:custom_whisper' || p === 'custom_whisper') return 'CustomWhisper';
    return p;
  })();

  const normalizedTranslationProvider = (() => {
    const p = formData.translation.active_provider;
    if (p === 'plugin:google_free_translator' || p === 'google_free_translator') return 'GoogleFree';
    if (p === 'plugin:deepl_translator' || p === 'deepl_translator') return 'DeepL';
    if (p === 'plugin:custom_llm_translator' || p === 'custom_llm_translator') return 'CustomLLM';
    if (p === 'plugin:grok_translator' || p === 'plugin:grok_translator_plugin' || p === 'grok_translator_plugin') return 'Grok';
    return p;
  })();
  const [activeTab, setActiveTab] = useState<'ocr' | 'translation' | 'subtitles' | 'speech' | 'ui'>('ocr');
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Language presets state and real-time synchronization
  const [languagePresets, setLanguagePresets] = useState<LanguagePreset[]>(() => loadLanguagePresets());
  const [showLanguagePresetsModal, setShowLanguagePresetsModal] = useState(false);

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
  const [dynamicTranslators, setDynamicTranslators] = useState<DynamicTranslatorInfo[]>([]);
  const [isReloadingPlugins, setIsReloadingPlugins] = useState(false);
  const [pluginReloadMsg, setPluginReloadMsg] = useState<string | null>(null);

  const [dynamicOcrEngines, setDynamicOcrEngines] = useState<DynamicOcrInfo[]>([]);
  const [isReloadingOcr, setIsReloadingOcr] = useState(false);
  const [ocrReloadMsg, setOcrReloadMsg] = useState<string | null>(null);

  const [nativePlugins, setNativePlugins] = useState<NativePluginInfo[]>([]);
  const [isReloadingNative, setIsReloadingNative] = useState(false);
  const [nativeReloadMsg, setNativeReloadMsg] = useState<string | null>(null);

  const [isNativeTranslatorsCollapsed, setIsNativeTranslatorsCollapsed] = useState(true);
  const [isNativeOcrCollapsed, setIsNativeOcrCollapsed] = useState(true);
  const [isNativeSpeechCollapsed, setIsNativeSpeechCollapsed] = useState(true);
  const [isDynamicTranslatorsCollapsed, setIsDynamicTranslatorsCollapsed] = useState(true);
  const [isDynamicOcrCollapsed, setIsDynamicOcrCollapsed] = useState(true);

  const nativeTranslatorPlugins = useMemo(
    () => nativePlugins.filter((p) => p.has_translator),
    [nativePlugins]
  );

  const nativeOcrPlugins = useMemo(
    () => nativePlugins.filter((p) => p.has_ocr || p.has_text_hook),
    [nativePlugins]
  );

  const nativeSpeechPlugins = useMemo(
    () => nativePlugins.filter((p) => p.has_speech),
    [nativePlugins]
  );

  const [audioDevices, setAudioDevices] = useState<AudioInputDevice[]>([]);
  const [isLoadingDevices, setIsLoadingDevices] = useState(false);

  // OCR RegEx & Text Cleaning Filter Tester State
  const [testFilterInput, setTestFilterInput] = useState<string>(
    '||| Bohaterrrrr: 【Witajcie w nowym świecie!】...... -------'
  );
  const [testFilterOutput, setTestFilterOutput] = useState<string>('');

  const runFilterTest = useCallback(
    async (textToTest: string, currentConf?: TextCleanSettings) => {
      try {
        const conf = currentConf || formData.ocr.text_clean;
        const res = await api.cleanText(textToTest, conf);
        setTestFilterOutput(res);
      } catch (err) {
        console.error('Filter test error:', err);
      }
    },
    [formData.ocr.text_clean]
  );

  useEffect(() => {
    runFilterTest(testFilterInput);
  }, [testFilterInput, formData.ocr.text_clean, runFilterTest]);

  // Mic volume test state
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [micVolume, setMicVolume] = useState(0);
  const micTesterRef = useRef<AudioRecorder | null>(null);
  const micTestTimeoutRef = useRef<number | null>(null);

  // STT test state
  const [isTestingStt, setIsTestingStt] = useState(false);
  const [sttTestSeconds, setSttTestSeconds] = useState(0);
  const sttRecorderRef = useRef<AudioRecorder | null>(null);
  const sttWebSpeechStopRef = useRef<(() => void) | null>(null);
  const chromeSpeechUnlistenRef = useRef<(() => void) | null>(null);
  const sttTimerRef = useRef<number | null>(null);
  const [sttFeedback, setSttFeedback] = useState<{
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
  } | null>(null);

  // Edge Speech model management
  const [edgeModelStatus, setEdgeModelStatus] = useState<EdgeModelStatus | null>(null);
  const [isCheckingEdgeModel, setIsCheckingEdgeModel] = useState(false);
  const [isInstallingEdgeModel, setIsInstallingEdgeModel] = useState(false);
  const [edgeModelFeedback, setEdgeModelFeedback] = useState<string | null>(null);

  const handleCheckEdgeModel = async (overrideLang?: string) => {
    const langToCheck = overrideLang || formData.speech.language || 'en-US';
    setIsCheckingEdgeModel(true);
    setEdgeModelFeedback(null);
    try {
      if (!isEdgeLanguageSupported(langToCheck)) {
        setEdgeModelStatus('unavailable');
        setEdgeModelFeedback(`Język '${langToCheck}' nie jest wspierany przez Microsoft Edge On-Device. Obsługiwane: en-US, de-DE, es-ES, it-IT, pt-PT, ko-KR.`);
        return;
      }
      const status = await checkEdgeModelStatus(
        langToCheck,
        formData.speech.edge_quality || 'dictation'
      );
      setEdgeModelStatus(status);
      if (status === 'available') {
        setEdgeModelFeedback(`Model lokalny dla '${langToCheck}' jest zainstalowany i gotowy do użycia offline.`);
      } else if (status === 'downloadable') {
        setEdgeModelFeedback(`Model dla '${langToCheck}' jest dostępny do pobrania. Kliknij "Pobierz / Zainstaluj model".`);
      } else if (status === 'unavailable') {
        setEdgeModelFeedback(`Model lokalny dla '${langToCheck}' jest obecnie niedostępny w Edge na tym komputerze.`);
      } else {
        setEdgeModelFeedback('Silnik WebView2 nie udostępnia metody sprawdzania modeli on-device.');
      }
    } catch (e) {
      setEdgeModelFeedback(`Błąd sprawdzania statusu: ${e}`);
    } finally {
      setIsCheckingEdgeModel(false);
    }
  };

  const handleInstallEdgeModel = async (overrideLang?: string) => {
    const langToInstall = overrideLang || formData.speech.language || 'en-US';
    setIsInstallingEdgeModel(true);
    setEdgeModelFeedback(`Trwa instalacja pakietu językowego Microsoft Edge dla '${langToInstall}'... Proszę czekać.`);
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
      setEdgeModelFeedback(`Błąd podczas instalacji: ${e}`);
    } finally {
      setIsInstallingEdgeModel(false);
    }
  };

  // Grok Web CDP state & handlers
  const [grokWebStatus, setGrokWebStatus] = useState<GrokWebStatus | null>(null);
  const [grokWebLoading, setGrokWebLoading] = useState(false);
  const [grokTestResult, setGrokTestResult] = useState<string | null>(null);
  const [grokTestLoading, setGrokTestLoading] = useState(false);

  const handleLaunchGrokWeb = async () => {
    setGrokWebLoading(true);
    try {
      const status = await api.launchGrokWeb();
      setGrokWebStatus(status);
    } catch (err: unknown) {
      alert(`Błąd uruchamiania Grok Web: ${String(err)}`);
    } finally {
      setGrokWebLoading(false);
    }
  };

  const handleCheckGrokWebStatus = async () => {
    setGrokWebLoading(true);
    try {
      const status = await api.getGrokWebStatus();
      setGrokWebStatus(status);
    } catch (err: unknown) {
      alert(`Błąd sprawdzania statusu: ${String(err)}`);
    } finally {
      setGrokWebLoading(false);
    }
  };

  const handleTestGrokWeb = async () => {
    setGrokTestLoading(true);
    setGrokTestResult(null);
    try {
      const res = await api.testGrokWebTranslation(
        'The sword was forged in ancient flame. The martial path is long.',
        formData.translation.target_language || 'Polish'
      );
      setGrokTestResult(res);
    } catch (err: unknown) {
      setGrokTestResult(`Błąd: ${String(err)}`);
    } finally {
      setGrokTestLoading(false);
    }
  };

  const refreshAudioDevices = useCallback(async () => {
    setIsLoadingDevices(true);
    try {
      const devices = await getAudioInputDevices();
      setAudioDevices(devices);
    } catch (err) {
      console.error('Błąd pobierania urządzeń audio:', err);
    } finally {
      setIsLoadingDevices(false);
    }
  }, []);

  // Memoized SearchableSelect groups for Speech STT engines
  const speechGroups = useMemo<SearchableSelectGroup[]>(() => {
    const isGroqDll = nativePlugins.some((p) => p.id === 'groq_whisper');
    const isOpenAiDll = nativePlugins.some((p) => p.id === 'openai_whisper');
    const isCustomDll = nativePlugins.some((p) => p.id === 'custom_whisper');

    const externalSpeechPlugins = nativePlugins.filter(
      (p) => p.has_speech && !BUILTIN_SPEECH_IDS.has(p.id)
    );

    return [
      {
        label: 'Google Chrome (Web Speech)',
        icon: <EngineIcon id="chrome" size={14} />,
        options: [
          {
            value: 'ChromeWebSpeech',
            label: 'Google Web Speech',
            description: 'Chrome w tle, działa bez kluczy API, szeroka baza języków',
            badge: 'WEB FREE',
            badgeType: 'free',
            iconId: 'chrome',
            keywords: ['chrome', 'google', 'web speech', 'darmowy', 'mikrofon', 'audio'],
          },
        ],
      },
      {
        label: 'Wbudowane w aplikację (Offline / WebView2)',
        icon: <Cpu size={14} />,
        options: [
          {
            value: 'EdgeSpeech',
            label: 'Microsoft Edge Speech Recognition',
            description: 'Lokalny model On-Device / 100% Offline na dysku bez sieci',
            badge: '100% OFFLINE',
            badgeType: 'offline',
            iconId: 'edge',
            keywords: ['edge', 'microsoft', 'offline', 'on-device', 'lokalny'],
          },
          {
            value: 'WebSpeech',
            label: 'Web Speech API',
            description: 'Standardowy tryb mowy silnika WebView2',
            badge: 'WEBVIEW2',
            badgeType: 'default',
            iconId: 'webspeech',
            keywords: ['webspeech', 'webview2', 'browser'],
          },
        ],
      },
      {
        label: 'Modele Whisper AI (Chmurowe & Lokalne)',
        icon: <EngineIcon id="whisper" size={14} />,
        options: [
          {
            value: 'GroqWhisper',
            label: 'Groq Whisper STT',
            description: 'Zalecany — darmowy, ~200ms latency, whisper-large-v3-turbo',
            badge: isGroqDll ? '.DLL' : 'FREE CLOUD',
            badgeType: isGroqDll ? 'dll' : 'free',
            iconId: 'groq',
            keywords: ['groq', 'whisper', 'szybki', 'darmowy', 'turbo', 'large-v3'],
          },
          {
            value: 'OpenAIWhisper',
            label: 'OpenAI Whisper STT',
            description: 'Oficjalny model whisper-1 od OpenAI',
            badge: isOpenAiDll ? '.DLL' : 'API KEY',
            badgeType: isOpenAiDll ? 'dll' : 'api',
            iconId: 'openai',
            keywords: ['openai', 'whisper', 'whisper-1', 'chatgpt'],
          },
          {
            value: 'CustomWhisper',
            label: 'Własny Whisper / Lokalne API',
            description: 'Ollama, LM Studio, vLLM, self-hosted endpoints',
            badge: isCustomDll ? '.DLL' : 'CUSTOM API',
            badgeType: isCustomDll ? 'dll' : 'dynamic',
            iconId: 'custom_llm',
            keywords: ['custom', 'whisper', 'ollama', 'lm studio', 'vllm', 'local'],
          },
        ],
      },
      ...(externalSpeechPlugins.length > 0
        ? [
            {
              label: 'Zewnętrzne Wtyczki C-ABI (.dll)',
              icon: <EngineIcon id="plugin" size={14} />,
              options: externalSpeechPlugins.map((p) => ({
                value: `plugin:${p.id}`,
                label: cleanPluginName(p.name),
                description: 'Zewnętrzny moduł C-ABI STT (.dll)',
                badge: '.DLL',
                badgeType: 'dll' as const,
                iconId: 'plugin',
                keywords: ['plugin', 'dll', p.id, p.name],
              })),
            },
          ]
        : []),
    ];
  }, [nativePlugins]);

  // Memoized SearchableSelect groups for Translation engines
  const translationGroups = useMemo<SearchableSelectGroup[]>(() => {
    const isGoogleDll = nativePlugins.some((p) => p.id === 'google_free_translator');
    const isDeeplDll = nativePlugins.some((p) => p.id === 'deepl_translator');
    const isCustomLlmDll = nativePlugins.some((p) => p.id === 'custom_llm_translator');
    const isGrokDll = nativePlugins.some((p) => p.id.startsWith('grok_translator'));

    const externalPlugins = nativePlugins.filter(
      (p) => p.has_translator && !BUILTIN_TRANSLATOR_IDS.has(p.id)
    );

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
            badge: isGoogleDll ? '.DLL' : 'WEB FREE',
            badgeType: isGoogleDll ? 'dll' : 'free',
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
            badge: isDeeplDll ? '.DLL' : 'API KEY',
            badgeType: isDeeplDll ? 'dll' : 'api',
            iconId: 'deepl',
            keywords: ['deepl', 'api', 'tlumacz', 'pro'],
          },
          {
            value: 'Grok',
            label: 'Grok API (x.ai)',
            description: 'Zaawansowany model językowy x.ai',
            badge: isGrokDll ? '.DLL' : 'API KEY',
            badgeType: isGrokDll ? 'dll' : 'api',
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
            value: 'GrokWeb',
            label: 'Grok Web (Darmowy Browser CDP)',
            description: 'Automatyzacja Grok.com przez przeglądarkę bez opłat i bez klucza API',
            badge: 'WEB CDP',
            badgeType: 'dynamic' as const,
            iconId: 'groq',
            keywords: ['grok', 'web', 'browser', 'darmowy', 'free', 'cdp', 'chrome', 'edge'],
          },
          {
            value: 'CustomLLM',
            label: 'OpenAI & Custom LLM',
            description: 'Ollama, LM Studio (100% Offline) oraz chmura OpenAI/Claude',
            badge: isCustomLlmDll ? '.DLL' : 'AI / LLM',
            badgeType: isCustomLlmDll ? 'dll' : 'offline',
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
      ...(externalPlugins.length > 0
        ? [
            {
              label: 'Zewnętrzne Wtyczki C-ABI (.dll)',
              icon: <EngineIcon id="plugin" size={14} />,
              options: externalPlugins.map((p) => ({
                value: `plugin:${p.id}`,
                label: cleanPluginName(p.name),
                description: 'Zewnętrzny moduł tłumaczący C-ABI (.dll)',
                badge: '.DLL',
                badgeType: 'dll' as const,
                iconId: 'plugin',
                keywords: ['plugin', 'dll', p.id, p.name],
              })),
            },
          ]
        : []),
      {
        label: 'Inne Opcje',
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
  }, [nativePlugins, dynamicTranslators]);

  const promptProfileOptions: SearchableSelectOption[] = useMemo(
    () => [
      {
        value: 'general',
        label: 'Ogólny (Dialogi filmowe)',
        description: 'Naturalne tłumaczenie dialogów, filmów i seriali',
        badge: 'Standard',
        badgeType: 'default',
      },
      {
        value: 'english_polish',
        label: 'Angielski → Polski',
        description: 'Zoptymalizowany pod specyfikę gramatyki i idiomy PL',
        badge: 'Precyzyjny',
        badgeType: 'free',
      },
      {
        value: 'chinese_cultivation',
        label: 'Chiński (Donghua / Kultywacja / Mitologia)',
        description: 'Zachowuje terminologię Xianxia/Wuxia: Qi, Dantian, kultywacja',
        badge: 'Donghua',
        badgeType: 'api',
      },
      {
        value: 'custom',
        label: 'Własny niestandardowy prompt',
        description: 'Definiowany przez użytkownika w polu tekstowym poniżej',
        badge: 'Custom',
        badgeType: 'dynamic',
      },
    ],
    []
  );

  const stopMicTest = useCallback(() => {
    if (micTestTimeoutRef.current) {
      clearTimeout(micTestTimeoutRef.current);
      micTestTimeoutRef.current = null;
    }
    if (micTesterRef.current) {
      micTesterRef.current.cancel();
      micTesterRef.current = null;
    }
    setIsTestingMic(false);
    setMicVolume(0);
  }, []);

  const handleToggleMicTest = async () => {
    if (isTestingMic) {
      stopMicTest();
      return;
    }

    if (isTestingStt) {
      await finishSttTest();
    }

    try {
      const recorder = new AudioRecorder();
      micTesterRef.current = recorder;
      setIsTestingMic(true);
      setMicVolume(0);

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
      alert(`Nie udało się otworzyć wybranego mikrofonu: ${err}`);
    }
  };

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

    if (!sttRecorderRef.current) return;
    const recorder = sttRecorderRef.current;
    sttRecorderRef.current = null;

    setSttFeedback({
      type: 'info',
      title: 'Transkrypcja AI w toku...',
      message: `Przesyłanie nagrania audio do silnika ${normalizedSpeechProvider}...`,
    });

    try {
      const { base64, durationSec } = await recorder.stop();
      const lang = formData.speech.language || 'auto';
      const provider = normalizedSpeechProvider;

      const transcript = await api.transcribeAudio(base64, 'wav', lang, provider);
      const trimmed = transcript.trim();

      if (!trimmed) {
        setSttFeedback({
          type: 'error',
          title: 'Brak rozpoznanej mowy w nagraniu',
          message: `Nagranie (${durationSec.toFixed(1)}s) było ciche lub Whisper nie rozpoznał słów. Upewnij się, że mikrofon nie jest wyciszony.`,
        });
      } else {
        setSttFeedback({
          type: 'success',
          title: `Transkrypcja udana (${provider}, ${durationSec.toFixed(1)}s)!`,
          message: `Rozpoznany tekst: "${trimmed}"`,
        });
      }
    } catch (err: unknown) {
      setSttFeedback({
        type: 'error',
        title: `Błąd transkrypcji (${normalizedSpeechProvider})`,
        message: String(err),
      });
    }
  }, [normalizedSpeechProvider, formData.speech.language]);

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
      title: 'Nasłuchiwanie mikrofonu (Test STT)...',
      message: 'Mów teraz do mikrofonu (np. "Raz dwa trzy, test rozpoznawania"). Po zakończeniu kliknij przycisk ponownie, aby zatrzymać i transkrybować.',
    });

    setIsTestingStt(true);
    setSttTestSeconds(0);

    if (sttTimerRef.current) clearInterval(sttTimerRef.current);
    sttTimerRef.current = window.setInterval(() => {
      setSttTestSeconds((prev) => prev + 1);
    }, 1000);

    if (provider === 'ChromeWebSpeech') {
      const lang = formData.speech.language || 'pl-PL';
      setSttFeedback({
        type: 'info',
        title: 'Uruchamianie silnika Google Chrome w tle...',
        message: 'Nawiązywanie połączenia z procesem Google Speech (Chrome)...',
      });

      try {
        const unlisten = await listen<{ type: string; text?: string; error?: string }>(
          'chrome-speech-event',
          (event) => {
            const payload = event.payload;
            if (payload.type === 'started') {
              setSttFeedback({
                type: 'info',
                title: 'Google Chrome nasłuchuje (mów do mikrofonu)...',
                message: 'Mów teraz do mikrofonu. Rozpoznawanie Google Speech działa w czasie rzeczywistym.',
              });
            } else if (payload.type === 'interim' && payload.text) {
              setSttFeedback({
                type: 'info',
                title: 'Rozpoznawanie na żywo (Google Chrome)...',
                message: payload.text,
              });
            } else if (payload.type === 'final' && payload.text) {
              setSttFeedback({
                type: 'success',
                title: 'Google Chrome rozpoznał mowę!',
                message: `Rozpoznany tekst: "${payload.text}"`,
              });
              finishSttTest();
            } else if (payload.type === 'error') {
              setSttFeedback({
                type: 'error',
                title: 'Błąd Google Chrome Speech',
                message: payload.error || 'Nieznany błąd',
              });
              finishSttTest();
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
          title: 'Nie udało się uruchomić Google Chrome Speech',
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
          title: 'SpeechRecognition API nie jest obsługiwane',
          message: 'Silnik WebView2 nie udostępnia interfejsu SpeechRecognition.',
        });
        return;
      }

      const isEdge = provider === 'EdgeSpeech' || (provider === 'WebSpeech' && formData.speech.edge_process_locally);

      if (isEdge && !isEdgeLanguageSupported(formData.speech.language)) {
        setIsTestingStt(false);
        if (sttTimerRef.current) clearInterval(sttTimerRef.current);
        setSttFeedback({
          type: 'error',
          title: 'Język nieobsługiwany przez silnik Edge WebView2',
          message: `Lokalny silnik Edge WebView2 nie obsługuje języka "${formData.speech.language || 'auto'}". Wspierane języki on-device w Edge: en-US, de-DE, es-ES, it-IT, pt-PT, ko-KR. Aby dyktować po polsku bez ograniczeń, wybierz "Google Web Speech (Chrome w tle)" lub "Groq Whisper".`,
          action: {
            label: '👉 Przełącz na Google Web Speech (Chrome w tle)',
            onClick: () => {
              setFormData((prev) => ({
                ...prev,
                speech: { ...prev.speech, active_provider: 'ChromeWebSpeech' },
              }));
              setSttFeedback({
                type: 'info',
                title: 'Przełączono na Google Web Speech',
                message: 'Dostawca transkrypcji zmieniony na Google Web Speech (Chrome w tle). Kliknij "Przetestuj transkrypcję (ChromeWebSpeech)".',
              });
            },
          },
          secondaryAction: {
            label: 'Przełącz na Groq Whisper',
            onClick: () => {
              setFormData((prev) => ({
                ...prev,
                speech: { ...prev.speech, active_provider: 'GroqWhisper' },
              }));
              setSttFeedback({
                type: 'info',
                title: 'Przełączono na Groq Whisper',
                message: 'Dostawca transkrypcji zmieniony na Groq Whisper. Kliknij "Przetestuj transkrypcję (GroqWhisper)".',
              });
            },
          },
        });
        return;
      }

      const stop = startWebSpeechRecognition(
        formData.speech.language || 'pl-PL',
        (interim) => {
          setSttFeedback({
            type: 'info',
            title: isEdge ? 'Rozpoznawanie lokalne Edge (On-Device)...' : 'Rozpoznawanie na żywo (Web Speech)...',
            message: interim,
          });
        },
        (final) => {
          setIsTestingStt(false);
          if (sttTimerRef.current) clearInterval(sttTimerRef.current);
          setSttFeedback({
            type: 'success',
            title: isEdge ? 'Microsoft Edge (On-Device) rozpoznał mowę!' : 'Web Speech API rozpoznało mowę!',
            message: `Rozpoznany tekst: "${final}"`,
          });
        },
        (err) => {
          setIsTestingStt(false);
          if (sttTimerRef.current) clearInterval(sttTimerRef.current);
          const isLangError = err === 'language-not-supported';
          const isNetError = err === 'network';
          const friendly = isNetError
            ? 'Błąd sieci (network): Silnik WebView2 próbował połączyć się z chmurą mowy bez kluczy Google. Zalecamy przełączenie dostawcy na Groq Whisper.'
            : err === 'not-allowed'
            ? 'Brak uprawnień do mikrofonu w systemie Windows.'
            : isLangError
            ? `Brak obsługi języka "${formData.speech.language || 'auto'}" w silniku mowy Windows. Silnik WebView2 nie ma chmury Google Speech i korzysta z pakietów systemowych Windows (dla języka polskiego domyślnie brak pakietu), a tryb "auto" nie jest wspierany przez Web Speech. Przełącz na Groq Whisper (obsługuje "auto" i polski bez instalacji).`
            : `Błąd silnika mowy: ${err}`;
          setSttFeedback({
            type: 'error',
            title: 'Błąd rozpoznawania mowy',
            message: friendly,
            action: (isLangError || isNetError) ? {
              label: '👉 Przełącz na Google Web Speech (Chrome w tle)',
              onClick: () => {
                setFormData((prev) => ({
                  ...prev,
                  speech: { ...prev.speech, active_provider: 'ChromeWebSpeech' },
                }));
                setSttFeedback({
                  type: 'info',
                  title: 'Przełączono dostawcę na Google Web Speech',
                  message: 'Dostawca transkrypcji został zmieniony na Google Web Speech (Chrome w tle). Kliknij "Przetestuj transkrypcję (ChromeWebSpeech)".',
                });
              },
            } : undefined,
            secondaryAction: (isLangError || isNetError) ? {
              label: 'Przełącz na Groq Whisper',
              onClick: () => {
                setFormData((prev) => ({
                  ...prev,
                  speech: { ...prev.speech, active_provider: 'GroqWhisper' },
                }));
                setSttFeedback({
                  type: 'info',
                  title: 'Przełączono dostawcę na Groq Whisper',
                  message: 'Dostawca transkrypcji został zmieniony. Kliknij "Przetestuj transkrypcję (GroqWhisper)", aby sprawdzić działanie Whisper AI.',
                });
              },
            } : undefined,
          });
        },
        {
          processLocally: isEdge ? (formData.speech.edge_process_locally ?? true) : false,
          quality: formData.speech.edge_quality || 'dictation',
        }
      );
      sttWebSpeechStopRef.current = stop;
      return;
    }

    try {
      const recorder = new AudioRecorder();
      sttRecorderRef.current = recorder;
      await recorder.start(
        undefined,
        formData.speech.microphone_device_id
      );
    } catch (err) {
      setIsTestingStt(false);
      if (sttTimerRef.current) clearInterval(sttTimerRef.current);
      setSttFeedback({
        type: 'error',
        title: 'Błąd dostępu do mikrofonu',
        message: `Nie udało się uruchomić nagrywania: ${err}`,
      });
    }
  };

  useEffect(() => {
    return () => {
      stopMicTest();
      if (sttRecorderRef.current) {
        sttRecorderRef.current.cancel();
      }
      if (sttWebSpeechStopRef.current) {
        sttWebSpeechStopRef.current();
      }
      if (chromeSpeechUnlistenRef.current) {
        chromeSpeechUnlistenRef.current();
        api.stopChromeSpeech().catch(() => {});
      }
      if (sttTimerRef.current) {
        clearInterval(sttTimerRef.current);
      }
    };
  }, [stopMicTest]);

  useEffect(() => {
    api.getDynamicTranslators().then(setDynamicTranslators).catch(console.error);
    api.getDynamicOcrEngines().then(setDynamicOcrEngines).catch(console.error);
    api.getNativePlugins().then(setNativePlugins).catch(console.error);
    refreshAudioDevices();
  }, [refreshAudioDevices]);

  const handleReloadNativePlugins = async () => {
    setIsReloadingNative(true);
    try {
      const list = await api.reloadNativePlugins();
      setNativePlugins(list);
      setNativeReloadMsg(`Przeładowano (${list.length} wtyczek .dll)`);
      setTimeout(() => setNativeReloadMsg(null), 3500);
    } catch (err) {
      setNativeReloadMsg(`Błąd: ${err}`);
      setTimeout(() => setNativeReloadMsg(null), 4000);
    } finally {
      setIsReloadingNative(false);
    }
  };

  const handleReloadPlugins = async () => {
    setIsReloadingPlugins(true);
    try {
      const list = await api.reloadDynamicTranslators();
      setDynamicTranslators(list);
      setPluginReloadMsg(`Przeładowano (${list.length} wtyczek)`);
      setTimeout(() => setPluginReloadMsg(null), 3500);
    } catch (err) {
      setPluginReloadMsg(`Błąd: ${err}`);
      setTimeout(() => setPluginReloadMsg(null), 4000);
    } finally {
      setIsReloadingPlugins(false);
    }
  };

  const handleReloadOcrPlugins = async () => {
    setIsReloadingOcr(true);
    try {
      const list = await api.reloadDynamicOcrEngines();
      setDynamicOcrEngines(list);
      setOcrReloadMsg(`Przeładowano (${list.length} wtyczek OCR)`);
      setTimeout(() => setOcrReloadMsg(null), 3500);
    } catch (err) {
      setOcrReloadMsg(`Błąd: ${err}`);
      setTimeout(() => setOcrReloadMsg(null), 4000);
    } finally {
      setIsReloadingOcr(false);
    }
  };

  const handleToggleOcrEngine = async (id: string, currentEnabled: boolean) => {
    try {
      const newStatus = !currentEnabled;
      await api.toggleDynamicOcrEngine(id, newStatus);
      setDynamicOcrEngines((prev) =>
        prev.map((e) => (e.id === id ? { ...e, enabled: newStatus } : e))
      );
    } catch (err) {
      alert(`Błąd zmiany stanu wtyczki OCR: ${err}`);
    }
  };

  const handleSelectTranslatorPlugin = (plugin: NativePluginInfo) => {
    setFormData((prev) => ({
      ...prev,
      translation: {
        ...prev.translation,
        active_provider: BUILTIN_TRANSLATOR_IDS.has(plugin.id)
          ? (plugin.id === 'google_free_translator'
              ? 'GoogleFree'
              : plugin.id === 'deepl_translator'
              ? 'DeepL'
              : plugin.id === 'custom_llm_translator'
              ? 'CustomLLM'
              : 'Grok')
          : `plugin:${plugin.id}`,
      },
    }));
  };

  const handleSelectOcrPlugin = (plugin: NativePluginInfo) => {
    let activeEngine = plugin.id;
    if (plugin.id === 'windows_ocr') activeEngine = 'windows_ocr';
    else if (plugin.id === 'tesseract_ocr') activeEngine = 'tesseract';
    else if (plugin.id === 'rapid_ocr') activeEngine = 'rapid_ocr';
    else if (plugin.id === 'baidu_ocr') activeEngine = 'baidu';
    else if (plugin.id === 'capture2text_ocr') activeEngine = 'capture2text';
    else if (plugin.id === 'google_vision_ocr') activeEngine = 'google_vision_ocr';

    setFormData((prev) => ({
      ...prev,
      ocr: {
        ...prev.ocr,
        active_engine: activeEngine,
        windows_local: activeEngine === 'windows_ocr',
        google_free: activeEngine === 'google_free',
        tesseract: activeEngine === 'tesseract',
        rapid_ocr: activeEngine === 'rapid_ocr',
        baidu: activeEngine === 'baidu',
        capture2text: activeEngine === 'capture2text',
      },
    }));
  };

  const handleSelectSpeechPlugin = (plugin: NativePluginInfo) => {
    const provider = BUILTIN_SPEECH_IDS.has(plugin.id)
      ? (plugin.id === 'groq_whisper'
          ? 'GroqWhisper'
          : plugin.id === 'openai_whisper'
          ? 'OpenAIWhisper'
          : 'CustomWhisper')
      : `plugin:${plugin.id}`;

    setFormData((prev) => ({
      ...prev,
      speech: {
        ...prev.speech,
        active_provider: provider as AppSettings['speech']['active_provider'],
      },
    }));
  };

  const isTranslatorPluginSelected = (plugin: NativePluginInfo) => {
    return (
      formData.translation.active_provider === `plugin:${plugin.id}` ||
      formData.translation.active_provider === plugin.id ||
      (plugin.id === 'google_free_translator' && normalizedTranslationProvider === 'GoogleFree') ||
      (plugin.id === 'deepl_translator' && normalizedTranslationProvider === 'DeepL') ||
      (plugin.id === 'custom_llm_translator' && normalizedTranslationProvider === 'CustomLLM') ||
      ((plugin.id === 'grok_translator' || plugin.id === 'grok_translator_plugin') && normalizedTranslationProvider === 'Grok')
    );
  };

  const isOcrPluginSelected = (plugin: NativePluginInfo) => {
    const active = formData.ocr.active_engine || 'windows_ocr';
    if (active === plugin.id) return true;
    if (plugin.id === 'windows_ocr' && (active === 'windows_ocr' || active === 'windows_local' || active === 'windows')) return true;
    if (plugin.id === 'tesseract_ocr' && (active === 'tesseract' || active === 'tesseract_ocr')) return true;
    if (plugin.id === 'rapid_ocr' && (active === 'rapid_ocr' || active === 'rapid')) return true;
    if (plugin.id === 'baidu_ocr' && (active === 'baidu' || active === 'baidu_ocr')) return true;
    if (plugin.id === 'capture2text_ocr' && (active === 'capture2text' || active === 'capture2text_ocr')) return true;
    if (plugin.id === 'google_vision_ocr' && (active === 'google_vision' || active === 'google_vision_ocr' || active === 'google_api')) return true;
    return active === `plugin:${plugin.id}`;
  };

  const isSpeechPluginSelected = (plugin: NativePluginInfo) => {
    return (
      (plugin.id === 'groq_whisper' && normalizedSpeechProvider === 'GroqWhisper') ||
      (plugin.id === 'openai_whisper' && normalizedSpeechProvider === 'OpenAIWhisper') ||
      (plugin.id === 'custom_whisper' && normalizedSpeechProvider === 'CustomWhisper') ||
      formData.speech.active_provider === `plugin:${plugin.id}` ||
      formData.speech.active_provider === plugin.id
    );
  };

  const hasUnsavedChanges = JSON.stringify(formData) !== JSON.stringify(settings);

  const handleSave = async () => {
    try {
      const sanitizedData: AppSettings = {
        ...formData,
        translation: {
          ...formData.translation,
          active_provider: normalizedTranslationProvider,
        },
        speech: {
          ...formData.speech,
          active_provider: normalizedSpeechProvider as AppSettings['speech']['active_provider'],
        },
      };
      await api.saveSettings(sanitizedData);
      onUpdateSettings(sanitizedData);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2500);
    } catch (e) {
      alert(`Błąd zapisu ustawień: ${e}`);
    }
  };

  const handleReset = () => {
    setFormData(settings);
    const parsed = parseFloat(settings.ui?.scaling || '100%');
    document.documentElement.style.zoom = !isNaN(parsed) && parsed >= 50 && parsed <= 250 ? `${parsed / 100}` : '1';
    if (settings.ui?.theme === 'light' || settings.ui?.theme === 'dark') {
      document.documentElement.setAttribute('data-theme', settings.ui.theme);
      document.body.setAttribute('data-theme', settings.ui.theme);
    }
  };

  // Restore saved scale and theme on unmount if user navigated away without saving
  useEffect(() => {
    return () => {
      const parsed = parseFloat(settings.ui?.scaling || '100%');
      document.documentElement.style.zoom = !isNaN(parsed) && parsed >= 50 && parsed <= 250 ? `${parsed / 100}` : '1';
      if (settings.ui?.theme === 'light' || settings.ui?.theme === 'dark') {
        document.documentElement.setAttribute('data-theme', settings.ui.theme);
        document.body.setAttribute('data-theme', settings.ui.theme);
      }
    };
  }, [settings.ui?.scaling, settings.ui?.theme]);

  const enabledOcrCount = [
    formData.ocr.google_free,
    formData.ocr.windows_local,
    formData.ocr.tesseract,
    formData.ocr.rapid_ocr,
    formData.ocr.baidu,
    formData.ocr.capture2text,
    formData.ocr.google_api,
    ...dynamicOcrEngines.filter((e) => e.enabled),
  ].filter(Boolean).length;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Chrome-Style Tab Bar Header */}
      <div className="chrome-tabs-wrapper">
        <div className="chrome-tabs-bar">
          <button
            type="button"
            onClick={() => setActiveTab('ocr')}
            className={`chrome-tab ${activeTab === 'ocr' ? 'active' : ''}`}
            title="Konfiguracja silników rozpoznawania znaków (OCR)"
          >
            <Camera size={15} className="chrome-tab-icon" />
            <span className="chrome-tab-label">{t('settings.tabOcr')}</span>
            {enabledOcrCount > 0 && (
              <span className="chrome-tab-badge">{enabledOcrCount}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('translation')}
            className={`chrome-tab ${activeTab === 'translation' ? 'active' : ''}`}
            title="Dostawcy tłumaczeń, API i modele LLM"
          >
            <Languages size={15} className="chrome-tab-icon" />
            <span className="chrome-tab-label">{t('settings.tabTranslation')}</span>
            {dynamicTranslators.length > 0 && (
              <span className="chrome-tab-badge">+{dynamicTranslators.length}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('subtitles')}
            className={`chrome-tab ${activeTab === 'subtitles' ? 'active' : ''}`}
            title="Ustawienia chunkingu, promptów i napisów dwujęzycznych"
          >
            <Subtitles size={15} className="chrome-tab-icon" />
            <span className="chrome-tab-label">{t('settings.tabSubtitles')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('speech')}
            className={`chrome-tab ${activeTab === 'speech' ? 'active' : ''}`}
            title="Rozpoznawanie mowy na żywo i mikrofon (Speech-to-Text)"
          >
            <Mic size={15} className="chrome-tab-icon" />
            <span className="chrome-tab-label">{t('settings.tabSpeech')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ui')}
            className={`chrome-tab ${activeTab === 'ui' ? 'active' : ''}`}
            title="Motyw graficzny, skalowanie i globalne skróty klawiszowe"
          >
            <Monitor size={15} className="chrome-tab-icon" />
            <span className="chrome-tab-label">{t('settings.tabUi')}</span>
          </button>
        </div>

        {/* Quick status indicator / unsaved notice in the tab bar */}
        <div className="flex items-center gap-3 pb-2 text-xs">
          {hasUnsavedChanges && (
            <span className="text-[11px] font-medium text-[var(--accent)] flex items-center gap-1.5 animate-pulse">
              <span className="w-2 h-2 rounded-full bg-[var(--accent)] inline-block" />
              Niezapisane zmiany
            </span>
          )}
          {savedSuccess && (
            <span className="text-[11px] font-medium text-[var(--c-new)] flex items-center gap-1">
              <Check size={13} />
              Zapisano
            </span>
          )}
        </div>
      </div>

      {/* Main Settings Form Body */}
      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5">
        {/* TAB 1: OCR Settings */}
        {activeTab === 'ocr' && (
          <div className="settings-cards-grid">
            {/* Row 1: 3 OCR Engine Configuration Cards Side by Side */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 col-span-full">
              {/* Card 1: Tesseract & Capture2Text paths */}
              <div className="settings-card flex flex-col h-full">
                <div className="settings-card-header">
                  <div className="settings-card-title">
                    <FileCode size={17} color="var(--accent)" />
                    <h3>Lokalne Ścieżki Silników OCR</h3>
                  </div>
                  <span className="settings-badge">Lokalne pliki EXE</span>
                </div>
                <div className="settings-card-body flex-1 flex flex-col justify-between">
                  <div className="form-group">
                    <label className="form-label flex items-center gap-1.5">
                      <span>Ścieżka tesseract.exe:</span>
                      <HelpTip text="Wymagane do działania silnika Tesseract OCR (pełna ścieżka do pliku tesseract.exe)." side="bottom" align="left" />
                    </label>
                    <input
                      type="text"
                      value={formData.ocr.tesseract_exe_path}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          ocr: { ...formData.ocr, tesseract_exe_path: e.target.value },
                        })
                      }
                      className="form-input"
                      placeholder="C:\Program Files\Tesseract-OCR\tesseract.exe"
                    />
                  </div>

                  <div className="form-group mb-0">
                    <label className="form-label flex items-center gap-1.5">
                      <span>Ścieżka Capture2Text_CLI.exe:</span>
                      <HelpTip text="Opcjonalna ścieżka do narzędzia Capture2Text_CLI.exe na dysku." side="bottom" align="left" />
                    </label>
                    <input
                      type="text"
                      value={formData.ocr.capture2text_exe_path}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          ocr: { ...formData.ocr, capture2text_exe_path: e.target.value },
                        })
                      }
                      className="form-input"
                      placeholder="D:\Capture2Text\Capture2Text_CLI.exe"
                    />
                  </div>
                </div>
              </div>

              {/* Card 2: Baidu AIP Cloud OCR */}
              <div className="settings-card flex flex-col h-full">
                <div className="settings-card-header">
                  <div className="settings-card-title">
                    <KeyRound size={17} color="var(--accent)" />
                    <h3>Baidu AIP OCR (Klucze API)</h3>
                  </div>
                  <span className="settings-badge">Chmura</span>
                </div>
                <div className="settings-card-body flex-1 flex flex-col justify-between">
                  <div className="form-group">
                    <label className="form-label flex items-center gap-1.5">
                      <span>App ID:</span>
                      <HelpTip text="Identyfikator aplikacji z panelu Baidu AI Cloud." side="bottom" align="left" />
                    </label>
                    <input
                      type="text"
                      value={formData.ocr.baidu_app_id}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          ocr: { ...formData.ocr, baidu_app_id: e.target.value },
                        })
                      }
                      className="form-input"
                      placeholder="np. 12345678"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label flex items-center gap-1.5">
                      <span>API Key:</span>
                      <HelpTip text="Klucz API Baidu OCR z uprawnieniami do rozpoznawania pisma." side="bottom" align="left" />
                    </label>
                    <input
                      type="password"
                      value={formData.ocr.baidu_api_key}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          ocr: { ...formData.ocr, baidu_api_key: e.target.value },
                        })
                      }
                      className="form-input"
                    />
                  </div>

                  <div className="form-group mb-0">
                    <label className="form-label flex items-center gap-1.5">
                      <span>Secret Key:</span>
                      <HelpTip text="Klucz prywatny powiązany z kontem Baidu AIP." side="bottom" align="left" />
                    </label>
                    <input
                      type="password"
                      value={formData.ocr.baidu_secret_key}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          ocr: { ...formData.ocr, baidu_secret_key: e.target.value },
                        })
                      }
                      className="form-input"
                    />
                  </div>
                </div>
              </div>

              {/* Card 3: Google Cloud Vision API */}
              <div className="settings-card flex flex-col h-full">
                <div className="settings-card-header">
                  <div className="settings-card-title">
                    <KeyRound size={17} color="var(--accent)" />
                    <h3>Google Cloud Vision API</h3>
                  </div>
                  <span className="settings-badge">Service Account</span>
                </div>
                <div className="settings-card-body flex-1 flex flex-col justify-between">
                  <div className="form-group mb-0">
                    <label className="form-label flex items-center gap-1.5">
                      <span>Plik poświadczeń JSON (service account):</span>
                      <HelpTip text="Klucz konta usługi Google Cloud (Service Account JSON) z uprawnieniami Cloud Vision API." side="bottom" align="left" />
                    </label>
                    <input
                      type="text"
                      value={formData.ocr.google_vision_creds_path}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          ocr: { ...formData.ocr, google_vision_creds_path: e.target.value },
                        })
                      }
                      className="form-input"
                      placeholder="C:\Users\User\credentials.json"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Card: Natywne Wtyczki OCR (.dll abi_stable) */}
            <div className="settings-card full-width">
              <div
                className="settings-card-header cursor-pointer select-none hover:bg-[var(--panel-hover)] transition-colors"
                onClick={() => setIsNativeOcrCollapsed((prev) => !prev)}
              >
                <div className="settings-card-title">
                  <Cpu size={17} color="var(--accent)" />
                  <h3>Natywne Wtyczki OCR (.dll abi_stable)</h3>
                  <HelpTip text="Wtyczki silników rozpoznawania pisma (OCR) oraz przechwytywania w technologii abi_stable (.dll). Wykonywane bezpośrednio na procesorze / GPU z zerowym narzutem." side="bottom" align="left" />
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-medium">
                    {nativeOcrPlugins.length} {nativeOcrPlugins.length === 1 ? 'wtyczka' : nativeOcrPlugins.length < 5 ? 'wtyczki' : 'wtyczek'}
                  </span>
                </div>
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <span className="settings-badge" title="100% natywna prędkość procesora, zero rekompilacji">
                    0 ms Zero-Copy
                  </span>
                  <button
                    type="button"
                    onClick={handleReloadNativePlugins}
                    disabled={isReloadingNative}
                    className="button button-secondary text-xs px-2.5 py-1 flex items-center gap-1.5"
                    title="Przeładuj pliki .dll w locie z folderu plugins/"
                  >
                    <RefreshCw size={12} className={isReloadingNative ? 'animate-spin' : ''} />
                    <span>Przeładuj (.dll)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsNativeOcrCollapsed((prev) => !prev)}
                    className="p-1 rounded hover:bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer flex items-center gap-1 text-xs"
                    title={isNativeOcrCollapsed ? 'Rozwiń listę wtyczek' : 'Zwiń listę wtyczek'}
                    aria-expanded={!isNativeOcrCollapsed}
                  >
                    <span className="text-[11px] hidden sm:inline text-[var(--fg-dim)] font-medium">
                      {isNativeOcrCollapsed ? 'Rozwiń' : 'Zwiń'}
                    </span>
                    <ChevronDown
                      size={15}
                      className={`transition-transform duration-200 ${
                        isNativeOcrCollapsed ? '' : 'rotate-180 text-[var(--accent)]'
                      }`}
                    />
                  </button>
                </div>
              </div>
              {!isNativeOcrCollapsed && (
                <div className="settings-card-body">
                  {nativeReloadMsg && (
                    <div className="mb-3 text-xs p-2 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]">
                      {nativeReloadMsg}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                    {nativeOcrPlugins.map((plugin) => {
                      const isSelected = isOcrPluginSelected(plugin);

                      return (
                        <div
                          key={plugin.id}
                          className={`p-3 rounded-lg border transition-all flex flex-col justify-between gap-2.5 ${
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--accent)]/10 shadow-xs ring-1 ring-[var(--accent)]/30'
                              : 'border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between mb-1 gap-1.5">
                              <span className="font-semibold text-xs text-[var(--fg-heading)] truncate">
                                {cleanPluginName(plugin.name)}
                              </span>
                              <span className="text-[9.5px] uppercase font-mono px-1.5 py-0.5 rounded select-badge-dll shrink-0 font-bold">
                                .DLL
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--fg-dim)] font-mono truncate" title={plugin.file_name}>
                              {plugin.file_name}
                            </div>
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              {plugin.has_ocr && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded select-badge-offline font-semibold">
                                  OCR
                                </span>
                              )}
                              {plugin.has_text_hook && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded select-badge-api font-semibold">
                                  Text Hooker
                                </span>
                              )}
                              {plugin.has_ocr && (plugin.id === 'windows_ocr' || plugin.id === 'google_vision_ocr' ? (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 font-semibold flex items-center gap-1" title="Wspiera inteligentne wklejanie w miejsce tekstu (In-Place Gaming HUD)">
                                  <Gamepad2 size={10} /> In-Place
                                </span>
                              ) : (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-500/15 text-zinc-400 border border-zinc-500/20 font-semibold flex items-center gap-1" title="Działa w trybie pływającego dymka HUD">
                                  <MessageSquare size={10} /> Dymek
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="pt-2 border-t border-[var(--border)]/60 flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
                            <span>Status: Gotowa</span>
                            {plugin.has_ocr ? (
                              isSelected ? (
                                <span className="text-[var(--accent)] font-semibold text-xs flex items-center gap-1">
                                  <Check size={13} className="text-[var(--accent)]" />
                                  <span>Wybrany silnik OCR</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleSelectOcrPlugin(plugin)}
                                  className="text-xs text-[var(--accent)] hover:underline font-medium cursor-pointer"
                                >
                                  Wybierz jako główny
                                </button>
                              )
                            ) : plugin.has_text_hook ? (
                              <span className="text-[11px] text-[var(--fg-dim)] italic">Dostępny w widoku OCR</span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                    {nativeOcrPlugins.length === 0 && (
                      <div className="col-span-full py-4 text-center text-xs text-[var(--fg-dim)]">
                        Brak plików OCR .dll w folderze plugins/.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Card: Dynamiczne Wtyczki OCR (QuickJS) */}
            <div className="settings-card full-width">
              <div
                className="settings-card-header cursor-pointer select-none hover:bg-[var(--panel-hover)] transition-colors"
                onClick={() => setIsDynamicOcrCollapsed((prev) => !prev)}
              >
                <div className="settings-card-title">
                  <Puzzle size={17} color="var(--accent)" />
                  <h3>Dynamiczne Wtyczki OCR (QuickJS)</h3>
                  <HelpTip text="Wtyczki webowych scraperów OCR wykonywane wewnątrz silnika JavaScript (QuickJS). Możesz dodawać i modyfikować pliki provider.js w extensions/ocr/ bez rekompilacji." side="bottom" align="left" />
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-medium">
                    {dynamicOcrEngines.length} {dynamicOcrEngines.length === 1 ? 'wtyczka' : dynamicOcrEngines.length < 5 ? 'wtyczki' : 'wtyczek'}
                  </span>
                </div>
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  {ocrReloadMsg && (
                    <span className="text-xs text-[var(--accent)] font-medium">{ocrReloadMsg}</span>
                  )}
                  <button
                    type="button"
                    onClick={handleReloadOcrPlugins}
                    disabled={isReloadingOcr}
                    className="btn btn-secondary text-xs py-1 px-2.5 flex items-center gap-1.5"
                    title="Przeładuj wtyczki OCR z dysku bez rekompilacji"
                  >
                    <RefreshCw size={13} className={isReloadingOcr ? 'animate-spin' : ''} />
                    <span>{isReloadingOcr ? 'Przeładowywanie...' : 'Przeładuj wtyczki OCR'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsDynamicOcrCollapsed((prev) => !prev)}
                    className="p-1 rounded hover:bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer flex items-center gap-1 text-xs"
                    title={isDynamicOcrCollapsed ? 'Rozwiń listę wtyczek' : 'Zwiń listę wtyczek'}
                    aria-expanded={!isDynamicOcrCollapsed}
                  >
                    <span className="text-[11px] hidden sm:inline text-[var(--fg-dim)] font-medium">
                      {isDynamicOcrCollapsed ? 'Rozwiń' : 'Zwiń'}
                    </span>
                    <ChevronDown
                      size={15}
                      className={`transition-transform duration-200 ${
                        isDynamicOcrCollapsed ? '' : 'rotate-180 text-[var(--accent)]'
                      }`}
                    />
                  </button>
                </div>
              </div>
              {!isDynamicOcrCollapsed && (
                <div className="settings-card-body">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {dynamicOcrEngines.map((plugin) => (
                      <div
                        key={plugin.id}
                        className={`p-3 rounded-lg border flex flex-col justify-between transition-all ${
                          plugin.enabled
                            ? 'border-[var(--accent)] bg-[var(--accent)]/5'
                            : 'border-[var(--border)] bg-[var(--bg-card)]'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-semibold text-sm text-[var(--fg)]">{plugin.name}</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-input)] text-[var(--fg-dim)] border border-[var(--border)]">
                              v{plugin.version}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--fg-dim)] line-clamp-2 mb-2">
                            {plugin.description || 'Brak opisu wtyczki'}
                          </p>
                        </div>

                        <div className="pt-2 border-t border-[var(--border)]/60 flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
                          <span>Autor: {plugin.author || 'Nieznany'}</span>
                          <button
                            type="button"
                            onClick={() => handleToggleOcrEngine(plugin.id, plugin.enabled)}
                            className={`text-xs font-medium px-2 py-0.5 rounded transition-colors ${
                              plugin.enabled
                                ? 'bg-[var(--accent)] text-white'
                                : 'bg-[var(--bg-input)] text-[var(--fg-dim)] hover:text-[var(--fg)] border border-[var(--border)]'
                            }`}
                          >
                            {plugin.enabled ? 'Włączona' : 'Wyłączona'}
                          </button>
                        </div>
                      </div>
                    ))}
                    {dynamicOcrEngines.length === 0 && (
                      <div className="col-span-full py-4 text-center text-xs text-[var(--fg-dim)]">
                        Brak zainstalowanych wtyczek w folderze extensions/ocr.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Card: Filtry RegEx & Czyszczenie tekstu OCR */}
            {(() => {
              const cleanConf: TextCleanSettings = formData.ocr.text_clean || {
                enabled: true,
                remove_duplicate_chars: true,
                max_duplicate_chars: 2,
                trim_symbols_noise: true,
                remove_empty_lines: true,
                remove_dialogue_brackets: false,
                custom_rules: [
                  {
                    id: 'repeat_punct',
                    name: 'Wielokrotna interpunkcja (np. ...... -> ...)',
                    pattern: '([.?!~-]{4,})',
                    replacement: '...',
                    enabled: false,
                  },
                  {
                    id: 'ocr_pipe_noise',
                    name: 'Pionowe kreski i szum ramek (| / l)',
                    pattern: '^[\\s|丨¦!lI]+|[\\s|丨¦!lI]+$',
                    replacement: '',
                    enabled: true,
                  },
                ],
              };

              const updateClean = (next: TextCleanSettings) => {
                setFormData((prev) => ({
                  ...prev,
                  ocr: {
                    ...prev.ocr,
                    text_clean: next,
                  },
                }));
              };

              return (
                <div className="settings-card full-width">
                  <div className="settings-card-header">
                    <div className="settings-card-title">
                      <Filter size={17} color="var(--accent)" />
                      <h3>Filtry tekstu OCR & RegEx (Czyszczenie śmieci i powtórzeń)</h3>
                      <HelpTip text="Automatycznie usuwa zniekształcenia OCR, powtarzające się litery (stuttering), szum obramowań okien (| / ---) oraz pozwala zdefiniować własne reguły RegEx przed wysłaniem tekstu do translatora lub Game HUD." side="bottom" align="left" />
                    </div>
                    <label className="switch" title={cleanConf.enabled ? 'Filtry włączone' : 'Filtry wyłączone'}>
                      <input
                        type="checkbox"
                        className="switch-input"
                        checked={cleanConf.enabled}
                        onChange={(e) => updateClean({ ...cleanConf, enabled: e.target.checked })}
                      />
                      <span className="switch-track" />
                    </label>
                  </div>

                  <div className="settings-card-body">
                    {/* Quick Preset Toggles */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 mb-4">
                      <label className="flex items-center justify-between p-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg-input)]/40 cursor-pointer hover:bg-[var(--bg-input)] transition-colors">
                        <div className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            className="rounded border-[var(--border)]"
                            checked={cleanConf.remove_duplicate_chars}
                            onChange={(e) => updateClean({ ...cleanConf, remove_duplicate_chars: e.target.checked })}
                          />
                          <span className="font-semibold text-[var(--fg)]">Usuwanie powtórzonych znaków (stuttering)</span>
                        </div>
                        <HelpTip text="Skraca ciągi nienaturalnie powtarzających się znaków z OCR (np. Dooooobryyy -> Doobryy)." side="top" align="right" />
                      </label>

                      <label className="flex items-center justify-between p-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg-input)]/40 cursor-pointer hover:bg-[var(--bg-input)] transition-colors">
                        <div className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            className="rounded border-[var(--border)]"
                            checked={cleanConf.trim_symbols_noise}
                            onChange={(e) => updateClean({ ...cleanConf, trim_symbols_noise: e.target.checked })}
                          />
                          <span className="font-semibold text-[var(--fg)]">Usuwanie szumu i luźnych symboli OCR</span>
                        </div>
                        <HelpTip text="Filtruje linie złożone wyłącznie z kresek |, ---, ___, ~~~ itp." side="top" align="right" />
                      </label>

                      <label className="flex items-center justify-between p-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg-input)]/40 cursor-pointer hover:bg-[var(--bg-input)] transition-colors">
                        <div className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            className="rounded border-[var(--border)]"
                            checked={cleanConf.remove_empty_lines}
                            onChange={(e) => updateClean({ ...cleanConf, remove_empty_lines: e.target.checked })}
                          />
                          <span className="font-semibold text-[var(--fg)]">Usuwanie pustych linii</span>
                        </div>
                        <HelpTip text="Zwija wielokrotne puste linie w jednolity akapit tekstu." side="top" align="right" />
                      </label>

                      <label className="flex items-center justify-between p-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg-input)]/40 cursor-pointer hover:bg-[var(--bg-input)] transition-colors">
                        <div className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            className="rounded border-[var(--border)]"
                            checked={cleanConf.remove_dialogue_brackets}
                            onChange={(e) => updateClean({ ...cleanConf, remove_dialogue_brackets: e.target.checked })}
                          />
                          <span className="font-semibold text-[var(--fg)]">Usuwanie nawiasów dialogowych z gier</span>
                        </div>
                        <HelpTip text="Usuwa zewnętrzne nawiasy dialogowe 【...】, 「...」, [...] pozostawiając czysty tekst." side="top" align="right" />
                      </label>
                    </div>

                    {/* Custom RegEx Rules Section */}
                    <div className="border border-[var(--border)] rounded-lg p-3 bg-[var(--bg-card)] mb-4">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <Sliders size={14} color="var(--accent)" />
                          <h4 className="font-semibold text-xs text-[var(--fg)]">Własne reguły RegEx (Zamiana / Usuwanie)</h4>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const newRule: RegexRule = {
                              id: `rule_${Date.now()}`,
                              name: 'Nowa reguła',
                              pattern: '',
                              replacement: '',
                              enabled: true,
                            };
                            updateClean({
                              ...cleanConf,
                              custom_rules: [...cleanConf.custom_rules, newRule],
                            });
                          }}
                          className="btn-secondary text-xs flex items-center gap-1.5 py-1 px-2.5"
                        >
                          <Plus size={12} />
                          <span>Dodaj regułę</span>
                        </button>
                      </div>

                      {cleanConf.custom_rules.length === 0 ? (
                        <p className="text-xs text-[var(--fg-dim)] italic py-2 text-center">
                          Brak zdefiniowanych własnych reguł RegEx. Kliknij "Dodaj regułę", aby utworzyć nową.
                        </p>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {cleanConf.custom_rules.map((rule, idx) => (
                            <div
                              key={rule.id || idx}
                              className="flex items-center gap-2 p-2 rounded bg-[var(--bg-input)] border border-[var(--border)] text-xs"
                            >
                              <input
                                type="checkbox"
                                checked={rule.enabled}
                                onChange={(e) => {
                                  const updated = [...cleanConf.custom_rules];
                                  updated[idx] = { ...rule, enabled: e.target.checked };
                                  updateClean({ ...cleanConf, custom_rules: updated });
                                }}
                                title="Włącz / Wyłącz tę regułę"
                                className="rounded"
                              />
                              <input
                                type="text"
                                value={rule.name}
                                onChange={(e) => {
                                  const updated = [...cleanConf.custom_rules];
                                  updated[idx] = { ...rule, name: e.target.value };
                                  updateClean({ ...cleanConf, custom_rules: updated });
                                }}
                                placeholder="Nazwa reguły..."
                                className="w-1/4 px-2 py-1 bg-[var(--bg)] border border-[var(--border)] rounded text-[var(--fg)]"
                              />
                              <div className="flex-1 flex items-center gap-1">
                                <span className="font-mono text-[10px] text-[var(--fg-dim)]">Wzorzec:</span>
                                <input
                                  type="text"
                                  value={rule.pattern}
                                  onChange={(e) => {
                                    const updated = [...cleanConf.custom_rules];
                                    updated[idx] = { ...rule, pattern: e.target.value };
                                    updateClean({ ...cleanConf, custom_rules: updated });
                                  }}
                                  placeholder="np. HP:\s*\d+/\d+"
                                  className="flex-1 px-2 py-1 bg-[var(--bg)] border border-[var(--border)] rounded font-mono text-[var(--fg)]"
                                />
                              </div>
                              <div className="w-1/4 flex items-center gap-1">
                                <span className="font-mono text-[10px] text-[var(--fg-dim)]">&rarr;</span>
                                <input
                                  type="text"
                                  value={rule.replacement}
                                  onChange={(e) => {
                                    const updated = [...cleanConf.custom_rules];
                                    updated[idx] = { ...rule, replacement: e.target.value };
                                    updateClean({ ...cleanConf, custom_rules: updated });
                                  }}
                                  placeholder="Zastąp (puste = usuń)"
                                  className="w-full px-2 py-1 bg-[var(--bg)] border border-[var(--border)] rounded font-mono text-[var(--fg)]"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = cleanConf.custom_rules.filter((_, i) => i !== idx);
                                  updateClean({ ...cleanConf, custom_rules: updated });
                                }}
                                className="text-red-400 hover:text-red-500 p-1"
                                title="Usuń regułę"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Live RegEx Tester Playground */}
                    <div className="border border-[var(--accent)]/30 rounded-lg p-3 bg-[var(--accent)]/5">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-xs text-[var(--accent)] flex items-center gap-1.5">
                            <Sparkles size={13} />
                            Tester filtrów i RegEx na żywo:
                          </span>
                          <HelpTip text="Wpisz lub wklej tekst po lewej stronie, aby natychmiast zobaczyć w czasie rzeczywistym efekt działania aktywnych filtrów po prawej stronie." side="top" align="left" />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                        <div>
                          <label className="text-[10.5px] font-medium text-[var(--fg-dim)] block mb-1">
                            Tekst wejściowy (przed czyszczeniem):
                          </label>
                          <textarea
                            value={testFilterInput}
                            onChange={(e) => setTestFilterInput(e.target.value)}
                            rows={3}
                            className="w-full p-2 rounded bg-[var(--bg)] border border-[var(--border)] font-mono text-xs text-[var(--fg)] resize-none"
                            placeholder="Wklej tekst do przetestowania..."
                          />
                        </div>
                        <div>
                          <label className="text-[10.5px] font-medium text-emerald-400 block mb-1">
                            Wynik po zastosowaniu filtrów:
                          </label>
                          <div className="w-full p-2 rounded bg-[var(--bg)] border border-[var(--border)] font-mono text-xs text-emerald-400 min-h-[66px] whitespace-pre-wrap select-text">
                            {testFilterOutput || <span className="text-[var(--fg-dim)] italic">(pusty wynik)</span>}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* TAB 2: Translation Settings */}
        {activeTab === 'translation' && (
          <div className="settings-cards-grid">
            {/* Card: Aktywny Dostawca Tłumaczeń */}
            <div className="settings-card full-width">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Languages size={17} color="var(--accent)" />
                  <h3>Główny Dostawca Tłumaczeń</h3>
                </div>
                <span className="settings-badge active">{formData.translation.active_provider}</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <SearchableSelect
                    id="default-translation-engine"
                    label="Domyślny silnik translacji:"
                    helpTip="Wybierz silnik używany domyślnie podczas tłumaczenia zrzutów ekranu, schowka oraz napisów."
                    value={normalizedTranslationProvider}
                    onChange={(val) =>
                      setFormData({
                        ...formData,
                        translation: {
                          ...formData.translation,
                          active_provider: val,
                        },
                      })
                    }
                    groups={translationGroups}
                    placeholder="Wybierz silnik tłumaczenia..."
                    searchPlaceholder="Szukaj tłumacza (Google, DeepL, Grok, LLM, .dll)..."
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-[var(--border)] mt-3">
                  <LanguageSelect
                    label="Domyślny język źródłowy (Z języka):"
                    helpTip="Język wykrywany automatycznie lub określony na sztywno."
                    includeAuto={true}
                    value={formData.translation.source_language}
                    onChange={(code) =>
                      setFormData({
                        ...formData,
                        translation: {
                          ...formData.translation,
                          source_language: code,
                        },
                      })
                    }
                  />

                  <LanguageSelect
                    label="Domyślny język docelowy (Na język):"
                    helpTip="Domyślny język, na który tłumaczony jest tekst."
                    includeAuto={false}
                    value={formData.translation.target_language}
                    onChange={(code) =>
                      setFormData({
                        ...formData,
                        translation: {
                          ...formData.translation,
                          target_language: code,
                        },
                      })
                    }
                  />
                </div>

                <div className="pt-3 border-t border-[var(--border)] mt-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--fg-heading)] flex items-center gap-1.5">
                      <Sparkles size={13} className="text-[var(--accent)]" />
                      Szybkie pary językowe (Presety w widoku OCR)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLanguagePresetsModal(true)}
                      className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5 cursor-pointer hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      title="Zarządzaj listą presetów (dodaj nową parę, usuń, przywróć domyślne)"
                    >
                      <Plus size={12} />
                      <span>Zarządzaj presetami</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {languagePresets.map((preset) => {
                      const isCurrent =
                        formData.translation.source_language === preset.from &&
                        formData.translation.target_language === preset.to;
                      return (
                        <button
                          key={preset.id || preset.label}
                          type="button"
                          onClick={() =>
                            setFormData({
                              ...formData,
                              translation: {
                                ...formData.translation,
                                source_language: preset.from,
                                target_language: preset.to,
                              },
                            })
                          }
                          title={`Ustaw tę parę (${preset.from.toUpperCase()} ➔ ${preset.to.toUpperCase()})`}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-all cursor-pointer flex items-center gap-1.5 ${
                            isCurrent
                              ? 'bg-[var(--accent)] text-white border-[var(--accent)] shadow-xs'
                              : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <span>{preset.label}</span>
                          <span className={`text-[10px] font-mono ${isCurrent ? 'text-white/80' : 'text-[var(--accent)] font-semibold'}`}>
                            {preset.from.toUpperCase()}➔{preset.to.toUpperCase()}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-[11px] text-[var(--fg-dim)]">
                    Presety wyświetlają się pod selektorami językowymi w widoku głównym OCR i umożliwiają błyskawiczne przełączanie par jednym kliknięciem.
                  </span>
                </div>
              </div>
            </div>

            {/* Card: Automatyczny Nasłuch Schowka */}
            <div className="settings-card full-width">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Clipboard size={17} color="var(--accent)" />
                  <h3>Automatyczny Nasłuch Schowka (Clipboard Watcher)</h3>
                </div>
                <span className={`settings-badge ${formData.translation.clipboard_watcher_enabled ? 'active' : ''}`}>
                  {formData.translation.clipboard_watcher_enabled ? 'Włączony' : 'Wyłączony'}
                </span>
              </div>
              <div className="settings-card-body flex flex-col gap-3">
                <label className="switch-control">
                  <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                    <Clipboard size={13} className="text-[var(--fg-dim)] shrink-0" />
                    <span>Aktywny nasłuch schowka w tle:</span>
                    <HelpTip text="Gdy skopiujesz tekst (Ctrl+C) w dowolnym programie w systemie Windows, aplikacja natychmiast go przechwyci." side="top" align="left" />
                  </span>
                  <input
                    type="checkbox"
                    className="switch-input"
                    checked={formData.translation.clipboard_watcher_enabled || false}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        translation: {
                          ...formData.translation,
                          clipboard_watcher_enabled: e.target.checked,
                        },
                      })
                    }
                  />
                  <span className="switch-track" />
                </label>

                <div className="pt-3 border-t border-[var(--border)]">
                  <label className="switch-control">
                    <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                      <Sparkles size={13} className="text-[var(--fg-dim)] shrink-0" />
                      <span>Automatyczne tłumaczenie schowka:</span>
                      <HelpTip text="Po skopiowaniu nowego tekstu od razu uruchamia tłumaczenie wybranym silnikiem bez konieczności klikania przycisku." side="top" align="left" />
                    </span>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={formData.translation.clipboard_watcher_auto_translate || false}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          translation: {
                            ...formData.translation,
                            clipboard_watcher_auto_translate: e.target.checked,
                          },
                        })
                      }
                    />
                    <span className="switch-track" />
                  </label>
                </div>
              </div>
            </div>

            {/* Card: Dynamiczne Wtyczki Tłumaczy (JS QuickJS) */}
            <div className="settings-card full-width">
              <div
                className="settings-card-header cursor-pointer select-none hover:bg-[var(--panel-hover)] transition-colors"
                onClick={() => setIsDynamicTranslatorsCollapsed((prev) => !prev)}
              >
                <div className="settings-card-title">
                  <Puzzle size={17} color="var(--accent)" />
                  <h3>Dynamiczne Wtyczki Tłumaczy (QuickJS)</h3>
                  <HelpTip text="Wtyczki scraperów i słowników wykonywane wewnątrz silnika JavaScript (QuickJS). Możesz dodawać i modyfikować pliki provider.js w extensions/translators/ bez rekompilacji." side="bottom" align="left" />
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-medium">
                    {dynamicTranslators.length} {dynamicTranslators.length === 1 ? 'wtyczka' : dynamicTranslators.length < 5 ? 'wtyczki' : 'wtyczek'}
                  </span>
                </div>
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  {pluginReloadMsg && (
                    <span className="text-xs text-[var(--accent)] font-medium">{pluginReloadMsg}</span>
                  )}
                  <button
                    type="button"
                    onClick={handleReloadPlugins}
                    disabled={isReloadingPlugins}
                    className="btn btn-secondary text-xs py-1 px-2.5 flex items-center gap-1.5"
                    title="Przeładuj wtyczki z dysku bez rekompilacji"
                  >
                    <RefreshCw size={13} className={isReloadingPlugins ? 'animate-spin' : ''} />
                    <span>{isReloadingPlugins ? 'Przeładowywanie...' : 'Przeładuj wtyczki'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsDynamicTranslatorsCollapsed((prev) => !prev)}
                    className="p-1 rounded hover:bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer flex items-center gap-1 text-xs"
                    title={isDynamicTranslatorsCollapsed ? 'Rozwiń listę wtyczek' : 'Zwiń listę wtyczek'}
                    aria-expanded={!isDynamicTranslatorsCollapsed}
                  >
                    <span className="text-[11px] hidden sm:inline text-[var(--fg-dim)] font-medium">
                      {isDynamicTranslatorsCollapsed ? 'Rozwiń' : 'Zwiń'}
                    </span>
                    <ChevronDown
                      size={15}
                      className={`transition-transform duration-200 ${
                        isDynamicTranslatorsCollapsed ? '' : 'rotate-180 text-[var(--accent)]'
                      }`}
                    />
                  </button>
                </div>
              </div>
              {!isDynamicTranslatorsCollapsed && (
                <div className="settings-card-body">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {dynamicTranslators.map((plugin) => {
                      const isSelected =
                        formData.translation.active_provider.toLowerCase() === plugin.id.toLowerCase();
                      return (
                        <div
                          key={plugin.id}
                          className={`p-3 rounded-lg border flex flex-col justify-between transition-all ${
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--accent)]/5'
                              : 'border-[var(--border)] bg-[var(--bg-card)]'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <span className="font-semibold text-sm text-[var(--fg)]">{plugin.name}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-input)] text-[var(--fg-dim)] border border-[var(--border)]">
                                v{plugin.version}
                              </span>
                            </div>
                            <p className="text-xs text-[var(--fg-dim)] line-clamp-2 mb-2">
                              {plugin.description || 'Brak opisu wtyczki'}
                            </p>
                          </div>

                          <div className="pt-2 border-t border-[var(--border)]/60 flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
                            <span>Autor: {plugin.author || 'Nieznany'}</span>
                            {isSelected ? (
                              <span className="text-[var(--accent)] font-medium">Aktywny</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setFormData({
                                    ...formData,
                                    translation: {
                                      ...formData.translation,
                                      active_provider: plugin.id,
                                    },
                                  })
                                }
                                className="text-xs text-[var(--accent)] hover:underline font-medium"
                              >
                                Ustaw aktywny
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {dynamicTranslators.length === 0 && (
                      <div className="col-span-full py-4 text-center text-xs text-[var(--fg-dim)]">
                        Brak zainstalowanych wtyczek w folderze extensions/translators.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Card: Natywne Wtyczki Tłumaczy (abi_stable) */}
            <div className="settings-card full-width">
              <div
                className="settings-card-header cursor-pointer select-none hover:bg-[var(--panel-hover)] transition-colors"
                onClick={() => setIsNativeTranslatorsCollapsed((prev) => !prev)}
              >
                <div className="settings-card-title">
                  <Cpu size={17} color="var(--accent)" />
                  <h3>Natywne Wtyczki Tłumaczy (.dll abi_stable)</h3>
                  <HelpTip text="Natywne wtyczki silników tłumaczeniowych w technologii abi_stable (.dll). Wykonywane lokalnie z maksymalną wydajnością bez konieczności rekompilacji programu. Umieść pliki .dll w folderze plugins/." side="bottom" align="left" />
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-medium">
                    {nativeTranslatorPlugins.length} {nativeTranslatorPlugins.length === 1 ? 'wtyczka' : nativeTranslatorPlugins.length < 5 ? 'wtyczki' : 'wtyczek'}
                  </span>
                </div>
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <span className="settings-badge" title="100% natywna prędkość procesora, zero rekompilacji">
                    0 ms Zero-Copy
                  </span>
                  <button
                    type="button"
                    onClick={handleReloadNativePlugins}
                    disabled={isReloadingNative}
                    className="button button-secondary text-xs px-2.5 py-1 flex items-center gap-1.5"
                    title="Przeładuj pliki .dll w locie z folderu plugins/"
                  >
                    <RefreshCw size={12} className={isReloadingNative ? 'animate-spin' : ''} />
                    <span>Przeładuj (.dll)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsNativeTranslatorsCollapsed((prev) => !prev)}
                    className="p-1 rounded hover:bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer flex items-center gap-1 text-xs"
                    title={isNativeTranslatorsCollapsed ? 'Rozwiń listę wtyczek' : 'Zwiń listę wtyczek'}
                    aria-expanded={!isNativeTranslatorsCollapsed}
                  >
                    <span className="text-[11px] hidden sm:inline text-[var(--fg-dim)] font-medium">
                      {isNativeTranslatorsCollapsed ? 'Rozwiń' : 'Zwiń'}
                    </span>
                    <ChevronDown
                      size={15}
                      className={`transition-transform duration-200 ${
                        isNativeTranslatorsCollapsed ? '' : 'rotate-180 text-[var(--accent)]'
                      }`}
                    />
                  </button>
                </div>
              </div>
              {!isNativeTranslatorsCollapsed && (
                <div className="settings-card-body">
                  {nativeReloadMsg && (
                    <div className="mb-3 text-xs p-2 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]">
                      {nativeReloadMsg}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                    {nativeTranslatorPlugins.map((plugin) => {
                      const isSelected = isTranslatorPluginSelected(plugin);

                      return (
                        <div
                          key={plugin.id}
                          className={`p-3 rounded-lg border transition-all flex flex-col justify-between gap-2.5 ${
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--accent)]/10 shadow-xs ring-1 ring-[var(--accent)]/30'
                              : 'border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between mb-1 gap-1.5">
                              <span className="font-semibold text-xs text-[var(--fg-heading)] truncate">
                                {cleanPluginName(plugin.name)}
                              </span>
                              <span className="text-[9.5px] uppercase font-mono px-1.5 py-0.5 rounded select-badge-dll shrink-0 font-bold">
                                .DLL
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--fg-dim)] font-mono truncate" title={plugin.file_name}>
                              {plugin.file_name}
                            </div>
                            <div className="flex gap-1.5 mt-2">
                              <span className="text-[10px] px-1.5 py-0.5 rounded select-badge-free font-semibold">
                                Tłumacz
                              </span>
                            </div>
                          </div>

                          <div className="pt-2 border-t border-[var(--border)]/60 flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
                            <span>Status: Gotowa</span>
                            {isSelected ? (
                              <span className="text-[var(--accent)] font-semibold text-xs flex items-center gap-1">
                                <Check size={13} className="text-[var(--accent)]" />
                                <span>Wybrany tłumacz</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSelectTranslatorPlugin(plugin)}
                                className="text-xs text-[var(--accent)] hover:underline font-medium cursor-pointer"
                              >
                                Wybierz jako główny
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {nativeTranslatorPlugins.length === 0 && (
                      <div className="col-span-full py-4 text-center text-xs text-[var(--fg-dim)]">
                        Brak plików tłumaczy .dll w folderze plugins/.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Row: DeepL & Custom LLM Side by Side */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 col-span-full">
              {/* Card: DeepL API */}
              <div className="settings-card flex flex-col h-full">
                <div className="settings-card-header">
                  <div className="settings-card-title">
                    <KeyRound size={17} color="var(--accent)" />
                    <h3>DeepL Translator</h3>
                  </div>
                  <span className="settings-badge">Free / Pro</span>
                </div>
                <div className="settings-card-body flex-1 flex flex-col justify-start">
                  <div className="form-group mb-0">
                    <label className="form-label flex items-center gap-1.5">
                      <span>DeepL API Key:</span>
                      <HelpTip text="Obsługuje zarówno klucze darmowe (z końcówką :fx) jak i konta komercyjne DeepL Pro." side="bottom" align="left" />
                    </label>
                    <input
                      type="password"
                      value={formData.translation.deepl_api_key}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          translation: { ...formData.translation, deepl_api_key: e.target.value },
                        })
                      }
                      className="form-input"
                      placeholder="Klucz API DeepL (kończący się na :fx dla wersji darmowej)"
                    />
                  </div>
                </div>
              </div>

              {/* Card: Custom LLM / OpenAI */}
              <div className="settings-card flex flex-col h-full">
                <div className="settings-card-header">
                  <div className="settings-card-title">
                    <Bot size={17} color="var(--accent)" />
                    <h3>OpenAI & Custom LLM</h3>
                  </div>
                  <span className="settings-badge active">Ollama / LM Studio / OpenAI</span>
                </div>
                <div className="settings-card-body flex-1 flex flex-col justify-between">
                  <div className="form-group">
                    <label className="form-label flex items-center gap-1.5">
                      <span>Adres URL punktu końcowego API:</span>
                      <HelpTip text="Standardowy endpoint zgodny z OpenAI, np. https://api.openai.com/v1 lub lokalny http://localhost:11434/v1 dla Ollama / LM Studio." side="bottom" align="left" />
                    </label>
                    <input
                      type="text"
                      value={formData.translation.openai_api_url}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          translation: { ...formData.translation, openai_api_url: e.target.value },
                        })
                      }
                      className="form-input"
                      placeholder="https://api.openai.com/v1 lub http://localhost:11434/v1"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label flex items-center gap-1.5">
                      <span>Nazwa Modelu:</span>
                      <HelpTip text="Identyfikator modelu LLM, np. gpt-4o-mini, llama3:latest lub qwen2.5." side="bottom" align="left" />
                    </label>
                    <input
                      type="text"
                      value={formData.translation.openai_model}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          translation: { ...formData.translation, openai_model: e.target.value },
                        })
                      }
                      className="form-input"
                      placeholder="gpt-4o-mini lub llama3:latest"
                    />
                  </div>

                  <div className="form-group mb-0">
                    <label className="form-label flex items-center gap-1.5">
                      <span>Klucz API:</span>
                      <HelpTip text="Klucz API dostawcy (dla lokalnych Ollama / LM Studio można wpisać dowolny ciąg, np. 'ollama')." side="bottom" align="left" />
                    </label>
                    <input
                      type="password"
                      value={formData.translation.openai_api_key}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          translation: { ...formData.translation, openai_api_key: e.target.value },
                        })
                      }
                      className="form-input"
                      placeholder="sk-..."
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Card: Grok Web (CDP Browser Automation) */}
            <div className="settings-card full-width">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Sparkles size={17} color="var(--accent)" />
                  <h3>Grok Web — Automatyzacja Przeglądarki (Darmowy Grok przez CDP)</h3>
                  <HelpTip text="Umożliwia darmowe tłumaczenie całych paczek napisów oraz OCR za pośrednictwem oficjalnej strony Grok (grok.com / x.ai) przez wbudowany protokół Chrome DevTools Protocol (CDP) bez konieczności płatnego klucza API i bez chromedriver.exe." side="bottom" align="left" />
                </div>
                <div className="flex items-center gap-2">
                  {grokWebStatus?.is_running && grokWebStatus?.is_logged_in ? (
                    <span className="settings-badge" style={{ backgroundColor: 'rgba(34, 197, 94, 0.15)', color: '#22c55e', borderColor: '#22c55e' }}>
                      🟢 Połączono (Gotowy)
                    </span>
                  ) : grokWebStatus?.is_running && !grokWebStatus?.is_logged_in ? (
                    <span className="settings-badge" style={{ backgroundColor: 'rgba(234, 179, 8, 0.15)', color: '#eab308', borderColor: '#eab308' }}>
                      🟡 Otwarta (Wymagane logowanie)
                    </span>
                  ) : (
                    <span className="settings-badge">Rozłączono</span>
                  )}
                </div>
              </div>

              <div className="settings-card-body space-y-4">
                {/* Status alert message */}
                {grokWebStatus?.error && (
                  <div className="p-3 bg-[var(--control-bg)] border border-[var(--border)] rounded-md text-xs text-[var(--fg-dim)] flex items-start gap-2">
                    <AlertCircle size={15} className="text-[var(--accent)] shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-[var(--fg-heading)] block mb-0.5">Informacja o połączeniu:</strong>
                      {grokWebStatus.error}
                    </div>
                  </div>
                )}

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1 pb-1">
                  <button
                    type="button"
                    onClick={handleLaunchGrokWeb}
                    disabled={grokWebLoading}
                    className="btn btn-primary text-xs flex items-center gap-1.5"
                  >
                    <Sparkles size={14} />
                    <span>{grokWebLoading ? 'Uruchamianie...' : '🚀 Uruchom / Otwórz Grok Web'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCheckGrokWebStatus}
                    disabled={grokWebLoading}
                    className="btn btn-secondary text-xs flex items-center gap-1.5"
                  >
                    <RefreshCw size={14} className={grokWebLoading ? 'animate-spin' : ''} />
                    <span>Sprawdź status</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleTestGrokWeb}
                    disabled={grokTestLoading}
                    className="btn btn-secondary text-xs flex items-center gap-1.5"
                  >
                    <Cpu size={14} />
                    <span>{grokTestLoading ? 'Testowanie...' : '🧪 Testuj tłumaczenie'}</span>
                  </button>
                </div>

                {grokTestResult && (
                  <div className="p-3 bg-[var(--control-bg)] border border-[var(--border)] rounded-md text-xs">
                    <span className="font-semibold text-[var(--fg-heading)] block mb-1">Wynik testu Grok Web:</span>
                    <pre className="whitespace-pre-wrap text-[var(--fg-dim)] font-mono">{grokTestResult}</pre>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[var(--border)]">
                  <div className="form-group">
                    <SearchableSelect
                      id="grok-browser-type"
                      label="Wybór przeglądarki:"
                      helpTip="Przeglądarka używana do automatyzacji CDP. Zalecana opcja auto-wykrywania."
                      value={formData.translation.grok_browser_type || 'auto'}
                      onChange={(val) =>
                        setFormData({
                          ...formData,
                          translation: {
                            ...formData.translation,
                            grok_browser_type: val as any,
                          },
                        })
                      }
                      options={[
                        { value: 'auto', label: 'Auto-wykrywanie (Chrome / Edge / Brave)', badge: 'AUTO', icon: <Globe size={16} className="text-cyan-400" />, description: 'Automatycznie znajduje zainstalowaną przeglądarkę Chromium' },
                        { value: 'chrome', label: 'Google Chrome', badge: 'CHROME', icon: <Globe size={16} className="text-emerald-400" />, description: 'Oficjalna przeglądarka Google Chrome' },
                        { value: 'edge', label: 'Microsoft Edge (Windows)', badge: 'EDGE', icon: <Compass size={16} className="text-blue-400" />, description: 'Wbudowana w system Windows przeglądarka Edge' },
                        { value: 'brave', label: 'Brave Browser', badge: 'BRAVE', icon: <Shield size={16} className="text-orange-400" />, description: 'Przeglądarka Brave z blokowaniem reklam' },
                        { value: 'custom', label: 'Własna ścieżka do przeglądarki', badge: 'PLIK', icon: <FolderOpen size={16} className="text-purple-400" />, description: 'Ręcznie określona ścieżka do pliku wykonywalnego .exe' },
                      ]}
                      hideSearch={true}
                      placeholder="Wybierz przeglądarkę..."
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label flex items-center gap-1.5">
                      <span>Port debugowania CDP:</span>
                      <HelpTip text="Port zdalnego debugowania przeglądarki Chrome/Edge (standardowo 9222)." side="bottom" align="left" />
                    </label>
                    <input
                      type="number"
                      value={formData.translation.grok_port || 9222}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          translation: {
                            ...formData.translation,
                            grok_port: parseInt(e.target.value, 10) || 9222,
                          },
                        })
                      }
                      className="form-input"
                      placeholder="9222"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label flex items-center gap-1.5">
                      <span>Docelowy adres URL:</span>
                      <HelpTip text="Adres oficjalnej platformy Grok (https://grok.com)." side="bottom" align="left" />
                    </label>
                    <input
                      type="text"
                      value={formData.translation.grok_web_url || 'https://grok.com'}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          translation: {
                            ...formData.translation,
                            grok_web_url: e.target.value,
                          },
                        })
                      }
                      className="form-input"
                      placeholder="https://grok.com"
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label flex items-center gap-1.5">
                    <span>Niestandardowa ścieżka do pliku .exe przeglądarki (opcjonalnie):</span>
                    <HelpTip text="Pozostaw puste dla automatycznego wykrycia. Profil sesji (ciasteczka, logowanie) zapisuje się bezpiecznie w folderze aplikacji." side="bottom" align="left" />
                  </label>
                  <input
                    type="text"
                    value={formData.translation.grok_chrome_path}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        translation: { ...formData.translation, grok_chrome_path: e.target.value },
                      })
                    }
                    className="form-input"
                    placeholder="np. C:\Program Files\Google\Chrome\Application\chrome.exe"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: Subtitles Settings */}
        {activeTab === 'subtitles' && (
          <div className="settings-cards-grid">
            <div className="settings-grid-2col">
              {/* Batch & Auto-Save Card */}
              <div className="settings-card flex flex-col h-full">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Sliders size={17} color="var(--accent)" />
                  <h3>Parametry Paczek (Chunking)</h3>
                  <HelpTip text="Konfiguracja podziału tekstu napisów na paczki przekazywane do modeli AI oraz częstotliwość automatycznego utrwalania sesji." side="bottom" align="left" />
                </div>
                <span className="settings-badge">Tłumaczenie napisów</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label flex items-center gap-1.5">
                    <span>Domyślny rozmiar paczki (liczba linii):</span>
                    <HelpTip text="Zalecane: 50–100 linii dla optymalnej stabilności i dokładności modeli LLM." side="bottom" align="left" />
                  </label>
                  <input
                    type="number"
                    value={formData.subtitles.default_chunk_size}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        subtitles: {
                          ...formData.subtitles,
                          default_chunk_size: parseInt(e.target.value) || 50,
                        },
                      })
                    }
                    min={5}
                    max={500}
                    className="form-input"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label flex items-center gap-1.5">
                    <span>Interwał automatycznego zapisu (minuty):</span>
                    <HelpTip text="Częstotliwość automatycznego zapisu bieżącego postępu do pliku .progress.json na dysku." side="bottom" align="left" />
                  </label>
                  <input
                    type="number"
                    value={formData.subtitles.auto_save_interval_mins}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        subtitles: {
                          ...formData.subtitles,
                          auto_save_interval_mins: parseInt(e.target.value) || 5,
                        },
                      })
                    }
                    min={1}
                    max={60}
                    className="form-input"
                  />
                </div>
              </div>
            </div>

            {/* Prompts Profile Card */}
            <div className="settings-card flex flex-col h-full">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Sparkles size={17} color="var(--accent)" />
                  <h3>Profile Promptów Tłumaczeniowych</h3>
                  <HelpTip text="Wybierz profil stylu tłumaczenia. Prompt określa ton wypowiedzi, słownictwo oraz specyfikę uniwersum (np. kultywacja Donghua, anime lub ogólny)." side="bottom" align="left" />
                </div>
                <span className="settings-badge active">{formData.subtitles.prompt_profile}</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <SearchableSelect
                    id="default-prompt-profile"
                    label="Domyślny profil tłumaczenia:"
                    helpTip="Określa ton, konwencję nazewnictwa oraz terminologię używaną przez modele AI."
                    value={formData.subtitles.prompt_profile}
                    onChange={(val) =>
                      setFormData({
                        ...formData,
                        subtitles: {
                          ...formData.subtitles,
                          prompt_profile: val,
                        },
                      })
                    }
                    options={promptProfileOptions}
                    placeholder="Wybierz profil..."
                    searchPlaceholder="Szukaj profilu (Ogólny, Chiński, Angielski)..."
                  />
                </div>

                {formData.subtitles.prompt_profile === 'custom' && (
                  <div className="form-group">
                    <label className="form-label flex items-center gap-1.5">
                      <span>Własna treść promptu systemowego:</span>
                      <HelpTip text="Własne wytyczne wstrzykiwane jako instrukcja systemowa przed tłumaczeniem każdej paczki napisów." side="bottom" align="left" />
                    </label>
                    <textarea
                      value={formData.subtitles.custom_prompt}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          subtitles: { ...formData.subtitles, custom_prompt: e.target.value },
                        })
                      }
                      rows={4}
                      className="form-input font-mono text-xs"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

        {/* TAB 4: Speech-to-Text (Voice / Microphone) */}
        {activeTab === 'speech' && (
          <div className="settings-cards-grid">
            <div className="settings-grid-2col">
              {/* Card 1: Provider & Core Audio Settings */}
              <div className="settings-card flex flex-col h-full">
                <div className="settings-card-header">
                <div className="settings-card-title">
                  <Mic size={17} color="var(--accent)" />
                  <h3>Silnik Rozpoznawania Mowy (STT)</h3>
                  <HelpTip text="Konfiguracja transkrypcji mowy z mikrofonu na żywo za pomocą silników lokalnych (Edge, Whisper) lub chmurowych (Groq, Chrome)." side="bottom" align="left" />
                </div>
                <span className="settings-badge active">{normalizedSpeechProvider}</span>
              </div>

              <div className="settings-card-body">
                <div className="form-group">
                  <SearchableSelect
                    id="active-speech-provider"
                    label="Aktywny dostawca transkrypcji:"
                    helpTip="Wybierz silnik odpowiedzialny za zamianę mowy z mikrofonu lub plików audio na tekst."
                    value={normalizedSpeechProvider}
                    onChange={(val) =>
                      setFormData({
                        ...formData,
                        speech: {
                          ...formData.speech,
                          active_provider: val as AppSettings['speech']['active_provider'],
                        },
                      })
                    }
                    groups={speechGroups}
                    placeholder="Wybierz silnik transkrypcji..."
                    searchPlaceholder="Szukaj modelu mowy (Groq, Whisper, Edge, Chrome, .dll)..."
                  />
                </div>

                {normalizedSpeechProvider === 'ChromeWebSpeech' && (
                  <div className="p-3 rounded-lg bg-[var(--control-bg)]/30 border border-[var(--border)] text-xs flex flex-col gap-2.5 mb-3">
                    <div className="flex items-start gap-2">
                      <Sparkles size={15} className="mt-0.5 shrink-0 text-[var(--accent)]" />
                      <div className="leading-relaxed flex-1 text-[var(--fg-dim)]">
                        <strong className="text-[var(--fg)]">Google Web Speech (Chrome w tle):</strong> Oficjalne darmowe serwery rozpoznawania mowy Google Speech. Bezpłatne, bez kluczy API, precyzyjne rozpoznawanie na żywo z automatyczną ciągłością dyktowania.
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[var(--border)] flex flex-col gap-1.5">
                      <SearchableSelect
                        id="chrome-process-mode"
                        label="Zarządzanie pamięcią RAM procesu Google Chrome:"
                        helpTip="Aplikacja zamyka wyłącznie swój dedykowany proces Chrome (po PID). Twoje prywatne okna i karty przeglądarki nigdy nie zostaną naruszone."
                        value={formData.speech.chrome_process_mode || 'close_on_stop'}
                        onChange={(val) =>
                          setFormData({
                            ...formData,
                            speech: {
                              ...formData.speech,
                              chrome_process_mode: val as 'close_on_stop' | 'keep_alive' | 'timeout_30s',
                            },
                          })
                        }
                        options={[
                          { value: 'close_on_stop', label: 'Zamykaj natychmiast po wyłączeniu dyktowania (Zalecane)', badge: '0 MB RAM', icon: <Power size={16} className="text-emerald-400" />, description: 'Zalecane — zwalnia pamięć RAM w spoczynku do zera' },
                          { value: 'timeout_30s', label: 'Zamykaj po 30 sekundach bezczynności', badge: '30 SEK', icon: <Clock size={16} className="text-amber-400" />, description: 'Inteligentny kompromis — brak opóźnień przy częstym mówieniu' },
                          { value: 'keep_alive', label: 'Utrzymuj w tle do zamknięcia aplikacji', badge: 'SZYBKI', icon: <Zap size={16} className="text-blue-400" />, description: 'Błyskawiczny start kosztem ok. 60 MB RAM' },
                        ]}
                        hideSearch={true}
                        placeholder="Wybierz tryb RAM..."
                      />
                    </div>
                  </div>
                )}

                {normalizedSpeechProvider === 'EdgeSpeech' && (
                  <div className="p-3 rounded-lg bg-[var(--control-bg)]/30 border border-[var(--border)] text-xs text-[var(--fg-dim)] flex items-start gap-2 mb-3">
                    <Cpu size={15} className="mt-0.5 shrink-0 text-[var(--accent)]" />
                    <div className="leading-relaxed">
                      <strong className="text-[var(--fg)]">Microsoft Edge On-Device Speech:</strong> Rozpoznawanie mowy oparte o wbudowany w Edge silnik i pakiet językowy pobierany na dysk. Działa lokalnie (offline) bez kluczy API i bez opóźnień sieciowych.
                    </div>
                  </div>
                )}

                {normalizedSpeechProvider === 'WebSpeech' && (
                  <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-start gap-2 mb-3">
                    <AlertCircle size={15} className="mt-0.5 shrink-0 text-amber-400" />
                    <div className="leading-relaxed flex-1">
                      <strong>Standardowy tryb Web Speech API:</strong> W aplikacji WebView2 (Edge) standardowe Web Speech API próbuje korzystać z lokalnego pakietu mowy Windows. Dla języka polskiego zalecamy przełączenie na Google Web Speech lub Groq Whisper.
                      <div className="mt-2 flex items-center gap-2 flex-wrap pt-1 border-t border-amber-500/20">
                        <button
                          type="button"
                          onClick={() => {
                            setFormData({
                              ...formData,
                              speech: { ...formData.speech, active_provider: 'ChromeWebSpeech' },
                            });
                            setSttFeedback({
                              type: 'info',
                              title: 'Przełączono na Google Web Speech',
                              message: 'Dostawca zmieniony na Google Web Speech (Chrome w tle).',
                            });
                          }}
                          className="bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-200 border border-emerald-500/50 px-2.5 py-1 rounded text-xs font-semibold cursor-pointer transition flex items-center gap-1"
                        >
                          <span>👉 Przełącz na Google Web Speech (Chrome)</span>
                          <span>&rarr;</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFormData({
                              ...formData,
                              speech: { ...formData.speech, active_provider: 'GroqWhisper' },
                            });
                            setSttFeedback({
                              type: 'info',
                              title: 'Przełączono na Groq Whisper',
                              message: 'Dostawca transkrypcji został zmieniony na Groq Whisper.',
                            });
                          }}
                          className="bg-amber-500/25 hover:bg-amber-500/40 text-amber-200 border border-amber-500/40 px-2.5 py-1 rounded text-xs font-semibold cursor-pointer transition"
                        >
                          Przełącz na Groq Whisper &rarr;
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="form-group">
                  <LanguageSelect
                    label="Język mowy (Speech Language):"
                    helpTip="Wybierz język wypowiedzi dla rozpoznawania głosu."
                    includeAuto={normalizedSpeechProvider !== 'EdgeSpeech'}
                    value={formData.speech.language}
                    onChange={(code) =>
                      setFormData({
                        ...formData,
                        speech: { ...formData.speech, language: code },
                      })
                    }
                  />

                  {normalizedSpeechProvider === 'EdgeSpeech' && !isEdgeLanguageSupported(formData.speech.language) && (
                    <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs flex flex-col gap-2 mt-2">
                      <div className="flex items-center gap-2 font-semibold text-amber-100">
                        <AlertCircle size={16} className="text-amber-400 shrink-0" />
                        <span>Brak wsparcia dla języka &quot;{formData.speech.language || 'auto'}&quot; w modelu Edge On-Device!</span>
                      </div>
                      <p className="leading-relaxed">
                        Lokalny model Microsoft Edge wspiera obecnie tylko 6 języków: <strong>en-US, de-DE, es-ES, it-IT, pt-PT i ko-KR</strong>.
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, speech: { ...formData.speech, active_provider: 'GroqWhisper' } })}
                          className="btn btn-primary text-xs py-1 px-2.5 font-medium flex items-center gap-1.5"
                        >
                          <Sparkles size={13} />
                          Przełącz na Groq Whisper (Zalecany do j. polskiego, darmowy)
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, speech: { ...formData.speech, language: 'en-US' } })}
                          className="btn btn-secondary text-xs py-1 px-2.5 font-medium"
                        >
                          Ustaw język na en-US (Angielski)
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="form-group">
                  <div className="flex justify-between items-center mb-1">
                    <label className="form-label mb-0 flex items-center gap-1.5">
                      <span>Domyślny mikrofon wejściowy:</span>
                      <HelpTip text="Wybierz fizyczny mikrofon, z którego rejestrowany będzie dźwięk dla modeli transkrypcji." side="bottom" align="left" />
                    </label>
                    <button
                      type="button"
                      onClick={refreshAudioDevices}
                      disabled={isLoadingDevices}
                      className="btn-action flex items-center gap-1 text-[11px] py-0.5 px-2 text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--control-bg)] rounded transition cursor-pointer border border-transparent hover:border-[var(--border)]"
                      title="Odśwież listę dostępnych urządzeń audio"
                    >
                      <RefreshCw size={11} className={isLoadingDevices ? 'animate-spin' : ''} />
                      <span>{isLoadingDevices ? 'Wykrywanie...' : 'Odśwież'}</span>
                    </button>
                  </div>
                  <SearchableSelect
                    id="speech-microphone"
                    value={formData.speech.microphone_device_id || 'default'}
                    onChange={(val) =>
                      setFormData({
                        ...formData,
                        speech: {
                          ...formData.speech,
                          microphone_device_id: val,
                        },
                      })
                    }
                    options={[
                      {
                        value: 'default',
                        label: 'Domyślny mikrofon systemowy (Windows Default)',
                        badge: 'SYSTEM',
                        icon: <Mic size={16} className="text-[var(--accent)]" />,
                        description: 'Używaj domyślnego urządzenia audio skonfigurowanego w systemie Windows',
                      },
                      ...audioDevices.map((device, idx) => ({
                        value: device.deviceId,
                        label: device.label || `Mikrofon #${idx + 1}`,
                        badge: 'AUDIO',
                        icon: <Mic size={16} className="text-emerald-400" />,
                        description: `Fizyczne urządzenie audio (ID: ${device.deviceId.slice(0, 10)}...)`,
                      })),
                    ]}
                    hideSearch={audioDevices.length < 5}
                    placeholder="Wybierz mikrofon..."
                  />
                </div>

                {/* Panel diagnostyczny: Test mikrofonu i silnika STT */}
                <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/30 flex flex-col gap-2.5 my-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                    <span className="text-xs font-semibold text-[var(--fg-heading)] flex items-center gap-1.5 shrink-0">
                      <Volume2 size={13} className="text-[var(--fg-dim)] shrink-0" />
                      Diagnostyka mikrofonu i silnika STT
                    </span>
                    <span className="text-[11px] text-[var(--fg-dim)] truncate">
                      Wybrane wejście:{' '}
                      <strong className="text-[var(--fg)] font-medium">
                        {audioDevices.find((d) => d.deviceId === formData.speech.microphone_device_id)?.label ||
                          'Domyślny mikrofon systemowy'}
                      </strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleToggleMicTest}
                      className={`btn-action w-full flex items-center justify-center gap-1.5 text-xs py-2 px-3 rounded-md transition cursor-pointer ${
                        isTestingMic
                          ? 'bg-amber-600/25 text-amber-300 border border-amber-500/50'
                          : 'bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] border border-[var(--border)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <Activity size={13} className={isTestingMic ? 'animate-pulse text-amber-300' : 'text-[var(--fg-dim)]'} />
                      <span className="truncate">{isTestingMic ? 'Zatrzymaj test mikrofonu' : 'Testuj sygnał mikrofonu (VU-Meter)'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleSttTest}
                      className={`btn-action w-full flex items-center justify-center gap-1.5 text-xs py-2 px-3 rounded-md transition cursor-pointer ${
                        isTestingStt
                          ? 'bg-red-600 hover:bg-red-700 text-white font-medium animate-pulse border border-red-500'
                          : 'bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] border border-[var(--border)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {isTestingStt ? <MicOff size={13} className="text-white" /> : <Mic size={13} className="text-[var(--fg-dim)]" />}
                      <span className="truncate">
                        {isTestingStt
                          ? `Nagrywanie... Kliknij, aby transkrybować (${sttTestSeconds}s)`
                          : `Przetestuj transkrypcję (${normalizedSpeechProvider})`}
                      </span>
                    </button>
                  </div>

                  {/* VU-Meter live indicator */}
                  {isTestingMic && (
                    <div className="flex flex-col gap-1 p-2 rounded-lg bg-[var(--control-bg)]/40 border border-[var(--border)]">
                      <div className="flex justify-between items-center text-[11px]">
                        <span className="text-[var(--fg-dim)]">Wskaźnik natężenia głosu:</span>
                        <span className={`font-mono font-medium ${micVolume > 4 ? 'text-emerald-400' : 'text-[var(--fg-dim)]'}`}>
                          {micVolume > 4 ? `Sygnał audio aktywny (${micVolume}%)` : 'Oczekiwanie na głos... (Mów do mikrofonu)'}
                        </span>
                      </div>
                      <div className="w-full bg-[var(--bg-tertiary)] rounded-full h-2 overflow-hidden border border-[var(--border)]">
                        <div
                          className="h-full transition-all duration-75 rounded-full"
                          style={{
                            width: `${Math.min(100, micVolume)}%`,
                            backgroundColor: micVolume > 75 ? '#ef4444' : micVolume > 35 ? '#eab308' : '#10b981',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* STT feedback banner */}
                  {sttFeedback && (
                    <div
                      className={`p-2.5 rounded text-xs leading-relaxed flex items-start gap-2 ${
                        sttFeedback.type === 'success'
                          ? 'bg-emerald-950/40 border border-emerald-500/40 text-emerald-300'
                          : sttFeedback.type === 'error'
                          ? 'bg-red-950/40 border border-red-500/40 text-red-300'
                          : 'bg-blue-950/40 border border-blue-500/40 text-blue-300'
                      }`}
                    >
                      {sttFeedback.type === 'success' && <Check size={14} className="mt-0.5 shrink-0 text-emerald-400" />}
                      {sttFeedback.type === 'error' && <AlertCircle size={14} className="mt-0.5 shrink-0 text-red-400" />}
                      {sttFeedback.type === 'info' && <RefreshCw size={14} className="mt-0.5 shrink-0 animate-spin text-blue-400" />}
                      <div className="flex-1">
                        <span className="font-semibold block">{sttFeedback.title}</span>
                        <span>{sttFeedback.message}</span>
                        {(sttFeedback.action || sttFeedback.secondaryAction) && (
                          <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                            {sttFeedback.action && (
                              <button
                                type="button"
                                onClick={sttFeedback.action.onClick}
                                className="bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-200 border border-emerald-500/50 px-2.5 py-1 rounded text-xs font-semibold cursor-pointer transition flex items-center gap-1.5"
                              >
                                <span>{sttFeedback.action.label}</span>
                                <span>&rarr;</span>
                              </button>
                            )}
                            {sttFeedback.secondaryAction && (
                              <button
                                type="button"
                                onClick={sttFeedback.secondaryAction.onClick}
                                className="bg-amber-600/25 hover:bg-amber-600/40 text-amber-200 border border-amber-500/40 px-2.5 py-1 rounded text-xs font-semibold cursor-pointer transition flex items-center gap-1.5"
                              >
                                <span>{sttFeedback.secondaryAction.label}</span>
                                <span>&rarr;</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-[var(--border)]">
                  <label className="switch-control justify-between">
                    <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                      <Sparkles size={13} className="text-[var(--fg-dim)] shrink-0" />
                      <span>Automatyczne tłumaczenie podyktowanego tekstu:</span>
                      <HelpTip text="Po zakończeniu nagrania mowa zostanie od razu przetłumaczona na wybrany język docelowy." side="top" align="left" />
                    </span>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={formData.speech.auto_translate}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          speech: { ...formData.speech, auto_translate: e.target.checked },
                        })
                      }
                    />
                    <span className="switch-track" />
                  </label>
                </div>

                <div className="pt-3 border-t border-[var(--border)]">
                  <label className="switch-control justify-between">
                    <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                      <Volume2 size={13} className="text-[var(--fg-dim)] shrink-0" />
                      <span>Inteligentne VAD (odcinanie ciszy i szumów):</span>
                      <HelpTip text="Wykrywa początek i koniec rzeczywistej mowy. Odrzuca ciszę przed i po wypowiedzi, eliminując halucynacje Whisper i przyspieszając transkrypcję." side="top" align="left" />
                    </span>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={formData.speech.vad_enabled ?? true}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          speech: { ...formData.speech, vad_enabled: e.target.checked },
                        })
                      }
                    />
                    <span className="switch-track" />
                  </label>

                  {(formData.speech.vad_enabled ?? true) && (
                    <div className="mt-2.5 p-3 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-col min-w-0 flex-1">
                        <span className="text-xs text-[var(--fg)] font-medium">Czułość progu detekcji (VAD Threshold):</span>
                        <span className="text-[11px] text-[var(--fg-dim)] mt-0.5">
                          <strong className="text-[var(--fg-heading)] font-mono font-semibold">
                            {(formData.speech.vad_threshold ?? 0.015).toFixed(3)}
                          </strong>{' '}
                          <span>
                            ({(formData.speech.vad_threshold ?? 0.015) <= 0.01
                              ? 'Wysoka czułość - cichy głos'
                              : (formData.speech.vad_threshold ?? 0.015) >= 0.025
                              ? 'Niska czułość - głośne otoczenie'
                              : 'Zrównoważona / optymalna'})
                          </span>
                        </span>
                      </div>
                      <div className="flex flex-col items-end shrink-0 w-full sm:w-56 gap-1">
                        <input
                          type="range"
                          min="0.005"
                          max="0.040"
                          step="0.005"
                          value={formData.speech.vad_threshold ?? 0.015}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              speech: {
                                ...formData.speech,
                                vad_threshold: parseFloat(e.target.value),
                              },
                            })
                          }
                          className="w-full cursor-pointer accent-[var(--accent)]"
                        />
                        <div className="flex justify-between w-full text-[10px] text-[var(--fg-dim)]">
                          <span>Cichy (0.005)</span>
                          <span>Domyślna</span>
                          <span>Szum (0.040)</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-[var(--border)]">
                  <label className="switch-control justify-between">
                    <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                      <Keyboard size={13} className="text-[var(--fg-dim)] shrink-0" />
                      <span>Domyślne wklejanie pod kursor (Auto-paste):</span>
                      <HelpTip text="Po zakończeniu dyktowania automatycznie wkleja tekst do aktywnego okna (Word, Discord, edytor tekstu, przeglądarka itp.)." side="top" align="left" />
                    </span>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={formData.speech.auto_paste_active_window ?? false}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          speech: { ...formData.speech, auto_paste_active_window: e.target.checked },
                        })
                      }
                    />
                    <span className="switch-track" />
                  </label>
                </div>
              </div>
            </div>

            {/* Card 2: Credentials & Endpoints */}
            <div className="settings-card flex flex-col h-full">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <KeyRound size={17} color="var(--accent)" />
                  <h3>Klucze API i Konfiguracja Modeli</h3>
                </div>
                <span className="settings-badge">Autoryzacja</span>
              </div>

              <div className="settings-card-body">
                {normalizedSpeechProvider === 'GroqWhisper' && (
                  <div className="form-group">
                    <div className="flex justify-between items-center">
                      <label className="form-label flex items-center gap-1.5">
                        <span>Groq API Key:</span>
                        <HelpTip text="Groq oferuje bezpłatną, ultra-szybką transkrypcję modelem whisper-large-v3-turbo." side="bottom" align="left" />
                      </label>
                      <button
                        type="button"
                        onClick={() => openUrl('https://console.groq.com/keys').catch(() => window.open('https://console.groq.com/keys', '_blank'))}
                        className="text-[11px] text-[var(--accent)] hover:underline flex items-center gap-1 cursor-pointer bg-transparent border-none p-0 font-medium"
                      >
                        Pobierz bezpłatny klucz Groq &rarr;
                      </button>
                    </div>
                    <input
                      type="password"
                      value={formData.speech.groq_api_key}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          speech: { ...formData.speech, groq_api_key: e.target.value },
                        })
                      }
                      className="form-input text-xs font-mono"
                      placeholder="gsk_..."
                    />
                  </div>
                )}

                {normalizedSpeechProvider === 'OpenAIWhisper' && (
                  <div className="form-group">
                    <label className="form-label flex items-center gap-1.5">
                      <span>OpenAI API Key:</span>
                      <HelpTip text="Jeśli pozostawisz to pole puste, aplikacja automatycznie użyje klucza z zakładki Dostawcy Tłumaczeń." side="bottom" align="left" />
                    </label>
                    <input
                      type="password"
                      value={formData.speech.openai_api_key}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          speech: { ...formData.speech, openai_api_key: e.target.value },
                        })
                      }
                      className="form-input text-xs font-mono"
                      placeholder="sk-proj-... (pozostaw puste aby użyć klucza z Tłumaczeń)"
                    />
                  </div>
                )}

                {normalizedSpeechProvider === 'CustomWhisper' && (
                  <>
                    <div className="form-group mb-2">
                      <label className="form-label">Szybkie presety (Lokalny Whisper / Offline):</label>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          className="px-2 py-1 text-[11px] rounded bg-[var(--bg-card)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                          onClick={() =>
                            setFormData({
                              ...formData,
                              speech: {
                                ...formData.speech,
                                custom_endpoint: 'http://127.0.0.1:8080/v1/audio/transcriptions',
                                custom_model: 'whisper-1',
                              },
                            })
                          }
                        >
                          Lokalny Whisper.cpp (:8080)
                        </button>
                        <button
                          type="button"
                          className="px-2 py-1 text-[11px] rounded bg-[var(--bg-card)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                          onClick={() =>
                            setFormData({
                              ...formData,
                              speech: {
                                ...formData.speech,
                                custom_endpoint: 'http://127.0.0.1:11434/v1/audio/transcriptions',
                                custom_model: 'whisper',
                              },
                            })
                          }
                        >
                          Ollama Whisper (:11434)
                        </button>
                        <button
                          type="button"
                          className="px-2 py-1 text-[11px] rounded bg-[var(--bg-card)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                          onClick={() =>
                            setFormData({
                              ...formData,
                              speech: {
                                ...formData.speech,
                                custom_endpoint: 'http://127.0.0.1:8000/v1/audio/transcriptions',
                                custom_model: 'Systran/faster-whisper-medium',
                              },
                            })
                          }
                        >
                          Faster-Whisper (:8000)
                        </button>
                        <button
                          type="button"
                          className="px-2 py-1 text-[11px] rounded bg-[var(--bg-card)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                          onClick={() =>
                            setFormData({
                              ...formData,
                              speech: {
                                ...formData.speech,
                                custom_endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
                                custom_model: 'whisper-large-v3-turbo',
                              },
                            })
                          }
                        >
                          Groq Turbo (Chmura)
                        </button>
                      </div>
                    </div>

                    <div className="form-group">
                      <label className="form-label flex items-center gap-1.5">
                        <span>Custom Whisper Endpoint URL:</span>
                        <HelpTip text="Adres URL endpointu transkrypcji audio (np. lokalny Ollama, Faster-Whisper lub zdalny Groq)." side="bottom" align="left" />
                      </label>
                      <input
                        type="text"
                        value={formData.speech.custom_endpoint}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            speech: { ...formData.speech, custom_endpoint: e.target.value },
                          })
                        }
                        className="form-input text-xs font-mono"
                        placeholder="https://api.groq.com/openai/v1/audio/transcriptions"
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label">Nazwa modelu (Model Name):</label>
                      <input
                        type="text"
                        value={formData.speech.custom_model}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            speech: { ...formData.speech, custom_model: e.target.value },
                          })
                        }
                        className="form-input text-xs font-mono"
                        placeholder="whisper-large-v3-turbo"
                      />
                    </div>
                  </>
                )}

                {normalizedSpeechProvider === 'EdgeSpeech' && (
                  <div className="flex flex-col gap-3">
                    <div className="p-3 bg-[var(--control-bg)]/30 border border-[var(--border)] rounded-lg text-xs leading-relaxed text-[var(--fg-dim)]">
                      <div className="flex items-center gap-2 mb-1.5 font-semibold text-[var(--fg)]">
                        <Cpu size={15} className="text-[var(--accent)]" />
                        <span>Microsoft Edge Speech Recognition (On-Device Model)</span>
                      </div>
                      Używa oficjalnego lokalnego modelu mowy Microsoft Edge wbudowanego w silnik WebView2.
                      Dźwięk jest przetwarzany w 100% lokalnie na Twoim komputerze bez opłat i bez wysyłania danych do chmury.
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="form-group">
                        <SearchableSelect
                          id="edge-speech-quality"
                          label="Tryb jakości / zastosowanie:"
                          helpTip="Określa docelową złożoność akustyczną przekazywaną do silnika mowy Edge."
                          value={formData.speech.edge_quality || 'dictation'}
                          onChange={(val) =>
                            setFormData({
                              ...formData,
                              speech: {
                                ...formData.speech,
                                edge_quality: val as 'dictation' | 'command',
                              },
                            })
                          }
                          options={[
                            {
                              value: 'dictation',
                              label: 'Dyktowanie ciągłe (dictation)',
                              badge: 'TEKST',
                              icon: <FileText size={16} className="text-blue-400" />,
                              description: 'Pełne zdania, napisy, interpunkcja i płynna mowa ciągła',
                            },
                            {
                              value: 'command',
                              label: 'Krótkie polecenia (command)',
                              badge: 'KOMENDY',
                              icon: <Terminal size={16} className="text-purple-400" />,
                              description: 'Błyskawiczna reakcja na pojedyncze komendy głosowe',
                            },
                          ]}
                          hideSearch={true}
                          placeholder="Wybierz tryb jakości..."
                        />
                      </div>

                      <div className="form-group">
                        <label className="form-label flex items-center gap-1.5">
                          <span>Wymuszenie trybu lokalnego:</span>
                          <HelpTip text="Blokuje wysyłanie audio do chmury — sesja działa wyłącznie na lokalnym modelu." side="bottom" align="left" />
                        </label>
                        <div className="flex items-center gap-2 mt-2">
                          <input
                            type="checkbox"
                            id="edge_process_locally"
                            checked={formData.speech.edge_process_locally ?? true}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                speech: {
                                  ...formData.speech,
                                  edge_process_locally: e.target.checked,
                                },
                              })
                            }
                            className="form-checkbox"
                          />
                          <label htmlFor="edge_process_locally" className="text-xs text-[var(--fg)] cursor-pointer">
                            Wymuś przetwarzanie lokalne (<code>processLocally = true</code>)
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* Model Management Section */}
                    <div className="p-3 bg-[var(--bg-card)] border border-[var(--border)] rounded-md flex flex-col gap-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[var(--fg)] flex items-center gap-1.5">
                          <Globe size={14} className="text-[var(--accent)]" />
                          Zarządzanie modelem dla języka: <code>{formData.speech.language || 'en-US'}</code>
                        </span>
                        {edgeModelStatus && (
                          <span className={`text-[11px] px-2 py-0.5 rounded font-mono font-medium ${
                            edgeModelStatus === 'available'
                              ? 'bg-emerald-500/20 text-emerald-600 [data-theme=dark]_&:text-emerald-300 border border-emerald-500/30'
                              : edgeModelStatus === 'downloadable'
                              ? 'bg-amber-500/20 text-amber-600 [data-theme=dark]_&:text-amber-300 border border-amber-500/30'
                              : 'bg-[var(--chip-bg)] text-[var(--fg)] border border-[var(--border)]'
                          }`}>
                            Status: {edgeModelStatus}
                          </span>
                        )}
                      </div>

                      {/* Supported language chips */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] text-[var(--fg-dim)]">Wybierz obsługiwany język Edge:</span>
                        {EDGE_SUPPORTED_LANGUAGES.map((l) => (
                          <button
                            key={l.code}
                            type="button"
                            onClick={() => {
                              setFormData({
                                ...formData,
                                speech: { ...formData.speech, language: l.code },
                              });
                              setEdgeModelFeedback(null);
                              handleCheckEdgeModel(l.code);
                            }}
                            className={`text-[11px] px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                              formData.speech.language === l.code
                                ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                                : 'bg-[var(--control-bg)] text-[var(--fg-dim)] border-[var(--border)] hover:bg-[var(--panel-hover)]'
                            }`}
                            title={l.name}
                          >
                            {l.code}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCheckEdgeModel()}
                          disabled={isCheckingEdgeModel}
                          className="btn btn-secondary text-xs flex items-center gap-1.5 py-1.5 px-3"
                        >
                          <RefreshCw size={13} className={isCheckingEdgeModel ? 'animate-spin' : ''} />
                          {isCheckingEdgeModel ? 'Sprawdzanie...' : 'Sprawdź dostępność modelu (available)'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleInstallEdgeModel()}
                          disabled={isInstallingEdgeModel}
                          className="btn btn-primary text-xs flex items-center gap-1.5 py-1.5 px-3"
                        >
                          <Download size={13} className={isInstallingEdgeModel ? 'animate-spin' : ''} />
                          {isInstallingEdgeModel ? 'Instalowanie pakietu...' : 'Pobierz / Zainstaluj model (install)'}
                        </button>
                      </div>

                      {edgeModelFeedback && (
                        <div className="text-xs p-2.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] leading-relaxed">
                          {edgeModelFeedback}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {normalizedSpeechProvider === 'WebSpeech' && (
                  <div className="p-3 bg-[var(--bg-card)] border border-[var(--border)] rounded-md text-xs text-[var(--fg-dim)] flex flex-col gap-1.5">
                    <span className="font-semibold text-[var(--fg)]">Tryb Web Speech API</span>
                    <span>
                      Używa wbudowanego w przeglądarkę silnika mowy. Nie wymaga żadnych kluczy API, lecz jego dostępność zależy od konfiguracji systemowego środowiska WebView2.
                    </span>
                  </div>
                )}

                <div className="p-3 bg-[var(--control-bg)]/30 rounded-lg border border-[var(--border)] text-xs text-[var(--fg-dim)] leading-relaxed mt-1">
                  <span className="font-semibold text-[var(--fg)] block mb-1">Architektura bez Selenium:</span>
                  Dźwięk jest pobierany bezpośrednio z Twojego mikrofonu przez Web Audio API w 16kHz mono WAV i wysyłany asynchronicznie przez backend Rust. Brak ukrytych procesów Chrome i znikome zużycie RAM.
                </div>
              </div>
            </div>
          </div>

          {/* Card: Natywne Wtyczki Mowy STT (.dll abi_stable) */}
            <div className="settings-card full-width">
              <div
                className="settings-card-header cursor-pointer select-none hover:bg-[var(--panel-hover)] transition-colors"
                onClick={() => setIsNativeSpeechCollapsed((prev) => !prev)}
              >
                <div className="settings-card-title">
                  <Cpu size={17} color="var(--accent)" />
                  <h3>Natywne Wtyczki Mowy STT (.dll abi_stable)</h3>
                  <HelpTip text="Natywne wtyczki silników mowy na tekst (Whisper, Groq) skompilowane w technologii abi_stable (.dll). Wykonywane lokalnie lub przez zoptymalizowany C-ABI bez narzutu pamięciowego." side="bottom" align="left" />
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-medium">
                    {nativeSpeechPlugins.length} {nativeSpeechPlugins.length === 1 ? 'wtyczka' : nativeSpeechPlugins.length < 5 ? 'wtyczki' : 'wtyczek'}
                  </span>
                </div>
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <span className="settings-badge" title="100% natywna prędkość procesora, zero rekompilacji">
                    0 ms Zero-Copy
                  </span>
                  <button
                    type="button"
                    onClick={handleReloadNativePlugins}
                    disabled={isReloadingNative}
                    className="button button-secondary text-xs px-2.5 py-1 flex items-center gap-1.5"
                    title="Przeładuj pliki .dll w locie z folderu plugins/"
                  >
                    <RefreshCw size={12} className={isReloadingNative ? 'animate-spin' : ''} />
                    <span>Przeładuj (.dll)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsNativeSpeechCollapsed((prev) => !prev)}
                    className="p-1 rounded hover:bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer flex items-center gap-1 text-xs"
                    title={isNativeSpeechCollapsed ? 'Rozwiń listę wtyczek' : 'Zwiń listę wtyczek'}
                    aria-expanded={!isNativeSpeechCollapsed}
                  >
                    <span className="text-[11px] hidden sm:inline text-[var(--fg-dim)] font-medium">
                      {isNativeSpeechCollapsed ? 'Rozwiń' : 'Zwiń'}
                    </span>
                    <ChevronDown
                      size={15}
                      className={`transition-transform duration-200 ${
                        isNativeSpeechCollapsed ? '' : 'rotate-180 text-[var(--accent)]'
                      }`}
                    />
                  </button>
                </div>
              </div>
              {!isNativeSpeechCollapsed && (
                <div className="settings-card-body">
                  {nativeReloadMsg && (
                    <div className="mb-3 text-xs p-2 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]">
                      {nativeReloadMsg}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                    {nativeSpeechPlugins.map((plugin) => {
                      const isSelected = isSpeechPluginSelected(plugin);

                      return (
                        <div
                          key={plugin.id}
                          className={`p-3 rounded-lg border transition-all flex flex-col justify-between gap-2.5 ${
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--accent)]/10 shadow-xs ring-1 ring-[var(--accent)]/30'
                              : 'border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between mb-1 gap-1.5">
                              <span className="font-semibold text-xs text-[var(--fg-heading)] truncate">
                                {cleanPluginName(plugin.name)}
                              </span>
                              <span className="text-[9.5px] uppercase font-mono px-1.5 py-0.5 rounded select-badge-dll shrink-0 font-bold">
                                .DLL
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--fg-dim)] font-mono truncate" title={plugin.file_name}>
                              {plugin.file_name}
                            </div>
                            <div className="flex gap-1.5 mt-2">
                              <span className="text-[10px] px-1.5 py-0.5 rounded select-badge-free font-semibold">
                                Głos / STT
                              </span>
                            </div>
                          </div>

                          <div className="pt-2 border-t border-[var(--border)]/60 flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
                            <span>Status: Gotowa</span>
                            {isSelected ? (
                              <span className="text-[var(--accent)] font-semibold text-xs flex items-center gap-1">
                                <Check size={13} className="text-[var(--accent)]" />
                                <span>Wybrany silnik mowy</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSelectSpeechPlugin(plugin)}
                                className="text-xs text-[var(--accent)] hover:underline font-medium cursor-pointer"
                              >
                                Wybierz jako główny
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {nativeSpeechPlugins.length === 0 && (
                      <div className="col-span-full py-4 text-center text-xs text-[var(--fg-dim)]">
                        Brak plików mowy STT .dll w folderze plugins/.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: UI & Shortcuts */}
        {activeTab === 'ui' && (
          <div className="settings-cards-grid">
            {/* Card: Application Language */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Languages size={17} color="var(--accent)" />
                  <h3>{t('settings.languageTitle')}</h3>
                </div>
                <span className="settings-badge">i18n</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <SearchableSelect
                    id="app-ui-language"
                    label={`${t('settings.languageTitle')}:`}
                    helpTip={t('settings.languageDesc')}
                    value={selectedLang}
                    onChange={(code) => handleLanguageChange(code)}
                    options={Object.values(SUPPORTED_LOCALES).map((loc) => ({
                      value: loc.code,
                      label: `${loc.nativeName} (${loc.name})`,
                      badge: loc.code.toUpperCase(),
                      badgeType: 'default',
                      icon: getLocaleFlagIcon(loc.code, 18, 'circle'),
                      keywords: [loc.code, loc.name, loc.nativeName],
                    }))}
                    placeholder="Wybierz język interfejsu..."
                    searchPlaceholder="Szukaj języka (English, Polski, Deutsch, العربية)..."
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">{t('settings.layoutDirection')}:</label>
                  <div className="flex items-center gap-3">
                    <span className="pill calm text-xs px-2.5 py-1 rounded-full bg-[var(--bg-card)] border border-[var(--border)] font-medium">
                      {SUPPORTED_LOCALES[selectedLang]?.dir === 'rtl'
                        ? t('settings.directionRtl')
                        : t('settings.directionLtr')}
                    </span>
                    <span className="text-xs text-[var(--fg-dim)] font-mono">
                      {SUPPORTED_LOCALES[selectedLang]?.bcp47}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Monitor size={17} color="var(--accent)" />
                  <h3>{t('settings.appearanceCard')}</h3>
                </div>
                <span className="settings-badge">Interfejs</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <SearchableSelect
                    id="app-ui-theme"
                    label={`${t('settings.themeLabel')}:`}
                    helpTip="Wybierz motyw graficzny: ciemny, jasny lub dopasowany automatycznie do systemu Windows."
                    value={formData.ui.theme}
                    onChange={(val) => {
                      const nextTheme = val as 'dark' | 'light' | 'system';
                      setFormData({
                        ...formData,
                        ui: { ...formData.ui, theme: nextTheme },
                      });
                      if (nextTheme === 'light' || nextTheme === 'dark') {
                        document.documentElement.setAttribute('data-theme', nextTheme);
                        document.body.setAttribute('data-theme', nextTheme);
                      } else {
                        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                        const eff = prefersDark ? 'dark' : 'light';
                        document.documentElement.setAttribute('data-theme', eff);
                        document.body.setAttribute('data-theme', eff);
                      }
                    }}
                    options={[
                      {
                        value: 'dark',
                        label: t('settings.themeDark'),
                        description: 'Ciepły grafit, głęboki kontrast i redukcja zmęczenia wzroku',
                        badge: 'DARK',
                        badgeType: 'default',
                        icon: <Moon size={16} className="text-amber-400" />,
                        keywords: ['ciemny', 'dark', 'charcoal', 'noc'],
                      },
                      {
                        value: 'light',
                        label: t('settings.themeLight'),
                        description: 'Ciepła biel papierowa o wysokim kontraście i czytelności',
                        badge: 'LIGHT',
                        badgeType: 'default',
                        icon: <Sun size={16} className="text-amber-500" />,
                        keywords: ['jasny', 'light', 'papier', 'dzień'],
                      },
                      {
                        value: 'system',
                        label: t('settings.themeSystem'),
                        description: 'Automatycznie przełącza motyw zgodnie z ustawieniami Windows',
                        badge: 'AUTO',
                        badgeType: 'default',
                        icon: <Monitor size={16} className="text-blue-400" />,
                        keywords: ['system', 'auto', 'windows'],
                      },
                    ]}
                    hideSearch={true}
                    placeholder="Wybierz motyw..."
                  />
                </div>

                <div className="form-group">
                  <SearchableSelect
                    id="app-ui-scaling"
                    label={`${t('settings.scalingLabel')}:`}
                    helpTip="Dostosuj skalowanie interfejsu (80% - 125%) pod kątem rozdzielczości Twojego monitora."
                    value={formData.ui.scaling || '100%'}
                    onChange={(val) => {
                      setFormData({
                        ...formData,
                        ui: { ...formData.ui, scaling: val },
                      });
                      const parsed = parseFloat(val);
                      if (!isNaN(parsed) && parsed >= 50 && parsed <= 250) {
                        document.documentElement.style.zoom = `${parsed / 100}`;
                      }
                    }}
                    options={[
                      { value: '80%', label: '80%', badge: '0.80x', icon: <ZoomOut size={16} className="text-[var(--accent)]" />, description: 'Bardzo mały interfejs dla małych ekranów' },
                      { value: '85%', label: '85%', badge: '0.85x', icon: <ZoomOut size={16} className="text-[var(--accent)]" />, description: 'Zmniejszony widok' },
                      { value: '90%', label: '90%', badge: '0.90x', icon: <ZoomOut size={16} className="text-[var(--accent)]" />, description: 'Kompaktowe elementy i czcionki' },
                      { value: '95%', label: '95%', badge: '0.95x', icon: <ZoomOut size={16} className="text-[var(--accent)]" />, description: 'Lekko pomniejszony widok' },
                      { value: '100%', label: '100% (Domyślne)', badge: '1.00x', icon: <Maximize2 size={16} className="text-[var(--accent)]" />, description: 'Optymalne dla standardowych monitorów Full HD / 2K' },
                      { value: '105%', label: '105%', badge: '1.05x', icon: <ZoomIn size={16} className="text-[var(--accent)]" />, description: 'Lekko powiększony widok' },
                      { value: '110%', label: '110%', badge: '1.10x', icon: <ZoomIn size={16} className="text-[var(--accent)]" />, description: 'Wygodna czytelność dla monitorów 2K / 1440p' },
                      { value: '115%', label: '115%', badge: '1.15x', icon: <ZoomIn size={16} className="text-[var(--accent)]" />, description: 'Powiększone czcionki i kontrolki' },
                      { value: '120%', label: '120%', badge: '1.20x', icon: <ZoomIn size={16} className="text-[var(--accent)]" />, description: 'Wyraźny widok dla wyższych rozdzielczości' },
                      { value: '125%', label: '125%', badge: '1.25x', icon: <ZoomIn size={16} className="text-[var(--accent)]" />, description: 'Duży widok zoptymalizowany dla monitorów 4K / High-DPI' },
                    ]}
                    hideSearch={true}
                    placeholder="Wybierz skalowanie..."
                  />
                </div>
              </div>
            </div>

            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <KeyRound size={17} color="var(--accent)" />
                  <h3>Globalne Skróty Klawiszowe</h3>
                  <HelpTip text="Globalne skróty klawiszowe działające w całym systemie Windows, nawet gdy okno aplikacji jest zminimalizowane." side="bottom" align="left" />
                </div>
                <span className="settings-badge active">Windows Hook</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label flex items-center gap-1.5">
                    <span>Skrót natychmiastowego OCR:</span>
                    <HelpTip text="Kombinacja klawiszy wywołująca OCR z dowolnego programu (domyślnie Control+Alt+Q; unikaj kolidujących znaków AltGr)." side="bottom" align="left" />
                  </label>
                  <input
                    type="text"
                    value={formData.ui.global_hotkey || 'Control+Alt+Q'}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ui: { ...formData.ui, global_hotkey: e.target.value },
                      })
                    }
                    className="form-input font-mono"
                    placeholder="Control+Alt+Q"
                  />
                </div>

                <div className="form-group mt-3 pt-3 border-t border-[var(--border)]">
                  <label className="form-label flex items-center gap-1.5">
                    <span>Skrót szybkiego tłumaczenia zaznaczenia (Pop-up Selection):</span>
                    <HelpTip text="Zaznacz tekst myszą w dowolnej aplikacji i naciśnij ten skrót – przy kursorze natychmiast wyskoczy pływający pop-up z tłumaczeniem (domyślnie Control+Alt+T; nie koliduje z polskim AltGr+S / literą „ś”)." side="bottom" align="left" />
                  </label>
                  <input
                    type="text"
                    value={formData.ui.selection_hotkey || 'Control+Alt+T'}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ui: { ...formData.ui, selection_hotkey: e.target.value },
                      })
                    }
                    className="form-input font-mono"
                    placeholder="Control+Alt+T"
                  />
                </div>

                <div className="form-group mt-3 pt-3 border-t border-[var(--border)]">
                  <label className="form-label flex items-center gap-1.5">
                    <span>Skrót tłumaczenia i zastąpienia zaznaczenia (Translate & Replace):</span>
                    <HelpTip text="Zaznacz tekst (np. w mailu, Wordzie lub formularzu) i wciśnij skrót – tekst zostanie w ułamku sekundy przetłumaczony i zastąpiony w tym samym miejscu (workflow jak w DeepL Desktop)." side="bottom" align="left" />
                  </label>
                  <input
                    type="text"
                    value={formData.ui.replace_hotkey || 'Control+Alt+R'}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ui: { ...formData.ui, replace_hotkey: e.target.value },
                      })
                    }
                    className="form-input font-mono"
                    placeholder="Control+Alt+R"
                  />
                </div>

                <div className="form-group mt-3 pt-3 border-t border-[var(--border)]">
                  <label className="form-label flex items-center gap-1.5">
                    <span>Skrót dyktowania głosem (Dictate & Paste):</span>
                    <HelpTip text="Naciśnij w dowolnym programie, powiedz tekst i naciśnij ponownie – rozpoznane słowa zostaną natychmiast wklejone w miejscu kursora (workflow jak w Handy)." side="bottom" align="left" />
                  </label>
                  <input
                    type="text"
                    value={formData.ui.dictation_hotkey || 'Control+Alt+D'}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ui: { ...formData.ui, dictation_hotkey: e.target.value },
                      })
                    }
                    className="form-input font-mono"
                    placeholder="Control+Alt+D"
                  />
                </div>

                <div className="form-group mt-3 pt-3 border-t border-[var(--border)]">
                  <label className="switch-control justify-between">
                    <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                      <Volume2 size={13} className="text-[var(--fg-dim)] shrink-0" />
                      <span>Dźwięki powiadomień (Audio Cues & Feedback):</span>
                      <HelpTip text="Subtelne dźwięki Web Audio: klik migawki aparatu przy OCR, łagodny chime przy ukończeniu tłumaczenia oraz sygnalizatory dyktowania." side="top" align="right" />
                    </span>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={formData.ui.sound_cues_enabled ?? true}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          ui: { ...formData.ui, sound_cues_enabled: e.target.checked },
                        })
                      }
                    />
                    <span className="switch-track" />
                  </label>

                  {(formData.ui.sound_cues_enabled ?? true) && (
                    <div className="flex items-center gap-2 mt-2 pt-2 border-t border-[var(--border)]/50 flex-wrap">
                      <span className="text-[11px] text-[var(--fg-dim)]">Przetestuj dźwięki:</span>
                      <button
                        type="button"
                        onClick={() => soundEffects.playShutterSound()}
                        className="px-2 py-0.5 text-[11px] rounded bg-[var(--bg-card)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                        title="Odtwórz dźwięk migawki aparatu (zrzut ekranu / OCR)"
                      >
                        📸 Migawka OCR
                      </button>
                      <button
                        type="button"
                        onClick={() => soundEffects.playSuccessChime()}
                        className="px-2 py-0.5 text-[11px] rounded bg-[var(--bg-card)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                        title="Odtwórz chime sukcesu (ukończenie tłumaczenia / transkrypcji)"
                      >
                        🔔 Chime Sukcesu
                      </button>
                      <button
                        type="button"
                        onClick={() => soundEffects.playRecordStart()}
                        className="px-2 py-0.5 text-[11px] rounded bg-[var(--bg-card)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                        title="Odtwórz dźwięk startu dyktowania"
                      >
                        🎤 Start Dyktowania
                      </button>
                      <button
                        type="button"
                        onClick={() => soundEffects.playRecordStop()}
                        className="px-2 py-0.5 text-[11px] rounded bg-[var(--bg-card)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                        title="Odtwórz dźwięk zatrzymania dyktowania"
                      >
                        ⏹ Stop Dyktowania
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Card: Logs and Diagnostics */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <ScrollText size={17} color="var(--accent)" />
                  <h3>Diagnostyka i Dziennik Zdarzeń (Logi)</h3>
                  <HelpTip text="Przeglądaj historię operacji, błędy API silników OCR i tłumaczy, logi backendu Rust oraz kopiuj raporty jednym kliknięciem." side="bottom" align="left" />
                </div>
                <span className="settings-badge">System</span>
              </div>
              <div className="settings-card-body">
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onOpenLogViewer}
                    className="btn-primary flex items-center gap-1.5 text-xs py-1.5 px-3"
                  >
                    <ScrollText size={14} />
                    <span>Otwórz Dziennik Zdarzeń</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => api.openLogsFolder()}
                    className="btn-secondary flex items-center gap-1.5 text-xs py-1.5 px-3"
                  >
                    <FolderOpen size={14} />
                    <span>Otwórz Folder Logów</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Sticky Action Bar (Exact Agent Monitor style) */}
      <div className="settings-action-bar">
        <div className="action-bar-status">
          {savedSuccess ? (
            <span className="saved-badge">
              <Check size={16} /> {t('settings.savedSuccess')}
            </span>
          ) : hasUnsavedChanges ? (
            <span className="unsaved-badge">
              <span className="dot-indicator dot-needs" /> Masz niezapisane zmiany
            </span>
          ) : (
            <span className="text-xs text-[var(--fg-dim)]">Wszystkie ustawienia są zsynchronizowane</span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {hasUnsavedChanges && (
            <button
              type="button"
              onClick={handleReset}
              className="btn-secondary"
            >
              <RotateCcw size={14} />
              <span>Cofnij zmiany</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSave}
            className="btn-primary"
          >
            <Save size={14} />
            <span>{t('settings.saveSettings')}</span>
          </button>
        </div>
      </div>

      {/* Language Presets Management Modal */}
      <LanguagePresetsModal
        isOpen={showLanguagePresetsModal}
        onClose={() => setShowLanguagePresetsModal(false)}
        currentFrom={formData.translation.source_language}
        currentTo={formData.translation.target_language}
        presets={languagePresets}
        onSelectPreset={(preset) => {
          setFormData({
            ...formData,
            translation: {
              ...formData.translation,
              source_language: preset.from,
              target_language: preset.to,
            },
          });
        }}
      />
    </div>
  );
};
