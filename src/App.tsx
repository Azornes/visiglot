import { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import {
  Camera,
  Subtitles,
  Bot,
  History as HistoryIcon,
  Settings as SettingsIcon,
  ChevronsLeft,
  ChevronsRight,
  Sun,
  Moon,
  Sparkles,
  PanelLeftOpen,
  ScrollText,
  AlertCircle,
  X,
  BarChart3,
} from 'lucide-react';
import type { AppSettings, ClipboardCapturedPayload, HistoryItem } from './types';
import { api } from './api/tauri';
import { logger, type LogLevel } from './services/logger';
import { LogViewerModal } from './components/common/LogViewerModal';
import { AppErrorBoundary } from './components/common/AppErrorBoundary';
import { lazyWithRetry } from './utils/lazyWithRetry';
import type { OcrItemHistory } from './components/ocr/OcrView';
import { TopNavigation } from './components/common/TopNavigation';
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
import {
  calculateSidebarDragWidth,
  shouldCommitSidebarToggle,
  shouldToggleSidebarOnPointerUp,
  normalizeDragDelta,
} from './utils/sidebarDrag';
import { useTranslation, changeLanguage, normalizeLocale, getLocaleMetadata, type SupportedLocale } from './i18n';
import { getLocaleFlagIcon } from './components/FlagIcons';
import { soundEffects } from './utils/soundEffects';
import { AppLogo } from './components/common/AppLogo';
import { GlobalTooltip } from './components/common/GlobalTooltip';
import { CopyButton } from './components/common/CopyButton';
import { createDefaultAppSettings } from './utils/settings';
import { applyThemeToDom, THEME_PRESETS, getPresetPalette, type ThemePresetId } from './utils/themeEngine';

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
  const backEntries = useMemo(() => getBackHistoryEntries(tabHistoryState), [tabHistoryState]);
  const forwardEntries = useMemo(() => getForwardHistoryEntries(tabHistoryState), [tabHistoryState]);

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ocr_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const { t, i18n } = useTranslation();
  const currentLang = normalizeLocale(i18n.language);
  const currentMeta = getLocaleMetadata(currentLang);

  const handleCycleLanguage = async () => {
    const list: SupportedLocale[] = ['en', 'pl', 'de', 'ar'];
    const curIdx = list.indexOf(currentLang);
    const nextIdx = (curIdx >= 0 ? curIdx + 1 : 0) % list.length;
    await changeLanguage(list[nextIdx]);
  };

  const [customSidebarWidth, setCustomSidebarWidth] = useState<number | null>(() => {
    try {
      const saved = localStorage.getItem('ocr_sidebar_width');
      if (saved) {
        const num = parseInt(saved, 10);
        // Clean up legacy wide values (e.g. > 240) so the sidebar stays sleek and compact
        if (!isNaN(num) && num >= 160 && num <= 240) return num;
        localStorage.removeItem('ocr_sidebar_width');
      }
    } catch {}
    return null;
  });

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('ocr_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {}
    return 'dark';
  });

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info'; details?: unknown } | null>(null);

  const [isLogViewerOpen, setIsLogViewerOpen] = useState(false);
  const [logViewerFilter, setLogViewerFilter] = useState<LogLevel | 'all' | 'backend'>('all');
  const [errorCount, setErrorCount] = useState<number>(() => logger.getErrorCount());
  const [ocrStatus, setOcrStatus] = useState<string>('Gotowy do pracy');
  const [ocrPreloadedText, setOcrPreloadedText] = useState<string | null>(null);

  // Initialize central logger and listeners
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

  // Synchronize window title bar status with current tab and operation state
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

  // Draggable Edge to Collapse / Expand state (from agent-monitor)
  const [isDragging, setIsDragging] = useState(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [collapsePending, setCollapsePending] = useState(false);
  const [isHandleHovered, setIsHandleHovered] = useState(false);

  const sidebarRef = useRef<HTMLElement>(null);
  const isPointerDownRef = useRef(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(isSidebarCollapsed ? 68 : (customSidebarWidth ?? 180));
  const hasMovedRef = useRef(false);
  const directedDeltaXRef = useRef(0);
  const currentDragWidthRef = useRef<number | null>(null);

  // Sync state changes with localStorage
  useEffect(() => {
    try {
      localStorage.setItem('ocr_active_tab', activeTab);
    } catch {}
  }, [activeTab]);

  useEffect(() => {
    try {
      localStorage.setItem('ocr_sidebar_collapsed', isSidebarCollapsed ? 'true' : 'false');
    } catch {}
  }, [isSidebarCollapsed]);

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

  // Clean up global cursor class on unmount
  useEffect(() => {
    return () => {
      document.body.classList.remove('resizing-sidebar');
    };
  }, []);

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

  // Apply visual theme on initial mount
  useEffect(() => {
    applyThemeToDom();
  }, []);

  // Load backend settings on mount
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

  // Synchronize UI scaling when settings are updated
  useEffect(() => {
    if (settings.ui?.scaling && settings.ui.scaling !== uiScaling) {
      setUiScaling(settings.ui.scaling);
    }
  }, [settings.ui?.scaling, uiScaling]);

  // Synchronize theme & appearance settings with DOM
  useEffect(() => {
    if (settings.ui) {
      applyThemeToDom(settings.ui);
    }
  }, [settings.ui]);

  // Synchronize theme when settings are updated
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

  // Synchronize sound effects enabled state with user settings
  useEffect(() => {
    soundEffects.setEnabled(settings.ui?.sound_cues_enabled ?? true);
  }, [settings.ui?.sound_cues_enabled]);

  // Listen for global snipping hotkey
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

  // Listen for global dictation hotkey (Dictate & Paste)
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

  // Listen for global selection replace event (Translate & Replace in-place)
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
  }, []);

  // Listen for background clipboard capture events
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
  }, []);

  const showToast = (
    message: string,
    type: 'success' | 'error' | 'info' = 'info',
    details?: unknown
  ) => {
    setToast({ message, type, details });
    if (type === 'error') {
      logger.error('App', message, details);
    }
    const timeoutMs = type === 'error' ? 8000 : 3200;
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, timeoutMs);
  };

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

  const handleToggleCollapse = () => {
    setIsSidebarCollapsed((prev) => !prev);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    isPointerDownRef.current = true;
    startXRef.current = e.clientX;
    const domWidth = sidebarRef.current
      ? sidebarRef.current.getBoundingClientRect().width
      : (isSidebarCollapsed ? 68 : (customSidebarWidth ?? 180));
    startWidthRef.current = domWidth;
    hasMovedRef.current = false;
    directedDeltaXRef.current = 0;
    currentDragWidthRef.current = null;
    setCollapsePending(false);

    let zoom = 1;
    try {
      const zoomVal = document.documentElement.style.zoom || window.getComputedStyle(document.documentElement).zoom;
      const parsed = parseFloat(zoomVal);
      if (!isNaN(parsed) && parsed > 0) {
        zoom = parsed;
      }
    } catch {}

    const onPointerMove = (ev: PointerEvent) => {
      if (!isPointerDownRef.current) return;
      ev.stopPropagation();

      const rawDeltaX = (ev.clientX - startXRef.current) / zoom;
      const dragDist = normalizeDragDelta(rawDeltaX);
      directedDeltaXRef.current = dragDist;

      if (!hasMovedRef.current) {
        if (Math.abs(dragDist) < 4) return;
        hasMovedRef.current = true;
        setIsDragging(true);
        document.body.classList.add('resizing-sidebar');
      }

      const newWidth = calculateSidebarDragWidth(
        dragDist,
        startWidthRef.current,
        isSidebarCollapsed,
        { collapsedWidth: 68, expandedWidth: 240 }
      );
      currentDragWidthRef.current = newWidth;
      setDragWidth(newWidth);

      const willToggle = shouldCommitSidebarToggle(dragDist, newWidth, isSidebarCollapsed);
      setCollapsePending(willToggle);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
    };

    const onPointerUp = (ev: PointerEvent) => {
      cleanup();
      if (!isPointerDownRef.current) return;
      isPointerDownRef.current = false;
      ev.stopPropagation();

      document.body.classList.remove('resizing-sidebar');
      setIsDragging(false);
      setDragWidth(null);
      setCollapsePending(false);

      const finalDist = directedDeltaXRef.current;
      const finalWidth = currentDragWidthRef.current ?? startWidthRef.current;
      const willToggle = shouldToggleSidebarOnPointerUp(
        hasMovedRef.current,
        finalDist,
        finalWidth,
        isSidebarCollapsed
      );
      if (willToggle) {
        handleToggleCollapse();
      } else if (hasMovedRef.current && !isSidebarCollapsed && finalWidth >= 160 && finalWidth <= 240) {
        setCustomSidebarWidth(finalWidth);
        try {
          localStorage.setItem('ocr_sidebar_width', finalWidth.toString());
        } catch {}
      }
    };

    const onPointerCancel = (ev: PointerEvent) => {
      cleanup();
      if (!isPointerDownRef.current) return;
      isPointerDownRef.current = false;
      ev.stopPropagation();

      document.body.classList.remove('resizing-sidebar');
      setIsDragging(false);
      setDragWidth(null);
      setCollapsePending(false);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    handleToggleCollapse();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleToggleCollapse();
    }
  };

  const handleAddHistory = (item: OcrItemHistory) => {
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
      const updated = [newItem, ...prev].slice(0, 500); // keep max 500 items
      localStorage.setItem('visiglot_history', JSON.stringify(updated));
      return updated;
    });

    showToast(t('history.addedToHistory'), 'success');
  };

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

  const isEffectiveCollapsed = isDragging
    ? (dragWidth !== null ? dragWidth < 110 : isSidebarCollapsed)
    : isSidebarCollapsed;

  return (
    <div className="app-container" data-theme={theme}>
      <GlobalTooltip />

      {/* Top Navigation & Window Titlebar (Full Width) */}
      <TopNavigation
        currentLocation={currentLocation}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        onGoBack={handleGoBack}
        onGoForward={handleGoForward}
        onJumpToHistoryIndex={handleJumpToHistoryIndex}
        onSelectTab={handleSelectTab}
        onNavigateSettingsRoot={() =>
          handleNavigateSettings({ settingsTab: DEFAULT_SETTINGS_TAB })
        }
        onNavigateSettingsPluginsList={() =>
          handleNavigateSettings({
            settingsTab: 'plugins',
            pluginSubTab: 'installed',
            selectedPluginKey: null,
            selectedPluginName: null,
          })
        }
        onNavigateSubtitlesTable={() => handleNavigateSubtitles('table')}
        backEntries={backEntries}
        forwardEntries={forwardEntries}
      />

      {/* Main App Body */}
      <div className="app-body">
        {/* Sidebar Navigation */}
        <aside
        ref={sidebarRef}
        className={`app-sidebar ${isEffectiveCollapsed ? 'collapsed' : ''} ${isDragging ? 'is-resizing' : ''}`}
        aria-label="Sidebar Navigation"
        style={
          dragWidth !== null
            ? {
                width: `${dragWidth}px`,
                minWidth: `${dragWidth}px`,
                maxWidth: `${dragWidth}px`,
                transition: 'none',
              }
            : isSidebarCollapsed
            ? undefined
            : customSidebarWidth !== null
            ? {
                width: `${customSidebarWidth}px`,
                minWidth: `${customSidebarWidth}px`,
                maxWidth: `${customSidebarWidth}px`,
              }
            : undefined
        }
      >
        {/* Sidebar Header */}
        <div className="sidebar-header">
          <div
            className="sidebar-brand"
            onClick={() => (isEffectiveCollapsed ? handleToggleCollapse() : handleSelectTab('ocr'))}
            title={isEffectiveCollapsed ? t('nav.expandSidebar') : t('nav.brandSubtitle')}
          >
            <div className="sidebar-logo">
              <AppLogo className="sidebar-logo-img" size={22} />
              {isEffectiveCollapsed && <PanelLeftOpen className="sidebar-logo-hover-icon" size={18} />}
            </div>
            <div className="sidebar-brand-text">
              <span className="sidebar-subtitle">{t('nav.brandSubtitle')}</span>
            </div>
          </div>

          <button
            type="button"
            className="sidebar-toggle-btn"
            onClick={handleToggleCollapse}
            title={t('nav.collapseSidebar')}
            aria-label={t('nav.collapseSidebar')}
          >
            <ChevronsLeft size={14} />
          </button>
        </div>

        {/* Navigation List */}
        <nav className="sidebar-nav">
          <div className="sidebar-nav-list">
            <button
              type="button"
              className={`sidebar-nav-item ${activeTab === 'ocr' ? 'active' : ''}`}
              onClick={() => handleSelectTab('ocr')}
              title={isEffectiveCollapsed ? t('nav.ocr') : undefined}
            >
              <span className="nav-item-icon">
                <Camera size={18} />
              </span>
              <span className="nav-item-label">{t('nav.ocr')}</span>
            </button>

            <button
              type="button"
              className={`sidebar-nav-item ${activeTab === 'subtitles' ? 'active' : ''}`}
              onClick={() => handleSelectTab('subtitles')}
              title={isEffectiveCollapsed ? t('nav.subtitles') : undefined}
            >
              <span className="nav-item-icon">
                <Subtitles size={18} />
              </span>
              <span className="nav-item-label">{t('nav.subtitles')}</span>
            </button>

            <button
              type="button"
              className={`sidebar-nav-item ${activeTab === 'chat' ? 'active' : ''}`}
              onClick={() => handleSelectTab('chat')}
              title={isEffectiveCollapsed ? t('nav.chat') : undefined}
            >
              <span className="nav-item-icon">
                <Bot size={18} />
              </span>
              <span className="nav-item-label">{t('nav.chat')}</span>
            </button>

            <button
              type="button"
              data-testid="sidebar-nav-benchmarks"
              className={`sidebar-nav-item ${activeTab === 'benchmarks' ? 'active' : ''}`}
              onClick={() => handleSelectTab('benchmarks')}
              title={isEffectiveCollapsed ? t('nav.benchmarks') : undefined}
            >
              <span className="nav-item-icon">
                <BarChart3 size={18} />
              </span>
              <span className="nav-item-label">{t('nav.benchmarks')}</span>
            </button>

            <button
              type="button"
              className={`sidebar-nav-item ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => handleSelectTab('history')}
              title={isEffectiveCollapsed ? `${t('nav.history')} (${history.length})` : undefined}
            >
              <span className="nav-item-icon">
                <HistoryIcon size={18} />
              </span>
              <span className="nav-item-label">{t('nav.history')}</span>
              {history.length > 0 && (
                <span className={`nav-item-badge ${isEffectiveCollapsed ? 'badge-dot' : ''}`}>
                  {!isEffectiveCollapsed ? history.length : ''}
                </span>
              )}
            </button>
          </div>
        </nav>

        {/* Sidebar Footer with Language Switcher, Theme Switcher, and Settings */}
        <div className="sidebar-footer">
          {/* Quick Language Toggle */}
          <button
            type="button"
            className="sidebar-nav-item lang-item"
            onClick={handleCycleLanguage}
            title={`${currentMeta.nativeName} (${currentMeta.name}) - ${t('nav.switchLanguage', { defaultValue: 'Switch language' })}`}
            aria-label={t('nav.switchLanguage', { defaultValue: 'Switch language' })}
          >
            <span className="nav-item-icon nav-item-flag">
              {getLocaleFlagIcon(currentMeta.code, 18, 'circle')}
            </span>
            <div className="nav-item-label flex items-center justify-between flex-1 pr-2 min-w-0">
              <span className="lang-name-text truncate">{currentMeta.nativeName}</span>
              <span className="lang-code-badge shrink-0">{currentMeta.code.toUpperCase()}</span>
            </div>
          </button>

          <button
            type="button"
            className="sidebar-nav-item"
            onClick={handleToggleTheme}
            title={isEffectiveCollapsed ? t('nav.switchTheme', { mode: theme === 'dark' ? t('nav.lightMode') : t('nav.darkMode') }) : undefined}
          >
            <span className="nav-item-icon">
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </span>
            <span className="nav-item-label">
              {theme === 'dark' ? t('nav.lightMode') : t('nav.darkMode')}
            </span>
          </button>

          {/* Logs & Diagnostics Toggle */}
          <button
            type="button"
            className="sidebar-nav-item"
            onClick={() => {
              setIsLogViewerOpen(true);
              setLogViewerFilter('all');
            }}
            title={
              isEffectiveCollapsed
                ? `Dziennik zdarzeń (Ctrl+Shift+L)${errorCount > 0 ? ` (${errorCount} błędów)` : ''}`
                : undefined
            }
          >
            <span className="nav-item-icon">
              <span className="relative inline-flex items-center justify-center w-5 h-5">
                <ScrollText size={18} />
                {errorCount > 0 && isEffectiveCollapsed && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-[var(--panel)] animate-pulse" />
                )}
              </span>
            </span>
            <div className="nav-item-label flex items-center justify-between flex-1 pr-2 min-w-0">
              <span className="truncate">Dziennik</span>
              {errorCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-red-500/20 text-red-400 border border-red-500/30 shrink-0">
                  {errorCount}
                </span>
              )}
            </div>
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => handleSelectTab('settings')}
            title={isEffectiveCollapsed ? t('nav.settings') : undefined}
          >
            <span className="nav-item-icon">
              <SettingsIcon size={18} />
            </span>
            <span className="nav-item-label">{t('nav.settings')}</span>
          </button>
        </div>

        {/* Draggable Edge Handle (Exact Agent Monitor QoL) */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={isSidebarCollapsed ? 'Przeciągnij lub kliknij, aby rozwinąć' : 'Przeciągnij lub kliknij, aby zwinąć'}
          tabIndex={0}
          className={`sidebar-resize-handle ${isDragging ? 'is-dragging' : ''} ${isHandleHovered ? 'is-hovered' : ''}`}
          onPointerDown={handlePointerDown}
          onDoubleClick={handleDoubleClick}
          onKeyDown={handleKeyDown}
          onMouseEnter={() => setIsHandleHovered(true)}
          onMouseLeave={() => setIsHandleHovered(false)}
          title={isSidebarCollapsed ? 'Przeciągnij lub kliknij, aby rozwinąć' : 'Przeciągnij lub kliknij dwukrotnie, aby zwinąć'}
        >
          <div className="sidebar-resize-handle-bar" />
          {isDragging && (
            <div className={`sidebar-resize-indicator ${collapsePending ? 'pending' : ''}`}>
              {isSidebarCollapsed ? <ChevronsRight size={14} /> : <ChevronsLeft size={14} />}
            </div>
          )}
        </div>
      </aside>

      {/* Main Viewport */}
      <div className="main-viewport">
        {/* View Component Content */}
        <main className="flex-1 overflow-hidden flex flex-col relative">
          <AppErrorBoundary variant="embedded" resetKey={activeTab}>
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
      </div>
      </div>

      {/* Interactive Floating Toast Notification */}
      {toast && (
        <div className={`floating-toast ${toast.type}`}>
          {toast.type === 'error' ? (
            <AlertCircle size={16} className="text-red-400 shrink-0" />
          ) : (
            <Sparkles size={15} className="shrink-0" />
          )}
          <span className="select-text break-all flex-1">{toast.message}</span>
          {toast.type === 'error' && (
            <div className="flex items-center gap-1.5 ml-2 shrink-0">
              <CopyButton
                text={toast.message}
                size={11}
                label="Kopiuj błąd"
                copiedLabel="Skopiowano!"
                title="Kopiuj treść błędu do schowka"
                className="px-2 py-0.5 rounded text-[11px] font-medium bg-red-950/60 hover:bg-red-900/80 border border-red-500/40 text-red-200 flex items-center gap-1 transition-colors cursor-pointer"
              />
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
                <span>Logi</span>
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors ml-1"
            title="Zamknij powiadomienie"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Log Viewer & Diagnostics Modal */}
      <LogViewerModal
        isOpen={isLogViewerOpen}
        onClose={() => setIsLogViewerOpen(false)}
        initialFilter={logViewerFilter}
      />
    </div>
  );
}

export default App;
