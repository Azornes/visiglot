import { memo, Suspense, useCallback, useEffect, useState, useRef, useMemo } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  Camera,
  Languages,
  Subtitles,
  Bot,
  Mic,
  Activity,
  Volume2,
  Cpu,
  Keyboard,
  Sun,
  Square,
  Settings,
  Bell,
  AlertCircle,
  Info,
  X,
  HardDrive,
  Sparkles,
  Download,
  RefreshCw,
} from 'lucide-react';
import type {
  AppSettings,
  GrokWebStatus,
  TextCleanSettings,
  LlmSettings,
  PluginConfigField,
  SystemFontFamily,
  NativePluginInfo,
} from '../../types';
import { api } from '../../api/tauri';
import { usePluginReloader } from '../../hooks/usePluginReloader';
import {
  buildSpeechSelectGroups,
  buildOcrSelectGroups,
  buildTtsSelectGroups,
  buildLlmPresetSelectGroups,
  cleanPluginName,
} from '../../utils/engineCategories';
import { useTranslation, changeLanguage, normalizeLocale } from '../../i18n';
import {
  AboutSettingsSection,
  AppearanceSettingsSection,
  DiagnosticsSettingsSection,
  HotkeysSettingsSection,
  KeepAliveTabPanel,
  SHARED_UI_METADATA,
  SettingsLayout,
  SettingRow,
  SettingSection,
  Switch,
  canonicalizeShortcut,
  deepEqualJson,
  getPolishDiacriticConflict,
  lazyWithRetry,
  soundEffects,
  useLazyTabCache,
  LogViewerModal,
  type SettingsNavGroup,
} from '../../shared-ui';
import { AppLogo } from '../common/AppLogo';
import { ActiveEngineConfigCard, type ActiveEngineStatusSummary } from '../common/ActiveEngineConfigCard';

const VISIGLOT_APP_VERSION =
  typeof __VISIGLOT_APP_VERSION__ === 'string' && __VISIGLOT_APP_VERSION__.length > 0
    ? __VISIGLOT_APP_VERSION__
    : '3.1.2';
import { PluginConfigRenderer } from '../common/PluginConfigRenderer';
import {
  getPluginDisplayMeta,
  normalizePluginId,
  resetPluginConfig,
  resolvePluginModelState,
  setPluginFieldValue,
} from '../../utils/pluginSchemas';
import { resolveTranslatorProfileId } from '../../services/benchmark/profileBuilderShared';
import type { BackupExportOptions, BackupFeedbackState } from './tabs/GeneralSettingsTab';
import { SettingsQuickSearch } from './SettingsQuickSearch';
import { useSettingsAudioTts } from './hooks/useSettingsAudioTts';
import { useSettingsPluginCatalog } from './hooks/useSettingsPluginCatalog';
import { logger } from '../../services/logger';
import { downloadTextFile } from '../../utils/download';
import { loadLanguagePresets, saveLanguagePresets, type LanguagePreset } from '../../utils/languages';
import { loadGameProfiles, saveGameProfiles, upsertGameProfile } from '../../utils/gameProfiles';
import { translationMemory } from '../../utils/translationMemory';
import { serializeSettingsBackup, parseAndMergeSettingsBackup } from '../../utils/settingsBackup';
import type { HistoryItem } from '../../types';
import {
  DEFAULT_LLM_SETTINGS,
  DEFAULT_TTS_SETTINGS,
  hydrateAppSettingsForm,
  setSettingField,
  switchLlmProvider,
  resetLlmProviderToDefault,
  extractLlmProfile,
  type SettingsSectionKey,
} from '../../utils/settings';
import { applyThemeToDom } from '../../utils/themeEngine';

import type { SettingsTabId, PluginSubTabId } from '../../utils/tabHistory';

export type { SettingsTabId, PluginSubTabId };

const loadGeneralSettingsTab = () =>
  import('./tabs/GeneralSettingsTab').then((m) => ({ default: m.GeneralSettingsTab }));
const loadSubtitlesSettingsTab = () =>
  import('./tabs/SubtitlesSettingsTab').then((m) => ({ default: m.SubtitlesSettingsTab }));
const loadTranslationSettingsTab = () =>
  import('./tabs/TranslationSettingsTab').then((m) => ({ default: m.TranslationSettingsTab }));
const loadLlmSettingsTab = () =>
  import('./tabs/LlmSettingsTab').then((m) => ({ default: m.LlmSettingsTab }));
const loadOcrSettingsTab = () =>
  import('./tabs/OcrSettingsTab').then((m) => ({ default: m.OcrSettingsTab }));
const loadSpeechSettingsTab = () =>
  import('./tabs/SpeechSettingsTab').then((m) => ({ default: m.SpeechSettingsTab }));
const loadTtsSettingsTab = () =>
  import('./tabs/TtsSettingsTab').then((m) => ({ default: m.TtsSettingsTab }));
const loadModelCenterTab = () =>
  import('./tabs/ModelCenterTab').then((m) => ({ default: m.ModelCenterTab }));
const loadPluginsSettingsTab = () =>
  import('./tabs/PluginsSettingsTab').then((m) => ({ default: m.PluginsSettingsTab }));

const SETTINGS_TAB_PREFETCH_LOADERS: Partial<Record<SettingsTabId, () => Promise<unknown>>> = {
  general: loadGeneralSettingsTab,
  subtitles: loadSubtitlesSettingsTab,
  translation: loadTranslationSettingsTab,
  llm: loadLlmSettingsTab,
  ocr: loadOcrSettingsTab,
  speech: loadSpeechSettingsTab,
  tts: loadTtsSettingsTab,
  models: loadModelCenterTab,
  plugins: loadPluginsSettingsTab,
};

const SETTINGS_IDLE_PREFETCH_ORDER: readonly SettingsTabId[] = [
  'general',
  'ocr',
  'translation',
  'llm',
  'models',
  'plugins',
  'subtitles',
  'speech',
  'tts',
];

const prefetchedSettingsTabs = new Set<SettingsTabId>();

const GeneralSettingsTab = lazyWithRetry(loadGeneralSettingsTab, {
  label: 'GeneralSettingsTab',
  reloadPath: '/src/components/settings/tabs/GeneralSettingsTab.tsx',
});
const SubtitlesSettingsTab = lazyWithRetry(loadSubtitlesSettingsTab, {
  label: 'SubtitlesSettingsTab',
  reloadPath: '/src/components/settings/tabs/SubtitlesSettingsTab.tsx',
});
const TranslationSettingsTab = lazyWithRetry(loadTranslationSettingsTab, {
  label: 'TranslationSettingsTab',
  reloadPath: '/src/components/settings/tabs/TranslationSettingsTab.tsx',
});
const LlmSettingsTab = lazyWithRetry(loadLlmSettingsTab, {
  label: 'LlmSettingsTab',
  reloadPath: '/src/components/settings/tabs/LlmSettingsTab.tsx',
});
const OcrSettingsTab = lazyWithRetry(loadOcrSettingsTab, {
  label: 'OcrSettingsTab',
  reloadPath: '/src/components/settings/tabs/OcrSettingsTab.tsx',
});
const SpeechSettingsTab = lazyWithRetry(loadSpeechSettingsTab, {
  label: 'SpeechSettingsTab',
  reloadPath: '/src/components/settings/tabs/SpeechSettingsTab.tsx',
});
const TtsSettingsTab = lazyWithRetry(loadTtsSettingsTab, {
  label: 'TtsSettingsTab',
  reloadPath: '/src/components/settings/tabs/TtsSettingsTab.tsx',
});
const ModelCenterTab = lazyWithRetry(loadModelCenterTab, {
  label: 'ModelCenterTab',
  reloadPath: '/src/components/settings/tabs/ModelCenterTab.tsx',
});
const PluginsSettingsTab = lazyWithRetry(loadPluginsSettingsTab, {
  label: 'PluginsSettingsTab',
  reloadPath: '/src/components/settings/tabs/PluginsSettingsTab.tsx',
});
const ScaffoldPluginModal = lazyWithRetry(
  () => import('./ScaffoldPluginModal').then((m) => ({ default: m.ScaffoldPluginModal })),
  { label: 'ScaffoldPluginModal', reloadPath: '/src/components/settings/ScaffoldPluginModal.tsx' }
);
const LanguagePresetsModal = lazyWithRetry(
  () => import('../ocr/LanguagePresetsModal').then((m) => ({ default: m.LanguagePresetsModal })),
  { label: 'LanguagePresetsModal', reloadPath: '/src/components/ocr/LanguagePresetsModal.tsx' }
);
const OnboardingModal = lazyWithRetry(
  () => import('../common/OnboardingModal').then((m) => ({ default: m.OnboardingModal })),
  { label: 'OnboardingModal', reloadPath: '/src/components/common/OnboardingModal.tsx' }
);
const WhatsNewModal = lazyWithRetry(
  () => import('../common/WhatsNewModal').then((m) => ({ default: m.WhatsNewModal })),
  { label: 'WhatsNewModal', reloadPath: '/src/components/common/WhatsNewModal.tsx' }
);

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onOpenLogViewer?: () => void;
  history?: HistoryItem[];
  onImportHistoryItems?: (items: HistoryItem[]) => void;
  activeTab?: SettingsTabId;
  pluginSubTab?: PluginSubTabId;
  selectedPluginKey?: string | null;
  onNavigate?: (next: {
    settingsTab: SettingsTabId;
    pluginSubTab?: PluginSubTabId;
    selectedPluginKey?: string | null;
    selectedPluginName?: string | null;
  }) => void;
}

export const SettingsView = memo(({
  settings,
  onUpdateSettings,
  onOpenLogViewer,
  history,
  onImportHistoryItems,
  activeTab: activeTabProp,
  pluginSubTab: pluginSubTabProp,
  selectedPluginKey: selectedPluginKeyProp,
  onNavigate,
}: SettingsViewProps) => {
  const { t, i18n } = useTranslation();
  const selectedLang = normalizeLocale(i18n.language);

  const handleLanguageChange = async (newLocale: string) => {
    const norm = normalizeLocale(newLocale);
    await changeLanguage(norm);
    updateSetting('ui', 'app_language', norm);
  };

  const [formData, setFormData] = useState<AppSettings>(() => hydrateAppSettingsForm(settings));
  const [localActiveTab, setLocalActiveTab] = useState<SettingsTabId>('appearance');
  const [localPluginSubTab, setLocalPluginSubTab] = useState<PluginSubTabId>('installed');
  const [localSelectedPluginKey, setLocalSelectedPluginKey] = useState<string | null>(null);
  const [tabSubTabs, setTabSubTabs] = useState<Partial<Record<SettingsTabId, string>>>({});
  const [settingsErrorBanner, setSettingsErrorBanner] = useState<string | null>(null);

  const activeTab = activeTabProp ?? localActiveTab;
  const pluginSubTab = pluginSubTabProp ?? localPluginSubTab;
  const selectedPluginKey = selectedPluginKeyProp !== undefined ? selectedPluginKeyProp : localSelectedPluginKey;
  const {
    visitedTabs: visitedSettingsTabs,
    prefetchTab: prefetchSettingsTab,
    renderedTab: renderedSettingsTab,
    isTabPending: isSettingsTabPending,
  } = useLazyTabCache<SettingsTabId>({
    activeTab,
    loaders: SETTINGS_TAB_PREFETCH_LOADERS,
    idleOrder: SETTINGS_IDLE_PREFETCH_ORDER,
    idleStartDelayMs: 300,
    fallbackStepDelayMs: 150,
    prefetchedCache: prefetchedSettingsTabs,
    mountDelayMs: 65,
  });

  const navigateSettingsView = useCallback(
    (next: {
      settingsTab?: SettingsTabId;
      pluginSubTab?: PluginSubTabId;
      selectedPluginKey?: string | null;
      selectedPluginName?: string | null;
    }) => {
      const targetTab = next.settingsTab ?? activeTab;
      void prefetchSettingsTab(targetTab);
      const targetSubTab: PluginSubTabId =
        targetTab === 'plugins' ? (next.pluginSubTab ?? 'installed') : 'installed';
      const targetPluginKey =
        targetTab === 'plugins' && targetSubTab === 'installed' && next.selectedPluginKey
          ? next.selectedPluginKey
          : null;
      const targetPluginName =
        targetPluginKey && next.selectedPluginName ? next.selectedPluginName : null;

      if (onNavigate) {
        onNavigate({
          settingsTab: targetTab,
          pluginSubTab: targetSubTab,
          selectedPluginKey: targetPluginKey,
          selectedPluginName: targetPluginName,
        });
      } else {
        setLocalActiveTab(targetTab);
        setLocalPluginSubTab(targetSubTab);
        setLocalSelectedPluginKey(targetPluginKey);
      }
    },
    [activeTab, onNavigate, prefetchSettingsTab]
  );

  const [savedSuccess, setSavedSuccess] = useState(false);

  const prevSettingsUiRef = useRef<AppSettings['ui'] | undefined>(settings.ui);

  useEffect(() => {
    const prevUi = prevSettingsUiRef.current;
    prevSettingsUiRef.current = settings.ui;

    if (!settings.ui || !prevUi) return;

    if (
      settings.ui.theme !== prevUi.theme ||
      settings.ui.theme_preset !== prevUi.theme_preset ||
      settings.ui.light_theme_preset !== prevUi.light_theme_preset ||
      settings.ui.dark_theme_preset !== prevUi.dark_theme_preset ||
      settings.ui.accent_color !== prevUi.accent_color ||
      settings.ui.light_accent_color !== prevUi.light_accent_color ||
      settings.ui.dark_accent_color !== prevUi.dark_accent_color ||
      settings.ui.bg_color !== prevUi.bg_color ||
      settings.ui.light_bg_color !== prevUi.light_bg_color ||
      settings.ui.dark_bg_color !== prevUi.dark_bg_color ||
      settings.ui.fg_color !== prevUi.fg_color ||
      settings.ui.light_fg_color !== prevUi.light_fg_color ||
      settings.ui.dark_fg_color !== prevUi.dark_fg_color ||
      settings.ui.font_family !== prevUi.font_family ||
      settings.ui.light_font_family !== prevUi.light_font_family ||
      settings.ui.dark_font_family !== prevUi.dark_font_family ||
      settings.ui.ui_font_style !== prevUi.ui_font_style ||
      settings.ui.ui_font_size !== prevUi.ui_font_size ||
      settings.ui.code_font_size !== prevUi.code_font_size ||
      settings.ui.contrast !== prevUi.contrast ||
      settings.ui.separate_light_dark !== prevUi.separate_light_dark ||
      settings.ui.sidebar_show_language !== prevUi.sidebar_show_language ||
      settings.ui.sidebar_show_theme_toggle !== prevUi.sidebar_show_theme_toggle ||
      settings.ui.sidebar_show_logs !== prevUi.sidebar_show_logs
    ) {
      setFormData((prev) => ({
        ...prev,
        ui: {
          ...prev.ui,
          ...settings.ui,
        },
      }));
    }
  }, [settings.ui]);

  const [systemFontFamilies, setSystemFontFamilies] = useState<SystemFontFamily[]>([]);
  const loadedSystemFontsRef = useRef(false);

  useEffect(() => {
    if (renderedSettingsTab !== 'appearance' || loadedSystemFontsRef.current) return;
    loadedSystemFontsRef.current = true;
    let cancelled = false;
    api
      .getSystemFontFamilies()
      .then((families) => {
        if (cancelled) return;
        if (families && families.length > 0) {
          setSystemFontFamilies(families);
        }
      })
      .catch(() => {
        loadedSystemFontsRef.current = false;
      });
    return () => {
      cancelled = true;
    };
  }, [renderedSettingsTab]);

  const [isPluginLogViewerOpen, setIsPluginLogViewerOpen] = useState(false);
  const [pluginLogsFilter, setPluginLogsFilter] = useState('');

  const initialUiRef = useRef(formData.ui);
  useEffect(() => {
    applyThemeToDom(initialUiRef.current);
  }, []);

  const handleAppearanceUiChange = useCallback(
    (nextUi: AppSettings['ui']) => {
      prevSettingsUiRef.current = nextUi;
      setFormData((prev) => ({ ...prev, ui: nextUi }));
      onUpdateSettings({ ...formData, ui: nextUi });
    },
    [formData, onUpdateSettings, setFormData]
  );

  const updateSetting = useCallback(
    <S extends SettingsSectionKey, K extends keyof AppSettings[S]>(
      section: S,
      key: K,
      value: AppSettings[S][K]
    ) => {
      setFormData((prev) => setSettingField(prev, section, key, value));
    },
    [setFormData]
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
    [setFormData]
  );

  const normalizedSpeechProvider = (() => {
    const p = formData.speech.active_provider || '';
    const norm = normalizePluginId(p, 'speech');
    if (norm === 'groq_whisper') return 'GroqWhisper';
    if (norm === 'openai_whisper') return 'OpenAIWhisper';
    if (norm === 'custom_whisper') return 'CustomWhisper';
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

  const ttsActiveProvider = formData.tts?.active_provider;
  const ttsBadge = useMemo(() => {
    const p = (ttsActiveProvider || 'web_speech').toLowerCase();
    if (p === 'web_speech' || p === 'system') return 'System';
    if (p.includes('piper')) return 'Piper';
    if (p.includes('pocket')) return 'Pocket';
    if (p.includes('openai')) return 'OpenAI';
    if (p.includes('custom')) return 'HTTP';
    return cleanPluginName(ttsActiveProvider || '');
  }, [ttsActiveProvider]);

  const normalizedTranslationProvider = resolveTranslatorProfileId(
    formData.translation.active_provider || ''
  );

  const [languagePresets, setLanguagePresets] = useState<LanguagePreset[]>(() => loadLanguagePresets());
  const [showLanguagePresetsModal, setShowLanguagePresetsModal] = useState(false);
  const [showScaffoldModal, setShowScaffoldModal] = useState(false);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [showWhatsNewModal, setShowWhatsNewModal] = useState(false);
  const [updateCheckState, setUpdateCheckState] = useState<{
    busy: boolean;
    installing: boolean;
    info: import('../../types').AppUpdateInfo | null;
    error: string | null;
  }>({ busy: false, installing: false, info: null, error: null });

  const handleCheckAppUpdate = useCallback(async () => {
    setUpdateCheckState({ busy: true, installing: false, info: null, error: null });
    try {
      const info = await api.checkAppUpdate();
      setUpdateCheckState({ busy: false, installing: false, info, error: null });
    } catch (err) {
      setUpdateCheckState({
        busy: false,
        installing: false,
        info: null,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }, []);

  const handleInstallAppUpdate = useCallback(async () => {
    setUpdateCheckState((prev) => ({ ...prev, installing: true, error: null }));
    try {
      await api.installAppUpdate();
    } catch (err) {
      setUpdateCheckState((prev) => ({
        ...prev,
        installing: false,
        error: err instanceof Error ? err.message : String(err),
      }));
    }
  }, []);
  const [isCapturingHandyHotkey, setIsCapturingHandyHotkey] = useState<'primary' | 'post_process' | null>(null);
  const [handyHotkeyFeedback, setHandyHotkeyFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const handleCaptureHandyHotkey = useCallback(
    async (target: 'primary' | 'post_process' = 'primary') => {
      setIsCapturingHandyHotkey(target);
      setHandyHotkeyFeedback(null);
      try {
        const captured = await api.captureHotkeyWithHandyKeys(6000);
        if (!captured) {
          setHandyHotkeyFeedback({
            type: 'info',
            message: t('settings.hotkeyHandyCaptureEmpty'),
          });
          return;
        }
        const canonical = canonicalizeShortcut(captured);
        const conflict = getPolishDiacriticConflict(canonical);
        if (conflict) {
          setHandyHotkeyFeedback({
            type: 'error',
            message: t('hotkey.conflictPolish', conflict),
          });
          return;
        }
        const field =
          target === 'post_process' ? 'dictation_post_process_hotkey' : 'dictation_hotkey';
        setFormData((prev) => setSettingField(prev, 'ui', field, canonical));
        setHandyHotkeyFeedback({
          type: 'success',
          message: t('settings.hotkeyHandyCaptureSuccess', { shortcut: canonical }),
        });
      } catch (err) {
        setHandyHotkeyFeedback({
          type: 'error',
          message: t('settings.hotkeyHandyCaptureFailed', { error: String(err) }),
        });
      } finally {
        setIsCapturingHandyHotkey(null);
      }
    },
    [t, setFormData]
  );

  const handleApplySettingsPatch = useCallback(
    async (patch: Partial<AppSettings>) => {
      const nextUi = patch.ui
        ? {
            ...formData.ui,
            ...patch.ui,
            ...(patch.ui.onboarding_completed && !patch.ui.last_seen_version
              ? { last_seen_version: VISIGLOT_APP_VERSION }
              : {}),
          }
        : formData.ui;
      const updated: AppSettings = {
        ...formData,
        ...patch,
        speech: patch.speech ? { ...formData.speech, ...patch.speech } : formData.speech,
        ui: nextUi,
      };
      await api.saveSettings(updated);
      prevSettingsUiRef.current = updated.ui;
      setFormData(updated);
      onUpdateSettings(updated);
    },
    [formData, onUpdateSettings, setFormData]
  );

  const handleCloseWhatsNew = useCallback(() => {
    setShowWhatsNewModal(false);
    if (formData.ui?.last_seen_version !== VISIGLOT_APP_VERSION) {
      void handleApplySettingsPatch({
        ui: {
          ...formData.ui,
          last_seen_version: VISIGLOT_APP_VERSION,
        },
      }).catch(() => {});
    }
  }, [formData.ui, handleApplySettingsPatch]);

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
    formatSuccessMessage: (count) => t('plugin.reloadedDynamic', { count }),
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
    formatSuccessMessage: (count) => t('plugin.reloadedOcr', { count }),
  });

  const handleToggleOcrEngine = useCallback(
    (id: string, currentEnabled: boolean) => {
      toggleOcrEngine(id, currentEnabled, api.toggleDynamicOcrEngine, t('plugin.toggleOcrError'));
    },
    [toggleOcrEngine, t]
  );

  const handleToggleTranslatorEngine = useCallback(
    (id: string, currentEnabled: boolean) => {
      toggleTranslatorEngine(id, currentEnabled, api.toggleDynamicTranslator, t('plugin.toggleTranslatorError'));
    },
    [toggleTranslatorEngine, t]
  );

  const subscribeNativePluginUpdates = useCallback((onUpdate: (items: NativePluginInfo[]) => void) => {
    let active = true;
    let unlisten: (() => void) | undefined;
    listen<NativePluginInfo[]>('native-plugins-updated', (event) => {
      if (active && Array.isArray(event.payload)) {
        onUpdate(event.payload);
      }
    })
      .then((un) => {
        if (active) {
          unlisten = un;
        } else {
          un();
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  const {
    plugins: nativePlugins,
    isReloading: isReloadingNative,
    reloadMsg: nativeReloadMsg,
    handleReload: handleReloadNativePlugins,
  } = usePluginReloader({
    load: api.getNativePlugins,
    reload: api.reloadNativePlugins,
    subscribeUpdates: subscribeNativePluginUpdates,
    formatSuccessMessage: (count) => t('plugin.reloadedNative', { count }),
  });

  const handleToggleNativePlugin = useCallback(
    (id: string, nextEnabled: boolean) => {
      const currentDisabled = formData.disabled_plugins || [];
      const updatedDisabled = !nextEnabled
        ? currentDisabled.includes(id)
          ? currentDisabled
          : [...currentDisabled, id]
        : currentDisabled.filter((pId) => pId !== id);

      setFormData((prev) => {
        let next = { ...prev, disabled_plugins: updatedDisabled };
        if (!nextEnabled) {
          if (prev.ocr.active_engine === id) {
            next = { ...next, ocr: { ...next.ocr, active_engine: 'windows_ocr' } };
          }
          if (prev.translation.active_provider === id) {
            next = { ...next, translation: { ...next.translation, active_provider: 'google_free' } };
          }
          if (prev.tts.active_provider === id) {
            next = { ...next, tts: { ...next.tts, active_provider: 'web_speech' } };
          }
          if (prev.speech.active_provider === id) {
            next = { ...next, speech: { ...next.speech, active_provider: 'chrome_speech' } };
          }
        }
        onUpdateSettings(next);
        return next;
      });
    },
    [formData.disabled_plugins, onUpdateSettings, setFormData]
  );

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
        locale: i18n.language,
      }),
    [
      nativeSpeechPlugins,
      formData.disabled_plugins,
      formData.speech.groq_api_key,
      formData.speech.openai_api_key,
      i18n.language,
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
        locale: i18n.language,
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
      i18n.language,
    ]
  );

  const ttsSelectGroups = useMemo(
    () =>
      buildTtsSelectGroups({
        nativePlugins: nativeTtsPlugins,
        disabledPlugins: formData.disabled_plugins,
        openaiApiKey: formData.tts.openai_api_key || formData.llm?.api_key,
        geminiApiKey: formData.tts.gemini_api_key || formData.llm?.api_key,
        hideUnready: false,
        locale: i18n.language,
      } as Parameters<typeof buildTtsSelectGroups>[0]),
    [
      nativeTtsPlugins,
      formData.disabled_plugins,
      formData.tts.openai_api_key,
      formData.tts.gemini_api_key,
      formData.llm?.api_key,
      i18n.language,
    ]
  );

  const llmPresetSelectGroups = useMemo(
    () => buildLlmPresetSelectGroups({ locale: i18n.language }),
    [i18n.language]
  );

  // OCR RegEx & Text Cleaning Filter Tester State
  const [testFilterInput, setTestFilterInput] = useState<string>(
    () => t('settings.ocrFilterSampleInput')
  );
  const [testFilterOutput, setTestFilterOutput] = useState<string>('');

  const runFilterTest = useCallback(
    async (textToTest: string, currentConf?: TextCleanSettings) => {
      try {
        const conf = currentConf || formData.ocr.text_clean;
        const res = await api.cleanText(textToTest, conf);
        setTestFilterOutput(res);
      } catch (err) {
        logger.error('Settings', 'Filter test error', err);
      }
    },
    [formData.ocr.text_clean]
  );

  useEffect(() => {
    const lifecycle = { cancelled: false };
    queueMicrotask(() => {
      if (!lifecycle.cancelled) {
        void runFilterTest(testFilterInput);
      }
    });
    return () => {
      lifecycle.cancelled = true;
    };
  }, [testFilterInput, formData.ocr.text_clean, runFilterTest]);

  // Domain Hook 1: Audio, STT, Edge Speech, TTS & Model Downloads
  const {
    audioDevices,
    isLoadingDevices,
    refreshAudioDevices,
    isTestingMic,
    micVolume,
    handleToggleMicTest,
    isTestingStt,
    sttTestSeconds,
    handleToggleSttTest,
    sttFeedback,
    edgeModelStatus,
    isCheckingEdgeModel,
    isInstallingEdgeModel,
    edgeModelFeedback,
    handleCheckEdgeModel,
    handleInstallEdgeModel,
    isTestingTts,
    ttsTestText,
    setTtsTestText,
    ttsFeedback,
    handleToggleTtsTest,
    systemVoices,
    refreshSystemVoices,
    modelStatuses,
    modelDownloading,
    modelProgresses,
    modelDownloadFeedback,
    handleDownloadModel,
  } = useSettingsAudioTts({
    formData,
    setFormData,
    onUpdateSettings,
    normalizedSpeechProvider,
    t,
  });

  // Domain Hook 2: Unified Plugin Catalog, Readiness Audit & Health Checks
  const {
    allPluginItems,
    getPluginReadiness,
    getMethodIcon,
    testingPluginId,
    pluginTestResults,
    setPluginTestResults,
    isTestingAll,
    testAuditMsg,
    pluginUpdates,
    isCheckingUpdates,
    updatingPluginId,
    handleExportBundle,
    handleTestPluginHealth,
    handleTestAllPlugins,
    handleCheckPluginUpdates,
    handleUpdateSinglePlugin,
  } = useSettingsPluginCatalog({
    formData,
    nativeOcrPlugins,
    nativeTranslatorPlugins,
    nativeSpeechPlugins,
    nativeTtsPlugins,
    dynamicTranslators,
    dynamicOcrEngines,
    modelStatuses,
    updateSetting,
    handleToggleNativePlugin,
    handleToggleTranslatorEngine,
    handleToggleOcrEngine,
    handleReloadPlugins,
    handleReloadOcr,
    t,
  });

  // Grok Web CDP state & handlers
  const [grokWebStatus, setGrokWebStatus] = useState<GrokWebStatus | null>(null);
  const [grokWebLoading, setGrokWebLoading] = useState(false);
  const [grokTestResult, setGrokTestResult] = useState<string | null>(null);
  const [grokTestLoading, setGrokTestLoading] = useState(false);
  const [autoDetectedGrokProfile, setAutoDetectedGrokProfile] = useState<string | null>(null);
  const [grokCopyLoading, setGrokCopyLoading] = useState(false);
  const loadedGrokProfileRef = useRef(false);

  useEffect(() => {
    if ((renderedSettingsTab !== 'translation' && renderedSettingsTab !== 'llm') || loadedGrokProfileRef.current) {
      return;
    }
    loadedGrokProfileRef.current = true;
    let cancelled = false;
    api
      .autoDetectGrokProfile()
      .then((detected) => {
        if (!cancelled && detected) setAutoDetectedGrokProfile(detected);
      })
      .catch(() => {
        loadedGrokProfileRef.current = false;
      });
    return () => {
      cancelled = true;
    };
  }, [renderedSettingsTab]);

  const handleCopyGrokProfile = async () => {
    if (!autoDetectedGrokProfile) return;
    setGrokCopyLoading(true);
    try {
      const targetPath = await api.copyGrokProfileFromSource(autoDetectedGrokProfile);
      updateSetting('translation', 'grok_profile_dir', targetPath);
      soundEffects.playSuccessChime();
      setGrokTestResult(t('tooltips.grokProfileCopiedSuccess', { path: targetPath }));
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      setGrokTestResult(t('settings.grokProfileCopyError', { error: String(err) }));
    } finally {
      setGrokCopyLoading(false);
    }
  };

  const handleUseDetectedGrokProfile = () => {
    if (autoDetectedGrokProfile) {
      updateSetting('translation', 'grok_profile_dir', autoDetectedGrokProfile);
      soundEffects.playSuccessChime();
    }
  };

  const handleLaunchGrokWeb = async () => {
    setGrokWebLoading(true);
    setSettingsErrorBanner(null);
    try {
      const status = await api.launchGrokWeb();
      setGrokWebStatus(status);
    } catch (err: unknown) {
      logger.error('Settings', 'Failed to launch Grok Web', err);
      soundEffects.playErrorTone();
      setGrokTestResult(t('settings.grokLaunchError', { error: String(err) }));
    } finally {
      setGrokWebLoading(false);
    }
  };

  const handleCheckGrokWebStatus = async () => {
    setGrokWebLoading(true);
    setSettingsErrorBanner(null);
    try {
      const status = await api.getGrokWebStatus();
      setGrokWebStatus(status);
    } catch (err: unknown) {
      logger.error('Settings', 'Failed to check Grok Web status', err);
      soundEffects.playErrorTone();
      setGrokTestResult(t('settings.grokStatusError', { error: String(err) }));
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
      setGrokTestResult(t('settings.grokTestError', { error: String(err) }));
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
    setSettingsErrorBanner(null);
    try {
      const res = await api.fetchLlmModels(
        formData.llm?.api_url || 'https://api.openai.com/v1',
        formData.llm?.api_key || ''
      );
      if (res.success && res.models && res.models.length > 0) {
        setAvailableModels(res.models);
      } else if (res.error) {
        soundEffects.playErrorTone();
        setLlmTestResult({
          success: false,
          latency_ms: 0,
          reply: '',
          error: t('settings.llmFetchModelsError', { error: res.error }),
        });
      }
    } catch (err: unknown) {
      logger.error('Settings', 'Failed to fetch LLM models', err);
      soundEffects.playErrorTone();
      setLlmTestResult({
        success: false,
        latency_ms: 0,
        reply: '',
        error: t('settings.llmFetchModelsError', { error: String(err) }),
      });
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
      navigateSettingsView({
        settingsTab: 'plugins',
        pluginSubTab: 'installed',
        selectedPluginKey: target ? target.uniqueKey : null,
        selectedPluginName: target ? target.name : null,
      });
    },
    [allPluginItems, navigateSettingsView]
  );

  const renderActiveEngineCard = ({
    cleanId,
    titleName,
    icon,
    dynamicSchema,
    statusSummary,
    statusActions,
    openCardId,
    children,
    rendererFooter,
    cardFooter,
  }: {
    cleanId: string;
    titleName?: string;
    icon?: React.ReactNode;
    dynamicSchema?: PluginConfigField[];
    statusSummary?: ActiveEngineStatusSummary | null;
    statusActions?: React.ReactNode;
    openCardId?: string | null;
    children?: React.ReactNode;
    rendererFooter?: React.ReactNode;
    cardFooter?: React.ReactNode;
  }) => {
    const {
      descriptor: desc,
      requirement: req,
      statusKey,
    } = resolvePluginModelState({
      pluginId: cleanId,
      formData,
      alreadyNormalized: true,
      dynamicSchema,
    });
    const displayMeta = getPluginDisplayMeta(cleanId, titleName);
    const hasConfig = desc.schema.length > 0 || Boolean(req);
    const handleResetDefaults = () => {
      const reset = resetPluginConfig(cleanId, formData, desc.schema);
      setFormData(reset);
      onUpdateSettings(reset);
      soundEffects.playSuccessChime();
    };

    return (
      <ActiveEngineConfigCard
        title={t('plugin.embeddedConfigTitle', { name: displayMeta.headerTitle })}
        icon={icon}
        onOpenPluginCard={
          openCardId !== null
            ? () => navigateToPluginSettings(openCardId || cleanId)
            : undefined
        }
        onResetDefaults={children === undefined && desc.schema.length > 0 ? handleResetDefaults : undefined}
        statusSummary={statusSummary}
        footer={cardFooter}
      >
        {children !== undefined ? (
          children
        ) : hasConfig ? (
          <PluginConfigRenderer
            pluginId={cleanId}
            descriptor={desc}
            formData={formData}
            flat
            hideResetBar
            onUpdateField={(fieldId, val) => {
              const updated = setPluginFieldValue(cleanId, fieldId, val, formData);
              setFormData(updated);
              onUpdateSettings(updated);
            }}
            modelStatus={req ? modelStatuses[statusKey] : undefined}
            isDownloading={req ? modelDownloading[statusKey] : undefined}
            modelProgress={req ? modelProgresses[statusKey] : undefined}
            downloadFeedback={req ? modelDownloadFeedback[statusKey] : undefined}
            onDownloadModel={handleDownloadModel}
            onResetDefaults={handleResetDefaults}
            onOpenModelsFolder={(engine) => api.openModelsFolder(engine)}
            statusActions={statusActions}
            footer={rendererFooter}
          />
        ) : null}
      </ActiveEngineConfigCard>
    );
  };

  const hasUnsavedChanges = useMemo(
    () => !deepEqualJson(formData, settings),
    [formData, settings]
  );

  const handleSave = async () => {
    setSettingsErrorBanner(null);
    try {
      const sanitizedData: AppSettings = {
        ...formData,
        translation: {
          ...formData.translation,
          active_provider: normalizedTranslationProvider,
          openai_api_url: formData.llm?.api_url || formData.translation.openai_api_url,
          openai_api_key: formData.llm?.api_key || formData.translation.openai_api_key,
          openai_model:
            formData.llm?.translation_model || formData.llm?.model || formData.translation.openai_model,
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
      logger.error('Settings', 'Failed to save settings', e);
      soundEffects.playErrorTone();
      setSettingsErrorBanner(t('settings.saveError', { error: String(e) }));
    }
  };

  const handleReset = () => {
    setSettingsErrorBanner(null);
    setFormData(hydrateAppSettingsForm(settings));
    const parsed = parseFloat(settings.ui?.scaling || '100%');
    document.documentElement.style.zoom =
      !isNaN(parsed) && parsed >= 50 && parsed <= 250 ? `${parsed / 100}` : '1';
    if (settings.ui) {
      applyThemeToDom(settings.ui);
      prevSettingsUiRef.current = settings.ui;
    }
  };

  const handleExportProfile = useCallback(
    (options: BackupExportOptions): BackupFeedbackState => {
      try {
        const gameProfiles = options.includeGameProfiles ? loadGameProfiles() : undefined;
        const tmEntries = options.includeTranslationMemory
          ? translationMemory.exportEntries()
          : undefined;
        const historyItems = options.includeHistory && history ? history : undefined;

        const result = serializeSettingsBackup(formData, {
          includeSecrets: options.includeSecrets,
          languagePresets,
          gameProfiles,
          translationMemory: tmEntries,
          history: historyItems,
        });
        const dateTag = new Date().toISOString().slice(0, 10);
        const suffix = options.includeSecrets ? 'with-secrets' : 'safe';
        downloadTextFile(
          result.json,
          `visiglot-backup-${dateTag}-${suffix}.json`,
          'application/json'
        );
        soundEffects.playSuccessChime();
        logger.info(
          'Settings',
          `Exported v2 profile backup (redactedSecrets=${result.redactedSecrets}, profiles=${gameProfiles?.length ?? 0}, tm=${tmEntries?.length ?? 0}, history=${historyItems?.length ?? 0})`
        );
        return {
          type: 'success',
          message: options.includeSecrets
            ? t('settings.backupExportSuccessWithSecrets')
            : t('settings.backupExportSuccessRedacted', { count: result.redactedCount }),
        };
      } catch (err) {
        soundEffects.playErrorTone();
        logger.error('Settings', 'Failed to export profile backup', err);
        return {
          type: 'error',
          message: t('settings.backupExportError', { error: String(err) }),
        };
      }
    },
    [formData, history, languagePresets, t]
  );

  const handleImportProfileJson = useCallback(
    async (rawJson: string): Promise<BackupFeedbackState> => {
      try {
        const parsed = parseAndMergeSettingsBackup(rawJson, formData, {
          preserveExistingSecrets: true,
        });

        await api.saveSettings(parsed.settings);
        setFormData(parsed.settings);
        onUpdateSettings(parsed.settings);

        if (parsed.settings.ui) {
          applyThemeToDom(parsed.settings.ui);
          prevSettingsUiRef.current = parsed.settings.ui;
          const zoomVal = parseFloat(parsed.settings.ui.scaling || '100%');
          document.documentElement.style.zoom =
            !isNaN(zoomVal) && zoomVal >= 50 && zoomVal <= 250 ? `${zoomVal / 100}` : '1';
        }

        if (parsed.languagePresets && parsed.languagePresets.length > 0) {
          saveLanguagePresets(parsed.languagePresets);
          setLanguagePresets(parsed.languagePresets);
        }

        let importedProfilesCount = 0;
        if (parsed.gameProfiles && parsed.gameProfiles.length > 0) {
          let mergedProfiles = loadGameProfiles();
          for (const prof of parsed.gameProfiles) {
            mergedProfiles = upsertGameProfile(mergedProfiles, prof);
          }
          saveGameProfiles(mergedProfiles);
          importedProfilesCount = parsed.gameProfiles.length;
        }

        let importedTmCount = 0;
        if (parsed.translationMemory && parsed.translationMemory.length > 0) {
          importedTmCount = translationMemory.importEntries(parsed.translationMemory);
        }

        let importedHistoryCount = 0;
        if (parsed.history && parsed.history.length > 0 && onImportHistoryItems) {
          onImportHistoryItems(parsed.history);
          importedHistoryCount = parsed.history.length;
        }

        soundEffects.playSuccessChime();
        logger.info(
          'Settings',
          `Imported profile backup v${parsed.schemaVersion} (sections=${parsed.importedSections.join(',')}, profiles=${importedProfilesCount}, tm=${importedTmCount}, history=${importedHistoryCount}, preservedSecrets=${parsed.preservedSecretsCount})`
        );
        return {
          type: 'success',
          message:
            importedProfilesCount > 0 || importedTmCount > 0 || importedHistoryCount > 0
              ? t('settings.backupImportSuccessV2', {
                  sections: parsed.importedSections.length,
                  profiles: importedProfilesCount,
                  tm: importedTmCount,
                  history: importedHistoryCount,
                  secrets: parsed.preservedSecretsCount,
                })
              : t('settings.backupImportSuccess', {
                  sections: parsed.importedSections.length,
                  presets: parsed.languagePresets?.length ?? 0,
                  secrets: parsed.preservedSecretsCount,
                }),
        };
      } catch (err) {
        soundEffects.playErrorTone();
        const code = err instanceof Error ? err.message : String(err);
        logger.error('Settings', 'Failed to import profile backup', err);
        if (code === 'INVALID_JSON') {
          return { type: 'error', message: t('settings.backupImportErrorInvalidJson') };
        }
        if (
          code === 'INVALID_BACKUP_FORMAT' ||
          code === 'UNRECOGNIZED_BACKUP_PAYLOAD' ||
          code === 'EMPTY_BACKUP_PAYLOAD'
        ) {
          return { type: 'error', message: t('settings.backupImportErrorInvalidFormat') };
        }
        return {
          type: 'error',
          message: t('settings.backupImportErrorGeneric', { error: code }),
        };
      }
    },
    [formData, onImportHistoryItems, onUpdateSettings, t, setFormData]
  );

  useEffect(() => {
    return () => {
      const parsed = parseFloat(settings.ui?.scaling || '100%');
      document.documentElement.style.zoom =
        !isNaN(parsed) && parsed >= 50 && parsed <= 250 ? `${parsed / 100}` : '1';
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

  const navGroups = useMemo<SettingsNavGroup<SettingsTabId>[]>(
    () => [
      {
        group: t('settings.groupApp', { defaultValue: 'Application' }),
        items: [
          {
            id: 'general' as const,
            label: t('nav.settingsTabs.general', { defaultValue: 'General' }),
            icon: Settings,
            badge: null,
            keywords: ['general', 'language', 'start', 'autostart', 'tray', 'backup', 'export', 'import'],
          },
          {
            id: 'appearance' as const,
            label: t('nav.settingsTabs.appearance', { defaultValue: 'Appearance' }),
            icon: Sun,
            badge: null,
            keywords: ['appearance', 'theme', 'color', 'accent', 'font', 'dark', 'light'],
          },
          {
            id: 'hotkeys' as const,
            label: t('nav.settingsTabs.hotkeys', { defaultValue: 'Keyboard shortcuts' }),
            icon: Keyboard,
            badge: 'Windows',
            keywords: ['hotkeys', 'shortcuts', 'keys', 'global', 'hook'],
          },
        ],
      },
      {
        group: t('settings.groupWorkflow', { defaultValue: 'Features & Workflow' }),
        items: [
          {
            id: 'ocr' as const,
            label: t('nav.settingsTabs.ocr', { defaultValue: 'OCR Recognition' }),
            icon: Camera,
            badge: enabledOcrCount > 0 ? enabledOcrCount : null,
            keywords: ['ocr', 'text', 'recognition', 'tesseract', 'baidu', 'google', 'capture2text', 'regex', 'test'],
          },
          {
            id: 'translation' as const,
            label: t('nav.settingsTabs.translation', { defaultValue: 'Translation' }),
            icon: Languages,
            badge: dynamicTranslators.length > 0 ? `+${dynamicTranslators.length}` : null,
            keywords: ['translate', 'translation', 'deepl', 'google', 'clipboard', 'language', 'presets', 'glossary'],
          },
          {
            id: 'speech' as const,
            label: t('nav.settingsTabs.speech', { defaultValue: 'Speech (STT)' }),
            icon: Mic,
            badge: speechBadge,
            keywords: ['speech', 'stt', 'transcription', 'microphone', 'whisper', 'groq', 'audio', 'edge'],
          },
          {
            id: 'tts' as const,
            label: t('nav.settingsTabs.tts', { defaultValue: 'Speech Synthesis (TTS)' }),
            icon: Volume2,
            badge: ttsBadge,
            keywords: ['tts', 'synthesis', 'voice', 'audio', 'sound', 'piper', 'pocket', 'web speech', 'openai'],
          },
          {
            id: 'subtitles' as const,
            label: t('nav.settingsTabs.subtitles', { defaultValue: 'Subtitles' }),
            icon: Subtitles,
            badge: null,
            keywords: ['subtitles', 'srt', 'ass', 'chunking', 'prompt', 'dual'],
          },
        ],
      },
      {
        group: t('settings.groupAiAndModels', { defaultValue: 'AI Models, Hardware & Plugins' }),
        items: [
          {
            id: 'llm' as const,
            label: t('nav.settingsTabs.llm', { defaultValue: 'LLM & AI Models' }),
            icon: Bot,
            badge: (formData.llm?.provider_preset || 'AI').toUpperCase(),
            keywords: ['llm', 'ai', 'openai', 'ollama', 'groq', 'vision', 'audio', 'tts', 'lm studio', 'prompt'],
          },
          {
            id: 'models' as const,
            label: t('nav.settingsTabs.models', { defaultValue: 'Model Center' }),
            icon: HardDrive,
            badge: null,
            keywords: ['models', 'model center', 'vram', 'cuda', 'ffmpeg', 'transcribe.cpp', 'audiocpp', 'drama3', 'whisper', 'qwen', 'cache'],
          },
          {
            id: 'plugins' as const,
            label: t('nav.settingsTabs.plugins', { defaultValue: 'Plugins & Extensions' }),
            icon: Cpu,
            badge:
              nativeTranslatorPlugins.length +
                nativeOcrPlugins.length +
                nativeSpeechPlugins.length +
                nativeTtsPlugins.length || null,
            keywords: ['plugins', 'dll', 'extensions', 'scripts', 'quickjs', 'marketplace'],
          },
        ],
      },
      {
        group: t('settings.groupSystem', { defaultValue: 'System' }),
        items: [
          {
            id: 'diagnostics' as const,
            label: t('nav.settingsTabs.diagnostics', { defaultValue: 'Diagnostics & Logs' }),
            icon: Activity,
            badge: null,
            keywords: ['logs', 'diagnostics', 'errors', 'reset'],
          },
          {
            id: 'about' as const,
            label: t('nav.settingsTabs.about', { defaultValue: 'About' }),
            icon: Info,
            badge: null,
            keywords: ['about', 'version', 'license', 'github', 'shared-ui', 'author'],
          },
        ],
      },
    ],
    [
      t,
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

  const uiScale = Math.max(1, (formData.ui.ui_font_size ?? 14) / 14);

  const tabFallback = (
    <div className="py-12 flex items-center justify-center text-xs text-[var(--fg-dim)]">
      {t('common.loading')}
    </div>
  );

  return (
    <>
      <div className="relative flex-1 h-full min-h-0 flex flex-col overflow-hidden">
        {isSettingsTabPending && <div className="tab-transition-indicator" aria-hidden="true" />}
        <SettingsLayout<SettingsTabId>
        title={t('settings.pageTitle', { defaultValue: 'Settings' })}
        navGroups={navGroups}
        activeTab={activeTab}
        onSelectTab={(tabId) =>
          navigateSettingsView({
            settingsTab: tabId,
            pluginSubTab: 'installed',
            selectedPluginKey: null,
            selectedPluginName: null,
          })
        }
        onPrefetchTab={prefetchSettingsTab}
        hasUnsavedChanges={hasUnsavedChanges}
        savedSuccess={savedSuccess}
        onSave={handleSave}
        onReset={handleReset}
        saveLabel={t('settings.saveSettings')}
        uiScale={uiScale}
        storageKey="visiglot_settings_sidebar_width"
        contentHeaderSlot={
          <div className="mb-3 -mx-3">
            <SettingsQuickSearch
              onSelectTab={(tabId, subTab) => {
                if (subTab) {
                  setTabSubTabs((prev) => ({ ...prev, [tabId]: subTab }));
                }
                navigateSettingsView({
                  settingsTab: tabId,
                  pluginSubTab: 'installed',
                  selectedPluginKey: null,
                  selectedPluginName: null,
                });
              }}
            />
          </div>
        }
      >

        {settingsErrorBanner && (
          <div className="mb-4 px-3.5 py-2.5 rounded-lg border border-red-500/35 bg-red-500/10 text-red-400 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle size={14} className="shrink-0" />
              <span className="truncate">{settingsErrorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setSettingsErrorBanner(null)}
              aria-label={t('common.close')}
              className="p-0.5 rounded hover:bg-red-500/20 cursor-pointer shrink-0"
            >
              <X size={13} />
            </button>
          </div>
        )}

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('general')}
          active={renderedSettingsTab === 'general'}
          fallback={tabFallback}
        >
          <GeneralSettingsTab
            selectedLang={selectedLang}
            onLanguageChange={handleLanguageChange}
            uiSettings={formData.ui}
            onUpdateUiSetting={(field, val) => updateSetting('ui', field, val)}
            onOpenModelCenter={() => navigateSettingsView({ settingsTab: 'models' })}
            onExportProfile={handleExportProfile}
            onImportProfileJson={handleImportProfileJson}
          />
        </KeepAliveTabPanel>

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('appearance')}
          active={renderedSettingsTab === 'appearance'}
          useSuspense={false}
        >
            <AppearanceSettingsSection
              ui={formData.ui}
              onChange={handleAppearanceUiChange}
              systemFontFamilies={systemFontFamilies}
              defaultPresetId="coral"
              extraAdvancedCards={
                <div className="chatgpt-card">
                  <div className="chatgpt-setting-row">
                    <div>
                      <div className="text-sm font-medium text-[var(--fg-heading)]">
                        {t('settings.audioCuesTitle')}
                      </div>
                      <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                        {t('settings.audioCuesDesc')}
                      </div>
                    </div>
                    <Switch
                      checked={formData.ui.sound_cues_enabled ?? true}
                      ariaLabel={t('settings.audioCuesTitle')}
                      onChange={(checked) => updateSetting('ui', 'sound_cues_enabled', checked)}
                    />
                  </div>

                  {(formData.ui.sound_cues_enabled ?? true) && (
                    <div className="px-4 py-2.5 flex items-center gap-2 flex-wrap border-t border-[var(--border)]/35 bg-[var(--control-bg)]/20">
                      <span className="text-[11px] text-[var(--fg-dim)] mr-1">
                        {t('settings.audioCuesTestLabel')}
                      </span>
                      <button
                        type="button"
                        onClick={() => soundEffects.playShutterSound()}
                        className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <Camera size={13} className="shrink-0" />
                        <span>{t('settings.audioCueShutter')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => soundEffects.playSuccessChime()}
                        className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <Bell size={13} className="shrink-0" />
                        <span>{t('settings.audioCueSuccess')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => soundEffects.playRecordStart()}
                        className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <Mic size={13} className="shrink-0" />
                        <span>{t('settings.audioCueDictationStart')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => soundEffects.playRecordStop()}
                        className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <Square size={13} className="shrink-0" />
                        <span>{t('settings.audioCueDictationStop')}</span>
                      </button>
                    </div>
                  )}
                </div>
              }
            />
        </KeepAliveTabPanel>

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('hotkeys')}
          active={renderedSettingsTab === 'hotkeys'}
          useSuspense={false}
        >
            <HotkeysSettingsSection
              subtitle={t('settings.hotkeysSubtitle')}
              sectionTitle={t('settings.hotkeysSectionTitle')}
              bindings={[
                {
                  id: 'global_hotkey',
                  label: t('settings.hotkeyOcrLabel'),
                  description: t('settings.hotkeyOcrDesc'),
                  tooltipText: t('tooltips.hotkeyOcr'),
                  value: formData.ui.global_hotkey || 'Control+Alt+Q',
                  defaultValue: 'Control+Alt+Q',
                  onChange: (val) => updateSetting('ui', 'global_hotkey', val),
                },
                {
                  id: 'selection_hotkey',
                  label: t('settings.hotkeySelectionLabel'),
                  description: t('settings.hotkeySelectionDesc'),
                  tooltipText: t('tooltips.hotkeySelection'),
                  value: formData.ui.selection_hotkey || 'Control+Alt+T',
                  defaultValue: 'Control+Alt+T',
                  onChange: (val) => updateSetting('ui', 'selection_hotkey', val),
                },
                {
                  id: 'replace_hotkey',
                  label: t('settings.hotkeyReplaceLabel'),
                  description: t('settings.hotkeyReplaceDesc'),
                  tooltipText: t('tooltips.hotkeyReplace'),
                  value: formData.ui.replace_hotkey || 'Control+Alt+R',
                  defaultValue: 'Control+Alt+R',
                  onChange: (val) => updateSetting('ui', 'replace_hotkey', val),
                },
                {
                  id: 'dictation_hotkey',
                  label: t('settings.hotkeyDictationLabel'),
                  description: t('settings.hotkeyDictationDesc'),
                  tooltipText: t('tooltips.hotkeyDictation'),
                  value: formData.ui.dictation_hotkey || 'Control+Alt+D',
                  defaultValue: 'Control+Alt+D',
                  onChange: (val) => updateSetting('ui', 'dictation_hotkey', val),
                },
                {
                  id: 'dictation_post_process_hotkey',
                  label: t('settings.hotkeyDictationLlmLabel'),
                  description: t('settings.hotkeyDictationLlmDesc'),
                  tooltipText: t('settings.hotkeyDictationLlmDesc'),
                  value: formData.ui.dictation_post_process_hotkey || '',
                  defaultValue: '',
                  onChange: (val) => updateSetting('ui', 'dictation_post_process_hotkey', val),
                },
                {
                  id: 'repaste_last_hotkey',
                  label: t('settings.hotkeyRepasteLabel'),
                  description: t('settings.hotkeyRepasteDesc'),
                  tooltipText: t('tooltips.hotkeyRepaste'),
                  value: formData.ui.repaste_last_hotkey || '',
                  defaultValue: '',
                  onChange: (val) => updateSetting('ui', 'repaste_last_hotkey', val),
                },
              ]}
              onResetAll={() => {
                updateSection('ui', {
                  global_hotkey: 'Control+Alt+Q',
                  selection_hotkey: 'Control+Alt+T',
                  replace_hotkey: 'Control+Alt+R',
                  dictation_hotkey: 'Control+Alt+D',
                  dictation_post_process_hotkey: '',
                  repaste_last_hotkey: '',
                });
              }}
            />
            <div className="mt-4">
              <SettingSection title={t('settings.hotkeyHandyCaptureTitle')}>
                <SettingRow
                  label={t('settings.hotkeyDictationLabel')}
                  description={t('settings.hotkeyHandyCaptureDesc')}
                  control={
                    <div className="flex flex-col items-end gap-1.5">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          data-testid="capture-handy-hotkey-btn"
                          disabled={isCapturingHandyHotkey !== null}
                          onClick={() => void handleCaptureHandyHotkey('primary')}
                          className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <Keyboard size={13} className="text-[var(--accent)]" />
                          <span>
                            {isCapturingHandyHotkey === 'primary'
                              ? t('settings.hotkeyHandyCaptureListening')
                              : t('settings.hotkeyHandyCaptureBtn')}
                          </span>
                        </button>
                        <button
                          type="button"
                          data-testid="capture-handy-llm-hotkey-btn"
                          disabled={isCapturingHandyHotkey !== null}
                          onClick={() => void handleCaptureHandyHotkey('post_process')}
                          className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <Sparkles size={13} className="text-[var(--accent)]" />
                          <span>
                            {isCapturingHandyHotkey === 'post_process'
                              ? t('settings.hotkeyHandyCaptureListening')
                              : t('settings.hotkeyHandyCaptureLlmBtn')}
                          </span>
                        </button>
                      </div>
                      {handyHotkeyFeedback && (
                        <span
                          className="text-[11px]"
                          style={{
                            color:
                              handyHotkeyFeedback.type === 'error'
                                ? 'var(--c-errored)'
                                : handyHotkeyFeedback.type === 'success'
                                  ? 'var(--c-working)'
                                  : 'var(--fg-dim)',
                          }}
                        >
                          {handyHotkeyFeedback.message}
                        </span>
                      )}
                    </div>
                  }
                />
              </SettingSection>
            </div>
        </KeepAliveTabPanel>

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('ocr')}
          active={renderedSettingsTab === 'ocr'}
          fallback={tabFallback}
        >
          <OcrSettingsTab
            formData={formData}
            ocrSelectGroups={ocrSelectGroups}
            dynamicOcrEngines={dynamicOcrEngines}
            modelStatuses={modelStatuses}
            modelDownloading={modelDownloading}
            testFilterInput={testFilterInput}
            testFilterOutput={testFilterOutput}
            onTestFilterInputChange={setTestFilterInput}
            updateSetting={updateSetting}
            renderActiveEngineCard={renderActiveEngineCard}
            onNavigateToPluginSettings={navigateToPluginSettings}
            onDownloadModel={handleDownloadModel}
            activeSubTab={tabSubTabs.ocr as 'engine' | 'behavior' | undefined}
            onSubTabChange={(sub) => setTabSubTabs((prev) => ({ ...prev, ocr: sub }))}
          />
        </KeepAliveTabPanel>

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('translation')}
          active={renderedSettingsTab === 'translation'}
          fallback={tabFallback}
        >
          <TranslationSettingsTab
            formData={formData}
            dynamicTranslators={dynamicTranslators}
            nativeTranslatorPlugins={nativeTranslatorPlugins}
            languagePresets={languagePresets}
            normalizedTranslationProvider={normalizedTranslationProvider}
            modelStatuses={modelStatuses}
            modelDownloading={modelDownloading}
            updateSetting={updateSetting}
            updateSection={updateSection}
            onOpenLanguagePresets={() => setShowLanguagePresetsModal(true)}
            renderActiveEngineCard={renderActiveEngineCard}
            onNavigateToLlm={() => navigateSettingsView({ settingsTab: 'llm' })}
            onNavigateToPluginSettings={navigateToPluginSettings}
            onNavigateToInstalledPlugins={() =>
              navigateSettingsView({
                settingsTab: 'plugins',
                pluginSubTab: 'installed',
                selectedPluginKey: null,
                selectedPluginName: null,
              })
            }
            onDownloadModel={handleDownloadModel}
            activeSubTab={tabSubTabs.translation as 'engine' | 'behavior' | undefined}
            onSubTabChange={(sub) => setTabSubTabs((prev) => ({ ...prev, translation: sub }))}
          />
        </KeepAliveTabPanel>

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('llm')}
          active={renderedSettingsTab === 'llm'}
          fallback={tabFallback}
        >
          <LlmSettingsTab
            formData={formData}
            llmPresetSelectGroups={llmPresetSelectGroups}
            fetchingModels={fetchingModels}
            llmTesting={llmTesting}
            llmTestResult={llmTestResult}
            availableModels={availableModels}
            grokWebStatus={grokWebStatus}
            grokWebLoading={grokWebLoading}
            grokTestLoading={grokTestLoading}
            grokTestResult={grokTestResult}
            autoDetectedGrokProfile={autoDetectedGrokProfile}
            grokCopyLoading={grokCopyLoading}
            updateSetting={updateSetting}
            updateSection={updateSection}
            onSwitchLlmProvider={handleSwitchLlmProvider}
            onResetLlmProvider={handleResetLlmProvider}
            onFetchLlmModels={handleFetchLlmModels}
            onTestLlmConnection={handleTestLlmConnection}
            onLaunchGrokWeb={handleLaunchGrokWeb}
            onCheckGrokWebStatus={handleCheckGrokWebStatus}
            onTestGrokWeb={handleTestGrokWeb}
            onUseDetectedGrokProfile={handleUseDetectedGrokProfile}
            onCopyGrokProfile={handleCopyGrokProfile}
            activeSubTab={tabSubTabs.llm as 'provider' | 'roles' | undefined}
            onSubTabChange={(sub) => setTabSubTabs((prev) => ({ ...prev, llm: sub }))}
          />
        </KeepAliveTabPanel>

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('speech')}
          active={renderedSettingsTab === 'speech'}
          fallback={tabFallback}
        >
          <SpeechSettingsTab
            formData={formData}
            speechSelectGroups={speechSelectGroups}
            audioDevices={audioDevices}
            isLoadingDevices={isLoadingDevices}
            onRefreshAudioDevices={refreshAudioDevices}
            edgeModelStatus={edgeModelStatus}
            isCheckingEdgeModel={isCheckingEdgeModel}
            isInstallingEdgeModel={isInstallingEdgeModel}
            edgeModelFeedback={edgeModelFeedback}
            onCheckEdgeModel={() => handleCheckEdgeModel()}
            onInstallEdgeModel={() => handleInstallEdgeModel()}
            isTestingMic={isTestingMic}
            micVolume={micVolume}
            onToggleMicTest={handleToggleMicTest}
            isTestingStt={isTestingStt}
            sttTestSeconds={sttTestSeconds}
            onToggleSttTest={handleToggleSttTest}
            sttFeedback={sttFeedback}
            updateSetting={updateSetting}
            renderActiveEngineCard={renderActiveEngineCard}
            onNavigateToPluginSettings={navigateToPluginSettings}
            onOpenModelCenter={() => navigateSettingsView({ settingsTab: 'models' })}
            activeSubTab={tabSubTabs.speech as 'engine' | 'behavior' | 'runtime' | undefined}
            onSubTabChange={(sub) => setTabSubTabs((prev) => ({ ...prev, speech: sub }))}
          />
        </KeepAliveTabPanel>

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('tts')}
          active={renderedSettingsTab === 'tts'}
          fallback={tabFallback}
        >
          <TtsSettingsTab
            formData={formData}
            ttsSelectGroups={ttsSelectGroups}
            systemVoices={systemVoices}
            onRefreshSystemVoices={refreshSystemVoices}
            allPluginItems={allPluginItems}
            modelStatuses={modelStatuses}
            ttsTestText={ttsTestText}
            onTtsTestTextChange={setTtsTestText}
            isTestingTts={isTestingTts}
            onToggleTtsTest={handleToggleTtsTest}
            ttsFeedback={ttsFeedback}
            updateSetting={updateSetting}
            renderActiveEngineCard={renderActiveEngineCard}
            onNavigateToPluginSettings={navigateToPluginSettings}
            onOpenModelCenter={() => navigateSettingsView({ settingsTab: 'models' })}
            onUpdateTtsSection={(patch) => updateSection('tts', patch)}
            activeSubTab={tabSubTabs.tts as 'engine' | 'voice' | 'runtime' | undefined}
            onSubTabChange={(sub) => setTabSubTabs((prev) => ({ ...prev, tts: sub }))}
          />
        </KeepAliveTabPanel>

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('models')}
          active={renderedSettingsTab === 'models'}
          fallback={tabFallback}
        >
          <ModelCenterTab
            globalModelsDir={formData.global_models_dir || ''}
            extraModelsDirs={formData.extra_models_dirs || []}
            huggingfaceCacheDir={formData.huggingface_cache_dir || ''}
            onUpdateStoragePaths={async (patch) => {
              const next = { ...formData, ...patch };
              setFormData(next);
              onUpdateSettings(next);
              await api.saveSettings(next).catch((err) => {
                logger.error('Settings', 'Failed to persist model storage paths', err);
              });
            }}
          />
        </KeepAliveTabPanel>

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('subtitles')}
          active={renderedSettingsTab === 'subtitles'}
          fallback={tabFallback}
        >
          <SubtitlesSettingsTab
            subtitles={formData.subtitles}
            translation={formData.translation}
            dynamicTranslators={dynamicTranslators}
            onUpdateSubtitleSetting={(key, value) => updateSetting('subtitles', key, value)}
          />
        </KeepAliveTabPanel>

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('plugins')}
          active={renderedSettingsTab === 'plugins'}
          fallback={tabFallback}
        >
          <PluginsSettingsTab
            formData={formData}
            onUpdateSettingsImmediate={(updated) => {
              setFormData(updated);
              onUpdateSettings(updated);
            }}
            onUpdateSettingsPersist={(updated) => {
              setFormData(updated);
              onUpdateSettings(updated);
              api.saveSettings(updated).catch((err) => logger.error('Settings', 'Failed to persist settings', err));
            }}
            pluginSubTab={pluginSubTab}
            allPluginItems={allPluginItems}
            activePluginDetail={activePluginDetail}
            pluginUpdates={pluginUpdates}
            isCheckingUpdates={isCheckingUpdates}
            updatingPluginId={updatingPluginId}
            testingPluginId={testingPluginId}
            pluginTestResults={pluginTestResults}
            onClearPluginTestResult={(pluginId) => {
              setPluginTestResults((prev) => {
                const next = { ...prev };
                delete next[pluginId];
                return next;
              });
            }}
            isTestingAll={isTestingAll}
            isReloadingNative={isReloadingNative}
            isReloadingPlugins={isReloadingPlugins}
            isReloadingOcr={isReloadingOcr}
            alertMessage={testAuditMsg || nativeReloadMsg || pluginReloadMsg || ocrReloadMsg}
            modelStatuses={modelStatuses}
            modelDownloading={modelDownloading}
            modelProgresses={modelProgresses}
            modelDownloadFeedback={modelDownloadFeedback}
            getPluginReadiness={getPluginReadiness}
            getMethodIcon={getMethodIcon}
            onNavigateSettingsView={navigateSettingsView}
            onReloadNativePlugins={handleReloadNativePlugins}
            onReloadPlugins={handleReloadPlugins}
            onReloadOcr={handleReloadOcr}
            onCheckPluginUpdates={handleCheckPluginUpdates}
            onUpdateSinglePlugin={handleUpdateSinglePlugin}
            onTestPluginHealth={handleTestPluginHealth}
            onTestAllPlugins={handleTestAllPlugins}
            onExportBundle={handleExportBundle}
            onDownloadModel={handleDownloadModel}
            onOpenPluginLogs={(pluginId) => {
              setPluginLogsFilter(pluginId);
              setIsPluginLogViewerOpen(true);
            }}
            onOpenScaffoldModal={() => setShowScaffoldModal(true)}
          />
        </KeepAliveTabPanel>

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('diagnostics')}
          active={renderedSettingsTab === 'diagnostics'}
          useSuspense={false}
        >
          <DiagnosticsSettingsSection
            onOpenLogViewer={onOpenLogViewer}
            onOpenLogsFolder={() => api.openLogsFolder()}
            onLoadDiagnostics={() => api.getSystemDiagnostics()}
            onResetToDefaults={handleReset}
            logsTooltipText={t('tooltips.logsDiagnostics')}
            appName="Visiglot Desktop"
            environmentLabel="Visiglot Desktop (Tauri 2 + Rust)"
          />
        </KeepAliveTabPanel>

        <KeepAliveTabPanel
          mounted={visitedSettingsTabs.has('about')}
          active={renderedSettingsTab === 'about'}
          useSuspense={false}
        >
          <AboutSettingsSection
            appName="Visiglot"
            appVersion={VISIGLOT_APP_VERSION}
            logo={<AppLogo className="w-8 h-8" />}
            subtitle={t('settings.aboutSubtitle')}
            description={t('settings.aboutDescription')}
            author="Azornes"
            license="MIT"
            enableResourceVersionCheck={true}
            links={[
              {
                label: t('settings.aboutRepoLabel'),
                description: t('settings.aboutRepoDesc'),
                href: 'https://github.com/Azornes/visiglot',
                version: VISIGLOT_APP_VERSION,
                license: 'MIT',
                isPrimaryApp: true,
                versionCheck: {
                  rawManifestUrls: [
                    'https://raw.githubusercontent.com/Azornes/visiglot/master/src-tauri/tauri.conf.json',
                  ],
                  releaseUrl: 'https://github.com/Azornes/visiglot/releases',
                },
              },
              {
                label: t('settings.aboutSharedUiLabel'),
                description: t('settings.aboutSharedUiDesc'),
                href: SHARED_UI_METADATA.repositoryUrl,
                version: SHARED_UI_METADATA.version,
                license: SHARED_UI_METADATA.license,
                versionCheck: {
                  rawManifestUrls: [
                    'https://raw.githubusercontent.com/Azornes/shared-ui/main/package.json',
                  ],
                  releaseUrl: `${SHARED_UI_METADATA.repositoryUrl}/tags`,
                },
              },
              {
                label: t('settings.aboutIssuesLabel'),
                description: t('settings.aboutIssuesDesc'),
                href: 'https://github.com/Azornes/visiglot/issues',
              },
            ]}
          />
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="about-setup-wizard-btn"
              onClick={() => setShowOnboardingModal(true)}
              className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer"
            >
              <Sparkles size={14} className="text-[var(--accent)]" />
              <span>{t('settings.aboutSetupWizardBtn')}</span>
            </button>
            <button
              type="button"
              data-testid="about-whats-new-btn"
              onClick={() => setShowWhatsNewModal(true)}
              className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer"
            >
              <Info size={14} className="text-[var(--accent)]" />
              <span>{t('settings.aboutWhatsNewBtn')}</span>
            </button>
            <button
              type="button"
              data-testid="about-check-update-btn"
              disabled={updateCheckState.busy || updateCheckState.installing}
              onClick={() => {
                void handleCheckAppUpdate();
              }}
              className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                size={14}
                className={`text-[var(--accent)] ${updateCheckState.busy ? 'animate-spin' : ''}`}
              />
              <span>
                {updateCheckState.busy
                  ? t('settings.aboutCheckingUpdate')
                  : t('settings.aboutCheckUpdateBtn')}
              </span>
            </button>
            {updateCheckState.info?.status === 'available' && (
              <button
                type="button"
                data-testid="about-install-update-btn"
                disabled={updateCheckState.installing}
                onClick={() => {
                  void handleInstallAppUpdate();
                }}
                className="btn-primary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer disabled:opacity-60"
              >
                <Download size={14} />
                <span>
                  {t('settings.aboutInstallUpdateBtn', {
                    version: updateCheckState.info.latest_version ?? '',
                  })}
                </span>
              </button>
            )}
          </div>
          {(updateCheckState.info || updateCheckState.error) && (
            <div
              data-testid="about-update-status"
              className={`mt-2 text-xs ${
                updateCheckState.error
                  ? 'text-[var(--c-errored)]'
                  : updateCheckState.info?.status === 'available'
                    ? 'text-[var(--c-working)]'
                    : 'text-[var(--fg-dim)]'
              }`}
            >
              {updateCheckState.error
                ? t('settings.aboutUpdateError', { error: updateCheckState.error })
                : updateCheckState.info?.status === 'available'
                  ? t('settings.aboutUpdateAvailable', {
                      version: updateCheckState.info.latest_version ?? '',
                    })
                  : updateCheckState.info?.status === 'up_to_date'
                    ? t('settings.aboutUpdateUpToDate', {
                        version: updateCheckState.info.current_version,
                      })
                    : t('settings.aboutUpdateUnconfigured')}
            </div>
          )}
        </KeepAliveTabPanel>
      </SettingsLayout>
      </div>

      {showLanguagePresetsModal && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {showScaffoldModal && (
        <Suspense fallback={null}>
          <ScaffoldPluginModal
            isOpen={showScaffoldModal}
            onClose={() => setShowScaffoldModal(false)}
            onSuccess={() => {
              handleReloadPlugins();
              handleReloadOcr();
            }}
          />
        </Suspense>
      )}

      {isPluginLogViewerOpen && (
        <LogViewerModal
          isOpen={isPluginLogViewerOpen}
          onClose={() => setIsPluginLogViewerOpen(false)}
          initialSearchQuery={pluginLogsFilter}
          exportFilePrefix="visiglot"
          onLoadDiagnostics={() => api.getSystemDiagnostics()}
          onLoadBackendLogs={() => api.getRecentBackendLogs(500)}
          onOpenLogsFolder={async () => {
            await api.openLogsFolder();
          }}
        />
      )}

      {showOnboardingModal && (
        <Suspense fallback={null}>
          <OnboardingModal
            isOpen={showOnboardingModal}
            settings={formData}
            onSavePatch={handleApplySettingsPatch}
            onClose={() => setShowOnboardingModal(false)}
          />
        </Suspense>
      )}

      {showWhatsNewModal && (
        <Suspense fallback={null}>
          <WhatsNewModal
            isOpen={showWhatsNewModal}
            appVersion={VISIGLOT_APP_VERSION}
            onClose={handleCloseWhatsNew}
          />
        </Suspense>
      )}
    </>
  );
});
