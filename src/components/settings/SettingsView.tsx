import { memo, useCallback, useEffect, useState, useRef, useMemo } from 'react';
import { AlertCircle, X } from 'lucide-react';
import type {
  AppSettings,
  TextCleanSettings,
  LlmSettings,
  PluginConfigField,
  SystemFontFamily,
  HistoryItem,
} from '../../types';
import { api } from '../../api/tauri';
import { useTranslation, changeLanguage, normalizeLocale } from '../../i18n';
import {
  SettingsLayout,
  canonicalizeShortcut,
  deepEqualJson,
  getPolishDiacriticConflict,
  soundEffects,
  useLazyTabCache,
} from '../../shared-ui';
import type { ActiveEngineStatusSummary } from '../common/ActiveEngineConfigCard';
import { ActiveEngineConfigCard } from '../common/ActiveEngineConfigCard';
import { PluginConfigRenderer } from '../common/PluginConfigRenderer';
import {
  getPluginDisplayMeta,
  resetPluginConfig,
  resolvePluginModelState,
  setPluginFieldValue,
} from '../../utils/pluginSchemas';
import { SettingsQuickSearch } from './SettingsQuickSearch';
import { useSettingsAudioTts } from './hooks/useSettingsAudioTts';
import { useSettingsPluginCatalog } from './hooks/useSettingsPluginCatalog';
import { useSettingsSelectGroups } from './hooks/useSettingsSelectGroups';
import { useSettingsGrokAndLlm } from './hooks/useSettingsGrokAndLlm';
import { useSettingsUpdater } from './hooks/useSettingsUpdater';
import { useSettingsBackup } from './hooks/useSettingsBackup';
import { useSettingsPluginReloaders } from './hooks/useSettingsPluginReloaders';
import {
  SETTINGS_IDLE_PREFETCH_ORDER,
  SETTINGS_TAB_PREFETCH_LOADERS,
  VISIGLOT_APP_VERSION,
  prefetchedSettingsTabs,
} from './sections/settingsTabLoaders';
import { SettingsTabRenderer } from './sections/SettingsTabRenderer';
import { SettingsModals } from './sections/SettingsModals';
import { buildSettingsNavGroups } from './sections/settingsNavGroups';
import { logger } from '../../services/logger';
import { loadLanguagePresets, type LanguagePreset } from '../../utils/languages';
import {
  DEFAULT_LLM_SETTINGS,
  DEFAULT_TTS_SETTINGS,
  hydrateAppSettingsForm,
  setSettingField,
  extractLlmProfile,
  type SettingsSectionKey,
} from '../../utils/settings';
import { applyThemeToDom } from '../../utils/themeEngine';

import type { SettingsTabId, PluginSubTabId } from '../../utils/tabHistory';

export type { SettingsTabId, PluginSubTabId };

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

  const [formData, setFormData] = useState<AppSettings>(() => hydrateAppSettingsForm(settings));
  const [localActiveTab, setLocalActiveTab] = useState<SettingsTabId>('appearance');
  const [localPluginSubTab, setLocalPluginSubTab] = useState<PluginSubTabId>('installed');
  const [localSelectedPluginKey, setLocalSelectedPluginKey] = useState<string | null>(null);
  const [tabSubTabs, setTabSubTabs] = useState<Partial<Record<SettingsTabId, string>>>({});
  const [settingsErrorBanner, setSettingsErrorBanner] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);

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

  const prevSettingsRef = useRef<AppSettings>(settings);
  const formDataRef = useRef<AppSettings>(formData);
  const prevSettingsUiRef = useRef<AppSettings['ui'] | undefined>(settings.ui);
  const syncPrevSettingsUi = useCallback((ui: AppSettings['ui']) => {
    prevSettingsUiRef.current = ui;
  }, []);
  const clearSettingsError = useCallback(() => setSettingsErrorBanner(null), []);

  useEffect(() => {
    formDataRef.current = formData;
  }, [formData]);

  useEffect(() => {
    const prevSettings = prevSettingsRef.current;
    const prevUi = prevSettingsUiRef.current;
    prevSettingsRef.current = settings;
    prevSettingsUiRef.current = settings.ui;

    if (
      settings !== prevSettings &&
      deepEqualJson(formDataRef.current, hydrateAppSettingsForm(prevSettings)) &&
      !deepEqualJson(settings, prevSettings)
    ) {
      setFormData(hydrateAppSettingsForm(settings));
      return;
    }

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
  }, [settings]);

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

  const handleLanguageChange = async (newLocale: string) => {
    const norm = normalizeLocale(newLocale);
    await changeLanguage(norm);
    updateSetting('ui', 'app_language', norm);
  };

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

  const [languagePresets, setLanguagePresets] = useState<LanguagePreset[]>(() => loadLanguagePresets());
  const [showLanguagePresetsModal, setShowLanguagePresetsModal] = useState(false);
  const [showScaffoldModal, setShowScaffoldModal] = useState(false);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [showWhatsNewModal, setShowWhatsNewModal] = useState(false);

  const { updateCheckState, handleCheckAppUpdate, handleInstallAppUpdate } = useSettingsUpdater();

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
    dynamicTranslators,
    isReloadingPlugins,
    pluginReloadMsg,
    handleReloadPlugins,
    handleToggleTranslatorEngine,
    dynamicOcrEngines,
    isReloadingOcr,
    ocrReloadMsg,
    handleReloadOcr,
    handleToggleOcrEngine,
    nativePlugins,
    isReloadingNative,
    nativeReloadMsg,
    handleReloadNativePlugins,
    handleToggleNativePlugin,
  } = useSettingsPluginReloaders({
    disabledPlugins: formData.disabled_plugins,
    setFormData,
    onUpdateSettings,
    t,
  });

  const {
    normalizedSpeechProvider,
    speechBadge,
    ttsBadge,
    normalizedTranslationProvider,
    nativeTranslatorPlugins,
    nativeOcrPlugins,
    nativeSpeechPlugins,
    nativeTtsPlugins,
    speechSelectGroups,
    ocrSelectGroups,
    ttsSelectGroups,
    llmPresetSelectGroups,
    enabledOcrCount,
  } = useSettingsSelectGroups({
    formData,
    nativePlugins,
    dynamicOcrEngines,
    locale: i18n.language,
  });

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
  const audioTts = useSettingsAudioTts({
    formData,
    setFormData,
    onUpdateSettings,
    normalizedSpeechProvider,
    t,
  });

  // Domain Hook 2: Unified Plugin Catalog, Readiness Audit & Health Checks
  const pluginCatalog = useSettingsPluginCatalog({
    formData,
    nativeOcrPlugins,
    nativeTranslatorPlugins,
    nativeSpeechPlugins,
    nativeTtsPlugins,
    dynamicTranslators,
    dynamicOcrEngines,
    modelStatuses: audioTts.modelStatuses,
    updateSetting,
    handleToggleNativePlugin,
    handleToggleTranslatorEngine,
    handleToggleOcrEngine,
    handleReloadPlugins,
    handleReloadOcr,
    t,
  });

  // Domain Hook 3: Grok Web CDP & LLM test/fetch/provider switching
  const grokAndLlm = useSettingsGrokAndLlm({
    formData,
    setFormData,
    renderedSettingsTab,
    updateSetting,
    onClearError: clearSettingsError,
    t,
  });

  // Domain Hook 4: Profile Backup & Restore
  const { handleExportProfile, handleImportProfileJson } = useSettingsBackup({
    formData,
    setFormData,
    history,
    languagePresets,
    setLanguagePresets,
    onUpdateSettings,
    onImportHistoryItems,
    onSyncUiRef: syncPrevSettingsUi,
    t,
  });

  const activePluginDetail = useMemo(
    () =>
      selectedPluginKey
        ? pluginCatalog.allPluginItems.find((p) => p.uniqueKey === selectedPluginKey) || null
        : null,
    [selectedPluginKey, pluginCatalog.allPluginItems]
  );

  const navigateToPluginSettings = useCallback(
    (pluginIdOrQuery: string) => {
      const q = pluginIdOrQuery.toLowerCase().trim();
      const target = pluginCatalog.allPluginItems.find(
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
    [pluginCatalog.allPluginItems, navigateSettingsView]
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
            modelStatus={req ? audioTts.modelStatuses[statusKey] : undefined}
            isDownloading={req ? audioTts.modelDownloading[statusKey] : undefined}
            modelProgress={req ? audioTts.modelProgresses[statusKey] : undefined}
            downloadFeedback={req ? audioTts.modelDownloadFeedback[statusKey] : undefined}
            onDownloadModel={audioTts.handleDownloadModel}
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

  const navGroups = useMemo(
    () =>
      buildSettingsNavGroups({
        t,
        enabledOcrCount,
        dynamicTranslatorsCount: dynamicTranslators.length,
        speechBadge,
        ttsBadge,
        llmProviderPreset: formData.llm?.provider_preset,
        nativePluginsCount:
          nativeTranslatorPlugins.length +
          nativeOcrPlugins.length +
          nativeSpeechPlugins.length +
          nativeTtsPlugins.length,
      }),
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

          <SettingsTabRenderer
            t={t}
            formData={formData}
            setFormData={setFormData}
            onUpdateSettings={onUpdateSettings}
            visitedSettingsTabs={visitedSettingsTabs}
            renderedSettingsTab={renderedSettingsTab}
            tabFallback={tabFallback}
            tabSubTabs={tabSubTabs}
            setTabSubTabs={setTabSubTabs}
            selectedLang={selectedLang}
            handleLanguageChange={handleLanguageChange}
            systemFontFamilies={systemFontFamilies}
            handleAppearanceUiChange={handleAppearanceUiChange}
            updateSetting={updateSetting}
            updateSection={updateSection}
            navigateSettingsView={navigateSettingsView}
            navigateToPluginSettings={navigateToPluginSettings}
            handleExportProfile={handleExportProfile}
            handleImportProfileJson={handleImportProfileJson}
            isCapturingHandyHotkey={isCapturingHandyHotkey}
            handyHotkeyFeedback={handyHotkeyFeedback}
            handleCaptureHandyHotkey={handleCaptureHandyHotkey}
            ocrSelectGroups={ocrSelectGroups}
            speechSelectGroups={speechSelectGroups}
            ttsSelectGroups={ttsSelectGroups}
            llmPresetSelectGroups={llmPresetSelectGroups}
            dynamicOcrEngines={dynamicOcrEngines}
            dynamicTranslators={dynamicTranslators}
            nativeTranslatorPlugins={nativeTranslatorPlugins}
            languagePresets={languagePresets}
            normalizedTranslationProvider={normalizedTranslationProvider}
            modelStatuses={audioTts.modelStatuses}
            modelDownloading={audioTts.modelDownloading}
            modelProgresses={audioTts.modelProgresses}
            modelDownloadFeedback={audioTts.modelDownloadFeedback}
            testFilterInput={testFilterInput}
            testFilterOutput={testFilterOutput}
            setTestFilterInput={setTestFilterInput}
            renderActiveEngineCard={renderActiveEngineCard}
            handleDownloadModel={audioTts.handleDownloadModel}
            onOpenLanguagePresets={() => setShowLanguagePresetsModal(true)}
            fetchingModels={grokAndLlm.fetchingModels}
            llmTesting={grokAndLlm.llmTesting}
            llmTestResult={grokAndLlm.llmTestResult}
            availableModels={grokAndLlm.availableModels}
            grokWebStatus={grokAndLlm.grokWebStatus}
            grokWebLoading={grokAndLlm.grokWebLoading}
            grokTestLoading={grokAndLlm.grokTestLoading}
            grokTestResult={grokAndLlm.grokTestResult}
            autoDetectedGrokProfile={grokAndLlm.autoDetectedGrokProfile}
            grokCopyLoading={grokAndLlm.grokCopyLoading}
            handleSwitchLlmProvider={grokAndLlm.handleSwitchLlmProvider}
            handleResetLlmProvider={grokAndLlm.handleResetLlmProvider}
            handleFetchLlmModels={grokAndLlm.handleFetchLlmModels}
            handleTestLlmConnection={grokAndLlm.handleTestLlmConnection}
            handleLaunchGrokWeb={grokAndLlm.handleLaunchGrokWeb}
            handleCheckGrokWebStatus={grokAndLlm.handleCheckGrokWebStatus}
            handleTestGrokWeb={grokAndLlm.handleTestGrokWeb}
            handleUseDetectedGrokProfile={grokAndLlm.handleUseDetectedGrokProfile}
            handleCopyGrokProfile={grokAndLlm.handleCopyGrokProfile}
            audioDevices={audioTts.audioDevices}
            isLoadingDevices={audioTts.isLoadingDevices}
            refreshAudioDevices={audioTts.refreshAudioDevices}
            edgeModelStatus={audioTts.edgeModelStatus}
            isCheckingEdgeModel={audioTts.isCheckingEdgeModel}
            isInstallingEdgeModel={audioTts.isInstallingEdgeModel}
            edgeModelFeedback={audioTts.edgeModelFeedback}
            handleCheckEdgeModel={() => audioTts.handleCheckEdgeModel()}
            handleInstallEdgeModel={() => audioTts.handleInstallEdgeModel()}
            isTestingMic={audioTts.isTestingMic}
            micVolume={audioTts.micVolume}
            handleToggleMicTest={audioTts.handleToggleMicTest}
            isTestingStt={audioTts.isTestingStt}
            sttTestSeconds={audioTts.sttTestSeconds}
            handleToggleSttTest={audioTts.handleToggleSttTest}
            sttFeedback={audioTts.sttFeedback}
            systemVoices={audioTts.systemVoices}
            refreshSystemVoices={audioTts.refreshSystemVoices}
            allPluginItems={pluginCatalog.allPluginItems}
            ttsTestText={audioTts.ttsTestText}
            setTtsTestText={audioTts.setTtsTestText}
            isTestingTts={audioTts.isTestingTts}
            handleToggleTtsTest={audioTts.handleToggleTtsTest}
            ttsFeedback={audioTts.ttsFeedback}
            pluginSubTab={pluginSubTab}
            activePluginDetail={activePluginDetail}
            pluginUpdates={pluginCatalog.pluginUpdates}
            isCheckingUpdates={pluginCatalog.isCheckingUpdates}
            updatingPluginId={pluginCatalog.updatingPluginId}
            testingPluginId={pluginCatalog.testingPluginId}
            pluginTestResults={pluginCatalog.pluginTestResults}
            setPluginTestResults={pluginCatalog.setPluginTestResults}
            isTestingAll={pluginCatalog.isTestingAll}
            isReloadingNative={isReloadingNative}
            isReloadingPlugins={isReloadingPlugins}
            isReloadingOcr={isReloadingOcr}
            pluginsAlertMessage={pluginCatalog.testAuditMsg || nativeReloadMsg || pluginReloadMsg || ocrReloadMsg}
            getPluginReadiness={pluginCatalog.getPluginReadiness}
            getMethodIcon={pluginCatalog.getMethodIcon}
            handleReloadNativePlugins={handleReloadNativePlugins}
            handleReloadPlugins={handleReloadPlugins}
            handleReloadOcr={handleReloadOcr}
            handleCheckPluginUpdates={pluginCatalog.handleCheckPluginUpdates}
            handleUpdateSinglePlugin={pluginCatalog.handleUpdateSinglePlugin}
            handleTestPluginHealth={pluginCatalog.handleTestPluginHealth}
            handleTestAllPlugins={pluginCatalog.handleTestAllPlugins}
            handleExportBundle={pluginCatalog.handleExportBundle}
            onOpenPluginLogs={(pluginId) => {
              setPluginLogsFilter(pluginId);
              setIsPluginLogViewerOpen(true);
            }}
            onOpenScaffoldModal={() => setShowScaffoldModal(true)}
            onOpenLogViewer={onOpenLogViewer}
            handleReset={handleReset}
            onOpenOnboardingModal={() => setShowOnboardingModal(true)}
            onOpenWhatsNewModal={() => setShowWhatsNewModal(true)}
            updateCheckState={updateCheckState}
            handleCheckAppUpdate={handleCheckAppUpdate}
            handleInstallAppUpdate={handleInstallAppUpdate}
          />
        </SettingsLayout>
      </div>

      <SettingsModals
        formData={formData}
        languagePresets={languagePresets}
        showLanguagePresetsModal={showLanguagePresetsModal}
        onCloseLanguagePresetsModal={() => setShowLanguagePresetsModal(false)}
        onSelectLanguagePreset={(preset) => {
          updateSection('translation', {
            source_language: preset.from,
            target_language: preset.to,
          });
        }}
        showScaffoldModal={showScaffoldModal}
        onCloseScaffoldModal={() => setShowScaffoldModal(false)}
        onScaffoldSuccess={() => {
          handleReloadPlugins();
          handleReloadOcr();
        }}
        isPluginLogViewerOpen={isPluginLogViewerOpen}
        pluginLogsFilter={pluginLogsFilter}
        onClosePluginLogViewer={() => setIsPluginLogViewerOpen(false)}
        showOnboardingModal={showOnboardingModal}
        onCloseOnboardingModal={() => setShowOnboardingModal(false)}
        onApplySettingsPatch={handleApplySettingsPatch}
        showWhatsNewModal={showWhatsNewModal}
        onCloseWhatsNewModal={handleCloseWhatsNew}
      />
    </>
  );
});
