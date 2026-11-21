import { useState, useEffect, useRef, useCallback, useMemo, startTransition, Suspense, type PointerEvent as ReactPointerEvent, type SyntheticEvent } from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import {
  Camera,
  Subtitles,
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
  ShoppingBag,
  Search,
} from 'lucide-react';
import type { AppSettings, ClipboardCapturedPayload, GlossaryEntry, HistoryItem } from './types';
import { upsertGlossaryEntry, type QuickGlossaryDraft } from './utils/glossary';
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
  SidebarFooterActions,
  TopNavigation,
  LogViewerModal,
  AppErrorBoundary,
  lazyWithRetry,
  soundEffects,
  useAppTheme,
  useGlobalShortcuts,
  useToast,
  type SidebarNavItem,
  type TopNavigationBreadcrumb,
  type TopNavigationHistoryEntry,
} from './shared-ui';
import type { OcrItemHistory } from './components/ocr/OcrView';
import {
  type AppTab,
  type NavLocation,
  type SettingsTabId,
  type PluginSubTabId,
  DEFAULT_SETTINGS_TAB,
  isValidAppTab,
  createInitialTabHistory,
  pushTabHistory,
  getCurrentLocation,
  goBack as goBackHistory,
  goForward as goForwardHistory,
  jumpToHistoryIndex,
  getBackHistoryEntries,
  getForwardHistoryEntries,
  canGoBack as canGoBackHistory,
  canGoForward as canGoForwardHistory,
  type TabHistoryState,
} from './utils/tabHistory';
import { useTranslation } from './i18n';
import { AppLogo } from './components/common/AppLogo';
import { createDefaultAppSettings } from './utils/settings';
import { type ThemePresetId } from './utils/themeEngine';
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

const loadOcrView = () =>
  import('./components/ocr/OcrView').then((m) => ({ default: m.OcrView }));
const loadSubtitleView = () =>
  import('./components/subtitles/SubtitleView').then((m) => ({ default: m.SubtitleView }));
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
  chat: loadChatView,
  history: loadHistoryView,
  settings: loadSettingsView,
  benchmarks: loadBenchmarkView,
};

const IDLE_PREFETCH_ORDER: readonly AppTab[] = [
  'history',
  'chat',
  'subtitles',
  'settings',
  'benchmarks',
  'ocr',
];

const prefetchedTabs = new Set<AppTab>();

function prefetchTabChunk(tab: AppTab): Promise<unknown> {
  if (prefetchedTabs.has(tab)) return Promise.resolve();
  prefetchedTabs.add(tab);
  return TAB_PREFETCH_LOADERS[tab]().catch(() => {
    prefetchedTabs.delete(tab);
  });
}

function resolveSidebarNavButton(
  target: HTMLElement | null
): { tab: AppTab; button: HTMLElement } | null {
  if (!target) return null;
  const navBtn = target.closest<HTMLElement>('[data-testid^="sidebar-nav-"]');
  if (navBtn) {
    const tabCandidate = navBtn.getAttribute('data-testid')?.slice('sidebar-nav-'.length);
    if (tabCandidate && isValidAppTab(tabCandidate)) {
      return { tab: tabCandidate, button: navBtn };
    }
    return null;
  }
  const footer = target.closest<HTMLElement>('.sidebar-footer');
  if (footer) {
    const footerItem = target.closest<HTMLElement>('.sidebar-nav-item');
    const footerItems = footer.querySelectorAll('.sidebar-nav-item');
    if (footerItem && footerItems.length > 0 && footerItem === footerItems[footerItems.length - 1]) {
      return { tab: 'settings', button: footerItem };
    }
  }
  return null;
}

const OcrView = lazyWithRetry(loadOcrView, {
  label: 'OcrView',
  reloadPath: '/src/components/ocr/OcrView.tsx',
});
const SubtitleView = lazyWithRetry(loadSubtitleView, {
  label: 'SubtitleView',
  reloadPath: '/src/components/subtitles/SubtitleView.tsx',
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
  const [tabHistoryState, setTabHistoryState] = useState<TabHistoryState>(() => {
    let initialTab: AppTab = 'ocr';
    try {
      const saved = localStorage.getItem('ocr_active_tab');
      if (saved && isValidAppTab(saved)) {
        initialTab = saved;
      }
    } catch {}
    return createInitialTabHistory(initialTab);
  });

  const currentLocation = getCurrentLocation(tabHistoryState);
  const activeTab: AppTab = currentLocation.tab;
  const [visitedTabs, setVisitedTabs] = useState<Set<AppTab>>(() => new Set<AppTab>([activeTab]));

  useEffect(() => {
    if (visitedTabs.has(activeTab)) return;
    startTransition(() => {
      setVisitedTabs((prev) => {
        if (prev.has(activeTab)) return prev;
        const next = new Set(prev);
        next.add(activeTab);
        return next;
      });
    });
  }, [activeTab, visitedTabs]);

  useEffect(() => {
    const lifecycle = { cancelled: false };
    let startTimerId: number | null = null;
    let stepTimerId: number | null = null;
    let idleId: number | null = null;
    let idx = 0;

    const scheduleNext = () => {
      if (lifecycle.cancelled) return;
      while (idx < IDLE_PREFETCH_ORDER.length && prefetchedTabs.has(IDLE_PREFETCH_ORDER[idx])) {
        idx += 1;
      }
      if (idx >= IDLE_PREFETCH_ORDER.length) return;
      const nextTab = IDLE_PREFETCH_ORDER[idx];
      idx += 1;

      const runStep = () => {
        if (lifecycle.cancelled) return;
        void prefetchTabChunk(nextTab).finally(() => {
          if (!lifecycle.cancelled) {
            scheduleNext();
          }
        });
      };

      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(runStep, { timeout: 2000 });
      } else {
        stepTimerId = window.setTimeout(runStep, 180);
      }
    };

    startTimerId = window.setTimeout(scheduleNext, 450);

    return () => {
      lifecycle.cancelled = true;
      if (startTimerId !== null) window.clearTimeout(startTimerId);
      if (stepTimerId !== null) window.clearTimeout(stepTimerId);
      if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
    };
  }, []);

  const lastSettingsLocationRef = useRef<NavLocation>({
    tab: 'settings',
    settingsTab: DEFAULT_SETTINGS_TAB,
  });

  useEffect(() => {
    if (currentLocation.tab === 'settings') {
      lastSettingsLocationRef.current = currentLocation;
    }
  }, [currentLocation]);

  const handleSelectTab = useCallback((tab: AppTab) => {
    void prefetchTabChunk(tab);
    setTabHistoryState((prev) => {
      const current = getCurrentLocation(prev);
      if (current.tab === tab) {
        if (tab === 'subtitles' && current.subtitlesSubView && current.subtitlesSubView !== 'table') {
          return pushTabHistory(prev, { tab: 'subtitles' });
        }
        return prev;
      }
      if (tab === 'settings') {
        return pushTabHistory(prev, lastSettingsLocationRef.current);
      }
      return pushTabHistory(prev, { tab });
    });
  }, []);

  const handleNavigateSubtitles = useCallback(
    (subView: 'table' | 'manual-input' | 'video-extract') => {
      setTabHistoryState((prev) =>
        pushTabHistory(prev, {
          tab: 'subtitles',
          subtitlesSubView: subView,
        })
      );
    },
    []
  );

  const handleNavigateSettings = useCallback(
    (next: {
      settingsTab: SettingsTabId;
      pluginSubTab?: PluginSubTabId;
      selectedPluginKey?: string | null;
      selectedPluginName?: string | null;
    }) => {
      setTabHistoryState((prev) =>
        pushTabHistory(prev, {
          tab: 'settings',
          settingsTab: next.settingsTab,
          pluginSubTab: next.pluginSubTab,
          selectedPluginKey: next.selectedPluginKey,
          selectedPluginName: next.selectedPluginName,
        })
      );
    },
    []
  );

  const handleGoBack = useCallback(() => {
    setTabHistoryState((prev) => goBackHistory(prev));
  }, []);

  const handleGoForward = useCallback(() => {
    setTabHistoryState((prev) => goForwardHistory(prev));
  }, []);

  const handleJumpToHistoryIndex = useCallback((index: number) => {
    setTabHistoryState((prev) => jumpToHistoryIndex(prev, index));
  }, []);

  const canGoBack = canGoBackHistory(tabHistoryState);
  const canGoForward = canGoForwardHistory(tabHistoryState);
  const backEntriesRaw = useMemo(() => getBackHistoryEntries(tabHistoryState), [tabHistoryState]);
  const forwardEntriesRaw = useMemo(() => getForwardHistoryEntries(tabHistoryState), [tabHistoryState]);

  const { t } = useTranslation();
  const { toast, showToast, dismissToast } = useToast();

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

  const [settings, setSettings] = useState<AppSettings>(() => {
    let initialTheme: AppSettings['ui']['theme'] = 'dark';
    try {
      const saved = localStorage.getItem('ocr_theme');
      if (saved === 'light' || saved === 'dark' || saved === 'system') initialTheme = saved;
    } catch {}

    let initialPreset: ThemePresetId = 'visiglot';
    try {
      const savedPreset = localStorage.getItem('ocr_theme_preset') as ThemePresetId;
      if (savedPreset) initialPreset = (savedPreset as string) === 'paper' ? 'visiglot' : savedPreset;
    } catch {}

    return createDefaultAppSettings({
      ui: {
        theme: initialTheme,
        theme_preset: initialPreset,
      },
    });
  });

  const handleUpdateThemeUi = useCallback((nextUi: AppSettings['ui']) => {
    setSettings((prev) => {
      const updated: AppSettings = { ...prev, ui: nextUi };
      api.saveSettings(updated).catch(() => {});
      return updated;
    });
  }, []);

  const { resolvedTheme: theme, toggleTheme: handleToggleTheme } = useAppTheme({
    ui: settings.ui,
    storagePrefix: 'ocr_',
    defaultPresetId: 'visiglot',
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
        setSettings((prev) => ({
          ...prev,
          ...s,
          llm: s.llm || prev.llm,
          tts: s.tts ? { ...prev.tts, ...s.tts } : prev.tts,
        }));
      })
      .catch((err) => console.error('Failed to load settings:', err));
  }, []);

  useEffect(() => {
    soundEffects.setEnabled(settings.ui?.sound_cues_enabled ?? true);
  }, [settings.ui?.sound_cues_enabled]);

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
    setSettings(newSettings);
    api.saveSettings(newSettings).catch((err) => {
      console.error('Failed to save settings:', err);
    });
  }, []);

  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const handleQuickAddGlossary = useCallback(
    (draft: QuickGlossaryDraft): GlossaryEntry[] | null => {
      const currentSettings = settingsRef.current;
      const result = upsertGlossaryEntry(currentSettings.translation.glossary_entries, draft);
      if (!result) return null;

      const updatedSettings: AppSettings = {
        ...currentSettings,
        translation: {
          ...currentSettings.translation,
          glossary_enabled: true,
          glossary_entries: result.entries,
        },
      };
      setSettings(updatedSettings);
      api.saveSettings(updatedSettings).catch((err) => {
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
          console.error('Failed to save preset settings:', err);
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

  const handleShellPrefetch = useCallback((e: SyntheticEvent<HTMLElement>) => {
    if (prefetchedTabs.size >= IDLE_PREFETCH_ORDER.length) return;
    const resolved = resolveSidebarNavButton(e.target as HTMLElement | null);
    if (resolved) {
      void prefetchTabChunk(resolved.tab);
    }
  }, []);

  const handleShellPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const resolved = resolveSidebarNavButton(e.target as HTMLElement | null);
      if (!resolved) return;
      if ((resolved.button as HTMLButtonElement).disabled) return;
      handleSelectTab(resolved.tab);
    },
    [handleSelectTab]
  );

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

  const getTabLabel = useCallback(
    (tab: AppTab): string => {
      switch (tab) {
        case 'ocr':
          return t('nav.ocr');
        case 'subtitles':
          return t('nav.subtitles');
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

  const formatLocationLabel = useCallback(
    (loc: NavLocation): string => {
      if (loc.tab === 'subtitles') {
        if (loc.subtitlesSubView === 'manual-input') {
          return `${getTabLabel('subtitles')} › ${t('subtitles.manualCorrectionBreadcrumb', { defaultValue: 'Correction' })}`;
        }
        if (loc.subtitlesSubView === 'video-extract') {
          return `${getTabLabel('subtitles')} › ${t('subtitles.videoExtractBreadcrumb', { defaultValue: 'Video tracks' })}`;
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

  const backEntries = useMemo<TopNavigationHistoryEntry[]>(
    () =>
      backEntriesRaw.map((item) => ({
        index: item.index,
        label: formatLocationLabel(item.location),
        icon: getLocationIcon(item.location, 14),
      })),
    [backEntriesRaw, formatLocationLabel, getLocationIcon]
  );

  const forwardEntries = useMemo<TopNavigationHistoryEntry[]>(
    () =>
      forwardEntriesRaw.map((item) => ({
        index: item.index,
        label: formatLocationLabel(item.location),
        icon: getLocationIcon(item.location, 14),
      })),
    [formatLocationLabel, forwardEntriesRaw, getLocationIcon]
  );

  const sidebarNavItems = useMemo<SidebarNavItem<AppTab>[]>(
    () => [
      { id: 'ocr', label: t('nav.ocr'), icon: <Camera size={18} />, testId: 'sidebar-nav-ocr' },
      {
        id: 'subtitles',
        label: t('nav.subtitles'),
        icon: <Subtitles size={18} />,
        testId: 'sidebar-nav-subtitles',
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
    <div
      className="contents"
      onMouseOver={handleShellPrefetch}
      onFocus={handleShellPrefetch}
      onPointerDown={handleShellPointerDown}
    >
    <AppShell<AppTab>
      theme={theme}
      brandLogo={<AppLogo className="sidebar-logo-img" size={22} />}
      brandSubtitle={t('nav.brandSubtitle')}
      onBrandClick={() => handleSelectTab('ocr')}
      sidebarStoragePrefix="ocr_"
      navItems={sidebarNavItems}
      activeNavId={activeTab}
      onSelectNav={handleSelectTab}
      topBar={
        <TopNavigation
          brandTitle={t('nav.brandTitle')}
          brandSubtitle={t('nav.brandSubtitle')}
          onBrandClick={() => handleSelectTab('ocr')}
          activeIcon={getTabIcon(activeTab, 15)}
          breadcrumbs={topBreadcrumbs}
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          onGoBack={handleGoBack}
          onGoForward={handleGoForward}
          onJumpToHistoryIndex={handleJumpToHistoryIndex}
          backEntries={backEntries}
          forwardEntries={forwardEntries}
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
                Ctrl+Shift+P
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
        </>
      }
    >
      <main className="flex-1 overflow-hidden flex flex-col relative">
        <AppErrorBoundary variant="embedded" resetKey={activeTab} appTitle={t('nav.brandTitle')}>
          {visitedTabs.has('ocr') && (
            <div
              className={`flex-1 h-full min-h-0 flex flex-col ${activeTab === 'ocr' ? '' : 'hidden'}`}
              style={{ display: activeTab === 'ocr' ? undefined : 'none' }}
            >
              <Suspense fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}>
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
              </Suspense>
            </div>
          )}

          {visitedTabs.has('subtitles') && (
            <div
              className={`flex-1 h-full min-h-0 flex flex-col ${activeTab === 'subtitles' ? '' : 'hidden'}`}
              style={{ display: activeTab === 'subtitles' ? undefined : 'none' }}
            >
              <Suspense fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}>
                <SubtitleView
                  settings={settings}
                  onUpdateSettings={handleUpdateSettings}
                  isActive={activeTab === 'subtitles'}
                  subtitlesSubView={currentLocation.subtitlesSubView}
                  onNavigateSubView={handleNavigateSubtitles}
                  onGoBack={handleGoBack}
                  onAskAiExplain={handleAskAiExplain}
                />
              </Suspense>
            </div>
          )}

          {visitedTabs.has('chat') && (
            <div
              className={`flex-1 h-full min-h-0 flex flex-col ${activeTab === 'chat' ? '' : 'hidden'}`}
              style={{ display: activeTab === 'chat' ? undefined : 'none' }}
            >
              <Suspense fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}>
                <ChatView
                  settings={settings}
                  pendingExplainRequest={pendingExplainRequest}
                  onConsumeExplainRequest={handleConsumeExplainRequest}
                  onQuickAddGlossary={handleQuickAddGlossary}
                />
              </Suspense>
            </div>
          )}

          {visitedTabs.has('benchmarks') && (
            <div
              className={`flex-1 h-full min-h-0 flex flex-col ${activeTab === 'benchmarks' ? '' : 'hidden'}`}
              style={{ display: activeTab === 'benchmarks' ? undefined : 'none' }}
            >
              <Suspense fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}>
                <BenchmarkView
                  settings={settings}
                  onUpdateSettings={handleUpdateSettings}
                  onShowToast={showToast}
                  onNavigateSettings={handleNavigateSettingsTab}
                />
              </Suspense>
            </div>
          )}

          {visitedTabs.has('history') && (
            <div
              className={`flex-1 h-full min-h-0 flex flex-col ${activeTab === 'history' ? '' : 'hidden'}`}
              style={{ display: activeTab === 'history' ? undefined : 'none' }}
            >
              <Suspense fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}>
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
                  isActive={activeTab === 'history'}
                  onAddToBenchmark={handleAddHistoryToBenchmark}
                />
              </Suspense>
            </div>
          )}

          {visitedTabs.has('settings') && (
            <div
              className={`flex-1 h-full min-h-0 flex flex-col ${activeTab === 'settings' ? '' : 'hidden'}`}
              style={{ display: activeTab === 'settings' ? undefined : 'none' }}
            >
              <Suspense fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}>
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
              </Suspense>
            </div>
          )}
        </AppErrorBoundary>
      </main>
    </AppShell>
    </div>
  );
}

export default App;
