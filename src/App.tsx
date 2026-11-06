import { useState, useEffect, useRef } from 'react';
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
} from 'lucide-react';
import type { AppSettings, ClipboardCapturedPayload, HistoryItem } from './types';
import { api } from './api/tauri';
import { OcrView, type OcrItemHistory } from './components/ocr/OcrView';
import { QuickTranslatePopup } from './components/ocr/QuickTranslatePopup';
import { GameHudOverlay } from './components/ocr/GameHudOverlay';
import { SubtitleView } from './components/subtitles/SubtitleView';
import { ChatView } from './components/chat/ChatView';
import { HistoryView } from './components/history/HistoryView';
import { SettingsView } from './components/settings/SettingsView';
import {
  calculateSidebarDragWidth,
  shouldCommitSidebarToggle,
  shouldToggleSidebarOnPointerUp,
  normalizeDragDelta,
} from './utils/sidebarDrag';
import { useTranslation, changeLanguage, normalizeLocale, getLocaleMetadata, type SupportedLocale } from './i18n';
import { getLocaleFlagIcon } from './components/FlagIcons';
import { soundEffects } from './utils/soundEffects';

export function App() {
  const [activeTab, setActiveTab] = useState<'ocr' | 'subtitles' | 'chat' | 'history' | 'settings'>(() => {
    try {
      const saved = localStorage.getItem('ocr_active_tab');
      if (saved && ['ocr', 'subtitles', 'chat', 'history', 'settings'].includes(saved)) {
        return saved as 'ocr' | 'subtitles' | 'chat' | 'history' | 'settings';
      }
    } catch {}
    return 'ocr';
  });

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
        if (!isNaN(num) && num >= 160 && num <= 360) return num;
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

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [ocrStatus, setOcrStatus] = useState<string>('Gotowy do pracy');
  const [ocrPreloadedText, setOcrPreloadedText] = useState<string | null>(null);

  // Synchronize window title bar status with current tab and operation state
  useEffect(() => {
    let title = 'OCR & Subtitle Translator';
    if (activeTab === 'ocr') {
      title = ocrStatus ? `OCR & Subtitle Translator • ${ocrStatus}` : 'OCR & Subtitle Translator';
    } else if (activeTab === 'subtitles') {
      title = `OCR & Subtitle Translator • ${t('nav.subtitles')}`;
    } else if (activeTab === 'chat') {
      title = `OCR & Subtitle Translator • ${t('nav.chat')}`;
    } else if (activeTab === 'history') {
      title = `OCR & Subtitle Translator • ${t('nav.history')}`;
    } else if (activeTab === 'settings') {
      title = `OCR & Subtitle Translator • ${t('nav.settings')}`;
    }
    api.setWindowTitle(title);
  }, [activeTab, ocrStatus, t]);

  // Draggable Edge to Collapse / Expand state (from agent-monitor)
  const [isDragging, setIsDragging] = useState(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [collapsePending, setCollapsePending] = useState(false);
  const [isHandleHovered, setIsHandleHovered] = useState(false);

  const sidebarRef = useRef<HTMLElement>(null);
  const isPointerDownRef = useRef(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(isSidebarCollapsed ? 68 : (customSidebarWidth ?? 220));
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

  const [settings, setSettings] = useState<AppSettings>({
    ocr: {
      google_free: true,
      windows_local: true,
      tesseract: false,
      rapid_ocr: false,
      baidu: false,
      capture2text: false,
      google_api: false,
      last_ocr_area_mode: 'off',
      last_ocr_x: 0,
      last_ocr_y: 0,
      last_ocr_x2: 0,
      last_ocr_y2: 0,
      tesseract_exe_path: 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
      capture2text_exe_path: '',
      baidu_app_id: '',
      baidu_api_key: '',
      baidu_secret_key: '',
      google_vision_creds_path: '',
    },
    translation: {
      active_provider: 'GoogleFree',
      source_language: 'auto',
      target_language: 'Polish',
      results_to_clipboard: true,
      window_mode: false,
      game_mode: false,
      deepl_api_key: '',
      openai_api_key: '',
      openai_api_url: 'https://api.openai.com/v1',
      openai_model: 'gpt-4o-mini',
      grok_chrome_path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      grok_chromedriver_path: 'D:\\Programowanie\\chromedriver.exe',
      edge_gpt_cookies_path: '',
    },
    subtitles: {
      default_chunk_size: 50,
      auto_save_interval_mins: 5,
      prompt_profile: 'general',
      custom_prompt: '',
      merge_dual_subs: false,
      secondary_on_top: false,
      secondary_scale: 80,
      secondary_alpha: 50,
      line_char_limit: 35,
    },
    speech: {
      active_provider: 'GroqWhisper',
      language: 'auto',
      groq_api_key: '',
      openai_api_key: '',
      custom_endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
      custom_model: 'whisper-large-v3-turbo',
      auto_translate: false,
      microphone_device_id: 'default',
      edge_process_locally: true,
      edge_quality: 'dictation',
      vad_enabled: true,
      vad_threshold: 0.015,
      auto_paste_active_window: false,
    },
    ui: {
      theme: 'dark',
      scaling: '100%',
      global_hotkey: 'Control+Alt+x',
      selection_hotkey: 'Control+Alt+S',
      replace_hotkey: 'Control+Alt+R',
      dictation_hotkey: 'Control+Alt+D',
      sound_cues_enabled: true,
    },
  });

  const [history, setHistory] = useState<HistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem('ocr_translator_history');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Load backend settings on mount
  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        setSettings(s);
        if (s.ui?.theme === 'light' || s.ui?.theme === 'dark') {
          setTheme(s.ui.theme);
        }
        if (s.ui?.scaling) {
          setUiScaling(s.ui.scaling);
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

  // Synchronize sound effects enabled state with user settings
  useEffect(() => {
    soundEffects.setEnabled(settings.ui?.sound_cues_enabled ?? true);
  }, [settings.ui?.sound_cues_enabled]);

  // Listen for global snipping hotkey
  useEffect(() => {
    let unlistenFn: UnlistenFn | null = null;
    listen('trigger-global-capture', () => {
      setActiveTab('ocr');
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, []);

  // Listen for global dictation hotkey (Dictate & Paste)
  useEffect(() => {
    let unlistenFn: UnlistenFn | null = null;
    listen('trigger-dictation-toggle', () => {
      setActiveTab('ocr');
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, []);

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

  const isPopupMode = typeof window !== 'undefined' && window.location.search.includes('window=quick-popup');
  if (isPopupMode) {
    return <QuickTranslatePopup settings={settings} />;
  }

  const isGameHudMode = typeof window !== 'undefined' && window.location.search.includes('window=game-hud');
  if (isGameHudMode) {
    return <GameHudOverlay />;
  }

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 3200);
  };

  const handleToggleTheme = () => {
    const nextTheme: 'dark' | 'light' = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    const updated: AppSettings = {
      ...settings,
      ui: {
        ...settings.ui,
        theme: nextTheme,
      },
    };
    setSettings(updated);
    api.saveSettings(updated).catch(() => {});
  };

  const handleToggleCollapse = () => {
    setIsSidebarCollapsed((prev) => !prev);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    isPointerDownRef.current = true;
    startXRef.current = e.clientX;
    startWidthRef.current = sidebarRef.current?.getBoundingClientRect().width || (isSidebarCollapsed ? 68 : (customSidebarWidth ?? 220));
    hasMovedRef.current = false;
    directedDeltaXRef.current = 0;
    currentDragWidthRef.current = null;
    setCollapsePending(false);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPointerDownRef.current) return;
    e.stopPropagation();

    const rawDeltaX = e.clientX - startXRef.current;
    const dragDist = normalizeDragDelta(rawDeltaX);
    directedDeltaXRef.current = dragDist;

    if (!hasMovedRef.current) {
      if (Math.abs(dragDist) < 4) return;
      hasMovedRef.current = true;
      setIsDragging(true);
      document.body.classList.add('resizing-sidebar');
    }

    const newWidth = calculateSidebarDragWidth(dragDist, startWidthRef.current, isSidebarCollapsed);
    currentDragWidthRef.current = newWidth;
    setDragWidth(newWidth);

    const willToggle = shouldCommitSidebarToggle(dragDist, newWidth, isSidebarCollapsed);
    setCollapsePending(willToggle);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    e.stopPropagation();

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}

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
    } else if (hasMovedRef.current && !isSidebarCollapsed && finalWidth >= 160 && finalWidth <= 360) {
      setCustomSidebarWidth(finalWidth);
      try {
        localStorage.setItem('ocr_sidebar_width', finalWidth.toString());
      } catch {}
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    e.stopPropagation();

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}

    document.body.classList.remove('resizing-sidebar');
    setIsDragging(false);
    setDragWidth(null);
    setCollapsePending(false);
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
      localStorage.setItem('ocr_translator_history', JSON.stringify(updated));
      return updated;
    });

    showToast(t('history.addedToHistory'), 'success');
  };

  const handleClearHistory = () => {
    setHistory([]);
    localStorage.removeItem('ocr_translator_history');
    showToast(t('history.clearedHistory'), 'info');
  };

  const handleDeleteHistoryItem = (id: string) => {
    setHistory((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      try {
        localStorage.setItem('ocr_translator_history', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    showToast(t('history.deleteItem'), 'info');
  };

  const handleSelectForOcr = (text: string) => {
    setOcrPreloadedText(text);
    setActiveTab('ocr');
  };

  return (
    <div className="app-container" data-theme={theme}>
      {/* Sidebar Navigation */}
      <aside
        ref={sidebarRef}
        className={`app-sidebar ${isSidebarCollapsed ? 'collapsed' : ''} ${isDragging ? 'is-resizing' : ''}`}
        aria-label="Sidebar Navigation"
        style={
          isSidebarCollapsed
            ? undefined
            : dragWidth !== null
            ? {
                width: `${dragWidth}px`,
                minWidth: `${dragWidth}px`,
                maxWidth: `${dragWidth}px`,
                transition: 'none',
              }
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
            onClick={() => (isSidebarCollapsed ? handleToggleCollapse() : setActiveTab('ocr'))}
            title={isSidebarCollapsed ? t('nav.expandSidebar') : `${t('nav.brandTitle')} ${t('nav.brandSubtitle')}`}
          >
            <div className="sidebar-logo">
              <span className="sidebar-logo-text">Ω</span>
              {isSidebarCollapsed && <PanelLeftOpen className="sidebar-logo-hover-icon" size={20} />}
            </div>
            {!isSidebarCollapsed && (
              <div className="sidebar-brand-text">
                <span className="sidebar-title">{t('nav.brandTitle')}</span>
                <span className="sidebar-subtitle">{t('nav.brandSubtitle')}</span>
              </div>
            )}
          </div>

          {!isSidebarCollapsed && (
            <button
              type="button"
              className="sidebar-toggle-btn"
              onClick={handleToggleCollapse}
              title={t('nav.collapseSidebar')}
              aria-label={t('nav.collapseSidebar')}
            >
              <ChevronsLeft size={16} />
            </button>
          )}
        </div>

        {/* Navigation List */}
        <nav className="sidebar-nav">
          <div className="sidebar-nav-list">
            <button
              type="button"
              className={`sidebar-nav-item ${activeTab === 'ocr' ? 'active' : ''}`}
              onClick={() => setActiveTab('ocr')}
              title={isSidebarCollapsed ? t('nav.ocr') : undefined}
            >
              <span className="nav-item-icon">
                <Camera size={18} />
              </span>
              {!isSidebarCollapsed && <span className="nav-item-label">{t('nav.ocr')}</span>}
            </button>

            <button
              type="button"
              className={`sidebar-nav-item ${activeTab === 'subtitles' ? 'active' : ''}`}
              onClick={() => setActiveTab('subtitles')}
              title={isSidebarCollapsed ? t('nav.subtitles') : undefined}
            >
              <span className="nav-item-icon">
                <Subtitles size={18} />
              </span>
              {!isSidebarCollapsed && <span className="nav-item-label">{t('nav.subtitles')}</span>}
            </button>

            <button
              type="button"
              className={`sidebar-nav-item ${activeTab === 'chat' ? 'active' : ''}`}
              onClick={() => setActiveTab('chat')}
              title={isSidebarCollapsed ? t('nav.chat') : undefined}
            >
              <span className="nav-item-icon">
                <Bot size={18} />
              </span>
              {!isSidebarCollapsed && <span className="nav-item-label">{t('nav.chat')}</span>}
            </button>

            <button
              type="button"
              className={`sidebar-nav-item ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveTab('history')}
              title={isSidebarCollapsed ? `${t('nav.history')} (${history.length})` : undefined}
            >
              <span className="nav-item-icon">
                <HistoryIcon size={18} />
              </span>
              {!isSidebarCollapsed && <span className="nav-item-label">{t('nav.history')}</span>}
              {history.length > 0 && (
                <span className={`nav-item-badge ${isSidebarCollapsed ? 'badge-dot' : ''}`}>
                  {!isSidebarCollapsed ? history.length : ''}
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
            {!isSidebarCollapsed && (
              <span className="nav-item-label">
                {currentMeta.nativeName}
              </span>
            )}
          </button>

          <button
            type="button"
            className="sidebar-nav-item"
            onClick={handleToggleTheme}
            title={isSidebarCollapsed ? t('nav.switchTheme', { mode: theme === 'dark' ? t('nav.lightMode') : t('nav.darkMode') }) : undefined}
          >
            <span className="nav-item-icon">
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </span>
            {!isSidebarCollapsed && (
              <span className="nav-item-label">
                {theme === 'dark' ? t('nav.lightMode') : t('nav.darkMode')}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
            title={isSidebarCollapsed ? t('nav.settings') : undefined}
          >
            <span className="nav-item-icon">
              <SettingsIcon size={18} />
            </span>
            {!isSidebarCollapsed && <span className="nav-item-label">{t('nav.settings')}</span>}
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
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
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
          {activeTab === 'ocr' && (
            <OcrView
              settings={settings}
              onUpdateSettings={setSettings}
              onAddHistory={handleAddHistory}
              onStatusChange={setOcrStatus}
              initialOcrText={ocrPreloadedText}
              onClearInitialOcrText={() => setOcrPreloadedText(null)}
            />
          )}

          {activeTab === 'subtitles' && (
            <SubtitleView
              settings={settings}
              onUpdateSettings={setSettings}
            />
          )}

          {activeTab === 'chat' && (
            <ChatView settings={settings} />
          )}

          {activeTab === 'history' && (
            <HistoryView
              history={history}
              onClearHistory={handleClearHistory}
              onDeleteItem={handleDeleteHistoryItem}
              onSelectForOcr={handleSelectForOcr}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={settings}
              onUpdateSettings={setSettings}
            />
          )}
        </main>
      </div>

      {/* Floating Toast Notification */}
      {toast && (
        <div className={`floating-toast ${toast.type}`}>
          <Sparkles size={15} />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

export default App;
