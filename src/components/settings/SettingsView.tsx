import { useCallback, useEffect, useState, useRef, useMemo } from 'react';
import {
  Save,
  Camera,
  Languages,
  Subtitles,
  Check,
  RotateCcw,
  Sparkles,
  Bot,
  KeyRound,
  Mic,
  RefreshCw,
  Activity,
  Volume2,
  Cpu,
  Keyboard,
  Plus,
  Trash2,
  ScrollText,
  FolderOpen,
  Sun,
  Search,
  Play,
  Square,
  Settings,
  Copy,
  ChevronRight,
  Puzzle,
  ArrowLeft,
} from 'lucide-react';
import type { AppSettings, GrokWebStatus, NativePluginInfo, RegexRule, TextCleanSettings } from '../../types';
import { api } from '../../api/tauri';
import { usePluginReloader } from '../../hooks/usePluginReloader';
import { listen } from '@tauri-apps/api/event';
import {
  getAudioInputDevices,
  type AudioInputDevice,
  AudioRecorder,
  isWebSpeechSupported,
  startWebSpeechRecognition,
  checkEdgeModelStatus,
  installEdgeSpeechModel,
  type EdgeModelStatus,
  isEdgeLanguageSupported,
} from '../../utils/audioRecorder';
import { LanguageSelect } from '../common/LanguageSelect';
import { SearchableSelect } from '../common/SearchableSelect';
import { EngineIcon } from '../common/EngineIcons';
import {
  buildTranslationSelectGroups,
  cleanPluginName,
  areOcrIdsEquivalent,
  BUILTIN_TRANSLATOR_IDS,
} from '../../utils/engineCategories';
import { useTranslation, changeLanguage, SUPPORTED_LOCALES, normalizeLocale } from '../../i18n';
import { getLocaleFlagIcon } from '../FlagIcons';
import { soundEffects } from '../../utils/soundEffects';
import { HelpTip } from '../common/HelpTip';
import { LanguagePresetsModal } from '../ocr/LanguagePresetsModal';
import { loadLanguagePresets, type LanguagePreset } from '../../utils/languages';
import { setSettingField } from '../../utils/settings';

export type SettingsTabId =
  | 'general'
  | 'appearance'
  | 'hotkeys'
  | 'ocr'
  | 'translation'
  | 'subtitles'
  | 'speech'
  | 'plugins'
  | 'diagnostics';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onOpenLogViewer?: () => void;
}

const BUILTIN_SPEECH_IDS = new Set([
  'groq_whisper',
  'openai_whisper',
  'custom_whisper',
]);

/* ==========================================================================
   ChatGPT-Style Setting Row & Section Components
   ========================================================================== */

interface SettingRowProps {
  label: React.ReactNode;
  description?: React.ReactNode;
  control: React.ReactNode;
  badge?: React.ReactNode;
  tooltipText?: string;
}

const SettingRow = ({
  label,
  description,
  control,
  badge,
  tooltipText,
}: SettingRowProps) => (
  <div className="chatgpt-setting-row">
    <div className="flex-1 min-w-0 pr-4">
      <div className="text-[13.5px] font-medium text-[var(--fg-heading)] flex items-center gap-2">
        <span>{label}</span>
        {badge}
        {tooltipText && <HelpTip text={tooltipText} side="bottom" align="left" />}
      </div>
      {description && (
        <div className="text-xs text-[var(--fg-dim)] mt-0.5 leading-relaxed">
          {description}
        </div>
      )}
    </div>
    <div className="shrink-0 flex items-center gap-2">
      {control}
    </div>
  </div>
);

interface SettingSectionProps {
  title: string;
  description?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  noCard?: boolean;
}

const SettingSection = ({
  title,
  description,
  children,
  action,
  noCard = false,
}: SettingSectionProps) => (
  <div className="space-y-2 pt-1">
    <div className="flex items-center justify-between px-0.5">
      <h3 className="text-xs font-semibold text-[var(--fg-dim)] uppercase tracking-wider">
        {title}
      </h3>
      {action}
    </div>
    {description && (
      <p className="text-xs text-[var(--fg-dim)] mb-1 px-0.5 leading-relaxed">
        {description}
      </p>
    )}
    {noCard ? (
      children
    ) : (
      <div className="chatgpt-card">
        {children}
      </div>
    )}
  </div>
);

/* ==========================================================================
   Main SettingsView Component
   ========================================================================== */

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
  const [activeTab, setActiveTab] = useState<SettingsTabId>('appearance');
  const [searchQuery, setSearchQuery] = useState('');
  const [savedSuccess, setSavedSuccess] = useState(false);

  type ThemePresetId = 'visiglot' | 'chatgpt' | 'oled' | 'paper';

  const [currentPreset, setCurrentPreset] = useState<ThemePresetId>(() => {
    return (localStorage.getItem('ocr_theme_preset') as ThemePresetId) || 'visiglot';
  });
  const [currentAccent, setCurrentAccent] = useState<string>(() => {
    return localStorage.getItem('ocr_accent') || '#d97757';
  });
  const [currentBg, setCurrentBg] = useState<string>(() => {
    return localStorage.getItem('ocr_bg') || '#191918';
  });
  const [currentFg, setCurrentFg] = useState<string>(() => {
    return localStorage.getItem('ocr_fg') || '#faf9f5';
  });
  const [isAdvancedAppearanceOpen, setIsAdvancedAppearanceOpen] = useState(false);

  type PluginCategoryFilter = 'all' | 'native' | 'dynamic' | 'ocr' | 'translator' | 'speech';
  const [pluginCategoryFilter, setPluginCategoryFilter] = useState<PluginCategoryFilter>('all');
  const [pluginSearchQuery, setPluginSearchQuery] = useState('');
  const [selectedPluginKey, setSelectedPluginKey] = useState<string | null>(null);
  const [copiedPluginId, setCopiedPluginId] = useState(false);

  useEffect(() => {
    const savedAccent = localStorage.getItem('ocr_accent');
    const savedBg = localStorage.getItem('ocr_bg');
    const savedFg = localStorage.getItem('ocr_fg');
    if (savedAccent) {
      document.documentElement.style.setProperty('--accent', savedAccent);
      document.documentElement.style.setProperty('--accent-hover', savedAccent);
    }
    if (savedBg) {
      document.documentElement.style.setProperty('--bg', savedBg);
    }
    if (savedFg) {
      document.documentElement.style.setProperty('--fg-heading', savedFg);
    }
  }, []);

  const handleModeSelect = useCallback((mode: 'system' | 'light' | 'dark') => {
    setFormData((prev) => setSettingField(prev, 'ui', 'theme', mode));
    if (mode === 'light' || mode === 'dark') {
      document.documentElement.setAttribute('data-theme', mode);
      document.body.setAttribute('data-theme', mode);
    } else {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const eff = prefersDark ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', eff);
      document.body.setAttribute('data-theme', eff);
    }
  }, []);

  const handleAccentChange = (accent: string) => {
    setCurrentAccent(accent);
    localStorage.setItem('ocr_accent', accent);
    document.documentElement.style.setProperty('--accent', accent);
    document.documentElement.style.setProperty('--accent-hover', accent);
  };

  const handleBgChange = (bg: string) => {
    setCurrentBg(bg);
    localStorage.setItem('ocr_bg', bg);
    document.documentElement.style.setProperty('--bg', bg);
  };

  const handleFgChange = (fg: string) => {
    setCurrentFg(fg);
    localStorage.setItem('ocr_fg', fg);
    document.documentElement.style.setProperty('--fg-heading', fg);
  };

  const handlePresetChange = (preset: ThemePresetId) => {
    setCurrentPreset(preset);
    localStorage.setItem('ocr_theme_preset', preset);
    if (preset === 'visiglot') {
      handleModeSelect('dark');
      handleAccentChange('#d97757');
      handleBgChange('#191918');
      handleFgChange('#faf9f5');
    } else if (preset === 'chatgpt') {
      handleModeSelect('dark');
      handleAccentChange('#3b82f6');
      handleBgChange('#181818');
      handleFgChange('#ffffff');
    } else if (preset === 'oled') {
      handleModeSelect('dark');
      handleAccentChange('#d97757');
      handleBgChange('#000000');
      handleFgChange('#ffffff');
    } else if (preset === 'paper') {
      handleModeSelect('light');
      handleAccentChange('#c96442');
      handleBgChange('#faf9f5');
      handleFgChange('#1f1e1b');
    }
  };

  const handleCopyThemeConfig = async () => {
    try {
      const config = JSON.stringify(
        {
          preset: currentPreset,
          theme: formData.ui.theme,
          accent: currentAccent,
          bg: currentBg,
          fg: currentFg,
          scaling: formData.ui.scaling || '100%',
        },
        null,
        2
      );
      await navigator.clipboard.writeText(config);
      alert('Skopiowano styl wyglądu do schowka!');
    } catch {
      // fallback
    }
  };

  const updateSetting = useCallback(
    <S extends keyof AppSettings, K extends keyof AppSettings[S]>(
      section: S,
      key: K,
      value: AppSettings[S][K]
    ) => {
      setFormData((prev) => setSettingField(prev, section, key, value));
    },
    []
  );

  const updateSection = useCallback(
    <S extends keyof AppSettings>(section: S, patch: Partial<AppSettings[S]>) => {
      setFormData((prev) => ({
        ...prev,
        [section]: {
          ...prev[section],
          ...patch,
        },
      }));
    },
    []
  );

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

  const {
    plugins: dynamicTranslators,
    isReloading: isReloadingPlugins,
    reloadMsg: pluginReloadMsg,
    handleReload: handleReloadPlugins,
  } = usePluginReloader({
    load: api.getDynamicTranslators,
    reload: api.reloadDynamicTranslators,
    formatSuccessMessage: (count) => `Przeładowano (${count} wtyczek)`,
  });

  const {
    plugins: dynamicOcrEngines,
    isReloading: isReloadingOcr,
    reloadMsg: ocrReloadMsg,
    handleReload: handleReloadOcr,
    togglePlugin: toggleOcrEngine,
  } = usePluginReloader({
    load: api.getDynamicOcrEngines,
    reload: api.reloadDynamicOcrEngines,
    formatSuccessMessage: (count) => `Przeładowano (${count} wtyczek OCR)`,
  });

  const handleToggleOcrEngine = useCallback((id: string, currentEnabled: boolean) => {
    toggleOcrEngine(id, currentEnabled, api.toggleDynamicOcrEngine, 'Błąd zmiany stanu wtyczki OCR');
  }, [toggleOcrEngine]);

  const {
    plugins: nativePlugins,
    isReloading: isReloadingNative,
    reloadMsg: nativeReloadMsg,
    handleReload: handleReloadNativePlugins,
  } = usePluginReloader({
    load: api.getNativePlugins,
    reload: api.reloadNativePlugins,
    formatSuccessMessage: (count) => `Przeładowano (${count} wtyczek natywnych)`,
  });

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
        setEdgeModelFeedback(`Język '${langToCheck}' nie jest wspierany przez Microsoft Edge On-Device.`);
        return;
      }
      const status = await checkEdgeModelStatus(
        langToCheck,
        formData.speech.edge_quality || 'dictation'
      );
      setEdgeModelStatus(status);
      if (status === 'available') {
        setEdgeModelFeedback(`Model lokalny dla '${langToCheck}' jest zainstalowany i gotowy do użycia.`);
      } else if (status === 'downloadable') {
        setEdgeModelFeedback(`Model dla '${langToCheck}' jest dostępny do pobrania.`);
      } else {
        setEdgeModelFeedback(`Model lokalny dla '${langToCheck}' jest niedostępny.`);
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
    setEdgeModelFeedback(`Trwa instalacja pakietu dla '${langToInstall}'...`);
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
      setEdgeModelFeedback(`Błąd instalacji: ${e}`);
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

  useEffect(() => {
    const fetchDevices = async () => {
      setIsLoadingDevices(true);
      try {
        const devices = await getAudioInputDevices();
        setAudioDevices(devices);
      } catch (e) {
        console.error('Błąd pobierania urządzeń audio:', e);
      } finally {
        setIsLoadingDevices(false);
      }
    };
    fetchDevices();
  }, []);

  const stopMicTest = useCallback(() => {
    if (micTestTimeoutRef.current) {
      window.clearTimeout(micTestTimeoutRef.current);
      micTestTimeoutRef.current = null;
    }
    if (micTesterRef.current) {
      micTesterRef.current.cancel();
      micTesterRef.current = null;
    }
    setIsTestingMic(false);
    setMicVolume(0);
  }, []);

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
      const { base64 } = await recorder.stop();
      const lang = formData.speech.language || 'auto';
      const provider = normalizedSpeechProvider;

      const transcript = await api.transcribeAudio(base64, 'wav', lang, provider);
      const trimmed = transcript.trim();

      if (!trimmed) {
        setSttFeedback({
          type: 'error',
          title: 'Brak wykrytego tekstu',
          message: 'Silnik STT nie wykrył mowy w nagranym fragmencie audio.',
        });
      } else {
        setSttFeedback({
          type: 'success',
          title: `Rozpoznano mowę (${normalizedSpeechProvider})`,
          message: `"${trimmed}"`,
        });
      }
    } catch (err) {
      setSttFeedback({
        type: 'error',
        title: `Błąd transkrypcji (${normalizedSpeechProvider})`,
        message: String(err),
      });
    }
  }, [normalizedSpeechProvider, formData.speech.language]);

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
      message: 'Mów teraz do mikrofonu. Po zakończeniu kliknij przycisk ponownie, aby zatrzymać i transkrybować.',
    });

    setIsTestingStt(true);
    setSttTestSeconds(0);

    if (sttTimerRef.current) clearInterval(sttTimerRef.current);
    sttTimerRef.current = window.setInterval(() => {
      setSttTestSeconds((prev) => prev + 1);
    }, 1000);

    if (provider === 'ChromeWebSpeech' || provider === 'ChromeSpeech') {
      const lang = formData.speech.language || 'pl-PL';
      try {
        const unlisten = await listen<{ type: string; text?: string; error?: string }>(
          'chrome-speech-event',
          (event) => {
            const payload = event.payload;
            if (payload.type === 'final' && payload.text) {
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
          message: `Lokalny silnik Edge WebView2 nie obsługuje języka "${formData.speech.language || 'auto'}".`,
        });
        return;
      }

      const stop = startWebSpeechRecognition(
        formData.speech.language || 'pl-PL',
        (interim: string) => {
          setSttFeedback({
            type: 'info',
            title: isEdge ? 'Rozpoznawanie lokalne Edge (On-Device)...' : 'Rozpoznawanie na żywo (Web Speech)...',
            message: interim,
          });
        },
        (final: string) => {
          setIsTestingStt(false);
          if (sttTimerRef.current) clearInterval(sttTimerRef.current);
          setSttFeedback({
            type: 'success',
            title: isEdge ? 'Microsoft Edge rozpoznał mowę!' : 'Web Speech API rozpoznało mowę!',
            message: `Rozpoznany tekst: "${final}"`,
          });
        },
        (err: string) => {
          setIsTestingStt(false);
          if (sttTimerRef.current) clearInterval(sttTimerRef.current);
          setSttFeedback({
            type: 'error',
            title: 'Błąd rozpoznawania mowy',
            message: err,
          });
        }
      );
      sttWebSpeechStopRef.current = stop;
      return;
    }

    // Default to AudioRecorder for Whisper/DLL models
    try {
      const recorder = new AudioRecorder();
      sttRecorderRef.current = recorder;
      await recorder.start(undefined, formData.speech.microphone_device_id);
    } catch (err) {
      setIsTestingStt(false);
      if (sttTimerRef.current) clearInterval(sttTimerRef.current);
      setSttFeedback({
        type: 'error',
        title: 'Nie udało się otworzyć mikrofonu',
        message: String(err),
      });
    }
  };

  const stopSttTest = useCallback(() => {
    if (sttTimerRef.current) {
      clearInterval(sttTimerRef.current);
      sttTimerRef.current = null;
    }
    if (sttRecorderRef.current) {
      sttRecorderRef.current.cancel();
      sttRecorderRef.current = null;
    }
    if (sttWebSpeechStopRef.current) {
      sttWebSpeechStopRef.current();
      sttWebSpeechStopRef.current = null;
    }
    if (chromeSpeechUnlistenRef.current) {
      chromeSpeechUnlistenRef.current();
      chromeSpeechUnlistenRef.current = null;
      api.stopChromeSpeech().catch(() => {});
    }
    setIsTestingStt(false);
    setSttTestSeconds(0);
  }, []);

  useEffect(() => {
    return () => {
      stopMicTest();
      stopSttTest();
    };
  }, [stopMicTest, stopSttTest]);

  const handleSelectTranslatorPlugin = (plugin: NativePluginInfo) => {
    const isBuiltin = BUILTIN_TRANSLATOR_IDS.has(plugin.id);
    const provider = isBuiltin ? plugin.id : `plugin:${plugin.id}`;
    updateSetting('translation', 'active_provider', provider);
  };

  const handleSelectOcrPlugin = (plugin: NativePluginInfo) => {
    updateSetting('ocr', 'active_engine', plugin.id);
  };

  const handleSelectSpeechPlugin = (plugin: NativePluginInfo) => {
    const isBuiltin = BUILTIN_SPEECH_IDS.has(plugin.id);
    const provider = isBuiltin ? plugin.id : `plugin:${plugin.id}`;
    updateSetting('speech', 'active_provider', provider as AppSettings['speech']['active_provider']);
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
    return areOcrIdsEquivalent(active, plugin.id);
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

  const getPluginDeveloper = (id: string, author?: string): string => {
    if (author) return author;
    const norm = id.toLowerCase();
    if (norm.includes('google')) return 'Google LLC';
    if (norm.includes('windows')) return 'Microsoft Corporation';
    if (norm.includes('deepl')) return 'DeepL SE';
    if (norm.includes('grok') || norm.includes('xai')) return 'xAI Corporation';
    if (norm.includes('openai') || norm.includes('chatgpt')) return 'OpenAI Inc.';
    if (norm.includes('groq')) return 'Groq Inc.';
    if (norm.includes('whisper')) return 'OpenAI Whisper Community';
    if (norm.includes('baidu')) return 'Baidu Inc.';
    if (norm.includes('bing') || norm.includes('edge')) return 'Microsoft Corporation';
    if (norm.includes('yandex')) return 'Yandex N.V.';
    if (norm.includes('papago')) return 'NAVER Corp.';
    if (norm.includes('reverso')) return 'Reverso-Softissimo';
    if (norm.includes('gemini')) return 'Google DeepMind';
    if (norm.includes('duckduckgo')) return 'DuckDuckGo Inc.';
    if (norm.includes('alibaba')) return 'Alibaba Group';
    if (norm.includes('cambridge')) return 'Cambridge University Press';
    if (norm.includes('youdao')) return 'NetEase Inc.';
    if (norm.includes('tesseract')) return 'Tesseract Open Source';
    if (norm.includes('rapid')) return 'RapidAI / ONNX Runtime';
    if (norm.includes('capture2text')) return 'Capture2Text Team';
    if (norm.includes('ocr_space')) return 'OCR.Space Software';
    if (norm.includes('linguee')) return 'DeepL SE';
    if (norm.includes('pons')) return 'PONS GmbH';
    if (norm.includes('modernmt') || norm.includes('mymemory')) return 'Translated SE';
    if (norm.includes('transmart')) return 'Tencent Holdings Ltd.';
    if (norm.includes('volcengine')) return 'ByteDance Ltd.';
    if (norm.includes('caiyun')) return 'ColorfulClouds Tech';
    if (norm.includes('systran')) return 'Systran S.A.';
    if (norm.includes('sogou')) return 'Sogou / Tencent';
    if (norm.includes('libretranslate')) return 'LibreTranslate Community';
    return 'Visiglot Plugin Team';
  };

  const getPluginMethods = (type: 'native' | 'dynamic', category: 'ocr' | 'translator' | 'speech', id: string): string => {
    if (category === 'ocr') {
      if (id === 'windows_ocr') return 'In-Place HUD Zero-Copy (0 ms), Bitmap direct scan, Windows Media OCR';
      if (id.includes('google')) return 'Google Cloud Vision REST API, Detekcja akapitów i orientacji tekstu';
      if (id.includes('tesseract')) return 'Lokalny proces CLI, Wykrywanie ponad 100 języków, LSTM Engine';
      if (id.includes('rapid')) return 'Lokalny model ONNX Runtime, Detekcja kąta obrotu, Wysoka prędkość CPU';
      if (id.includes('baidu')) return 'Baidu AIP Chmura, Azjatyckie znaki CJK, Precyzyjne rozpoznawanie';
      if (id.includes('capture2text')) return 'Lokalny CLI, Wycinanie fragmentów gier i komiksów';
      return 'Lokalna analiza obrazu, OCR bounding boxes, Formatowanie linii';
    }
    if (category === 'speech') {
      if (id.includes('groq')) return 'Groq LPU Inference Cloud, Ultra-niskie opóźnienie, Whisper Large v3';
      if (id.includes('openai')) return 'OpenAI Whisper API, Wielojęzyczna transkrypcja i tłumaczenie audio';
      if (id.includes('custom')) return 'Zewnętrzny serwer OpenAI-compatible Whisper, Przechwytywanie WASAPI';
      return 'Transkrypcja strumieniowa, Przechwytywanie mikrofonu Windows WASAPI';
    }
    // Translator
    if (type === 'native') {
      if (id.includes('deepl')) return 'DeepL v2 API, Zachowanie tagów XML/ASS, Precyzyjny dobór słownictwa';
      if (id.includes('grok')) return 'xAI Grok API, Dogłębna analiza kulturowa, Tłumaczenie idiomów i slangu';
      if (id.includes('custom_llm')) return 'OpenAI-Compatible Chat Completions, Prompty kontekstowe, Token budgeting';
      if (id.includes('google')) return 'Google Translate REST, Błyskawiczny czas odpowiedzi, Brak limitu zapytań';
      return 'Natywne tłumaczenie C-ABI, Cache zapytań, Równoległe przetwarzanie zdań';
    }
    return 'Dynamiczny QuickJS Web Scraper, Automatyczna detekcja języka, Bezkluczowy endpoint';
  };

  interface UnifiedPluginItem {
    uniqueKey: string;
    id: string;
    name: string;
    description: string;
    type: 'native' | 'dynamic';
    category: 'ocr' | 'translator' | 'speech';
    originBadge: string;
    categoryBadge: string;
    enabled: boolean;
    isActiveMain: boolean;
    icon: React.ReactNode;
    developer: string;
    version: string;
    fileName: string;
    filePath: string;
    verificationStatus: string;
    supportedMethods: string;
    onSelectMain?: () => void;
    onToggle?: (enabled: boolean) => void;
  }

  const allPluginItems = useMemo<UnifiedPluginItem[]>(() => {
    const items: UnifiedPluginItem[] = [];

    // 1. Native OCR plugins
    nativeOcrPlugins.forEach((p) => {
      const isSelected = isOcrPluginSelected(p);
      const friendlyDesc =
        p.id === 'windows_ocr'
          ? 'Wbudowany, błyskawiczny silnik Windows Media OCR z obsługą nakładki HUD In-Place (0 ms Zero-Copy)'
          : p.id === 'google_vision_ocr'
          ? 'Rozpoznawanie tekstu za pomocą Google Cloud Vision API z obsługą nakładki HUD In-Place'
          : p.id === 'tesseract_ocr'
          ? 'Lokalny silnik OCR open-source dla ponad 100 języków (wymaga Tesseract CLI)'
          : p.id === 'rapid_ocr'
          ? 'Wysokowydajny lokalny model OCR oparty na ONNX Runtime'
          : p.id === 'baidu_ocr'
          ? 'Silnik Baidu AIP o wysokiej precyzji dla języków azjatyckich (chiński, japoński)'
          : p.id === 'capture2text_ocr'
          ? 'Lokalny moduł Capture2Text dla gier i komiksów'
          : `Natywny silnik OCR C-ABI (${p.file_name})`;

      items.push({
        uniqueKey: `native:ocr:${p.id}`,
        id: p.id,
        name: cleanPluginName(p.name),
        description: friendlyDesc,
        type: 'native',
        category: 'ocr',
        originBadge: '.DLL (C-ABI)',
        categoryBadge: 'OCR',
        enabled: isSelected,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="ocr" size={22} />,
        developer: getPluginDeveloper(p.id),
        version: '1.0.0 (abi_stable)',
        fileName: p.file_name || `${p.id}.dll`,
        filePath: p.path || `plugins/${p.file_name || p.id + '.dll'}`,
        verificationStatus: 'STABLE C-ABI (Wbudowany)',
        supportedMethods: getPluginMethods('native', 'ocr', p.id),
        onSelectMain: () => handleSelectOcrPlugin(p),
      });
    });

    // 2. Native Translator plugins
    nativeTranslatorPlugins.forEach((p) => {
      const isSelected = isTranslatorPluginSelected(p);
      const friendlyDesc =
        p.id === 'google_free_translator'
          ? 'Błyskawiczny darmowy tłumacz Google Translate bez konieczności podawania klucza API'
          : p.id === 'deepl_translator'
          ? 'Profesjonalne tłumaczenia wysokiej jakości DeepL API'
          : p.id === 'custom_llm_translator'
          ? 'Tłumaczenie za pomocą modeli językowych (OpenAI, Ollama, LM Studio, Groq)'
          : p.id === 'grok_translator' || p.id === 'grok_translator_plugin'
          ? 'Oficjalny translator xAI Grok z analizą niuansów językowych'
          : `Natywny moduł tłumacza C-ABI (${p.file_name})`;

      items.push({
        uniqueKey: `native:trans:${p.id}`,
        id: p.id,
        name: cleanPluginName(p.name),
        description: friendlyDesc,
        type: 'native',
        category: 'translator',
        originBadge: '.DLL (C-ABI)',
        categoryBadge: 'Tłumacz',
        enabled: isSelected,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="translator" size={22} />,
        developer: getPluginDeveloper(p.id),
        version: '1.0.0 (abi_stable)',
        fileName: p.file_name || `${p.id}.dll`,
        filePath: p.path || `plugins/${p.file_name || p.id + '.dll'}`,
        verificationStatus: 'STABLE C-ABI (Wbudowany)',
        supportedMethods: getPluginMethods('native', 'translator', p.id),
        onSelectMain: () => handleSelectTranslatorPlugin(p),
      });
    });

    // 3. Native Speech plugins
    nativeSpeechPlugins.forEach((p) => {
      const isSelected = isSpeechPluginSelected(p);
      const friendlyDesc =
        p.id === 'groq_whisper'
          ? 'Ultraszybka transkrypcja mowy Whisper w chmurze Groq LPU'
          : p.id === 'openai_whisper'
          ? 'Oficjalny model rozpoznawania mowy Whisper od OpenAI'
          : p.id === 'custom_whisper'
          ? 'Niestandardowy serwer Whisper API do transkrypcji mowy'
          : `Natywny moduł mowy STT C-ABI (${p.file_name})`;

      items.push({
        uniqueKey: `native:speech:${p.id}`,
        id: p.id,
        name: cleanPluginName(p.name),
        description: friendlyDesc,
        type: 'native',
        category: 'speech',
        originBadge: '.DLL (C-ABI)',
        categoryBadge: 'Mowa STT',
        enabled: isSelected,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="speech" size={22} />,
        developer: getPluginDeveloper(p.id),
        version: '1.0.0 (abi_stable)',
        fileName: p.file_name || `${p.id}.dll`,
        filePath: p.path || `plugins/${p.file_name || p.id + '.dll'}`,
        verificationStatus: 'STABLE C-ABI (Wbudowany)',
        supportedMethods: getPluginMethods('native', 'speech', p.id),
        onSelectMain: () => handleSelectSpeechPlugin(p),
      });
    });

    // 4. Dynamic Translators (QuickJS)
    dynamicTranslators.forEach((p) => {
      const isSelected =
        formData.translation.active_provider === `dynamic:${p.id}` ||
        formData.translation.active_provider === p.id;

      items.push({
        uniqueKey: `dynamic:trans:${p.id}`,
        id: p.id,
        name: p.name,
        description: p.description || `Dynamiczny tłumacz QuickJS: extensions/translators/${p.id}.js`,
        type: 'dynamic',
        category: 'translator',
        originBadge: `QuickJS v${p.version || '1.0'}`,
        categoryBadge: 'Web Scraper',
        enabled: p.enabled ?? true,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="translator" size={22} />,
        developer: getPluginDeveloper(p.id, p.author),
        version: `v${p.version || '1.0'}`,
        fileName: `${p.id}.js`,
        filePath: p.path || `extensions/translators/${p.id}.js`,
        verificationStatus: 'SANDBOX QUICKJS (Dynamiczny)',
        supportedMethods: getPluginMethods('dynamic', 'translator', p.id),
        onSelectMain: () => updateSetting('translation', 'active_provider', `dynamic:${p.id}`),
        onToggle: (enabled: boolean) => {
          if (enabled) {
            updateSetting('translation', 'active_provider', `dynamic:${p.id}`);
          }
        },
      });
    });

    // 5. Dynamic OCR Engines (QuickJS)
    dynamicOcrEngines.forEach((p) => {
      const isSelected = formData.ocr.active_engine === `dynamic:${p.id}`;

      items.push({
        uniqueKey: `dynamic:ocr:${p.id}`,
        id: p.id,
        name: p.name,
        description: p.description || `Dynamiczny silnik OCR QuickJS: extensions/ocr/${p.id}.js`,
        type: 'dynamic',
        category: 'ocr',
        originBadge: `QuickJS v${p.version || '1.0'}`,
        categoryBadge: 'OCR',
        enabled: p.enabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="ocr" size={22} />,
        developer: getPluginDeveloper(p.id, p.author),
        version: `v${p.version || '1.0'}`,
        fileName: `${p.id}.js`,
        filePath: p.path || `extensions/ocr/${p.id}.js`,
        verificationStatus: 'SANDBOX QUICKJS (Dynamiczny)',
        supportedMethods: getPluginMethods('dynamic', 'ocr', p.id),
        onSelectMain: () => updateSetting('ocr', 'active_engine', `dynamic:${p.id}`),
        onToggle: () => handleToggleOcrEngine(p.id, p.enabled),
      });
    });

    return items;
  }, [
    nativeOcrPlugins,
    nativeTranslatorPlugins,
    nativeSpeechPlugins,
    dynamicTranslators,
    dynamicOcrEngines,
    formData.ocr.active_engine,
    formData.translation.active_provider,
    formData.speech.active_provider,
    isOcrPluginSelected,
    isTranslatorPluginSelected,
    isSpeechPluginSelected,
    updateSetting,
    handleSelectOcrPlugin,
    handleSelectTranslatorPlugin,
    handleSelectSpeechPlugin,
    handleToggleOcrEngine,
  ]);

  const activePluginDetail = useMemo(
    () => (selectedPluginKey ? allPluginItems.find((p) => p.uniqueKey === selectedPluginKey) || null : null),
    [selectedPluginKey, allPluginItems]
  );

  const pluginCounts = useMemo(() => {
    const total = allPluginItems.length;
    const native = allPluginItems.filter((p) => p.type === 'native').length;
    const dynamic = allPluginItems.filter((p) => p.type === 'dynamic').length;
    const ocr = allPluginItems.filter((p) => p.category === 'ocr').length;
    const translator = allPluginItems.filter((p) => p.category === 'translator').length;
    const speech = allPluginItems.filter((p) => p.category === 'speech').length;
    return { total, native, dynamic, ocr, translator, speech };
  }, [allPluginItems]);

  const filteredPluginItems = useMemo(() => {
    return allPluginItems.filter((item) => {
      if (pluginCategoryFilter === 'native' && item.type !== 'native') return false;
      if (pluginCategoryFilter === 'dynamic' && item.type !== 'dynamic') return false;
      if (pluginCategoryFilter === 'ocr' && item.category !== 'ocr') return false;
      if (pluginCategoryFilter === 'translator' && item.category !== 'translator') return false;
      if (pluginCategoryFilter === 'speech' && item.category !== 'speech') return false;

      if (pluginSearchQuery.trim()) {
        const q = pluginSearchQuery.toLowerCase();
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesDesc = item.description.toLowerCase().includes(q);
        const matchesId = item.id.toLowerCase().includes(q);
        const matchesBadge = item.originBadge.toLowerCase().includes(q);
        return matchesName || matchesDesc || matchesId || matchesBadge;
      }
      return true;
    });
  }, [allPluginItems, pluginCategoryFilter, pluginSearchQuery]);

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

  /* ==========================================================================
     Navigation Categories Definition (ChatGPT-Style Grouped Navigation)
     ========================================================================== */

  const navGroups = useMemo(
    () => [
      {
        group: 'Osobiste',
        items: [
          {
            id: 'general' as const,
            label: 'Ogólne',
            icon: Settings,
            badge: null,
            keywords: ['ogólne', 'język', 'start', 'autostart', 'tray', 'zamknięcie'],
          },
          {
            id: 'appearance' as const,
            label: 'Wygląd',
            icon: Sun,
            badge: null,
            keywords: ['wygląd', 'motyw', 'kolor', 'akcent', 'tło', 'skalowanie', 'czcionka', 'styl', 'ciemny', 'jasny', 'tryb'],
          },
          {
            id: 'hotkeys' as const,
            label: 'Skróty klawiszowe',
            icon: Keyboard,
            badge: 'Windows',
            keywords: ['skróty', 'hotkey', 'klawisze', 'globalne', 'hook'],
          },
        ],
      },
      {
        group: 'Silniki i Przetwarzanie',
        items: [
          {
            id: 'ocr' as const,
            label: 'Rozpoznawanie tekstu (OCR)',
            icon: Camera,
            badge: enabledOcrCount > 0 ? enabledOcrCount : null,
            keywords: ['ocr', 'tesseract', 'baidu', 'google', 'capture2text', 'filtry', 'regex'],
          },
          {
            id: 'translation' as const,
            label: 'Tłumaczenia & LLM',
            icon: Languages,
            badge: dynamicTranslators.length > 0 ? `+${dynamicTranslators.length}` : null,
            keywords: ['tłumacz', 'deepl', 'openai', 'llm', 'grok', 'schowek', 'język'],
          },
          {
            id: 'subtitles' as const,
            label: 'Napisy filmowe',
            icon: Subtitles,
            badge: null,
            keywords: ['napisy', 'srt', 'ass', 'chunking', 'prompt', 'dual', 'dwujęzyczne'],
          },
          {
            id: 'speech' as const,
            label: 'Rozpoznawanie mowy (STT)',
            icon: Mic,
            badge: normalizedSpeechProvider,
            keywords: ['mowa', 'stt', 'mikrofon', 'whisper', 'groq', 'audio', 'edge'],
          },
        ],
      },
      {
        group: 'Integracje i System',
        items: [
          {
            id: 'plugins' as const,
            label: 'Wtyczki i Rozszerzenia',
            icon: Cpu,
            badge: (nativeTranslatorPlugins.length + nativeOcrPlugins.length + nativeSpeechPlugins.length) || null,
            keywords: ['wtyczki', 'plugins', 'dll', 'rozszerzenia', 'skrypty', 'quickjs'],
          },
          {
            id: 'diagnostics' as const,
            label: 'Diagnostyka i Logi',
            icon: Activity,
            badge: null,
            keywords: ['logi', 'diagnostyka', 'dziennik', 'błędy', 'reset'],
          },
        ],
      },
    ],
    [
      enabledOcrCount,
      dynamicTranslators.length,
      normalizedSpeechProvider,
      nativeTranslatorPlugins.length,
      nativeOcrPlugins.length,
      nativeSpeechPlugins.length,
    ]
  );

  const filteredNavGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return navGroups;
    return navGroups
      .map((group) => ({
        ...group,
        items: group.items.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            group.group.toLowerCase().includes(q) ||
            item.keywords.some((k) => k.includes(q))
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [navGroups, searchQuery]);

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg)] text-[var(--fg)]">
      {/* ====================================================================
          LEFT SIDEBAR: ChatGPT-Style Settings Navigation
          ==================================================================== */}
      <div className="chatgpt-settings-sidebar">
        {/* Top Header */}
        <div className="p-3.5 pb-2 flex flex-col gap-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-base font-bold text-[var(--fg-heading)] tracking-tight">
              Ustawienia
            </h2>
            {hasUnsavedChanges && (
              <span className="text-[10.5px] font-medium text-[var(--accent)] flex items-center gap-1 animate-pulse">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                Niezapisane
              </span>
            )}
            {savedSuccess && (
              <span className="text-[10.5px] font-medium text-[var(--c-new)] flex items-center gap-1">
                <Check size={12} />
                Zapisano
              </span>
            )}
          </div>

          {/* Search Box */}
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Wyszukaj..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-lg text-[var(--fg)] placeholder-[var(--fg-dim)] outline-none focus:border-[var(--accent)] transition-all"
            />
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none" />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] text-xs cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Navigation Categories */}
        <div className="flex-1 overflow-y-auto px-2 py-1 space-y-3.5 select-none">
          {filteredNavGroups.map((group) => (
            <div key={group.group} className="space-y-0.5">
              <div className="text-[10.5px] font-semibold text-[var(--fg-dim)]/70 uppercase tracking-wider px-2.5 py-1 select-none">
                {group.group}
              </div>
              {group.items.map((item) => {
                const IconComponent = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id as SettingsTabId)}
                    className={`chatgpt-nav-item ${isActive ? 'active' : ''}`}
                  >
                    <IconComponent
                      size={16}
                      className={isActive ? 'text-[var(--accent)]' : 'text-[var(--fg-dim)]'}
                    />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.badge && (
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded font-mono font-medium ${
                          isActive
                            ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                            : 'bg-[var(--border)]/40 text-[var(--fg-dim)]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* Bottom Actions Bar */}
        <div className="p-3 border-t border-[var(--border)] flex flex-col gap-2">
          <div className="flex items-center gap-2">
            {hasUnsavedChanges && (
              <button
                type="button"
                onClick={handleReset}
                className="btn-secondary flex-1 py-1 text-xs flex items-center justify-center gap-1.5"
                title="Cofnij niezapisane zmiany"
              >
                <RotateCcw size={12} />
                <span>Cofnij</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              className="btn-primary flex-1 py-1.5 text-xs flex items-center justify-center gap-1.5 shadow-xs"
              title="Zapisz wszystkie ustawienia na dysku"
            >
              <Save size={13} />
              <span>{t('settings.saveSettings')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* ====================================================================
          RIGHT CONTENT PANE: ChatGPT-Style Clean Setting Rows
          ==================================================================== */}
      <div className="flex-1 h-full overflow-y-auto px-8 py-7 bg-[var(--bg)]">
        <div className="max-w-3xl mx-auto space-y-7">
          {/* TAB 1: General (Ogólne) */}
          {activeTab === 'general' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                  Ogólne
                </h2>
                <p className="text-xs text-[var(--fg-dim)] mt-1">
                  Podstawowe ustawienia języka interfejsu, uruchamiania i zachowania aplikacji.
                </p>
              </div>

              <SettingSection title="Język i Formatowanie">
                <SettingRow
                  label={t('settings.languageTitle')}
                  description="Wybierz język wyświetlania całego interfejsu aplikacji"
                  tooltipText={t('settings.languageDesc')}
                  control={
                    <SearchableSelect
                      id="app-ui-language"
                      value={selectedLang}
                      onChange={(code) => handleLanguageChange(code)}
                      options={Object.values(SUPPORTED_LOCALES).map((loc) => ({
                        value: loc.code,
                        label: `${loc.nativeName} (${loc.name})`,
                        badge: loc.code.toUpperCase(),
                        badgeType: 'default',
                        icon: getLocaleFlagIcon(loc.code, 16, 'circle'),
                        keywords: [loc.code, loc.name, loc.nativeName],
                      }))}
                      placeholder="Wybierz język..."
                      searchPlaceholder="Szukaj (Polski, English, Deutsch, العربية)..."
                    />
                  }
                />

                <SettingRow
                  label={t('settings.layoutDirection')}
                  description="Kierunek zapisu tekstu dla aktywnego języka"
                  control={
                    <div className="flex items-center gap-2">
                      <span className="pill calm text-xs px-2.5 py-1 rounded-full bg-[var(--control-bg)] border border-[var(--border)] font-medium">
                        {SUPPORTED_LOCALES[selectedLang]?.dir === 'rtl'
                          ? t('settings.directionRtl')
                          : t('settings.directionLtr')}
                      </span>
                      <span className="text-xs text-[var(--fg-dim)] font-mono">
                        {SUPPORTED_LOCALES[selectedLang]?.bcp47}
                      </span>
                    </div>
                  }
                />
              </SettingSection>

              <SettingSection title="Uruchamianie i Działanie">
                <SettingRow
                  label="Uruchom przy logowaniu"
                  description="Uruchamiaj Visiglot automatycznie wraz ze startem systemu Windows"
                  control={
                    <span className="text-xs text-[var(--fg-dim)] py-1 px-2.5 bg-[var(--control-bg)] border border-[var(--border)] rounded-md font-medium">
                      Otwórz ustawienia aplikacji startowych
                    </span>
                  }
                />

                <SettingRow
                  label="Domyślny pełny widok"
                  description="Otwieraj aplikację w pełnym oknie przy uruchomieniu"
                  control={
                    <label className="switch">
                      <input
                        type="checkbox"
                        className="switch-input"
                        defaultChecked={false}
                        onChange={() => {}}
                      />
                      <span className="switch-track" />
                    </label>
                  }
                />

                <SettingRow
                  label="Zasobnik systemowy (Tray)"
                  description="Minimalizuj aplikację do zasobnika systemowego po kliknięciu przycisku zamknięcia"
                  control={
                    <label className="switch">
                      <input
                        type="checkbox"
                        className="switch-input"
                        defaultChecked={true}
                        onChange={() => {}}
                      />
                      <span className="switch-track" />
                    </label>
                  }
                />

                <SettingRow
                  label="Pytaj o potwierdzenie przed wyjściem"
                  description="Ostrzegaj, gdy zamknięcie okna przerwałoby trwający proces OCR lub tłumaczenie napisów"
                  control={
                    <label className="switch">
                      <input
                        type="checkbox"
                        className="switch-input"
                        defaultChecked={true}
                        onChange={() => {}}
                      />
                      <span className="switch-track" />
                    </label>
                  }
                />
              </SettingSection>
            </div>
          )}

          {/* TAB 2: Appearance (Wygląd - wzorowany na ChatGPT) */}
          {activeTab === 'appearance' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                  Wygląd
                </h2>
              </div>

              {/* Section: Styl wizualny */}
              <div className="space-y-3">
                <div className="text-xs font-semibold text-[var(--fg-dim)] uppercase tracking-wider">
                  Styl wizualny
                </div>

                {/* Card 1: Tryb with 3 graphical preview thumbnails */}
                <div className="chatgpt-card">
                  <div className="chatgpt-setting-row !py-3.5">
                    <div>
                      <div className="text-sm font-medium text-[var(--fg-heading)]">Tryb</div>
                      <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                        {formData.ui.theme === 'system'
                          ? 'Automatycznie dopasowany do motywu systemu Windows'
                          : formData.ui.theme === 'light'
                          ? 'Tryb jasny (wysoki kontrast i czytelność)'
                          : 'Tryb ciemny (redukcja zmęczenia wzroku)'}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      {/* 1. System Thumbnail */}
                      <button
                        type="button"
                        title="System (Automatyczny)"
                        onClick={() => handleModeSelect('system')}
                        className={`w-[66px] h-[44px] rounded-lg overflow-hidden flex border transition-all cursor-pointer relative ${
                          formData.ui.theme === 'system'
                            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg)] shadow-md'
                            : 'border-[var(--border)] hover:border-[var(--border-strong)] opacity-70 hover:opacity-100'
                        }`}
                      >
                        {/* Left: Light */}
                        <div className="w-1/2 h-full bg-[#f8f8f6] p-1.5 flex flex-col gap-1 border-r border-black/10">
                          <div className="w-2.5 h-1 rounded-full bg-[var(--accent)]" />
                          <div className="w-full h-0.5 rounded-full bg-neutral-300" />
                          <div className="w-3/4 h-0.5 rounded-full bg-neutral-300" />
                        </div>
                        {/* Right: Dark */}
                        <div className="w-1/2 h-full bg-[#1e1e1e] p-1.5 flex flex-col gap-1">
                          <div className="w-2.5 h-1 rounded-full bg-[var(--accent)]" />
                          <div className="w-full h-0.5 rounded-full bg-neutral-600" />
                          <div className="w-3/4 h-0.5 rounded-full bg-neutral-600" />
                        </div>
                      </button>

                      {/* 2. Light Thumbnail */}
                      <button
                        type="button"
                        title="Jasny"
                        onClick={() => handleModeSelect('light')}
                        className={`w-[66px] h-[44px] rounded-lg overflow-hidden bg-[#ffffff] p-1.5 flex flex-col gap-1 border transition-all cursor-pointer relative ${
                          formData.ui.theme === 'light'
                            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg)] shadow-md'
                            : 'border-[var(--border)] hover:border-[var(--border-strong)] opacity-70 hover:opacity-100'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="w-3 h-1 rounded-full bg-blue-500" />
                          <div className="w-1.5 h-1.5 rounded-full bg-neutral-300" />
                        </div>
                        <div className="w-full h-0.5 rounded-full bg-neutral-200 mt-0.5" />
                        <div className="w-4/5 h-0.5 rounded-full bg-neutral-200" />
                        <div className="w-3/5 h-0.5 rounded-full bg-neutral-200" />
                      </button>

                      {/* 3. Dark Thumbnail */}
                      <button
                        type="button"
                        title="Ciemny"
                        onClick={() => handleModeSelect('dark')}
                        className={`w-[66px] h-[44px] rounded-lg overflow-hidden bg-[#1e1e1e] p-1.5 flex flex-col gap-1 border transition-all cursor-pointer relative ${
                          formData.ui.theme === 'dark'
                            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg)] shadow-md'
                            : 'border-[var(--border)] hover:border-[var(--border-strong)] opacity-70 hover:opacity-100'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="w-3 h-1 rounded-full bg-blue-400" />
                          <div className="w-1.5 h-1.5 rounded-full bg-neutral-600" />
                        </div>
                        <div className="w-full h-0.5 rounded-full bg-neutral-700 mt-0.5" />
                        <div className="w-4/5 h-0.5 rounded-full bg-neutral-700" />
                        <div className="w-3/5 h-0.5 rounded-full bg-neutral-700" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Card 2: Visual Style Options */}
                <div className="chatgpt-card">
                  {/* Row 1: Motyw */}
                  <div className="chatgpt-setting-row">
                    <div className="text-sm font-medium text-[var(--fg-heading)]">Motyw</div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyThemeConfig}
                        title="Kopiuj konfigurację motywu do schowka"
                        className="p-1.5 text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--control-bg)] rounded-md transition-colors cursor-pointer"
                      >
                        <Copy size={14} />
                      </button>
                      <select
                        value={currentPreset}
                        onChange={(e) => handlePresetChange(e.target.value as ThemePresetId)}
                        className="form-select text-xs py-1.5 px-3 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] outline-none cursor-pointer"
                      >
                        <option value="visiglot">Aa Visiglot (Ciepły koral)</option>
                        <option value="chatgpt">Aa ChatGPT (Dark Charcoal)</option>
                        <option value="oled">Aa OLED Pure Black</option>
                        <option value="paper">Aa Papierowy Jasny</option>
                      </select>
                    </div>
                  </div>

                  {/* Row 2: Akcent */}
                  <div className="chatgpt-setting-row">
                    <div className="text-sm font-medium text-[var(--fg-heading)]">Akcent</div>
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-3 h-3 rounded-full border border-black/20 shadow-xs"
                        style={{ backgroundColor: currentAccent }}
                      />
                      <select
                        value={currentAccent}
                        onChange={(e) => handleAccentChange(e.target.value)}
                        className="form-select text-xs py-1.5 px-3 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] outline-none cursor-pointer"
                      >
                        <option value="#d97757">Domyślny (Koral)</option>
                        <option value="#3b82f6">Błękitny (ChatGPT)</option>
                        <option value="#10b981">Szmaragdowy</option>
                        <option value="#8b5cf6">Fioletowy</option>
                        <option value="#f59e0b">Bursztynowy</option>
                        <option value="#ef4444">Karminowy</option>
                      </select>
                    </div>
                  </div>

                  {/* Row 3: Tło */}
                  <div className="chatgpt-setting-row">
                    <div className="text-sm font-medium text-[var(--fg-heading)]">Tło</div>
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-3 h-3 rounded-full border border-white/20 shadow-xs"
                        style={{ backgroundColor: currentBg }}
                      />
                      <select
                        value={currentBg}
                        onChange={(e) => handleBgChange(e.target.value)}
                        className="form-select text-xs py-1.5 px-3 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] outline-none cursor-pointer"
                      >
                        <option value="#191918">#181818 (Ciepły grafit)</option>
                        <option value="#111111">#111111 (Czysty węgiel)</option>
                        <option value="#000000">#000000 (OLED czerń)</option>
                        <option value="#0f172a">#0f172a (Nocny granat)</option>
                      </select>
                    </div>
                  </div>

                  {/* Row 4: Pierwszy plan */}
                  <div className="chatgpt-setting-row">
                    <div className="text-sm font-medium text-[var(--fg-heading)]">Pierwszy plan</div>
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-3 h-3 rounded-full border border-black/20 shadow-xs"
                        style={{ backgroundColor: currentFg }}
                      />
                      <select
                        value={currentFg}
                        onChange={(e) => handleFgChange(e.target.value)}
                        className="form-select text-xs py-1.5 px-3 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] outline-none cursor-pointer"
                      >
                        <option value="#faf9f5">#FAF9F5 (Kość słoniowa)</option>
                        <option value="#ffffff">#FFFFFF (Czysta biel)</option>
                        <option value="#e2e8f0">#E2E8F0 (Chłodna biel)</option>
                      </select>
                    </div>
                  </div>

                  {/* Row 5: Czcionka / Skalowanie */}
                  <div className="chatgpt-setting-row">
                    <div>
                      <div className="text-sm font-medium text-[var(--fg-heading)]">Czcionka / Skalowanie</div>
                      <div className="text-xs text-[var(--fg-dim)] mt-0.5">Dopasuj rozmiar elementów interfejsu aplikacji</div>
                    </div>
                    <select
                      value={formData.ui.scaling || '100%'}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateSetting('ui', 'scaling', val);
                        const parsed = parseFloat(val);
                        if (!isNaN(parsed) && parsed >= 50 && parsed <= 250) {
                          document.documentElement.style.zoom = `${parsed / 100}`;
                        }
                      }}
                      className="form-select text-xs py-1.5 px-3 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] outline-none cursor-pointer"
                    >
                      <option value="85%">System 85% (Kompaktowy)</option>
                      <option value="90%">System 90%</option>
                      <option value="95%">System 95%</option>
                      <option value="100%">System 100% (Domyślny)</option>
                      <option value="105%">System 105%</option>
                      <option value="110%">System 110% (Duży / 2K)</option>
                      <option value="125%">System 125% (4K High-DPI)</option>
                    </select>
                  </div>
                </div>

                {/* Collapsible: Zaawansowane > */}
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setIsAdvancedAppearanceOpen(!isAdvancedAppearanceOpen)}
                    className="flex items-center gap-1.5 text-xs font-medium text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer transition-colors"
                  >
                    <ChevronRight
                      size={14}
                      className={`transition-transform duration-200 ${isAdvancedAppearanceOpen ? 'rotate-90' : ''}`}
                    />
                    <span>Zaawansowane</span>
                  </button>

                  {isAdvancedAppearanceOpen && (
                    <div className="mt-3 chatgpt-card">
                      <div className="chatgpt-setting-row">
                        <div>
                          <div className="text-sm font-medium text-[var(--fg-heading)]">Dźwięki powiadomień (Audio Cues)</div>
                          <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                            Odtwarzaj sygnały audio przy zrzutach OCR, zakończeniu zadań i dyktowaniu
                          </div>
                        </div>
                        <label className="switch">
                          <input
                            type="checkbox"
                            className="switch-input"
                            checked={formData.ui.sound_cues_enabled ?? true}
                            onChange={(e) => updateSetting('ui', 'sound_cues_enabled', e.target.checked)}
                          />
                          <span className="switch-track" />
                        </label>
                      </div>

                      {(formData.ui.sound_cues_enabled ?? true) && (
                        <div className="px-4 py-2.5 flex items-center gap-2 flex-wrap border-t border-[var(--border)]/35 bg-[var(--control-bg)]/20">
                          <span className="text-[11px] text-[var(--fg-dim)] mr-1">Przetestuj dźwięki:</span>
                          <button
                            type="button"
                            onClick={() => soundEffects.playShutterSound()}
                            className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                          >
                            📸 Migawka OCR
                          </button>
                          <button
                            type="button"
                            onClick={() => soundEffects.playSuccessChime()}
                            className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                          >
                            🔔 Chime Sukcesu
                          </button>
                          <button
                            type="button"
                            onClick={() => soundEffects.playRecordStart()}
                            className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                          >
                            🎤 Start Dyktowania
                          </button>
                          <button
                            type="button"
                            onClick={() => soundEffects.playRecordStop()}
                            className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                          >
                            ⏹ Stop Dyktowania
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Hotkeys */}
          {activeTab === 'hotkeys' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                  Skróty klawiszowe
                </h2>
                <p className="text-xs text-[var(--fg-dim)] mt-1">
                  Globalne kombinacje klawiszy Windows działające w dowolnej aplikacji, przeglądarce i grach pełnoekranowych.
                </p>
              </div>

              <SettingSection title="Globalne skróty Windows Hook">
                <SettingRow
                  label="Zaznaczenie obszaru ekranu (OCR)"
                  description="Błyskawiczny zrzut wybranego fragmentu ekranu i natychmiastowe rozpoznanie tekstu"
                  tooltipText={t('tooltips.hotkeyOcr')}
                  control={
                    <input
                      type="text"
                      value={formData.ui.global_hotkey || 'Control+Alt+Q'}
                      onChange={(e) => updateSetting('ui', 'global_hotkey', e.target.value)}
                      className="form-input font-mono text-xs w-48 text-center"
                      placeholder="Control+Alt+Q"
                    />
                  }
                />

                <SettingRow
                  label="Tłumaczenie zaznaczenia (Pop-up Selection)"
                  description="Wyświetla pływające okno HUD z tłumaczeniem zaznaczonego tekstu"
                  tooltipText={t('tooltips.hotkeySelection')}
                  control={
                    <input
                      type="text"
                      value={formData.ui.selection_hotkey || 'Control+Alt+T'}
                      onChange={(e) => updateSetting('ui', 'selection_hotkey', e.target.value)}
                      className="form-input font-mono text-xs w-48 text-center"
                      placeholder="Control+Alt+T"
                    />
                  }
                />

                <SettingRow
                  label="Tłumacz i zastąp zaznaczenie (Translate & Replace)"
                  description="Tłumaczy zaznaczony tekst i natychmiast podmienia go w edytorze"
                  tooltipText={t('tooltips.hotkeyReplace')}
                  control={
                    <input
                      type="text"
                      value={formData.ui.replace_hotkey || 'Control+Alt+R'}
                      onChange={(e) => updateSetting('ui', 'replace_hotkey', e.target.value)}
                      className="form-input font-mono text-xs w-48 text-center"
                      placeholder="Control+Alt+R"
                    />
                  }
                />

                <SettingRow
                  label="Dyktowanie głosem (Dictate & Paste)"
                  description="Włącza mikrofon i automatycznie wkleja transkrybowaną mowę w pozycji kursora"
                  tooltipText={t('tooltips.hotkeyDictation')}
                  control={
                    <input
                      type="text"
                      value={formData.ui.dictation_hotkey || 'Control+Alt+D'}
                      onChange={(e) => updateSetting('ui', 'dictation_hotkey', e.target.value)}
                      className="form-input font-mono text-xs w-48 text-center"
                      placeholder="Control+Alt+D"
                    />
                  }
                />
              </SettingSection>
            </div>
          )}

          {/* TAB 3: OCR */}
          {activeTab === 'ocr' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                  Rozpoznawanie tekstu (OCR)
                </h2>
                <p className="text-xs text-[var(--fg-dim)] mt-1">
                  Konfiguracja silników OCR, lokalnych plików wykonywalnych, usług chmurowych oraz filtrów czyszczenia tekstu.
                </p>
              </div>

              <SettingSection title="Główny silnik OCR">
                <SettingRow
                  label="Domyślny silnik OCR"
                  description="Wybierz silnik używany do rozpoznawania tekstu ze zrzutów ekranu"
                  control={
                    <select
                      value={formData.ocr.active_engine || 'windows_ocr'}
                      onChange={(e) => updateSetting('ocr', 'active_engine', e.target.value)}
                      className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-3 py-1.5 text-xs text-[var(--fg)] outline-none cursor-pointer hover:border-[var(--border-strong)]"
                    >
                      <option value="windows_ocr">Windows Media OCR (Wbudowany)</option>
                      <option value="rapid_ocr">RapidOCR (Lokalny ONNX)</option>
                      <option value="tesseract">Tesseract OCR (Plik EXE)</option>
                      <option value="capture2text">Capture2Text CLI (Plik EXE)</option>
                      <option value="baidu">Baidu AIP OCR (Chmura)</option>
                      <option value="google_vision">Google Cloud Vision API (Chmura)</option>
                      {dynamicOcrEngines.map((eng) => (
                        <option key={eng.id} value={eng.id}>
                          {eng.name} (Wtyczka dynamiczna)
                        </option>
                      ))}
                    </select>
                  }
                />
              </SettingSection>

              <SettingSection title="Lokalne silniki OCR (Pliki EXE)">
                <SettingRow
                  label="Ścieżka tesseract.exe"
                  description="Lokalna instalacja silnika open-source Tesseract OCR"
                  tooltipText={t('tooltips.tesseractPath')}
                  control={
                    <input
                      type="text"
                      value={formData.ocr.tesseract_exe_path}
                      onChange={(e) => updateSetting('ocr', 'tesseract_exe_path', e.target.value)}
                      className="form-input text-xs w-72 font-mono"
                      placeholder="C:\Program Files\Tesseract-OCR\tesseract.exe"
                    />
                  }
                />

                <SettingRow
                  label="Ścieżka Capture2Text_CLI.exe"
                  description="Lokalny silnik konsolowy Capture2Text"
                  tooltipText={t('tooltips.capture2textPath')}
                  control={
                    <input
                      type="text"
                      value={formData.ocr.capture2text_exe_path}
                      onChange={(e) => updateSetting('ocr', 'capture2text_exe_path', e.target.value)}
                      className="form-input text-xs w-72 font-mono"
                      placeholder="D:\Capture2Text\Capture2Text_CLI.exe"
                    />
                  }
                />
              </SettingSection>

              <SettingSection title="Usługi chmurowe OCR (API)">
                <div className="p-4 border-b border-[var(--border)]/35 space-y-3">
                  <div className="font-semibold text-xs text-[var(--fg-heading)] flex items-center gap-1.5">
                    <KeyRound size={14} className="text-[var(--accent)]" />
                    <span>Baidu AIP OCR (Klucze API)</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-[11px] text-[var(--fg-dim)] block mb-1">App ID:</label>
                      <input
                        type="text"
                        value={formData.ocr.baidu_app_id}
                        onChange={(e) => updateSetting('ocr', 'baidu_app_id', e.target.value)}
                        className="form-input text-xs w-full"
                        placeholder="np. 12345678"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-[var(--fg-dim)] block mb-1">API Key:</label>
                      <input
                        type="password"
                        value={formData.ocr.baidu_api_key}
                        onChange={(e) => updateSetting('ocr', 'baidu_api_key', e.target.value)}
                        className="form-input text-xs w-full"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-[var(--fg-dim)] block mb-1">Secret Key:</label>
                      <input
                        type="password"
                        value={formData.ocr.baidu_secret_key}
                        onChange={(e) => updateSetting('ocr', 'baidu_secret_key', e.target.value)}
                        className="form-input text-xs w-full"
                      />
                    </div>
                  </div>
                </div>

                <div className="p-4 space-y-2.5">
                  <div className="font-semibold text-xs text-[var(--fg-heading)] flex items-center gap-1.5">
                    <KeyRound size={14} className="text-[var(--accent)]" />
                    <span>Google Cloud Vision API</span>
                  </div>
                  <div>
                    <label className="text-[11px] text-[var(--fg-dim)] block mb-1">
                      Plik poświadczeń JSON (Service Account):
                    </label>
                    <input
                      type="text"
                      value={formData.ocr.google_vision_creds_path}
                      onChange={(e) => updateSetting('ocr', 'google_vision_creds_path', e.target.value)}
                      className="form-input text-xs w-full font-mono"
                      placeholder="C:\Users\User\credentials.json"
                    />
                  </div>
                </div>
              </SettingSection>

              <SettingSection title="Filtry tekstu & Czyszczenie śmieci">
                {(() => {
                  const cleanConf: TextCleanSettings = formData.ocr.text_clean || {
                    enabled: true,
                    remove_duplicate_chars: false,
                    max_duplicate_chars: 2,
                    trim_symbols_noise: true,
                    remove_empty_lines: true,
                    remove_dialogue_brackets: false,
                    custom_rules: [],
                  };

                  const updateClean = (next: TextCleanSettings) => {
                    updateSetting('ocr', 'text_clean', next);
                  };

                  return (
                    <>
                      <SettingRow
                        label="Główny przełącznik filtrów OCR"
                        description="Włącz lub wyłącz automatyczne czyszczenie rozpoznanego tekstu"
                        tooltipText={t('tooltips.textCleanMaster')}
                        control={
                          <label className="switch">
                            <input
                              type="checkbox"
                              className="switch-input"
                              checked={cleanConf.enabled}
                              onChange={(e) => updateClean({ ...cleanConf, enabled: e.target.checked })}
                            />
                            <span className="switch-track" />
                          </label>
                        }
                      />

                      <SettingRow
                        label="Usuwanie powtórzonych znaków (stuttering)"
                        description="Czyści efekt jąkania z dialogów w grach i anime (np. Bohhaterrr -> Bohater)"
                        tooltipText={t('tooltips.cleanDuplicateChars')}
                        control={
                          <label className="switch">
                            <input
                              type="checkbox"
                              className="switch-input"
                              checked={cleanConf.remove_duplicate_chars}
                              onChange={(e) => updateClean({ ...cleanConf, remove_duplicate_chars: e.target.checked })}
                            />
                            <span className="switch-track" />
                          </label>
                        }
                      />

                      <SettingRow
                        label="Usuwanie szumu i luźnych symboli OCR"
                        description="Usuwa artefakty i pojedyncze znaki śmieciowe (np. |, ~, _)"
                        tooltipText={t('tooltips.cleanSymbolsNoise')}
                        control={
                          <label className="switch">
                            <input
                              type="checkbox"
                              className="switch-input"
                              checked={cleanConf.trim_symbols_noise}
                              onChange={(e) => updateClean({ ...cleanConf, trim_symbols_noise: e.target.checked })}
                            />
                            <span className="switch-track" />
                          </label>
                        }
                      />

                      <SettingRow
                        label="Usuwanie pustych linii"
                        description="Kompresuje wielokrotne odstępy i usuwa puste wiersze"
                        tooltipText={t('tooltips.cleanEmptyLines')}
                        control={
                          <label className="switch">
                            <input
                              type="checkbox"
                              className="switch-input"
                              checked={cleanConf.remove_empty_lines}
                              onChange={(e) => updateClean({ ...cleanConf, remove_empty_lines: e.target.checked })}
                            />
                            <span className="switch-track" />
                          </label>
                        }
                      />

                      <SettingRow
                        label="Usuwanie nawiasów dialogowych z gier"
                        description="Usuwa nawiasy typu 【...】 oraz 「...」"
                        tooltipText={t('tooltips.cleanDialogueBrackets')}
                        control={
                          <label className="switch">
                            <input
                              type="checkbox"
                              className="switch-input"
                              checked={cleanConf.remove_dialogue_brackets}
                              onChange={(e) => updateClean({ ...cleanConf, remove_dialogue_brackets: e.target.checked })}
                            />
                            <span className="switch-track" />
                          </label>
                        }
                      />

                      {/* RegEx Rules Table */}
                      <div className="p-4 border-t border-[var(--border)]/35 space-y-3 bg-[var(--control-bg)]/10">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[var(--fg-heading)]">
                            Własne reguły RegEx (Zamiana / Usuwanie):
                          </span>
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
                                custom_rules: [...(cleanConf.custom_rules || []), newRule],
                              });
                            }}
                            className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                          >
                            <Plus size={12} /> Dodaj regułę
                          </button>
                        </div>

                        {(!cleanConf.custom_rules || cleanConf.custom_rules.length === 0) ? (
                          <div className="text-xs text-[var(--fg-dim)] py-2 opacity-75">
                            Brak własnych reguł RegEx.
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {cleanConf.custom_rules.map((rule, idx) => (
                              <div
                                key={rule.id}
                                className="flex items-center gap-2 p-2 rounded bg-[var(--control-bg)]/40 border border-[var(--border)] text-xs"
                              >
                                <input
                                  type="checkbox"
                                  checked={rule.enabled}
                                  onChange={(e) => {
                                    const next = [...cleanConf.custom_rules];
                                    next[idx].enabled = e.target.checked;
                                    updateClean({ ...cleanConf, custom_rules: next });
                                  }}
                                />
                                <input
                                  type="text"
                                  value={rule.name}
                                  onChange={(e) => {
                                    const next = [...cleanConf.custom_rules];
                                    next[idx].name = e.target.value;
                                    updateClean({ ...cleanConf, custom_rules: next });
                                  }}
                                  placeholder="Nazwa"
                                  className="w-1/4 px-2 py-1 bg-[var(--bg)] border border-[var(--border)] rounded text-[var(--fg)]"
                                />
                                <input
                                  type="text"
                                  value={rule.pattern}
                                  onChange={(e) => {
                                    const next = [...cleanConf.custom_rules];
                                    next[idx].pattern = e.target.value;
                                    updateClean({ ...cleanConf, custom_rules: next });
                                  }}
                                  placeholder="Wzorzec RegEx"
                                  className="flex-1 px-2 py-1 bg-[var(--bg)] border border-[var(--border)] rounded font-mono text-[var(--fg)]"
                                />
                                <input
                                  type="text"
                                  value={rule.replacement}
                                  onChange={(e) => {
                                    const next = [...cleanConf.custom_rules];
                                    next[idx].replacement = e.target.value;
                                    updateClean({ ...cleanConf, custom_rules: next });
                                  }}
                                  placeholder="Zamień na"
                                  className="w-1/4 px-2 py-1 bg-[var(--bg)] border border-[var(--border)] rounded font-mono text-[var(--fg)]"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = cleanConf.custom_rules.filter((_, i) => i !== idx);
                                    updateClean({ ...cleanConf, custom_rules: next });
                                  }}
                                  className="p-1 text-[var(--fg-dim)] hover:text-red-400"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Live Playground */}
                        <div className="pt-2">
                          <label className="text-[11px] text-[var(--fg-dim)] block mb-1">
                            Podgląd działania filtrów na żywo:
                          </label>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                            <textarea
                              rows={2}
                              value={testFilterInput}
                              onChange={(e) => setTestFilterInput(e.target.value)}
                              className="w-full p-2 rounded bg-[var(--bg)] border border-[var(--border)] font-mono text-xs text-[var(--fg)] resize-none"
                              placeholder="Wpisz tekst do przetestowania..."
                            />
                            <div className="w-full p-2 rounded bg-[var(--bg)] border border-[var(--border)] font-mono text-xs text-emerald-400 min-h-[50px] whitespace-pre-wrap select-text">
                              {testFilterOutput || 'Wynik czyszczenia...'}
                            </div>
                          </div>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </SettingSection>
            </div>
          )}

          {/* TAB 4: Translation */}
          {activeTab === 'translation' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                  Tłumaczenia & Modele LLM
                </h2>
                <p className="text-xs text-[var(--fg-dim)] mt-1">
                  Zarządzaj dostawcami tłumaczeń maszynowych, modelami OpenAI/Custom LLM oraz automatycznym nasłuchem schowka.
                </p>
              </div>

              <SettingSection title="Główny dostawca tłumaczeń">
                <SettingRow
                  label="Aktywny silnik tłumaczeń"
                  description="Wybierz domyślnego dostawcę do tłumaczenia tekstu i napisów"
                  control={
                    <SearchableSelect
                      id="active-translation-provider"
                      value={formData.translation.active_provider}
                      onChange={(val) => updateSetting('translation', 'active_provider', val)}
                      groups={buildTranslationSelectGroups({
                        dynamicTranslators,
                        nativePlugins: nativeTranslatorPlugins,
                      })}
                      placeholder="Wybierz tłumacza..."
                    />
                  }
                />

                <SettingRow
                  label="Domyślna para językowa"
                  description="Język źródłowy i docelowy dla nowych zadań"
                  control={
                    <div className="flex items-center gap-2">
                      <LanguageSelect
                        value={formData.translation.source_language}
                        onChange={(lang) => updateSetting('translation', 'source_language', lang)}
                        className="w-28"
                      />
                      <span className="text-[var(--fg-dim)]">➔</span>
                      <LanguageSelect
                        value={formData.translation.target_language}
                        onChange={(lang) => updateSetting('translation', 'target_language', lang)}
                        className="w-28"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLanguagePresetsModal(true)}
                        className="btn-secondary !py-1 !px-2 text-xs"
                        title="Zarządzaj zapisanymi parami językowymi"
                      >
                        Presety
                      </button>
                    </div>
                  }
                />

                <SettingRow
                  label="Szybkie presety językowe"
                  description="Błyskawiczne przełączanie najpopularniejszych par językowych"
                  control={
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {languagePresets.slice(0, 5).map((preset) => (
                        <button
                          key={preset.id || preset.label}
                          type="button"
                          onClick={() =>
                            updateSection('translation', {
                              source_language: preset.from,
                              target_language: preset.to,
                            })
                          }
                          className="px-2 py-0.5 rounded text-[11px] bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer"
                        >
                          {preset.from.toUpperCase()} ➔ {preset.to.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  }
                />
              </SettingSection>

              <SettingSection title="Nasłuch schowka (Clipboard Watcher)">
                <SettingRow
                  label="Automatyczny nasłuch schowka"
                  description="Przechwytuj i tłumacz kopiowany tekst ze schowka systemowego"
                  control={
                    <label className="switch">
                      <input
                        type="checkbox"
                        className="switch-input"
                        checked={formData.translation.clipboard_watcher_enabled}
                        onChange={(e) => updateSetting('translation', 'clipboard_watcher_enabled', e.target.checked)}
                      />
                      <span className="switch-track" />
                    </label>
                  }
                />

                <SettingRow
                  label="Automatyczne tłumaczenie po skopiowaniu"
                  description="Natychmiast wykonaj tłumaczenie po wykryciu nowego tekstu"
                  control={
                    <label className="switch">
                      <input
                        type="checkbox"
                        className="switch-input"
                        checked={formData.translation.clipboard_watcher_auto_translate}
                        onChange={(e) => updateSetting('translation', 'clipboard_watcher_auto_translate', e.target.checked)}
                      />
                      <span className="switch-track" />
                    </label>
                  }
                />
              </SettingSection>

              <SettingSection title="Klucze API i Usługi Tłumaczeniowe">
                <div className="p-4 border-b border-[var(--border)]/35 space-y-2.5">
                  <div className="font-semibold text-xs text-[var(--fg-heading)] flex items-center gap-1.5">
                    <KeyRound size={14} className="text-[var(--accent)]" />
                    <span>DeepL Translator</span>
                  </div>
                  <div>
                    <input
                      type="password"
                      value={formData.translation.deepl_api_key}
                      onChange={(e) => updateSetting('translation', 'deepl_api_key', e.target.value)}
                      placeholder="Wklej klucz API DeepL..."
                      className="form-input text-xs w-full"
                    />
                  </div>
                </div>

                <div className="p-4 border-b border-[var(--border)]/35 space-y-3">
                  <div className="font-semibold text-xs text-[var(--fg-heading)] flex items-center gap-1.5">
                    <Bot size={14} className="text-[var(--accent)]" />
                    <span>OpenAI & Custom LLM (Ollama, LM Studio, Groq, OpenRouter)</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] text-[var(--fg-dim)] block mb-1">API Base URL:</label>
                      <input
                        type="text"
                        value={formData.translation.openai_api_url}
                        onChange={(e) => updateSetting('translation', 'openai_api_url', e.target.value)}
                        placeholder="https://api.openai.com/v1"
                        className="form-input text-xs w-full font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-[var(--fg-dim)] block mb-1">Model:</label>
                      <input
                        type="text"
                        value={formData.translation.openai_model}
                        onChange={(e) => updateSetting('translation', 'openai_model', e.target.value)}
                        placeholder="gpt-4o-mini lub llama3:latest"
                        className="form-input text-xs w-full font-mono"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="text-[11px] text-[var(--fg-dim)] block mb-1">Klucz API:</label>
                      <input
                        type="password"
                        value={formData.translation.openai_api_key}
                        onChange={(e) => updateSetting('translation', 'openai_api_key', e.target.value)}
                        placeholder="sk-..."
                        className="form-input text-xs w-full font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="font-semibold text-xs text-[var(--fg-heading)] flex items-center gap-1.5">
                        <Sparkles size={14} className="text-[var(--accent)]" />
                        <span>Grok Web (Automatyzacja sesji przeglądarki)</span>
                      </div>
                      {grokWebStatus && (
                        <span className={`text-[10px] px-2 py-0.5 rounded-full border ${
                          grokWebStatus.is_running && grokWebStatus.is_logged_in
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                            : grokWebStatus.is_running
                            ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                            : 'bg-red-500/15 text-red-400 border-red-500/30'
                        }`}>
                          {grokWebStatus.is_running && grokWebStatus.is_logged_in
                            ? '🟢 Połączono (Gotowy)'
                            : grokWebStatus.is_running
                            ? '🟡 Otwarta (Wymagane logowanie)'
                            : '🔴 Rozłączony'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleLaunchGrokWeb}
                        disabled={grokWebLoading}
                        className="btn-secondary !py-1 !px-2.5 text-xs"
                      >
                        {grokWebLoading ? 'Uruchamianie...' : 'Uruchom sesję'}
                      </button>
                      <button
                        type="button"
                        onClick={handleCheckGrokWebStatus}
                        disabled={grokWebLoading}
                        className="btn-secondary !py-1 !px-2.5 text-xs"
                      >
                        {grokWebLoading ? 'Sprawdzanie...' : 'Sprawdź status'}
                      </button>
                      <button
                        type="button"
                        onClick={handleTestGrokWeb}
                        disabled={grokTestLoading}
                        className="btn-secondary !py-1 !px-2.5 text-xs"
                      >
                        {grokTestLoading ? 'Testowanie...' : 'Test tłumaczenia'}
                      </button>
                    </div>
                  </div>
                  {grokTestResult && (
                    <div className="text-xs font-mono p-2 rounded bg-[var(--bg)] border border-[var(--border)] mt-2">
                      {grokTestResult}
                    </div>
                  )}
                </div>
              </SettingSection>
            </div>
          )}

          {/* TAB 5: Subtitles */}
          {activeTab === 'subtitles' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                  Napisy filmowe
                </h2>
                <p className="text-xs text-[var(--fg-dim)] mt-1">
                  Zaawansowane opcje paczkowania (chunking), profile promptów LLM oraz napisy dwujęzyczne (Dual-Subs).
                </p>
              </div>

              <SettingSection title="Parametry paczek (Chunking)">
                <SettingRow
                  label="Domyślny rozmiar paczki (linie)"
                  description="Liczba linii napisów wysyłanych jednorazowo w pojedynczym zapytaniu do LLM"
                  tooltipText={t('tooltips.subtitlesBatchConfig')}
                  control={
                    <input
                      type="number"
                      min={5}
                      max={100}
                      value={formData.subtitles.default_chunk_size}
                      onChange={(e) => updateSetting('subtitles', 'default_chunk_size', parseInt(e.target.value, 10) || 30)}
                      className="form-input text-xs w-28 text-center"
                    />
                  }
                />

                <SettingRow
                  label="Interwał auto-zapisu (minuty)"
                  description="Częstotliwość automatycznego zapisywania postępów tłumaczenia (.progress.json)"
                  control={
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={formData.subtitles.auto_save_interval_mins}
                      onChange={(e) => updateSetting('subtitles', 'auto_save_interval_mins', parseInt(e.target.value, 10) || 5)}
                      className="form-input text-xs w-28 text-center"
                    />
                  }
                />

                <SettingRow
                  label="Limit znaków w linii"
                  description="Maksymalna długość pojedynczego wersu napisów przed zawinięciem"
                  control={
                    <input
                      type="number"
                      min={20}
                      max={120}
                      value={formData.subtitles.line_char_limit}
                      onChange={(e) => updateSetting('subtitles', 'line_char_limit', parseInt(e.target.value, 10) || 45)}
                      className="form-input text-xs w-28 text-center"
                    />
                  }
                />
              </SettingSection>

              <SettingSection title="Profile promptów tłumaczeniowych">
                <SettingRow
                  label="Aktywny profil promptu"
                  description="Styl i instrukcje kontekstowe dla modelu LLM"
                  tooltipText={t('tooltips.promptProfile')}
                  control={
                    <select
                      value={formData.subtitles.prompt_profile}
                      onChange={(e) => updateSetting('subtitles', 'prompt_profile', e.target.value)}
                      className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-3 py-1.5 text-xs text-[var(--fg)] outline-none cursor-pointer"
                    >
                      <option value="general">Ogólny (General)</option>
                      <option value="english_polish">Angielski &rarr; Polski (Naturalny dubbing)</option>
                      <option value="chinese_cultivation">Donghua / Xianxia (Terminologia kultywacji)</option>
                      <option value="custom">Własny prompt</option>
                    </select>
                  }
                />

                <div className="p-4 border-t border-[var(--border)]/35 bg-[var(--control-bg)]/15">
                  <label className="text-[11px] text-[var(--fg-dim)] block mb-1.5 font-medium">
                    Dostosuj instrukcję systemową (Prompt):
                  </label>
                  <textarea
                    rows={4}
                    value={formData.subtitles.custom_prompt || ''}
                    onChange={(e) => updateSetting('subtitles', 'custom_prompt', e.target.value)}
                    placeholder="Wpisz własny prompt systemowy dla modelu..."
                    className="form-input text-xs w-full font-mono resize-y"
                  />
                </div>
              </SettingSection>

              <SettingSection title="Domyślne ustawienia napisów dwujęzycznych (Dual Subs)">
                <SettingRow
                  label="Łączenie napisów dwujęzycznych"
                  description="Domyślnie generuj plik z napisami dwujęzycznymi (oryginał + tłumaczenie)"
                  control={
                    <label className="switch">
                      <input
                        type="checkbox"
                        className="switch-input"
                        checked={formData.subtitles.merge_dual_subs}
                        onChange={(e) => updateSetting('subtitles', 'merge_dual_subs', e.target.checked)}
                      />
                      <span className="switch-track" />
                    </label>
                  }
                />

                <SettingRow
                  label="Pozycja napisów podrzędnych (oryginału)"
                  description="Gdzie umieścić oryginalny tekst względem tłumaczenia"
                  control={
                    <select
                      value={formData.subtitles.secondary_on_top ? 'top' : 'bottom'}
                      onChange={(e) => updateSetting('subtitles', 'secondary_on_top', e.target.value === 'top')}
                      className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-3 py-1.5 text-xs text-[var(--fg)] outline-none cursor-pointer"
                    >
                      <option value="top">Na górze (oryginał nad tłumaczeniem)</option>
                      <option value="bottom">Na dole (oryginał pod tłumaczeniem)</option>
                    </select>
                  }
                />

                <SettingRow
                  label="Skala wielkości czcionki podrzędnej"
                  description="Mnożnik rozmiaru czcionki dla drugiego języka"
                  control={
                    <input
                      type="number"
                      step={0.05}
                      min={0.4}
                      max={1.2}
                      value={formData.subtitles.secondary_scale}
                      onChange={(e) => updateSetting('subtitles', 'secondary_scale', parseFloat(e.target.value) || 0.8)}
                      className="form-input text-xs w-28 text-center"
                    />
                  }
                />

                <SettingRow
                  label="Przezroczystość (Alfa) tekstu podrzędnego"
                  description="Współczynnik krycia napisów oryginalnych (0.0 = przezroczysty, 1.0 = pełny)"
                  control={
                    <input
                      type="number"
                      step={0.05}
                      min={0.1}
                      max={1.0}
                      value={formData.subtitles.secondary_alpha}
                      onChange={(e) => updateSetting('subtitles', 'secondary_alpha', parseFloat(e.target.value) || 0.85)}
                      className="form-input text-xs w-28 text-center"
                    />
                  }
                />
              </SettingSection>
            </div>
          )}

          {/* TAB 6: Speech */}
          {activeTab === 'speech' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                  Rozpoznawanie mowy (Speech-to-Text)
                </h2>
                <p className="text-xs text-[var(--fg-dim)] mt-1">
                  Transkrypcja mowy na żywo z mikrofonu, modele Whisper oraz synteza audio.
                </p>
              </div>

              <SettingSection title="Główny silnik mowy">
                <SettingRow
                  label="Aktywny silnik STT"
                  description="Wybierz dostawcę transkrypcji mowy"
                  tooltipText={t('tooltips.speechTranscriptionConfig')}
                  control={
                    <select
                      value={formData.speech.active_provider}
                      onChange={(e) => updateSetting('speech', 'active_provider', e.target.value)}
                      className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-3 py-1.5 text-xs text-[var(--fg)] outline-none cursor-pointer"
                    >
                      <option value="groq_whisper">Groq Whisper Cloud (Super szybki)</option>
                      <option value="openai_whisper">OpenAI Whisper Cloud</option>
                      <option value="ChromeSpeech">Chrome Speech (Lokalny Chromium)</option>
                      <option value="WebSpeech">Web Speech API (WebView2)</option>
                      <option value="Edge">Microsoft Edge On-Device (Lokalny)</option>
                    </select>
                  }
                />

                <SettingRow
                  label="Mikrofon wejściowy"
                  description="Urządzenie audio do przechwytywania głosu"
                  control={
                    <div className="flex items-center gap-2">
                      <select
                        value={formData.speech.microphone_device_id || 'default'}
                        onChange={(e) => updateSetting('speech', 'microphone_device_id', e.target.value)}
                        className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fg)] max-w-xs"
                      >
                        <option value="default">Domyślne urządzenie systemowe</option>
                        {audioDevices.map((dev) => (
                          <option key={dev.deviceId} value={dev.deviceId}>
                            {dev.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          setIsLoadingDevices(true);
                          const devs = await getAudioInputDevices();
                          setAudioDevices(devs);
                          setIsLoadingDevices(false);
                        }}
                        className="btn-secondary !p-1.5"
                        title="Odśwież listę mikrofonów"
                      >
                        <RefreshCw size={13} className={isLoadingDevices ? 'animate-spin' : ''} />
                      </button>
                    </div>
                  }
                />

                <SettingRow
                  label="Język mowy"
                  description="Język, w którym wypowiadane są słowa"
                  control={
                    <LanguageSelect
                      value={formData.speech.language || 'pl'}
                      onChange={(lang) => updateSetting('speech', 'language', lang)}
                      className="w-36"
                    />
                  }
                />
              </SettingSection>

              <SettingSection title="Diagnostyka mikrofonu & Test mowy">
                <SettingRow
                  label="Test poziomu mikrofonu"
                  description="Sprawdź czułość i głośność podłączonego mikrofonu"
                  control={
                    <div className="flex items-center gap-3">
                      {isTestingMic && (
                        <div className="w-28 bg-[var(--bg)] h-3 rounded-full overflow-hidden border border-[var(--border)]">
                          <div
                            className="bg-emerald-500 h-full transition-all duration-75"
                            style={{ width: `${Math.min(100, micVolume)}%` }}
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={handleToggleMicTest}
                        className={`btn-secondary text-xs !py-1 !px-2.5 flex items-center gap-1.5 ${
                          isTestingMic ? 'border-amber-400 text-amber-400' : ''
                        }`}
                      >
                        <Volume2 size={13} />
                        <span>{isTestingMic ? 'Zatrzymaj test' : 'Testuj poziom'}</span>
                      </button>
                    </div>
                  }
                />

                <SettingRow
                  label="Próbna transkrypcja mowy"
                  description="Nagraj próbkę i sprawdź dokładność transkrypcji"
                  control={
                    <button
                      type="button"
                      onClick={handleToggleSttTest}
                      className={`btn-secondary text-xs !py-1 !px-2.5 flex items-center gap-1.5 ${
                        isTestingStt ? 'border-red-400 text-red-400 animate-pulse' : ''
                      }`}
                    >
                      {isTestingStt ? <Square size={13} /> : <Play size={13} />}
                      <span>{isTestingStt ? `Nagrywanie (${sttTestSeconds}s) - zakończ` : 'Nagraj i przetestuj'}</span>
                    </button>
                  }
                />

                {sttFeedback && (
                  <div
                    className={`p-3 rounded-md border text-xs mt-2 ${
                      sttFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-red-500/10 border-red-500/30 text-red-300'
                    }`}
                  >
                    <div className="font-semibold mb-0.5">{sttFeedback.title}</div>
                    <div>{sttFeedback.message}</div>
                    {sttFeedback.action && (
                      <button
                        type="button"
                        onClick={sttFeedback.action.onClick}
                        className="btn-secondary !py-1 !px-2 mt-2 text-xs"
                      >
                        {sttFeedback.action.label}
                      </button>
                    )}
                  </div>
                )}
              </SettingSection>

              <SettingSection title="Klucze i Modele STT">
                <div className="p-4 space-y-3">
                  <div>
                    <label className="text-[11px] text-[var(--fg-dim)] block mb-1">
                      Groq API Key (dla silnika Groq Whisper):
                    </label>
                    <input
                      type="password"
                      value={formData.speech.groq_api_key || ''}
                      onChange={(e) => updateSetting('speech', 'groq_api_key', e.target.value)}
                      placeholder="gsk_..."
                      className="form-input text-xs w-full font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[var(--fg-dim)] block mb-1">
                      OpenAI API Key (dla silnika OpenAI Whisper):
                    </label>
                    <input
                      type="password"
                      value={formData.speech.openai_api_key || ''}
                      onChange={(e) => updateSetting('speech', 'openai_api_key', e.target.value)}
                      placeholder="sk-..."
                      className="form-input text-xs w-full font-mono"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] text-[var(--fg-dim)]">
                        Modele Edge On-Device ({formData.speech.language || 'en-US'}):
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCheckEdgeModel()}
                          disabled={isCheckingEdgeModel}
                          className="btn-secondary !py-0.5 !px-2 text-[11px]"
                        >
                          {isCheckingEdgeModel ? 'Sprawdzanie...' : 'Sprawdź model'}
                        </button>
                        {edgeModelStatus === 'downloadable' && (
                          <button
                            type="button"
                            onClick={() => handleInstallEdgeModel()}
                            disabled={isInstallingEdgeModel}
                            className="btn-primary !py-0.5 !px-2 text-[11px]"
                          >
                            {isInstallingEdgeModel ? 'Instalacja...' : 'Pobierz model'}
                          </button>
                        )}
                      </div>
                    </div>
                    {edgeModelFeedback && (
                      <div className="text-[11px] text-[var(--fg-dim)] p-2 rounded bg-[var(--bg)] border border-[var(--border)] mt-1">
                        {edgeModelFeedback}
                      </div>
                    )}
                  </div>
                </div>
              </SettingSection>
            </div>
          )}

          {/* TAB 7: Plugins (Codex Style) */}
          {activeTab === 'plugins' && (
            activePluginDetail ? (
              <div className="space-y-6">
                {/* Breadcrumbs Navigation */}
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedPluginKey(null)}
                    className="text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer flex items-center gap-1.5 font-medium"
                  >
                    <ArrowLeft size={13} />
                    <span>Ustawienia wtyczek</span>
                  </button>
                  <ChevronRight size={13} className="text-[var(--fg-dim)]/50 shrink-0" />
                  <span className="font-semibold text-[var(--fg-heading)]">{activePluginDetail.name}</span>
                </div>

                {/* Top Header */}
                <div className="flex items-center justify-between gap-4 pt-1">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-14 h-14 rounded-2xl bg-[var(--topbar-bg)] border border-[var(--border)] flex items-center justify-center shrink-0 shadow-xs">
                      <EngineIcon
                        id={activePluginDetail.id}
                        name={activePluginDetail.name}
                        category={activePluginDetail.category}
                        size={32}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                          {activePluginDetail.name}
                        </h2>
                        {activePluginDetail.isActiveMain && (
                          <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center gap-1 shadow-2xs">
                            <Check size={11} /> Aktywny główny
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--fg-dim)] mt-0.5 flex items-center gap-2">
                        <span>{activePluginDetail.id}</span>
                        <span>•</span>
                        <span className="font-mono">{activePluginDetail.originBadge}</span>
                        <span>•</span>
                        <span>{activePluginDetail.categoryBadge}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {!activePluginDetail.isActiveMain && activePluginDetail.onSelectMain && (
                      <button
                        type="button"
                        onClick={activePluginDetail.onSelectMain}
                        className="btn-primary !py-2 !px-4 text-xs font-semibold flex items-center gap-1.5 shadow-sm"
                      >
                        <Check size={13} />
                        <span>Ustaw jako główny</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (activePluginDetail.type === 'native') {
                          handleReloadNativePlugins();
                        } else if (activePluginDetail.category === 'ocr') {
                          handleReloadOcr();
                        } else {
                          handleReloadPlugins();
                        }
                      }}
                      disabled={isReloadingNative || isReloadingPlugins || isReloadingOcr}
                      className="btn-secondary !py-2 !px-3 text-xs flex items-center gap-1.5"
                      title="Przeładuj ten moduł z dysku"
                    >
                      <RefreshCw
                        size={13}
                        className={isReloadingNative || isReloadingPlugins || isReloadingOcr ? 'animate-spin' : ''}
                      />
                      <span>Odśwież narzędzia</span>
                    </button>
                  </div>
                </div>

                {/* Section 1: Informacje */}
                <div className="space-y-2.5">
                  <div className="text-sm font-semibold text-[var(--fg-heading)]">
                    Informacje
                  </div>

                  <div className="chatgpt-card divide-y divide-[var(--border)]/35 text-xs">
                    <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                      <span className="text-[var(--fg-dim)]">Typ modułu</span>
                      <span className="font-medium text-[var(--fg)]">
                        {activePluginDetail.type === 'native'
                          ? 'Natywna biblioteka dynamiczna C-ABI (.DLL)'
                          : 'Dynamiczne rozszerzenie JavaScript (QuickJS Runtime)'}
                      </span>
                    </div>

                    <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                      <span className="text-[var(--fg-dim)]">Deweloper</span>
                      <span className="font-medium text-[var(--fg)]">{activePluginDetail.developer}</span>
                    </div>

                    <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                      <span className="text-[var(--fg-dim)]">Wersja</span>
                      <span className="font-mono text-[var(--fg)]">{activePluginDetail.version}</span>
                    </div>

                    <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                      <span className="text-[var(--fg-dim)]">Kategoria i rola</span>
                      <span className="font-medium text-[var(--fg)]">{activePluginDetail.categoryBadge}</span>
                    </div>

                    <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                      <span className="text-[var(--fg-dim)]">Ścieżka pliku</span>
                      <span className="font-mono text-[var(--fg-dim)] text-[11px] truncate" title={activePluginDetail.filePath}>
                        {activePluginDetail.filePath}
                      </span>
                    </div>

                    <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                      <span className="text-[var(--fg-dim)]">Identyfikator wtyczki</span>
                      <span className="font-mono text-[var(--accent)] font-semibold">{activePluginDetail.id}</span>
                    </div>

                    <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                      <span className="text-[var(--fg-dim)]">Obsługiwane technologie</span>
                      <span className="text-[var(--fg)] leading-relaxed">{activePluginDetail.supportedMethods}</span>
                    </div>

                    <div className="grid grid-cols-[220px_1fr] py-3.5 px-4.5 items-center">
                      <span className="text-[var(--fg-dim)]">Status weryfikacji</span>
                      <span className="font-semibold text-emerald-400 font-mono tracking-wider">
                        {activePluginDetail.verificationStatus}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Section 2: Zarządzaj wtyczką */}
                <div className="space-y-2.5">
                  <div className="text-sm font-semibold text-[var(--fg-heading)]">
                    Zarządzaj wtyczką
                  </div>

                  <div className="chatgpt-card divide-y divide-[var(--border)]/35 text-xs">
                    {/* Row 1: Główny silnik */}
                    <div className="flex items-center justify-between py-3.5 px-4.5 gap-4">
                      <div>
                        <div className="font-medium text-sm text-[var(--fg-heading)]">Główny silnik w Visiglot</div>
                        <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                          Ustaw ten moduł jako domyślny dla operacji {activePluginDetail.categoryBadge}
                        </div>
                      </div>
                      <div>
                        {activePluginDetail.isActiveMain ? (
                          <span className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5">
                            <Check size={13} /> Silnik domyślny
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={activePluginDetail.onSelectMain}
                            className="btn-secondary !py-1.5 !px-3 text-xs"
                          >
                            Ustaw jako główny
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Row 2: Stan wtyczki (Włącz / Wyłącz) */}
                    <div className="flex items-center justify-between py-3.5 px-4.5 gap-4">
                      <div>
                        <div className="font-medium text-sm text-[var(--fg-heading)]">Stan aktywności modułu</div>
                        <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                          Włącz lub tymczasowo wyłącz wtyczkę w procesie przetwarzania
                        </div>
                      </div>
                      <div>
                        <label className="switch">
                          <input
                            type="checkbox"
                            className="switch-input"
                            checked={activePluginDetail.isActiveMain || activePluginDetail.enabled}
                            onChange={(e) => {
                              if (activePluginDetail.onToggle) {
                                activePluginDetail.onToggle(e.target.checked);
                              } else if (activePluginDetail.onSelectMain) {
                                activePluginDetail.onSelectMain();
                              }
                            }}
                          />
                          <span className="switch-track" />
                        </label>
                      </div>
                    </div>

                    {/* Row 3: Przeładuj z dysku */}
                    <div className="flex items-center justify-between py-3.5 px-4.5 gap-4">
                      <div>
                        <div className="font-medium text-sm text-[var(--fg-heading)]">Przeładuj narzędzie</div>
                        <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                          Przeładuj bibliotekę lub plik JS bezpośrednio ze ścieżki dyskowej
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (activePluginDetail.type === 'native') {
                            handleReloadNativePlugins();
                          } else if (activePluginDetail.category === 'ocr') {
                            handleReloadOcr();
                          } else {
                            handleReloadPlugins();
                          }
                        }}
                        disabled={isReloadingNative || isReloadingPlugins || isReloadingOcr}
                        className="btn-secondary !py-1.5 !px-3 text-xs"
                      >
                        Odśwież narzędzia
                      </button>
                    </div>

                    {/* Row 4: Kopiuj identyfikator */}
                    <div className="flex items-center justify-between py-3.5 px-4.5 gap-4">
                      <div>
                        <div className="font-medium text-sm text-[var(--fg-heading)]">Identyfikator wtyczki</div>
                        <div className="text-xs text-[var(--fg-dim)] mt-0.5 font-mono">
                          {activePluginDetail.id}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(activePluginDetail.id);
                          setCopiedPluginId(true);
                          setTimeout(() => setCopiedPluginId(false), 2000);
                        }}
                        className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5"
                      >
                        {copiedPluginId ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                        <span>{copiedPluginId ? 'Skopiowano!' : 'Kopiuj ID'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Top Header */}
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                      Wtyczki
                    </h2>
                    <p className="text-xs text-[var(--fg-dim)] mt-0.5">
                      Zarządzaj wtyczkami, modułami C-ABI (.DLL) oraz skryptami JavaScript QuickJS.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        handleReloadNativePlugins();
                        handleReloadPlugins();
                        handleReloadOcr();
                      }}
                      disabled={isReloadingNative || isReloadingPlugins || isReloadingOcr}
                      className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5"
                      title="Przeładuj wszystkie wtyczki z dysku bez rekompilacji"
                    >
                      <RefreshCw
                        size={13}
                        className={isReloadingNative || isReloadingPlugins || isReloadingOcr ? 'animate-spin' : ''}
                      />
                      <span>
                        {isReloadingNative || isReloadingPlugins || isReloadingOcr ? 'Przeładowywanie...' : 'Przeładuj wtyczki'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Reload message alert */}
                {(nativeReloadMsg || pluginReloadMsg || ocrReloadMsg) && (
                  <div className="text-xs p-2.5 rounded-lg bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-[var(--fg-heading)] flex items-center justify-between">
                    <span>{nativeReloadMsg || pluginReloadMsg || ocrReloadMsg}</span>
                  </div>
                )}

                {/* Filter Tabs & Search Bar */}
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  {/* Category Pills */}
                  <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[var(--control-bg)]/40 border border-[var(--border)] text-xs select-none overflow-x-auto">
                    {[
                      { id: 'all' as const, label: 'Wszystkie', count: pluginCounts.total },
                      { id: 'native' as const, label: 'Natywne .DLL', count: pluginCounts.native },
                      { id: 'dynamic' as const, label: 'Dynamiczne JS', count: pluginCounts.dynamic },
                      { id: 'ocr' as const, label: 'OCR', count: pluginCounts.ocr },
                      { id: 'translator' as const, label: 'Tłumacze', count: pluginCounts.translator },
                      { id: 'speech' as const, label: 'Mowa STT', count: pluginCounts.speech },
                    ].map((tab) => {
                      const isActive = pluginCategoryFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setPluginCategoryFilter(tab.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
                            isActive
                              ? 'bg-[var(--topbar-bg)] text-[var(--fg-heading)] border border-[var(--border)] shadow-xs font-semibold'
                              : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]/40 border border-transparent'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                              isActive
                                ? 'bg-[var(--accent)]/20 text-[var(--accent)] font-bold'
                                : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                            }`}
                          >
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Search Box */}
                  <div className="relative w-64">
                    <input
                      type="text"
                      placeholder="Szukaj wtyczek..."
                      value={pluginSearchQuery}
                      onChange={(e) => setPluginSearchQuery(e.target.value)}
                      className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl bg-[var(--control-bg)]/60 border border-[var(--border)] text-[var(--fg)] placeholder-[var(--fg-dim)] outline-none focus:border-[var(--accent)] transition-all"
                    />
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none" />
                    {pluginSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setPluginSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] text-xs cursor-pointer"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>

                {/* Codex-Style List Card */}
                <div className="chatgpt-card divide-y divide-[var(--border)]/35">
                  {filteredPluginItems.length === 0 ? (
                    <div className="p-10 text-center text-xs text-[var(--fg-dim)] flex flex-col items-center justify-center gap-2">
                      <Puzzle size={28} className="opacity-30 text-[var(--fg-dim)]" />
                      <span className="font-medium">Nie znaleziono wtyczek spełniających kryteria.</span>
                      {pluginSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setPluginSearchQuery('')}
                          className="text-[var(--accent)] hover:underline mt-1"
                        >
                          Wyczyść filtr wyszukiwania
                        </button>
                      )}
                    </div>
                  ) : (
                    filteredPluginItems.map((plugin) => (
                      <div
                        key={plugin.uniqueKey}
                        className={`p-3.5 px-4.5 flex items-center justify-between gap-4 transition-colors group cursor-pointer ${
                          plugin.isActiveMain ? 'bg-[var(--accent)]/5 hover:bg-[var(--accent)]/10' : 'hover:bg-[var(--panel-hover)]/30'
                        }`}
                        onClick={() => setSelectedPluginKey(plugin.uniqueKey)}
                      >
                        {/* Left: Avatar + Title & Description */}
                        <div className="flex items-center gap-3.5 min-w-0 flex-1">
                          <div
                            className={`w-9.5 h-9.5 rounded-xl flex items-center justify-center shrink-0 border transition-all ${
                              plugin.isActiveMain
                                ? 'bg-[var(--accent)]/15 border-[var(--accent)]/35 text-[var(--accent)] shadow-xs'
                                : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] group-hover:text-[var(--fg)]'
                            }`}
                          >
                            {plugin.icon}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[13.5px] font-semibold text-[var(--fg-heading)]">
                                {plugin.name}
                              </span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)]">
                                {plugin.originBadge}
                              </span>
                              {plugin.categoryBadge && (
                                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--control-bg)]/60 text-[var(--fg-dim)]">
                                  {plugin.categoryBadge}
                                </span>
                              )}
                              {plugin.isActiveMain && (
                                <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center gap-1 shadow-2xs">
                                  <Check size={11} /> Aktywny główny
                                </span>
                              )}
                            </div>

                            <div className="text-xs text-[var(--fg-dim)] mt-0.5 leading-relaxed truncate" title={plugin.description}>
                              {plugin.description}
                            </div>
                          </div>
                        </div>

                        {/* Right: Actions */}
                        <div
                          className="flex items-center gap-3 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {!plugin.isActiveMain && plugin.onSelectMain && (
                            <button
                              type="button"
                              onClick={plugin.onSelectMain}
                              className="btn-secondary !py-1 !px-2.5 text-xs text-[var(--fg-dim)] hover:text-[var(--fg)] opacity-75 group-hover:opacity-100 transition-opacity"
                            >
                              Ustaw jako główny
                            </button>
                          )}

                          {/* Switch Toggle */}
                          <label
                            className="switch"
                            title={
                              plugin.isActiveMain
                                ? 'Wtyczka aktywna jako główny silnik'
                                : 'Kliknij, aby aktywować wtyczkę jako główną'
                            }
                          >
                            <input
                              type="checkbox"
                              className="switch-input"
                              checked={plugin.isActiveMain || plugin.enabled}
                              onChange={(e) => {
                                if (plugin.onToggle) {
                                  plugin.onToggle(e.target.checked);
                                } else if (plugin.onSelectMain) {
                                  plugin.onSelectMain();
                                }
                              }}
                            />
                            <span className="switch-track" />
                          </label>

                          {/* Chevron right - opens details */}
                          <button
                            type="button"
                            onClick={() => setSelectedPluginKey(plugin.uniqueKey)}
                            className="p-1 text-[var(--fg-dim)]/40 group-hover:text-[var(--fg)] transition-all group-hover:translate-x-0.5 cursor-pointer"
                            title="Pokaż szczegóły wtyczki"
                          >
                            <ChevronRight size={16} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )
          )}

          {/* TAB 8: Diagnostics */}
          {activeTab === 'diagnostics' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                  Diagnostyka i Logi
                </h2>
                <p className="text-xs text-[var(--fg-dim)] mt-1">
                  Dziennik zdarzeń w czasie rzeczywistym, diagnostyka systemu oraz narzędzia konserwacji.
                </p>
              </div>

              <SettingSection title="Dziennik zdarzeń i Logi">
                <SettingRow
                  label="Podgląd Dziennika Zdarzeń (Log Viewer)"
                  description="Przeglądaj szczegółowe logi operacji OCR, tłumaczeń i połączeń API"
                  tooltipText={t('tooltips.logsDiagnostics')}
                  control={
                    <button
                      type="button"
                      onClick={onOpenLogViewer}
                      className="btn-primary flex items-center gap-1.5 text-xs py-1.5 px-3"
                    >
                      <ScrollText size={14} />
                      <span>Otwórz Log Viewer</span>
                    </button>
                  }
                />

                <SettingRow
                  label="Katalog plików logów"
                  description="Otwórz folder na dysku z trwałymi plikami dziennika aplikacji"
                  control={
                    <button
                      type="button"
                      onClick={() => api.openLogsFolder()}
                      className="btn-secondary flex items-center gap-1.5 text-xs py-1.5 px-3"
                    >
                      <FolderOpen size={14} />
                      <span>Otwórz Folder</span>
                    </button>
                  }
                />
              </SettingSection>

              <SettingSection title="Konserwacja aplikacji">
                <SettingRow
                  label="Przywróć ustawienia fabryczne"
                  description="Resetuje całą konfigurację programu do wartości początkowych"
                  control={
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm('Czy na pewno chcesz przywrócić wszystkie ustawienia do wartości domyślnych?')) {
                          handleReset();
                        }
                      }}
                      className="btn-secondary !text-red-400 hover:!border-red-400/50 text-xs py-1.5 px-3"
                    >
                      Przywróć domyślne
                    </button>
                  }
                />

                <SettingRow
                  label="Środowisko i Wersja"
                  description="Architektura aplikacji Visiglot Desktop"
                  control={
                    <span className="pill calm text-xs px-2.5 py-1 rounded font-mono font-medium">
                      Visiglot Desktop (Tauri 2 + Rust)
                    </span>
                  }
                />
              </SettingSection>
            </div>
          )}
        </div>
      </div>

      {/* Language Presets Modal */}
      <LanguagePresetsModal
        isOpen={showLanguagePresetsModal}
        onClose={() => setShowLanguagePresetsModal(false)}
        currentFrom={formData.translation.source_language}
        currentTo={formData.translation.target_language}
        presets={languagePresets}
        onSelectPreset={(preset) => {
          updateSection('translation', {
            source_language: preset.from,
            target_language: preset.to,
          });
        }}
      />
    </div>
  );
};
