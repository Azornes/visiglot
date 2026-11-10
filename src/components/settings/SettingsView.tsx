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
  Globe,
  ArrowRight,
  Eye,
  EyeOff,
  CheckCircle2,
  XCircle,
  Download,
  ChevronDown,
  X,
  Bell,
  Lightbulb,
  ShieldCheck,
  Server,
  Layers,
  Zap,
  Star,
} from 'lucide-react';
import type { AppSettings, GrokWebStatus, NativePluginInfo, RegexRule, TextCleanSettings, LlmSettings, TtsSettings, ModelStatus, ModelDownloadProgress, PluginTestResult } from '../../types';
import { api } from '../../api/tauri';
import { speakText, cancelSpeech, getWebSpeechVoices } from '../../utils/speech';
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
import { HotkeyRecorder } from '../common/HotkeyRecorder';
import {
  buildTranslationSelectGroups,
  buildSpeechSelectGroups,
  buildOcrSelectGroups,
  buildTtsSelectGroups,
  buildLlmPresetSelectGroups,
  canonicalizeOcrId,
  cleanPluginName,
  areOcrIdsEquivalent,
  getPluginExecutionMethod,
  type PluginExecutionMethod,
} from '../../utils/engineCategories';
import { useTranslation, changeLanguage, SUPPORTED_LOCALES, normalizeLocale } from '../../i18n';
import { getLocaleFlagIcon } from '../FlagIcons';
import { soundEffects } from '../../utils/soundEffects';
import { HelpTip } from '../common/HelpTip';
import { ModelStatusCard } from '../common/ModelStatusCard';
import { PathInput } from '../common/PathInput';
import { LogViewerModal } from '../common/LogViewerModal';
import { LanguagePresetsModal } from '../ocr/LanguagePresetsModal';
import { loadLanguagePresets, type LanguagePreset } from '../../utils/languages';
import {
  setSettingField,
  switchLlmProvider,
  resetLlmProviderToDefault,
  extractLlmProfile,
  type SettingsSectionKey,
} from '../../utils/settings';
import { ThemePickerDropdown } from './ThemePickerDropdown';
import { FontPickerDropdown, FontStylePickerDropdown, type FontStyleOption } from './FontPickerDropdown';
import { ColorPresetDropdown } from './ColorPresetDropdown';
import { PixelNumberInput } from './PixelNumberInput';
import type { SystemFontFamily } from '../../types';
import {
  THEME_PRESETS,
  ACCENT_PRESETS,
  BG_PRESETS,
  FG_PRESETS,
  applyThemeToDom,
  exportThemeConfig,
  getPresetPalette,
  DEFAULT_ADVANCED_UI_SETTINGS,
  isAdvancedUiCustomized,
  type ThemePresetId,
} from '../../utils/themeEngine';

export type SettingsTabId =
  | 'general'
  | 'appearance'
  | 'hotkeys'
  | 'ocr'
  | 'translation'
  | 'llm'
  | 'speech'
  | 'tts'
  | 'subtitles'
  | 'plugins'
  | 'diagnostics';

const DEFAULT_TTS_SETTINGS: TtsSettings = {
  active_provider: 'web_speech',
  voice: 'default',
  speed: 1.0,
  pitch: 1.0,
  volume: 1.0,
  auto_read_ocr: false,
  auto_read_translation: false,
  auto_read_clipboard: false,
  openai_api_key: '',
  openai_model: 'tts-1',
  openai_voice: 'alloy',
  custom_endpoint: '',
  custom_model: '',
  piper_voice: 'pl_PL-gosia-medium',
  piper_models_dir: '',
  pocket_tier: '18.2m',
  pocket_models_dir: '',
};

const DEFAULT_LLM_SETTINGS: LlmSettings = {
  api_url: 'https://api.openai.com/v1',
  api_key: '',
  model: 'gpt-4o-mini',
  translation_model: 'gpt-4o-mini',
  vision_model: 'gpt-4o',
  audio_model: 'whisper-1',
  tts_model: 'tts-1',
  chat_model: 'gpt-4o-mini',
  temperature: 0.3,
  max_tokens: 2048,
  system_prompt: '',
  provider_preset: 'openai',
  providers: {},
};

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onOpenLogViewer?: () => void;
}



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
  <div className={`chatgpt-setting-row ${!description ? 'is-compact' : ''}`}>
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

  const [formData, setFormData] = useState<AppSettings>(() => ({
    ...settings,
    llm: {
      ...DEFAULT_LLM_SETTINGS,
      ...(settings.llm || {}),
      api_url: settings.llm?.api_url || settings.translation?.openai_api_url || DEFAULT_LLM_SETTINGS.api_url,
      api_key: settings.llm?.api_key || settings.translation?.openai_api_key || '',
      model: settings.llm?.model || settings.translation?.openai_model || DEFAULT_LLM_SETTINGS.model,
      translation_model: settings.llm?.translation_model || settings.translation?.openai_model || DEFAULT_LLM_SETTINGS.translation_model,
    },
    tts: {
      ...DEFAULT_TTS_SETTINGS,
      ...(settings.tts || {}),
    },
  }));
  const [activeTab, setActiveTab] = useState<SettingsTabId>('appearance');
  const [searchQuery, setSearchQuery] = useState('');
  const [savedSuccess, setSavedSuccess] = useState(false);

  const [currentPreset, setCurrentPreset] = useState<ThemePresetId>(() => {
    const raw = (settings.ui?.theme_preset as ThemePresetId) || (localStorage.getItem('ocr_theme_preset') as ThemePresetId) || 'visiglot';
    return (raw as string) === 'paper' ? 'visiglot' : raw;
  });
  const [currentAccent, setCurrentAccent] = useState<string>(() => {
    return settings.ui?.accent_color || localStorage.getItem('ocr_accent') || '#d97757';
  });
  const [currentBg, setCurrentBg] = useState<string>(() => {
    if (settings.ui?.bg_color) return settings.ui.bg_color;
    const stored = localStorage.getItem('ocr_bg');
    if (stored) return stored;
    const isLight = settings.ui?.theme === 'light';
    return isLight ? '#faf9f5' : '#191918';
  });
  const [currentFg, setCurrentFg] = useState<string>(() => {
    if (settings.ui?.fg_color) return settings.ui.fg_color;
    const stored = localStorage.getItem('ocr_fg');
    if (stored) return stored;
    const isLight = settings.ui?.theme === 'light';
    return isLight ? '#1f1e1b' : '#faf9f5';
  });
  const [isAdvancedAppearanceOpen, setIsAdvancedAppearanceOpen] = useState(false);

  const currentPresetObj = useMemo(
    () => THEME_PRESETS.find((p) => p.id === currentPreset) || THEME_PRESETS[0],
    [currentPreset]
  );
  const currentPresetPalette = useMemo(() => {
    const effectiveMode: 'dark' | 'light' =
      formData.ui.theme === 'light'
        ? 'light'
        : formData.ui.theme === 'dark'
          ? 'dark'
          : typeof window !== 'undefined' &&
              window.matchMedia &&
              window.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light';
    return getPresetPalette(currentPresetObj, effectiveMode);
  }, [currentPresetObj, formData.ui.theme]);

  // Derived values for separate Light and Dark modes
  const lightPreset: ThemePresetId = useMemo(() => {
    return (formData.ui.light_theme_preset as ThemePresetId) || (formData.ui.theme_preset as ThemePresetId) || 'visiglot';
  }, [formData.ui.light_theme_preset, formData.ui.theme_preset]);

  const darkPreset: ThemePresetId = useMemo(() => {
    return (formData.ui.dark_theme_preset as ThemePresetId) || (formData.ui.theme_preset as ThemePresetId) || 'visiglot';
  }, [formData.ui.dark_theme_preset, formData.ui.theme_preset]);

  const lightPresetObj = useMemo(
    () => THEME_PRESETS.find((p) => p.id === lightPreset) || THEME_PRESETS[0],
    [lightPreset]
  );
  const darkPresetObj = useMemo(
    () => THEME_PRESETS.find((p) => p.id === darkPreset) || THEME_PRESETS[0],
    [darkPreset]
  );

  const lightPresetPalette = useMemo(() => getPresetPalette(lightPresetObj, 'light'), [lightPresetObj]);
  const darkPresetPalette = useMemo(() => getPresetPalette(darkPresetObj, 'dark'), [darkPresetObj]);

  const lightAccent = formData.ui.light_accent_color || lightPresetPalette.accent;
  const lightBg = formData.ui.light_bg_color || lightPresetPalette.bg;
  const lightFg = formData.ui.light_fg_color || lightPresetPalette.fgHeading;
  const lightFont = formData.ui.light_font_family || formData.ui.font_family || 'system';

  const darkAccent = formData.ui.dark_accent_color || darkPresetPalette.accent;
  const darkBg = formData.ui.dark_bg_color || darkPresetPalette.bg;
  const darkFg = formData.ui.dark_fg_color || darkPresetPalette.fgHeading;
  const darkFont = formData.ui.dark_font_family || formData.ui.font_family || 'system';

  const prevSettingsUiRef = useRef<AppSettings['ui'] | undefined>(settings.ui);

  // Temporary drag preview state for font sliders (defers global UI scaling until slider is released)
  const [uiSizePreview, setUiSizePreview] = useState<number | null>(null);
  const [codeSizePreview, setCodeSizePreview] = useState<number | null>(null);

  const uiSizePreviewRef = useRef<number | null>(null);
  const codeSizePreviewRef = useRef<number | null>(null);
  uiSizePreviewRef.current = uiSizePreview;
  codeSizePreviewRef.current = codeSizePreview;

  // Synchronize internal appearance state when settings.ui changes externally (e.g. sidebar theme toggle)
  useEffect(() => {
    const prevUi = prevSettingsUiRef.current;
    prevSettingsUiRef.current = settings.ui;

    if (!settings.ui || !prevUi) return;

    const themeChanged = settings.ui.theme !== prevUi.theme;
    const presetChanged = settings.ui.theme_preset !== prevUi.theme_preset;
    const lightPresetChanged = settings.ui.light_theme_preset !== prevUi.light_theme_preset;
    const darkPresetChanged = settings.ui.dark_theme_preset !== prevUi.dark_theme_preset;
    const accentChanged = settings.ui.accent_color !== prevUi.accent_color;
    const lightAccentChanged = settings.ui.light_accent_color !== prevUi.light_accent_color;
    const darkAccentChanged = settings.ui.dark_accent_color !== prevUi.dark_accent_color;
    const bgChanged = settings.ui.bg_color !== prevUi.bg_color;
    const lightBgChanged = settings.ui.light_bg_color !== prevUi.light_bg_color;
    const darkBgChanged = settings.ui.dark_bg_color !== prevUi.dark_bg_color;
    const fgChanged = settings.ui.fg_color !== prevUi.fg_color;
    const lightFgChanged = settings.ui.light_fg_color !== prevUi.light_fg_color;
    const darkFgChanged = settings.ui.dark_fg_color !== prevUi.dark_fg_color;
    const fontChanged = settings.ui.font_family !== prevUi.font_family;
    const lightFontChanged = settings.ui.light_font_family !== prevUi.light_font_family;
    const darkFontChanged = settings.ui.dark_font_family !== prevUi.dark_font_family;
    const styleChanged = settings.ui.ui_font_style !== prevUi.ui_font_style;
    const sizeChanged = settings.ui.ui_font_size !== prevUi.ui_font_size;
    const codeSizeChanged = settings.ui.code_font_size !== prevUi.code_font_size;
    const contrastChanged = settings.ui.contrast !== prevUi.contrast;
    const separateChanged = settings.ui.separate_light_dark !== prevUi.separate_light_dark;

    if (
      themeChanged ||
      presetChanged ||
      lightPresetChanged ||
      darkPresetChanged ||
      accentChanged ||
      lightAccentChanged ||
      darkAccentChanged ||
      bgChanged ||
      lightBgChanged ||
      darkBgChanged ||
      fgChanged ||
      lightFgChanged ||
      darkFgChanged ||
      fontChanged ||
      lightFontChanged ||
      darkFontChanged ||
      styleChanged ||
      sizeChanged ||
      codeSizeChanged ||
      contrastChanged ||
      separateChanged
    ) {
      const incomingTheme = settings.ui.theme || 'dark';
      const activePresetId =
        (settings.ui.theme_preset as ThemePresetId) ||
        currentPreset ||
        'visiglot';
      const preset = THEME_PRESETS.find((p) => p.id === activePresetId) || THEME_PRESETS[0];
      const effectiveMode: 'dark' | 'light' =
        incomingTheme === 'light'
          ? 'light'
          : incomingTheme === 'dark'
            ? 'dark'
            : typeof window !== 'undefined' &&
                window.matchMedia &&
                window.matchMedia('(prefers-color-scheme: dark)').matches
              ? 'dark'
              : 'light';
      const palette = getPresetPalette(preset, effectiveMode);

      setCurrentPreset(activePresetId);
      setCurrentAccent(settings.ui.accent_color || palette.accent);
      setCurrentBg(settings.ui.bg_color || palette.bg);
      setCurrentFg(settings.ui.fg_color || palette.fgHeading);

      setFormData((prev) => ({
        ...prev,
        ui: {
          ...prev.ui,
          ...settings.ui,
          theme: incomingTheme,
          theme_preset: activePresetId,
          accent_color: settings.ui.accent_color || palette.accent,
          bg_color: settings.ui.bg_color || palette.bg,
          fg_color: settings.ui.fg_color || palette.fgHeading,
        },
      }));
    }
  }, [settings.ui, currentPreset]);

  // Persistent Settings Sidebar Width with clamp and localStorage
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('visiglot_settings_sidebar_width');
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= 230 && parsed <= 450) {
          return parsed;
        }
      }
    } catch {}
    return 280;
  });

  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [isResizerHovered, setIsResizerHovered] = useState(false);
  const resizeStartXRef = useRef(0);
  const resizeStartWidthRef = useRef(280);

  const handleResizerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResizingSidebar(true);
    resizeStartXRef.current = e.clientX;
    resizeStartWidthRef.current = sidebarWidth;
    document.body.classList.add('resizing-sidebar');
  };

  const handleResizerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSidebarWidth((w) => Math.max(230, w - 10));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSidebarWidth((w) => Math.min(450, w + 10));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSidebarWidth(280);
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem('visiglot_settings_sidebar_width', String(sidebarWidth));
    } catch {}
  }, [sidebarWidth]);

  useEffect(() => {
    if (!isResizingSidebar) return;

    const isRtl = document.documentElement.dir === 'rtl';

    const handlePointerMove = (e: PointerEvent) => {
      const rawDeltaX = e.clientX - resizeStartXRef.current;
      const deltaX = isRtl ? -rawDeltaX : rawDeltaX;
      const newWidth = Math.max(230, Math.min(450, resizeStartWidthRef.current + deltaX));
      setSidebarWidth(newWidth);
    };

    const handlePointerUp = () => {
      setIsResizingSidebar(false);
      document.body.classList.remove('resizing-sidebar');
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isResizingSidebar]);

  const [themeFeedback, setThemeFeedback] = useState<{
    type: 'copy' | 'export' | 'copy-light' | 'copy-dark' | 'export-light' | 'export-dark';
    message: string;
  } | null>(null);
  const themeFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [systemFonts, setSystemFonts] = useState<string[]>([]);
  const [systemFontFamilies, setSystemFontFamilies] = useState<SystemFontFamily[]>([]);

  useEffect(() => {
    api.getSystemFontFamilies().then((families) => {
      if (families && families.length > 0) {
        setSystemFontFamilies(families);
        setSystemFonts(families.map((f) => f.name));
      } else {
        api.getSystemFonts().then((fonts) => {
          if (fonts && fonts.length > 0) {
            setSystemFonts(fonts);
          }
        });
      }
    });
  }, []);

  const getStylesForFamily = (familyName: string): FontStyleOption[] => {
    const clean = (familyName || 'system').replace(/['"]/g, '').split(',')[0].trim();
    if (clean === 'system') {
      const segoe = systemFontFamilies.find((f) => f.name.toLowerCase() === 'segoe ui');
      if (segoe && segoe.styles.length > 0) {
        return segoe.styles.map((s) => ({
          label: s.name,
          value: s.name,
          weight: s.weight,
          style: s.style,
        }));
      }
      return [
        { label: 'Regular', value: 'Regular', weight: 400, style: 'normal' },
        { label: 'Italic', value: 'Italic', weight: 400, style: 'italic' },
        { label: 'Semibold', value: 'Semibold', weight: 600, style: 'normal' },
        { label: 'Bold', value: 'Bold', weight: 700, style: 'normal' },
      ];
    }

    const matched = systemFontFamilies.find((f) => f.name.toLowerCase() === clean.toLowerCase());
    if (matched && matched.styles.length > 0) {
      return matched.styles.map((s) => ({
        label: s.name,
        value: s.name,
        weight: s.weight,
        style: s.style,
      }));
    }

    if (systemFontFamilies.length > 0) {
      return [
        { label: 'Regular', value: 'Regular', weight: 400, style: 'normal' },
      ];
    }

    return [
      { label: 'Regular', value: 'Regular', weight: 400, style: 'normal' },
      { label: 'Italic', value: 'Italic', weight: 400, style: 'italic' },
      { label: 'Bold', value: 'Bold', weight: 700, style: 'normal' },
    ];
  };

  const showThemeFeedback = (
    type: 'copy' | 'export' | 'copy-light' | 'copy-dark' | 'export-light' | 'export-dark',
    message: string
  ) => {
    if (themeFeedbackTimerRef.current) {
      clearTimeout(themeFeedbackTimerRef.current);
    }
    setThemeFeedback({ type, message });
    themeFeedbackTimerRef.current = setTimeout(() => {
      setThemeFeedback(null);
    }, 2200);
  };

  useEffect(() => {
    return () => {
      if (themeFeedbackTimerRef.current) {
        clearTimeout(themeFeedbackTimerRef.current);
      }
    };
  }, []);

  const accentPickerRef = useRef<HTMLInputElement>(null);
  const bgPickerRef = useRef<HTMLInputElement>(null);
  const fgPickerRef = useRef<HTMLInputElement>(null);

  const lightAccentPickerRef = useRef<HTMLInputElement>(null);
  const lightBgPickerRef = useRef<HTMLInputElement>(null);
  const lightFgPickerRef = useRef<HTMLInputElement>(null);

  const darkAccentPickerRef = useRef<HTMLInputElement>(null);
  const darkBgPickerRef = useRef<HTMLInputElement>(null);
  const darkFgPickerRef = useRef<HTMLInputElement>(null);

  const openColorPicker = (ref: React.RefObject<HTMLInputElement | null>, initialColor?: string) => {
    if (ref.current) {
      if (initialColor && /^#[0-9a-fA-F]{6}$/i.test(initialColor)) {
        ref.current.value = initialColor;
      }
      if (typeof (ref.current as any).showPicker === 'function') {
        try {
          (ref.current as any).showPicker();
        } catch {
          ref.current.click();
        }
      } else {
        ref.current.click();
      }
    }
  };

  type PluginCategoryFilter = 'all' | 'ocr' | 'translator' | 'speech' | 'tts';
  const [pluginCategoryFilter, setPluginCategoryFilter] = useState<PluginCategoryFilter>('all');
  type PluginFormatFilter = 'all' | 'native' | 'dynamic' | 'builtin';
  const [pluginFormatFilter, setPluginFormatFilter] = useState<PluginFormatFilter>('all');
  type PluginMethodFilter = 'all' | 'local' | 'api' | 'scraper' | 'llm';
  const [pluginMethodFilter, setPluginMethodFilter] = useState<PluginMethodFilter>('all');
  const [onlyEnabledPlugins, setOnlyEnabledPlugins] = useState(false);
  const [pluginSearchQuery, setPluginSearchQuery] = useState('');
  const [selectedPluginKey, setSelectedPluginKey] = useState<string | null>(null);
  const [copiedPluginId, setCopiedPluginId] = useState(false);
  const [showPluginConfigSecret, setShowPluginConfigSecret] = useState(false);
  const [testingPluginId, setTestingPluginId] = useState<string | null>(null);
  const [pluginTestResults, setPluginTestResults] = useState<Record<string, PluginTestResult>>({});

  const handleTestPluginHealth = async (plugin: { id: string; category: 'ocr' | 'translator' | 'speech' | 'tts' }) => {
    setTestingPluginId(plugin.id);
    try {
      const res = await api.testPluginHealth(plugin.category, plugin.id);
      setPluginTestResults((prev) => ({ ...prev, [plugin.id]: res }));
      if (res.ok) {
        soundEffects.playSuccessChime();
      } else {
        soundEffects.playErrorTone();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err || 'Błąd testu wtyczki');
      setPluginTestResults((prev) => ({
        ...prev,
        [plugin.id]: {
          ok: false,
          duration_ms: 0,
          message: msg,
        },
      }));
      soundEffects.playErrorTone();
    } finally {
      setTestingPluginId(null);
    }
  };

  const [isPluginLogViewerOpen, setIsPluginLogViewerOpen] = useState(false);
  const [pluginLogsFilter, setPluginLogsFilter] = useState('');

  const [isMethodMenuOpen, setIsMethodMenuOpen] = useState(false);
  const [isFormatMenuOpen, setIsFormatMenuOpen] = useState(false);
  const methodMenuRef = useRef<HTMLDivElement>(null);
  const formatMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (methodMenuRef.current && !methodMenuRef.current.contains(e.target as Node)) {
        setIsMethodMenuOpen(false);
      }
      if (formatMenuRef.current && !formatMenuRef.current.contains(e.target as Node)) {
        setIsFormatMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMethodMenuOpen(false);
        setIsFormatMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    setShowPluginConfigSecret(false);
  }, [selectedPluginKey]);

  useEffect(() => {
    applyThemeToDom(formData.ui);
  }, []);

  const handleModeSelect = useCallback(
    (mode: 'system' | 'light' | 'dark') => {
      const effectiveMode: 'dark' | 'light' =
        mode === 'light'
          ? 'light'
          : mode === 'dark'
            ? 'dark'
            : typeof window !== 'undefined' &&
                window.matchMedia &&
                window.matchMedia('(prefers-color-scheme: dark)').matches
              ? 'dark'
              : 'light';

      if (formData.ui.separate_light_dark) {
        const nextUi = {
          ...formData.ui,
          theme: mode,
        };
        applyThemeToDom(nextUi);
        prevSettingsUiRef.current = nextUi;
        setFormData((prev) => {
          const next = { ...prev, ui: nextUi };
          onUpdateSettings(next);
          return next;
        });
        return;
      }

      const activePresetId = (formData.ui.theme_preset as ThemePresetId) || currentPreset || 'visiglot';
      const preset = THEME_PRESETS.find((p) => p.id === activePresetId) || THEME_PRESETS[0];
      const palette = getPresetPalette(preset, effectiveMode);

      setCurrentAccent(palette.accent);
      setCurrentBg(palette.bg);
      setCurrentFg(palette.fgHeading);

      const nextUi = {
        ...formData.ui,
        theme: mode,
        theme_preset: activePresetId,
        accent_color: palette.accent,
        bg_color: palette.bg,
        fg_color: palette.fgHeading,
      };
      applyThemeToDom(nextUi);
      prevSettingsUiRef.current = nextUi;

      setFormData((prev) => {
        const next = { ...prev, ui: nextUi };
        onUpdateSettings(next);
        return next;
      });
    },
    [formData.ui, currentPreset, onUpdateSettings]
  );

  const handleAccentChange = (accent: string) => {
    setCurrentAccent(accent);
    const nextUi = { ...formData.ui, accent_color: accent };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleBgChange = (bg: string) => {
    setCurrentBg(bg);
    const nextUi = { ...formData.ui, bg_color: bg };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleFgChange = (fg: string) => {
    setCurrentFg(fg);
    const nextUi = { ...formData.ui, fg_color: fg };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handlePresetChange = (preset: ThemePresetId) => {
    setCurrentPreset(preset);
    const matched = THEME_PRESETS.find((p) => p.id === preset);
    if (matched) {
      const currentMode = formData.ui.theme || 'dark';
      const effectiveMode: 'dark' | 'light' =
        currentMode === 'light'
          ? 'light'
          : currentMode === 'dark'
            ? 'dark'
            : typeof window !== 'undefined' &&
                window.matchMedia &&
                window.matchMedia('(prefers-color-scheme: dark)').matches
              ? 'dark'
              : 'light';

      const palette = getPresetPalette(matched, effectiveMode);

      setCurrentAccent(palette.accent);
      setCurrentBg(palette.bg);
      setCurrentFg(palette.fgHeading);

      const nextUi = {
        ...formData.ui,
        theme: currentMode,
        theme_preset: preset,
        accent_color: palette.accent,
        bg_color: palette.bg,
        fg_color: palette.fgHeading,
      };
      applyThemeToDom(nextUi);
      prevSettingsUiRef.current = nextUi;
      setFormData((prev) => {
        const next = { ...prev, ui: nextUi };
        onUpdateSettings(next);
        return next;
      });
    }
  };

  const handleLightPresetChange = (preset: ThemePresetId) => {
    const matched = THEME_PRESETS.find((p) => p.id === preset);
    if (!matched) return;
    const pal = getPresetPalette(matched, 'light');
    const nextUi: AppSettings['ui'] = {
      ...formData.ui,
      light_theme_preset: preset,
      light_accent_color: pal.accent,
      light_bg_color: pal.bg,
      light_fg_color: pal.fgHeading,
    };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleLightAccentChange = (accent: string) => {
    const nextUi: AppSettings['ui'] = { ...formData.ui, light_accent_color: accent };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleLightBgChange = (bg: string) => {
    const nextUi: AppSettings['ui'] = { ...formData.ui, light_bg_color: bg };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleLightFgChange = (fg: string) => {
    const nextUi: AppSettings['ui'] = { ...formData.ui, light_fg_color: fg };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleLightFontChange = (font: string) => {
    const nextUi: AppSettings['ui'] = { ...formData.ui, light_font_family: font };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleDarkPresetChange = (preset: ThemePresetId) => {
    const matched = THEME_PRESETS.find((p) => p.id === preset);
    if (!matched) return;
    const pal = getPresetPalette(matched, 'dark');
    const nextUi: AppSettings['ui'] = {
      ...formData.ui,
      dark_theme_preset: preset,
      dark_accent_color: pal.accent,
      dark_bg_color: pal.bg,
      dark_fg_color: pal.fgHeading,
    };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleDarkAccentChange = (accent: string) => {
    const nextUi: AppSettings['ui'] = { ...formData.ui, dark_accent_color: accent };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleDarkBgChange = (bg: string) => {
    const nextUi: AppSettings['ui'] = { ...formData.ui, dark_bg_color: bg };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleDarkFgChange = (fg: string) => {
    const nextUi: AppSettings['ui'] = { ...formData.ui, dark_fg_color: fg };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleDarkFontChange = (font: string) => {
    const nextUi: AppSettings['ui'] = { ...formData.ui, dark_font_family: font };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleFontFamilyChange = (font: string) => {
    const familyStyles = getStylesForFamily(font);
    const currentStyle = formData.ui.ui_font_style || '';
    const hasCurrent = familyStyles.some(
      (s) =>
        s.value.toLowerCase() === currentStyle.toLowerCase() ||
        s.label.toLowerCase() === currentStyle.toLowerCase()
    );
    const nextStyle = hasCurrent ? currentStyle : (familyStyles[0]?.value || 'Regular');

    let nextContentStyle = formData.ui.content_font_style;
    if (formData.ui.content_font === 'same_as_ui') {
      const hasContentStyle = familyStyles.some(
        (s) =>
          s.value.toLowerCase() === (formData.ui.content_font_style || '').toLowerCase() ||
          s.label.toLowerCase() === (formData.ui.content_font_style || '').toLowerCase()
      );
      if (!hasContentStyle) {
        nextContentStyle = familyStyles[0]?.value || 'Regular';
      }
    }

    const nextUi = {
      ...formData.ui,
      font_family: font,
      ui_font_style: nextStyle,
      ...(nextContentStyle ? { content_font_style: nextContentStyle } : {}),
    };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleUiFontSizeChange = (size: number) => {
    const validSize = Math.max(10, Math.min(24, size || 14));
    const nextUi = { ...formData.ui, ui_font_size: validSize };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleCodeFontSizeChange = (size: number) => {
    const validSize = Math.max(8, Math.min(22, size || 12));
    const nextUi = { ...formData.ui, code_font_size: validSize };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

    const handleUiSliderPointerDown = () => {
    const onPointerUp = () => {
      window.removeEventListener('pointerup', onPointerUp);
      if (uiSizePreviewRef.current !== null) {
        handleUiFontSizeChange(uiSizePreviewRef.current);
        setUiSizePreview(null);
      }
    };
    window.addEventListener('pointerup', onPointerUp);
  };

  const handleCodeSliderPointerDown = () => {
    const onPointerUp = () => {
      window.removeEventListener('pointerup', onPointerUp);
      if (codeSizePreviewRef.current !== null) {
        handleCodeFontSizeChange(codeSizePreviewRef.current);
        setCodeSizePreview(null);
      }
    };
    window.addEventListener('pointerup', onPointerUp);
  };

  const handleMotionChange = (motion: 'system' | 'enabled' | 'disabled') => {
    const nextUi = { ...formData.ui, reduce_motion: motion };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleSeparateLightDarkChange = (val: boolean) => {
    let nextUi: AppSettings['ui'] = {
      ...formData.ui,
      separate_light_dark: val,
    };

    if (val) {
      const currentMode = formData.ui.theme || 'dark';
      const isCurrentlyLight = currentMode === 'light';

      const lp = (formData.ui.light_theme_preset as ThemePresetId) || (formData.ui.theme_preset as ThemePresetId) || 'visiglot';
      const dp = (formData.ui.dark_theme_preset as ThemePresetId) || (formData.ui.theme_preset as ThemePresetId) || 'visiglot';

      const lpObj = THEME_PRESETS.find((p) => p.id === lp) || THEME_PRESETS[0];
      const dpObj = THEME_PRESETS.find((p) => p.id === dp) || THEME_PRESETS[0];

      const lpPal = getPresetPalette(lpObj, 'light');
      const dpPal = getPresetPalette(dpObj, 'dark');

      nextUi = {
        ...nextUi,
        light_theme_preset: lp,
        dark_theme_preset: dp,
        light_accent_color: formData.ui.light_accent_color || (isCurrentlyLight ? formData.ui.accent_color : lpPal.accent) || lpPal.accent,
        light_bg_color: formData.ui.light_bg_color || (isCurrentlyLight ? formData.ui.bg_color : lpPal.bg) || lpPal.bg,
        light_fg_color: formData.ui.light_fg_color || (isCurrentlyLight ? formData.ui.fg_color : lpPal.fgHeading) || lpPal.fgHeading,
        light_font_family: formData.ui.light_font_family || formData.ui.font_family || 'system',
        dark_accent_color: formData.ui.dark_accent_color || (!isCurrentlyLight ? formData.ui.accent_color : dpPal.accent) || dpPal.accent,
        dark_bg_color: formData.ui.dark_bg_color || (!isCurrentlyLight ? formData.ui.bg_color : dpPal.bg) || dpPal.bg,
        dark_fg_color: formData.ui.dark_fg_color || (!isCurrentlyLight ? formData.ui.fg_color : dpPal.fgHeading) || dpPal.fgHeading,
        dark_font_family: formData.ui.dark_font_family || formData.ui.font_family || 'system',
      };
    }

    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleUiFontStyleChange = (style: string) => {
    const nextUi = { ...formData.ui, ui_font_style: style };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleContentFontChange = (font: string) => {
    const resolvedFamily = font === 'same_as_ui' ? (formData.ui.font_family || 'system') : font;
    const familyStyles = getStylesForFamily(resolvedFamily);
    const currentStyle = formData.ui.content_font_style || '';
    const hasCurrent = familyStyles.some(
      (s) =>
        s.value.toLowerCase() === currentStyle.toLowerCase() ||
        s.label.toLowerCase() === currentStyle.toLowerCase()
    );
    const nextStyle = hasCurrent ? currentStyle : (familyStyles[0]?.value || 'Regular');
    const nextUi = { ...formData.ui, content_font: font, content_font_style: nextStyle };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleContentFontStyleChange = (style: string) => {
    const nextUi = { ...formData.ui, content_font_style: style };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleCodeFontChange = (font: string) => {
    const familyStyles = getStylesForFamily(font);
    const currentStyle = formData.ui.code_font_style || '';
    const hasCurrent = familyStyles.some(
      (s) =>
        s.value.toLowerCase() === currentStyle.toLowerCase() ||
        s.label.toLowerCase() === currentStyle.toLowerCase()
    );
    const nextStyle = hasCurrent ? currentStyle : (familyStyles[0]?.value || 'Regular');
    const nextUi = { ...formData.ui, code_font: font, code_font_style: nextStyle };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleCodeFontStyleChange = (style: string) => {
    const nextUi = { ...formData.ui, code_font_style: style };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleTranslucentSidebarChange = (val: boolean) => {
    const nextUi = { ...formData.ui, translucent_sidebar: val };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleContrastChange = (val: number) => {
    const nextUi = { ...formData.ui, contrast: val };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const isAdvancedCustomized = useMemo(() => {
    return isAdvancedUiCustomized(formData.ui);
  }, [formData.ui]);

  const handleResetAdvancedAppearance = () => {
    const nextUi = {
      ...formData.ui,
      ...DEFAULT_ADVANCED_UI_SETTINGS,
    };
    applyThemeToDom(nextUi);
    prevSettingsUiRef.current = nextUi;
    setFormData((prev) => {
      const next = { ...prev, ui: nextUi };
      onUpdateSettings(next);
      return next;
    });
  };

  const handleCopyThemeConfig = async (mode?: 'light' | 'dark') => {
    try {
      let configObj: Record<string, unknown>;
      if (mode === 'light') {
        configObj = {
          mode: 'light',
          preset: lightPreset,
          accent: lightAccent,
          bg: lightBg,
          fg: lightFg,
          font_family: lightFont,
          ui_font_size: formData.ui.ui_font_size ?? 14,
          code_font_size: formData.ui.code_font_size ?? 12,
          reduce_motion: formData.ui.reduce_motion || 'system',
        };
      } else if (mode === 'dark') {
        configObj = {
          mode: 'dark',
          preset: darkPreset,
          accent: darkAccent,
          bg: darkBg,
          fg: darkFg,
          font_family: darkFont,
          ui_font_size: formData.ui.ui_font_size ?? 14,
          code_font_size: formData.ui.code_font_size ?? 12,
          reduce_motion: formData.ui.reduce_motion || 'system',
        };
      } else {
        configObj = {
          preset: currentPreset,
          theme: formData.ui.theme,
          accent: currentAccent,
          bg: currentBg,
          fg: currentFg,
          font_family: formData.ui.font_family || 'system',
          ui_font_size: formData.ui.ui_font_size ?? 14,
          code_font_size: formData.ui.code_font_size ?? 12,
          reduce_motion: formData.ui.reduce_motion || 'system',
          separate_light_dark: formData.ui.separate_light_dark ?? false,
          ui_font_style: formData.ui.ui_font_style || 'normal',
          content_font: formData.ui.content_font || 'same_as_ui',
          content_font_style: formData.ui.content_font_style || 'normal',
          code_font: formData.ui.code_font || 'system',
          code_font_style: formData.ui.code_font_style || 'normal',
          translucent_sidebar: formData.ui.translucent_sidebar !== false,
          contrast: formData.ui.contrast ?? 60,
        };
      }
      await navigator.clipboard.writeText(JSON.stringify(configObj, null, 2));
      showThemeFeedback(
        mode === 'light' ? 'copy-light' : mode === 'dark' ? 'copy-dark' : 'copy',
        mode === 'light' ? 'Skopiowano motyw jasny!' : mode === 'dark' ? 'Skopiowano motyw ciemny!' : 'Skopiowano motyw!'
      );
    } catch {
      // fallback
    }
  };

  const handleExportTheme = (mode?: 'light' | 'dark') => {
    exportThemeConfig(formData.ui, mode);
    showThemeFeedback(
      mode === 'light' ? 'export-light' : mode === 'dark' ? 'export-dark' : 'export',
      mode === 'light' ? 'Zapisano motyw jasny!' : mode === 'dark' ? 'Zapisano motyw ciemny!' : 'Zapisano motyw!'
    );
  };

  const updateSetting = useCallback(
    <S extends SettingsSectionKey, K extends keyof AppSettings[S]>(
      section: S,
      key: K,
      value: AppSettings[S][K]
    ) => {
      setFormData((prev) => setSettingField(prev, section, key, value));
    },
    []
  );

  const updateSection = useCallback(
    <S extends SettingsSectionKey>(section: S, patch: Partial<AppSettings[S]>) => {
      setFormData((prev) => {
        if (section === 'llm') {
          const currentLlm = (prev.llm || {}) as LlmSettings;
          const activePreset = currentLlm.provider_preset || 'openai';
          const existingProfile =
            currentLlm.providers?.[activePreset] || extractLlmProfile(currentLlm);

          const updatedProfile = {
            ...existingProfile,
            ...patch,
          };
          delete (updatedProfile as Record<string, unknown>).provider_preset;
          delete (updatedProfile as Record<string, unknown>).providers;

          const updatedProviders = {
            ...(currentLlm.providers || {}),
            [activePreset]: updatedProfile,
          };

          return {
            ...prev,
            llm: {
              ...currentLlm,
              ...patch,
              providers: updatedProviders,
            },
          };
        }
        return {
          ...prev,
          [section]: {
            ...prev[section],
            ...patch,
          },
        };
      });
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

  const speechBadge = useMemo(() => {
    if (!normalizedSpeechProvider) return null;
    const p = normalizedSpeechProvider.toLowerCase();
    if (p.includes('groq')) return 'Groq';
    if (p.includes('openai')) return 'OpenAI';
    if (p.includes('custom')) return 'Custom';
    const clean = normalizedSpeechProvider
      .replace(/^plugin:/i, '')
      .replace(/_?whisper/i, '')
      .trim();
    return clean ? clean : 'STT';
  }, [normalizedSpeechProvider]);

  const ttsBadge = useMemo(() => {
    const p = (formData.tts?.active_provider || 'web_speech').toLowerCase();
    if (p === 'web_speech' || p === 'system') return 'System';
    if (p.includes('piper')) return 'Piper';
    if (p.includes('pocket')) return 'Pocket';
    if (p.includes('openai')) return 'OpenAI';
    if (p.includes('custom')) return 'HTTP';
    return cleanPluginName(formData.tts.active_provider);
  }, [formData.tts?.active_provider]);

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
    togglePlugin: toggleTranslatorEngine,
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

  const handleToggleTranslatorEngine = useCallback((id: string, currentEnabled: boolean) => {
    toggleTranslatorEngine(id, currentEnabled, api.toggleDynamicTranslator, 'Błąd zmiany stanu wtyczki tłumacza');
  }, [toggleTranslatorEngine]);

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

  const handleToggleNativePlugin = useCallback((id: string, nextEnabled: boolean) => {
    const currentDisabled = formData.disabled_plugins || [];
    let updatedDisabled: string[];
    if (!nextEnabled) {
      updatedDisabled = currentDisabled.includes(id) ? currentDisabled : [...currentDisabled, id];
    } else {
      updatedDisabled = currentDisabled.filter((pId) => pId !== id);
    }
    setFormData((prev) => {
      let next = { ...prev, disabled_plugins: updatedDisabled };

      // Bezpieczny Safe-Fallback: jeśli użytkownik wyłącza wtyczkę, która była aktywna jako silnik
      if (!nextEnabled) {
        if (prev.ocr.active_engine === id) {
          next = {
            ...next,
            ocr: {
              ...next.ocr,
              active_engine: 'windows_ocr',
            },
          };
        }
        if (prev.translation.active_provider === id) {
          next = {
            ...next,
            translation: {
              ...next.translation,
              active_provider: 'google_free',
            },
          };
        }
        if (prev.tts.active_provider === id) {
          next = {
            ...next,
            tts: {
              ...next.tts,
              active_provider: 'web_speech',
            },
          };
        }
        if (prev.speech.active_provider === id) {
          next = {
            ...next,
            speech: {
              ...next.speech,
              active_provider: 'chrome_speech',
            },
          };
        }
      }

      onUpdateSettings(next);
      return next;
    });
  }, [formData.disabled_plugins, onUpdateSettings]);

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

  const nativeTtsPlugins = useMemo(
    () => nativePlugins.filter((p) => p.has_tts),
    [nativePlugins]
  );

  const speechSelectGroups = useMemo(
    () =>
      buildSpeechSelectGroups({
        nativePlugins: nativeSpeechPlugins,
        disabledPlugins: formData.disabled_plugins,
        groqApiKey: formData.speech.groq_api_key,
        openaiApiKey: formData.speech.openai_api_key,
        hideUnready: false,
      }),
    [
      nativeSpeechPlugins,
      formData.disabled_plugins,
      formData.speech.groq_api_key,
      formData.speech.openai_api_key,
    ]
  );

  const ocrSelectGroups = useMemo(
    () =>
      buildOcrSelectGroups({
        dynamicOcrEngines,
        nativePlugins: nativeOcrPlugins,
        disabledPlugins: formData.disabled_plugins,
        tesseractExePath: formData.ocr.tesseract_exe_path,
        capture2textExePath: formData.ocr.capture2text_exe_path,
        baiduApiKey: formData.ocr.baidu_api_key,
        baiduSecretKey: formData.ocr.baidu_secret_key,
        googleVisionCredsPath: formData.ocr.google_vision_creds_path,
        hideUnready: false,
      }),
    [
      dynamicOcrEngines,
      nativeOcrPlugins,
      formData.disabled_plugins,
      formData.ocr.tesseract_exe_path,
      formData.ocr.capture2text_exe_path,
      formData.ocr.baidu_api_key,
      formData.ocr.baidu_secret_key,
      formData.ocr.google_vision_creds_path,
    ]
  );

  const ttsSelectGroups = useMemo(
    () =>
      buildTtsSelectGroups({
        nativePlugins: nativeTtsPlugins,
        disabledPlugins: formData.disabled_plugins,
        openaiApiKey: formData.tts.openai_api_key || formData.llm?.api_key,
        hideUnready: false,
      }),
    [
      nativeTtsPlugins,
      formData.disabled_plugins,
      formData.tts.openai_api_key,
      formData.llm?.api_key,
    ]
  );

  const llmPresetSelectGroups = useMemo(
    () => buildLlmPresetSelectGroups(),
    []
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

  // LLM states & handlers
  const [llmTesting, setLlmTesting] = useState(false);
  const [llmTestResult, setLlmTestResult] = useState<{
    success: boolean;
    latency_ms: number;
    reply: string;
    error?: string | null;
  } | null>(null);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [showApiKey, setShowApiKey] = useState(false);

  const handleTestLlmConnection = async () => {
    setLlmTesting(true);
    setLlmTestResult(null);
    try {
      const res = await api.testLlmConnection(
        formData.llm?.api_url || 'https://api.openai.com/v1',
        formData.llm?.api_key || '',
        formData.llm?.model || 'gpt-4o-mini'
      );
      setLlmTestResult(res);
    } catch (err: unknown) {
      setLlmTestResult({
        success: false,
        latency_ms: 0,
        reply: '',
        error: String(err),
      });
    } finally {
      setLlmTesting(false);
    }
  };

  const handleFetchLlmModels = async () => {
    setFetchingModels(true);
    try {
      const res = await api.fetchLlmModels(
        formData.llm?.api_url || 'https://api.openai.com/v1',
        formData.llm?.api_key || ''
      );
      if (res.success && res.models && res.models.length > 0) {
        setAvailableModels(res.models);
      } else if (res.error) {
        alert(`Błąd pobierania modeli: ${res.error}`);
      }
    } catch (err: unknown) {
      alert(`Błąd zapytania o modele: ${String(err)}`);
    } finally {
      setFetchingModels(false);
    }
  };

  const handleSwitchLlmProvider = (newPreset: string) => {
    setFormData((prev) => ({
      ...prev,
      llm: switchLlmProvider(prev.llm || ({} as LlmSettings), newPreset),
    }));
  };

  const handleResetLlmProvider = (preset?: string) => {
    setFormData((prev) => ({
      ...prev,
      llm: resetLlmProviderToDefault(prev.llm || ({} as LlmSettings), preset),
    }));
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
      cancelSpeech();
    };
  }, [stopMicTest, stopSttTest]);

  // TTS Test & Model State
  const [isTestingTts, setIsTestingTts] = useState(false);
  const [ttsTestText, setTtsTestText] = useState(
    'Witaj! To jest próbka syntezy mowy w programie Visiglot.'
  );
  const [ttsFeedback, setTtsFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    title: string;
    message: string;
    action?: {
      label: string;
      onClick: () => void;
    };
  } | null>(null);
  const [systemVoices, setSystemVoices] = useState<SpeechSynthesisVoice[]>([]);

  // Model Downloader State
  const [modelStatuses, setModelStatuses] = useState<Record<string, ModelStatus | null>>({});
  const [modelDownloading, setModelDownloading] = useState<Record<string, boolean>>({});
  const [modelProgresses, setModelProgresses] = useState<Record<string, ModelDownloadProgress | null>>({});

  const checkModelStatus = useCallback(async (engine: string, modelId: string) => {
    try {
      const status = await api.checkModelStatus(engine, modelId);
      setModelStatuses((prev) => ({ ...prev, [`${engine}:${modelId}`]: status }));
      return status;
    } catch {
      return null;
    }
  }, []);

  const handleDownloadModel = useCallback(async (engine: string, modelId: string) => {
    const key = `${engine}:${modelId}`;
    setModelDownloading((prev) => ({ ...prev, [key]: true }));
    setModelProgresses((prev) => ({
      ...prev,
      [key]: {
        engine,
        model_id: modelId,
        file_name: 'Inicjalizacja pobierania...',
        downloaded_bytes: 0,
        total_bytes: 0,
        percent: 0,
        status: 'downloading',
      },
    }));

    try {
      const updated = await api.downloadModel(engine, modelId);
      setModelStatuses((prev) => ({ ...prev, [key]: updated }));
      setModelDownloading((prev) => ({ ...prev, [key]: false }));
      setModelProgresses((prev) => ({ ...prev, [key]: null }));
      setTtsFeedback({
        type: 'success',
        title: 'Model pobrany pomyślnie!',
        message: `Model '${modelId}' został pobrany i zainstalowany w katalogu ${updated.destination_dir}. Możesz teraz przetestować lektora.`,
      });
    } catch (err) {
      setModelDownloading((prev) => ({ ...prev, [key]: false }));
      setTtsFeedback({
        type: 'error',
        title: 'Błąd pobierania modelu',
        message: String(err),
      });
    }
  }, []);

  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    api.onModelDownloadProgress((p) => {
      const key = `${p.engine}:${p.model_id}`;
      setModelProgresses((prev) => ({ ...prev, [key]: p }));

      if (p.status === 'completed') {
        setModelDownloading((prev) => ({ ...prev, [key]: false }));
        checkModelStatus(p.engine, p.model_id);
      } else if (p.status === 'error') {
        setModelDownloading((prev) => ({ ...prev, [key]: false }));
      }
    }).then((fn) => {
      unlistenFn = fn;
    });

    return () => {
      if (unlistenFn) unlistenFn();
    };
  }, [checkModelStatus]);

  useEffect(() => {
    const voice = formData.tts.piper_voice || 'pl_PL-gosia-medium';
    checkModelStatus('piper_tts', voice);

    const tier = formData.tts.pocket_tier || '18.2m';
    checkModelStatus('pocket_tts', tier);

    checkModelStatus('rapid_ocr', 'ppocrv6-small');

    const ppocrTier = formData.ocr.pp_ocrv6_tier || 'small';
    checkModelStatus('pp_ocrv6', ppocrTier);

    checkModelStatus('mirage_ocr', 'mirage');
    checkModelStatus('whistle_stt', 'whistle');
    checkModelStatus('opus_mt_translator', 'opus-mt');
  }, [
    formData.tts.piper_voice,
    formData.tts.pocket_tier,
    formData.ocr.pp_ocrv6_tier,
    formData.tts.piper_models_dir,
    formData.tts.pocket_models_dir,
    formData.ocr.rapid_ocr_models_dir,
    formData.ocr.pp_ocrv6_models_dir,
    formData.translation.opus_models_dir,
    formData.speech.whistle_models_dir,
    formData.global_models_dir,
    checkModelStatus,
  ]);

  useEffect(() => {
    const loadVoices = () => {
      const v = getWebSpeechVoices();
      if (v && v.length > 0) {
        setSystemVoices(v);
      }
    };
    loadVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }, []);

  const handleToggleTtsTest = async () => {
    if (isTestingTts) {
      cancelSpeech();
      setIsTestingTts(false);
      return;
    }

    setIsTestingTts(true);
    setTtsFeedback(null);

    const provider = formData.tts.active_provider || 'web_speech';
    const lang = formData.speech.language || 'pl';

    try {
      if (provider === 'web_speech' || provider === 'WebSpeech' || provider === 'system') {
        const started = speakText(ttsTestText, {
          langCode: lang,
          speed: formData.tts.speed,
          pitch: formData.tts.pitch,
          volume: formData.tts.volume,
          voice: formData.tts.voice,
          onEnd: () => {
            setIsTestingTts(false);
            setTtsFeedback({
              type: 'success',
              title: 'Odtworzono pomyślnie',
              message: 'Web Speech API zakończyło odczytywanie tekstu testowego.',
            });
          },
          onError: (err: unknown) => {
            setIsTestingTts(false);
            setTtsFeedback({
              type: 'error',
              title: 'Błąd Web Speech',
              message: String(err),
            });
          },
        });

        if (!started) {
          setIsTestingTts(false);
          setTtsFeedback({
            type: 'error',
            title: 'Nie można uruchomić syntezy',
            message: 'Silnik Web Speech API nie jest dostępny w bieżącym środowisku.',
          });
        }
      } else {
        const t0 = performance.now();
        const voiceToUse =
          provider === 'piper_tts'
            ? formData.tts.piper_voice || 'pl_PL-gosia-medium'
            : provider === 'openai' || provider === 'openai_tts'
            ? formData.tts.openai_voice || 'alloy'
            : formData.tts.voice;

        const res = await api.synthesizeSpeech(
          ttsTestText,
          lang,
          provider,
          voiceToUse,
          formData.tts.speed
        );
        const elapsed = Math.round(performance.now() - t0);

        if (!res.audio_base64) {
          setIsTestingTts(false);
          const isModelMissing =
            res.message?.includes('nie został odnaleziony') ||
            res.message?.includes('Pobierz') ||
            res.message?.includes('piper');

          setTtsFeedback({
            type: 'error',
            title: 'Brak strumienia audio',
            message:
              res.message ||
              'Silnik nie zwrócił danych dźwiękowych. Upewnij się, że wymagane pliki modeli lub klucze API są skonfigurowane.',
            action:
              isModelMissing && provider === 'piper_tts'
                ? {
                    label: `Pobierz model '${formData.tts.piper_voice || 'pl_PL-gosia-medium'}' automatycznie`,
                    onClick: () =>
                      handleDownloadModel(
                        'piper_tts',
                        formData.tts.piper_voice || 'pl_PL-gosia-medium'
                      ),
                  }
                : undefined,
          });
          return;
        }

        const mime = res.format === 'mp3' ? 'audio/mpeg' : 'audio/wav';
        const audio = new Audio(`data:${mime};base64,${res.audio_base64}`);
        audio.volume = Math.max(0, Math.min(1, formData.tts.volume));
        audio.playbackRate = Math.max(0.25, Math.min(4.0, formData.tts.speed));

        audio.onended = () => {
          setIsTestingTts(false);
          setTtsFeedback({
            type: 'success',
            title: 'Synteza udana',
            message: `Wygenerowano próbkę audio w ${elapsed} ms (${res.format.toUpperCase()}, ${res.sample_rate} Hz).`,
          });
        };

        audio.onerror = (e) => {
          setIsTestingTts(false);
          setTtsFeedback({
            type: 'error',
            title: 'Błąd odtwarzacza audio',
            message: `Nie udało się odtworzyć wygenerowanego dźwięku: ${String(e)}`,
          });
        };

        await audio.play();
      }
    } catch (err) {
      setIsTestingTts(false);
      setTtsFeedback({
        type: 'error',
        title: 'Błąd syntezy mowy',
        message: String(err),
      });
    }
  };

  const isTtsPluginSelected = useCallback((plugin: NativePluginInfo) => {
    return (
      formData.tts.active_provider === plugin.id ||
      formData.tts.active_provider === `plugin:${plugin.id}` ||
      (plugin.id === 'openai_tts' && (formData.tts.active_provider === 'openai' || formData.tts.active_provider === 'openai_tts')) ||
      (plugin.id === 'custom_http_tts' && (formData.tts.active_provider === 'custom_http' || formData.tts.active_provider === 'custom_http_tts'))
    );
  }, [formData.tts.active_provider]);

  const isTranslatorPluginSelected = useCallback((plugin: NativePluginInfo) => {
    return (
      formData.translation.active_provider === `plugin:${plugin.id}` ||
      formData.translation.active_provider === plugin.id ||
      (plugin.id === 'google_free_translator' && normalizedTranslationProvider === 'GoogleFree') ||
      (plugin.id === 'deepl_translator' && normalizedTranslationProvider === 'DeepL') ||
      (plugin.id === 'custom_llm_translator' && normalizedTranslationProvider === 'CustomLLM') ||
      ((plugin.id === 'grok_translator' || plugin.id === 'grok_translator_plugin') && normalizedTranslationProvider === 'Grok')
    );
  }, [formData.translation.active_provider, normalizedTranslationProvider]);

  const isOcrPluginSelected = useCallback((plugin: NativePluginInfo) => {
    const active = formData.ocr.active_engine || 'windows_ocr';
    return areOcrIdsEquivalent(active, plugin.id);
  }, [formData.ocr.active_engine]);

  const isSpeechPluginSelected = useCallback((plugin: NativePluginInfo) => {
    return (
      (plugin.id === 'groq_whisper' && normalizedSpeechProvider === 'GroqWhisper') ||
      (plugin.id === 'openai_whisper' && normalizedSpeechProvider === 'OpenAIWhisper') ||
      (plugin.id === 'custom_whisper' && normalizedSpeechProvider === 'CustomWhisper') ||
      formData.speech.active_provider === `plugin:${plugin.id}` ||
      formData.speech.active_provider === plugin.id
    );
  }, [formData.speech.active_provider, normalizedSpeechProvider]);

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

  const getPluginMethods = (type: 'native' | 'dynamic', category: 'ocr' | 'translator' | 'speech' | 'tts', id: string): string => {
    if (category === 'tts') {
      if (id.includes('piper')) return 'Neuronowy lektor VITS ONNX, Lokalne generowanie próbek PCM WAV, 0 ms do sieci';
      if (id.includes('pocket')) return 'Ultralekki model Kyutai Labs (1.9M-18.2M), Niskie zużycie RAM, Lokalne audio';
      if (id.includes('openai')) return 'OpenAI Audio Speech API, tts-1 / tts-1-hd, Studyjna jakość głosu';
      return 'Natywna synteza mowy C-ABI, Buforowanie audio RIFF WAVE';
    }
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

  const getMethodIcon = (type: string) => {
    switch (type) {
      case 'local':
        return <Cpu size={10.5} className="shrink-0 text-emerald-400" />;
      case 'api':
        return <KeyRound size={10.5} className="shrink-0 text-amber-400" />;
      case 'scraper':
        return <Globe size={10.5} className="shrink-0 text-sky-400" />;
      case 'llm':
        return <Bot size={10.5} className="shrink-0 text-purple-400" />;
      case 'neural':
        return <Sparkles size={10.5} className="shrink-0 text-indigo-400" />;
      default:
        return <ShieldCheck size={10.5} className="shrink-0 text-zinc-400" />;
    }
  };

  const getMethodBadgeClass = (type: string) => {
    switch (type) {
      case 'local':
        return 'plugin-badge-local';
      case 'api':
        return 'plugin-badge-api';
      case 'scraper':
        return 'plugin-badge-scraper';
      case 'llm':
        return 'plugin-badge-llm';
      case 'neural':
        return 'plugin-badge-neural';
      default:
        return 'plugin-badge-local';
    }
  };

  interface UnifiedPluginBadge {
    text: string;
    type: string;
    title?: string;
    tooltip?: string;
    badgeClass?: string;
    icon?: React.ReactNode;
  }

  interface UnifiedPluginItem {
    uniqueKey: string;
    id: string;
    name: string;
    description: string;
    type: 'native' | 'dynamic' | 'builtin';
    category: 'ocr' | 'translator' | 'speech' | 'tts';
    originBadge: string;
    categoryBadge: string;
    methodBadge: {
      type: PluginExecutionMethod;
      label: string;
      tooltip: string;
      badgeClass: string;
      icon: React.ReactNode;
    };
    badges: UnifiedPluginBadge[];
    isLocal: boolean;
    isAi: boolean;
    isCloudApi: boolean;
    isScraper: boolean;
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

  const getPluginReadiness = useCallback(
    (
      pluginId: string,
      _category: 'ocr' | 'translator' | 'speech' | 'tts',
      enabled: boolean
    ): {
      status: 'ready' | 'needs_config' | 'needs_model' | 'disabled';
      label: string;
      badgeClass: string;
      dotColor: string;
      hint?: string;
    } => {
      if (!enabled) {
        return {
          status: 'disabled',
          label: t('plugin.statusDisabled') || 'Wyłączona',
          badgeClass: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/25',
          dotColor: 'bg-zinc-400',
          hint: 'Wtyczka jest wyłączona w programie',
        };
      }

      const cleanId = pluginId.replace(/^(plugin|dynamic|builtin):/, '');

      // 1. Sprawdzanie modeli dla silników lokalnych offline
      if (cleanId === 'pp_ocrv6') {
        const tier = formData.ocr.pp_ocrv6_tier || 'small';
        const isInst = modelStatuses[`pp_ocrv6:${tier}`]?.installed;
        if (isInst === false) {
          return {
            status: 'needs_model',
            label: t('plugin.statusNeedsModel') || 'Wymaga modelu',
            badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
            dotColor: 'bg-sky-400',
            hint: 'Wymaga pobrania wag PP-OCRv6',
          };
        }
      } else if (cleanId === 'rapid_ocr') {
        const isInst = modelStatuses['rapid_ocr:ppocrv6-small']?.installed;
        if (isInst === false) {
          return {
            status: 'needs_model',
            label: t('plugin.statusNeedsModel') || 'Wymaga modelu',
            badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
            dotColor: 'bg-sky-400',
            hint: 'Wymaga pobrania wag RapidOCR',
          };
        }
      } else if (cleanId === 'mirage_ocr') {
        const isInst = modelStatuses['mirage_ocr:mirage']?.installed;
        if (isInst === false && !formData.ocr.mirage_model_path) {
          return {
            status: 'needs_model',
            label: t('plugin.statusNeedsModel') || 'Wymaga modelu',
            badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
            dotColor: 'bg-sky-400',
            hint: 'Wymaga pliku wag mirage.cact',
          };
        }
      } else if (cleanId === 'piper_tts') {
        const voice = formData.tts.piper_voice || 'pl_PL-gosia-medium';
        const isInst = modelStatuses[`piper_tts:${voice}`]?.installed;
        if (isInst === false) {
          return {
            status: 'needs_model',
            label: t('plugin.statusNeedsModel') || 'Wymaga modelu',
            badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
            dotColor: 'bg-sky-400',
            hint: `Wymaga pobrania głosu ${voice}`,
          };
        }
      } else if (cleanId === 'pocket_tts') {
        const tier = formData.tts.pocket_tier || '18.2m';
        const isInst = modelStatuses[`pocket_tts:${tier}`]?.installed;
        if (isInst === false) {
          return {
            status: 'needs_model',
            label: t('plugin.statusNeedsModel') || 'Wymaga modelu',
            badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
            dotColor: 'bg-sky-400',
            hint: 'Wymaga pobrania modelu Kyutai Pocket TTS',
          };
        }
      } else if (cleanId === 'opus_mt_translator') {
        const isInst = modelStatuses['opus_mt_translator:opus-mt']?.installed;
        if (isInst === false) {
          return {
            status: 'needs_model',
            label: t('plugin.statusNeedsModel') || 'Wymaga modelu',
            badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
            dotColor: 'bg-sky-400',
            hint: 'Wymaga pobrania modeli Opus-MT',
          };
        }
      } else if (cleanId === 'whistle_speech' || cleanId === 'whistle_stt') {
        const isInst = modelStatuses['whistle_stt:whistle']?.installed;
        if (isInst === false && !formData.speech.whistle_model_path) {
          return {
            status: 'needs_model',
            label: t('plugin.statusNeedsModel') || 'Wymaga modelu',
            badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
            dotColor: 'bg-sky-400',
            hint: 'Wymaga wag Whistle STT',
          };
        }
      }

      // 2. Sprawdzanie wymaganej konfiguracji (Klucze API / Ścieżki)
      if (cleanId === 'deepl_translator' && !formData.translation.deepl_api_key?.trim()) {
        return {
          status: 'needs_config',
          label: t('plugin.statusNeedsConfig') || 'Wymaga konfiguracji',
          badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
          dotColor: 'bg-amber-400',
          hint: 'Wymaga wprowadzenia klucza DeepL API',
        };
      }
      if (cleanId === 'tesseract_ocr' && !formData.ocr.tesseract_exe_path?.trim()) {
        return {
          status: 'needs_config',
          label: t('plugin.statusNeedsConfig') || 'Wymaga konfiguracji',
          badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
          dotColor: 'bg-amber-400',
          hint: 'Wskaż ścieżkę do tesseract.exe',
        };
      }
      if (cleanId === 'capture2text_ocr' && !formData.ocr.capture2text_exe_path?.trim()) {
        return {
          status: 'needs_config',
          label: t('plugin.statusNeedsConfig') || 'Wymaga konfiguracji',
          badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
          dotColor: 'bg-amber-400',
          hint: 'Wskaż ścieżkę do Capture2Text_CLI.exe',
        };
      }
      if (cleanId === 'groq_whisper' && !formData.speech.groq_api_key?.trim()) {
        return {
          status: 'needs_config',
          label: t('plugin.statusNeedsConfig') || 'Wymaga konfiguracji',
          badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
          dotColor: 'bg-amber-400',
          hint: 'Wymaga klucza Groq Cloud API',
        };
      }
      if (cleanId === 'openai_whisper' && !formData.speech.openai_api_key?.trim() && !formData.llm?.api_key?.trim()) {
        return {
          status: 'needs_config',
          label: t('plugin.statusNeedsConfig') || 'Wymaga konfiguracji',
          badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
          dotColor: 'bg-amber-400',
          hint: 'Wymaga klucza OpenAI API',
        };
      }
      if (cleanId === 'openai_tts' && !formData.tts.openai_api_key?.trim() && !formData.llm?.api_key?.trim()) {
        return {
          status: 'needs_config',
          label: t('plugin.statusNeedsConfig') || 'Wymaga konfiguracji',
          badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
          dotColor: 'bg-amber-400',
          hint: 'Wymaga klucza OpenAI API',
        };
      }
      if (cleanId === 'baidu_ocr' && !formData.ocr.baidu_api_key?.trim()) {
        return {
          status: 'needs_config',
          label: t('plugin.statusNeedsConfig') || 'Wymaga konfiguracji',
          badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
          dotColor: 'bg-amber-400',
          hint: 'Wymaga klucza Baidu API',
        };
      }

      return {
        status: 'ready',
        label: t('plugin.statusReady') || 'Gotowa do użycia',
        badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        dotColor: 'bg-emerald-400',
        hint: 'Wtyczka jest w pełni skonfigurowana i gotowa do pracy',
      };
    },
    [
      formData.disabled_plugins,
      formData.translation.deepl_api_key,
      formData.ocr.tesseract_exe_path,
      formData.ocr.capture2text_exe_path,
      formData.ocr.baidu_api_key,
      formData.ocr.mirage_model_path,
      formData.ocr.pp_ocrv6_tier,
      formData.speech.groq_api_key,
      formData.speech.openai_api_key,
      formData.speech.whistle_model_path,
      formData.tts.openai_api_key,
      formData.tts.piper_voice,
      formData.tts.pocket_tier,
      formData.llm?.api_key,
      modelStatuses,
      t,
    ]
  );

  const allPluginItems = useMemo<UnifiedPluginItem[]>(() => {
    const items: UnifiedPluginItem[] = [];

    // 1. Native OCR plugins
    const seenOcr = new Set<string>();
    nativeOcrPlugins.forEach((p) => {
      const cleanName = cleanPluginName(p.name).toLowerCase();
      if (seenOcr.has(cleanName) || seenOcr.has(p.id.toLowerCase())) return;
      seenOcr.add(cleanName);
      seenOcr.add(p.id.toLowerCase());

      const isSelected = isOcrPluginSelected(p);
      const isPluginDisabled = (formData.disabled_plugins || []).includes(p.id);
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

      const methodMeta = getPluginExecutionMethod(p.id, 'ocr', 'native');

      items.push({
        uniqueKey: `native:ocr:${p.id}`,
        id: p.id,
        name: cleanPluginName(p.name),
        description: friendlyDesc,
        type: 'native',
        category: 'ocr',
        originBadge: '.DLL (C-ABI)',
        categoryBadge: 'OCR',
        methodBadge: {
          ...methodMeta,
          icon: getMethodIcon(methodMeta.type),
        },
        badges: methodMeta.badges.map((b) => ({
          ...b,
          badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
          icon: getMethodIcon(b.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: !isPluginDisabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="ocr" size={22} />,
        developer: getPluginDeveloper(p.id),
        version: '1.0.0 (abi_stable)',
        fileName: p.file_name || `${p.id}.dll`,
        filePath: p.path || `plugins/${p.file_name || p.id + '.dll'}`,
        verificationStatus: 'STABLE C-ABI (Wbudowany)',
        supportedMethods: getPluginMethods('native', 'ocr', p.id),
        onSelectMain: () => {
          updateSetting('ocr', 'active_engine', p.id);
        },
        onToggle: (enabled: boolean) => handleToggleNativePlugin(p.id, enabled),
      });
    });

    // 2. Native Translator plugins
    const seenTrans = new Set<string>();
    nativeTranslatorPlugins.forEach((p) => {
      const cleanName = cleanPluginName(p.name).toLowerCase();
      if (seenTrans.has(cleanName) || seenTrans.has(p.id.toLowerCase())) return;
      seenTrans.add(cleanName);
      seenTrans.add(p.id.toLowerCase());

      const isSelected = isTranslatorPluginSelected(p);
      const isPluginDisabled = (formData.disabled_plugins || []).includes(p.id);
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

      const methodMeta = getPluginExecutionMethod(p.id, 'translator', 'native');

      items.push({
        uniqueKey: `native:trans:${p.id}`,
        id: p.id,
        name: cleanPluginName(p.name),
        description: friendlyDesc,
        type: 'native',
        category: 'translator',
        originBadge: '.DLL (C-ABI)',
        categoryBadge: 'Tłumacz',
        methodBadge: {
          ...methodMeta,
          icon: getMethodIcon(methodMeta.type),
        },
        badges: methodMeta.badges.map((b) => ({
          ...b,
          badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
          icon: getMethodIcon(b.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: !isPluginDisabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="translator" size={22} />,
        developer: getPluginDeveloper(p.id),
        version: '1.0.0 (abi_stable)',
        fileName: p.file_name || `${p.id}.dll`,
        filePath: p.path || `plugins/${p.file_name || p.id + '.dll'}`,
        verificationStatus: 'STABLE C-ABI (Wbudowany)',
        supportedMethods: getPluginMethods('native', 'translator', p.id),
        onSelectMain: () => {
          updateSetting('translation', 'active_provider', p.id);
        },
        onToggle: (enabled: boolean) => handleToggleNativePlugin(p.id, enabled),
      });
    });

    // 3. Native Speech plugins
    const seenSpeech = new Set<string>();
    nativeSpeechPlugins.forEach((p) => {
      const cleanName = cleanPluginName(p.name).toLowerCase();
      if (seenSpeech.has(cleanName) || seenSpeech.has(p.id.toLowerCase())) return;
      seenSpeech.add(cleanName);
      seenSpeech.add(p.id.toLowerCase());

      const isSelected = isSpeechPluginSelected(p);
      const isPluginDisabled = (formData.disabled_plugins || []).includes(p.id);
      const friendlyDesc =
        p.id === 'groq_whisper'
          ? 'Ultraszybka transkrypcja mowy Whisper w chmurze Groq LPU'
          : p.id === 'openai_whisper'
          ? 'Oficjalny model rozpoznawania mowy Whisper od OpenAI'
          : p.id === 'custom_whisper'
          ? 'Niestandardowy serwer Whisper API do transkrypcji mowy'
          : `Natywny moduł mowy STT C-ABI (${p.file_name})`;

      const methodMeta = getPluginExecutionMethod(p.id, 'speech', 'native');

      items.push({
        uniqueKey: `native:speech:${p.id}`,
        id: p.id,
        name: cleanPluginName(p.name),
        description: friendlyDesc,
        type: 'native',
        category: 'speech',
        originBadge: '.DLL (C-ABI)',
        categoryBadge: 'Mowa STT',
        methodBadge: {
          ...methodMeta,
          icon: getMethodIcon(methodMeta.type),
        },
        badges: methodMeta.badges.map((b) => ({
          ...b,
          badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
          icon: getMethodIcon(b.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: !isPluginDisabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="speech" size={22} />,
        developer: getPluginDeveloper(p.id),
        version: '1.0.0 (abi_stable)',
        fileName: p.file_name || `${p.id}.dll`,
        filePath: p.path || `plugins/${p.file_name || p.id + '.dll'}`,
        verificationStatus: 'STABLE C-ABI (Wbudowany)',
        supportedMethods: getPluginMethods('native', 'speech', p.id),
        onSelectMain: () => {
          updateSetting('speech', 'active_provider', p.id);
        },
        onToggle: (enabled: boolean) => handleToggleNativePlugin(p.id, enabled),
      });
    });

    // 3a. Built-in Speech STT engines (WebView2 Web Speech, Edge On-Device)
    const builtinSpeechEngines = [
      {
        id: 'WebSpeech',
        name: 'Web Speech API (WebView2)',
        description: 'Wbudowane rozpoznawanie mowy silnika przeglądarki Chromium / WebView2',
        originBadge: 'Wbudowany',
        developer: 'Microsoft / Chromium',
        version: 'System Web API',
        filePath: 'Interfejs systemowy webkitSpeechRecognition',
        supportedMethods: 'Transkrypcja mowy na żywo z mikrofonu bez plików binarnych',
      },
      {
        id: 'Edge',
        name: 'Microsoft Edge On-Device (Lokalny)',
        description: 'Lokalne przetwarzanie mowy na urządzeniu przez zintegrowany silnik Microsoft Edge',
        originBadge: 'Wbudowany',
        developer: 'Microsoft',
        version: 'Edge On-Device AI',
        filePath: 'Silnik rozpoznawania mowy Edge Chromium',
        supportedMethods: 'Lokalny model offline akcelerowany sprzętowo',
      },
    ];

    builtinSpeechEngines.forEach((b) => {
      if (seenSpeech.has(b.id.toLowerCase())) return;
      seenSpeech.add(b.id.toLowerCase());

      const isSelected = formData.speech.active_provider === b.id;
      const isPluginDisabled = (formData.disabled_plugins || []).includes(b.id);
      const methodMeta = getPluginExecutionMethod(b.id, 'speech', 'native');

      items.push({
        uniqueKey: `builtin:speech:${b.id}`,
        id: b.id,
        name: b.name,
        description: b.description,
        type: 'builtin',
        category: 'speech',
        originBadge: b.originBadge,
        categoryBadge: 'Mowa STT',
        methodBadge: {
          ...methodMeta,
          icon: getMethodIcon(methodMeta.type),
        },
        badges: methodMeta.badges.map((m) => ({
          ...m,
          badgeClass: m.badgeClass || getMethodBadgeClass(m.type),
          icon: getMethodIcon(m.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: !isPluginDisabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={b.id} name={b.name} category="speech" size={22} />,
        developer: b.developer,
        version: b.version,
        fileName: b.originBadge,
        filePath: b.filePath,
        verificationStatus: 'Wbudowany w silnik',
        supportedMethods: b.supportedMethods,
        onSelectMain: () => updateSetting('speech', 'active_provider', b.id),
        onToggle: (enabled: boolean) => handleToggleNativePlugin(b.id, enabled),
      });
    });

    // 3b. Native TTS plugins (.DLL C-ABI)
    const seenTts = new Set<string>();
    nativeTtsPlugins.forEach((p) => {
      const cleanName = cleanPluginName(p.name).toLowerCase();
      if (seenTts.has(cleanName) || seenTts.has(p.id.toLowerCase())) return;
      seenTts.add(cleanName);
      seenTts.add(p.id.toLowerCase());
      if (p.id === 'openai_tts') seenTts.add('openai');
      if (p.id === 'custom_http_tts') seenTts.add('custom_http');

      const isSelected = isTtsPluginSelected(p);
      const isPluginDisabled = (formData.disabled_plugins || []).includes(p.id);
      const displayName =
        p.id === 'openai_tts'
          ? 'OpenAI TTS Cloud'
          : p.id === 'custom_http_tts'
          ? 'Własny endpoint HTTP (Kokoro)'
          : cleanPluginName(p.name);

      const friendlyDesc =
        p.id === 'piper_tts'
          ? 'Neuronowy lektor offline Piper VITS ONNX dla języka polskiego i innych'
          : p.id === 'pocket_tts'
          ? 'Ultralekka neuronowa synteza mowy Pocket TTS od Kyutai Labs (1.9M-18.2M)'
          : p.id === 'openai_tts'
          ? 'Generatywna synteza głosu lektora w chmurze OpenAI (modele tts-1 oraz tts-1-hd)'
          : p.id === 'custom_http_tts'
          ? 'Uniwersalny klient syntezy mowy kompatybilny z lokalnymi serwerami Kokoro TTS, Ollama, LocalAI'
          : `Natywny moduł syntezy mowy TTS C-ABI (${p.file_name})`;

      const methodMeta = getPluginExecutionMethod(p.id, 'tts', 'native');

      items.push({
        uniqueKey: `native:tts:${p.id}`,
        id: p.id,
        name: displayName,
        description: friendlyDesc,
        type: 'native',
        category: 'tts',
        originBadge: '.DLL (C-ABI)',
        categoryBadge: 'Synteza TTS',
        methodBadge: {
          ...methodMeta,
          icon: getMethodIcon(methodMeta.type),
        },
        badges: methodMeta.badges.map((b) => ({
          ...b,
          badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
          icon: getMethodIcon(b.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: !isPluginDisabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="tts" size={22} />,
        developer: getPluginDeveloper(p.id),
        version: '1.0.0 (abi_stable)',
        fileName: p.file_name || `${p.id}.dll`,
        filePath: p.path || `plugins/${p.file_name || p.id + '.dll'}`,
        verificationStatus: 'STABLE C-ABI (Wbudowany)',
        supportedMethods: getPluginMethods('native', 'tts', p.id),
        onSelectMain: () => updateSetting('tts', 'active_provider', p.id),
        onToggle: (enabled: boolean) => handleToggleNativePlugin(p.id, enabled),
      });
    });

    // 3c. Built-in TTS Engines (Web Speech API, OpenAI Cloud TTS, Własny endpoint HTTP / Kokoro)
    const builtinTtsEngines = [
      {
        id: 'web_speech',
        name: 'Web Speech API',
        description: 'Wbudowany w system Windows i silnik Chromium lektor TTS (bez pobierania modeli, Zero-Latency)',
        originBadge: 'Wbudowany',
        developer: 'Microsoft / Chromium',
        version: 'System Web API',
        filePath: 'Interfejs systemowy window.speechSynthesis',
        supportedMethods: 'Synteza lektora Windows (SAPI/OneCore) bez instalacji dodatkowych plików',
        permanent: true,
      },
      {
        id: 'openai',
        name: 'OpenAI TTS Cloud',
        description: 'Generatywna synteza głosu lektora w chmurze OpenAI (modele tts-1 oraz tts-1-hd)',
        originBadge: 'Chmura API',
        developer: 'OpenAI',
        version: 'v1 / Audio Speech',
        filePath: 'https://api.openai.com/v1/audio/speech',
        supportedMethods: 'Model tts-1, tts-1-hd (Głosy: alloy, echo, fable, onyx, nova, shimmer)',
      },
      {
        id: 'custom_http',
        name: 'Własny endpoint HTTP (Kokoro)',
        description: 'Uniwersalny klient syntezy mowy kompatybilny z lokalnymi serwerami Kokoro TTS, Ollama, LocalAI',
        originBadge: 'Serwer HTTP',
        developer: 'Społeczność Open-Source',
        version: 'REST Audio Speech',
        filePath: 'http://localhost:8880/v1/audio/speech',
        supportedMethods: 'Lokalne serwery Kokoro TTS, ElevenLabs-compatible, Ollama',
      },
    ];

    builtinTtsEngines.forEach((b) => {
      if (seenTts.has(b.id.toLowerCase())) return;
      seenTts.add(b.id.toLowerCase());

      const isSelected =
        (formData.tts.active_provider || 'web_speech') === b.id ||
        (b.id === 'web_speech' && !formData.tts.active_provider);
      const isPluginDisabled = (formData.disabled_plugins || []).includes(b.id);
      const methodMeta = getPluginExecutionMethod(b.id, 'tts', 'native');

      items.push({
        uniqueKey: `builtin:tts:${b.id}`,
        id: b.id,
        name: b.name,
        description: b.description,
        type: 'builtin',
        category: 'tts',
        originBadge: b.originBadge,
        categoryBadge: 'Synteza TTS',
        methodBadge: {
          ...methodMeta,
          icon: getMethodIcon(methodMeta.type),
        },
        badges: methodMeta.badges.map((m) => ({
          ...m,
          badgeClass: m.badgeClass || getMethodBadgeClass(m.type),
          icon: getMethodIcon(m.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: b.permanent ? true : !isPluginDisabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={b.id === 'web_speech' ? 'web_speech_tts' : b.id} name={b.name} category="tts" size={22} />,
        developer: b.developer,
        version: b.version,
        fileName: b.originBadge,
        filePath: b.filePath,
        verificationStatus: b.permanent ? 'Wbudowany w aplikację' : 'Oficjalny provider',
        supportedMethods: b.supportedMethods,
        onSelectMain: () => updateSetting('tts', 'active_provider', b.id),
        onToggle: b.permanent ? undefined : (enabled: boolean) => handleToggleNativePlugin(b.id, enabled),
      });
    });

    // 4. Dynamic Translators (QuickJS)
    dynamicTranslators.forEach((p) => {
      const isSelected =
        formData.translation.active_provider === `dynamic:${p.id}` ||
        formData.translation.active_provider === p.id;

      const methodMeta = getPluginExecutionMethod(p.id, 'translator', 'dynamic');

      items.push({
        uniqueKey: `dynamic:trans:${p.id}`,
        id: p.id,
        name: p.name,
        description: p.description || `Dynamiczny tłumacz QuickJS: extensions/translators/${p.id}.js`,
        type: 'dynamic',
        category: 'translator',
        originBadge: `QuickJS v${p.version || '1.0'}`,
        categoryBadge: 'Tłumacz',
        methodBadge: {
          ...methodMeta,
          icon: getMethodIcon(methodMeta.type),
        },
        badges: methodMeta.badges.map((b) => ({
          ...b,
          badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
          icon: getMethodIcon(b.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: p.enabled ?? true,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="translator" size={22} />,
        developer: getPluginDeveloper(p.id, p.author),
        version: `v${p.version || '1.0'}`,
        fileName: `${p.id}.js`,
        filePath: p.path || `extensions/translators/${p.id}.js`,
        verificationStatus: 'SANDBOX QUICKJS (Dynamiczny)',
        supportedMethods: getPluginMethods('dynamic', 'translator', p.id),
        onSelectMain: () => {
          updateSetting('translation', 'active_provider', `dynamic:${p.id}`);
        },
        onToggle: () => handleToggleTranslatorEngine(p.id, p.enabled ?? true),
      });
    });

    // 5. Dynamic OCR Engines (QuickJS)
    dynamicOcrEngines.forEach((p) => {
      const isSelected = formData.ocr.active_engine === `dynamic:${p.id}`;
      const methodMeta = getPluginExecutionMethod(p.id, 'ocr', 'dynamic');

      items.push({
        uniqueKey: `dynamic:ocr:${p.id}`,
        id: p.id,
        name: p.name,
        description: p.description || `Dynamiczny silnik OCR QuickJS: extensions/ocr/${p.id}.js`,
        type: 'dynamic',
        category: 'ocr',
        originBadge: `QuickJS v${p.version || '1.0'}`,
        categoryBadge: 'OCR',
        methodBadge: {
          ...methodMeta,
          icon: getMethodIcon(methodMeta.type),
        },
        badges: methodMeta.badges.map((b) => ({
          ...b,
          badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
          icon: getMethodIcon(b.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: p.enabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="ocr" size={22} />,
        developer: getPluginDeveloper(p.id, p.author),
        version: `v${p.version || '1.0'}`,
        fileName: `${p.id}.js`,
        filePath: p.path || `extensions/ocr/${p.id}.js`,
        verificationStatus: 'SANDBOX QUICKJS (Dynamiczny)',
        supportedMethods: getPluginMethods('dynamic', 'ocr', p.id),
        onSelectMain: () => {
          updateSetting('ocr', 'active_engine', `dynamic:${p.id}`);
        },
        onToggle: () => handleToggleOcrEngine(p.id, p.enabled),
      });
    });

    return items;
  }, [
    nativeOcrPlugins,
    nativeTranslatorPlugins,
    nativeSpeechPlugins,
    nativeTtsPlugins,
    dynamicTranslators,
    dynamicOcrEngines,
    formData.ocr.active_engine,
    formData.translation.active_provider,
    formData.speech.active_provider,
    formData.tts.active_provider,
    formData.disabled_plugins,
    isOcrPluginSelected,
    isTranslatorPluginSelected,
    isSpeechPluginSelected,
    isTtsPluginSelected,
    handleToggleNativePlugin,
    handleToggleTranslatorEngine,
    handleToggleOcrEngine,
  ]);

  const activePluginDetail = useMemo(
    () => (selectedPluginKey ? allPluginItems.find((p) => p.uniqueKey === selectedPluginKey) || null : null),
    [selectedPluginKey, allPluginItems]
  );

  const navigateToPluginSettings = useCallback(
    (pluginIdOrQuery: string) => {
      const q = pluginIdOrQuery.toLowerCase().trim();
      const target = allPluginItems.find(
        (p) =>
          p.id.toLowerCase() === q ||
          p.id.toLowerCase().replace(/_/g, '') === q.replace(/_/g, '') ||
          p.uniqueKey.toLowerCase().includes(q) ||
          p.name.toLowerCase() === q ||
          p.name.toLowerCase().includes(q)
      );
      if (target) {
        setSelectedPluginKey(target.uniqueKey);
      }
      setActiveTab('plugins');
    },
    [allPluginItems]
  );

  const pluginCounts = useMemo(() => {
    const total = allPluginItems.length;
    const ocr = allPluginItems.filter((p) => p.category === 'ocr').length;
    const translator = allPluginItems.filter((p) => p.category === 'translator').length;
    const speech = allPluginItems.filter((p) => p.category === 'speech').length;
    const tts = allPluginItems.filter((p) => p.category === 'tts').length;
    return { total, ocr, translator, speech, tts };
  }, [allPluginItems]);

  const categoryFilteredItems = useMemo(() => {
    return allPluginItems.filter((item) => {
      if (pluginCategoryFilter === 'ocr' && item.category !== 'ocr') return false;
      if (pluginCategoryFilter === 'translator' && item.category !== 'translator') return false;
      if (pluginCategoryFilter === 'speech' && item.category !== 'speech') return false;
      if (pluginCategoryFilter === 'tts' && item.category !== 'tts') return false;
      return true;
    });
  }, [allPluginItems, pluginCategoryFilter]);

  const methodCounts = useMemo(() => {
    const total = categoryFilteredItems.length;
    const local = categoryFilteredItems.filter((p) => p.isLocal).length;
    const api = categoryFilteredItems.filter((p) => p.isCloudApi).length;
    const scraper = categoryFilteredItems.filter((p) => p.isScraper).length;
    const llm = categoryFilteredItems.filter((p) => p.isAi).length;
    return { total, local, api, scraper, llm };
  }, [categoryFilteredItems]);

  const formatCounts = useMemo(() => {
    const total = categoryFilteredItems.length;
    const native = categoryFilteredItems.filter((p) => p.type === 'native').length;
    const dynamic = categoryFilteredItems.filter((p) => p.type === 'dynamic').length;
    const builtin = categoryFilteredItems.filter((p) => p.type === 'builtin').length;
    return { total, native, dynamic, builtin };
  }, [categoryFilteredItems]);

  const enabledPluginCount = useMemo(() => {
    return categoryFilteredItems.filter((p) => p.enabled).length;
  }, [categoryFilteredItems]);

  useEffect(() => {
    if (pluginMethodFilter !== 'all' && methodCounts[pluginMethodFilter] === 0) {
      setPluginMethodFilter('all');
    }
  }, [methodCounts, pluginMethodFilter]);

  useEffect(() => {
    if (pluginFormatFilter !== 'all') {
      const count =
        pluginFormatFilter === 'native'
          ? formatCounts.native
          : pluginFormatFilter === 'dynamic'
          ? formatCounts.dynamic
          : formatCounts.builtin;
      if (count === 0) {
        setPluginFormatFilter('all');
      }
    }
  }, [formatCounts, pluginFormatFilter]);

  const filteredPluginItems = useMemo(() => {
    return categoryFilteredItems.filter((item) => {
      if (pluginFormatFilter === 'native' && item.type !== 'native') return false;
      if (pluginFormatFilter === 'dynamic' && item.type !== 'dynamic') return false;
      if (pluginFormatFilter === 'builtin' && item.type !== 'builtin') return false;

      if (pluginMethodFilter === 'local' && !item.isLocal) return false;
      if (pluginMethodFilter === 'api' && !item.isCloudApi) return false;
      if (pluginMethodFilter === 'scraper' && !item.isScraper) return false;
      if (pluginMethodFilter === 'llm' && !item.isAi) return false;

      if (onlyEnabledPlugins && !item.enabled) return false;

      if (pluginSearchQuery.trim()) {
        const q = pluginSearchQuery.toLowerCase();
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesDesc = item.description.toLowerCase().includes(q);
        const matchesId = item.id.toLowerCase().includes(q);
        const matchesOrigin = item.originBadge.toLowerCase().includes(q);
        const matchesCategory = item.categoryBadge.toLowerCase().includes(q);
        const matchesBadges = item.badges?.some(
          (b) => b.text.toLowerCase().includes(q) || (b.title && b.title.toLowerCase().includes(q))
        );
        const matchesMethod =
          item.methodBadge.label.toLowerCase().includes(q) ||
          item.methodBadge.tooltip.toLowerCase().includes(q) ||
          item.methodBadge.type.toLowerCase().includes(q);
        return matchesName || matchesDesc || matchesId || matchesOrigin || matchesCategory || matchesBadges || matchesMethod;
      }
      return true;
    });
  }, [categoryFilteredItems, pluginFormatFilter, pluginMethodFilter, onlyEnabledPlugins, pluginSearchQuery]);

  const isAnyPluginFilterActive = useMemo(() => {
    return (
      pluginCategoryFilter !== 'all' ||
      pluginMethodFilter !== 'all' ||
      pluginFormatFilter !== 'all' ||
      onlyEnabledPlugins ||
      Boolean(pluginSearchQuery.trim())
    );
  }, [pluginCategoryFilter, pluginMethodFilter, pluginFormatFilter, onlyEnabledPlugins, pluginSearchQuery]);

  const handleClearPluginFilters = useCallback(() => {
    setPluginCategoryFilter('all');
    setPluginMethodFilter('all');
    setPluginFormatFilter('all');
    setOnlyEnabledPlugins(false);
    setPluginSearchQuery('');
    setIsMethodMenuOpen(false);
    setIsFormatMenuOpen(false);
  }, []);

  const hasUnsavedChanges = JSON.stringify(formData) !== JSON.stringify(settings);

  const handleSave = async () => {
    try {
      const sanitizedData: AppSettings = {
        ...formData,
        translation: {
          ...formData.translation,
          active_provider: normalizedTranslationProvider,
          openai_api_url: formData.llm?.api_url || formData.translation.openai_api_url,
          openai_api_key: formData.llm?.api_key || formData.translation.openai_api_key,
          openai_model: formData.llm?.translation_model || formData.llm?.model || formData.translation.openai_model,
        },
        llm: {
          ...DEFAULT_LLM_SETTINGS,
          ...(formData.llm || {}),
        },
        speech: {
          ...formData.speech,
          active_provider: normalizedSpeechProvider as AppSettings['speech']['active_provider'],
        },
        tts: {
          ...DEFAULT_TTS_SETTINGS,
          ...(formData.tts || {}),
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
    setFormData({
      ...settings,
      llm: {
        ...DEFAULT_LLM_SETTINGS,
        ...(settings.llm || {}),
        api_url: settings.llm?.api_url || settings.translation?.openai_api_url || DEFAULT_LLM_SETTINGS.api_url,
        api_key: settings.llm?.api_key || settings.translation?.openai_api_key || '',
        model: settings.llm?.model || settings.translation?.openai_model || DEFAULT_LLM_SETTINGS.model,
        translation_model: settings.llm?.translation_model || settings.translation?.openai_model || DEFAULT_LLM_SETTINGS.translation_model,
      },
      tts: {
        ...DEFAULT_TTS_SETTINGS,
        ...(settings.tts || {}),
      },
    });
    const parsed = parseFloat(settings.ui?.scaling || '100%');
    document.documentElement.style.zoom = !isNaN(parsed) && parsed >= 50 && parsed <= 250 ? `${parsed / 100}` : '1';
    if (settings.ui) {
      applyThemeToDom(settings.ui);
      const activePresetId = (settings.ui.theme_preset as ThemePresetId) || 'visiglot';
      const preset = THEME_PRESETS.find((p) => p.id === activePresetId) || THEME_PRESETS[0];
      const incomingTheme = settings.ui.theme || 'dark';
      const effectiveMode: 'dark' | 'light' =
        incomingTheme === 'light'
          ? 'light'
          : incomingTheme === 'dark'
            ? 'dark'
            : typeof window !== 'undefined' &&
                window.matchMedia &&
                window.matchMedia('(prefers-color-scheme: dark)').matches
              ? 'dark'
              : 'light';
      const palette = getPresetPalette(preset, effectiveMode);
      setCurrentPreset(activePresetId);
      setCurrentAccent(settings.ui.accent_color || palette.accent);
      setCurrentBg(settings.ui.bg_color || palette.bg);
      setCurrentFg(settings.ui.fg_color || palette.fgHeading);
      prevSettingsUiRef.current = settings.ui;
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
            keywords: ['ocr', 'tekst', 'rozpoznawanie', 'tesseract', 'baidu', 'google', 'capture2text', 'filtry', 'regex'],
          },
          {
            id: 'translation' as const,
            label: 'Tłumaczenia tekstu',
            icon: Languages,
            badge: dynamicTranslators.length > 0 ? `+${dynamicTranslators.length}` : null,
            keywords: ['tłumacz', 'tłumaczenia', 'translation', 'deepl', 'google', 'schowek', 'język', 'pary', 'presety'],
          },
          {
            id: 'llm' as const,
            label: 'Modele LLM & AI',
            icon: Bot,
            badge: (formData.llm?.provider_preset || 'AI').toUpperCase(),
            keywords: ['llm', 'ai', 'openai', 'ollama', 'groq', 'vision', 'audio', 'tts', 'lm studio', 'modele', 'prompt'],
          },
          {
            id: 'speech' as const,
            label: 'Rozpoznawanie mowy (STT)',
            icon: Mic,
            badge: speechBadge,
            keywords: ['mowa', 'stt', 'transkrypcja', 'speech', 'mikrofon', 'whisper', 'groq', 'audio', 'edge'],
          },
          {
            id: 'tts' as const,
            label: 'Synteza mowy (TTS)',
            icon: Volume2,
            badge: ttsBadge,
            keywords: ['tts', 'synteza', 'mowa', 'lektor', 'głos', 'czytanie', 'audio', 'sound', 'piper', 'pocket', 'web speech', 'openai'],
          },
          {
            id: 'subtitles' as const,
            label: 'Napisy filmowe',
            icon: Subtitles,
            badge: null,
            keywords: ['napisy', 'srt', 'ass', 'chunking', 'prompt', 'dual', 'dwujęzyczne'],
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
            badge: (nativeTranslatorPlugins.length + nativeOcrPlugins.length + nativeSpeechPlugins.length + nativeTtsPlugins.length) || null,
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
      speechBadge,
      ttsBadge,
      nativeTranslatorPlugins.length,
      nativeOcrPlugins.length,
      nativeSpeechPlugins.length,
      nativeTtsPlugins.length,
      formData.llm?.provider_preset,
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

  const uiScale = Math.max(1, (formData.ui.ui_font_size ?? 14) / 14);
  const effectiveSidebarWidth = Math.round(sidebarWidth * uiScale);

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg)] text-[var(--fg)]">
      {/* ====================================================================
          LEFT SIDEBAR: ChatGPT-Style Settings Navigation
          ==================================================================== */}
      <div
        className="chatgpt-settings-sidebar"
        style={{
          width: `${effectiveSidebarWidth}px`,
          minWidth: `${effectiveSidebarWidth}px`,
          maxWidth: `${effectiveSidebarWidth}px`,
        }}
      >
        {/* Top Header */}
        <div className="p-3.5 pb-2 flex flex-col gap-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-base font-bold text-[var(--fg-heading)] tracking-tight">
              Ustawienia
            </h2>
            {hasUnsavedChanges && (
              <span className="text-xs font-medium text-[var(--accent)] flex items-center gap-1 animate-pulse">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                Niezapisane
              </span>
            )}
            {savedSuccess && (
              <span className="text-xs font-medium text-[var(--c-new)] flex items-center gap-1">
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
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none" />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-0.5 cursor-pointer"
                title="Wyczyść wyszukiwanie"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Navigation Categories */}
        <div className="flex-1 overflow-y-auto px-2 py-1 space-y-3.5 select-none">
          {filteredNavGroups.map((group) => (
            <div key={group.group} className="space-y-0.5">
              <div className="text-xs font-semibold text-[var(--fg-dim)]/70 uppercase tracking-wider px-2.5 py-1 select-none">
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
                    title={item.label}
                  >
                    <IconComponent
                      size={16}
                      className={`shrink-0 ${isActive ? 'text-[var(--accent)]' : 'text-[var(--fg-dim)]'}`}
                    />
                    <span className="flex-1 truncate text-left">{item.label}</span>
                    {item.badge != null && item.badge !== '' && (
                      <span
                        className={`text-xs px-1.5 py-0.5 rounded font-mono font-medium shrink-0 max-w-[86px] truncate ${
                          isActive
                            ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                            : 'bg-[var(--border)]/40 text-[var(--fg-dim)]'
                        }`}
                        title={typeof item.badge === 'string' ? item.badge : undefined}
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

        {/* Resize Divider Handle */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Zmień szerokość panelu bocznego ustawień"
          tabIndex={0}
          className={`settings-sidebar-resize-handle ${isResizingSidebar ? 'is-dragging' : ''} ${isResizerHovered ? 'is-hovered' : ''}`}
          onPointerDown={handleResizerPointerDown}
          onDoubleClick={() => setSidebarWidth(280)}
          onKeyDown={handleResizerKeyDown}
          onMouseEnter={() => setIsResizerHovered(true)}
          onMouseLeave={() => setIsResizerHovered(false)}
          title="Przeciągnij, aby zmienić szerokość panelu. Kliknij dwukrotnie, aby zresetować (280px)."
        >
          <div className="settings-sidebar-resize-handle-bar" />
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

              <SettingSection title="Modele AI i Pamięć Lokalna">
                <SettingRow
                  label="Główny katalog modeli (opcjonalny)"
                  description="Wspólny folder dla wszystkich lokalnych wag sztucznej inteligencji (TTS, OCR, tłumaczenia). Jeśli pozostawisz puste, program używa domyślnego folderu ./models/ z fallbackiem na dane aplikacji."
                  control={
                    <div className="flex items-center gap-2 w-full max-w-lg">
                      <PathInput
                        value={formData.global_models_dir || ''}
                        onChange={(val) => {
                          setFormData((prev) => ({ ...prev, global_models_dir: val }));
                          onUpdateSettings({ ...formData, global_models_dir: val });
                        }}
                        placeholder="Domyślnie: ./models/ lub AppData"
                        mode="directory"
                        dialogTitle="Wybierz główny folder modeli"
                      />
                      <button
                        type="button"
                        onClick={() => api.openModelsFolder()}
                        className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 shrink-0"
                        title="Otwórz główny folder modeli w Eksploratorze Windows"
                      >
                        <FolderOpen size={13} />
                        <span>Otwórz</span>
                      </button>
                    </div>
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
                        className={`w-[68px] h-[46px] rounded-lg overflow-hidden flex border transition-all cursor-pointer relative ${
                          formData.ui.theme === 'system'
                            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg)] shadow-md'
                            : 'border-[var(--border)] hover:border-[var(--border-strong)] opacity-70 hover:opacity-100'
                        }`}
                      >
                        {/* Left: Light */}
                        <div className="w-1/2 h-full bg-[#f8f8f6] p-1.5 flex flex-col justify-between border-r border-black/10">
                          <div className="w-2.5 h-2.5 rounded-full border border-black/15 bg-white flex items-center justify-center">
                            <div className="w-1 h-1 rounded-full bg-[var(--accent)]" />
                          </div>
                          <div className="flex flex-col gap-0.5">
                            <div className="w-full h-0.5 rounded-full bg-[var(--accent)]" />
                            <div className="w-4/5 h-0.5 rounded-full bg-neutral-300" />
                            <div className="w-3/5 h-0.5 rounded-full bg-neutral-300" />
                          </div>
                        </div>
                        {/* Right: Dark */}
                        <div className="w-1/2 h-full bg-[#181818] p-1.5 flex flex-col justify-between">
                          <div className="w-2.5 h-2.5 rounded-full border border-white/20 bg-neutral-800 flex items-center justify-center">
                            <div className="w-1 h-1 rounded-full bg-[var(--accent)]" />
                          </div>
                          <div className="flex flex-col gap-0.5">
                            <div className="w-full h-0.5 rounded-full bg-[var(--accent)]" />
                            <div className="w-4/5 h-0.5 rounded-full bg-neutral-600" />
                            <div className="w-3/5 h-0.5 rounded-full bg-neutral-600" />
                          </div>
                        </div>
                      </button>

                      {/* 2. Light Thumbnail */}
                      <button
                        type="button"
                        title="Jasny"
                        onClick={() => handleModeSelect('light')}
                        className={`w-[68px] h-[46px] rounded-lg overflow-hidden bg-[#ffffff] p-1.5 flex flex-col justify-between border transition-all cursor-pointer relative ${
                          formData.ui.theme === 'light'
                            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg)] shadow-md'
                            : 'border-[var(--border)] hover:border-[var(--border-strong)] opacity-70 hover:opacity-100'
                        }`}
                      >
                        <div className="w-2.5 h-2.5 rounded-full border border-black/15 bg-neutral-100 flex items-center justify-center">
                          <div className="w-1 h-1 rounded-full bg-blue-500" />
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <div className="w-full h-0.5 rounded-full bg-blue-500" />
                          <div className="w-4/5 h-0.5 rounded-full bg-neutral-300" />
                          <div className="w-3/5 h-0.5 rounded-full bg-neutral-300" />
                        </div>
                      </button>

                      {/* 3. Dark Thumbnail */}
                      <button
                        type="button"
                        title="Ciemny"
                        onClick={() => handleModeSelect('dark')}
                        className={`w-[68px] h-[46px] rounded-lg overflow-hidden bg-[#181818] p-1.5 flex flex-col justify-between border transition-all cursor-pointer relative ${
                          formData.ui.theme === 'dark'
                            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg)] shadow-md'
                            : 'border-[var(--border)] hover:border-[var(--border-strong)] opacity-70 hover:opacity-100'
                        }`}
                      >
                        <div className="w-2.5 h-2.5 rounded-full border border-white/20 bg-neutral-800 flex items-center justify-center">
                          <div className="w-1 h-1 rounded-full bg-blue-400" />
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <div className="w-full h-0.5 rounded-full bg-blue-400" />
                          <div className="w-4/5 h-0.5 rounded-full bg-neutral-600" />
                          <div className="w-3/5 h-0.5 rounded-full bg-neutral-600" />
                        </div>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Card 2: Visual Style Options (Separate Light & Dark OR Single Unified) */}
                {formData.ui.separate_light_dark ? (
                  <>
                    {/* Card 2A: Motyw jasny */}
                    <div className="chatgpt-card !overflow-visible relative z-30">
                      {/* Row 1: Motyw jasny */}
                      <div className="chatgpt-setting-row is-compact">
                        <div className="text-sm font-medium text-[var(--fg-heading)]">Motyw jasny</div>
                        <div className="flex items-center gap-2">
                          {themeFeedback &&
                            (themeFeedback.type === 'copy-light' || themeFeedback.type === 'export-light') && (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white bg-[var(--accent)] px-2.5 py-0.5 rounded-full shadow-xs whitespace-nowrap animate-in fade-in zoom-in-95 duration-150">
                                <Check size={11} strokeWidth={2.5} />
                                {themeFeedback.message}
                              </span>
                            )}
                          <button
                            type="button"
                            onClick={() => handleExportTheme('light')}
                            title="Pobierz konfigurację motywu jasnego jako plik JSON"
                            className="p-1.5 text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--control-bg)] rounded-md transition-colors cursor-pointer"
                          >
                            {themeFeedback?.type === 'export-light' ? (
                              <Check size={14} className="text-emerald-400" />
                            ) : (
                              <Download size={14} />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyThemeConfig('light')}
                            title="Kopiuj konfigurację motywu jasnego do schowka"
                            className="p-1.5 text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--control-bg)] rounded-md transition-colors cursor-pointer"
                          >
                            {themeFeedback?.type === 'copy-light' ? (
                              <Check size={14} className="text-emerald-400" />
                            ) : (
                              <Copy size={14} />
                            )}
                          </button>
                          <ThemePickerDropdown
                            currentPresetId={lightPreset}
                            onSelectPreset={handleLightPresetChange}
                            currentMode="light"
                          />
                        </div>
                      </div>

                      {/* Row 2: Akcent (Jasny) */}
                      <div className="chatgpt-setting-row is-compact">
                        <div className="text-sm font-medium text-[var(--fg-heading)]">Akcent</div>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="color"
                            ref={lightAccentPickerRef}
                            value={lightAccent}
                            onChange={(e) => handleLightAccentChange(e.target.value)}
                            className="sr-only"
                          />
                          <ColorPresetDropdown
                            value={lightAccent}
                            onChange={handleLightAccentChange}
                            presets={ACCENT_PRESETS}
                            onCustomClick={(c) => openColorPicker(lightAccentPickerRef, c)}
                            customOptionLabel={
                              !ACCENT_PRESETS.some(
                                (p) => p.value.toLowerCase() === lightAccent.toLowerCase()
                              )
                                ? lightPresetPalette &&
                                  lightPresetPalette.accent.toLowerCase() === lightAccent.toLowerCase()
                                  ? `Domyślny motywu (${lightPresetObj.name.split(' (')[0]})`
                                  : 'Niestandardowy'
                                : undefined
                            }
                            title="Wybierz kolor akcentu dla motywu jasnego"
                            ariaLabel="Akcent (motyw jasny)"
                          />
                        </div>
                      </div>

                      {/* Row 3: Tło (Jasny) */}
                      <div className="chatgpt-setting-row is-compact">
                        <div className="text-sm font-medium text-[var(--fg-heading)]">Tło</div>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="color"
                            ref={lightBgPickerRef}
                            value={lightBg}
                            onChange={(e) => handleLightBgChange(e.target.value)}
                            className="sr-only"
                          />
                          <ColorPresetDropdown
                            value={lightBg}
                            onChange={handleLightBgChange}
                            presets={BG_PRESETS}
                            onCustomClick={(c) => openColorPicker(lightBgPickerRef, c)}
                            customOptionLabel={
                              !BG_PRESETS.some((p) => p.value.toLowerCase() === lightBg.toLowerCase())
                                ? lightPresetPalette &&
                                  lightPresetPalette.bg.toLowerCase() === lightBg.toLowerCase()
                                  ? `Domyślny motywu (${lightPresetObj.name.split(' (')[0]})`
                                  : 'Własny'
                                : undefined
                            }
                            title="Wybierz kolor tła dla motywu jasnego"
                            ariaLabel="Tło (motyw jasny)"
                          />
                        </div>
                      </div>

                      {/* Row 4: Pierwszy plan (Jasny) */}
                      <div className="chatgpt-setting-row is-compact">
                        <div className="text-sm font-medium text-[var(--fg-heading)]">Pierwszy plan</div>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="color"
                            ref={lightFgPickerRef}
                            value={lightFg}
                            onChange={(e) => handleLightFgChange(e.target.value)}
                            className="sr-only"
                          />
                          <ColorPresetDropdown
                            value={lightFg}
                            onChange={handleLightFgChange}
                            presets={FG_PRESETS}
                            onCustomClick={(c) => openColorPicker(lightFgPickerRef, c)}
                            customOptionLabel={
                              !FG_PRESETS.some((p) => p.value.toLowerCase() === lightFg.toLowerCase())
                                ? lightPresetPalette &&
                                  lightPresetPalette.fgHeading.toLowerCase() === lightFg.toLowerCase()
                                  ? `Domyślny motywu (${lightPresetObj.name.split(' (')[0]})`
                                  : 'Własny'
                                : undefined
                            }
                            title="Wybierz kolor pierwszego planu dla motywu jasnego"
                            ariaLabel="Pierwszy plan (motyw jasny)"
                          />
                        </div>
                      </div>

                      {/* Row 5: Czcionka (Jasny) */}
                      <div className="chatgpt-setting-row is-compact">
                        <div className="text-sm font-medium text-[var(--fg-heading)]">Czcionka</div>
                        <FontPickerDropdown
                          value={lightFont}
                          onChange={(val) => handleLightFontChange(val)}
                          systemFonts={systemFonts}
                          topOptions={[{ label: 'System', value: 'system' }]}
                          ariaLabel="Wybierz czcionkę dla motywu jasnego"
                        />
                      </div>
                    </div>

                    {/* Card 2B: Motyw ciemny */}
                    <div className="chatgpt-card !overflow-visible relative z-20">
                      {/* Row 1: Motyw ciemny */}
                      <div className="chatgpt-setting-row is-compact">
                        <div className="text-sm font-medium text-[var(--fg-heading)]">Motyw ciemny</div>
                        <div className="flex items-center gap-2">
                          {themeFeedback &&
                            (themeFeedback.type === 'copy-dark' || themeFeedback.type === 'export-dark') && (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white bg-[var(--accent)] px-2.5 py-0.5 rounded-full shadow-xs whitespace-nowrap animate-in fade-in zoom-in-95 duration-150">
                                <Check size={11} strokeWidth={2.5} />
                                {themeFeedback.message}
                              </span>
                            )}
                          <button
                            type="button"
                            onClick={() => handleExportTheme('dark')}
                            title="Pobierz konfigurację motywu ciemnego jako plik JSON"
                            className="p-1.5 text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--control-bg)] rounded-md transition-colors cursor-pointer"
                          >
                            {themeFeedback?.type === 'export-dark' ? (
                              <Check size={14} className="text-emerald-400" />
                            ) : (
                              <Download size={14} />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyThemeConfig('dark')}
                            title="Kopiuj konfigurację motywu ciemnego do schowka"
                            className="p-1.5 text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--control-bg)] rounded-md transition-colors cursor-pointer"
                          >
                            {themeFeedback?.type === 'copy-dark' ? (
                              <Check size={14} className="text-emerald-400" />
                            ) : (
                              <Copy size={14} />
                            )}
                          </button>
                          <ThemePickerDropdown
                            currentPresetId={darkPreset}
                            onSelectPreset={handleDarkPresetChange}
                            currentMode="dark"
                          />
                        </div>
                      </div>

                      {/* Row 2: Akcent (Ciemny) */}
                      <div className="chatgpt-setting-row is-compact">
                        <div className="text-sm font-medium text-[var(--fg-heading)]">Akcent</div>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="color"
                            ref={darkAccentPickerRef}
                            value={darkAccent}
                            onChange={(e) => handleDarkAccentChange(e.target.value)}
                            className="sr-only"
                          />
                          <ColorPresetDropdown
                            value={darkAccent}
                            onChange={handleDarkAccentChange}
                            presets={ACCENT_PRESETS}
                            onCustomClick={(c) => openColorPicker(darkAccentPickerRef, c)}
                            customOptionLabel={
                              !ACCENT_PRESETS.some(
                                (p) => p.value.toLowerCase() === darkAccent.toLowerCase()
                              )
                                ? darkPresetPalette &&
                                  darkPresetPalette.accent.toLowerCase() === darkAccent.toLowerCase()
                                  ? `Domyślny motywu (${darkPresetObj.name.split(' (')[0]})`
                                  : 'Niestandardowy'
                                : undefined
                            }
                            title="Wybierz kolor akcentu dla motywu ciemnego"
                            ariaLabel="Akcent (motyw ciemny)"
                          />
                        </div>
                      </div>

                      {/* Row 3: Tło (Ciemny) */}
                      <div className="chatgpt-setting-row is-compact">
                        <div className="text-sm font-medium text-[var(--fg-heading)]">Tło</div>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="color"
                            ref={darkBgPickerRef}
                            value={darkBg}
                            onChange={(e) => handleDarkBgChange(e.target.value)}
                            className="sr-only"
                          />
                          <ColorPresetDropdown
                            value={darkBg}
                            onChange={handleDarkBgChange}
                            presets={BG_PRESETS}
                            onCustomClick={(c) => openColorPicker(darkBgPickerRef, c)}
                            customOptionLabel={
                              !BG_PRESETS.some((p) => p.value.toLowerCase() === darkBg.toLowerCase())
                                ? darkPresetPalette &&
                                  darkPresetPalette.bg.toLowerCase() === darkBg.toLowerCase()
                                  ? `Domyślny motywu (${darkPresetObj.name.split(' (')[0]})`
                                  : 'Własny'
                                : undefined
                            }
                            title="Wybierz kolor tła dla motywu ciemnego"
                            ariaLabel="Tło (motyw ciemny)"
                          />
                        </div>
                      </div>

                      {/* Row 4: Pierwszy plan (Ciemny) */}
                      <div className="chatgpt-setting-row is-compact">
                        <div className="text-sm font-medium text-[var(--fg-heading)]">Pierwszy plan</div>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="color"
                            ref={darkFgPickerRef}
                            value={darkFg}
                            onChange={(e) => handleDarkFgChange(e.target.value)}
                            className="sr-only"
                          />
                          <ColorPresetDropdown
                            value={darkFg}
                            onChange={handleDarkFgChange}
                            presets={FG_PRESETS}
                            onCustomClick={(c) => openColorPicker(darkFgPickerRef, c)}
                            customOptionLabel={
                              !FG_PRESETS.some((p) => p.value.toLowerCase() === darkFg.toLowerCase())
                                ? darkPresetPalette &&
                                  darkPresetPalette.fgHeading.toLowerCase() === darkFg.toLowerCase()
                                  ? `Domyślny motywu (${darkPresetObj.name.split(' (')[0]})`
                                  : 'Własny'
                                : undefined
                            }
                            title="Wybierz kolor pierwszego planu dla motywu ciemnego"
                            ariaLabel="Pierwszy plan (motyw ciemny)"
                          />
                        </div>
                      </div>

                      {/* Row 5: Czcionka (Ciemny) */}
                      <div className="chatgpt-setting-row is-compact">
                        <div className="text-sm font-medium text-[var(--fg-heading)]">Czcionka</div>
                        <FontPickerDropdown
                          value={darkFont}
                          onChange={(val) => handleDarkFontChange(val)}
                          systemFonts={systemFonts}
                          topOptions={[{ label: 'System', value: 'system' }]}
                          ariaLabel="Wybierz czcionkę dla motywu ciemnego"
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  /* Single Unified Card: Motyw */
                  <div className="chatgpt-card !overflow-visible relative z-30">
                    {/* Row 1: Motyw */}
                    <div className="chatgpt-setting-row is-compact">
                      <div className="text-sm font-medium text-[var(--fg-heading)]">Motyw</div>
                      <div className="flex items-center gap-2">
                        {themeFeedback && !themeFeedback.type.includes('-') && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white bg-[var(--accent)] px-2.5 py-0.5 rounded-full shadow-xs whitespace-nowrap animate-in fade-in zoom-in-95 duration-150">
                            <Check size={11} strokeWidth={2.5} />
                            {themeFeedback.message}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleExportTheme()}
                          title="Pobierz konfigurację motywu jako plik JSON"
                          className="p-1.5 text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--control-bg)] rounded-md transition-colors cursor-pointer"
                        >
                          {themeFeedback?.type === 'export' ? (
                            <Check size={14} className="text-emerald-400" />
                          ) : (
                            <Download size={14} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyThemeConfig()}
                          title="Kopiuj konfigurację motywu do schowka"
                          className="p-1.5 text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--control-bg)] rounded-md transition-colors cursor-pointer"
                        >
                          {themeFeedback?.type === 'copy' ? (
                            <Check size={14} className="text-emerald-400" />
                          ) : (
                            <Copy size={14} />
                          )}
                        </button>
                        <ThemePickerDropdown
                          currentPresetId={currentPreset}
                          onSelectPreset={handlePresetChange}
                          currentMode={
                            formData.ui.theme === 'light'
                              ? 'light'
                              : formData.ui.theme === 'dark'
                                ? 'dark'
                                : typeof window !== 'undefined' &&
                                    window.matchMedia &&
                                    window.matchMedia('(prefers-color-scheme: dark)').matches
                                  ? 'dark'
                                  : 'light'
                          }
                        />
                      </div>
                    </div>

                    {/* Row 2: Akcent */}
                    <div className="chatgpt-setting-row is-compact">
                      <div className="text-sm font-medium text-[var(--fg-heading)]">Akcent</div>
                      <div className="flex items-center gap-2.5">
                        <input
                          type="color"
                          ref={accentPickerRef}
                          value={currentAccent}
                          onChange={(e) => handleAccentChange(e.target.value)}
                          className="sr-only"
                        />
                        <ColorPresetDropdown
                          value={currentAccent}
                          onChange={handleAccentChange}
                          presets={ACCENT_PRESETS}
                          onCustomClick={(c) => openColorPicker(accentPickerRef, c)}
                          customOptionLabel={
                            !ACCENT_PRESETS.some((p) => p.value.toLowerCase() === currentAccent.toLowerCase())
                              ? currentPresetPalette && currentPresetPalette.accent.toLowerCase() === currentAccent.toLowerCase()
                                ? `Domyślny motywu (${currentPresetObj.name.split(' (')[0]})`
                                : 'Własny'
                              : undefined
                          }
                          title="Wybierz kolor akcentu"
                          ariaLabel="Akcent"
                        />
                      </div>
                    </div>

                    {/* Row 3: Tło */}
                    <div className="chatgpt-setting-row is-compact">
                      <div className="text-sm font-medium text-[var(--fg-heading)]">Tło</div>
                      <div className="flex items-center gap-2.5">
                        <input
                          type="color"
                          ref={bgPickerRef}
                          value={currentBg}
                          onChange={(e) => handleBgChange(e.target.value)}
                          className="sr-only"
                        />
                        <ColorPresetDropdown
                          value={currentBg}
                          onChange={handleBgChange}
                          presets={BG_PRESETS}
                          onCustomClick={(c) => openColorPicker(bgPickerRef, c)}
                          customOptionLabel={
                            !BG_PRESETS.some((p) => p.value.toLowerCase() === currentBg.toLowerCase())
                              ? currentPresetPalette && currentPresetPalette.bg.toLowerCase() === currentBg.toLowerCase()
                                ? `Domyślny motywu (${currentPresetObj.name.split(' (')[0]})`
                                : 'Własny'
                              : undefined
                          }
                          title="Wybierz kolor tła"
                          ariaLabel="Tło"
                        />
                      </div>
                    </div>

                    {/* Row 4: Pierwszy plan */}
                    <div className="chatgpt-setting-row is-compact">
                      <div className="text-sm font-medium text-[var(--fg-heading)]">Pierwszy plan</div>
                      <div className="flex items-center gap-2.5">
                        <input
                          type="color"
                          ref={fgPickerRef}
                          value={currentFg}
                          onChange={(e) => handleFgChange(e.target.value)}
                          className="sr-only"
                        />
                        <ColorPresetDropdown
                          value={currentFg}
                          onChange={handleFgChange}
                          presets={FG_PRESETS}
                          onCustomClick={(c) => openColorPicker(fgPickerRef, c)}
                          customOptionLabel={
                            !FG_PRESETS.some((p) => p.value.toLowerCase() === currentFg.toLowerCase())
                              ? currentPresetPalette && currentPresetPalette.fgHeading.toLowerCase() === currentFg.toLowerCase()
                                ? `Domyślny motywu (${currentPresetObj.name.split(' (')[0]})`
                                : 'Własny'
                              : undefined
                          }
                          title="Wybierz kolor pierwszego planu"
                          ariaLabel="Pierwszy plan"
                        />
                      </div>
                    </div>

                    {/* Row 5: Czcionka */}
                    <div className="chatgpt-setting-row is-compact">
                      <div className="text-sm font-medium text-[var(--fg-heading)]">Czcionka</div>
                      <FontPickerDropdown
                        value={formData.ui.font_family || 'system'}
                        onChange={(val) => handleFontFamilyChange(val)}
                        systemFonts={systemFonts}
                        topOptions={[{ label: 'System', value: 'system' }]}
                        ariaLabel="Wybierz czcionkę interfejsu"
                      />
                    </div>
                  </div>
                )}

                {/* Collapsible: Zaawansowane v */}
                <div className="pt-2">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setIsAdvancedAppearanceOpen(!isAdvancedAppearanceOpen)}
                      className="flex items-center gap-1.5 text-xs font-medium text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer transition-colors"
                    >
                      <ChevronDown
                        size={14}
                        className={`transition-transform duration-200 ${isAdvancedAppearanceOpen ? 'rotate-180' : ''}`}
                      />
                      <span>Zaawansowane</span>
                    </button>

                    {isAdvancedCustomized && (
                      <button
                        type="button"
                        onClick={handleResetAdvancedAppearance}
                        className="text-xs font-medium text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer transition-colors hover:underline"
                        title="Przywróć domyślne wartości ustawień zaawansowanych wyglądu"
                      >
                        Przywróć ustawienia domyślne
                      </button>
                    )}
                  </div>

                  {isAdvancedAppearanceOpen && (
                    <div className="mt-3 space-y-3.5">
                      {/* Card 3: Font sizes */}
                      <div className="chatgpt-card">
                        {/* Rozmiar czcionki interfejsu użytkownika */}
                        <div className="chatgpt-setting-row">
                          <div>
                            <div className="text-sm font-medium text-[var(--fg-heading)]">
                              Rozmiar czcionki interfejsu użytkownika
                            </div>
                            <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                              Dostosuj podstawowy rozmiar tekstu w aplikacji
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            {(() => {
                              const currentUiSize = uiSizePreview ?? (formData.ui.ui_font_size ?? 14);
                              const uiPct = Math.round(((currentUiSize - 10) / (24 - 10)) * 100);
                              return (
                                <input
                                  type="range"
                                  min="10"
                                  max="24"
                                  step="1"
                                  value={currentUiSize}
                                  onPointerDown={handleUiSliderPointerDown}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    uiSizePreviewRef.current = val;
                                    setUiSizePreview(val);
                                  }}
                                  onKeyUp={() => {
                                    if (uiSizePreviewRef.current !== null) {
                                      handleUiFontSizeChange(uiSizePreviewRef.current);
                                      setUiSizePreview(null);
                                    }
                                  }}
                                  className="chatgpt-slider w-28 sm:w-36"
                                  style={{
                                    background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${uiPct}%, var(--border) ${uiPct}%, var(--border) 100%)`,
                                  }}
                                />
                              );
                            })()}
                            <PixelNumberInput
                              value={uiSizePreview ?? (formData.ui.ui_font_size ?? 14)}
                              min={10}
                              max={24}
                              defaultValue={14}
                              onChange={(val) => {
                                handleUiFontSizeChange(val);
                                setUiSizePreview(null);
                              }}
                              onPreviewChange={setUiSizePreview}
                              ariaLabel="Rozmiar czcionki interfejsu użytkownika"
                            />
                          </div>
                        </div>

                        {/* Rozmiar czcionki kodu */}
                        <div className="chatgpt-setting-row">
                          <div>
                            <div className="text-sm font-medium text-[var(--fg-heading)]">
                              Rozmiar czcionki kodu
                            </div>
                            <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                              Dopasuj podstawowy rozmiar używany dla kodu w czatach i różnicach
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            {(() => {
                              const currentCodeSize = codeSizePreview ?? (formData.ui.code_font_size ?? 12);
                              const codePct = Math.round(((currentCodeSize - 8) / (22 - 8)) * 100);
                              return (
                                <input
                                  type="range"
                                  min="8"
                                  max="22"
                                  step="1"
                                  value={currentCodeSize}
                                  onPointerDown={handleCodeSliderPointerDown}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    codeSizePreviewRef.current = val;
                                    setCodeSizePreview(val);
                                  }}
                                  onKeyUp={() => {
                                    if (codeSizePreviewRef.current !== null) {
                                      handleCodeFontSizeChange(codeSizePreviewRef.current);
                                      setCodeSizePreview(null);
                                    }
                                  }}
                                  className="chatgpt-slider w-28 sm:w-36"
                                  style={{
                                    background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${codePct}%, var(--border) ${codePct}%, var(--border) 100%)`,
                                  }}
                                />
                              );
                            })()}
                            <PixelNumberInput
                              value={codeSizePreview ?? (formData.ui.code_font_size ?? 12)}
                              min={8}
                              max={22}
                              defaultValue={12}
                              onChange={(val) => {
                                handleCodeFontSizeChange(val);
                                setCodeSizePreview(null);
                              }}
                              onPreviewChange={setCodeSizePreview}
                              ariaLabel="Rozmiar czcionki kodu"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Card 4: Motion & Modes */}
                      <div className="chatgpt-card">
                        {/* Ogranicz ruch */}
                        <div className="chatgpt-setting-row">
                          <div>
                            <div className="text-sm font-medium text-[var(--fg-heading)]">
                              Ogranicz ruch
                            </div>
                            <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                              Ogranicz animacje lub dostosuj do systemu
                            </div>
                          </div>
                          <div className="chatgpt-segmented-control">
                            <button
                              type="button"
                              onClick={() => handleMotionChange('system')}
                              className={`chatgpt-segmented-btn ${(formData.ui.reduce_motion || 'system') === 'system' ? 'active' : ''}`}
                            >
                              System
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMotionChange('enabled')}
                              className={`chatgpt-segmented-btn ${formData.ui.reduce_motion === 'enabled' ? 'active' : ''}`}
                            >
                              Włączone
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMotionChange('disabled')}
                              className={`chatgpt-segmented-btn ${formData.ui.reduce_motion === 'disabled' ? 'active' : ''}`}
                            >
                              Wył.
                            </button>
                          </div>
                        </div>

                        {/* Osobne ustawienia trybu jasnego i ciemnego */}
                        <div className="chatgpt-setting-row">
                          <div>
                            <div className="text-sm font-medium text-[var(--fg-heading)]">
                              Osobne ustawienia trybu jasnego i ciemnego
                            </div>
                            <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                              Wybierz dla każdego motyw, kolory i czcionkę
                            </div>
                          </div>
                          <label className="switch">
                            <input
                              type="checkbox"
                              className="switch-input"
                              checked={formData.ui.separate_light_dark ?? false}
                              onChange={(e) => handleSeparateLightDarkChange(e.target.checked)}
                            />
                            <span className="switch-track" />
                          </label>
                        </div>
                      </div>

                      {/* Card 5: Typography styles, Translucent sidebar, Contrast */}
                      <div className="chatgpt-card !overflow-visible relative z-30">
                        {/* Styl czcionki interfejsu */}
                        <div className="chatgpt-setting-row is-compact">
                          <div className="text-sm font-medium text-[var(--fg-heading)]">
                            Styl czcionki interfejsu
                          </div>
                          <FontStylePickerDropdown
                            value={formData.ui.ui_font_style || 'normal'}
                            onChange={(val) => handleUiFontStyleChange(val)}
                            options={getStylesForFamily(formData.ui.font_family || 'system')}
                            fontFamily={formData.ui.font_family || 'system'}
                            ariaLabel="Styl czcionki interfejsu"
                          />
                        </div>

                        {/* Czcionka treści */}
                        <div className="chatgpt-setting-row is-compact">
                          <div className="text-sm font-medium text-[var(--fg-heading)]">
                            Czcionka treści
                          </div>
                          <div className="flex items-center gap-2">
                            <FontPickerDropdown
                              value={formData.ui.content_font || 'same_as_ui'}
                              onChange={(val) => handleContentFontChange(val)}
                              systemFonts={systemFonts}
                              topOptions={[
                                { label: 'Taka sama jak czcionka interfejsu', value: 'same_as_ui' },
                                { label: 'System', value: 'system' },
                              ]}
                              ariaLabel="Wybierz czcionkę treści"
                            />
                            <FontStylePickerDropdown
                              value={formData.ui.content_font_style || 'normal'}
                              onChange={(val) => handleContentFontStyleChange(val)}
                              options={getStylesForFamily(
                                formData.ui.content_font === 'same_as_ui'
                                  ? formData.ui.font_family || 'system'
                                  : formData.ui.content_font || 'system'
                              )}
                              fontFamily={
                                formData.ui.content_font === 'same_as_ui'
                                  ? formData.ui.font_family || 'system'
                                  : formData.ui.content_font || 'system'
                              }
                              ariaLabel="Styl czcionki treści"
                            />
                          </div>
                        </div>

                        {/* Czcionka kodu */}
                        <div className="chatgpt-setting-row is-compact">
                          <div className="text-sm font-medium text-[var(--fg-heading)]">
                            Czcionka kodu
                          </div>
                          <div className="flex items-center gap-2">
                            <FontPickerDropdown
                              value={formData.ui.code_font || 'system'}
                              onChange={(val) => handleCodeFontChange(val)}
                              systemFonts={systemFonts}
                              topOptions={[
                                { label: 'System', value: 'system' },
                                { label: 'Consolas', value: 'Consolas' },
                                { label: 'Courier New', value: 'Courier New' },
                                { label: 'Cascadia Code', value: 'Cascadia Code' },
                              ]}
                              ariaLabel="Wybierz czcionkę kodu"
                            />
                            <FontStylePickerDropdown
                              value={formData.ui.code_font_style || 'normal'}
                              onChange={(val) => handleCodeFontStyleChange(val)}
                              options={getStylesForFamily(formData.ui.code_font || 'system')}
                              fontFamily={formData.ui.code_font || 'system'}
                              ariaLabel="Styl czcionki kodu"
                            />
                          </div>
                        </div>

                        {/* Przezroczysty panel boczny */}
                        <div className="chatgpt-setting-row is-compact">
                          <div className="text-sm font-medium text-[var(--fg-heading)]">
                            Przezroczysty panel boczny
                          </div>
                          <label className="switch">
                            <input
                              type="checkbox"
                              className="switch-input"
                              checked={formData.ui.translucent_sidebar ?? true}
                              onChange={(e) => handleTranslucentSidebarChange(e.target.checked)}
                            />
                            <span className="switch-track" />
                          </label>
                        </div>

                        {/* Kontrast */}
                        <div className="chatgpt-setting-row is-compact">
                          <div className="text-sm font-medium text-[var(--fg-heading)]">
                            Kontrast
                          </div>
                          <div className="flex items-center gap-3 w-52">
                            {(() => {
                              const contrastVal = formData.ui.contrast ?? 60;
                              const contrastPct = Math.round(((contrastVal - 20) / (100 - 20)) * 100);
                              return (
                                <input
                                  type="range"
                                  min="20"
                                  max="100"
                                  step="5"
                                  value={contrastVal}
                                  onChange={(e) => handleContrastChange(Number(e.target.value))}
                                  className="chatgpt-slider flex-1"
                                  style={{
                                    background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${contrastPct}%, var(--border) ${contrastPct}%, var(--border) 100%)`,
                                  }}
                                />
                              );
                            })()}
                            <span className="text-xs font-mono text-[var(--fg)] min-w-[24px] text-right">
                              {formData.ui.contrast ?? 60}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Card 6: Audio cues */}
                      <div className="chatgpt-card">
                        <div className="chatgpt-setting-row">
                          <div>
                            <div className="text-sm font-medium text-[var(--fg-heading)]">
                              Dźwięki powiadomień (Audio Cues)
                            </div>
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
                              className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                            >
                              <Camera size={13} className="shrink-0" />
                              <span>Migawka OCR</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => soundEffects.playSuccessChime()}
                              className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                            >
                              <Bell size={13} className="shrink-0" />
                              <span>Chime Sukcesu</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => soundEffects.playRecordStart()}
                              className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                            >
                              <Mic size={13} className="shrink-0" />
                              <span>Start Dyktowania</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => soundEffects.playRecordStop()}
                              className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                            >
                              <Square size={13} className="shrink-0" />
                              <span>Stop Dyktowania</span>
                            </button>
                          </div>
                        )}
                      </div>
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

              {/* Helpful tip explaining interactive key capture */}
              <div className="p-3 bg-[var(--control-bg)]/40 border border-[var(--border)] rounded-xl flex items-start gap-2.5 text-xs text-[var(--fg-dim)]">
                <Lightbulb size={16} className="text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <span className="font-semibold text-[var(--fg-heading)]">
                    Interaktywne nagrywanie skrótu:
                  </span>
                  <p>
                    Kliknij na dowolny skrót poniżej, aby włączyć nasłuchiwanie i wcisnąć pożądaną kombinację na klawiaturze (np. <kbd className="px-1 py-0.2 bg-[var(--bg)] border border-[var(--border)] rounded text-[10px] font-mono font-semibold text-[var(--fg)]">Ctrl+Alt+Q</kbd> lub pojedynczy klawisz funkcyjny <kbd className="px-1 py-0.2 bg-[var(--bg)] border border-[var(--border)] rounded text-[10px] font-mono font-semibold text-[var(--fg)]">F2</kbd>). Klawisz <kbd className="px-1 py-0.2 bg-[var(--bg)] border border-[var(--border)] rounded text-[10px] font-mono font-semibold text-[var(--fg)]">Esc</kbd> anuluje nasłuchiwanie, a <kbd className="px-1 py-0.2 bg-[var(--bg)] border border-[var(--border)] rounded text-[10px] font-mono font-semibold text-[var(--fg)]">Backspace</kbd> czyści skrót.
                  </p>
                </div>
              </div>

              <SettingSection title="Globalne skróty Windows Hook">
                <SettingRow
                  label="Zaznaczenie obszaru ekranu (OCR)"
                  description="Błyskawiczny zrzut wybranego fragmentu ekranu i natychmiastowe rozpoznanie tekstu"
                  tooltipText={t('tooltips.hotkeyOcr')}
                  control={
                    <HotkeyRecorder
                      value={formData.ui.global_hotkey || 'Control+Alt+Q'}
                      defaultValue="Control+Alt+Q"
                      label="Zaznaczenie obszaru ekranu (OCR)"
                      onChange={(val) => updateSetting('ui', 'global_hotkey', val)}
                    />
                  }
                />

                <SettingRow
                  label="Tłumaczenie zaznaczenia (Pop-up Selection)"
                  description="Wyświetla pływające okno HUD z tłumaczeniem zaznaczonego tekstu"
                  tooltipText={t('tooltips.hotkeySelection')}
                  control={
                    <HotkeyRecorder
                      value={formData.ui.selection_hotkey || 'Control+Alt+T'}
                      defaultValue="Control+Alt+T"
                      label="Tłumaczenie zaznaczenia (Pop-up Selection)"
                      onChange={(val) => updateSetting('ui', 'selection_hotkey', val)}
                    />
                  }
                />

                <SettingRow
                  label="Tłumacz i zastąp zaznaczenie (Translate & Replace)"
                  description="Tłumaczy zaznaczony tekst i natychmiast podmienia go w edytorze"
                  tooltipText={t('tooltips.hotkeyReplace')}
                  control={
                    <HotkeyRecorder
                      value={formData.ui.replace_hotkey || 'Control+Alt+R'}
                      defaultValue="Control+Alt+R"
                      label="Tłumacz i zastąp zaznaczenie (Translate & Replace)"
                      onChange={(val) => updateSetting('ui', 'replace_hotkey', val)}
                    />
                  }
                />

                <SettingRow
                  label="Dyktowanie głosem (Dictate & Paste)"
                  description="Włącza mikrofon i automatycznie wkleja transkrybowaną mowę w pozycji kursora"
                  tooltipText={t('tooltips.hotkeyDictation')}
                  control={
                    <HotkeyRecorder
                      value={formData.ui.dictation_hotkey || 'Control+Alt+D'}
                      defaultValue="Control+Alt+D"
                      label="Dyktowanie głosem (Dictate & Paste)"
                      onChange={(val) => updateSetting('ui', 'dictation_hotkey', val)}
                    />
                  }
                />

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      updateSection('ui', {
                        global_hotkey: 'Control+Alt+Q',
                        selection_hotkey: 'Control+Alt+T',
                        replace_hotkey: 'Control+Alt+R',
                        dictation_hotkey: 'Control+Alt+D',
                      });
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs text-[var(--fg-dim)] hover:text-[var(--accent)] hover:border-[var(--accent)] bg-[var(--control-bg)]/40 hover:bg-[var(--accent)]/10 transition-colors cursor-pointer"
                  >
                    <RotateCcw size={13} />
                    <span>Przywróć wszystkie domyślne skróty</span>
                  </button>
                </div>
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

              <SettingSection title="Domyślny silnik OCR">
                <SettingRow
                  label="Domyślny silnik OCR"
                  description="Silnik roboczy wybierasz bezpośrednio w widoku OCR & Tłumacz (to pole jest z nim w pełni zsynchronizowane)"
                  control={
                    <SearchableSelect
                      id="active-ocr-engine"
                      value={canonicalizeOcrId(formData.ocr.active_engine || 'windows_ocr')}
                      onChange={(val) => updateSetting('ocr', 'active_engine', val)}
                      groups={ocrSelectGroups}
                      placeholder="Wybierz silnik OCR..."
                      searchPlaceholder="Szukaj silnika OCR (Windows, PP-OCR, Rapid, Tesseract)..."
                      className="w-72 sm:w-80"
                    />
                  }
                />

                {/* Contextual OCR status & configuration card */}
                {(() => {
                  const activeOcrId = canonicalizeOcrId(formData.ocr.active_engine || 'windows_ocr');

                  if (activeOcrId === 'windows_ocr') {
                    return (
                      <div className="px-4 py-2.5 bg-emerald-500/5 border-t border-[var(--border)]/35 text-xs text-emerald-300 flex items-center gap-2">
                        <CheckCircle2 size={13} className="shrink-0 text-emerald-400" />
                        <span>
                          Windows Media OCR — <strong>wbudowany w system Windows 10/11</strong>. Działa w 100% lokalnie i offline z zerowym opóźnieniem (0 ms). Nie wymaga konfiguracji ani instalacji plików.
                        </span>
                      </div>
                    );
                  }

                  if (activeOcrId === 'tesseract') {
                    const hasPath = Boolean(formData.ocr.tesseract_exe_path);
                    return (
                      <div className={`px-4 py-3.5 border-t text-xs space-y-2.5 ${hasPath ? 'bg-[var(--control-bg)]/25 border-[var(--border)]/35' : 'bg-amber-500/10 border-amber-500/25'}`}>
                        <div className="flex items-start gap-2.5">
                          <div className={`p-1.5 rounded shrink-0 mt-0.5 ${hasPath ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/20 text-amber-300'}`}>
                            {hasPath ? <CheckCircle2 size={16} /> : <FolderOpen size={16} />}
                          </div>
                          <div className="space-y-1">
                            <div className="font-semibold flex items-center gap-2 flex-wrap">
                              <span className={hasPath ? 'text-[var(--fg-heading)]' : 'text-amber-200'}>
                                Tesseract OCR (Lokalny silnik open-source)
                              </span>
                              {hasPath ? (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                                  Ścieżka skonfigurowana
                                </span>
                              ) : (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-medium">
                                  Wymagana ścieżka do tesseract.exe
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                              {hasPath
                                ? `Skonfigurowana ścieżka: ${formData.ocr.tesseract_exe_path}`
                                : 'Wymaga zainstalowanego pakietu Tesseract-OCR w systemie Windows i wskazania ścieżki do pliku tesseract.exe.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                          <button
                            type="button"
                            onClick={() => navigateToPluginSettings('tesseract_ocr')}
                            className={`${hasPath ? 'btn-secondary' : 'btn-primary'} !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium`}
                          >
                            <Settings size={13} />
                            <span>{hasPath ? 'Zarządzaj wtyczką Tesseract OCR' : 'Skonfiguruj wtyczkę Tesseract OCR (Wskaż plik)'}</span>
                            <ArrowRight size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSetting('ocr', 'active_engine', 'windows_ocr')}
                            className="btn-secondary !py-1.5 !px-3 text-xs"
                          >
                            Przełącz na Windows Media OCR (Wbudowany)
                          </button>
                        </div>
                      </div>
                    );
                  }

                  if (activeOcrId === 'capture2text') {
                    const hasPath = Boolean(formData.ocr.capture2text_exe_path);
                    return (
                      <div className={`px-4 py-3.5 border-t text-xs space-y-2.5 ${hasPath ? 'bg-[var(--control-bg)]/25 border-[var(--border)]/35' : 'bg-amber-500/10 border-amber-500/25'}`}>
                        <div className="flex items-start gap-2.5">
                          <div className={`p-1.5 rounded shrink-0 mt-0.5 ${hasPath ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/20 text-amber-300'}`}>
                            {hasPath ? <CheckCircle2 size={16} /> : <FolderOpen size={16} />}
                          </div>
                          <div className="space-y-1">
                            <div className="font-semibold flex items-center gap-2 flex-wrap">
                              <span className={hasPath ? 'text-[var(--fg-heading)]' : 'text-amber-200'}>
                                Capture2Text CLI
                              </span>
                              {hasPath ? (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                                  Ścieżka skonfigurowana
                                </span>
                              ) : (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-medium">
                                  Wymagana ścieżka do Capture2Text_CLI.exe
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                              {hasPath
                                ? `Skonfigurowana ścieżka: ${formData.ocr.capture2text_exe_path}`
                                : 'Wymaga pobrania pakietu Capture2Text i wskazania ścieżki do pliku wykonywalnego CLI.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                          <button
                            type="button"
                            onClick={() => navigateToPluginSettings('capture2text_ocr')}
                            className={`${hasPath ? 'btn-secondary' : 'btn-primary'} !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium`}
                          >
                            <Settings size={13} />
                            <span>{hasPath ? 'Zarządzaj wtyczką Capture2Text' : 'Skonfiguruj wtyczkę Capture2Text (Wskaż plik)'}</span>
                            <ArrowRight size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSetting('ocr', 'active_engine', 'windows_ocr')}
                            className="btn-secondary !py-1.5 !px-3 text-xs"
                          >
                            Przełącz na Windows Media OCR (Wbudowany)
                          </button>
                        </div>
                      </div>
                    );
                  }

                  if (activeOcrId === 'pp_ocrv6' || activeOcrId === 'rapid_ocr') {
                    const engineKey = activeOcrId === 'pp_ocrv6' ? 'pp_ocrv6' : 'rapid_ocr';
                    const modelId = activeOcrId === 'pp_ocrv6' ? (formData.ocr.pp_ocrv6_tier || 'small') : 'ppocrv6-small';
                    const key = `${engineKey}:${modelId}`;
                    return (
                      <div className="p-4 border-t border-[var(--border)]/35">
                        <ModelStatusCard
                          engine={engineKey}
                          modelId={modelId}
                          title={activeOcrId === 'pp_ocrv6' ? `PP-OCRv6 (${modelId})` : 'RapidOCR (PP-OCRv6 Small)'}
                          description="Lokalny neuronowy model OCR wykorzystujący wagi ONNX Runtime do precyzyjnego rozpoznawania tekstu w 100% offline."
                          status={modelStatuses[key]}
                          isDownloading={modelDownloading[key]}
                          progress={modelProgresses[key]}
                          onDownload={() => handleDownloadModel(engineKey, modelId)}
                          onOpenFolder={() => api.openModelsFolder(engineKey)}
                          modelsDir={activeOcrId === 'pp_ocrv6' ? formData.ocr.pp_ocrv6_models_dir : formData.ocr.rapid_ocr_models_dir}
                          onModelsDirChange={(val) => updateSetting('ocr', activeOcrId === 'pp_ocrv6' ? 'pp_ocrv6_models_dir' : 'rapid_ocr_models_dir', val)}
                          dirLabel={`Katalog modeli ${activeOcrId === 'pp_ocrv6' ? 'PP-OCRv6' : 'RapidOCR'} (opcjonalnie):`}
                          dirPlaceholder={`Automatycznie: models/${engineKey}/ lub AppData`}
                        />
                      </div>
                    );
                  }

                  if (activeOcrId === 'baidu') {
                    const hasKey = Boolean(formData.ocr.baidu_api_key && formData.ocr.baidu_secret_key);
                    return (
                      <div className={`px-4 py-3.5 border-t text-xs space-y-2.5 ${hasKey ? 'bg-[var(--control-bg)]/25 border-[var(--border)]/35' : 'bg-amber-500/10 border-amber-500/25'}`}>
                        <div className="flex items-start gap-2.5">
                          <div className={`p-1.5 rounded shrink-0 mt-0.5 ${hasKey ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/20 text-amber-300'}`}>
                            {hasKey ? <CheckCircle2 size={16} /> : <KeyRound size={16} />}
                          </div>
                          <div className="space-y-1">
                            <div className="font-semibold flex items-center gap-2 flex-wrap">
                              <span className={hasKey ? 'text-[var(--fg-heading)]' : 'text-amber-200'}>
                                Baidu AIP OCR (Chmura Baidu Cloud)
                              </span>
                              {hasKey ? (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                                  Klucze skonfigurowane
                                </span>
                              ) : (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-medium">
                                  Wymagane klucze API Baidu
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                              Chmurowy silnik OCR Baidu o wysokiej precyzji dla języków azjatyckich. Wymaga konta na ai.baidu.com.
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                          <button
                            type="button"
                            onClick={() => navigateToPluginSettings('baidu_ocr')}
                            className={`${hasKey ? 'btn-secondary' : 'btn-primary'} !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium`}
                          >
                            <Settings size={13} />
                            <span>{hasKey ? 'Zarządzaj wtyczką Baidu AIP' : 'Skonfiguruj wtyczkę Baidu AIP (Wpisz klucze)'}</span>
                            <ArrowRight size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSetting('ocr', 'active_engine', 'windows_ocr')}
                            className="btn-secondary !py-1.5 !px-3 text-xs"
                          >
                            Przełącz na Windows Media OCR (Darmowy)
                          </button>
                        </div>
                      </div>
                    );
                  }

                  if (activeOcrId === 'google_vision_ocr') {
                    const hasCreds = Boolean(formData.ocr.google_vision_creds_path);
                    return (
                      <div className={`px-4 py-3.5 border-t text-xs space-y-2.5 ${hasCreds ? 'bg-[var(--control-bg)]/25 border-[var(--border)]/35' : 'bg-amber-500/10 border-amber-500/25'}`}>
                        <div className="flex items-start gap-2.5">
                          <div className={`p-1.5 rounded shrink-0 mt-0.5 ${hasCreds ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/20 text-amber-300'}`}>
                            {hasCreds ? <CheckCircle2 size={16} /> : <KeyRound size={16} />}
                          </div>
                          <div className="space-y-1">
                            <div className="font-semibold flex items-center gap-2 flex-wrap">
                              <span className={hasCreds ? 'text-[var(--fg-heading)]' : 'text-amber-200'}>
                                Google Cloud Vision API
                              </span>
                              {hasCreds ? (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                                  Poświadczenia skonfigurowane
                                </span>
                              ) : (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-medium">
                                  Wymagany plik JSON GCP
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                              Oficjalna usługa OCR Google Cloud Platform. Wymaga pliku klucza Service Account pobranego z konsoli GCP.
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                          <button
                            type="button"
                            onClick={() => navigateToPluginSettings('google_vision_ocr')}
                            className={`${hasCreds ? 'btn-secondary' : 'btn-primary'} !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium`}
                          >
                            <Settings size={13} />
                            <span>{hasCreds ? 'Zarządzaj wtyczką Google Cloud Vision' : 'Skonfiguruj wtyczkę Google Cloud Vision (Wskaż JSON)'}</span>
                            <ArrowRight size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSetting('ocr', 'active_engine', 'google_free')}
                            className="btn-secondary !py-1.5 !px-3 text-xs"
                          >
                            Przełącz na Google Vision Free (Darmowy)
                          </button>
                        </div>
                      </div>
                    );
                  }

                  if (activeOcrId === 'google_free') {
                    return (
                      <div className="px-4 py-2.5 bg-emerald-500/5 border-t border-[var(--border)]/35 text-xs text-emerald-300 flex items-center gap-2">
                        <CheckCircle2 size={13} className="shrink-0 text-emerald-400" />
                        <span>
                          Google Vision Free Proxy — <strong>darmowy odczyt tekstu bez kluczy API</strong>. Działa przez zapytania webowe z obsługą inpaintingu i ramek słownych.
                        </span>
                      </div>
                    );
                  }

                  return (
                    <div className="px-4 py-2.5 bg-[var(--control-bg)]/25 border-t border-[var(--border)]/35 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Puzzle size={14} className="text-[var(--accent)] shrink-0" />
                        <span>Natywna wtyczka OCR: <strong>{activeOcrId}</strong></span>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigateToPluginSettings(activeOcrId)}
                        className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      >
                        <Settings size={12} />
                        <span>Otwórz ustawienia wtyczki</span>
                        <ArrowRight size={12} />
                      </button>
                    </div>
                  );
                })()}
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

              <SettingSection title="Dedykowane wtyczki OCR">
                {!formData.disabled_plugins?.includes('tesseract_ocr') && (
                  <SettingRow
                    label="Tesseract OCR"
                    description="Lokalna instalacja silnika open-source Tesseract OCR dla ponad 100 języków"
                    badge={
                      formData.ocr.tesseract_exe_path ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                          Skonfigurowany
                        </span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                          Wymaga ścieżki
                        </span>
                      )
                    }
                    control={
                      <button
                        type="button"
                        onClick={() => navigateToPluginSettings('tesseract_ocr')}
                        className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                        title="Otwórz pełne ustawienia wtyczki Tesseract OCR"
                      >
                        <Settings size={12} />
                        <span>Konfiguruj wtyczkę</span>
                        <ArrowRight size={11} />
                      </button>
                    }
                  />
                )}

                {!formData.disabled_plugins?.includes('capture2text_ocr') && (
                  <SettingRow
                    label="Capture2Text CLI"
                    description="Lokalny silnik konsolowy Capture2Text dla gier i komiksów"
                    badge={
                      formData.ocr.capture2text_exe_path ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                          Skonfigurowany
                        </span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                          Wymaga ścieżki
                        </span>
                      )
                    }
                    control={
                      <button
                        type="button"
                        onClick={() => navigateToPluginSettings('capture2text_ocr')}
                        className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                        title="Otwórz pełne ustawienia wtyczki Capture2Text"
                      >
                        <Settings size={12} />
                        <span>Konfiguruj wtyczkę</span>
                        <ArrowRight size={11} />
                      </button>
                    }
                  />
                )}

                {!formData.disabled_plugins?.includes('pp_ocrv6') && (
                  <SettingRow
                    label="PP-OCRv6 (PaddlePaddle ONNX)"
                    description="Wysokowydajny silnik lokalny 100% Rust / ONNX dla gier i komiksów"
                    badge={
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                        {formData.ocr.pp_ocrv6_tier?.toUpperCase() || 'SMALL'}
                      </span>
                    }
                    control={
                      <button
                        type="button"
                        onClick={() => navigateToPluginSettings('pp_ocrv6')}
                        className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                        title="Otwórz pełne ustawienia wtyczki PP-OCRv6"
                      >
                        <Settings size={12} />
                        <span>Konfiguruj wtyczkę</span>
                        <ArrowRight size={11} />
                      </button>
                    }
                  />
                )}

                {!formData.disabled_plugins?.includes('pp_doclayout') && (
                  <SettingRow
                    label="PP-DocLayout-S (Układ i Dymki)"
                    description="Segmentacja dymków manga/anime, układu kolumnowego i paneli graficznych"
                    badge={
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 font-medium border border-purple-500/30">
                        DocLayout ONNX
                      </span>
                    }
                    control={
                      <button
                        type="button"
                        onClick={() => navigateToPluginSettings('pp_doclayout')}
                        className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                        title="Otwórz pełne ustawienia wtyczki PP-DocLayout"
                      >
                        <Settings size={12} />
                        <span>Konfiguruj wtyczkę</span>
                        <ArrowRight size={11} />
                      </button>
                    }
                  />
                )}

                {!formData.disabled_plugins?.includes('mirage_ocr') && (
                  <SettingRow
                    label="Mirage OCR (Cactus Compute VLM)"
                    description="Multimodalny model wizyjny Cactus VLM dla złożonych zrzutów ekranu"
                    badge={
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                        VLM Model
                      </span>
                    }
                    control={
                      <button
                        type="button"
                        onClick={() => navigateToPluginSettings('mirage_ocr')}
                        className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                        title="Otwórz pełne ustawienia wtyczki Mirage OCR"
                      >
                        <Settings size={12} />
                        <span>Konfiguruj wtyczkę</span>
                        <ArrowRight size={11} />
                      </button>
                    }
                  />
                )}

                {!formData.disabled_plugins?.includes('baidu_ocr') && (
                  <SettingRow
                    label="Baidu AIP OCR"
                    description="Chmurowy silnik rozpoznawania znaków azjatyckich (CJD / Baidu AI Cloud)"
                    badge={
                      formData.ocr.baidu_api_key ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                          Skonfigurowany
                        </span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                          Wymaga klucza API
                        </span>
                      )
                    }
                    control={
                      <button
                        type="button"
                        onClick={() => navigateToPluginSettings('baidu_ocr')}
                        className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                        title="Otwórz pełne ustawienia wtyczki Baidu OCR"
                      >
                        <Settings size={12} />
                        <span>Konfiguruj wtyczkę</span>
                        <ArrowRight size={11} />
                      </button>
                    }
                  />
                )}

                {!formData.disabled_plugins?.includes('google_vision_ocr') && (
                  <SettingRow
                    label="Google Cloud Vision OCR"
                    description="Oficjalny silnik Google Vision API dla ponad 100 języków"
                    badge={
                      formData.ocr.google_vision_creds_path ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                          Skonfigurowany
                        </span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                          Wymaga poświadczeń
                        </span>
                      )
                    }
                    control={
                      <button
                        type="button"
                        onClick={() => navigateToPluginSettings('google_vision_ocr')}
                        className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                        title="Otwórz pełne ustawienia wtyczki Google Cloud Vision"
                      >
                        <Settings size={12} />
                        <span>Konfiguruj wtyczkę</span>
                        <ArrowRight size={11} />
                      </button>
                    }
                  />
                )}
              </SettingSection>
            </div>
          )}

          {/* TAB 4: Translation */}
          {activeTab === 'translation' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                  Tłumaczenia tekstu
                </h2>
                <p className="text-xs text-[var(--fg-dim)] mt-1">
                  Zarządzaj dostawcami tłumaczeń maszynowych, silnikiem DeepL oraz automatycznym nasłuchem schowka systemowego.
                </p>
              </div>

              <SettingSection title="Domyślny dostawca tłumaczeń">
                <SettingRow
                  label="Aktywny silnik tłumaczeń"
                  description="Silnik roboczy wybierasz bezpośrednio w widoku OCR & Tłumacz (to pole jest z nim w pełni zsynchronizowane)"
                  control={
                    <SearchableSelect
                      id="active-translation-provider"
                      value={formData.translation.active_provider}
                      onChange={(val) => updateSetting('translation', 'active_provider', val)}
                      groups={buildTranslationSelectGroups({
                        dynamicTranslators,
                        nativePlugins: nativeTranslatorPlugins,
                        disabledPlugins: formData.disabled_plugins,
                        deeplApiKey: formData.translation.deepl_api_key,
                        openaiApiKey: formData.translation.openai_api_key || formData.llm?.api_key,
                        openaiApiUrl: formData.translation.openai_api_url,
                        hideUnready: true,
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
                      <ArrowRight size={13} className="text-[var(--fg-dim)] shrink-0" />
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
                          className="px-2 py-0.5 rounded text-[11px] bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1"
                        >
                          <span>{preset.from.toUpperCase()}</span>
                          <ArrowRight size={10} className="shrink-0" />
                          <span>{preset.to.toUpperCase()}</span>
                        </button>
                      ))}
                    </div>
                  }
                />

                {/* Contextual Translation Provider Status & Configuration Panel */}
                {(() => {
                  const p = formData.translation.active_provider || 'GoogleFree';
                  const isGoogleFree = p === 'GoogleFree' || p === 'google_free';
                  const isDeepL = p === 'deepl_translator' || p === 'DeepL' || p === 'deepl';
                  const isCustomLlm = p === 'CustomLLM' || p === 'custom_llm';
                  const isGrok = p === 'grok_translator' || p === 'GrokWeb' || p === 'grok';

                  if (isGoogleFree) {
                    return (
                      <div className="px-4 py-2.5 bg-emerald-500/5 border-t border-[var(--border)]/35 text-xs text-emerald-300 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 size={13} className="shrink-0 text-emerald-400" />
                          <span>
                            Google Translate (Web Scraper) — <strong>w 100% bezpłatny i nielimitowany</strong>. Działa natychmiast bez konieczności podawania kluczy API i bez rejestracji.
                          </span>
                        </div>
                      </div>
                    );
                  }

                  if (isDeepL) {
                    const hasKey = Boolean(formData.translation.deepl_api_key);
                    return (
                      <div className={`px-4 py-3.5 border-t text-xs space-y-2.5 ${hasKey ? 'bg-[var(--control-bg)]/25 border-[var(--border)]/35' : 'bg-amber-500/10 border-amber-500/25'}`}>
                        <div className="flex items-start gap-2.5">
                          <div className={`p-1.5 rounded shrink-0 mt-0.5 ${hasKey ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/20 text-amber-300'}`}>
                            {hasKey ? <CheckCircle2 size={16} /> : <KeyRound size={16} />}
                          </div>
                          <div className="space-y-1">
                            <div className="font-semibold flex items-center gap-2 flex-wrap">
                              <span className={hasKey ? 'text-[var(--fg-heading)]' : 'text-amber-200'}>
                                DeepL Translator (Neuronowy tłumacz Pro / Free)
                              </span>
                              {hasKey ? (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                                  Klucz API skonfigurowany
                                </span>
                              ) : (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-medium">
                                  Wymagany klucz API DeepL
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                              {hasKey
                                ? 'Wtyczka DeepL jest skonfigurowana i zapewnia najwyższą jakość tłumaczenia literackiego oraz dialogów.'
                                : 'Silnik DeepL wymaga ważnego klucza API (darmowego DeepL API Free lub płatnego Pro). Przejdź do konfiguracji wtyczki, aby wpisać klucz.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                          <button
                            type="button"
                            onClick={() => navigateToPluginSettings('deepl_translator')}
                            className={`${hasKey ? 'btn-secondary' : 'btn-primary'} !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium`}
                          >
                            <Settings size={13} />
                            <span>{hasKey ? 'Zarządzaj wtyczką DeepL' : 'Skonfiguruj wtyczkę DeepL (Wpisz klucz)'}</span>
                            <ArrowRight size={12} />
                          </button>
                          {!hasKey && (
                            <button
                              type="button"
                              onClick={() => updateSetting('translation', 'active_provider', 'GoogleFree')}
                              className="btn-secondary !py-1.5 !px-3 text-xs"
                              title="Przełącz na bezpłatny Google Translate"
                            >
                              Przełącz na Google Translate (Darmowy)
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  if (isCustomLlm) {
                    const hasLlmKey = Boolean(formData.llm?.api_key || formData.translation.openai_api_key);
                    const providerPreset = formData.llm?.provider_preset || 'openai';
                    const isLocalLlm = providerPreset === 'ollama' || providerPreset === 'lm_studio';
                    const isReady = hasLlmKey || isLocalLlm;

                    return (
                      <div className={`px-4 py-3.5 border-t text-xs space-y-2.5 ${isReady ? 'bg-[var(--control-bg)]/25 border-[var(--border)]/35' : 'bg-purple-500/10 border-purple-500/25'}`}>
                        <div className="flex items-start gap-2.5">
                          <div className={`p-1.5 rounded shrink-0 mt-0.5 ${isReady ? 'bg-emerald-500/15 text-emerald-400' : 'bg-purple-500/20 text-purple-300'}`}>
                            {isReady ? <CheckCircle2 size={16} /> : <Bot size={16} />}
                          </div>
                          <div className="space-y-1">
                            <div className="font-semibold flex items-center gap-2 flex-wrap">
                              <span className={isReady ? 'text-[var(--fg-heading)]' : 'text-purple-200'}>
                                Modele Językowe LLM & AI ({formData.llm?.model || 'gpt-4o-mini'})
                              </span>
                              {isReady ? (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                                  Centrum LLM skonfigurowane
                                </span>
                              ) : (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30 font-medium">
                                  Wymaga konfiguracji LLM
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                              {isReady
                                ? `Tłumaczenia kontekstowe obsługiwane przez model ${formData.llm?.model || 'domyślny'} (${providerPreset.toUpperCase()}). Zachowuje niuanse, slang i terminologię.`
                                : 'Tłumaczenie za pomocą modeli LLM (OpenAI, Ollama, LM Studio, Groq, DeepSeek) wymaga konfiguracji w dedykowanej zakładce Modele LLM & AI.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                          <button
                            type="button"
                            onClick={() => setActiveTab('llm')}
                            className={`${isReady ? 'btn-secondary' : 'btn-primary'} !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium`}
                          >
                            <Bot size={13} />
                            <span>Przejdź do konfiguracji modeli LLM & AI</span>
                            <ArrowRight size={12} />
                          </button>
                          {!isReady && (
                            <button
                              type="button"
                              onClick={() => updateSetting('translation', 'active_provider', 'GoogleFree')}
                              className="btn-secondary !py-1.5 !px-3 text-xs"
                              title="Przełącz na bezpłatny Google Translate"
                            >
                              Przełącz na Google Translate (Darmowy)
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  if (isGrok) {
                    return (
                      <div className="px-4 py-3.5 border-t text-xs space-y-2.5 bg-[var(--control-bg)]/25 border-[var(--border)]/35">
                        <div className="flex items-start gap-2.5">
                          <div className="p-1.5 rounded shrink-0 mt-0.5 bg-blue-500/15 text-blue-400">
                            <Bot size={16} />
                          </div>
                          <div className="space-y-1">
                            <div className="font-semibold flex items-center gap-2 flex-wrap">
                              <span className="text-[var(--fg-heading)]">Grok Web Translator (xAI)</span>
                              <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/30 font-medium">
                                Wtyczka DLL
                              </span>
                            </div>
                            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                              Tłumacz Grok Web wykorzystuje sesję w przeglądarce xAI. Wymaga aktywnej sesji logowania w oknie przeglądarki Grok.
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                          <button
                            type="button"
                            onClick={() => navigateToPluginSettings('grok_translator')}
                            className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium"
                          >
                            <Settings size={13} />
                            <span>Zarządzaj wtyczką Grok Translator</span>
                            <ArrowRight size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSetting('translation', 'active_provider', 'GoogleFree')}
                            className="btn-secondary !py-1.5 !px-3 text-xs"
                          >
                            Przełącz na Google Translate (Darmowy)
                          </button>
                        </div>
                      </div>
                    );
                  }

                  // External or dynamic translator plugins
                  const targetPlugin = allPluginItems.find(
                    (item) => item.id.toLowerCase() === p.toLowerCase() || item.uniqueKey.toLowerCase().includes(p.toLowerCase())
                  );

                  return (
                    <div className="px-4 py-3.5 border-t text-xs space-y-2.5 bg-[var(--control-bg)]/25 border-[var(--border)]/35">
                      <div className="flex items-start gap-2.5">
                        <div className="p-1.5 rounded shrink-0 mt-0.5 bg-[var(--accent)]/15 text-[var(--accent)]">
                          <Languages size={16} />
                        </div>
                        <div className="space-y-1">
                          <div className="font-semibold flex items-center gap-2 flex-wrap">
                            <span className="text-[var(--fg-heading)]">{targetPlugin?.name || p}</span>
                            <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-medium">
                              Wtyczka tłumaczeniowa
                            </span>
                          </div>
                          <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                            {targetPlugin?.description || 'Wtyczka zewnętrzna lub dynamiczny skrypt tłumacza.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                        <button
                          type="button"
                          onClick={() => navigateToPluginSettings(p)}
                          className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium"
                        >
                          <Settings size={13} />
                          <span>Zarządzaj wtyczką {targetPlugin?.name || p}</span>
                          <ArrowRight size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSetting('translation', 'active_provider', 'GoogleFree')}
                          className="btn-secondary !py-1.5 !px-3 text-xs"
                        >
                          Przełącz na Google Translate (Darmowy)
                        </button>
                      </div>
                    </div>
                  );
                })()}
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

              <SettingSection title="Dedykowane wtyczki tłumaczeń">
                <SettingRow
                  label="DeepL Translator"
                  description="Oficjalny silnik tłumaczeń neuronowych DeepL (Free / Pro API)"
                  badge={
                    formData.translation.deepl_api_key ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                        Skonfigurowany
                      </span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                        Wymaga klucza API
                      </span>
                    )
                  }
                  control={
                    <button
                      type="button"
                      onClick={() => navigateToPluginSettings('deepl_translator')}
                      className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      title="Otwórz pełne ustawienia wtyczki DeepL"
                    >
                      <Settings size={12} />
                      <span>Konfiguruj wtyczkę</span>
                      <ArrowRight size={11} />
                    </button>
                  }
                />

                <SettingRow
                  label="Modele LLM & Sztuczna Inteligencja"
                  description="Tłumaczenia kontekstowe oparte na modelach OpenAI, Groq, Gemini, Ollama, Claude, DeepSeek"
                  badge={
                    (formData.llm?.api_key || formData.translation.openai_api_key || formData.llm?.provider_preset === 'ollama' || formData.llm?.provider_preset === 'lm_studio') ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 font-medium border border-purple-500/30">
                        Centrum LLM
                      </span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                        Wymaga konfiguracji
                      </span>
                    )
                  }
                  control={
                    <button
                      type="button"
                      onClick={() => setActiveTab('llm')}
                      className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5 text-[var(--accent)] hover:text-white"
                      title="Przejdź do konfiguracji modeli LLM & AI"
                    >
                      <Bot size={12} />
                      <span>Konfiguruj modele LLM</span>
                      <ArrowRight size={11} />
                    </button>
                  }
                />

                <SettingRow
                  label="Grok Web Translator"
                  description="Tłumaczenie oparte o silnik xAI Grok z automatyczną sesją przeglądarki"
                  badge={
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 font-medium border border-blue-500/30">
                      Wtyczka DLL
                    </span>
                  }
                  control={
                    <button
                      type="button"
                      onClick={() => navigateToPluginSettings('grok_translator')}
                      className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      title="Otwórz pełne ustawienia wtyczki Grok"
                    >
                      <Settings size={12} />
                      <span>Konfiguruj wtyczkę</span>
                      <ArrowRight size={11} />
                    </button>
                  }
                />

                <SettingRow
                  label="Dynamiczne wtyczki tłumaczeń"
                  description="Zarządzaj ponad 30 wtyczkami internetowymi (Lingva, Papago, LibreTranslate, Yandex, Reverso)"
                  badge={
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] font-medium border border-[var(--accent)]/30">
                      {dynamicTranslators.length} wtyczek JS
                    </span>
                  }
                  control={
                    <button
                      type="button"
                      onClick={() => setActiveTab('plugins')}
                      className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      title="Przejdź do zakładki Wtyczki"
                    >
                      <Layers size={12} />
                      <span>Przeglądaj wtyczki</span>
                      <ArrowRight size={11} />
                    </button>
                  }
                />
              </SettingSection>
            </div>
          )}

          {/* TAB: LLM & AI */}
          {activeTab === 'llm' && (
            <div className="space-y-6">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                    Modele LLM & Sztuczna Inteligencja
                  </h2>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] font-semibold border border-[var(--accent)]/30">
                    Multimodal AI
                  </span>
                </div>
                <p className="text-xs text-[var(--fg-dim)]">
                  Centralna konfiguracja modeli językowych i multimodalnych. Jeden spójny ekosystem AI dla tłumaczeń, odczytu tekstu z obrazów (Vision OCR), rozpoznawania mowy (STT), syntezy mowy (TTS) oraz asystenta czatu.
                </p>
              </div>

              {/* Sekcja: Dostawca i Połączenie */}
              <SettingSection title="Dostawca i Połączenie z modelem">
                <SettingRow
                  label="Dostawca i preset silnika LLM"
                  description="Błyskawiczne skonfigurowanie adresu bazowego, parametrów połączenia i zalecanych modeli"
                  control={
                    <div className="flex items-center gap-2">
                      <SearchableSelect
                        id="llm-provider-preset"
                        value={formData.llm?.provider_preset || 'openai'}
                        onChange={(val) => {
                          handleSwitchLlmProvider(val);
                        }}
                        groups={llmPresetSelectGroups}
                        placeholder="Wybierz dostawcę LLM..."
                        searchPlaceholder="Szukaj dostawcy (OpenAI, Ollama, Groq, DeepSeek, LM Studio)..."
                        className="w-72 sm:w-80"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const current = formData.llm?.provider_preset || 'openai';
                          handleResetLlmProvider(current);
                        }}
                        title="Przywróć domyślne parametry fabryczne dla wybranego dostawcy"
                        className="btn-secondary !py-1.5 !px-2.5 text-xs whitespace-nowrap cursor-pointer hover:border-[var(--accent)] flex items-center gap-1.5"
                      >
                        <RotateCcw size={12} />
                        <span>Domyślne</span>
                      </button>
                    </div>
                  }
                />

                {/* Contextual LLM Provider Requirements Card */}
                {(() => {
                  const preset = formData.llm?.provider_preset || 'openai';

                  if (preset === 'ollama') {
                    return (
                      <div className="p-3.5 rounded-lg border border-amber-500/30 bg-amber-500/10 space-y-2">
                        <div className="flex items-start gap-2.5">
                          <div className="p-1.5 rounded bg-amber-500/20 text-amber-300 shrink-0 mt-0.5">
                            <Server size={16} />
                          </div>
                          <div className="text-xs space-y-1">
                            <div className="font-semibold text-amber-200">
                              Ollama — Wymaga uruchomionej aplikacji w tle (:11434)
                            </div>
                            <p className="text-[var(--fg-dim)] leading-relaxed">
                              Ollama zapewnia w 100% lokalną, prywatną sztuczną inteligencję (bez wysyłania danych do chmury). Upewnij się, że usługa Ollama jest włączona. Aby pobrać przykładowy model w terminalu, wpisz:
                            </p>
                            <code className="block bg-[var(--panel)] px-2 py-1 rounded text-[11px] font-mono text-amber-200 select-all">
                              ollama run llama3.2
                            </code>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (preset === 'lm_studio') {
                    return (
                      <div className="p-3.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 space-y-2">
                        <div className="flex items-start gap-2.5">
                          <div className="p-1.5 rounded bg-cyan-500/20 text-cyan-300 shrink-0 mt-0.5">
                            <Server size={16} />
                          </div>
                          <div className="text-xs space-y-1">
                            <div className="font-semibold text-cyan-200">
                              LM Studio — Wymaga włączenia serwera lokalnego (:1234)
                            </div>
                            <p className="text-[var(--fg-dim)] leading-relaxed">
                              W aplikacji LM Studio wybierz i załaduj model, a następnie przejdź do zakładki <strong>Developer</strong> (ikona <code className="text-cyan-200">&lt;/&gt;</code>) i kliknij przycisk <strong>Start Server</strong>.
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (preset === 'openai') {
                    return (
                      <div className="p-3.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40 space-y-2">
                        <div className="flex items-start gap-2.5">
                          <div className="p-1.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] shrink-0 mt-0.5">
                            <KeyRound size={16} />
                          </div>
                          <div className="text-xs space-y-1">
                            <div className="font-semibold text-[var(--fg-heading)] flex items-center justify-between">
                              <span>OpenAI Cloud API</span>
                              {formData.llm?.api_key ? (
                                <span className="text-[11px] text-emerald-400 font-normal flex items-center gap-1">
                                  <CheckCircle2 size={11} /> Klucz skonfigurowany
                                </span>
                              ) : (
                                <span className="text-[11px] text-amber-400 font-normal">
                                  ⚠ Wymagany klucz OpenAI API Key
                                </span>
                              )}
                            </div>
                            <p className="text-[var(--fg-dim)] leading-relaxed">
                              Oficjalna chmura OpenAI (modele GPT-4o, GPT-4o-mini). Wymaga ważnego klucza API z <span className="text-[var(--accent)]">platform.openai.com</span> wklejonego w polu poniżej.
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (preset === 'groq') {
                    return (
                      <div className="p-3.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 space-y-2">
                        <div className="flex items-start gap-2.5">
                          <div className="p-1.5 rounded bg-indigo-500/20 text-indigo-300 shrink-0 mt-0.5">
                            <Sparkles size={16} />
                          </div>
                          <div className="text-xs space-y-1">
                            <div className="font-semibold text-indigo-200 flex items-center justify-between">
                              <span>Groq Cloud LPU (Ultra-szybka inferencja)</span>
                              {formData.llm?.api_key ? (
                                <span className="text-[11px] text-emerald-400 font-normal flex items-center gap-1">
                                  <CheckCircle2 size={11} /> Klucz skonfigurowany
                                </span>
                              ) : (
                                <span className="text-[11px] text-amber-300 font-normal">
                                  ⚠ Wymagany darmowy klucz Groq API Key
                                </span>
                              )}
                            </div>
                            <p className="text-[var(--fg-dim)] leading-relaxed">
                              Błyskawiczne odpowiedzi dzięki procesorom LPU. Pobierz darmowy klucz na <span className="text-indigo-300">console.groq.com</span> i wklej w polu poniżej.
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (preset === 'deepseek') {
                    return (
                      <div className="p-3.5 rounded-lg border border-blue-500/30 bg-blue-500/10 space-y-2">
                        <div className="flex items-start gap-2.5">
                          <div className="p-1.5 rounded bg-blue-500/20 text-blue-300 shrink-0 mt-0.5">
                            <KeyRound size={16} />
                          </div>
                          <div className="text-xs space-y-1">
                            <div className="font-semibold text-blue-200 flex items-center justify-between">
                              <span>DeepSeek API (DeepSeek-V3 / DeepSeek-R1)</span>
                              {formData.llm?.api_key ? (
                                <span className="text-[11px] text-emerald-400 font-normal flex items-center gap-1">
                                  <CheckCircle2 size={11} /> Klucz skonfigurowany
                                </span>
                              ) : (
                                <span className="text-[11px] text-amber-300 font-normal">
                                  ⚠ Wymagany klucz DeepSeek API Key
                                </span>
                              )}
                            </div>
                            <p className="text-[var(--fg-dim)] leading-relaxed">
                              Ekonomiczne modele DeepSeek. Klucz API możesz wygenerować w panelu <span className="text-blue-300">platform.deepseek.com</span>.
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (preset === 'openrouter') {
                    return (
                      <div className="p-3.5 rounded-lg border border-violet-500/30 bg-violet-500/10 space-y-2">
                        <div className="flex items-start gap-2.5">
                          <div className="p-1.5 rounded bg-violet-500/20 text-violet-300 shrink-0 mt-0.5">
                            <KeyRound size={16} />
                          </div>
                          <div className="text-xs space-y-1">
                            <div className="font-semibold text-violet-200 flex items-center justify-between">
                              <span>OpenRouter (Agregator setek modeli AI)</span>
                              {formData.llm?.api_key ? (
                                <span className="text-[11px] text-emerald-400 font-normal flex items-center gap-1">
                                  <CheckCircle2 size={11} /> Klucz skonfigurowany
                                </span>
                              ) : (
                                <span className="text-[11px] text-amber-300 font-normal">
                                  ⚠ Wymagany klucz OpenRouter API Key
                                </span>
                              )}
                            </div>
                            <p className="text-[var(--fg-dim)] leading-relaxed">
                              Dostęp do modeli Claude, Gemini, Llama i Mistral za pomocą jednego klucza z serwisu <span className="text-violet-300">openrouter.ai</span>.
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (preset === 'custom') {
                    return (
                      <div className="p-3.5 rounded-lg border border-purple-500/30 bg-purple-500/10 space-y-2">
                        <div className="flex items-start gap-2.5">
                          <div className="p-1.5 rounded bg-purple-500/20 text-purple-300 shrink-0 mt-0.5">
                            <Server size={16} />
                          </div>
                          <div className="text-xs space-y-1">
                            <div className="font-semibold text-purple-200">
                              Własna konfiguracja (Custom Endpoint OpenAI-compatible)
                            </div>
                            <p className="text-[var(--fg-dim)] leading-relaxed">
                              Ręcznie skonfigurowany punkt końcowy API (np. vLLM, LiteLLM, LocalAI, Jan lub własne proxy firmowe) oraz nazwy modeli roboczych.
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  return null;
                })()}

                <SettingRow
                  label="API Base URL"
                  description="Adres bazowy zgodny ze standardem OpenAI (np. localhost:11434/v1 dla Ollama lub api.openai.com/v1)"
                  control={
                    <input
                      type="text"
                      value={formData.llm?.api_url || ''}
                      onChange={(e) => updateSetting('llm', 'api_url', e.target.value)}
                      placeholder="https://api.openai.com/v1"
                      className="form-input text-xs w-full max-w-md font-mono"
                    />
                  }
                />

                <SettingRow
                  label="Klucz API (API Key)"
                  description="Klucz autoryzacyjny (dla lokalnych Ollama / LM Studio można pozostawić puste)"
                  control={
                    <div className="relative w-full max-w-md">
                      <input
                        type={showApiKey ? 'text' : 'password'}
                        value={formData.llm?.api_key || ''}
                        onChange={(e) => updateSetting('llm', 'api_key', e.target.value)}
                        placeholder="sk-... lub opcjonalne dla localhost"
                        className="form-input text-xs w-full font-mono pr-8"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey(!showApiKey)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg-heading)] transition-colors p-1 cursor-pointer"
                        title={showApiKey ? 'Ukryj klucz' : 'Pokaż klucz'}
                      >
                        {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  }
                />

                <div className="p-4 bg-[var(--control-bg)]/30 border-t border-[var(--border)]/35 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs text-[var(--fg-dim)]">
                      Sprawdź czy serwer odpowiada i pobierz listę dostępnych modeli:
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleFetchLlmModels}
                        disabled={fetchingModels}
                        className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      >
                        <RefreshCw size={12} className={fetchingModels ? 'animate-spin' : ''} />
                        <span>{fetchingModels ? 'Pobieranie...' : 'Pobierz listę modeli'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleTestLlmConnection}
                        disabled={llmTesting}
                        className="btn-primary !py-1 !px-3 text-xs flex items-center gap-1.5"
                      >
                        <Activity size={12} className={llmTesting ? 'animate-spin' : ''} />
                        <span>{llmTesting ? 'Testowanie...' : 'Testuj połączenie'}</span>
                      </button>
                    </div>
                  </div>

                  {llmTestResult && (
                    <div
                      className={`p-3 rounded-lg border text-xs space-y-1 ${
                        llmTestResult.success
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                          : 'bg-red-500/10 border-red-500/30 text-red-300'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <div className="flex items-center gap-1.5">
                          {llmTestResult.success ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                          <span>
                            {llmTestResult.success
                              ? `Połączono pomyślnie (${llmTestResult.latency_ms} ms)`
                              : 'Błąd połączenia z modelem'}
                          </span>
                        </div>
                        <span className="text-[11px] opacity-80 font-mono">
                          {formData.llm?.model || 'gpt-4o-mini'}
                        </span>
                      </div>
                      {llmTestResult.success && llmTestResult.reply && (
                        <p className="text-[11px] opacity-90 font-mono">
                          Odpowiedź serwera: "{llmTestResult.reply}"
                        </p>
                      )}
                      {!llmTestResult.success && llmTestResult.error && (
                        <p className="text-[11px] opacity-90 break-all font-mono">
                          {llmTestResult.error}
                        </p>
                      )}
                    </div>
                  )}

                  {availableModels.length > 0 && (
                    <div className="p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)]/50 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
                        <span>Pobrano {availableModels.length} modeli z serwera:</span>
                        <span className="opacity-70">(Kliknij model, aby ustawić jako domyślny)</span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap max-h-32 overflow-y-auto pr-1">
                        {availableModels.slice(0, 30).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => updateSection('llm', { model: m, translation_model: m })}
                            className="text-[10px] px-2 py-0.5 rounded bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] font-mono transition-colors"
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </SettingSection>

              {/* Sekcja: Role modeli (Role-based Model Assignment) */}
              <SettingSection title="Przypisanie modeli do zadań (Specjalizacje)">
                <SettingRow
                  label="Domyślny model bazowy"
                  description="Główny model wykorzystywany jako ogólny fallback"
                  control={
                    <input
                      type="text"
                      value={formData.llm?.model || ''}
                      onChange={(e) => updateSetting('llm', 'model', e.target.value)}
                      placeholder="gpt-4o-mini"
                      className="form-input text-xs w-64 font-mono"
                    />
                  }
                />

                <SettingRow
                  label="Model do tłumaczeń tekstu i napisów"
                  description="Wykorzystywany do precyzyjnego przekładu z zachowaniem stylu wypowiedzi i paczkowania napisów"
                  control={
                    <input
                      type="text"
                      value={formData.llm?.translation_model || ''}
                      onChange={(e) => updateSetting('llm', 'translation_model', e.target.value)}
                      placeholder="gpt-4o-mini lub llama3.1"
                      className="form-input text-xs w-64 font-mono"
                    />
                  }
                />

                <SettingRow
                  label="Model Vision / OCR (Odczyt ze zdjęć)"
                  description="Multimodalny model z analizą obrazu do odczytywania tekstu z gier, wideo i trudnych grafik"
                  control={
                    <input
                      type="text"
                      value={formData.llm?.vision_model || ''}
                      onChange={(e) => updateSetting('llm', 'vision_model', e.target.value)}
                      placeholder="gpt-4o lub llava:latest"
                      className="form-input text-xs w-64 font-mono"
                    />
                  }
                />

                <SettingRow
                  label="Model mowy / STT (Transkrypcja audio)"
                  description="Model do zamiany głosu i nagrań mikrofonowych na tekst"
                  control={
                    <input
                      type="text"
                      value={formData.llm?.audio_model || ''}
                      onChange={(e) => updateSetting('llm', 'audio_model', e.target.value)}
                      placeholder="whisper-1 lub whisper-large-v3-turbo"
                      className="form-input text-xs w-64 font-mono"
                    />
                  }
                />

                <SettingRow
                  label="Model syntezy mowy / TTS"
                  description="Model generujący naturalny głos lektora do odczytywania tłumaczeń"
                  control={
                    <input
                      type="text"
                      value={formData.llm?.tts_model || ''}
                      onChange={(e) => updateSetting('llm', 'tts_model', e.target.value)}
                      placeholder="tts-1 lub kokoro"
                      className="form-input text-xs w-64 font-mono"
                    />
                  }
                />

                <SettingRow
                  label="Model asystenta i czatu"
                  description="Dedykowany do okna Czatu AI: pytania o światy anime, kultywację Donghua i niuanse fabularne"
                  control={
                    <input
                      type="text"
                      value={formData.llm?.chat_model || ''}
                      onChange={(e) => updateSetting('llm', 'chat_model', e.target.value)}
                      placeholder="gpt-4o lub claude-3-5-sonnet"
                      className="form-input text-xs w-64 font-mono"
                    />
                  }
                />
              </SettingSection>

              {/* Sekcja: Parametry generowania */}
              <SettingSection title="Parametry generowania (Hiperparametry)">
                <SettingRow
                  label="Temperatura (Kreatywność / Ścisłość)"
                  description={`Wartość: ${(formData.llm?.temperature ?? 0.3).toFixed(2)} (niższe = wierniejsze tłumaczenia, wyższe = większa kreatywność)`}
                  control={
                    <div className="flex items-center gap-3 w-64">
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={formData.llm?.temperature ?? 0.3}
                        onChange={(e) => updateSetting('llm', 'temperature', parseFloat(e.target.value))}
                        className="range-input flex-1"
                      />
                      <span className="text-xs font-mono w-10 text-right">
                        {(formData.llm?.temperature ?? 0.3).toFixed(2)}
                      </span>
                    </div>
                  }
                />

                <SettingRow
                  label="Maksymalna liczba tokenów (Max Tokens)"
                  description="Limit długości pojedynczej odpowiedzi zwracanej przez model"
                  control={
                    <input
                      type="number"
                      min={128}
                      max={32768}
                      step={128}
                      value={formData.llm?.max_tokens ?? 2048}
                      onChange={(e) => updateSetting('llm', 'max_tokens', parseInt(e.target.value, 10) || 2048)}
                      className="form-input text-xs w-28 text-center font-mono"
                    />
                  }
                />

                <SettingRow
                  label="Nadrzędny prompt systemowy"
                  description="Opcjonalna instrukcja bazowa dodawana do każdego zapytania do modelu"
                  control={
                    <textarea
                      rows={2}
                      value={formData.llm?.system_prompt || ''}
                      onChange={(e) => updateSetting('llm', 'system_prompt', e.target.value)}
                      placeholder="np. Zachowaj oryginalne nazewnictwo stopni kultywacji..."
                      className="form-input text-xs w-full max-w-md font-mono resize-y"
                    />
                  }
                />
              </SettingSection>

              {/* Sekcja: Grok Web */}
              <SettingSection title="Grok Web (Automatyzacja sesji przeglądarki)">
                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <div className="font-semibold text-xs text-[var(--fg-heading)] flex items-center gap-1.5">
                        <Sparkles size={14} className="text-[var(--accent)]" />
                        <span>Grok Web CDP (Grok.com bez klucza API)</span>
                      </div>
                      {grokWebStatus && (
                        <span className={`text-[10px] px-2 py-0.5 rounded-full border inline-flex items-center gap-1.5 ${
                          grokWebStatus.is_running && grokWebStatus.is_logged_in
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                            : grokWebStatus.is_running
                            ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                            : 'bg-red-500/15 text-red-400 border-red-500/30'
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            grokWebStatus.is_running && grokWebStatus.is_logged_in
                              ? 'bg-emerald-400 animate-pulse'
                              : grokWebStatus.is_running
                              ? 'bg-amber-400'
                              : 'bg-red-400'
                          }`} />
                          <span>
                            {grokWebStatus.is_running && grokWebStatus.is_logged_in
                              ? 'Połączono (Gotowy)'
                              : grokWebStatus.is_running
                              ? 'Otwarta (Wymagane logowanie)'
                              : 'Rozłączony'}
                          </span>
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

          {/* TAB 5: Speech */}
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
                    <SearchableSelect
                      id="active-speech-provider"
                      value={formData.speech.active_provider}
                      onChange={(val) => updateSetting('speech', 'active_provider', val)}
                      groups={speechSelectGroups}
                      placeholder="Wybierz silnik STT..."
                      searchPlaceholder="Szukaj silnika mowy (Groq, Whisper, Chrome, Edge)..."
                      className="w-72 sm:w-80"
                    />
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

                {/* Contextual Speech-to-Text Status & Configuration Panel */}
                {(() => {
                  const p = formData.speech.active_provider;
                  const isBuiltin = p === 'ChromeSpeech' || p === 'WebSpeech' || !p;
                  const isGroq = p === 'groq_whisper';
                  const isOpenAi = p === 'openai_whisper';
                  const isCustom = p === 'custom_whisper';
                  const isEdge = p === 'Edge';

                  if (isBuiltin) {
                    return (
                      <div className="px-4 py-2.5 bg-emerald-500/5 border-t border-[var(--border)]/35 text-xs text-emerald-300 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 size={13} className="shrink-0 text-emerald-400" />
                          <span>
                            Rozpoznawanie mowy Chromium / WebView2 — <strong>gotowe do pracy od zaraz</strong>. Działa lokalnie i bezpłatnie, bez limitów i bez kluczy API.
                          </span>
                        </div>
                      </div>
                    );
                  }

                  if (isOpenAi) {
                    const hasKey = Boolean(formData.speech.openai_api_key || formData.llm?.api_key);
                    return (
                      <div className={`px-4 py-3.5 border-t text-xs space-y-2.5 ${hasKey ? 'bg-[var(--control-bg)]/25 border-[var(--border)]/35' : 'bg-amber-500/10 border-amber-500/25'}`}>
                        <div className="flex items-start gap-2.5">
                          <div className={`p-1.5 rounded shrink-0 mt-0.5 ${hasKey ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/20 text-amber-300'}`}>
                            {hasKey ? <CheckCircle2 size={16} /> : <KeyRound size={16} />}
                          </div>
                          <div className="space-y-1">
                            <div className="font-semibold flex items-center gap-2 flex-wrap">
                              <span className={hasKey ? 'text-[var(--fg-heading)]' : 'text-amber-200'}>
                                OpenAI Whisper Cloud (Model whisper-1)
                              </span>
                              {hasKey ? (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                                  Klucz API skonfigurowany
                                </span>
                              ) : (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-medium">
                                  Wymagany klucz API
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                              {hasKey
                                ? 'Silnik jest w pełni skonfigurowany i gotowy do transkrypcji audio w chmurze OpenAI.'
                                : 'Silnik OpenAI Whisper wymaga ważnego klucza API (sk-...). Kliknij poniższy przycisk, aby przejść do ustawień wtyczki i wpisać klucz.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                          <button
                            type="button"
                            onClick={() => navigateToPluginSettings('openai_whisper')}
                            className={`${hasKey ? 'btn-secondary' : 'btn-primary'} !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium`}
                          >
                            <Settings size={13} />
                            <span>{hasKey ? 'Zarządzaj wtyczką OpenAI Whisper' : 'Skonfiguruj wtyczkę OpenAI Whisper (Wpisz klucz)'}</span>
                            <ArrowRight size={12} />
                          </button>
                          {!hasKey && (
                            <button
                              type="button"
                              onClick={() => updateSetting('speech', 'active_provider', 'ChromeSpeech')}
                              className="btn-secondary !py-1.5 !px-3 text-xs"
                              title="Przełącz na wbudowane rozpoznawanie mowy, które nie wymaga klucza"
                            >
                              Przełącz na Chrome Speech (Darmowy)
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  if (isGroq) {
                    const hasKey = Boolean(formData.speech.groq_api_key);
                    return (
                      <div className={`px-4 py-3.5 border-t text-xs space-y-2.5 ${hasKey ? 'bg-[var(--control-bg)]/25 border-[var(--border)]/35' : 'bg-indigo-500/10 border-indigo-500/25'}`}>
                        <div className="flex items-start gap-2.5">
                          <div className={`p-1.5 rounded shrink-0 mt-0.5 ${hasKey ? 'bg-emerald-500/15 text-emerald-400' : 'bg-indigo-500/20 text-indigo-300'}`}>
                            {hasKey ? <CheckCircle2 size={16} /> : <KeyRound size={16} />}
                          </div>
                          <div className="space-y-1">
                            <div className="font-semibold flex items-center gap-2 flex-wrap">
                              <span className={hasKey ? 'text-[var(--fg-heading)]' : 'text-indigo-200'}>
                                Groq Whisper Cloud (LPU Inferencja, ~0.3s)
                              </span>
                              {hasKey ? (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                                  Klucz API skonfigurowany
                                </span>
                              ) : (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-medium">
                                  Wymagany klucz API
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                              {hasKey
                                ? 'Błyskawiczna transkrypcja mowy na układach LPU Groq jest aktywna i gotowa do pracy.'
                                : 'Wymaga darmowego klucza API z console.groq.com. Kliknij poniższy przycisk, aby przejść do karty wtyczki i wprowadzić klucz.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                          <button
                            type="button"
                            onClick={() => navigateToPluginSettings('groq_whisper')}
                            className={`${hasKey ? 'btn-secondary' : 'btn-primary'} !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium`}
                          >
                            <Settings size={13} />
                            <span>{hasKey ? 'Zarządzaj wtyczką Groq Whisper' : 'Skonfiguruj wtyczkę Groq Whisper (Wpisz klucz)'}</span>
                            <ArrowRight size={12} />
                          </button>
                          {!hasKey && (
                            <button
                              type="button"
                              onClick={() => updateSetting('speech', 'active_provider', 'ChromeSpeech')}
                              className="btn-secondary !py-1.5 !px-3 text-xs"
                              title="Przełącz na wbudowane rozpoznawanie mowy, które nie wymaga klucza"
                            >
                              Przełącz na Chrome Speech (Darmowy)
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  if (isCustom) {
                    const hasEndpoint = Boolean(formData.speech.custom_endpoint);
                    return (
                      <div className={`px-4 py-3.5 border-t text-xs space-y-2.5 ${hasEndpoint ? 'bg-[var(--control-bg)]/25 border-[var(--border)]/35' : 'bg-amber-500/10 border-amber-500/25'}`}>
                        <div className="flex items-start gap-2.5">
                          <div className={`p-1.5 rounded shrink-0 mt-0.5 ${hasEndpoint ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/20 text-amber-300'}`}>
                            {hasEndpoint ? <CheckCircle2 size={16} /> : <Server size={16} />}
                          </div>
                          <div className="space-y-1">
                            <div className="font-semibold flex items-center gap-2 flex-wrap">
                              <span className={hasEndpoint ? 'text-[var(--fg-heading)]' : 'text-amber-200'}>
                                Własny serwer Whisper API
                              </span>
                              {hasEndpoint ? (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                                  Endpoint skonfigurowany
                                </span>
                              ) : (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-medium">
                                  Wymagany adres serwera
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                              {hasEndpoint
                                ? `Zapytania transkrypcji kierowane są pod adres: ${formData.speech.custom_endpoint}`
                                : 'Wymaga działającego lokalnego lub sieciowego serwera Whisper zgodnego ze standardem OpenAI Audio Transcriptions.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                          <button
                            type="button"
                            onClick={() => navigateToPluginSettings('custom_whisper')}
                            className={`${hasEndpoint ? 'btn-secondary' : 'btn-primary'} !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium`}
                          >
                            <Settings size={13} />
                            <span>{hasEndpoint ? 'Zarządzaj wtyczką Custom Whisper' : 'Skonfiguruj wtyczkę Custom Whisper (Adres URL)'}</span>
                            <ArrowRight size={12} />
                          </button>
                          {!hasEndpoint && (
                            <button
                              type="button"
                              onClick={() => updateSetting('speech', 'active_provider', 'ChromeSpeech')}
                              className="btn-secondary !py-1.5 !px-3 text-xs"
                            >
                              Przełącz na Chrome Speech (Darmowy)
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  if (isEdge) {
                    return (
                      <div className="px-4 py-3 bg-[var(--control-bg)]/25 border-t border-[var(--border)]/35 text-xs space-y-2">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-2">
                            <Cpu size={14} className="text-[var(--accent)] shrink-0" />
                            <span>Modele Edge On-Device dla języka {formData.speech.language || 'en-US'}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleCheckEdgeModel()}
                              disabled={isCheckingEdgeModel}
                              className="btn-secondary !py-1 !px-2.5 text-xs"
                            >
                              {isCheckingEdgeModel ? 'Sprawdzanie...' : 'Sprawdź model'}
                            </button>
                            {edgeModelStatus === 'downloadable' && (
                              <button
                                type="button"
                                onClick={() => handleInstallEdgeModel()}
                                disabled={isInstallingEdgeModel}
                                className="btn-primary !py-1 !px-2.5 text-xs flex items-center gap-1"
                              >
                                <Download size={12} />
                                <span>{isInstallingEdgeModel ? 'Instalacja...' : 'Pobierz model'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className="px-4 py-2.5 bg-[var(--control-bg)]/25 border-t border-[var(--border)]/35 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Puzzle size={14} className="text-[var(--accent)] shrink-0" />
                        <span>Natywna wtyczka transkrypcji: <strong>{p}</strong></span>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigateToPluginSettings(p)}
                        className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      >
                        <Settings size={12} />
                        <span>Otwórz ustawienia wtyczki</span>
                        <ArrowRight size={12} />
                      </button>
                    </div>
                  );
                })()}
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

              <SettingSection title="Dedykowane wtyczki mowy (STT)">
                <SettingRow
                  label="OpenAI Whisper Cloud"
                  description="Oficjalny model rozpoznawania mowy Whisper od OpenAI (whisper-1)"
                  badge={
                    (formData.speech.openai_api_key || formData.llm?.api_key) ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                        Skonfigurowany
                      </span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                        Wymaga klucza API
                      </span>
                    )
                  }
                  control={
                    <button
                      type="button"
                      onClick={() => navigateToPluginSettings('openai_whisper')}
                      className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      title="Otwórz pełne ustawienia wtyczki OpenAI Whisper"
                    >
                      <Settings size={12} />
                      <span>Konfiguruj wtyczkę</span>
                      <ArrowRight size={11} />
                    </button>
                  }
                />

                <SettingRow
                  label="Groq Whisper Cloud"
                  description="Superszybka transkrypcja mowy na procesorach LPU Groq (~0.3s)"
                  badge={
                    formData.speech.groq_api_key ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                        Skonfigurowany
                      </span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-medium border border-indigo-500/30">
                        Wymaga klucza API
                      </span>
                    )
                  }
                  control={
                    <button
                      type="button"
                      onClick={() => navigateToPluginSettings('groq_whisper')}
                      className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      title="Otwórz pełne ustawienia wtyczki Groq Whisper"
                    >
                      <Settings size={12} />
                      <span>Konfiguruj wtyczkę</span>
                      <ArrowRight size={11} />
                    </button>
                  }
                />

                <SettingRow
                  label="Własny serwer Whisper"
                  description="Zewnętrzny lub lokalny endpoint zgodny ze standardem OpenAI Audio"
                  badge={
                    formData.speech.custom_endpoint ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30 font-mono text-[10px] max-w-[120px] truncate">
                        Skonfigurowany
                      </span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                        Wymaga serwera
                      </span>
                    )
                  }
                  control={
                    <button
                      type="button"
                      onClick={() => navigateToPluginSettings('custom_whisper')}
                      className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      title="Otwórz pełne ustawienia wtyczki Custom Whisper"
                    >
                      <Settings size={12} />
                      <span>Konfiguruj wtyczkę</span>
                      <ArrowRight size={11} />
                    </button>
                  }
                />

                <div className="p-4 border-t border-[var(--border)]/35 space-y-2">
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
              </SettingSection>
            </div>
          )}

          {/* TAB 6: TTS (Text-to-Speech) */}
          {activeTab === 'tts' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                  Synteza mowy (Text-to-Speech)
                </h2>
                <p className="text-xs text-[var(--fg-dim)] mt-1">
                  Wybór silnika syntezy głosu, naturalność mowy lektora, parametry modulacji oraz automatyczne odczytywanie tłumaczeń.
                </p>
              </div>

              <SettingSection title="Główny silnik mowy">
                <SettingRow
                  label="Aktywny silnik TTS"
                  description="Wybierz silnik odpowiedzialny za odczytywanie tekstu na głos"
                  control={
                    <SearchableSelect
                      id="active-tts-provider"
                      value={formData.tts.active_provider || 'web_speech'}
                      onChange={(val) => updateSetting('tts', 'active_provider', val)}
                      groups={ttsSelectGroups}
                      placeholder="Wybierz silnik TTS..."
                      searchPlaceholder="Szukaj silnika mowy (Web Speech, Piper, Pocket, OpenAI)..."
                      className="w-72 sm:w-80"
                    />
                  }
                />

                {/* Voice selection depending on chosen provider */}
                {(formData.tts.active_provider === 'web_speech' || !formData.tts.active_provider) && (
                  <SettingRow
                    label="Głos systemowy"
                    description="Zainstalowane głosy syntezatora Windows / Chromium"
                    control={
                      <div className="flex items-center gap-2">
                        <select
                          value={formData.tts.voice || 'default'}
                          onChange={(e) => updateSetting('tts', 'voice', e.target.value)}
                          className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fg)] max-w-xs"
                        >
                          <option value="default">Domyślny głos systemowy (Automatyczny)</option>
                          {systemVoices.map((v) => (
                            <option key={v.voiceURI || v.name} value={v.name}>
                              {v.name} ({v.lang})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            const v = getWebSpeechVoices();
                            if (v && v.length > 0) setSystemVoices(v);
                          }}
                          className="btn-secondary !p-1.5"
                          title="Odśwież listę głosów systemowych"
                        >
                          <RefreshCw size={13} />
                        </button>
                      </div>
                    }
                  />
                )}

                {formData.tts.active_provider === 'piper_tts' && (
                  <SettingRow
                    label="Głos Piper VITS"
                    description="Wybierz model lektora języka polskiego lub angielskiego"
                    control={
                      <select
                        value={formData.tts.piper_voice || 'pl_PL-gosia-medium'}
                        onChange={(e) => updateSetting('tts', 'piper_voice', e.target.value)}
                        className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fg)] max-w-xs"
                      >
                        <option value="pl_PL-gosia-medium">pl_PL-gosia-medium (Kobiecy - Polski, Naturalny)</option>
                        <option value="pl_PL-darkman-medium">pl_PL-darkman-medium (Męski - Polski, Głęboki)</option>
                        <option value="pl_PL-mc_speech-medium">pl_PL-mc_speech-medium (Męski - Polski, Lektorski)</option>
                        <option value="en_US-lessac-medium">en_US-lessac-medium (Kobiecy - Angielski)</option>
                        <option value="en_US-libritts-high">en_US-libritts-high (Studyjny - Angielski)</option>
                        <option value="de_DE-thorsten-medium">de_DE-thorsten-medium (Męski - Niemiecki)</option>
                      </select>
                    }
                  />
                )}

                {formData.tts.active_provider === 'pocket_tts' && (
                  <SettingRow
                    label="Wariant wag Pocket TTS"
                    description="Wybierz rozmiar modelu Kyutai Labs (MIT)"
                    control={
                      <select
                        value={formData.tts.pocket_tier || '18.2m'}
                        onChange={(e) => updateSetting('tts', 'pocket_tier', e.target.value)}
                        className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fg)] max-w-xs"
                      >
                        <option value="18.2m">18.2M (Najwyższa wierność wymowy, ~38 MB)</option>
                        <option value="6.9m">6.9M (Zbalansowany, ~14 MB)</option>
                        <option value="1.9m">1.9M (Ultralekki / Ultra-szybki, ~4 MB)</option>
                      </select>
                    }
                  />
                )}

                {formData.tts.active_provider === 'openai' && (
                  <SettingRow
                    label="Głos AI OpenAI"
                    description="Predefiniowany charakter głosu syntetycznego OpenAI"
                    control={
                      <select
                        value={formData.tts.openai_voice || 'alloy'}
                        onChange={(e) => updateSetting('tts', 'openai_voice', e.target.value)}
                        className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fg)] max-w-xs"
                      >
                        <option value="alloy">Alloy (Neutralny, zrównoważony)</option>
                        <option value="echo">Echo (Męski, ciepły)</option>
                        <option value="fable">Fable (Brytyjski, ekspresyjny)</option>
                        <option value="onyx">Onyx (Męski, głęboki)</option>
                        <option value="nova">Nova (Kobiecy, energiczny)</option>
                        <option value="shimmer">Shimmer (Kobiecy, czysty)</option>
                      </select>
                    }
                  />
                )}

                {/* Speed Slider */}
                <SettingRow
                  label="Tempo mowy (Szybkość)"
                  description="Dostosuj prędkość odtwarzania lektora"
                  control={
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={0.5}
                        max={2.0}
                        step={0.05}
                        value={formData.tts.speed ?? 1.0}
                        onChange={(e) => updateSetting('tts', 'speed', parseFloat(e.target.value))}
                        className="w-32 accent-[var(--accent)] cursor-pointer"
                      />
                      <span className="font-mono text-xs w-12 text-right">
                        {(formData.tts.speed ?? 1.0).toFixed(2)}x
                      </span>
                      {formData.tts.speed !== 1.0 && (
                        <button
                          type="button"
                          onClick={() => updateSetting('tts', 'speed', 1.0)}
                          className="btn-secondary !py-0.5 !px-1.5 text-[10px] flex items-center gap-1"
                          title="Zresetuj do domyślnego 1.0x"
                        >
                          <RotateCcw size={10} /> 1.0x
                        </button>
                      )}
                    </div>
                  }
                />

                {/* Pitch Slider */}
                <SettingRow
                  label="Wysokość tonu (Pitch)"
                  description="Dostosuj barwę i wysokość głosu syntezy"
                  control={
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={0.5}
                        max={1.5}
                        step={0.05}
                        value={formData.tts.pitch ?? 1.0}
                        onChange={(e) => updateSetting('tts', 'pitch', parseFloat(e.target.value))}
                        className="w-32 accent-[var(--accent)] cursor-pointer"
                      />
                      <span className="font-mono text-xs w-12 text-right">
                        {(formData.tts.pitch ?? 1.0).toFixed(2)}
                      </span>
                      {formData.tts.pitch !== 1.0 && (
                        <button
                          type="button"
                          onClick={() => updateSetting('tts', 'pitch', 1.0)}
                          className="btn-secondary !py-0.5 !px-1.5 text-[10px] flex items-center gap-1"
                          title="Zresetuj do 1.0"
                        >
                          <RotateCcw size={10} /> 1.0
                        </button>
                      )}
                    </div>
                  }
                />

                {/* Volume Slider */}
                <SettingRow
                  label="Głośność syntezy"
                  description="Poziom głośności odtwarzanego głosu"
                  control={
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={0.0}
                        max={1.0}
                        step={0.05}
                        value={formData.tts.volume ?? 1.0}
                        onChange={(e) => updateSetting('tts', 'volume', parseFloat(e.target.value))}
                        className="w-32 accent-[var(--accent)] cursor-pointer"
                      />
                      <span className="font-mono text-xs w-12 text-right">
                        {Math.round((formData.tts.volume ?? 1.0) * 100)}%
                      </span>
                    </div>
                  }
                />

                {/* Contextual Text-to-Speech Status & Configuration Panel */}
                {(() => {
                  const p = formData.tts.active_provider || 'web_speech';
                  const isWebSpeech = p === 'web_speech' || !p;
                  const isPiper = p === 'piper_tts';
                  const isPocket = p === 'pocket_tts';
                  const isCustomHttp = p === 'custom_http' || p === 'custom_http_tts';
                  const isOpenAi = p === 'openai' || p === 'openai_tts';

                  if (isWebSpeech) {
                    return (
                      <div className="px-4 py-2.5 bg-emerald-500/5 border-t border-[var(--border)]/35 text-xs text-emerald-300 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 size={13} className="shrink-0 text-emerald-400" />
                          <span>
                            Web Speech API — <strong>wbudowany syntezator systemu Windows / Chromium</strong>. Działa w 100% lokalnie i bezpłatnie, bez instalacji modeli, bez serwerów i bez kluczy API (0 ms).
                          </span>
                        </div>
                      </div>
                    );
                  }

                  if (isPiper) {
                    const currentVoice = formData.tts.piper_voice || 'pl_PL-gosia-medium';
                    const statusKey = `piper_tts:${currentVoice}`;
                    return (
                      <div className="p-4 border-t border-[var(--border)]/35">
                        <ModelStatusCard
                          engine="piper_tts"
                          modelId={currentVoice}
                          title={`Piper Neural TTS (${currentVoice})`}
                          description="Lokalny lektor neuronowy VITS w 100% offline z naturalną intonacją oraz automatyczną binarką piper.exe."
                          status={modelStatuses[statusKey]}
                          isDownloading={modelDownloading[statusKey]}
                          progress={modelProgresses[statusKey]}
                          onDownload={() => handleDownloadModel('piper_tts', currentVoice)}
                          onOpenFolder={() => api.openModelsFolder('piper_tts')}
                          modelsDir={formData.tts.piper_models_dir}
                          onModelsDirChange={(val) => updateSetting('tts', 'piper_models_dir', val)}
                          dirLabel="Katalog modeli Piper ONNX (opcjonalnie):"
                          dirPlaceholder="Automatycznie: models/piper/ lub AppData"
                        />
                      </div>
                    );
                  }

                  if (isPocket) {
                    const currentTier = formData.tts.pocket_tier || '18.2m';
                    const statusKey = `pocket_tts:${currentTier}`;
                    return (
                      <div className="p-4 border-t border-[var(--border)]/35">
                        <ModelStatusCard
                          engine="pocket_tts"
                          modelId={currentTier}
                          title={`Pocket TTS (${currentTier})`}
                          description="Ultralekki model Kyutai Labs w formacie Safetensors do lokalnej syntezy mowy bezpośrednio na urządzeniu."
                          status={modelStatuses[statusKey]}
                          isDownloading={modelDownloading[statusKey]}
                          progress={modelProgresses[statusKey]}
                          onDownload={() => handleDownloadModel('pocket_tts', currentTier)}
                          onOpenFolder={() => api.openModelsFolder('pocket_tts')}
                          modelsDir={formData.tts.pocket_models_dir}
                          onModelsDirChange={(val) => updateSetting('tts', 'pocket_models_dir', val)}
                          dirLabel="Katalog modeli Pocket TTS (opcjonalnie):"
                          dirPlaceholder="Automatycznie: models/pocket_tts/ lub AppData"
                        />
                      </div>
                    );
                  }

                  if (isCustomHttp) {
                    return (
                      <div className="px-4 py-3.5 border-t border-[var(--border)]/35 text-xs space-y-2.5 bg-[var(--control-bg)]/25">
                        <div className="flex items-start gap-2.5">
                          <div className="p-1.5 rounded shrink-0 mt-0.5 bg-blue-500/15 text-blue-400">
                            <Server size={16} />
                          </div>
                          <div className="space-y-1">
                            <div className="font-semibold flex items-center gap-2 flex-wrap">
                              <span className="text-[var(--fg-heading)]">Własny endpoint HTTP / Kokoro AI TTS</span>
                              <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 font-medium">
                                Standard OpenAI Audio
                              </span>
                              <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-medium">
                                Wymaga lokalnego serwera
                              </span>
                            </div>
                            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                              Wtyczka łączy się z zewnętrznym lub lokalnym serwerem TTS (np. kontenerem Kokoro FastAPI na porcie 8880 lub Ollama). Aby synteza działała, serwer musi być uruchomiony.
                            </p>
                            <div className="text-[11px] font-mono text-[var(--fg-dim)] bg-[var(--panel)] px-2.5 py-1 rounded border border-[var(--border)]/40 inline-block">
                              Endpoint: {formData.tts.custom_endpoint || 'http://localhost:8880/v1/audio/speech'} | Model: {formData.tts.custom_model || 'kokoro'}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                          <button
                            type="button"
                            onClick={() => navigateToPluginSettings('custom_http_tts')}
                            className="btn-primary !py-1.5 !px-3.5 text-xs flex items-center gap-1.5 font-medium"
                          >
                            <Settings size={13} />
                            <span>Skonfiguruj wtyczkę Kokoro / HTTP (Zmień URL i Model)</span>
                            <ArrowRight size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSetting('tts', 'active_provider', 'web_speech')}
                            className="btn-secondary !py-1.5 !px-3 text-xs"
                            title="Przełącz na bezpłatny wbudowany syntezator"
                          >
                            Przełącz na Web Speech (Wbudowany / Gotowy)
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSetting('tts', 'active_provider', 'piper_tts')}
                            className="btn-secondary !py-1.5 !px-3 text-xs"
                            title="Przełącz na lokalnego lektora Piper"
                          >
                            Przełącz na Piper (Lokalny offline)
                          </button>
                        </div>
                      </div>
                    );
                  }

                  if (isOpenAi) {
                    const hasKey = Boolean(formData.tts.openai_api_key || formData.llm?.api_key);
                    return (
                      <div className={`px-4 py-3.5 border-t text-xs space-y-2.5 ${hasKey ? 'bg-[var(--control-bg)]/25 border-[var(--border)]/35' : 'bg-amber-500/10 border-amber-500/25'}`}>
                        <div className="flex items-start gap-2.5">
                          <div className={`p-1.5 rounded shrink-0 mt-0.5 ${hasKey ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/20 text-amber-300'}`}>
                            {hasKey ? <CheckCircle2 size={16} /> : <KeyRound size={16} />}
                          </div>
                          <div className="space-y-1">
                            <div className="font-semibold flex items-center gap-2 flex-wrap">
                              <span className={hasKey ? 'text-[var(--fg-heading)]' : 'text-amber-200'}>
                                OpenAI Cloud TTS (Model {formData.tts.openai_model || 'tts-1'})
                              </span>
                              {hasKey ? (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                                  Klucz API skonfigurowany
                                </span>
                              ) : (
                                <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-medium">
                                  Wymagany klucz OpenAI API
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                              {hasKey
                                ? 'Silnik syntezy głosu OpenAI jest w pełni skonfigurowany i gotowy do generowania audio w chmurze.'
                                : 'Silnik OpenAI Cloud TTS wymaga ważnego klucza API (sk-...). Kliknij poniższy przycisk, aby przejść do ustawień wtyczki i wpisać klucz.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                          <button
                            type="button"
                            onClick={() => navigateToPluginSettings('openai_tts')}
                            className={`${hasKey ? 'btn-secondary' : 'btn-primary'} !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium`}
                          >
                            <Settings size={13} />
                            <span>{hasKey ? 'Zarządzaj wtyczką OpenAI TTS' : 'Skonfiguruj wtyczkę OpenAI TTS (Wpisz klucz)'}</span>
                            <ArrowRight size={12} />
                          </button>
                          {!hasKey && (
                            <button
                              type="button"
                              onClick={() => updateSetting('tts', 'active_provider', 'web_speech')}
                              className="btn-secondary !py-1.5 !px-3 text-xs"
                            >
                              Przełącz na Web Speech (Darmowy)
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  // External or dynamic TTS plugins
                  const targetPlugin = allPluginItems.find(
                    (item) => item.id.toLowerCase() === p.toLowerCase() || item.uniqueKey.toLowerCase().includes(p.toLowerCase())
                  );

                  return (
                    <div className="px-4 py-3.5 border-t text-xs space-y-2.5 bg-[var(--control-bg)]/25 border-[var(--border)]/35">
                      <div className="flex items-start gap-2.5">
                        <div className="p-1.5 rounded shrink-0 mt-0.5 bg-[var(--accent)]/15 text-[var(--accent)]">
                          <Volume2 size={16} />
                        </div>
                        <div className="space-y-1">
                          <div className="font-semibold flex items-center gap-2 flex-wrap">
                            <span className="text-[var(--fg-heading)]">{targetPlugin?.name || p}</span>
                            <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-medium">
                              Wtyczka TTS
                            </span>
                          </div>
                          <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                            {targetPlugin?.description || 'Wtyczka zewnętrzna syntezy mowy.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/20">
                        <button
                          type="button"
                          onClick={() => navigateToPluginSettings(p)}
                          className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 font-medium"
                        >
                          <Settings size={13} />
                          <span>Zarządzaj wtyczką {targetPlugin?.name || p}</span>
                          <ArrowRight size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSetting('tts', 'active_provider', 'web_speech')}
                          className="btn-secondary !py-1.5 !px-3 text-xs"
                        >
                          Przełącz na Web Speech (Darmowy)
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </SettingSection>

              <SettingSection title="Automatyzacja i Odsłuch">
                <SettingRow
                  label="Czytaj przetłumaczony tekst OCR"
                  description="Automatycznie odczytuj tłumaczenie na głos zaraz po rozpoznaniu tekstu i przetłumaczeniu"
                  control={
                    <label className="switch">
                      <input
                        type="checkbox"
                        className="switch-input"
                        checked={Boolean(formData.tts.auto_read_translation)}
                        onChange={(e) => updateSetting('tts', 'auto_read_translation', e.target.checked)}
                      />
                      <span className="switch-track" />
                    </label>
                  }
                />

                <SettingRow
                  label="Czytaj oryginalny tekst OCR"
                  description="Odczytuj rozpoznany tekst w języku źródłowym (idealne do nauki wymowy języków obcych)"
                  control={
                    <label className="switch">
                      <input
                        type="checkbox"
                        className="switch-input"
                        checked={Boolean(formData.tts.auto_read_ocr)}
                        onChange={(e) => updateSetting('tts', 'auto_read_ocr', e.target.checked)}
                      />
                      <span className="switch-track" />
                    </label>
                  }
                />

                <SettingRow
                  label="Czytaj tekst ze schowka"
                  description="Automatycznie odczytuj nowy tekst przechwycony ze schowka systemowego"
                  control={
                    <label className="switch">
                      <input
                        type="checkbox"
                        className="switch-input"
                        checked={Boolean(formData.tts.auto_read_clipboard)}
                        onChange={(e) => updateSetting('tts', 'auto_read_clipboard', e.target.checked)}
                      />
                      <span className="switch-track" />
                    </label>
                  }
                />
              </SettingSection>

              <SettingSection title="Test lektora & Odsłuch próbki">
                <SettingRow
                  label="Próbka tekstu do testu"
                  description="Wpisz dowolne zdanie, aby sprawdzić wymowę i modulację"
                  control={
                    <input
                      type="text"
                      value={ttsTestText}
                      onChange={(e) => setTtsTestText(e.target.value)}
                      placeholder="Wpisz tekst próbny..."
                      className="form-input text-xs w-full max-w-md"
                    />
                  }
                />

                <SettingRow
                  label="Odsłuch na żywo"
                  description="Przetestuj skonfigurowany silnik mowy, tempo i barwę"
                  control={
                    <button
                      type="button"
                      onClick={handleToggleTtsTest}
                      className={`btn-secondary text-xs !py-1.5 !px-3 flex items-center gap-1.5 ${
                        isTestingTts ? 'border-teal-400 text-teal-400 animate-pulse' : ''
                      }`}
                    >
                      {isTestingTts ? <Square size={13} /> : <Play size={13} />}
                      <span>{isTestingTts ? 'Zatrzymaj odsłuch' : 'Przetestuj lektora'}</span>
                    </button>
                  }
                />

                {ttsFeedback && (
                  <div
                    className={`p-3 rounded-md border text-xs mt-2 ${
                      ttsFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-red-500/10 border-red-500/30 text-red-300'
                    }`}
                  >
                    <div className="font-semibold mb-0.5">{ttsFeedback.title}</div>
                    <div>{ttsFeedback.message}</div>
                    {ttsFeedback.action && (
                      <button
                        type="button"
                        onClick={ttsFeedback.action.onClick}
                        className="btn-secondary !py-1 !px-2 mt-2 text-xs"
                      >
                        {ttsFeedback.action.label}
                      </button>
                    )}
                  </div>
                )}
              </SettingSection>

              <SettingSection title="Dedykowane wtyczki syntezy mowy (TTS)">
                <SettingRow
                  label="Piper Neural TTS"
                  description="Lokalny syntezator głosu VITS offline (pl_PL-gosia, darkman, mc_speech)"
                  badge={
                    modelStatuses[`piper_tts:${formData.tts.piper_voice || 'pl_PL-gosia-medium'}`]?.installed ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                        Zainstalowany
                      </span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                        Wymaga modelu
                      </span>
                    )
                  }
                  control={
                    <button
                      type="button"
                      onClick={() => navigateToPluginSettings('piper_tts')}
                      className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      title="Otwórz pełne ustawienia wtyczki Piper"
                    >
                      <Settings size={12} />
                      <span>Konfiguruj wtyczkę</span>
                      <ArrowRight size={11} />
                    </button>
                  }
                />

                <SettingRow
                  label="Pocket TTS"
                  description="Ultralekki model syntezy głosu Kyutai Labs (1.9M / 6.9M / 18.2M)"
                  badge={
                    modelStatuses[`pocket_tts:${formData.tts.pocket_tier || '18.2m'}`]?.installed ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                        Zainstalowany
                      </span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                        Wymaga wag
                      </span>
                    )
                  }
                  control={
                    <button
                      type="button"
                      onClick={() => navigateToPluginSettings('pocket_tts')}
                      className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      title="Otwórz pełne ustawienia wtyczki Pocket TTS"
                    >
                      <Settings size={12} />
                      <span>Konfiguruj wtyczkę</span>
                      <ArrowRight size={11} />
                    </button>
                  }
                />

                <SettingRow
                  label="Własny endpoint HTTP / Kokoro TTS"
                  description="Zewnętrzny lub lokalny serwer TTS zgodny ze standardem OpenAI Audio"
                  badge={
                    formData.tts.custom_endpoint ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30 font-mono text-[10px] max-w-[120px] truncate">
                        {formData.tts.custom_endpoint}
                      </span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 font-medium border border-blue-500/30">
                        Port 8880
                      </span>
                    )
                  }
                  control={
                    <button
                      type="button"
                      onClick={() => navigateToPluginSettings('custom_http_tts')}
                      className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      title="Otwórz pełne ustawienia wtyczki Kokoro / HTTP"
                    >
                      <Settings size={12} />
                      <span>Konfiguruj wtyczkę</span>
                      <ArrowRight size={11} />
                    </button>
                  }
                />

                <SettingRow
                  label="OpenAI Cloud TTS"
                  description="Chmurowa synteza głosu lektora neuronowego OpenAI (tts-1, tts-1-hd)"
                  badge={
                    (formData.tts.openai_api_key || formData.llm?.api_key) ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                        Skonfigurowany
                      </span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                        Wymaga klucza API
                      </span>
                    )
                  }
                  control={
                    <button
                      type="button"
                      onClick={() => navigateToPluginSettings('openai_tts')}
                      className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                      title="Otwórz pełne ustawienia wtyczki OpenAI TTS"
                    >
                      <Settings size={12} />
                      <span>Konfiguruj wtyczkę</span>
                      <ArrowRight size={11} />
                    </button>
                  }
                />
              </SettingSection>
            </div>
          )}

          {/* TAB 7: Subtitles */}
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

          {/* TAB 8: Plugins (Codex Style) */}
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
                        {(() => {
                          const readiness = getPluginReadiness(activePluginDetail.id, activePluginDetail.category, activePluginDetail.enabled);
                          return (
                            <span
                              className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1.5 shadow-2xs ${readiness.badgeClass}`}
                              title={readiness.hint || readiness.label}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${readiness.dotColor}`} />
                              <span>{readiness.label}</span>
                            </span>
                          );
                        })()}
                        {activePluginDetail.isActiveMain ? (
                          <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center gap-1 shadow-2xs">
                            <Check size={11} /> {t('plugin.isActive')} ({activePluginDetail.categoryBadge})
                          </span>
                        ) : activePluginDetail.enabled && activePluginDetail.onSelectMain ? (
                          <button
                            type="button"
                            onClick={() => {
                              activePluginDetail.onSelectMain?.();
                              soundEffects.playSuccessChime();
                            }}
                            className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[var(--accent)] text-white hover:opacity-90 flex items-center gap-1.5 shadow-xs cursor-pointer transition-transform active:scale-95"
                            title={`${t('plugin.setAsActive')} (${activePluginDetail.categoryBadge})`}
                          >
                            <Star size={11} className="fill-current text-amber-300" />
                            <span>{t('plugin.setAsActive')}</span>
                          </button>
                        ) : null}
                      </div>
                      <div className="text-xs text-[var(--fg-dim)] mt-0.5 flex items-center gap-2 flex-wrap">
                        <span>{activePluginDetail.id}</span>
                        <span>•</span>
                        <span className="font-mono">{activePluginDetail.originBadge}</span>
                        <span>•</span>
                        <span>{activePluginDetail.categoryBadge}</span>
                        <span>•</span>
                        {activePluginDetail.badges && activePluginDetail.badges.length > 0 ? (
                          activePluginDetail.badges.map((b, idx) => (
                            <span
                              key={idx}
                              className={`text-[10px] font-medium px-1.5 py-0.5 rounded border inline-flex items-center gap-1 shadow-2xs ${getMethodBadgeClass(b.type)}`}
                              title={b.title || activePluginDetail.methodBadge.tooltip}
                            >
                              {getMethodIcon(b.type)}
                              <span>{b.text}</span>
                            </span>
                          ))
                        ) : (
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded border inline-flex items-center gap-1 shadow-2xs ${activePluginDetail.methodBadge.badgeClass}`}
                            title={activePluginDetail.methodBadge.tooltip}
                          >
                            {activePluginDetail.methodBadge.icon}
                            <span>{activePluginDetail.methodBadge.label}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleTestPluginHealth(activePluginDetail)}
                      disabled={testingPluginId === activePluginDetail.id}
                      className="btn-secondary !py-2 !px-3 text-xs flex items-center gap-1.5 shadow-2xs font-medium cursor-pointer"
                      title={t('plugin.testHealth')}
                    >
                      {testingPluginId === activePluginDetail.id ? (
                        <RefreshCw size={13} className="animate-spin text-[var(--accent)]" />
                      ) : (
                        <Zap size={13} className="text-amber-400" />
                      )}
                      <span>
                        {testingPluginId === activePluginDetail.id
                          ? t('plugin.testingHealth')
                          : t('plugin.testHealth')}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPluginLogsFilter(activePluginDetail.id);
                        setIsPluginLogViewerOpen(true);
                      }}
                      className="btn-secondary !py-2 !px-3 text-xs flex items-center gap-1.5 shadow-2xs font-medium cursor-pointer"
                      title={t('plugin.showLogs')}
                    >
                      <ScrollText size={13} className="text-[var(--accent)]" />
                      <span>{t('plugin.showLogs')}</span>
                    </button>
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

                {/* Test Result Banner */}
                {pluginTestResults[activePluginDetail.id] && (
                  <div
                    className={`p-3.5 rounded-xl border text-xs flex items-start gap-3 transition-all ${
                      pluginTestResults[activePluginDetail.id].ok
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                    }`}
                  >
                    {pluginTestResults[activePluginDetail.id].ok ? (
                      <CheckCircle2 size={18} className="text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle size={18} className="text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1 flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm">
                          {pluginTestResults[activePluginDetail.id].ok
                            ? t('plugin.testSuccess')
                            : t('plugin.testFailed')}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)]">
                          ⏱️ {pluginTestResults[activePluginDetail.id].duration_ms} ms
                        </span>
                      </div>
                      <p className="text-xs text-[var(--fg)] leading-relaxed">
                        {pluginTestResults[activePluginDetail.id].message}
                      </p>
                      {pluginTestResults[activePluginDetail.id].details && (
                        <div className="mt-1.5 p-2 rounded bg-[var(--control-bg)]/80 border border-[var(--border)]/50 font-mono text-[11px] text-[var(--fg-dim)] select-text break-all">
                          {pluginTestResults[activePluginDetail.id].details}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPluginTestResults((prev) => {
                          const next = { ...prev };
                          delete next[activePluginDetail.id];
                          return next;
                        });
                      }}
                      className="text-[var(--fg-dim)] hover:text-[var(--fg)] p-1 rounded cursor-pointer"
                      title={t('common.close')}
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}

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
                      <span className="text-[var(--fg-dim)]">Sposób działania</span>
                      <div className="flex items-center gap-2 flex-wrap">
                        {activePluginDetail.badges && activePluginDetail.badges.length > 0 ? (
                          activePluginDetail.badges.map((b, idx) => (
                            <span
                              key={idx}
                              className={`text-[10.5px] font-medium px-2 py-0.5 rounded border flex items-center gap-1.5 shadow-2xs ${getMethodBadgeClass(b.type)}`}
                              title={b.title}
                            >
                              {getMethodIcon(b.type)}
                              <span>{b.text}</span>
                            </span>
                          ))
                        ) : (
                          <span
                            className={`text-[10.5px] font-medium px-2 py-0.5 rounded border flex items-center gap-1.5 shadow-2xs ${activePluginDetail.methodBadge.badgeClass}`}
                          >
                            {activePluginDetail.methodBadge.icon}
                            <span>{activePluginDetail.methodBadge.label}</span>
                          </span>
                        )}
                        <span className="text-[var(--fg-dim)] text-xs">
                          — {activePluginDetail.methodBadge.tooltip}
                        </span>
                      </div>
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
                    {/* Row: Stan wtyczki (Włącz / Wyłącz) */}
                    <div className="flex items-center justify-between py-3.5 px-4.5 gap-4">
                      <div>
                        <div className="font-medium text-sm text-[var(--fg-heading)]">Aktywność wtyczki w programie</div>
                        <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                          Włącz lub wyłącz ten moduł. Włączone wtyczki są dostępne na listach wyboru w widoku roboczym OCR i Tłumacza.
                        </div>
                        {activePluginDetail.isActiveMain && (
                          <div className="text-[11.5px] text-emerald-400 flex items-center gap-1.5 mt-2 font-medium">
                            <Check size={12} /> Ten moduł jest aktualnie wybrany w widoku roboczym {activePluginDetail.categoryBadge}.
                          </div>
                        )}
                      </div>
                      <div>
                        <label className="switch" title={activePluginDetail.enabled ? 'Wtyczka włączona' : 'Wtyczka wyłączona'}>
                          <input
                            type="checkbox"
                            className="switch-input"
                            checked={activePluginDetail.enabled}
                            onChange={(e) => {
                              if (activePluginDetail.onToggle) {
                                activePluginDetail.onToggle(e.target.checked);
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

                {/* Section 3: Konfiguracja i Klucze API */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-[var(--fg-heading)] flex items-center gap-2">
                      <KeyRound size={15} className="text-[var(--accent)]" />
                      <span>Konfiguracja wtyczki i Klucze API</span>
                    </div>
                    {!activePluginDetail.enabled && (
                      <span className="text-[11px] text-amber-400 font-medium">
                        (Wtyczka jest obecnie wyłączona)
                      </span>
                    )}
                  </div>

                  <div className="chatgpt-card divide-y divide-[var(--border)]/35 text-xs">
                    {/* DeepL Translator */}
                    {activePluginDetail.id === 'deepl_translator' && (
                      <div className="p-4 space-y-3">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="font-medium text-[var(--fg-heading)]">Klucz DeepL API (Auth Key):</label>
                            <span className="text-[10px] text-[var(--fg-dim)] font-mono">Darmowe (:fx) lub Pro</span>
                          </div>
                          <div className="relative">
                            <input
                              type={showPluginConfigSecret ? 'text' : 'password'}
                              value={formData.translation.deepl_api_key}
                              onChange={(e) => updateSetting('translation', 'deepl_api_key', e.target.value)}
                              placeholder="Wklej klucz API DeepL..."
                              className="form-input text-xs w-full pr-8 font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPluginConfigSecret(!showPluginConfigSecret)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-1 cursor-pointer"
                              title={showPluginConfigSecret ? 'Ukryj klucz' : 'Pokaż klucz'}
                            >
                              {showPluginConfigSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                            </button>
                          </div>
                          <p className="text-[11px] text-[var(--fg-dim)] mt-1.5 leading-relaxed">
                            Wprowadzony klucz jest natychmiast zapisywany i synchronizowany. Gdy wyłączysz tę wtyczkę, pole z kluczem zostanie ukryte w głównej zakładce &quot;Tłumaczenie&quot;.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Custom LLM Translator */}
                    {activePluginDetail.id === 'custom_llm_translator' && (
                      <div className="p-4 space-y-3.5">
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">Adres URL API (Endpoint):</label>
                          <input
                            type="text"
                            value={formData.translation.openai_api_url}
                            onChange={(e) => updateSetting('translation', 'openai_api_url', e.target.value)}
                            placeholder="https://api.openai.com/v1"
                            className="form-input text-xs w-full font-mono"
                          />
                        </div>
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">Model LLM:</label>
                          <input
                            type="text"
                            value={formData.translation.openai_model}
                            onChange={(e) => updateSetting('translation', 'openai_model', e.target.value)}
                            placeholder="gpt-4o-mini"
                            className="form-input text-xs w-full font-mono"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="font-medium text-[var(--fg-heading)]">Klucz API:</label>
                            <span className="text-[10px] text-[var(--fg-dim)]">OpenAI, Groq, OpenRouter lub lokalny</span>
                          </div>
                          <div className="relative">
                            <input
                              type={showPluginConfigSecret ? 'text' : 'password'}
                              value={formData.translation.openai_api_key}
                              onChange={(e) => {
                                updateSetting('translation', 'openai_api_key', e.target.value);
                                if (!formData.llm?.api_key) {
                                  updateSetting('llm', 'api_key', e.target.value);
                                }
                              }}
                              placeholder="sk-..."
                              className="form-input text-xs w-full pr-8 font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPluginConfigSecret(!showPluginConfigSecret)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-1 cursor-pointer"
                              title={showPluginConfigSecret ? 'Ukryj klucz' : 'Pokaż klucz'}
                            >
                              {showPluginConfigSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                            </button>
                          </div>
                        </div>
                        <div className="pt-2 border-t border-[var(--border)]/40 flex items-center justify-between">
                          <span className="text-[11px] text-[var(--fg-dim)]">Zaawansowane profile modeli i promptów:</span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('llm')}
                            className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5 text-[var(--accent)]"
                          >
                            <span>Przejdź do zakładki LLM &amp; AI</span>
                            <ArrowRight size={12} />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Grok Translator */}
                    {(activePluginDetail.id === 'grok_translator' || activePluginDetail.id === 'grok_translator_plugin') && (
                      <div className="p-4 space-y-3">
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">Ścieżka do przeglądarki Chrome (CDP):</label>
                          <PathInput
                            value={formData.translation.grok_chrome_path}
                            onChange={(val) => updateSetting('translation', 'grok_chrome_path', val)}
                            mode="file"
                            filters={[{ name: 'Chrome Executable', extensions: ['exe'] }]}
                            placeholder="C:\Program Files\Google\Chrome\Application\chrome.exe"
                            dialogTitle="Wskaż plik wykonywalny Google Chrome"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="font-medium text-[var(--fg-heading)] block mb-1">Port debugera CDP:</label>
                            <input
                              type="number"
                              value={formData.translation.grok_port || 9222}
                              onChange={(e) => updateSetting('translation', 'grok_port', parseInt(e.target.value, 10) || 9222)}
                              className="form-input text-xs w-full font-mono"
                            />
                          </div>
                          <div>
                            <label className="font-medium text-[var(--fg-heading)] block mb-1">Adres URL Grok:</label>
                            <input
                              type="text"
                              value={formData.translation.grok_web_url || 'https://grok.com'}
                              onChange={(e) => updateSetting('translation', 'grok_web_url', e.target.value)}
                              className="form-input text-xs w-full font-mono"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Baidu AIP OCR */}
                    {activePluginDetail.id === 'baidu_ocr' && (
                      <div className="p-4 space-y-3">
                        <p className="text-[11.5px] text-[var(--fg-dim)]">
                          Poświadczenia z konsoli Baidu AI Cloud (Baidu AIP OCR):
                        </p>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div>
                            <label className="font-medium text-[var(--fg-heading)] block mb-1">App ID:</label>
                            <input
                              type="text"
                              value={formData.ocr.baidu_app_id}
                              onChange={(e) => updateSetting('ocr', 'baidu_app_id', e.target.value)}
                              className="form-input text-xs w-full"
                              placeholder="np. 12345678"
                            />
                          </div>
                          <div>
                            <label className="font-medium text-[var(--fg-heading)] block mb-1">API Key:</label>
                            <input
                              type={showPluginConfigSecret ? 'text' : 'password'}
                              value={formData.ocr.baidu_api_key}
                              onChange={(e) => updateSetting('ocr', 'baidu_api_key', e.target.value)}
                              className="form-input text-xs w-full font-mono"
                            />
                          </div>
                          <div>
                            <label className="font-medium text-[var(--fg-heading)] block mb-1">Secret Key:</label>
                            <input
                              type={showPluginConfigSecret ? 'text' : 'password'}
                              value={formData.ocr.baidu_secret_key}
                              onChange={(e) => updateSetting('ocr', 'baidu_secret_key', e.target.value)}
                              className="form-input text-xs w-full font-mono"
                            />
                          </div>
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => setShowPluginConfigSecret(!showPluginConfigSecret)}
                            className="text-[11px] text-[var(--accent)] hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            {showPluginConfigSecret ? <EyeOff size={12} /> : <Eye size={12} />}
                            <span>{showPluginConfigSecret ? 'Ukryj klucze' : 'Pokaż klucze'}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Google Cloud Vision OCR */}
                    {activePluginDetail.id === 'google_vision_ocr' && (
                      <div className="p-4 space-y-2.5">
                        <label className="font-medium text-[var(--fg-heading)] block mb-1">
                          Klucz API Google Cloud Vision / Ścieżka JSON (Service Account):
                        </label>
                        <div className="relative">
                          <input
                            type={showPluginConfigSecret ? 'text' : 'password'}
                            value={formData.ocr.google_vision_creds_path}
                            onChange={(e) => updateSetting('ocr', 'google_vision_creds_path', e.target.value)}
                            className="form-input text-xs w-full pr-8 font-mono"
                            placeholder="AIzaSy... lub C:\credentials.json"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPluginConfigSecret(!showPluginConfigSecret)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-1 cursor-pointer"
                            title={showPluginConfigSecret ? 'Ukryj' : 'Pokaż'}
                          >
                            {showPluginConfigSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Tesseract OCR */}
                    {activePluginDetail.id === 'tesseract_ocr' && (
                      <div className="p-4 space-y-2.5">
                        <label className="font-medium text-[var(--fg-heading)] block mb-1">
                          Ścieżka do pliku tesseract.exe:
                        </label>
                        <PathInput
                          value={formData.ocr.tesseract_exe_path}
                          onChange={(val) => updateSetting('ocr', 'tesseract_exe_path', val)}
                          mode="file"
                          filters={[{ name: 'Tesseract OCR', extensions: ['exe'] }]}
                          placeholder="C:\Program Files\Tesseract-OCR\tesseract.exe"
                          dialogTitle="Wskaż plik tesseract.exe"
                        />
                      </div>
                    )}

                    {/* Capture2Text OCR */}
                    {activePluginDetail.id === 'capture2text_ocr' && (
                      <div className="p-4 space-y-2.5">
                        <label className="font-medium text-[var(--fg-heading)] block mb-1">
                          Ścieżka do Capture2Text_CLI.exe:
                        </label>
                        <PathInput
                          value={formData.ocr.capture2text_exe_path}
                          onChange={(val) => updateSetting('ocr', 'capture2text_exe_path', val)}
                          mode="file"
                          filters={[{ name: 'Capture2Text CLI', extensions: ['exe'] }]}
                          placeholder="D:\Capture2Text\Capture2Text_CLI.exe"
                          dialogTitle="Wskaż plik Capture2Text_CLI.exe"
                        />
                      </div>
                    )}

                    {/* Mirage OCR (Cactus VLM) */}
                    {activePluginDetail.id === 'mirage_ocr' && (
                      <div className="p-4 space-y-3">
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">
                            Ścieżka do wag mirage.cact (opcjonalnie):
                          </label>
                          <PathInput
                            value={formData.ocr.mirage_model_path || ''}
                            onChange={(val) => updateSetting('ocr', 'mirage_model_path', val)}
                            mode="file"
                            filters={[{ name: 'Cactus Model Weights', extensions: ['cact', 'bin', 'onnx'] }]}
                            placeholder="Automatycznie: models/mirage/mirage.cact"
                            dialogTitle="Wskaż plik mirage.cact"
                          />
                          <p className="text-[11px] text-[var(--fg-dim)] mt-1">
                            Domyślnie automatycznie wykrywane w folderze models/mirage/ lub plugins/.
                          </p>
                        </div>
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">
                            Ścieżka do libcactus.dll (opcjonalnie):
                          </label>
                          <PathInput
                            value={formData.ocr.mirage_dll_path || ''}
                            onChange={(val) => updateSetting('ocr', 'mirage_dll_path', val)}
                            mode="file"
                            filters={[{ name: 'Biblioteka DLL', extensions: ['dll'] }]}
                            placeholder="Automatycznie: models/mirage/libcactus.dll"
                            dialogTitle="Wskaż bibliotekę libcactus.dll"
                          />
                          <p className="text-[11px] text-[var(--fg-dim)] mt-1">
                            Biblioteka wykonawcza Cactus Compute VLM.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* PP-OCRv6 */}
                    {activePluginDetail.id === 'pp_ocrv6' && (
                      <div className="p-4 space-y-3">
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">
                            Wariant modelu PP-OCRv6:
                          </label>
                          <select
                            value={formData.ocr.pp_ocrv6_tier || 'small'}
                            onChange={(e) => updateSetting('ocr', 'pp_ocrv6_tier', e.target.value)}
                            className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-3 py-1.5 text-xs text-[var(--fg)] outline-none w-full"
                          >
                            <option value="small">Small (~30-32 MB, zalecany, wysoka jakość)</option>
                            <option value="tiny">Tiny (~6.3 MB, ultra-szybki dla gier i słabszych CPU)</option>
                            <option value="medium">Medium (~135 MB, maksymalna precyzja)</option>
                          </select>
                        </div>
                        <ModelStatusCard
                          engine="pp_ocrv6"
                          modelId={formData.ocr.pp_ocrv6_tier || 'small'}
                          title={`PP-OCRv6 (${formData.ocr.pp_ocrv6_tier || 'small'})`}
                          description="Natywna biblioteka ONNX Runtime wykonująca detekcję i rozpoznawanie tekstu."
                          status={modelStatuses[`pp_ocrv6:${formData.ocr.pp_ocrv6_tier || 'small'}`]}
                          isDownloading={modelDownloading[`pp_ocrv6:${formData.ocr.pp_ocrv6_tier || 'small'}`]}
                          progress={modelProgresses[`pp_ocrv6:${formData.ocr.pp_ocrv6_tier || 'small'}`]}
                          onDownload={() => handleDownloadModel('pp_ocrv6', formData.ocr.pp_ocrv6_tier || 'small')}
                          onOpenFolder={() => api.openModelsFolder('pp_ocrv6')}
                          modelsDir={formData.ocr.pp_ocrv6_models_dir}
                          onModelsDirChange={(val) => updateSetting('ocr', 'pp_ocrv6_models_dir', val)}
                          dirLabel="Katalog modeli PP-OCRv6 (opcjonalnie):"
                          dirPlaceholder="Automatycznie: models/pp_ocrv6/ lub AppData"
                        />
                      </div>
                    )}

                    {/* Rapid OCR */}
                    {activePluginDetail.id === 'rapid_ocr' && (
                      <div className="p-4 space-y-3">
                        <ModelStatusCard
                          engine="rapid_ocr"
                          modelId="ppocrv6-small"
                          title="RapidOCR (PP-OCRv6 Small)"
                          description="Szybki lokalny silnik OCR wykorzystujący zoptymalizowany potok ONNX Runtime do detekcji i wielojęzycznego rozpoznawania tekstu."
                          status={modelStatuses['rapid_ocr:ppocrv6-small']}
                          isDownloading={modelDownloading['rapid_ocr:ppocrv6-small']}
                          progress={modelProgresses['rapid_ocr:ppocrv6-small']}
                          onDownload={() => handleDownloadModel('rapid_ocr', 'ppocrv6-small')}
                          onOpenFolder={() => api.openModelsFolder('rapid_ocr')}
                          modelsDir={formData.ocr.rapid_ocr_models_dir}
                          onModelsDirChange={(val) => updateSetting('ocr', 'rapid_ocr_models_dir', val)}
                          dirLabel="Katalog modeli RapidOCR (opcjonalnie):"
                          dirPlaceholder="Automatycznie: models/rapid_ocr/ lub AppData"
                        />
                      </div>
                    )}

                    {/* PP-DocLayout-S */}
                    {activePluginDetail.id === 'pp_doclayout' && (
                      <div className="p-4 space-y-2.5">
                        <label className="font-medium text-[var(--fg-heading)] block mb-1">
                          Ścieżka do modelu pp_doclayout_s.onnx (opcjonalnie):
                        </label>
                        <PathInput
                          value={formData.ocr.pp_doclayout_model_path || ''}
                          onChange={(val) => updateSetting('ocr', 'pp_doclayout_model_path', val)}
                          mode="file"
                          filters={[{ name: 'Model ONNX', extensions: ['onnx'] }]}
                          placeholder="Automatycznie: models/pp_doclayout/pp_doclayout_s.onnx"
                          dialogTitle="Wskaż model pp_doclayout_s.onnx"
                        />
                        <p className="text-[11px] text-[var(--fg-dim)] mt-1">
                          Model segmentacji dymków komiksowych i układu wielokolumnowego (waga 4.8 MB).
                        </p>
                      </div>
                    )}

                    {/* Groq Whisper STT */}
                    {activePluginDetail.id === 'groq_whisper' && (
                      <div className="p-4 space-y-2.5">
                        <div className="flex items-center justify-between mb-1">
                          <label className="font-medium text-[var(--fg-heading)]">Groq Cloud API Key (Whisper LPU):</label>
                          <span className="text-[10px] text-[var(--fg-dim)] font-mono">gsk_...</span>
                        </div>
                        <div className="relative">
                          <input
                            type={showPluginConfigSecret ? 'text' : 'password'}
                            value={formData.speech.groq_api_key || ''}
                            onChange={(e) => updateSetting('speech', 'groq_api_key', e.target.value)}
                            placeholder="gsk_..."
                            className="form-input text-xs w-full pr-8 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPluginConfigSecret(!showPluginConfigSecret)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-1 cursor-pointer"
                            title={showPluginConfigSecret ? 'Ukryj klucz' : 'Pokaż klucz'}
                          >
                            {showPluginConfigSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                        </div>
                        <p className="text-[11px] text-[var(--fg-dim)] mt-1.5 leading-relaxed">
                          Umożliwia błyskawiczną transkrypcję mowy Whisper Turbo na procesorach LPU Groq.
                        </p>
                      </div>
                    )}

                    {/* OpenAI Whisper STT */}
                    {activePluginDetail.id === 'openai_whisper' && (
                      <div className="p-4 space-y-2.5">
                        <div className="flex items-center justify-between mb-1">
                          <label className="font-medium text-[var(--fg-heading)]">OpenAI API Key (Whisper-1):</label>
                          <span className="text-[10px] text-[var(--fg-dim)] font-mono">sk-...</span>
                        </div>
                        <div className="relative">
                          <input
                            type={showPluginConfigSecret ? 'text' : 'password'}
                            value={formData.speech.openai_api_key || ''}
                            onChange={(e) => updateSetting('speech', 'openai_api_key', e.target.value)}
                            placeholder="sk-..."
                            className="form-input text-xs w-full pr-8 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPluginConfigSecret(!showPluginConfigSecret)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-1 cursor-pointer"
                            title={showPluginConfigSecret ? 'Ukryj klucz' : 'Pokaż klucz'}
                          >
                            {showPluginConfigSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Custom Whisper STT */}
                    {activePluginDetail.id === 'custom_whisper' && (
                      <div className="p-4 space-y-3">
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">Adres endpointu Whisper:</label>
                          <input
                            type="text"
                            value={formData.speech.custom_endpoint}
                            onChange={(e) => updateSetting('speech', 'custom_endpoint', e.target.value)}
                            placeholder="https://api.groq.com/openai/v1/audio/transcriptions"
                            className="form-input text-xs w-full font-mono"
                          />
                        </div>
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">Nazwa modelu:</label>
                          <input
                            type="text"
                            value={formData.speech.custom_model}
                            onChange={(e) => updateSetting('speech', 'custom_model', e.target.value)}
                            placeholder="whisper-large-v3-turbo"
                            className="form-input text-xs w-full font-mono"
                          />
                        </div>
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">Klucz API (opcjonalny):</label>
                          <div className="relative">
                            <input
                              type={showPluginConfigSecret ? 'text' : 'password'}
                              value={formData.speech.openai_api_key || ''}
                              onChange={(e) => updateSetting('speech', 'openai_api_key', e.target.value)}
                              placeholder="Opcjonalny token autoryzacyjny..."
                              className="form-input text-xs w-full pr-8 font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPluginConfigSecret(!showPluginConfigSecret)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-1 cursor-pointer"
                              title={showPluginConfigSecret ? 'Ukryj klucz' : 'Pokaż klucz'}
                            >
                              {showPluginConfigSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* OpenAI TTS Cloud */}
                    {(activePluginDetail.id === 'openai' || activePluginDetail.id === 'openai_tts') && (
                      <div className="p-4 space-y-3">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="font-medium text-[var(--fg-heading)]">Klucz OpenAI API (Audio Speech):</label>
                            <span className="text-[10px] text-[var(--fg-dim)] font-mono">Model tts-1 / tts-1-hd</span>
                          </div>
                          <div className="relative">
                            <input
                              type={showPluginConfigSecret ? 'text' : 'password'}
                              value={formData.tts.openai_api_key || ''}
                              onChange={(e) => updateSetting('tts', 'openai_api_key', e.target.value)}
                              placeholder="sk-... (pozostaw puste, aby użyć klucza z zakładki Modele LLM)"
                              className="form-input text-xs w-full pr-8 font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPluginConfigSecret(!showPluginConfigSecret)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-1 cursor-pointer"
                              title={showPluginConfigSecret ? 'Ukryj klucz' : 'Pokaż klucz'}
                            >
                              {showPluginConfigSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="font-medium text-[var(--fg-heading)] block mb-1">Model OpenAI TTS:</label>
                            <select
                              value={formData.tts.openai_model || 'tts-1'}
                              onChange={(e) => updateSetting('tts', 'openai_model', e.target.value)}
                              className="form-select text-xs w-full"
                            >
                              <option value="tts-1">tts-1 (Standardowy)</option>
                              <option value="tts-1-hd">tts-1-hd (Wysoka Rozdzielczość HD)</option>
                            </select>
                          </div>
                          <div>
                            <label className="font-medium text-[var(--fg-heading)] block mb-1">Głos OpenAI:</label>
                            <select
                              value={formData.tts.openai_voice || 'alloy'}
                              onChange={(e) => updateSetting('tts', 'openai_voice', e.target.value)}
                              className="form-select text-xs w-full"
                            >
                              {['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'].map((v) => (
                                <option key={v} value={v}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Custom HTTP TTS (Kokoro / Ollama) */}
                    {(activePluginDetail.id === 'custom_http' || activePluginDetail.id === 'custom_http_tts') && (
                      <div className="p-4 space-y-3">
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">Adres URL endpointu HTTP:</label>
                          <input
                            type="text"
                            value={formData.tts.custom_endpoint || ''}
                            onChange={(e) => updateSetting('tts', 'custom_endpoint', e.target.value)}
                            placeholder="http://localhost:8880/v1/audio/speech"
                            className="form-input text-xs w-full font-mono"
                          />
                        </div>
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">Nazwa modelu (np. kokoro):</label>
                          <input
                            type="text"
                            value={formData.tts.custom_model || ''}
                            onChange={(e) => updateSetting('tts', 'custom_model', e.target.value)}
                            placeholder="kokoro"
                            className="form-input text-xs w-full font-mono"
                          />
                        </div>
                      </div>
                    )}

                    {/* Piper Neural TTS */}
                    {activePluginDetail.id === 'piper_tts' && (
                      <div className="p-4 space-y-3">
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">Domyślny głos Piper:</label>
                          <select
                            value={formData.tts.piper_voice || 'pl_PL-gosia-medium'}
                            onChange={(e) => updateSetting('tts', 'piper_voice', e.target.value)}
                            className="form-select text-xs w-full bg-[var(--control-bg)] border border-[var(--border)] rounded px-3 py-1.5"
                          >
                            <option value="pl_PL-gosia-medium">pl_PL-gosia-medium (Polski, Kobieta)</option>
                            <option value="pl_PL-darkman-medium">pl_PL-darkman-medium (Polski, Mężczyzna)</option>
                            <option value="en_US-lessac-medium">en_US-lessac-medium (Angielski, Kobieta)</option>
                          </select>
                        </div>
                        <ModelStatusCard
                          engine="piper_tts"
                          modelId={formData.tts.piper_voice || 'pl_PL-gosia-medium'}
                          title={`Piper Neural TTS (${formData.tts.piper_voice || 'pl_PL-gosia-medium'})`}
                          description="Lokalny lektor neuronowy VITS w 100% offline z naturalną intonacją oraz automatyczną binarką piper.exe."
                          status={modelStatuses[`piper_tts:${formData.tts.piper_voice || 'pl_PL-gosia-medium'}`]}
                          isDownloading={modelDownloading[`piper_tts:${formData.tts.piper_voice || 'pl_PL-gosia-medium'}`]}
                          progress={modelProgresses[`piper_tts:${formData.tts.piper_voice || 'pl_PL-gosia-medium'}`]}
                          onDownload={() => handleDownloadModel('piper_tts', formData.tts.piper_voice || 'pl_PL-gosia-medium')}
                          onOpenFolder={() => api.openModelsFolder('piper_tts')}
                          modelsDir={formData.tts.piper_models_dir}
                          onModelsDirChange={(val) => updateSetting('tts', 'piper_models_dir', val)}
                          dirLabel="Katalog modeli Piper ONNX (opcjonalnie):"
                          dirPlaceholder="Automatycznie: models/piper/ lub AppData"
                        />
                      </div>
                    )}

                    {/* Pocket TTS */}
                    {activePluginDetail.id === 'pocket_tts' && (
                      <div className="p-4 space-y-3">
                        <div>
                          <label className="font-medium text-[var(--fg-heading)] block mb-1">Wariant modelu Pocket (Tier):</label>
                          <select
                            value={formData.tts.pocket_tier || '18.2m'}
                            onChange={(e) => updateSetting('tts', 'pocket_tier', e.target.value)}
                            className="form-select text-xs w-full bg-[var(--control-bg)] border border-[var(--border)] rounded px-3 py-1.5"
                          >
                            <option value="18.2m">Pocket 18.2M (Najwyższa jakość, ~18 MB)</option>
                            <option value="7.2m">Pocket 7.2M (Zbalansowany, ~7 MB)</option>
                            <option value="1.9m">Pocket 1.9M (Ultralekki, ~2 MB)</option>
                          </select>
                        </div>
                        <ModelStatusCard
                          engine="pocket_tts"
                          modelId={formData.tts.pocket_tier || '18.2m'}
                          title={`Pocket TTS (${formData.tts.pocket_tier || '18.2m'})`}
                          description="Ultralekki model Kyutai Labs w formacie Safetensors do syntezy mowy bezpośrednio na urządzeniu."
                          status={modelStatuses[`pocket_tts:${formData.tts.pocket_tier || '18.2m'}`]}
                          isDownloading={modelDownloading[`pocket_tts:${formData.tts.pocket_tier || '18.2m'}`]}
                          progress={modelProgresses[`pocket_tts:${formData.tts.pocket_tier || '18.2m'}`]}
                          onDownload={() => handleDownloadModel('pocket_tts', formData.tts.pocket_tier || '18.2m')}
                          onOpenFolder={() => api.openModelsFolder('pocket_tts')}
                          modelsDir={formData.tts.pocket_models_dir}
                          onModelsDirChange={(val) => updateSetting('tts', 'pocket_models_dir', val)}
                          dirLabel="Katalog modeli Pocket TTS (opcjonalnie):"
                          dirPlaceholder="Automatycznie: models/pocket_tts/ lub AppData"
                        />
                      </div>
                    )}

                    {/* Opus-MT Translator */}
                    {activePluginDetail.id === 'opus_mt_translator' && (
                      <div className="p-4 space-y-3">
                        <ModelStatusCard
                          engine="opus_mt_translator"
                          modelId="opus-mt"
                          title="Opus-MT (Helsinki-NLP ONNX)"
                          description="Lokalne tłumaczenie maszynowe offline oparte na modelach ONNX MarianMT / Helsinki-NLP."
                          canDownload={false}
                          status={modelStatuses['opus_mt_translator:opus-mt']}
                          onOpenFolder={() => api.openModelsFolder('opus_mt')}
                          modelsDir={formData.translation.opus_models_dir}
                          onModelsDirChange={(val) => updateSetting('translation', 'opus_models_dir', val)}
                          dirLabel="Katalog modeli Opus-MT (opcjonalnie):"
                          dirPlaceholder="Automatycznie: models/opus_mt/ lub AppData"
                        />
                      </div>
                    )}

                    {/* Whistle STT Speech */}
                    {(activePluginDetail.id === 'whistle_speech' || activePluginDetail.id === 'whistle_stt') && (
                      <div className="p-4 space-y-3">
                        <ModelStatusCard
                          engine="whistle_stt"
                          modelId="whistle"
                          title="Whistle Whisper STT (Cactus Compute)"
                          description="Lokalne rozpoznawanie mowy offline oparte na architekturze Whisper i akceleratorze Cactus."
                          canDownload={false}
                          status={modelStatuses['whistle_stt:whistle']}
                          onOpenFolder={() => api.openModelsFolder('whistle')}
                          modelsDir={formData.speech.whistle_models_dir}
                          onModelsDirChange={(val) => updateSetting('speech', 'whistle_models_dir', val)}
                          dirLabel="Katalog modeli Whistle STT (opcjonalnie):"
                          dirPlaceholder="Automatycznie: models/whistle/ lub AppData"
                        />
                      </div>
                    )}

                    {/* Zero-Config Plugins */}
                    {![
                      'deepl_translator',
                      'custom_llm_translator',
                      'grok_translator',
                      'grok_translator_plugin',
                      'baidu_ocr',
                      'google_vision_ocr',
                      'tesseract_ocr',
                      'capture2text_ocr',
                      'mirage_ocr',
                      'pp_ocrv6',
                      'rapid_ocr',
                      'pp_doclayout',
                      'groq_whisper',
                      'openai_whisper',
                      'custom_whisper',
                      'openai',
                      'openai_tts',
                      'custom_http',
                      'custom_http_tts',
                      'piper_tts',
                      'pocket_tts',
                      'opus_mt_translator',
                      'whistle_speech',
                      'whistle_stt',
                      'opus_mt_translator',
                    ].includes(activePluginDetail.id) && (
                      <div className="p-4 flex items-center gap-3">
                        <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                        <div>
                          <div className="font-medium text-[var(--fg-heading)]">Wtyczka bezkluczowa (Zero-Config)</div>
                          <p className="text-[11.5px] text-[var(--fg-dim)] mt-0.5 leading-relaxed">
                            Ten moduł nie wymaga wprowadzania klucza API, zewnętrznego konta ani dodatkowych ścieżek. Działa w pełni autonomicznie, lokalnie lub za pośrednictwem bezpłatnego silnika.
                          </p>
                        </div>
                      </div>
                    )}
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

                {/* Primary Category Tabs (Full-width flat tabs, zero clipping) */}
                <div className="flex items-center gap-1 border-b border-[var(--border)]/70 pb-px overflow-x-auto select-none no-scrollbar">
                  {[
                    { id: 'all' as const, label: 'Wszystkie', count: pluginCounts.total },
                    { id: 'ocr' as const, label: 'OCR', count: pluginCounts.ocr },
                    { id: 'translator' as const, label: 'Tłumacze', count: pluginCounts.translator },
                    { id: 'speech' as const, label: 'Mowa STT', count: pluginCounts.speech },
                    { id: 'tts' as const, label: 'Synteza TTS', count: pluginCounts.tts },
                  ].map((tab) => {
                    const isActive = pluginCategoryFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPluginCategoryFilter(tab.id)}
                        className={`px-3.5 py-2 text-xs font-medium transition-all cursor-pointer flex items-center gap-2 border-b-2 -mb-px shrink-0 ${
                          isActive
                            ? 'border-[var(--accent)] text-[var(--fg-heading)] font-semibold'
                            : 'border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border)]'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full transition-colors ${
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

                {/* Compact 1-Line Toolbar (Search + Dropdown Filters + Status) */}
                <div className="flex items-center gap-2 text-xs flex-wrap">
                  {/* Search input (flexible width) */}
                  <div className="relative flex-1 min-w-[180px]">
                    <input
                      type="text"
                      placeholder="Szukaj wtyczek..."
                      value={pluginSearchQuery}
                      onChange={(e) => setPluginSearchQuery(e.target.value)}
                      className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl bg-[var(--control-bg)]/70 border border-[var(--border)] text-[var(--fg)] placeholder-[var(--fg-dim)] outline-none focus:border-[var(--accent)] transition-all"
                    />
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none" />
                    {pluginSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setPluginSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-0.5 cursor-pointer"
                        title="Wyczyść wyszukiwanie"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  {/* Sposób (Method) Dropdown */}
                  <div ref={methodMenuRef} className="relative shrink-0">
                    {pluginMethodFilter === 'all' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setIsMethodMenuOpen((prev) => !prev);
                          setIsFormatMenuOpen(false);
                        }}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 border ${
                          isMethodMenuOpen
                            ? 'bg-[var(--panel-hover)] border-[var(--accent)] text-[var(--fg)]'
                            : 'bg-[var(--control-bg)]/70 border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                        }`}
                      >
                        <span>Sposób</span>
                        <ChevronDown size={11} className={`opacity-60 transition-transform ${isMethodMenuOpen ? 'rotate-180' : ''}`} />
                      </button>
                    ) : (
                      <div className="flex items-center rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/40 text-[var(--accent)] font-semibold shadow-xs text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setIsMethodMenuOpen((prev) => !prev);
                            setIsFormatMenuOpen(false);
                          }}
                          className="px-2.5 py-1.5 flex items-center gap-1.5 cursor-pointer hover:bg-[var(--accent)]/10 rounded-l-xl"
                          title="Zmień sposób działania"
                        >
                          {pluginMethodFilter === 'local' && <Cpu size={12} className="text-emerald-400" />}
                          {pluginMethodFilter === 'api' && <KeyRound size={12} className="text-amber-400" />}
                          {pluginMethodFilter === 'scraper' && <Globe size={12} className="text-sky-400" />}
                          {pluginMethodFilter === 'llm' && <Bot size={12} className="text-purple-400" />}
                          <span>
                            {pluginMethodFilter === 'local' && 'Lokalne'}
                            {pluginMethodFilter === 'api' && 'Klucz API'}
                            {pluginMethodFilter === 'scraper' && 'Web Scraper'}
                            {pluginMethodFilter === 'llm' && 'AI / LLM'}
                          </span>
                          <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded-full bg-[var(--accent)]/25 text-[var(--accent)] font-bold">
                            {methodCounts[pluginMethodFilter]}
                          </span>
                          <ChevronDown size={11} className="opacity-60" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPluginMethodFilter('all');
                            setIsMethodMenuOpen(false);
                          }}
                          className="pr-2 pl-0.5 py-1.5 hover:opacity-80 cursor-pointer text-[var(--accent)]"
                          title="Wyczyść filtr sposobu"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    )}

                    {/* Sposób Menu Popover */}
                    {isMethodMenuOpen && (
                      <div className="absolute left-0 top-full mt-1.5 w-48 py-1 rounded-xl bg-[var(--panel)] border border-[var(--border)] shadow-xl z-50 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setPluginMethodFilter('all');
                            setIsMethodMenuOpen(false);
                          }}
                          className={`w-full px-3 py-1.5 flex items-center justify-between text-left cursor-pointer transition-colors ${
                            pluginMethodFilter === 'all'
                              ? 'bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                              : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                          }`}
                        >
                          <span>Wszystkie sposoby</span>
                          <span className="text-[10px] font-mono text-[var(--fg-dim)]">{methodCounts.total}</span>
                        </button>
                        <div className="h-px bg-[var(--border)]/40 my-1" />
                        {[
                          { id: 'local' as const, label: 'Lokalne', count: methodCounts.local, icon: <Cpu size={12} className="text-emerald-400" /> },
                          { id: 'api' as const, label: 'Klucz API', count: methodCounts.api, icon: <KeyRound size={12} className="text-amber-400" /> },
                          { id: 'scraper' as const, label: 'Web Scraper', count: methodCounts.scraper, icon: <Globe size={12} className="text-sky-400" /> },
                          { id: 'llm' as const, label: 'AI / LLM', count: methodCounts.llm, icon: <Bot size={12} className="text-purple-400" /> },
                        ].filter((item) => item.count > 0).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setPluginMethodFilter(item.id);
                              setIsMethodMenuOpen(false);
                            }}
                            className={`w-full px-3 py-1.5 flex items-center justify-between text-left cursor-pointer transition-colors ${
                              pluginMethodFilter === item.id
                                ? 'bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                                : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              {item.icon}
                              <span>{item.label}</span>
                            </div>
                            <span className="text-[10px] font-mono text-[var(--fg-dim)]">{item.count}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Format Dropdown */}
                  <div ref={formatMenuRef} className="relative shrink-0">
                    {pluginFormatFilter === 'all' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setIsFormatMenuOpen((prev) => !prev);
                          setIsMethodMenuOpen(false);
                        }}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 border ${
                          isFormatMenuOpen
                            ? 'bg-[var(--panel-hover)] border-[var(--accent)] text-[var(--fg)]'
                            : 'bg-[var(--control-bg)]/70 border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                        }`}
                      >
                        <span>Format</span>
                        <ChevronDown size={11} className={`opacity-60 transition-transform ${isFormatMenuOpen ? 'rotate-180' : ''}`} />
                      </button>
                    ) : (
                      <div className="flex items-center rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/40 text-[var(--accent)] font-semibold shadow-xs text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setIsFormatMenuOpen((prev) => !prev);
                            setIsMethodMenuOpen(false);
                          }}
                          className="px-2.5 py-1.5 flex items-center gap-1.5 cursor-pointer hover:bg-[var(--accent)]/10 rounded-l-xl"
                          title="Zmień format wtyczki"
                        >
                          <span>
                            {pluginFormatFilter === 'native' && '.DLL'}
                            {pluginFormatFilter === 'dynamic' && 'QuickJS'}
                            {pluginFormatFilter === 'builtin' && 'Wbudowane'}
                          </span>
                          <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded-full bg-[var(--accent)]/25 text-[var(--accent)] font-bold">
                            {pluginFormatFilter === 'native' ? formatCounts.native : pluginFormatFilter === 'dynamic' ? formatCounts.dynamic : formatCounts.builtin}
                          </span>
                          <ChevronDown size={11} className="opacity-60" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPluginFormatFilter('all');
                            setIsFormatMenuOpen(false);
                          }}
                          className="pr-2 pl-0.5 py-1.5 hover:opacity-80 cursor-pointer text-[var(--accent)]"
                          title="Wyczyść filtr formatu"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    )}

                    {/* Format Menu Popover */}
                    {isFormatMenuOpen && (
                      <div className="absolute left-0 top-full mt-1.5 w-44 py-1 rounded-xl bg-[var(--panel)] border border-[var(--border)] shadow-xl z-50 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setPluginFormatFilter('all');
                            setIsFormatMenuOpen(false);
                          }}
                          className={`w-full px-3 py-1.5 flex items-center justify-between text-left cursor-pointer transition-colors ${
                            pluginFormatFilter === 'all'
                              ? 'bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                              : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                          }`}
                        >
                          <span>Wszystkie formaty</span>
                          <span className="text-[10px] font-mono text-[var(--fg-dim)]">{formatCounts.total}</span>
                        </button>
                        <div className="h-px bg-[var(--border)]/40 my-1" />
                        {[
                          { id: 'native' as const, label: '.DLL', count: formatCounts.native },
                          { id: 'dynamic' as const, label: 'QuickJS', count: formatCounts.dynamic },
                          { id: 'builtin' as const, label: 'Wbudowane', count: formatCounts.builtin },
                        ].filter((item) => item.count > 0).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setPluginFormatFilter(item.id);
                              setIsFormatMenuOpen(false);
                            }}
                            className={`w-full px-3 py-1.5 flex items-center justify-between text-left cursor-pointer transition-colors ${
                              pluginFormatFilter === item.id
                                ? 'bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                                : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                            }`}
                          >
                            <span>{item.label}</span>
                            <span className="text-[10px] font-mono text-[var(--fg-dim)]">{item.count}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Status: Only Enabled Toggle */}
                  <button
                    type="button"
                    onClick={() => setOnlyEnabledPlugins((prev) => !prev)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 border shrink-0 ${
                      onlyEnabledPlugins
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40 font-semibold shadow-xs'
                        : 'bg-[var(--control-bg)]/70 border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                    }`}
                    title={onlyEnabledPlugins ? 'Pokaż wszystkie wtyczki' : 'Pokaż tylko aktywne wtyczki'}
                  >
                    <CheckCircle2 size={12} className={onlyEnabledPlugins ? 'text-emerald-400' : 'text-[var(--fg-dim)]'} />
                    <span>Włączone</span>
                    <span
                      className={`text-[9.5px] font-mono px-1.5 py-0.2 rounded-full transition-colors ${
                        onlyEnabledPlugins
                          ? 'bg-emerald-500/25 text-emerald-300 font-bold'
                          : 'bg-[var(--bg)]/70 text-[var(--fg-dim)]'
                      }`}
                    >
                      {enabledPluginCount}
                    </span>
                    {onlyEnabledPlugins && <X size={11} className="opacity-70 hover:opacity-100 -mr-0.5" />}
                  </button>

                  {/* Right: Results summary & Clear Filters */}
                  <div className="flex items-center gap-2 shrink-0 ml-auto select-none">
                    <span className="text-[11px] text-[var(--fg-dim)]">
                      {filteredPluginItems.length === categoryFilteredItems.length ? (
                        <span>{filteredPluginItems.length} {filteredPluginItems.length === 1 ? 'wtyczka' : 'wtyczek'}</span>
                      ) : (
                        <span>
                          Pokazuję <strong className="text-[var(--fg-heading)]">{filteredPluginItems.length}</strong> z {categoryFilteredItems.length}
                        </span>
                      )}
                    </span>

                    {isAnyPluginFilterActive && (
                      <button
                        type="button"
                        onClick={handleClearPluginFilters}
                        className="text-[11px] text-[var(--accent)] hover:underline flex items-center gap-1 cursor-pointer font-medium ml-1"
                        title="Zresetuj wszystkie filtry i wyszukiwanie"
                      >
                        <X size={12} className="shrink-0" />
                        <span>Wyczyść filtry</span>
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
                      {isAnyPluginFilterActive && (
                        <button
                          type="button"
                          onClick={handleClearPluginFilters}
                          className="text-[var(--accent)] hover:underline mt-1 cursor-pointer"
                        >
                          Wyczyść filtry i wyszukiwanie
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
                              {(() => {
                                const readiness = getPluginReadiness(plugin.id, plugin.category, plugin.enabled);
                                return (
                                  <span
                                    className={`text-[10px] font-medium px-2 py-0.5 rounded-full border inline-flex items-center gap-1.5 shadow-2xs ${readiness.badgeClass}`}
                                    title={readiness.hint || readiness.label}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full ${readiness.dotColor}`} />
                                    <span>{readiness.label}</span>
                                  </span>
                                );
                              })()}
                              {plugin.badges && plugin.badges.length > 0 ? (
                                plugin.badges.map((b, idx) => (
                                  <span
                                    key={idx}
                                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded border flex items-center gap-1 shadow-2xs ${getMethodBadgeClass(b.type)}`}
                                    title={b.title || plugin.methodBadge.tooltip}
                                  >
                                    {getMethodIcon(b.type)}
                                    <span>{b.text}</span>
                                  </span>
                                ))
                              ) : plugin.methodBadge ? (
                                <span
                                  className={`text-[10px] font-medium px-1.5 py-0.5 rounded border flex items-center gap-1 shadow-2xs ${plugin.methodBadge.badgeClass}`}
                                  title={plugin.methodBadge.tooltip}
                                >
                                  {plugin.methodBadge.icon}
                                  <span>{plugin.methodBadge.label}</span>
                                </span>
                              ) : null}
                              {plugin.isActiveMain && (
                                <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center gap-1 shadow-2xs">
                                  <Check size={11} /> Wybrany w {plugin.categoryBadge}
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
                          {/* Switch Toggle (Włącz / Wyłącz) */}
                          <label
                            className="switch"
                            title={
                              plugin.enabled
                                ? 'Wtyczka włączona w programie (dostępna w widoku roboczym)'
                                : 'Wtyczka wyłączona (ukryta na listach wyboru)'
                            }
                          >
                            <input
                              type="checkbox"
                              className="switch-input"
                              checked={plugin.enabled}
                              onChange={(e) => {
                                if (plugin.onToggle) {
                                  plugin.onToggle(e.target.checked);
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

          {/* TAB 9: Diagnostics */}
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

      {/* Plugin Log Viewer Modal */}
      <LogViewerModal
        isOpen={isPluginLogViewerOpen}
        onClose={() => setIsPluginLogViewerOpen(false)}
        initialSearchQuery={pluginLogsFilter}
      />
    </div>
  );
};
