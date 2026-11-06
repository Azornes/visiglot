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
  ShieldCheck,
  Clipboard,
  Keyboard,
  Filter,
  Plus,
  Trash2,
  ScrollText,
  FolderOpen,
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
  const [dynamicTranslators, setDynamicTranslators] = useState<DynamicTranslatorInfo[]>([]);
  const [isReloadingPlugins, setIsReloadingPlugins] = useState(false);
  const [pluginReloadMsg, setPluginReloadMsg] = useState<string | null>(null);

  const [dynamicOcrEngines, setDynamicOcrEngines] = useState<DynamicOcrInfo[]>([]);
  const [isReloadingOcr, setIsReloadingOcr] = useState(false);
  const [ocrReloadMsg, setOcrReloadMsg] = useState<string | null>(null);

  const [nativePlugins, setNativePlugins] = useState<NativePluginInfo[]>([]);
  const [isReloadingNative, setIsReloadingNative] = useState(false);
  const [nativeReloadMsg, setNativeReloadMsg] = useState<string | null>(null);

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
        label: 'Dedykowany proces Google Chrome',
        icon: <EngineIcon id="chrome" size={13} />,
        options: [
          {
            value: 'ChromeWebSpeech',
            label: 'Google Web Speech',
            description: 'Chrome w tle, działa bez kluczy API, szeroka baza języków',
            badge: 'Web Free',
            badgeType: 'free',
            iconId: 'chrome',
            keywords: ['chrome', 'google', 'web speech', 'darmowy', 'mikrofon', 'audio'],
          },
        ],
      },
      {
        label: 'Wbudowane w aplikację (On-Device / Web API)',
        icon: <Cpu size={13} className="text-blue-400" />,
        options: [
          {
            value: 'EdgeSpeech',
            label: 'Microsoft Edge Speech Recognition',
            description: 'Lokalny model On-Device / 100% Offline na dysku bez sieci',
            badge: '100% Offline',
            badgeType: 'offline',
            iconId: 'edge',
            keywords: ['edge', 'microsoft', 'offline', 'on-device', 'lokalny'],
          },
          {
            value: 'WebSpeech',
            label: 'Web Speech API',
            description: 'Standardowy tryb mowy silnika WebView2',
            badge: 'WebView2',
            badgeType: 'default',
            iconId: 'webspeech',
            keywords: ['webspeech', 'webview2', 'browser'],
          },
        ],
      },
      {
        label: 'Chmurowe i Lokalne Modele Whisper AI',
        icon: <EngineIcon id="whisper" size={13} />,
        options: [
          {
            value: 'GroqWhisper',
            label: 'Groq Whisper STT',
            description: 'Zalecany - darmowy, ~200ms latency, whisper-large-v3-turbo',
            badge: isGroqDll ? '⚡ .dll' : 'Free Cloud',
            badgeType: isGroqDll ? 'dll' : 'free',
            iconId: 'groq',
            keywords: ['groq', 'whisper', 'szybki', 'darmowy', 'turbo', 'large-v3'],
          },
          {
            value: 'OpenAIWhisper',
            label: 'OpenAI Whisper STT',
            description: 'Oficjalny model whisper-1 od OpenAI',
            badge: isOpenAiDll ? '⚡ .dll' : 'API Key',
            badgeType: isOpenAiDll ? 'dll' : 'api',
            iconId: 'openai',
            keywords: ['openai', 'whisper', 'whisper-1', 'chatgpt'],
          },
          {
            value: 'CustomWhisper',
            label: 'Własny Whisper / Lokalne API',
            description: 'Ollama, LM Studio, vLLM, self-hosted endpoints',
            badge: isCustomDll ? '⚡ .dll' : 'Custom API',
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
              icon: <EngineIcon id="plugin" size={13} />,
              options: externalSpeechPlugins.map((p) => ({
                value: `plugin:${p.id}`,
                label: cleanPluginName(p.name),
                description: 'Zewnętrzny moduł C-ABI STT (.dll)',
                badge: '⚡ .dll',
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
        icon: <EngineIcon id="google" size={13} />,
        options: [
          {
            value: 'GoogleFree',
            label: 'Google Translate',
            description: 'Darmowy endpoint webowy, ultra-szybki',
            badge: isGoogleDll ? '⚡ .dll' : 'Web Free',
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
        icon: <EngineIcon id="deepl" size={13} />,
        options: [
          {
            value: 'DeepL',
            label: 'DeepL API',
            description: 'Najwyższa jakość tłumaczeń (Free / Pro)',
            badge: isDeeplDll ? '⚡ .dll' : 'API Key',
            badgeType: isDeeplDll ? 'dll' : 'api',
            iconId: 'deepl',
            keywords: ['deepl', 'api', 'tlumacz', 'pro'],
          },
          {
            value: 'Grok',
            label: 'Grok API (x.ai)',
            description: 'Zaawansowany model językowy x.ai',
            badge: isGrokDll ? '⚡ .dll' : 'API Key',
            badgeType: isGrokDll ? 'dll' : 'api',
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
            value: 'GrokWeb',
            label: 'Grok Web (Darmowy Browser CDP)',
            description: 'Automatyzacja Grok.com przez przeglądarkę bez opłat i bez klucza API',
            badge: 'Web CDP',
            badgeType: 'dynamic' as const,
            iconId: 'groq',
            keywords: ['grok', 'web', 'browser', 'darmowy', 'free', 'cdp', 'chrome', 'edge'],
          },
          {
            value: 'CustomLLM',
            label: 'OpenAI & Custom LLM',
            description: 'Ollama, LM Studio (100% Offline) oraz chmura OpenAI/Claude',
            badge: isCustomLlmDll ? '⚡ .dll' : 'AI / LLM',
            badgeType: isCustomLlmDll ? 'dll' : 'offline',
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
      ...(externalPlugins.length > 0
        ? [
            {
              label: 'Zewnętrzne Wtyczki C-ABI (.dll)',
              icon: <EngineIcon id="plugin" size={13} />,
              options: externalPlugins.map((p) => ({
                value: `plugin:${p.id}`,
                label: cleanPluginName(p.name),
                description: 'Zewnętrzny moduł tłumaczący C-ABI (.dll)',
                badge: '⚡ .dll',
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
            badge: 'Wyłączone',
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
  };

  // Restore saved scale on unmount if user navigated away without saving
  useEffect(() => {
    return () => {
      const parsed = parseFloat(settings.ui?.scaling || '100%');
      document.documentElement.style.zoom = !isNaN(parsed) && parsed >= 50 && parsed <= 250 ? `${parsed / 100}` : '1';
    };
  }, [settings.ui?.scaling]);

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

            {/* Card: Dynamiczne Wtyczki OCR (QuickJS) */}
            <div className="settings-card full-width">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Puzzle size={17} color="var(--accent)" />
                  <h3>Dynamiczne Wtyczki OCR (QuickJS)</h3>
                  <HelpTip text="Wtyczki webowych scraperów OCR wykonywane wewnątrz silnika JavaScript (QuickJS). Możesz dodawać i modyfikować pliki provider.js w extensions/ocr/ bez rekompilacji." side="bottom" align="left" />
                </div>
                <div className="flex items-center gap-2">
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
                </div>
              </div>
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
                    <label className="switch">
                      <input
                        type="checkbox"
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
                    hint="Wybierz silnik używany domyślnie podczas tłumaczenia zrzutów ekranu, schowka oraz napisów."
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
              <div className="settings-card-body">
                <div className="flex flex-col gap-3">
                  <label className="checkbox-tile">
                    <input
                      type="checkbox"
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
                    <div className="flex flex-col">
                      <span className="font-semibold text-xs text-[var(--fg-heading)]">
                        Włącz aktywny nasłuch schowka systemowego w tle
                      </span>
                      <span className="text-[11.5px] text-[var(--fg-dim)]">
                        Gdy skopiujesz tekst (Ctrl+C) w dowolnym programie w systemie Windows, aplikacja natychmiast go przechwyci.
                      </span>
                    </div>
                  </label>

                  <label className="checkbox-tile">
                    <input
                      type="checkbox"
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
                    <div className="flex flex-col">
                      <span className="font-semibold text-xs text-[var(--fg-heading)]">
                        Automatycznie tłumacz przechwycony tekst ze schowka
                      </span>
                      <span className="text-[11.5px] text-[var(--fg-dim)]">
                        Po skopiowaniu nowego tekstu od razu uruchamia tłumaczenie wybranym silnikiem bez konieczności klikania przycisku.
                      </span>
                    </div>
                  </label>
                </div>
              </div>
            </div>

            {/* Card: Dynamiczne Wtyczki Tłumaczy (JS QuickJS) */}
            <div className="settings-card full-width">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Puzzle size={17} color="var(--accent)" />
                  <h3>Dynamiczne Wtyczki Tłumaczy (QuickJS)</h3>
                </div>
                <div className="flex items-center gap-2">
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
                </div>
              </div>
              <div className="settings-card-body">
                <p className="text-xs text-[var(--fg-dim)] mb-3">
                  Wtyczki są wykonywane wewnątrz wbudowanego w Rusta silnika JavaScript (QuickJS). Możesz dodawać i modyfikować pliki <code>provider.js</code> w folderze <code>extensions/translators/</code> bez konieczności ponownego budowania aplikacji.
                </p>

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
            </div>

            {/* Card: Natywne Wtyczki DLL (abi_stable) */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Cpu size={17} color="var(--accent)" />
                  <h3>Natywne Wtyczki C-ABI (.dll abi_stable)</h3>
                </div>
                <div className="flex items-center gap-2">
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
                </div>
              </div>
              <div className="settings-card-body">
                {nativeReloadMsg && (
                  <div className="mb-3 text-xs p-2 rounded bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--fg)]">
                    {nativeReloadMsg}
                  </div>
                )}

                <p className="text-xs text-[var(--fg-dim)] mb-3">
                  Wtyczki skompilowane w technologii <code>abi_stable</code> (format <code>.dll</code>). Działają z pełną mocą procesora i GPU bez konieczności rekompilacji programu. Umieść pliki <code>.dll</code> w folderze <code>plugins/</code>.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {nativePlugins.map((plugin) => {
                    const isSelected =
                      formData.translation.active_provider === `plugin:${plugin.id}` ||
                      formData.translation.active_provider === plugin.id ||
                      (plugin.id === 'groq_whisper' && normalizedSpeechProvider === 'GroqWhisper') ||
                      (plugin.id === 'openai_whisper' && normalizedSpeechProvider === 'OpenAIWhisper') ||
                      (plugin.id === 'custom_whisper' && normalizedSpeechProvider === 'CustomWhisper') ||
                      (plugin.id === 'google_free_translator' && normalizedTranslationProvider === 'GoogleFree') ||
                      (plugin.id === 'deepl_translator' && normalizedTranslationProvider === 'DeepL') ||
                      (plugin.id === 'custom_llm_translator' && normalizedTranslationProvider === 'CustomLLM') ||
                      ((plugin.id === 'grok_translator' || plugin.id === 'grok_translator_plugin') && normalizedTranslationProvider === 'Grok');

                    return (
                      <div
                        key={plugin.id}
                        className={`p-3 rounded-lg border transition-colors flex flex-col justify-between gap-2 ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent)]/5'
                            : 'border-[var(--border)] bg-[var(--surface-hover)]'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-semibold text-xs text-[var(--fg)]">
                              {cleanPluginName(plugin.name)}
                            </span>
                            <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-[var(--surface)] text-[var(--accent)] border border-[var(--border)]">
                              .dll
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--fg-dim)] font-mono truncate" title={plugin.file_name}>
                            {plugin.file_name}
                          </div>
                          <div className="flex gap-1.5 mt-2">
                            {plugin.has_translator && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20">
                                Tłumacz
                              </span>
                            )}
                            {plugin.has_ocr && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-400 border border-purple-500/20">
                                OCR
                              </span>
                            )}
                            {plugin.has_speech && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                Głos / STT
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="pt-2 border-t border-[var(--border)]/60 flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
                          <span>Status: Gotowa</span>
                          {plugin.has_translator && (
                            isSelected ? (
                              <span className="text-[var(--accent)] font-medium">Aktywny</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setFormData({
                                    ...formData,
                                    translation: {
                                      ...formData.translation,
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
                                  })
                                }
                                className="text-xs text-[var(--accent)] hover:underline font-medium"
                              >
                                Ustaw aktywny
                              </button>
                            )
                          )}
                          {!plugin.has_translator && plugin.has_speech && (
                            isSelected ? (
                              <span className="text-[var(--accent)] font-medium">Aktywny</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setFormData({
                                    ...formData,
                                    speech: {
                                      ...formData.speech,
                                      active_provider: BUILTIN_SPEECH_IDS.has(plugin.id)
                                        ? (plugin.id === 'groq_whisper'
                                            ? 'GroqWhisper'
                                            : plugin.id === 'openai_whisper'
                                            ? 'OpenAIWhisper'
                                            : 'CustomWhisper')
                                        : `plugin:${plugin.id}`,
                                    },
                                  })
                                }
                                className="text-xs text-[var(--accent)] hover:underline font-medium"
                              >
                                Ustaw aktywny
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {nativePlugins.length === 0 && (
                    <div className="col-span-full py-4 text-center text-xs text-[var(--fg-dim)]">
                      Brak plików .dll w folderze plugins/.
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Card: DeepL API */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <KeyRound size={17} color="var(--accent)" />
                  <h3>DeepL Translator</h3>
                </div>
                <span className="settings-badge">Free / Pro</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">DeepL API Key:</label>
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
                  <span className="form-hint">Obsługuje zarówno konta darmowe jak i komercyjne</span>
                </div>
              </div>
            </div>

            {/* Card: Custom LLM / OpenAI */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Bot size={17} color="var(--accent)" />
                  <h3>OpenAI & Custom LLM</h3>
                </div>
                <span className="settings-badge active">Ollama / LM Studio / OpenAI</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">Adres URL punktu końcowego API:</label>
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
                  <label className="form-label">Nazwa Modelu:</label>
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

                <div className="form-group">
                  <label className="form-label">Klucz API:</label>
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

            {/* Card: Grok Web (CDP Browser Automation) */}
            <div className="settings-card full-width">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Sparkles size={17} color="var(--accent)" />
                  <h3>Grok Web — Automatyzacja Przeglądarki (Darmowy Grok przez CDP)</h3>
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
                <p className="text-xs text-[var(--fg-dim)]">
                  Umożliwia darmowe tłumaczenie całych paczek napisów oraz OCR za pośrednictwem oficjalnej strony Grok (x.ai / grok.com) 
                  bez konieczności posiadania płatnego klucza API i <strong>bez pliku chromedriver.exe</strong>. 
                  Aplikacja łączy się bezpośrednio z przeglądarką przez wbudowany protokół Chrome DevTools Protocol (CDP).
                </p>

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
                    <label className="form-label">Wybór przeglądarki:</label>
                    <select
                      value={formData.translation.grok_browser_type || 'auto'}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          translation: {
                            ...formData.translation,
                            grok_browser_type: e.target.value as any,
                          },
                        })
                      }
                      className="form-input"
                    >
                      <option value="auto">Auto-wykrywanie (Chrome / Edge / Brave)</option>
                      <option value="chrome">Google Chrome</option>
                      <option value="edge">Microsoft Edge (wbudowany w Windows)</option>
                      <option value="brave">Brave Browser</option>
                      <option value="custom">Własna ścieżka do przeglądarki</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label">Port debugowania CDP:</label>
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
                    <label className="form-label">Docelowy adres URL:</label>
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
                  <label className="form-label">Niestandardowa ścieżka do pliku .exe przeglądarki (opcjonalnie):</label>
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
                  <span className="text-[11px] text-[var(--fg-dim)] mt-1 block">
                    Pozostaw puste lub domyślne dla automatycznego wykrycia. Profil sesji (ciasteczka, logowanie) zapisuje się bezpiecznie w folderze aplikacji.
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: Subtitles Settings */}
        {activeTab === 'subtitles' && (
          <div className="settings-cards-grid">
            {/* Batch & Auto-Save Card */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Sliders size={17} color="var(--accent)" />
                  <h3>Parametry Paczek (Chunking)</h3>
                </div>
                <span className="settings-badge">Tłumaczenie napisów</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">Domyślny rozmiar paczki (liczba linii):</label>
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
                  <span className="form-hint">Zalecane: 50–100 linii dla optymalnej stabilności LLM</span>
                </div>

                <div className="form-group">
                  <label className="form-label">Interwał automatycznego zapisu (minuty):</label>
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
                  <span className="form-hint">Zapis do pliku .progress.json</span>
                </div>
              </div>
            </div>

            {/* Prompts Profile Card */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Sparkles size={17} color="var(--accent)" />
                  <h3>Profile Promptów Tłumaczeniowych</h3>
                </div>
                <span className="settings-badge active">{formData.subtitles.prompt_profile}</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <SearchableSelect
                    id="default-prompt-profile"
                    label="Domyślny profil tłumaczenia:"
                    hint="Określa ton, konwencję nazewnictwa oraz terminologię używaną przez modele AI."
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
                    <label className="form-label">Własna treść promptu systemowego:</label>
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
        )}

        {/* TAB 4: Speech-to-Text (Voice / Microphone) */}
        {activeTab === 'speech' && (
          <div className="settings-cards-grid">
            {/* Card 1: Provider & Core Audio Settings */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <Mic size={17} color="var(--accent)" />
                  <h3>Silnik Rozpoznawania Mowy (STT)</h3>
                </div>
                <span className="settings-badge active">{normalizedSpeechProvider}</span>
              </div>

              <div className="settings-card-body">
                <div className="form-group">
                  <SearchableSelect
                    id="active-speech-provider"
                    label="Aktywny dostawca transkrypcji:"
                    hint="Wybierz silnik odpowiedzialny za zamianę mowy z mikrofonu lub plików audio na tekst."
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
                  <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex flex-col gap-2.5 mb-3">
                    <div className="flex items-start gap-2">
                      <Sparkles size={15} className="mt-0.5 shrink-0 text-emerald-400" />
                      <div className="leading-relaxed flex-1">
                        <strong>Google Web Speech (Oficjalny silnik Google Chrome w tle):</strong> Dokładnie taki sam mechanizm jak w aplikacji <code>ocrTranslator3</code>. Aplikacja w tle zarządza dedykowanym procesem Google Chrome (poza ekranem), łączącym się z oficjalnymi darmowymi serwerami rozpoznawania mowy Google Speech.
                        <br />
                        <span className="text-[11px] text-emerald-200 block mt-1">
                          &bull; Działa całkowicie bezpłatnie i bez żadnych kluczy API.<br />
                          &bull; Precyzyjne rozpoznawanie mowy w czasie rzeczywistym z podglądem na żywo (język polski, angielski i inne).<br />
                          &bull; Pełna automatyczna ciągłość dyktowania — brak limitów czasowych i brak niespodziewanego wyłączania mikrofonu.
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-emerald-500/25 flex flex-col gap-1.5">
                      <label className="text-xs font-semibold text-emerald-100 flex items-center gap-1.5">
                        <Cpu size={14} className="text-emerald-400" />
                        Zarządzanie pamięcią RAM procesu Google Chrome:
                      </label>
                      <select
                        value={formData.speech.chrome_process_mode || 'close_on_stop'}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            speech: {
                              ...formData.speech,
                              chrome_process_mode: e.target.value as 'close_on_stop' | 'keep_alive' | 'timeout_30s',
                            },
                          })
                        }
                        className="sort-select w-full bg-[var(--bg-secondary)] text-[var(--fg)] border-[var(--border)]"
                      >
                        <option value="close_on_stop">
                          Zamykaj natychmiast po wyłączeniu dyktowania (Zalecane — 0 MB RAM w spoczynku)
                        </option>
                        <option value="timeout_30s">
                          Zamykaj po 30 sekundach bezczynności (Inteligentny kompromis — brak opóźnień przy częstym mówieniu)
                        </option>
                        <option value="keep_alive">
                          Utrzymuj w tle do zamknięcia aplikacji (Błyskawiczny start, ok. 60 MB RAM)
                        </option>
                      </select>

                      <div className="text-[11px] text-emerald-200/90 leading-relaxed mt-0.5">
                        {formData.speech.chrome_process_mode === 'close_on_stop' && (
                          <span>
                            Proces Chrome w tle jest natychmiast zamykany po kliknięciu stopu. Całkowicie zwalnia pamięć RAM. Przy kolejnym naciśnięciu mikrofonu Chrome startuje w tle w ułamku sekundy (~300ms).
                          </span>
                        )}
                        {formData.speech.chrome_process_mode === 'timeout_30s' && (
                          <span>
                            Gdy dyktujesz zdanie po zdaniu, proces Chrome pozostaje otwarty bez opóźnień. Jeśli nie powiesz nic przez 30 sekund, proces automatycznie się zamknie i zwolni pamięć RAM.
                          </span>
                        )}
                        {formData.speech.chrome_process_mode === 'keep_alive' && (
                          <span>
                            Proces Chrome oczekuje w uśpieniu w tle do momentu wyłączenia aplikacji, gwarantując zerowy czas oczekiwania na start dyktowania.
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-[11px] text-emerald-300 font-medium pt-1">
                        <ShieldCheck size={14} className="text-emerald-400 shrink-0" />
                        <span>
                          <strong>Pełne bezpieczeństwo:</strong> Aplikacja zamyka wyłącznie swój własny dedykowany proces (po numerze PID). Twoje prywatne okna i karty przeglądarki Google Chrome nigdy nie zostaną naruszone ani zamknięte!
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {normalizedSpeechProvider === 'EdgeSpeech' && (
                  <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs flex items-start gap-2 mb-3">
                    <Cpu size={15} className="mt-0.5 shrink-0 text-blue-400" />
                    <div className="leading-relaxed">
                      <strong>Microsoft Edge On-Device Speech:</strong> Rozpoznawanie mowy oparte o wbudowany w Edge silnik i pakiet językowy pobierany na dysk. Działa lokalnie (offline) bez kluczy API i bez opóźnień sieciowych.
                    </div>
                  </div>
                )}

                {normalizedSpeechProvider === 'WebSpeech' && (
                  <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-start gap-2 mb-3">
                    <AlertCircle size={15} className="mt-0.5 shrink-0 text-amber-400" />
                    <div className="leading-relaxed flex-1">
                      <strong>Standardowy tryb Web Speech API:</strong> W aplikacji desktopowej WebView2 (silnik Edge) standardowe Web Speech API nie łączy się z chmurą Google (brak kluczy Google) i próbuje korzystać z lokalnego pakietu mowy Windows. Ponieważ system Windows domyślnie nie posiada pakietu mowy dla języka polskiego, a tryb <code>auto</code> nie jest obsługiwany przez specyfikację Web Speech, występuje błąd <em>language-not-supported</em>.
                      <br />
                      <div className="mt-2 flex items-center justify-between flex-wrap gap-2 pt-1 border-t border-amber-500/20">
                        <span><strong>Rozwiązanie:</strong> Wybierz działający silnik dla języka polskiego:</span>
                        <div className="flex items-center gap-2 flex-wrap">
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
                                message: 'Dostawca zmieniony na Google Web Speech (Chrome w tle). Kliknij "Przetestuj transkrypcję (ChromeWebSpeech)".',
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
                                message: 'Dostawca transkrypcji został zmieniony. Kliknij "Przetestuj transkrypcję (GroqWhisper)" poniżej.',
                              });
                            }}
                            className="bg-amber-500/25 hover:bg-amber-500/40 text-amber-200 border border-amber-500/40 px-2.5 py-1 rounded text-xs font-semibold cursor-pointer transition"
                          >
                            Przełącz na Groq Whisper &rarr;
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="form-group">
                  <LanguageSelect
                    label="Język mowy (Speech Language):"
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
                        Lokalny model Microsoft Edge wspiera obecnie tylko 6 języków: <strong>en-US (angielski), de-DE (niemiecki), es-ES (hiszpański), it-IT (włoski), pt-PT (portugalski) i ko-KR (koreański)</strong>.
                        Język polski (<code>pl</code>) ani tryb <code>auto</code> nie są jeszcze udostępnione w modelach offline Microsoftu.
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
                    <label className="form-label mb-0">Domyślny mikrofon wejściowy:</label>
                    <button
                      type="button"
                      onClick={refreshAudioDevices}
                      disabled={isLoadingDevices}
                      className="btn-action flex items-center gap-1 text-[11px] py-0.5 px-2 text-[var(--accent)] hover:bg-[var(--accent-dim)] rounded transition cursor-pointer"
                      title="Odśwież listę dostępnych urządzeń audio"
                    >
                      <RefreshCw size={11} className={isLoadingDevices ? 'animate-spin' : ''} />
                      <span>{isLoadingDevices ? 'Wykrywanie...' : 'Odśwież'}</span>
                    </button>
                  </div>
                  <select
                    value={formData.speech.microphone_device_id || 'default'}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        speech: {
                          ...formData.speech,
                          microphone_device_id: e.target.value,
                        },
                      })
                    }
                    className="sort-select w-full"
                  >
                    <option value="default">Domyślny mikrofon systemowy (Windows Default)</option>
                    {audioDevices.map((device, idx) => (
                      <option key={device.deviceId || idx} value={device.deviceId}>
                        {device.label || `Mikrofon #${idx + 1}`}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-[var(--fg-dim)]">
                    Wybierz fizyczny mikrofon, z którego rejestrowany będzie dźwięk dla modeli Whisper STT.
                  </span>
                </div>

                {/* Panel diagnostyczny: Test mikrofonu i silnika STT */}
                <div className="p-3 rounded-lg border border-[var(--border)] bg-[rgba(0,0,0,0.22)] flex flex-col gap-2.5 my-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--fg-heading)] flex items-center gap-1.5">
                      <Volume2 size={13} color="var(--accent)" />
                      Diagnostyka mikrofonu i silnika STT
                    </span>
                    <span className="text-[11px] text-[var(--fg-dim)]">
                      Wybrane wejście:{' '}
                      <strong className="text-[var(--accent)] font-medium">
                        {audioDevices.find((d) => d.deviceId === formData.speech.microphone_device_id)?.label ||
                          'Domyślny mikrofon systemowy'}
                      </strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={handleToggleMicTest}
                      className={`btn-action flex items-center gap-1.5 text-xs py-1.5 px-3 rounded-md transition cursor-pointer ${
                        isTestingMic
                          ? 'bg-amber-600/25 text-amber-400 border border-amber-500/40'
                          : 'bg-[var(--bg-tertiary)] hover:bg-[var(--bg-card)] text-[var(--fg)] border border-[var(--border)]'
                      }`}
                    >
                      <Activity size={13} className={isTestingMic ? 'animate-pulse text-amber-400' : ''} />
                      <span>{isTestingMic ? 'Zatrzymaj test mikrofonu' : 'Testuj sygnał mikrofonu (VU-Meter)'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleSttTest}
                      className={`btn-action flex items-center gap-1.5 text-xs py-1.5 px-3 rounded-md transition cursor-pointer ${
                        isTestingStt
                          ? 'bg-red-600 hover:bg-red-700 text-white font-semibold animate-pulse'
                          : 'btn-primary'
                      }`}
                    >
                      {isTestingStt ? <MicOff size={13} /> : <Mic size={13} />}
                      <span>
                        {isTestingStt
                          ? `Nagrywanie testowe... Kliknij, aby transkrybować (${sttTestSeconds}s)`
                          : `Przetestuj transkrypcję (${normalizedSpeechProvider})`}
                      </span>
                    </button>
                  </div>

                  {/* VU-Meter live indicator */}
                  {isTestingMic && (
                    <div className="flex flex-col gap-1 p-2 rounded bg-[var(--bg-card)] border border-[var(--border)]">
                      <div className="flex justify-between items-center text-[11px]">
                        <span className="text-[var(--fg-dim)]">Wskaźnik natężenia głosu:</span>
                        <span className={`font-mono font-bold ${micVolume > 4 ? 'text-emerald-400' : 'text-[var(--fg-dim)]'}`}>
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
                      <Sparkles size={13} color="var(--accent)" /> Automatyczne tłumaczenie podyktowanego tekstu:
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
                  <span className="text-[11px] text-[var(--fg-dim)] block mt-1">
                    Po zakończeniu nagrania mowa zostanie od razu przetłumaczona na wybrany język docelowy.
                  </span>
                </div>

                <div className="pt-3 border-t border-[var(--border)]">
                  <label className="switch-control justify-between">
                    <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                      <Volume2 size={13} color="var(--accent)" /> Inteligentne VAD (odcinanie ciszy i szumów):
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
                  <span className="text-[11px] text-[var(--fg-dim)] block mt-1">
                    Wykrywa początek i koniec rzeczywistej mowy. Odrzuca martwą ciszę przed i po wypowiedzi, eliminując halucynacje Whisper i przyspieszając transkrypcję.
                  </span>

                  {(formData.speech.vad_enabled ?? true) && (
                    <div className="mt-2.5 pl-2.5 border-l-2 border-[var(--accent)]/50 flex flex-col gap-1.5 py-1 bg-[var(--control-bg)]/60 rounded-r">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-[var(--fg)] font-medium">Czułość progu detekcji (VAD Threshold):</span>
                        <span className="text-[var(--accent)] font-mono text-[11px] font-semibold">
                          {(formData.speech.vad_threshold ?? 0.015).toFixed(3)}{' '}
                          <span className="text-[var(--fg-dim)] font-normal">
                            ({(formData.speech.vad_threshold ?? 0.015) <= 0.01
                              ? 'Wysoka czułość - cichy głos'
                              : (formData.speech.vad_threshold ?? 0.015) >= 0.025
                              ? 'Niska czułość - głośne otoczenie'
                              : 'Zrównoważona / optymalna'})
                          </span>
                        </span>
                      </div>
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
                      <div className="flex justify-between text-[10px] text-[var(--fg-dim)]">
                        <span>Cichy mikrofon (0.005)</span>
                        <span>Domyślna (0.015)</span>
                        <span>Szum tła (0.040)</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-[var(--border)]">
                  <label className="switch-control justify-between">
                    <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                      <Keyboard size={13} color="var(--accent)" /> Domyślne wklejanie pod kursor (Auto-paste):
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
                  <span className="text-[11px] text-[var(--fg-dim)] block mt-1">
                    Po zakończeniu dyktowania automatycznie wkleja tekst do aktywnego okna (Word, Discord, edytor tekstu, przeglądarka itp.).
                  </span>
                </div>
              </div>
            </div>

            {/* Card 2: Credentials & Endpoints */}
            <div className="settings-card">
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
                      <label className="form-label">Groq API Key:</label>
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
                    <span className="text-[11px] text-[var(--fg-dim)]">
                      Groq oferuje bezpłatną, ultra-szybką transkrypcję modelem <code>whisper-large-v3-turbo</code>.
                    </span>
                  </div>
                )}

                {normalizedSpeechProvider === 'OpenAIWhisper' && (
                  <div className="form-group">
                    <label className="form-label">OpenAI API Key:</label>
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
                    <span className="text-[11px] text-[var(--fg-dim)]">
                      Jeśli pozostawisz to pole puste, aplikacja automatycznie użyje klucza z zakładki Dostawcy Tłumaczeń.
                    </span>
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
                      <label className="form-label">Custom Whisper Endpoint URL:</label>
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
                    <div className="p-3 bg-blue-500/10 border border-blue-500/30 rounded-lg text-xs leading-relaxed text-blue-200">
                      <div className="flex items-center gap-2 mb-1.5 font-semibold text-blue-100">
                        <Cpu size={15} className="text-blue-400" />
                        <span>Microsoft Edge Speech Recognition (On-Device Model)</span>
                      </div>
                      Używa oficjalnego lokalnego modelu mowy Microsoft Edge wbudowanego w silnik WebView2.
                      Dźwięk jest przetwarzany w 100% lokalnie na Twoim komputerze bez opłat, limitów tokenów i bez wysyłania danych do chmury (zgodnie ze standardem W3C Web Speech On-Device).
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="form-group">
                        <label className="form-label">Tryb jakości / zastosowanie:</label>
                        <select
                          value={formData.speech.edge_quality || 'dictation'}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              speech: {
                                ...formData.speech,
                                edge_quality: e.target.value as 'dictation' | 'command',
                              },
                            })
                          }
                          className="sort-select w-full"
                        >
                          <option value="dictation">Dyktowanie ciągłe (dictation) - zdania, napisy, mowa</option>
                          <option value="command">Krótkie polecenia (command) - komendy głosowe</option>
                        </select>
                        <span className="form-hint">
                          Określa docelową złożoność akustyczną przekazywaną do silnika mowy Edge.
                        </span>
                      </div>

                      <div className="form-group">
                        <label className="form-label">Wymuszenie trybu lokalnego:</label>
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
                        <span className="form-hint">
                          Blokuje wysyłanie audio do chmury — sesja działa wyłącznie na lokalnym modelu.
                        </span>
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

                <div className="p-3 bg-[var(--control-bg)]/60 rounded border border-[var(--border)] text-xs text-[var(--fg-dim)] mt-1">
                  <span className="font-semibold text-[var(--fg)] block mb-1">Architektura bez Selenium:</span>
                  Dźwięk jest pobierany bezpośrednio z Twojego mikrofonu przez Web Audio API w 16kHz mono WAV i wysyłany asynchronicznie przez backend Rust. Brak ukrytych procesów Chrome i znikome zużycie RAM.
                </div>
              </div>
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
                    hint={t('settings.languageDesc')}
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
                  <label className="form-label">{t('settings.themeLabel')}:</label>
                  <select
                    value={formData.ui.theme}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        ui: { ...formData.ui, theme: e.target.value as 'dark' | 'light' | 'system' },
                      })
                    }
                    className="sort-select w-full"
                  >
                    <option value="dark">{t('settings.themeDark')}</option>
                    <option value="light">{t('settings.themeLight')}</option>
                    <option value="system">{t('settings.themeSystem')}</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">{t('settings.scalingLabel')}:</label>
                  <select
                    value={formData.ui.scaling}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormData({
                        ...formData,
                        ui: { ...formData.ui, scaling: val },
                      });
                      const parsed = parseFloat(val);
                      if (!isNaN(parsed) && parsed >= 50 && parsed <= 250) {
                        document.documentElement.style.zoom = `${parsed / 100}`;
                      }
                    }}
                    className="sort-select w-full"
                  >
                    <option value="80%">80%</option>
                    <option value="85%">85%</option>
                    <option value="90%">90%</option>
                    <option value="95%">95%</option>
                    <option value="100%">100% (Domyślne)</option>
                    <option value="105%">105%</option>
                    <option value="110%">110%</option>
                    <option value="115%">115%</option>
                    <option value="120%">120%</option>
                    <option value="125%">125%</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="settings-card">
              <div className="settings-card-header">
                <div className="settings-card-title">
                  <KeyRound size={17} color="var(--accent)" />
                  <h3>Globalny Skrót Klawiszowy</h3>
                </div>
                <span className="settings-badge active">Windows Hook</span>
              </div>
              <div className="settings-card-body">
                <div className="form-group">
                  <label className="form-label">Skrót natychmiastowego OCR:</label>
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
                  <span className="form-hint">
                    Kombinacja klawiszy wywołująca OCR z dowolnego programu (domyślnie Control+Alt+Q; unikaj kolidujących znaków AltGr).
                  </span>
                </div>

                <div className="form-group mt-3 pt-3 border-t border-[var(--border)]">
                  <label className="form-label">Skrót szybkiego tłumaczenia zaznaczenia (Pop-up Selection):</label>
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
                  <span className="form-hint">
                    Zaznacz tekst myszą w dowolnej aplikacji i naciśnij ten skrót – przy kursorze natychmiast wyskoczy pływający pop-up z tłumaczeniem (domyślnie Control+Alt+T; nie koliduje z polskim AltGr+S / literą „ś”).
                  </span>
                </div>

                <div className="form-group mt-3 pt-3 border-t border-[var(--border)]">
                  <label className="form-label">Skrót tłumaczenia i zastąpienia zaznaczenia (Translate & Replace Selection):</label>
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
                  <span className="form-hint">
                    Zaznacz napisany tekst (np. w mailu, komentarzu, Wordzie lub formularzu) i wciśnij skrót – tekst zostanie w ułamku sekundy przetłumaczony i zastąpiony w tym samym miejscu (workflow jak w DeepL Desktop).
                  </span>
                </div>

                <div className="form-group mt-3 pt-3 border-t border-[var(--border)]">
                  <label className="form-label">Skrót dyktowania głosem (Dictate & Paste to active window):</label>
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
                  <span className="form-hint">
                    Naciśnij w dowolnym programie (Word, komunikator, przeglądarka), powiedz tekst i naciśnij ponownie – rozpoznane słowa zostaną natychmiast wklejone w miejscu kursora (workflow jak w Handy).
                  </span>
                </div>

                <div className="form-group mt-3 pt-3 border-t border-[var(--border)]">
                  <label className="switch-control justify-between">
                    <span className="text-xs font-medium text-[var(--fg)] flex items-center gap-1.5">
                      <Volume2 size={13} color="var(--accent)" /> Dźwięki powiadomień (Audio Cues & Sound Feedback):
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
                  <span className="form-hint">
                    Subtelne dźwięki Web Audio: klik migawki aparatu przy OCR, łagodny chime przy ukończeniu tłumaczenia/transkrypcji oraz sygnalizatory startu i zatrzymania dyktowania.
                  </span>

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
                </div>
                <span className="settings-badge">System</span>
              </div>
              <div className="settings-card-body">
                <p className="text-xs text-[var(--fg-dim)] leading-relaxed">
                  Przeglądaj historię operacji, błędy API silników OCR i tłumaczy, logi backendu Rust oraz kopiuj raporty jednym kliknięciem.
                </p>
                <div className="flex items-center gap-2 pt-2">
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
    </div>
  );
};
