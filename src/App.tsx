import { useState, useEffect, useRef } from 'react';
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
  Command,
  PanelLeftOpen,
} from 'lucide-react';
import type { AppSettings, HistoryItem } from './types';
import { api } from './api/tauri';
import { OcrView, type OcrItemHistory } from './components/ocr/OcrView';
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

export function App() {
  const [activeTab, setActiveTab] = useState<'ocr' | 'subtitles' | 'chat' | 'history' | 'settings'>('ocr');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Draggable Edge to Collapse / Expand state (from agent-monitor)
  const [isDragging, setIsDragging] = useState(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [collapsePending, setCollapsePending] = useState(false);
  const [isHandleHovered, setIsHandleHovered] = useState(false);

  const sidebarRef = useRef<HTMLElement>(null);
  const isPointerDownRef = useRef(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(isSidebarCollapsed ? 68 : 220);
  const hasMovedRef = useRef(false);
  const directedDeltaXRef = useRef(0);
  const currentDragWidthRef = useRef<number | null>(null);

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
      active_provider: 'WebSpeech',
      language: 'auto',
      groq_api_key: '',
      openai_api_key: '',
      custom_endpoint: '',
      custom_model: '',
      auto_translate: false,
    },
    ui: {
      theme: 'dark',
      scaling: '100%',
      global_hotkey: 'Control+Alt+x',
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
      })
      .catch((err) => console.error('Failed to load settings:', err));
  }, []);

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
    startWidthRef.current = sidebarRef.current?.getBoundingClientRect().width || (isSidebarCollapsed ? 68 : 220);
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

    showToast('Dodano do historii operacji', 'success');
  };

  const handleClearHistory = () => {
    setHistory([]);
    localStorage.removeItem('ocr_translator_history');
    showToast('Wyczyszczono historię', 'info');
  };

  return (
    <div className="app-container" data-theme={theme}>
      {/* Sidebar Navigation */}
      <aside
        ref={sidebarRef}
        className={`app-sidebar ${isSidebarCollapsed ? 'collapsed' : ''} ${isDragging ? 'is-resizing' : ''}`}
        aria-label="Sidebar Navigation"
        style={
          dragWidth !== null
            ? {
                width: `${dragWidth}px`,
                minWidth: `${dragWidth}px`,
                maxWidth: `${dragWidth}px`,
                transition: 'none',
              }
            : undefined
        }
      >
        {/* Sidebar Header */}
        <div className="sidebar-header">
          <div
            className="sidebar-brand"
            onClick={() => (isSidebarCollapsed ? handleToggleCollapse() : setActiveTab('ocr'))}
            title={isSidebarCollapsed ? 'Kliknij, aby rozwinąć pasek boczny' : 'OCR & Subtitle Translator'}
          >
            <div className="sidebar-logo">
              <span className="sidebar-logo-text">Ω</span>
              {isSidebarCollapsed && <PanelLeftOpen className="sidebar-logo-hover-icon" size={20} />}
            </div>
            {!isSidebarCollapsed && (
              <div className="sidebar-brand-text">
                <span className="sidebar-title">OCR Translator</span>
                <span className="sidebar-subtitle">& Subtitle Studio</span>
              </div>
            )}
          </div>

          {!isSidebarCollapsed && (
            <button
              type="button"
              className="sidebar-toggle-btn"
              onClick={handleToggleCollapse}
              title="Zwiń pasek boczny"
              aria-label="Zwiń pasek boczny"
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
              title={isSidebarCollapsed ? 'OCR Translator' : undefined}
            >
              <span className="nav-item-icon">
                <Camera size={18} />
              </span>
              {!isSidebarCollapsed && <span className="nav-item-label">OCR Translator</span>}
            </button>

            <button
              type="button"
              className={`sidebar-nav-item ${activeTab === 'subtitles' ? 'active' : ''}`}
              onClick={() => setActiveTab('subtitles')}
              title={isSidebarCollapsed ? 'Tłumacz Napisów' : undefined}
            >
              <span className="nav-item-icon">
                <Subtitles size={18} />
              </span>
              {!isSidebarCollapsed && <span className="nav-item-label">Napisy (Subtitles)</span>}
            </button>

            <button
              type="button"
              className={`sidebar-nav-item ${activeTab === 'chat' ? 'active' : ''}`}
              onClick={() => setActiveTab('chat')}
              title={isSidebarCollapsed ? 'Asystent AI (Chat)' : undefined}
            >
              <span className="nav-item-icon">
                <Bot size={18} />
              </span>
              {!isSidebarCollapsed && <span className="nav-item-label">Asystent AI</span>}
            </button>

            <button
              type="button"
              className={`sidebar-nav-item ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveTab('history')}
              title={isSidebarCollapsed ? `Historia (${history.length})` : undefined}
            >
              <span className="nav-item-icon">
                <HistoryIcon size={18} />
              </span>
              {!isSidebarCollapsed && <span className="nav-item-label">Historia</span>}
              {history.length > 0 && (
                <span className={`nav-item-badge ${isSidebarCollapsed ? 'badge-dot' : ''}`}>
                  {!isSidebarCollapsed ? history.length : ''}
                </span>
              )}
            </button>
          </div>
        </nav>

        {/* Sidebar Footer with Theme Switcher and Settings at the very bottom */}
        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-nav-item"
            onClick={handleToggleTheme}
            title={isSidebarCollapsed ? `Przełącz motyw (${theme === 'dark' ? 'Jasny' : 'Ciemny'})` : undefined}
          >
            <span className="nav-item-icon">
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </span>
            {!isSidebarCollapsed && (
              <span className="nav-item-label">
                {theme === 'dark' ? 'Tryb jasny' : 'Tryb ciemny'}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
            title={isSidebarCollapsed ? 'Ustawienia' : undefined}
          >
            <span className="nav-item-icon">
              <SettingsIcon size={18} />
            </span>
            {!isSidebarCollapsed && <span className="nav-item-label">Ustawienia</span>}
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
        {/* Topbar Header */}
        <header className="topbar">
          <div className="app-header">
            <div className="brand">
              <div className="brand-text">
                <h1>
                  {activeTab === 'ocr' && 'Przechwytywanie i Rozpoznawanie Ekranu (OCR)'}
                  {activeTab === 'subtitles' && 'Zaawansowane Studio Napisów Filmowych'}
                  {activeTab === 'chat' && 'Zintegrowany Asystent Językowy AI'}
                  {activeTab === 'history' && 'Historia Operacji i Tłumaczeń'}
                  {activeTab === 'settings' && 'Konfiguracja Silników i Narzędzi'}
                </h1>
                <div className="subtitle">
                  {activeTab === 'ocr' && 'Przechwytuj obszar ekranu, rozpoznawaj tekst wieloma silnikami i tłumacz w czasie rzeczywistym'}
                  {activeTab === 'subtitles' && 'Tłumaczenie wsadowe SRT i ASS z zachowaniem dokładnych stylów i znaczników'}
                  {activeTab === 'chat' && 'Konsultacja terminologii, stylu kultywacji Donghua i promptów tłumaczeniowych'}
                  {activeTab === 'history' && `Przeglądaj, kopiuj lub wczytuj ponownie (${history.length} zapisanych wpisów)`}
                  {activeTab === 'settings' && 'Wspólna baza kluczy API, silniki OCR, dostawcy tłumaczeń i preferencje'}
                </div>
              </div>
            </div>

            <div className="header-actions">
              <div className="pill calm">
                <span className="dot-indicator dot-working" />
                <span>{settings.translation.active_provider}</span>
              </div>

              <div className="pill calm" title="Globalny skrót klawiszowy">
                <Command size={13} />
                <span className="font-mono">{settings.ui.global_hotkey}</span>
              </div>
            </div>
          </div>
        </header>

        {/* View Component Content */}
        <main className="flex-1 overflow-hidden flex flex-col relative">
          {activeTab === 'ocr' && (
            <OcrView
              settings={settings}
              onUpdateSettings={setSettings}
              onAddHistory={handleAddHistory}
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
