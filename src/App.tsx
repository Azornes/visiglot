import { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react';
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
} from 'lucide-react';
import type { AppSettings, ClipboardCapturedPayload, HistoryItem } from './types';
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
  type SidebarNavItem,
  type TopNavigationBreadcrumb,
  type TopNavigationHistoryEntry,
  type ToastMessage,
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
import { applyThemeToDom, THEME_PRESETS, getPresetPalette, type ThemePresetId } from './utils/themeEngine';

const OcrView = lazyWithRetry(
  () => import('./components/ocr/OcrView').then((m) => ({ default: m.OcrView })),
  { label: 'OcrView', reloadPath: '/src/components/ocr/OcrView.tsx' }
);
const SubtitleView = lazyWithRetry(
  () => import('./components/subtitles/SubtitleView').then((m) => ({ default: m.SubtitleView })),
  { label: 'SubtitleView', reloadPath: '/src/components/subtitles/SubtitleView.tsx' }
);
const ChatView = lazyWithRetry(
  () => import('./components/chat/ChatView').then((m) => ({ default: m.ChatView })),
  { label: 'ChatView', reloadPath: '/src/components/chat/ChatView.tsx' }
);
const HistoryView = lazyWithRetry(
  () => import('./components/history/HistoryView').then((m) => ({ default: m.HistoryView })),
  { label: 'HistoryView', reloadPath: '/src/components/history/HistoryView.tsx' }
);
const SettingsView = lazyWithRetry(
  () => import('./components/settings/SettingsView').then((m) => ({ default: m.SettingsView })),
  { label: 'SettingsView', reloadPath: '/src/components/settings/SettingsView.tsx' }
);
const BenchmarkView = lazyWithRetry(
  () => import('./components/benchmarks/BenchmarkView').then((m) => ({ default: m.BenchmarkView })),
  { label: 'BenchmarkView', reloadPath: '/src/components/benchmarks/BenchmarkView.tsx' }
);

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
    setVisitedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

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

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('ocr_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {}
    return 'dark';
  });

  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [isLogViewerOpen, setIsLogViewerOpen] = useState(false);
  const [logViewerFilter, setLogViewerFilter] = useState<LogLevel | 'all' | 'backend'>('all');
  const [errorCount, setErrorCount] = useState<number>(() => logger.getErrorCount());
  const [ocrStatus, setOcrStatus] = useState<string>('Gotowy do pracy');
  const [ocrPreloadedText, setOcrPreloadedText] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && (window as unknown as { __logStage?: (s: string, d?: string) => void }).__logStage) {
      (window as unknown as { __logStage: (s: string, d?: string) => void }).__logStage('APP_COMPONENT_MOUNTED', 'App component mounted');
    }
    logger.init();

    const unsub = logger.subscribe(() => {
      setErrorCount(logger.getErrorCount());
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'L' || e.key === 'l')) {
        e.preventDefault();
        setIsLogViewerOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      unsub();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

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
    try {
      localStorage.setItem('ocr_active_tab', activeTab);
    } catch {}
  }, [activeTab]);

  useEffect(() => {
    try {
      localStorage.setItem('ocr_theme', theme);
      document.documentElement.setAttribute('data-theme', theme);
      document.body.setAttribute('data-theme', theme);
    } catch {}
  }, [theme]);

  const [uiScaling, setUiScaling] = useState<string>(() => {
    try {
      return localStorage.getItem('ocr_ui_scale') || '100%';
    } catch {
      return '100%';
    }
  });

  useEffect(() => {
    const raw = uiScaling || '100%';
    const parsed = parseFloat(raw);
    if (!isNaN(parsed) && parsed >= 50 && parsed <= 250) {
      document.documentElement.style.zoom = `${parsed / 100}`;
    } else {
      document.documentElement.style.zoom = '1';
    }
    try {
      localStorage.setItem('ocr_ui_scale', raw);
    } catch {}
  }, [uiScaling]);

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

  const [history, setHistory] = useState<HistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem('visiglot_history') || localStorage.getItem('ocr_translator_history');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    applyThemeToDom();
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
        if (s.ui?.theme === 'light' || s.ui?.theme === 'dark') {
          setTheme(s.ui.theme);
        }
        if (s.ui?.scaling) {
          setUiScaling(s.ui.scaling);
        }
        if (s.ui) {
          applyThemeToDom(s.ui);
        }
      })
      .catch((err) => console.error('Failed to load settings:', err));
  }, []);

  useEffect(() => {
    if (settings.ui?.scaling && settings.ui.scaling !== uiScaling) {
      setUiScaling(settings.ui.scaling);
    }
  }, [settings.ui?.scaling, uiScaling]);

  useEffect(() => {
    if (settings.ui) {
      applyThemeToDom(settings.ui);
    }
  }, [settings.ui]);

  useEffect(() => {
    if (settings.ui?.theme === 'light' || settings.ui?.theme === 'dark') {
      if (settings.ui.theme !== theme) {
        setTheme(settings.ui.theme);
      }
    } else if (settings.ui?.theme === 'system') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const effectiveTheme = prefersDark ? 'dark' : 'light';
      if (effectiveTheme !== theme) {
        setTheme(effectiveTheme);
      }
    }
  }, [settings.ui?.theme, theme]);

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

  const showToast = useCallback(
    (message: string, type: 'success' | 'error' | 'info' = 'info', details?: unknown) => {
      setToast({ message, type, details });
      if (type === 'error') {
        logger.error('App', message, details);
      }
      const timeoutMs = type === 'error' ? 8000 : 3200;
      setTimeout(() => {
        setToast((curr) => (curr?.message === message ? null : curr));
      }, timeoutMs);
    },
    []
  );

  const handleAddHistory = useCallback(
    (item: OcrItemHistory) => {
      const newItem: HistoryItem = {
        id: Math.random().toString(),
        timestamp: new Date().toLocaleString(),
        type: item.type,
        source_text: item.source_text,
        translated_text: item.translated_text,
        provider: item.provider,
        source_lang: item.source_lang,
        target_lang: item.target_lang,
      };

      setHistory((prev) => {
        const updated = [newItem, ...prev].slice(0, 500);
        localStorage.setItem('visiglot_history', JSON.stringify(updated));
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
          `Schowek: Przechwycono ${text.length} znaków${autoTranslate ? ' (auto-tłumaczenie)' : ''}`,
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
  }, [showToast]);

  const handleToggleTheme = () => {
    const nextTheme: 'dark' | 'light' = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);

    const activePresetId = (settings.ui?.theme_preset as ThemePresetId) || 'visiglot';
    const preset = THEME_PRESETS.find((p) => p.id === activePresetId) || THEME_PRESETS[0];
    const palette = getPresetPalette(preset, nextTheme);

    const updatedUi = {
      ...settings.ui,
      theme: nextTheme,
      theme_preset: activePresetId,
      accent_color: palette.accent,
      bg_color: palette.bg,
      fg_color: palette.fgHeading,
    };

    const updated: AppSettings = {
      ...settings,
      ui: updatedUi,
    };
    setSettings(updated);
    applyThemeToDom(updatedUi);
    api.saveSettings(updated).catch(() => {});
  };

  const handleUpdateSettings = useCallback((newSettings: AppSettings) => {
    setSettings(newSettings);
    api.saveSettings(newSettings).catch((err) => {
      console.error('Błąd zapisu ustawień:', err);
    });
  }, []);

  const handleClearHistory = () => {
    setHistory([]);
    localStorage.removeItem('visiglot_history');
    localStorage.removeItem('ocr_translator_history');
    showToast(t('history.clearedHistory'), 'info');
  };

  const handleDeleteHistoryItem = (id: string) => {
    setHistory((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      try {
        localStorage.setItem('visiglot_history', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    showToast(t('history.deleteItem'), 'info');
  };

  const handleDeleteBatchHistoryItems = (ids: string[]) => {
    const idSet = new Set(ids);
    setHistory((prev) => {
      const updated = prev.filter((item) => !idSet.has(item.id));
      try {
        localStorage.setItem('visiglot_history', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    showToast(t('history.batchDeleted', { count: ids.length }), 'info');
  };

  const handleToggleFavorite = (id: string) => {
    setHistory((prev) => {
      const updated = prev.map((item) =>
        item.id === id ? { ...item, is_favorite: !item.is_favorite } : item
      );
      try {
        localStorage.setItem('visiglot_history', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const handleRestoreHistoryItem = (item: HistoryItem, index?: number) => {
    setHistory((prev) => {
      let updated: HistoryItem[];
      if (typeof index === 'number' && index >= 0 && index <= prev.length) {
        updated = [...prev.slice(0, index), item, ...prev.slice(index)];
      } else {
        updated = [item, ...prev];
      }
      try {
        localStorage.setItem('visiglot_history', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    showToast(t('history.restoredItem'), 'success');
  };

  const handleRestoreBatchHistoryItems = (items: HistoryItem[]) => {
    setHistory((prev) => {
      const currentIds = new Set(prev.map((i) => i.id));
      const toAdd = items.filter((i) => !currentIds.has(i.id));
      const updated = [...toAdd, ...prev];
      try {
        localStorage.setItem('visiglot_history', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    showToast(t('history.restoredItem'), 'success');
  };

  const handleSelectForOcr = (text: string) => {
    setOcrPreloadedText(text);
    handleSelectTab('ocr');
  };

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
          return `${getTabLabel('subtitles')} › ${t('subtitles.manualCorrectionBreadcrumb', 'Korekta')}`;
        }
        if (loc.subtitlesSubView === 'video-extract') {
          return `${getTabLabel('subtitles')} › ${t('subtitles.videoExtractBreadcrumb', 'Ścieżki wideo')}`;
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
              ? t('subtitles.manualCorrectionBreadcrumb', 'Korekta')
              : t('subtitles.videoExtractBreadcrumb', 'Ścieżki wideo'),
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
      { id: 'ocr', label: t('nav.ocr'), icon: <Camera size={18} /> },
      { id: 'subtitles', label: t('nav.subtitles'), icon: <Subtitles size={18} /> },
      { id: 'chat', label: t('nav.chat'), icon: <Bot size={18} /> },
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
      onDismissToast={() => setToast(null)}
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
            title="Otwórz dziennik zdarzeń i zobacz szczegóły błędu"
          >
            <ScrollText size={11} />
            <span>{t('nav.logs', { defaultValue: 'Logi' })}</span>
          </button>
        ) : null
      }
      modalsSlot={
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
      }
    >
      <main className="flex-1 overflow-hidden flex flex-col relative">
        <AppErrorBoundary variant="embedded" resetKey={activeTab} appTitle={t('nav.brandTitle')}>
          <Suspense fallback={<div className="flex-1 h-full bg-[var(--bg)]" />}>
            {visitedTabs.has('ocr') && (
              <div
                className={`flex-1 h-full min-h-0 flex flex-col ${activeTab === 'ocr' ? '' : 'hidden'}`}
                style={{ display: activeTab === 'ocr' ? undefined : 'none' }}
              >
                <OcrView
                  settings={settings}
                  onUpdateSettings={handleUpdateSettings}
                  onAddHistory={handleAddHistory}
                  onStatusChange={setOcrStatus}
                  initialOcrText={ocrPreloadedText}
                  onClearInitialOcrText={() => setOcrPreloadedText(null)}
                  onShowToast={showToast}
                  onOpenLogViewer={() => {
                    setIsLogViewerOpen(true);
                    setLogViewerFilter('all');
                  }}
                />
              </div>
            )}

            {visitedTabs.has('subtitles') && (
              <div
                className={`flex-1 h-full min-h-0 flex flex-col ${activeTab === 'subtitles' ? '' : 'hidden'}`}
                style={{ display: activeTab === 'subtitles' ? undefined : 'none' }}
              >
                <SubtitleView
                  settings={settings}
                  onUpdateSettings={handleUpdateSettings}
                  isActive={activeTab === 'subtitles'}
                  subtitlesSubView={currentLocation.subtitlesSubView}
                  onNavigateSubView={handleNavigateSubtitles}
                  onGoBack={handleGoBack}
                />
              </div>
            )}

            {visitedTabs.has('chat') && (
              <div
                className={`flex-1 h-full min-h-0 flex flex-col ${activeTab === 'chat' ? '' : 'hidden'}`}
                style={{ display: activeTab === 'chat' ? undefined : 'none' }}
              >
                <ChatView settings={settings} />
              </div>
            )}

            {visitedTabs.has('benchmarks') && (
              <div
                className={`flex-1 h-full min-h-0 flex flex-col ${activeTab === 'benchmarks' ? '' : 'hidden'}`}
                style={{ display: activeTab === 'benchmarks' ? undefined : 'none' }}
              >
                <BenchmarkView
                  settings={settings}
                  onUpdateSettings={handleUpdateSettings}
                  onShowToast={showToast}
                  onNavigateSettings={() => handleSelectTab('settings')}
                />
              </div>
            )}

            {visitedTabs.has('history') && (
              <div
                className={`flex-1 h-full min-h-0 flex flex-col ${activeTab === 'history' ? '' : 'hidden'}`}
                style={{ display: activeTab === 'history' ? undefined : 'none' }}
              >
                <HistoryView
                  history={history}
                  onClearHistory={handleClearHistory}
                  onDeleteItem={handleDeleteHistoryItem}
                  onDeleteBatchItems={handleDeleteBatchHistoryItems}
                  onSelectForOcr={handleSelectForOcr}
                  onToggleFavorite={handleToggleFavorite}
                  onRestoreItem={handleRestoreHistoryItem}
                  onRestoreBatchItems={handleRestoreBatchHistoryItems}
                  isActive={activeTab === 'history'}
                  onAddToBenchmark={async (item) => {
                    const {
                      buildCustomSceneFromHistoryItem,
                      saveUserCustomScene,
                      exportAllMeasuredBenchmarksJson,
                    } = await import('./services/benchmarkEngine');
                    const scene = buildCustomSceneFromHistoryItem(item);
                    saveUserCustomScene(scene);
                    if (settings) {
                      const nextConfigs = {
                        ...(settings.plugin_configs || {}),
                        visiglot_measured_benchmarks: {
                          json: exportAllMeasuredBenchmarksJson(),
                        },
                      };
                      handleUpdateSettings({
                        ...settings,
                        plugin_configs: nextConfigs,
                      });
                    }
                    showToast(t('history.addedToBenchmark'), 'success');
                  }}
                />
              </div>
            )}

            {visitedTabs.has('settings') && (
              <div
                className={`flex-1 h-full min-h-0 flex flex-col ${activeTab === 'settings' ? '' : 'hidden'}`}
                style={{ display: activeTab === 'settings' ? undefined : 'none' }}
              >
                <SettingsView
                  settings={settings}
                  onUpdateSettings={handleUpdateSettings}
                  activeTab={currentLocation.settingsTab ?? DEFAULT_SETTINGS_TAB}
                  pluginSubTab={currentLocation.pluginSubTab ?? 'installed'}
                  selectedPluginKey={currentLocation.selectedPluginKey ?? null}
                  onNavigate={handleNavigateSettings}
                  onOpenLogViewer={() => {
                    setIsLogViewerOpen(true);
                    setLogViewerFilter('all');
                  }}
                />
              </div>
            )}
          </Suspense>
        </AppErrorBoundary>
      </main>
    </AppShell>
  );
}

export default App;
