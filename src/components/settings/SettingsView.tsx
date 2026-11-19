import { useCallback, useEffect, useState, useRef, useMemo } from 'react';
import {
  Camera,
  Languages,
  Subtitles,
  Sparkles,
  Bot,
  KeyRound,
  Mic,
  Activity,
  Volume2,
  Cpu,
  Keyboard,
  Sun,
  Square,
  Settings,
  Globe,
  Bell,
  ShieldCheck,
} from 'lucide-react';
import type {
  AppSettings,
  GrokWebStatus,
  NativePluginInfo,
  TextCleanSettings,
  LlmSettings,
  TtsSettings,
  PluginTestResult,
  PluginConfigField,
  PluginUpdateInfo,
} from '../../types';
import { api } from '../../api/tauri';
import { speakText, cancelSpeech, getWebSpeechVoices } from '../../utils/speech';
import { usePluginReloader } from '../../hooks/usePluginReloader';
import { useModelDownloader } from '../../hooks/useModelDownloader';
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
import { EngineIcon } from '../common/EngineIcons';
import {
  buildSpeechSelectGroups,
  buildOcrSelectGroups,
  buildTtsSelectGroups,
  buildLlmPresetSelectGroups,
  cleanPluginName,
  areOcrIdsEquivalent,
  getPluginExecutionMethod,
} from '../../utils/engineCategories';
import { useTranslation, changeLanguage, normalizeLocale } from '../../i18n';
import {
  AppearanceSettingsSection,
  DiagnosticsSettingsSection,
  HotkeysSettingsSection,
  SettingsLayout,
  soundEffects,
  LogViewerModal,
  type SettingsNavGroup,
} from '../../shared-ui';
import { ActiveEngineConfigCard, type ActiveEngineStatusSummary } from '../common/ActiveEngineConfigCard';
import { PluginConfigRenderer } from '../common/PluginConfigRenderer';
import {
  getPluginDescriptor,
  getPluginDisplayMeta,
  getPluginFieldValue,
  setPluginFieldValue,
  normalizePluginId,
  resetPluginConfig,
  resolvePluginModelId,
} from '../../utils/pluginSchemas';
import { ScaffoldPluginModal } from './ScaffoldPluginModal';
import {
  getPluginDeveloper,
  getPluginMethods,
  getMethodBadgeClass,
  type UnifiedPluginItem,
} from './settingsPluginMetadata';
import { GeneralSettingsTab, type BackupFeedbackState } from './tabs/GeneralSettingsTab';
import { SubtitlesSettingsTab } from './tabs/SubtitlesSettingsTab';
import { TranslationSettingsTab } from './tabs/TranslationSettingsTab';
import { LlmSettingsTab } from './tabs/LlmSettingsTab';
import { OcrSettingsTab } from './tabs/OcrSettingsTab';
import { SpeechSettingsTab } from './tabs/SpeechSettingsTab';
import { TtsSettingsTab } from './tabs/TtsSettingsTab';
import { PluginsSettingsTab } from './tabs/PluginsSettingsTab';
import { logger } from '../../services/logger';
import { downloadTextFile } from '../../utils/download';
import { LanguagePresetsModal } from '../ocr/LanguagePresetsModal';
import { loadLanguagePresets, saveLanguagePresets, type LanguagePreset } from '../../utils/languages';
import { serializeSettingsBackup, parseAndMergeSettingsBackup } from '../../utils/settingsBackup';
import {
  setSettingField,
  switchLlmProvider,
  resetLlmProviderToDefault,
  extractLlmProfile,
  type SettingsSectionKey,
} from '../../utils/settings';
import type { SystemFontFamily } from '../../types';
import { applyThemeToDom } from '../../utils/themeEngine';

import type { SettingsTabId, PluginSubTabId } from '../../utils/tabHistory';

export type { SettingsTabId, PluginSubTabId };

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



/* ==========================================================================
   Main SettingsView Component
   ========================================================================== */

export const SettingsView = ({
  settings,
  onUpdateSettings,
  onOpenLogViewer,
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
    plugin_configs: settings.plugin_configs || {},
  }));
  const [localActiveTab, setLocalActiveTab] = useState<SettingsTabId>('appearance');
  const [localPluginSubTab, setLocalPluginSubTab] = useState<PluginSubTabId>('installed');
  const [localSelectedPluginKey, setLocalSelectedPluginKey] = useState<string | null>(null);

  const activeTab = activeTabProp ?? localActiveTab;
  const pluginSubTab = pluginSubTabProp ?? localPluginSubTab;
  const selectedPluginKey = selectedPluginKeyProp !== undefined ? selectedPluginKeyProp : localSelectedPluginKey;

  const navigateSettingsView = useCallback(
    (next: {
      settingsTab?: SettingsTabId;
      pluginSubTab?: PluginSubTabId;
      selectedPluginKey?: string | null;
      selectedPluginName?: string | null;
    }) => {
      const targetTab = next.settingsTab ?? activeTab;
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
    [activeTab, onNavigate]
  );
  const [savedSuccess, setSavedSuccess] = useState(false);

  const prevSettingsUiRef = useRef<AppSettings['ui'] | undefined>(settings.ui);

  // Synchronize internal appearance state when settings.ui changes externally (e.g. sidebar theme toggle)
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

  const [testingPluginId, setTestingPluginId] = useState<string | null>(null);
  const [pluginTestResults, setPluginTestResults] = useState<Record<string, PluginTestResult>>({});

  const handleExportBundle = useCallback(async (pluginId: string, category?: string) => {
    try {
      const jsonStr = await api.exportPluginBundle(pluginId, category);
      downloadTextFile(jsonStr, `${pluginId}.plugin.json`, 'application/json');
      soundEffects.playSuccessChime();
      logger.info('Settings', `Pomyślnie wyeksportowano pakiet wtyczki ${pluginId}`);
    } catch (err) {
      logger.error('Settings', `Błąd eksportu pakietu wtyczki ${pluginId}`, err);
      soundEffects.playErrorTone();
    }
  }, []);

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
  const [isTestingAll, setIsTestingAll] = useState(false);
  const [testAuditMsg, setTestAuditMsg] = useState<string | null>(null);

  const allPluginItemsRef = useRef<UnifiedPluginItem[]>([]);

  const handleTestAllPlugins = async () => {
    if (isTestingAll) return;
    setIsTestingAll(true);
    setTestAuditMsg(null);

    const itemsToTest = allPluginItemsRef.current.filter(
      (p) => p.category === 'ocr' || p.category === 'translator' || p.category === 'speech' || p.category === 'tts'
    );
    let okCount = 0;

    for (const item of itemsToTest) {
      try {
        const res = await api.testPluginHealth(item.category as 'ocr' | 'translator' | 'speech' | 'tts', item.id);
        setPluginTestResults((prev) => ({ ...prev, [item.id]: res }));
        if (res.ok) okCount++;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err || 'Błąd testu');
        setPluginTestResults((prev) => ({
          ...prev,
          [item.id]: { ok: false, duration_ms: 0, message: msg },
        }));
      }
    }

    setIsTestingAll(false);
    if (okCount > 0) {
      soundEffects.playSuccessChime();
    } else {
      soundEffects.playErrorTone();
    }
    setTestAuditMsg(t('plugin.testAuditComplete', { ok: okCount, total: itemsToTest.length }));
  };
  const [pluginUpdates, setPluginUpdates] = useState<PluginUpdateInfo[]>([]);
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [updatingPluginId, setUpdatingPluginId] = useState<string | null>(null);

  const handleCheckPluginUpdates = async () => {
    setIsCheckingUpdates(true);
    try {
      const updates = await api.checkPluginUpdates();
      setPluginUpdates(updates);
      if (updates.length > 0) {
        soundEffects.playSuccessChime();
        setTestAuditMsg(t('plugin.updatesAvailable', { count: updates.length }));
      } else {
        setTestAuditMsg(t('plugin.noUpdatesFound'));
      }
    } catch (err) {
      console.error('Failed to check plugin updates:', err);
    } finally {
      setIsCheckingUpdates(false);
    }
  };

  const handleUpdateSinglePlugin = async (manifestUri: string, id: string) => {
    setUpdatingPluginId(id);
    try {
      await api.updatePluginFromManifest(manifestUri);
      soundEffects.playSuccessChime();
      setPluginUpdates((prev) => prev.filter((u) => u.id !== id));
      handleReloadPlugins();
      handleReloadOcr();
    } catch (err) {
      soundEffects.playErrorTone();
      console.error('Failed to update plugin:', err);
    } finally {
      setUpdatingPluginId(null);
    }
  };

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
    [formData, onUpdateSettings]
  );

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
  const [showScaffoldModal, setShowScaffoldModal] = useState(false);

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
  const [autoDetectedGrokProfile, setAutoDetectedGrokProfile] = useState<string | null>(null);
  const [grokCopyLoading, setGrokCopyLoading] = useState(false);

  useEffect(() => {
    api.autoDetectGrokProfile().then((detected) => {
      if (detected) setAutoDetectedGrokProfile(detected);
    }).catch(() => {});
  }, []);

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
  const [modelDownloadFeedback, setModelDownloadFeedback] = useState<
    Record<string, { type: 'success' | 'error'; title: string; message: string } | null>
  >({});

  const {
    modelStatuses,
    modelDownloading,
    modelProgresses,
    checkModelStatus,
    handleDownloadModel,
  } = useModelDownloader({
    checkStatus: api.checkModelStatus,
    download: api.downloadModel,
    subscribeProgress: api.onModelDownloadProgress,
    seedInitialProgress: true,
    onDownloadStart: (engine, modelId) => {
      const key = `${engine}:${modelId}`;
      setModelDownloadFeedback((prev) => ({ ...prev, [key]: null }));
    },
    onBeforeDownload: async () => {
      await api.saveSettings(formData).catch(() => {});
    },
    onDownloadSuccess: (engine, modelId, updated) => {
      const key = `${engine}:${modelId}`;
      if (updated.resolved_binary_path) {
        const normEng = normalizePluginId(engine);
        if (normEng === 'tesseract_ocr' || normEng === 'capture2text_ocr') {
          const resolvedPath = updated.resolved_binary_path;
          setFormData((prev) => {
            const next = setPluginFieldValue(normEng, 'executable_path', resolvedPath, prev);
            queueMicrotask(() => onUpdateSettings(next));
            return next;
          });
        }
      }

      soundEffects.playSuccessChime();
      const successFeedback = updated.resolved_binary_path
        ? {
            type: 'success' as const,
            title: String(t('settings.toolDownloadedTitle')),
            message: String(
              t('settings.toolDownloadedDesc', {
                binary: updated.binary_name || modelId,
                path: updated.resolved_binary_path,
              })
            ),
          }
        : {
            type: 'success' as const,
            title: 'Model pobrany pomyślnie!',
            message: `Model '${modelId}' został pobrany i zainstalowany w katalogu ${updated.destination_dir}.`,
          };
      setModelDownloadFeedback((prev) => ({ ...prev, [key]: successFeedback }));
      if (engine === 'piper_tts' || engine === 'pocket_tts') {
        setTtsFeedback(successFeedback);
      }
    },
    onDownloadError: (engine, modelId, err) => {
      const key = `${engine}:${modelId}`;
      soundEffects.playErrorTone();
      const errorFeedback = {
        type: 'error' as const,
        title: 'Błąd pobierania modelu',
        message: String(err),
      };
      setModelDownloadFeedback((prev) => ({ ...prev, [key]: errorFeedback }));
      if (engine === 'piper_tts' || engine === 'pocket_tts') {
        setTtsFeedback(errorFeedback);
      }
    },
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const voice = formData.tts.piper_voice || 'pl_PL-gosia-medium';
      checkModelStatus('piper_tts', voice);

      const tier = formData.tts.pocket_tier || '18.2m';
      checkModelStatus('pocket_tts', tier);

      checkModelStatus('rapid_ocr', 'ppocrv6-small');

      const rawPpocrTier = formData.ocr.pp_ocrv6_tier || 'small';
      const ppocrTier = rawPpocrTier === 'base' ? 'medium' : rawPpocrTier;
      checkModelStatus('pp_ocrv6', ppocrTier);

      checkModelStatus('pp_doclayout', 'pp_doclayout_s');
      checkModelStatus('mirage_ocr', 'mirage');
      checkModelStatus('tesseract_ocr', 'tesseract');
      checkModelStatus('capture2text_ocr', 'capture2text');
      checkModelStatus('whistle_stt', 'whistle');

      const opusPair = String(
        getPluginFieldValue('opus_mt_translator', 'pair', {
          ...({} as AppSettings),
          plugin_configs: formData.plugin_configs,
        }) || 'pl-en'
      );
      checkModelStatus('opus_mt_translator', opusPair);
    }, 80);

    return () => window.clearTimeout(timer);
  }, [
    formData.tts.piper_voice,
    formData.tts.pocket_tier,
    formData.ocr.pp_ocrv6_tier,
    formData.tts.piper_models_dir,
    formData.tts.pocket_models_dir,
    formData.ocr.rapid_ocr_models_dir,
    formData.ocr.pp_ocrv6_models_dir,
    formData.ocr.pp_doclayout_model_path,
    formData.ocr.mirage_model_path,
    formData.ocr.mirage_dll_path,
    formData.ocr.tesseract_exe_path,
    formData.ocr.capture2text_exe_path,
    formData.translation.opus_models_dir,
    formData.speech.whistle_models_dir,
    formData.speech.whistle_model_path,
    formData.speech.whistle_dll_path,
    formData.plugin_configs,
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

  const getPluginReadiness = useCallback(
    (
      pluginId: string,
      _category: 'ocr' | 'translator' | 'speech' | 'tts',
      enabled: boolean,
      configSchema?: PluginConfigField[]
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
          label: t('plugin.statusDisabled'),
          badgeClass: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/25',
          dotColor: 'bg-zinc-400',
          hint: t('plugin.readinessHintDisabled'),
        };
      }

      const cleanId = normalizePluginId(pluginId);
      const desc = getPluginDescriptor(cleanId, configSchema);

      // 1. Sprawdzanie modeli dla silników lokalnych offline
      if (desc.capabilities?.modelRequirement) {
        const req = desc.capabilities.modelRequirement;
        let resolvedModelId = req.modelId;
        if (req.modelId === 'dynamic_tier') {
          resolvedModelId = String(getPluginFieldValue(cleanId, 'tier', formData) || 'small');
        } else if (req.modelId === 'dynamic_voice') {
          resolvedModelId = String(getPluginFieldValue(cleanId, 'voice', formData) || 'pl_PL-gosia-medium');
        }
        const isInst = modelStatuses[`${req.engine}:${resolvedModelId}`]?.installed;
        const customModelPath = getPluginFieldValue(cleanId, 'model_path', formData);
        if (isInst === false && !customModelPath) {
          if (req.isBinaryTool) {
            return {
              status: 'needs_config',
              label: t('plugin.statusNeedsConfig'),
              badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
              dotColor: 'bg-amber-400',
              hint: t('plugin.readinessHintBinary', { target: req.title || resolvedModelId }),
            };
          }
          return {
            status: 'needs_model',
            label: t('plugin.statusNeedsModel'),
            badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
            dotColor: 'bg-sky-400',
            hint: t('plugin.readinessHintModel', { target: req.title || resolvedModelId }),
          };
        }
      }

      // 2. Sprawdzanie wymaganej konfiguracji (Klucze API / Ścieżki)
      for (const field of desc.schema) {
        if (field.required) {
          const val = getPluginFieldValue(cleanId, field.id, formData);
          // Obejście dla OpenAI Whisper i TTS: mogą współdzielić api_key z ustawień ogólnych LLM
          if (
            (cleanId === 'openai_whisper' || cleanId === 'openai_tts' || cleanId === 'openai') &&
            formData.llm?.api_key?.trim()
          ) {
            continue;
          }
          if (val === undefined || val === null || (typeof val === 'string' && !val.trim())) {
            return {
              status: 'needs_config',
              label: t('plugin.statusNeedsConfig'),
              badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
              dotColor: 'bg-amber-400',
              hint: t('plugin.readinessHintField', { field: field.label }),
            };
          }
        }
      }

      return {
        status: 'ready',
        label: t('plugin.statusReady'),
        badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        dotColor: 'bg-emerald-400',
        hint: t('plugin.readinessHintReady'),
      };
    },
    [formData, modelStatuses, t]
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

      const methodMeta = getPluginExecutionMethod(p.id, 'translator', 'dynamic', p);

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
        supportedMethods: getPluginMethods('dynamic', 'translator', p.id, p),
        configSchema: p.configSchema,
        onSelectMain: () => {
          updateSetting('translation', 'active_provider', `dynamic:${p.id}`);
        },
        onToggle: () => handleToggleTranslatorEngine(p.id, p.enabled ?? true),
      });
    });

    // 5. Dynamic OCR Engines (QuickJS)
    dynamicOcrEngines.forEach((p) => {
      const isSelected = formData.ocr.active_engine === `dynamic:${p.id}`;
      const methodMeta = getPluginExecutionMethod(p.id, 'ocr', 'dynamic', p);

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
        supportedMethods: getPluginMethods('dynamic', 'ocr', p.id, p),
        configSchema: p.configSchema,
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
    updateSetting,
  ]);

  useEffect(() => {
    allPluginItemsRef.current = allPluginItems;
  }, [allPluginItems]);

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
    const desc = getPluginDescriptor(cleanId, dynamicSchema);
    const displayMeta = getPluginDisplayMeta(cleanId, titleName);
    const req = desc.capabilities?.modelRequirement;
    const resolvedModelId = resolvePluginModelId(cleanId, desc, formData);
    const statusKey = req ? `${req.engine}:${resolvedModelId}` : '';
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
        {children !== undefined
          ? children
          : hasConfig
          ? (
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
          )
          : null}
      </ActiveEngineConfigCard>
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
      prevSettingsUiRef.current = settings.ui;
    }
  };

  const handleExportProfile = useCallback(
    (includeSecrets: boolean): BackupFeedbackState => {
      try {
        const result = serializeSettingsBackup(formData, {
          includeSecrets,
          languagePresets,
        });
        const dateTag = new Date().toISOString().slice(0, 10);
        const suffix = includeSecrets ? 'with-secrets' : 'safe';
        downloadTextFile(
          result.json,
          `visiglot-profile-${dateTag}-${suffix}.json`,
          'application/json'
        );
        soundEffects.playSuccessChime();
        logger.info(
          'Settings',
          `Exported profile backup (redactedSecrets=${result.redactedSecrets}, redactedCount=${result.redactedCount})`
        );
        return {
          type: 'success',
          message: includeSecrets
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
    [formData, languagePresets, t]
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

        soundEffects.playSuccessChime();
        logger.info(
          'Settings',
          `Imported profile backup (sections=${parsed.importedSections.join(',')}, preservedSecrets=${parsed.preservedSecretsCount})`
        );
        return {
          type: 'success',
          message: t('settings.backupImportSuccess', {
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
    [formData, onUpdateSettings, setLanguagePresets, t]
  );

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

  const navGroups = useMemo<SettingsNavGroup<SettingsTabId>[]>(
    () => [
      {
        group: t('settings.groupPersonal', { defaultValue: 'Personal' }),
        items: [
          {
            id: 'general' as const,
            label: t('nav.settingsTabs.general', { defaultValue: 'General' }),
            icon: Settings,
            badge: null,
            keywords: ['general', 'ogólne', 'language', 'język', 'start', 'autostart', 'tray', 'models'],
          },
          {
            id: 'appearance' as const,
            label: t('nav.settingsTabs.appearance', { defaultValue: 'Appearance' }),
            icon: Sun,
            badge: null,
            keywords: ['appearance', 'wygląd', 'theme', 'motyw', 'color', 'kolor', 'accent', 'font', 'dark', 'light'],
          },
          {
            id: 'hotkeys' as const,
            label: t('nav.settingsTabs.hotkeys', { defaultValue: 'Keyboard shortcuts' }),
            icon: Keyboard,
            badge: 'Windows',
            keywords: ['hotkeys', 'shortcuts', 'skróty', 'klawisze', 'global', 'hook'],
          },
        ],
      },
      {
        group: t('settings.groupEngines', { defaultValue: 'Engines & Processing' }),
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
            keywords: ['translate', 'translation', 'tłumacz', 'deepl', 'google', 'clipboard', 'language', 'presets'],
          },
          {
            id: 'llm' as const,
            label: t('nav.settingsTabs.llm', { defaultValue: 'LLM & AI Models' }),
            icon: Bot,
            badge: (formData.llm?.provider_preset || 'AI').toUpperCase(),
            keywords: ['llm', 'ai', 'openai', 'ollama', 'groq', 'vision', 'audio', 'tts', 'lm studio', 'prompt'],
          },
          {
            id: 'speech' as const,
            label: t('nav.settingsTabs.speech', { defaultValue: 'Speech (STT)' }),
            icon: Mic,
            badge: speechBadge,
            keywords: ['speech', 'stt', 'mowa', 'transcription', 'microphone', 'whisper', 'groq', 'audio', 'edge'],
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
            keywords: ['subtitles', 'napisy', 'srt', 'ass', 'chunking', 'prompt', 'dual'],
          },
        ],
      },
      {
        group: t('settings.groupIntegrations', { defaultValue: 'Integrations & System' }),
        items: [
          {
            id: 'plugins' as const,
            label: t('nav.settingsTabs.plugins', { defaultValue: 'Plugins & Extensions' }),
            icon: Cpu,
            badge: (nativeTranslatorPlugins.length + nativeOcrPlugins.length + nativeSpeechPlugins.length + nativeTtsPlugins.length) || null,
            keywords: ['plugins', 'wtyczki', 'dll', 'extensions', 'rozszerzenia', 'scripts', 'quickjs'],
          },
          {
            id: 'diagnostics' as const,
            label: t('nav.settingsTabs.diagnostics', { defaultValue: 'Diagnostics & Logs' }),
            icon: Activity,
            badge: null,
            keywords: ['logs', 'logi', 'diagnostics', 'diagnostyka', 'errors', 'reset'],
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

  return (
    <>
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
        hasUnsavedChanges={hasUnsavedChanges}
        savedSuccess={savedSuccess}
        onSave={handleSave}
        onReset={handleReset}
        saveLabel={t('settings.saveSettings')}
        uiScale={uiScale}
        storageKey="visiglot_settings_sidebar_width"
      >
          {/* TAB 1: General */}
          {activeTab === 'general' && (
            <GeneralSettingsTab
              selectedLang={selectedLang}
              onLanguageChange={handleLanguageChange}
              globalModelsDir={formData.global_models_dir || ''}
              onGlobalModelsDirChange={(val) => {
                setFormData((prev) => ({ ...prev, global_models_dir: val }));
                onUpdateSettings({ ...formData, global_models_dir: val });
              }}
              onExportProfile={handleExportProfile}
              onImportProfileJson={handleImportProfileJson}
            />
          )}

          {/* TAB 2: Appearance */}
          {activeTab === 'appearance' && (
            <AppearanceSettingsSection
              ui={formData.ui}
              onChange={handleAppearanceUiChange}
              systemFontFamilies={systemFontFamilies}
              systemFonts={systemFonts}
              defaultPresetId="visiglot"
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
          )}

          {/* TAB 2: Hotkeys */}
          {activeTab === 'hotkeys' && (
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
              ]}
              onResetAll={() => {
                updateSection('ui', {
                  global_hotkey: 'Control+Alt+Q',
                  selection_hotkey: 'Control+Alt+T',
                  replace_hotkey: 'Control+Alt+R',
                  dictation_hotkey: 'Control+Alt+D',
                });
              }}
            />
          )}

          {/* TAB 3: OCR */}
          {activeTab === 'ocr' && (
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
            />
          )}

          {/* TAB 4: Translation */}
          {activeTab === 'translation' && (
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
            />
          )}

          {/* TAB: LLM & AI */}
          {activeTab === 'llm' && (
            <LlmSettingsTab
              formData={formData}
              llmPresetSelectGroups={llmPresetSelectGroups}
              showApiKey={showApiKey}
              onToggleShowApiKey={() => setShowApiKey((prev) => !prev)}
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
            />
          )}

          {/* TAB 5: Speech */}
          {activeTab === 'speech' && (
            <SpeechSettingsTab
              formData={formData}
              speechSelectGroups={speechSelectGroups}
              audioDevices={audioDevices}
              isLoadingDevices={isLoadingDevices}
              onRefreshAudioDevices={async () => {
                setIsLoadingDevices(true);
                const devs = await getAudioInputDevices();
                setAudioDevices(devs);
                setIsLoadingDevices(false);
              }}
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
            />
          )}

          {/* TAB 6: TTS (Text-to-Speech) */}
          {activeTab === 'tts' && (
            <TtsSettingsTab
              formData={formData}
              ttsSelectGroups={ttsSelectGroups}
              systemVoices={systemVoices}
              onRefreshSystemVoices={() => {
                const v = getWebSpeechVoices();
                setSystemVoices(v);
              }}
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
            />
          )}

          {/* TAB 7: Subtitles */}
          {activeTab === 'subtitles' && (
            <SubtitlesSettingsTab
              subtitles={formData.subtitles}
              translation={formData.translation}
              dynamicTranslators={dynamicTranslators}
              onUpdateSubtitleSetting={(key, value) => updateSetting('subtitles', key, value)}
            />
          )}

          {/* TAB 8: Plugins */}
          {activeTab === 'plugins' && (
            <PluginsSettingsTab
              formData={formData}
              onUpdateSettingsImmediate={(updated) => {
                setFormData(updated);
                onUpdateSettings(updated);
              }}
              onUpdateSettingsPersist={(updated) => {
                setFormData(updated);
                onUpdateSettings(updated);
                api.saveSettings(updated).catch(console.error);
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
          )}

          {/* TAB 9: Diagnostics */}
          {activeTab === 'diagnostics' && (
            <DiagnosticsSettingsSection
              onOpenLogViewer={onOpenLogViewer}
              onOpenLogsFolder={() => api.openLogsFolder()}
              onLoadDiagnostics={() => api.getSystemDiagnostics()}
              onResetToDefaults={handleReset}
              logsTooltipText={t('tooltips.logsDiagnostics')}
              appName="Visiglot Desktop"
              environmentLabel="Visiglot Desktop (Tauri 2 + Rust)"
            />
          )}
      </SettingsLayout>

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

      <ScaffoldPluginModal
        isOpen={showScaffoldModal}
        onClose={() => setShowScaffoldModal(false)}
        onSuccess={() => {
          handleReloadPlugins();
          handleReloadOcr();
        }}
      />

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
    </>
  );
};
