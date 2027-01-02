import { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import {
  Camera,
  Subtitles,
  BookHeadphones,
  Bot,
  History as HistoryIcon,
  Settings as SettingsIcon,
  Sun,
  ScrollText,
  BarChart3,
  Keyboard,
  Languages,
  Mic,
  Volume2,
  Cpu,
  Activity,
  Info,
  ShoppingBag,
  Search,
} from 'lucide-react';
import type { AppSettings, ClipboardCapturedPayload, GlossaryEntry, HistoryItem } from './types';
import { applyGlossaryUpsertToSettings, type QuickGlossaryDraft } from './utils/glossary';
import {
  MAX_PERSISTENT_HISTORY_ITEMS,
  clearPersistentHistory,
  generateStableId,
  loadPersistentHistory,
  scheduleSavePersistentHistory,
  type PersistentHistoryItem,
} from './utils/persistentStore';
import { api } from './api/tauri';
import { logger, type LogLevel } from './services/logger';
import {
  AppShell,
  KeepAliveTabPanel,
  SidebarFooterActions,
  TopNavigation,
  LogViewerModal,
  AppErrorBoundary,
  lazyWithRetry,
  soundEffects,
  useAppTheme,
  useGlobalShortcuts,
  useLazyTabCache,
  useTabHistory,
  useToast,
  type SidebarNavItem,
  type TopNavigationBreadcrumb,
} from './shared-ui';
import type { OcrItemHistory } from './components/ocr/OcrView';
import {
  type AppTab,
  type NavLocation,
  type SettingsTabId,
  type PluginSubTabId,
  type SubtitlesSubView,
  DEFAULT_SETTINGS_TAB,
  MAX_TAB_HISTORY,
  isValidAppTab,
  normalizeNavLocation,
  areNavLocationsEqual,
} from './utils/tabHistory';
import { useTranslation, normalizeLocale } from './i18n';
import { AppLogo } from './components/common/AppLogo';
import { GlobalTaskCapsule } from './components/common/GlobalTaskCapsule';
import { UpdateNotificationBanner } from './components/common/UpdateNotificationBanner';
import { useAppUpdater } from './hooks/useAppUpdater';
import {
  createInitialSettingsWithCachedUi,
  saveCachedUiSettings,
} from './utils/settings';
import type { LanguagePreset } from './utils/languages';
import type { ExplainNuanceRequest } from './utils/chatSessions';

const loadAppCommandPalette = () =>
  import('./components/common/AppCommandPalette').then((m) => ({ default: m.AppCommandPalette }));
let isCommandPalettePrefetched = false;
function prefetchCommandPalette() {
  if (isCommandPalettePrefetched) return;
  isCommandPalettePrefetched = true;
  void loadAppCommandPalette().catch(() => {
    isCommandPalettePrefetched = false;
  });
}
const AppCommandPalette = lazyWithRetry(loadAppCommandPalette, {
  label: 'AppCommandPalette',
  reloadPath: '/src/components/common/AppCommandPalette.tsx',
});
const OnboardingModal = lazyWithRetry(
  () => import('./components/common/OnboardingModal').then((m) => ({ default: m.OnboardingModal })),
  { label: 'OnboardingModal', reloadPath: '/src/components/common/OnboardingModal.tsx' }
);
const WhatsNewModal = lazyWithRetry(
  () => import('./components/common/WhatsNewModal').then((m) => ({ default: m.WhatsNewModal })),
  { label: 'WhatsNewModal', reloadPath: '/src/components/common/WhatsNewModal.tsx' }
);
const VISIGLOT_APP_VERSION =
  typeof __VISIGLOT_APP_VERSION__ === 'string' && __VISIGLOT_APP_VERSION__.length > 0
    ? __VISIGLOT_APP_VERSION__
    : '3.1.4';

const loadOcrView = () =>
  import('./components/ocr/OcrView').then((m) => ({ default: m.OcrView }));
const loadSubtitleView = () =>
  import('./components/subtitles/SubtitleView').then((m) => ({ default: m.SubtitleView }));
const loadAudiobookView = () =>
  import('./components/audiobooks/AudiobookView').then((m) => ({ default: m.AudiobookView }));
const loadChatView = () =>
  import('./components/chat/ChatView').then((m) => ({ default: m.ChatView }));
const loadHistoryView = () =>
  import('./components/history/HistoryView').then((m) => ({ default: m.HistoryView }));
const loadSettingsView = () =>
  import('./components/settings/SettingsView').then((m) => ({ default: m.SettingsView }));
const loadBenchmarkView = () =>
  import('./components/benchmarks/BenchmarkView').then((m) => ({ default: m.BenchmarkView }));

const TAB_PREFETCH_LOADERS: Record<AppTab, () => Promise<unknown>> = {
  ocr: loadOcrView,
  subtitles: loadSubtitleView,
  audiobooks: loadAudiobookView,
  chat: loadChatView,
  history: loadHistoryView,
  settings: loadSettingsView,
  benchmarks: loadBenchmarkView,
};

const IDLE_PREFETCH_ORDER: readonly AppTab[] = [
  'history',
  'chat',
  'subtitles',
  'audiobooks',
  'settings',
  'benchmarks',
  'ocr',
];

const prefetchedTabs = new Set<AppTab>();

const OcrView = lazyWithRetry(loadOcrView, {
  label: 'OcrView',
  reloadPath: '/src/components/ocr/OcrView.tsx',
});
const SubtitleView = lazyWithRetry(loadSubtitleView, {
  label: 'SubtitleView',
  reloadPath: '/src/components/subtitles/SubtitleView.tsx',
});
const AudiobookView = lazyWithRetry(loadAudiobookView, {
  label: 'AudiobookView',
  reloadPath: '/src/components/audiobooks/AudiobookView.tsx',
});
const ChatView = lazyWithRetry(loadChatView, {
  label: 'ChatView',
  reloadPath: '/src/components/chat/ChatView.tsx',
});
const HistoryView = lazyWithRetry(loadHistoryView, {
  label: 'HistoryView',
  reloadPath: '/src/components/history/HistoryView.tsx',
});
const SettingsView = lazyWithRetry(loadSettingsView, {
  label: 'SettingsView',
  reloadPath: '/src/components/settings/SettingsView.tsx',
});
const BenchmarkView = lazyWithRetry(loadBenchmarkView, {
  label: 'BenchmarkView',
  reloadPath: '/src/components/benchmarks/BenchmarkView.tsx',
});

export function App() {
  const { t, i18n } = useTranslation();
  const { toast, showToast, dismissToast } = useToast();

  const getTabLabel = useCallback(
    (tab: AppTab): string => {
      switch (tab) {
        case 'ocr':
          return t('nav.ocr');
        case 'subtitles':
          return t('nav.subtitles');
        case 'audiobooks':
          return t('nav.audiobooks');
        case 'chat':
          return t('nav.chat');
        case 'benchmarks':
          return t('nav.benchmarks');
        case 'history':
          return t('nav.history');
        case 'settings':
          return t('nav.settings');
      }
    },
    [t]
  );

  const getTabIcon = useCallback((tab: AppTab, size = 15) => {
    switch (tab) {
      case 'ocr':
        return <Camera size={size} />;
      case 'subtitles':
        return <Subtitles size={size} />;
      case 'audiobooks':
        return <BookHeadphones size={size} />;
      case 'chat':
        return <Bot size={size} />;
      case 'benchmarks':
        return <BarChart3 size={size} />;
      case 'history':
        return <HistoryIcon size={size} />;
      case 'settings':
        return <SettingsIcon size={size} />;
    }
  }, []);

  const getSettingsTabIcon = useCallback((tab: SettingsTabId, size = 14) => {
    switch (tab) {
      case 'general':
        return <SettingsIcon size={size} />;
      case 'appearance':
        return <Sun size={size} />;
      case 'hotkeys':
        return <Keyboard size={size} />;
      case 'ocr':
        return <Camera size={size} />;
      case 'translation':
        return <Languages size={size} />;
      case 'llm':
        return <Bot size={size} />;
      case 'speech':
        return <Mic size={size} />;
      case 'tts':
        return <Volume2 size={size} />;
      case 'subtitles':
        return <Subtitles size={size} />;
      case 'plugins':
        return <Cpu size={size} />;
      case 'diagnostics':
        return <Activity size={size} />;
      case 'about':
        return <Info size={size} />;
    }
  }, []);

  const getLocationIcon = useCallback(
    (loc: NavLocation, size = 14) => {
      if (loc.tab !== 'settings') {
        return getTabIcon(loc.tab, size);
      }
      const sTab = loc.settingsTab ?? DEFAULT_SETTINGS_TAB;
      if (sTab === 'plugins' && loc.pluginSubTab === 'marketplace') {
        return <ShoppingBag size={size} />;
      }
      return getSettingsTabIcon(sTab, size);
    },
    [getSettingsTabIcon, getTabIcon]
  );

  const getHistoryEntryIcon = useCallback(
    (loc: NavLocation) => getLocationIcon(loc, 14),
    [getLocationIcon]
  );

  const formatLocationLabel = useCallback(
    (loc: NavLocation): string => {
      if (loc.tab === 'subtitles') {
        if (loc.subtitlesSubView === 'manual-input') {
          return `${getTabLabel('subtitles')} › ${t('subtitles.manualCorrectionBreadcrumb', { defaultValue: 'Correction' })}`;
        }
        if (loc.subtitlesSubView === 'video-extract') {
          return `${getTabLabel('subtitles')} › ${t('subtitles.videoExtractBreadcrumb', { defaultValue: 'Video tracks' })}`;
        }
        if (loc.subtitlesSubView === 'video-export') {
          return `${getTabLabel('subtitles')} › ${t('subtitles.videoExportBreadcrumb', { defaultValue: 'Export Video' })}`;
        }
      }
      if (loc.tab !== 'settings') {
        return getTabLabel(loc.tab);
      }
      const sTab = loc.settingsTab ?? DEFAULT_SETTINGS_TAB;
      const base = `${t('nav.settings')} › ${t(`nav.settingsTabs.${sTab}`)}`;
      if (sTab !== 'plugins') {
        return base;
      }
      if (loc.pluginSubTab === 'marketplace') {
        return `${base} › ${t('plugin.tabMarketplace')}`;
      }
      if (loc.selectedPluginName || loc.selectedPluginKey) {
        return `${base} › ${loc.selectedPluginName || loc.selectedPluginKey}`;
      }
      return base;
    },
    [getTabLabel, t]
  );

  const { currentLocation, pushLocation, topNavProps } = useTabHistory<NavLocation>({
    initialLocation: () => {
      let initialTab: AppTab = 'ocr';
      try {
        const saved = localStorage.getItem('ocr_active_tab');
        if (saved && isValidAppTab(saved)) {
          initialTab = saved;
        }
      } catch {}
      return normalizeNavLocation(initialTab);
    },
    isEqual: areNavLocationsEqual,
    maxEntries: MAX_TAB_HISTORY,
    formatLabel: formatLocationLabel,
    getIcon: getHistoryEntryIcon,
  });

  const activeTab: AppTab = currentLocation.tab;
  const { visitedTabs, prefetchTab, renderedTab, isTabPending } = useLazyTabCache<AppTab>({
    activeTab,
    loaders: TAB_PREFETCH_LOADERS,
    idleOrder: IDLE_PREFETCH_ORDER,
    idleStartDelayMs: 450,
    fallbackStepDelayMs: 180,
    prefetchedCache: prefetchedTabs,
    mountDelayMs: 65,
  });

  const lastSettingsLocationRef = useRef<NavLocation>({
    tab: 'settings',
    settingsTab: DEFAULT_SETTINGS_TAB,
  });

  useEffect(() => {
    if (currentLocation.tab === 'settings') {
      lastSettingsLocationRef.current = currentLocation;
    }
  }, [currentLocation]);

  const handleSelectTab = useCallback(
    (tab: AppTab) => {
      void prefetchTab(tab);
      if (currentLocation.tab === tab) {
        if (tab === 'subtitles' && currentLocation.subtitlesSubView && currentLocation.subtitlesSubView !== 'table') {
          pushLocation(normalizeNavLocation({ tab: 'subtitles' }));
        }
        return;
      }
      if (tab === 'settings') {
        pushLocation(normalizeNavLocation(lastSettingsLocationRef.current));
        return;
      }
      pushLocation(normalizeNavLocation({ tab }));
    },
    [currentLocation.subtitlesSubView, currentLocation.tab, prefetchTab, pushLocation]
  );

  const handleNavigateSubtitles = useCallback(
    (subView: SubtitlesSubView) => {
      pushLocation(
        normalizeNavLocation({
          tab: 'subtitles',
          subtitlesSubView: subView,
        })
      );
    },
    [pushLocation]
  );

  const handleNavigateSettings = useCallback(
    (next: {
      settingsTab: SettingsTabId;
      pluginSubTab?: PluginSubTabId;
      selectedPluginKey?: string | null;
      selectedPluginName?: string | null;
    }) => {
      pushLocation(
        normalizeNavLocation({
          tab: 'settings',
          settingsTab: next.settingsTab,
          pluginSubTab: next.pluginSubTab,
          selectedPluginKey: next.selectedPluginKey,
          selectedPluginName: next.selectedPluginName,
        })
      );
    },
    [pushLocation]
  );

  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isLogViewerOpen, setIsLogViewerOpen] = useState(false);
  const [logViewerFilter, setLogViewerFilter] = useState<LogLevel | 'all' | 'backend'>('all');
  const [errorCount, setErrorCount] = useState<number>(() => logger.getErrorCount());
  const [ocrStatus, setOcrStatus] = useState<string>('');
  const [ocrPreloadedText, setOcrPreloadedText] = useState<string | null>(null);
  const [pendingExplainRequest, setPendingExplainRequest] = useState<ExplainNuanceRequest | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && (window as unknown as { __logStage?: (s: string, d?: string) => void }).__logStage) {
      (window as unknown as { __logStage: (s: string, d?: string) => void }).__logStage('APP_COMPONENT_MOUNTED', 'App component mounted');
    }
    logger.init();

    const unsub = logger.subscribe(() => {
      setErrorCount(logger.getErrorCount());
    });

    return () => {
      unsub();
    };
  }, []);

  useGlobalShortcuts(
    useMemo(
      () => [
        {
          combo: 'Mod+Shift+L',
          allowInInputs: true,
          handler: () => setIsLogViewerOpen((prev) => !prev),
        },
        {
          combo: 'Mod+Shift+P',
          allowInInputs: true,
          handler: () => setIsCommandPaletteOpen((prev) => !prev),
        },
      ],
      []
    )
  );

  useEffect(() => {
    let title = 'Visiglot';
    if (activeTab === 'ocr') {
      title = ocrStatus ? `Visiglot — ${ocrStatus}` : 'Visiglot';
    } else if (activeTab === 'subtitles') {
      title = `Visiglot — ${t('nav.subtitles')}`;
    } else if (activeTab === 'audiobooks') {
      title = `Visiglot — ${t('nav.audiobooks')}`;
    } else if (activeTab === 'chat') {
      title = `Visiglot — ${t('nav.chat')}`;
    } else if (activeTab === 'benchmarks') {
      title = `Visiglot — ${t('nav.benchmarks')}`;
    } else if (activeTab === 'history') {
      title = `Visiglot — ${t('nav.history')}`;
    } else if (activeTab === 'settings') {
      const sectionLabel = t(`nav.settingsTabs.${currentLocation.settingsTab ?? DEFAULT_SETTINGS_TAB}`);
      title = `Visiglot — ${t('nav.settings')} › ${sectionLabel}`;
    }
    api.setWindowTitle(title);
  }, [activeTab, currentLocation.settingsTab, ocrStatus, t]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem('ocr_active_tab', activeTab);
      } catch {}
    }, 150);
    return () => window.clearTimeout(timer);
  }, [activeTab]);

  const [settings, setSettings] = useState<AppSettings>(() => createInitialSettingsWithCachedUi());
  const settingsLoadedRef = useRef(false);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [showWhatsNewModal, setShowWhatsNewModal] = useState(false);
  const appUpdater = useAppUpdater();

  const handleUpdateThemeUi = useCallback((nextUi: AppSettings['ui']) => {
    saveCachedUiSettings(nextUi);
    setSettings((prev) => {
      const updated: AppSettings = { ...prev, ui: nextUi };
      if (settingsLoadedRef.current) {
        api.saveSettings(updated).catch(() => {});
      }
      return updated;
    });
  }, []);

  const { resolvedTheme: theme, toggleTheme: handleToggleTheme } = useAppTheme({
    ui: settings.ui,
    storagePrefix: 'ocr_',
    defaultPresetId: 'coral',
    onUpdateUi: handleUpdateThemeUi,
  });

  const [history, setHistory] = useState<PersistentHistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem('visiglot_history') || localStorage.getItem('ocr_translator_history');
      return saved ? (JSON.parse(saved) as PersistentHistoryItem[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    let cancelled = false;
    void loadPersistentHistory().then((loaded) => {
      if (cancelled || loaded.length === 0) return;
      setHistory((prev) => {
        if (prev.length === 0) return loaded;
        const seen = new Set(prev.map((item) => item.id));
        const extra = loaded.filter((item) => !seen.has(item.id));
        if (extra.length > 0) {
          return [...prev, ...extra].slice(0, MAX_PERSISTENT_HISTORY_ITEMS);
        }
        const loadedById = new Map(loaded.map((l) => [l.id, l]));
        let changed = false;
        const merged = prev.map((item) => {
          if (item.thumbnail_base64) return item;
          const idbMatch = loadedById.get(item.id);
          if (idbMatch?.thumbnail_base64) {
            changed = true;
            return { ...item, thumbnail_base64: idbMatch.thumbnail_base64 };
          }
          return item;
        });
        return changed ? merged : prev;
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        settingsLoadedRef.current = true;
        saveCachedUiSettings(s.ui);
        setSettings((prev) => ({
          ...prev,
          ...s,
          llm: s.llm || prev.llm,
          tts: s.tts ? { ...prev.tts, ...s.tts } : prev.tts,
        }));
        if (s.ui?.onboarding_completed === false) {
          setShowOnboardingModal(true);
        } else if (s.ui?.last_seen_version && s.ui.last_seen_version !== VISIGLOT_APP_VERSION) {
          setShowWhatsNewModal(true);
        }
      })
      .catch((err) => {
        settingsLoadedRef.current = true;
        logger.error('Settings', 'Failed to load settings', err);
      });
  }, []);

  useEffect(() => {
    soundEffects.setEnabled(settings.ui?.sound_cues_enabled ?? true);
  }, [settings.ui?.sound_cues_enabled]);

  useEffect(() => {
    let unlistenFn: UnlistenFn | null = null;
    listen('settings-updated-from-backend', () => {
      api
        .getSettings()
        .then((s) => {
          saveCachedUiSettings(s.ui);
          setSettings((prev) => ({
            ...prev,
            ...s,
            llm: s.llm || prev.llm,
            tts: s.tts ? { ...prev.tts, ...s.tts } : prev.tts,
          }));
        })
        .catch(() => {});
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });
    return () => {
      unlistenFn?.();
    };
  }, []);

  useEffect(() => {
    const onLangChanged = (lng: string) => {
      const norm = normalizeLocale(lng);
      api
        .getSettings()
        .then((latest) => {
          if (!latest?.ui || latest.ui.app_language === norm) return;
          const next: AppSettings = {
            ...latest,
            ui: {
              ...latest.ui,
              app_language: norm,
            },
          };
          saveCachedUiSettings(next.ui);
          setSettings(next);
          return api.saveSettings(next);
        })
        .catch(() => {});
    };
    i18n.on('languageChanged', onLangChanged);
    return () => {
      i18n.off('languageChanged', onLangChanged);
    };
  }, [i18n]);

  useEffect(() => {
    let unlistenFn: UnlistenFn | null = null;
    listen('trigger-global-capture', () => {
      handleSelectTab('ocr');
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, [handleSelectTab]);

  useEffect(() => {
    let unlistenFn: UnlistenFn | null = null;
    listen('trigger-dictation-toggle', () => {
      handleSelectTab('ocr');
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, [handleSelectTab]);

  const handleAddHistory = useCallback(
    (item: OcrItemHistory) => {
      const newItem: PersistentHistoryItem = {
        id: generateStableId('hist'),
        timestamp: new Date().toLocaleString(),
        type: item.type,
        source_text: item.source_text,
        translated_text: item.translated_text,
        provider: item.provider,
        source_lang: item.source_lang,
        target_lang: item.target_lang,
        ...(item.thumbnail_base64 ? { thumbnail_base64: item.thumbnail_base64 } : {}),
      };

      setHistory((prev) => {
        const updated = [newItem, ...prev].slice(0, MAX_PERSISTENT_HISTORY_ITEMS);
        scheduleSavePersistentHistory(updated);
        return updated;
      });

      showToast(t('history.addedToHistory'), 'success');
    },
    [showToast, t]
  );

  useEffect(() => {
    let unlistenFn: UnlistenFn | null = null;
    listen<{
      original: string;
      translated: string;
      provider: string;
      sourceLang: string;
      targetLang: string;
    }>('selection-replaced', (event) => {
      soundEffects.playSuccessChime();
      handleAddHistory({
        type: 'ocr',
        source_text: event.payload.original,
        translated_text: event.payload.translated,
        provider: `${event.payload.provider} (Replace)`,
        source_lang: event.payload.sourceLang,
        target_lang: event.payload.targetLang,
      });
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, [handleAddHistory]);

  useEffect(() => {
    let unlistenFn: UnlistenFn | null = null;
    listen<ClipboardCapturedPayload>('clipboard-text-captured', (event) => {
      const { text, autoTranslate } = event.payload;
      if (text) {
        showToast(
          autoTranslate
            ? t('ocr.clipboardCapturedAutoToast', {
                count: text.length,
                defaultValue: `Clipboard: captured ${text.length} chars (auto-translate)`,
              })
            : t('ocr.clipboardCapturedToast', {
                count: text.length,
                defaultValue: `Clipboard: captured ${text.length} chars`,
              }),
          'info'
        );
      }
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, [showToast, t]);

  const handleUpdateSettings = useCallback((newSettings: AppSettings) => {
    if (!settingsLoadedRef.current) {
      return;
    }
    saveCachedUiSettings(newSettings.ui);
    setSettings(newSettings);
    api.saveSettings(newSettings).catch((err) => {
      logger.error('Settings', 'Failed to save settings', err);
    });
  }, []);

  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const handleQuickAddGlossary = useCallback(
    (draft: QuickGlossaryDraft): GlossaryEntry[] | null => {
      const currentSettings = settingsRef.current;
      const result = applyGlossaryUpsertToSettings(currentSettings, draft);
      if (!result) return null;

      setSettings(result.settings);
      api.saveSettings(result.settings).catch((err) => {
        logger.error('Glossary', 'Failed to save quick glossary entry', err);
      });
      showToast(
        t(result.updated ? 'quickGlossary.updatedToast' : 'quickGlossary.savedToast', {
          source: result.entry.source,
          target: result.entry.target,
        }),
        'success'
      );
      return result.entries;
    },
    [showToast, t]
  );

  const handleApplyLanguagePreset = useCallback(
    (preset: LanguagePreset) => {
      setSettings((prev) => {
        const updated: AppSettings = {
          ...prev,
          translation: {
            ...prev.translation,
            source_language: preset.from,
            target_language: preset.to,
          },
        };
        api.saveSettings(updated).catch((err) => {
          logger.error('Settings', 'Failed to save preset settings', err);
        });
        return updated;
      });
      handleSelectTab('ocr');
      showToast(
        t('commandPalette.presetAppliedToast', {
          label: preset.label,
          defaultValue: 'Applied language preset: {{label}}',
        }),
        'success'
      );
    },
    [handleSelectTab, showToast, t]
  );

  const handleClearHistory = useCallback(() => {
    setHistory([]);
    void clearPersistentHistory();
    showToast(t('history.clearedHistory'), 'info');
  }, [showToast, t]);

  const handleDeleteHistoryItem = useCallback(
    (id: string) => {
      setHistory((prev) => {
        const updated = prev.filter((item) => item.id !== id);
        scheduleSavePersistentHistory(updated);
        return updated;
      });
      showToast(t('history.deleteItem'), 'info');
    },
    [showToast, t]
  );

  const handleDeleteBatchHistoryItems = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      setHistory((prev) => {
        const updated = prev.filter((item) => !idSet.has(item.id));
        scheduleSavePersistentHistory(updated);
        return updated;
      });
      showToast(t('history.batchDeleted', { count: ids.length }), 'info');
    },
    [showToast, t]
  );

  const handleToggleFavorite = useCallback((id: string) => {
    setHistory((prev) => {
      const updated = prev.map((item) =>
        item.id === id ? { ...item, is_favorite: !item.is_favorite } : item
      );
      scheduleSavePersistentHistory(updated);
      return updated;
    });
  }, []);

  const handleUpdateHistoryTags = useCallback((id: string, tags: string[]) => {
    setHistory((prev) => {
      const updated = prev.map((item) => (item.id === id ? { ...item, tags } : item));
      scheduleSavePersistentHistory(updated);
      return updated;
    });
  }, []);

  const handleRestoreHistoryItem = useCallback(
    (item: HistoryItem, index?: number) => {
      setHistory((prev) => {
        let updated: PersistentHistoryItem[];
        if (typeof index === 'number' && index >= 0 && index <= prev.length) {
          updated = [...prev.slice(0, index), item, ...prev.slice(index)];
        } else {
          updated = [item, ...prev];
        }
        scheduleSavePersistentHistory(updated);
        return updated;
      });
      showToast(t('history.restoredItem'), 'success');
    },
    [showToast, t]
  );

  const handleRestoreBatchHistoryItems = useCallback(
    (items: HistoryItem[]) => {
      setHistory((prev) => {
        const currentIds = new Set(prev.map((i) => i.id));
        const toAdd = items.filter((i) => !currentIds.has(i.id));
        const updated = [...toAdd, ...prev];
        scheduleSavePersistentHistory(updated);
        return updated;
      });
      showToast(t('history.restoredItem'), 'success');
    },
    [showToast, t]
  );

  const handleSelectForOcr = useCallback(
    (text: string) => {
      setOcrPreloadedText(text);
      handleSelectTab('ocr');
    },
    [handleSelectTab]
  );

  const handleClearInitialOcrText = useCallback(() => {
    setOcrPreloadedText(null);
  }, []);

  const handleOpenLogViewer = useCallback(() => {
    setIsLogViewerOpen(true);
    setLogViewerFilter('all');
  }, []);

  const handleNavigateSettingsTab = useCallback(() => {
    handleSelectTab('settings');
  }, [handleSelectTab]);

  const handleAddHistoryToBenchmark = useCallback(
    async (item: HistoryItem) => {
      const {
        buildCustomSceneFromHistoryItem,
        saveUserCustomScene,
        exportAllMeasuredBenchmarksJson,
      } = await import('./services/benchmarkEngine');
      const scene = buildCustomSceneFromHistoryItem(item);
      saveUserCustomScene(scene);
      const currentSettings = settingsRef.current;
      if (currentSettings) {
        const nextConfigs = {
          ...currentSettings.plugin_configs,
          visiglot_measured_benchmarks: {
            json: exportAllMeasuredBenchmarksJson(),
          },
        };
        handleUpdateSettings({
          ...currentSettings,
          plugin_configs: nextConfigs,
        });
      }
      showToast(t('history.addedToBenchmark'), 'success');
    },
    [handleUpdateSettings, showToast, t]
  );

  const handlePrefetchSettings = useCallback(() => {
    void prefetchTab('settings');
  }, [prefetchTab]);

  const handleAskAiExplain = useCallback(
    (req: Omit<ExplainNuanceRequest, 'id'>) => {
      setPendingExplainRequest({
        ...req,
        id: generateStableId('explain'),
      });
      handleSelectTab('chat');
    },
    [handleSelectTab]
  );

  const handleConsumeExplainRequest = useCallback(() => {
    setPendingExplainRequest(null);
  }, []);

  const topBreadcrumbs = useMemo<TopNavigationBreadcrumb[]>(() => {
    if (
      activeTab === 'subtitles' &&
      currentLocation.subtitlesSubView &&
      currentLocation.subtitlesSubView !== 'table'
    ) {
      return [
        {
          label: getTabLabel('subtitles'),
          onClick: () => handleNavigateSubtitles('table'),
        },
        {
          label:
            currentLocation.subtitlesSubView === 'manual-input'
              ? t('subtitles.manualCorrectionBreadcrumb', { defaultValue: 'Correction' })
              : currentLocation.subtitlesSubView === 'video-export'
                ? t('subtitles.videoExportBreadcrumb', { defaultValue: 'Export Video' })
                : t('subtitles.videoExtractBreadcrumb', { defaultValue: 'Video tracks' }),
        },
      ];
    }

    if (activeTab !== 'settings') {
      return [{ label: getTabLabel(activeTab) }];
    }

    const activeSettingsTab = currentLocation.settingsTab ?? DEFAULT_SETTINGS_TAB;
    const crumbs: TopNavigationBreadcrumb[] = [
      {
        label: getTabLabel('settings'),
        onClick: () => handleNavigateSettings({ settingsTab: DEFAULT_SETTINGS_TAB }),
      },
    ];

    if (
      activeSettingsTab === 'plugins' &&
      (currentLocation.pluginSubTab === 'marketplace' || currentLocation.selectedPluginKey)
    ) {
      crumbs.push({
        label: t('nav.settingsTabs.plugins'),
        icon: getSettingsTabIcon('plugins', 13),
        onClick: () =>
          handleNavigateSettings({
            settingsTab: 'plugins',
            pluginSubTab: 'installed',
            selectedPluginKey: null,
            selectedPluginName: null,
          }),
      });
      crumbs.push({
        label:
          currentLocation.pluginSubTab === 'marketplace'
            ? t('plugin.tabMarketplace')
            : currentLocation.selectedPluginName || currentLocation.selectedPluginKey || '',
      });
    } else {
      crumbs.push({
        label: t(`nav.settingsTabs.${activeSettingsTab}`),
        icon: getSettingsTabIcon(activeSettingsTab, 13),
      });
    }

    return crumbs;
  }, [
    activeTab,
    currentLocation.pluginSubTab,
    currentLocation.selectedPluginKey,
    currentLocation.selectedPluginName,
    currentLocation.settingsTab,
    currentLocation.subtitlesSubView,
    getSettingsTabIcon,
    getTabLabel,
    handleNavigateSettings,
    handleNavigateSubtitles,
    t,
  ]);

  const sidebarNavItems = useMemo<SidebarNavItem<AppTab>[]>(
    () => [
      { id: 'ocr', label: t('nav.ocr'), icon: <Camera size={18} />, testId: 'sidebar-nav-ocr' },
      {
        id: 'subtitles',
        label: t('nav.subtitles'),
        icon: <Subtitles size={18} />,
        testId: 'sidebar-nav-subtitles',
      },
      {
        id: 'audiobooks',
        label: t('nav.audiobooks'),
        icon: <BookHeadphones size={18} />,
        testId: 'sidebar-nav-audiobooks',
      },
      { id: 'chat', label: t('nav.chat'), icon: <Bot size={18} />, testId: 'sidebar-nav-chat' },
      {
        id: 'benchmarks',
        label: t('nav.benchmarks'),
        icon: <BarChart3 size={18} />,
        testId: 'sidebar-nav-benchmarks',
      },
      {
        id: 'history',
        label: t('nav.history'),
        icon: <HistoryIcon size={18} />,
        badge: history.length > 0 ? history.length : null,
        testId: 'sidebar-nav-history',
      },
    ],
    [history.length, t]
  );

  return (
    <AppShell<AppTab>
      theme={theme}
      brandLogo={<AppLogo className="sidebar-logo-img" size={22} />}
      brandSubtitle={t('nav.brandSubtitle')}
      onBrandClick={() => handleSelectTab('ocr')}
      sidebarStoragePrefix="ocr_"
      navItems={sidebarNavItems}
      activeNavId={activeTab}
      onSelectNav={handleSelectTab}
      onPrefetchNav={prefetchTab}
      topBar={
        <TopNavigation
          brandTitle={t('nav.brandTitle')}
          brandSubtitle={t('nav.brandSubtitle')}
          onBrandClick={() => handleSelectTab('ocr')}
          activeIcon={getTabIcon(activeTab, 15)}
          breadcrumbs={topBreadcrumbs}
          {...topNavProps}
          rightActions={
            <button
              type="button"
              data-testid="open-command-palette-btn"
              onClick={() => setIsCommandPaletteOpen(true)}
              onMouseEnter={prefetchCommandPalette}
              onFocus={prefetchCommandPalette}
              title={t('commandPalette.triggerTooltip', {
                defaultValue: 'Command Palette (Ctrl+Shift+P)',
              })}
              aria-label={t('commandPalette.triggerTooltip', {
                defaultValue: 'Command Palette (Ctrl+Shift+P)',
              })}
              className="h-7 px-2 rounded-lg bg-[var(--control-bg)]/80 hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <Search size={13} className="text-[var(--accent)] shrink-0" />
              <span className="hidden md:inline">
                {t('commandPalette.triggerLabel', { defaultValue: 'Jump' })}
              </span>
              <kbd className="hidden lg:inline px-1 py-0.5 rounded bg-[var(--panel)] border border-[var(--border)] font-mono text-[9.5px] leading-none text-[var(--fg-dim)]">
                {i18n.language.startsWith('de') ? 'Strg+Umschalt+P' : 'Ctrl+Shift+P'}
              </kbd>
            </button>
          }
        />
      }
      footerSlot={(isEffectiveCollapsed) => (
        <SidebarFooterActions
          theme={theme}
          isEffectiveCollapsed={isEffectiveCollapsed}
          ui={settings.ui}
          onToggleTheme={handleToggleTheme}
          onOpenLogs={() => {
            setIsLogViewerOpen(true);
            setLogViewerFilter('all');
          }}
          errorCount={errorCount}
          onOpenSettings={() => handleSelectTab('settings')}
          onPrefetchSettings={handlePrefetchSettings}
          isSettingsActive={activeTab === 'settings'}
        />
      )}
      toast={toast}
      onDismissToast={dismissToast}
      toastExtraActions={(currentToast) =>
        currentToast.type === 'error' ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsLogViewerOpen(true);
              setLogViewerFilter('error');
            }}
            className="px-2 py-0.5 rounded text-[11px] font-medium bg-[var(--bg)] hover:bg-[var(--card-bg)] border border-[var(--border)] text-[var(--fg)] flex items-center gap-1 transition-colors"
            title={t('nav.openLogsErrorTitle', { defaultValue: 'Open event log to inspect error details' })}
          >
            <ScrollText size={11} />
            <span>{t('nav.logs', { defaultValue: 'Logs' })}</span>
          </button>
        ) : null
      }
      modalsSlot={
        <>
          {isCommandPaletteOpen && (
            <Suspense fallback={null}>
              <AppCommandPalette
                isOpen={isCommandPaletteOpen}
                onClose={() => setIsCommandPaletteOpen(false)}
                theme={theme}
                onSelectTab={handleSelectTab}
                onNavigateSettings={handleNavigateSettings}
                onToggleTheme={handleToggleTheme}
                onOpenLogs={() => {
                  setIsLogViewerOpen(true);
                  setLogViewerFilter('all');
                }}
                onApplyLanguagePreset={handleApplyLanguagePreset}
              />
            </Suspense>
          )}
          {isLogViewerOpen && (
            <LogViewerModal
              isOpen={isLogViewerOpen}
              onClose={() => setIsLogViewerOpen(false)}
              initialFilter={logViewerFilter}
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
                settings={settings}
                onSavePatch={async (patch) => {
                  const next: AppSettings = {
                    ...settings,
                    ...patch,
                    speech: patch.speech ? { ...settings.speech, ...patch.speech } : settings.speech,
                    ui: {
                      ...settings.ui,
                      ...(patch.ui || {}),
                      onboarding_completed: true,
                      last_seen_version: VISIGLOT_APP_VERSION,
                    },
                  };
                  saveCachedUiSettings(next.ui);
                  setSettings(next);
                  await api.saveSettings(next).catch(() => {});
                }}
                onClose={() => setShowOnboardingModal(false)}
              />
            </Suspense>
          )}
          {showWhatsNewModal && (
            <Suspense fallback={null}>
              <WhatsNewModal
                isOpen={showWhatsNewModal}
                appVersion={VISIGLOT_APP_VERSION}
                onClose={() => {
                  setShowWhatsNewModal(false);
                  if (settings.ui?.last_seen_version !== VISIGLOT_APP_VERSION) {
                    const next: AppSettings = {
                      ...settings,
                      ui: {
                        ...settings.ui,
                        last_seen_version: VISIGLOT_APP_VERSION,
                      },
                    };
                    saveCachedUiSettings(next.ui);
                    setSettings(next);
                    void api.saveSettings(next).catch(() => {});
                  }
                }}
              />
            </Suspense>
          )}
        </>
      }
    >
      <main className="flex-1 min-h-0 overflow-hidden flex flex-col relative">
        {isTabPending && <div className="tab-transition-indicator" aria-hidden="true" />}
        <AppErrorBoundary variant="embedded" resetKey={renderedTab} appTitle={t('nav.brandTitle')}>
          <KeepAliveTabPanel
            mounted={visitedTabs.has('ocr')}
            active={renderedTab === 'ocr'}
            className="flex-1 h-full min-h-0 flex flex-col"
            fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}
          >
            <OcrView
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onAddHistory={handleAddHistory}
              onQuickAddGlossary={handleQuickAddGlossary}
              onAskAiExplain={handleAskAiExplain}
              onStatusChange={setOcrStatus}
              initialOcrText={ocrPreloadedText}
              onClearInitialOcrText={handleClearInitialOcrText}
              onShowToast={showToast}
              onOpenLogViewer={handleOpenLogViewer}
            />
          </KeepAliveTabPanel>

          <KeepAliveTabPanel
            mounted={visitedTabs.has('subtitles')}
            active={renderedTab === 'subtitles'}
            className="flex-1 h-full min-h-0 flex flex-col"
            fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}
          >
            <SubtitleView
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              isActive={renderedTab === 'subtitles'}
              subtitlesSubView={currentLocation.subtitlesSubView}
              onNavigateSubView={handleNavigateSubtitles}
              onGoBack={topNavProps.onGoBack}
              onAskAiExplain={handleAskAiExplain}
            />
          </KeepAliveTabPanel>

          <KeepAliveTabPanel
            mounted={visitedTabs.has('audiobooks')}
            active={renderedTab === 'audiobooks'}
            className="flex-1 h-full min-h-0 flex flex-col"
            fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}
          >
            <AudiobookView
              settings={settings}
              isActive={renderedTab === 'audiobooks'}
              onShowToast={showToast}
              onOpenTtsSettings={() => handleNavigateSettings({ settingsTab: 'tts' })}
              onSettingsUpdated={(next) => setSettings(next)}
            />
          </KeepAliveTabPanel>

          <KeepAliveTabPanel
            mounted={visitedTabs.has('chat')}
            active={renderedTab === 'chat'}
            className="flex-1 h-full min-h-0 flex flex-col"
            fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}
          >
            <ChatView
              settings={settings}
              pendingExplainRequest={pendingExplainRequest}
              onConsumeExplainRequest={handleConsumeExplainRequest}
              onQuickAddGlossary={handleQuickAddGlossary}
            />
          </KeepAliveTabPanel>

          <KeepAliveTabPanel
            mounted={visitedTabs.has('benchmarks')}
            active={renderedTab === 'benchmarks'}
            className="flex-1 h-full min-h-0 flex flex-col"
            fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}
          >
            <BenchmarkView
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onShowToast={showToast}
              onNavigateSettings={handleNavigateSettingsTab}
              onOpenModelCenter={() => handleNavigateSettings({ settingsTab: 'models' })}
            />
          </KeepAliveTabPanel>

          <KeepAliveTabPanel
            mounted={visitedTabs.has('history')}
            active={renderedTab === 'history'}
            className="flex-1 h-full min-h-0 flex flex-col"
            fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}
          >
            <HistoryView
              history={history}
              onClearHistory={handleClearHistory}
              onDeleteItem={handleDeleteHistoryItem}
              onDeleteBatchItems={handleDeleteBatchHistoryItems}
              onSelectForOcr={handleSelectForOcr}
              onToggleFavorite={handleToggleFavorite}
              onUpdateTags={handleUpdateHistoryTags}
              onRestoreItem={handleRestoreHistoryItem}
              onRestoreBatchItems={handleRestoreBatchHistoryItems}
              onQuickAddGlossary={handleQuickAddGlossary}
              onAskAiExplain={handleAskAiExplain}
              isActive={renderedTab === 'history'}
              onAddToBenchmark={handleAddHistoryToBenchmark}
            />
          </KeepAliveTabPanel>

          <KeepAliveTabPanel
            mounted={visitedTabs.has('settings')}
            active={renderedTab === 'settings'}
            className="flex-1 h-full min-h-0 flex flex-col"
            fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}
          >
            <SettingsView
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              history={history}
              onImportHistoryItems={handleRestoreBatchHistoryItems}
              activeTab={currentLocation.settingsTab ?? DEFAULT_SETTINGS_TAB}
              pluginSubTab={currentLocation.pluginSubTab ?? 'installed'}
              selectedPluginKey={currentLocation.selectedPluginKey ?? null}
              onNavigate={handleNavigateSettings}
              onOpenLogViewer={handleOpenLogViewer}
            />
          </KeepAliveTabPanel>
        </AppErrorBoundary>
      </main>
      <GlobalTaskCapsule activeTab={renderedTab} onJumpToTab={handleSelectTab} />
      <UpdateNotificationBanner
        updateState={appUpdater.updateState}
        dismissedVersion={settings.ui?.dismissed_update_version}
        applying={appUpdater.applying}
        onDownload={() => {
          void appUpdater.downloadUpdate();
        }}
        onRestart={() => {
          void appUpdater.restartToApply();
        }}
        onLater={(version) => {
          void appUpdater.dismissUpdate(version);
          setSettings((prev) => ({
            ...prev,
            ui: { ...prev.ui, dismissed_update_version: version },
          }));
        }}
      />
    </AppShell>
  );
}

export default App;
