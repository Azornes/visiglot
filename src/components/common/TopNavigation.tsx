import React, { useState, useRef, useEffect, useCallback, useId } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Subtitles,
  Bot,
  History as HistoryIcon,
  Settings as SettingsIcon,
  Command,
} from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useTranslation } from '../../i18n';
import {
  type AppTab,
  type TabHistoryItem,
  LONG_PRESS_MS,
  isEditableTarget,
} from '../../utils/tabHistory';
import { AppLogo } from './AppLogo';

export interface TopNavigationProps {
  activeTab: AppTab;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onJumpToHistoryIndex: (index: number) => void;
  onSelectTab?: (tab: AppTab) => void;
  backEntries: TabHistoryItem[];
  forwardEntries: TabHistoryItem[];
  ocrStatus?: string;
  activeProvider?: string;
  globalHotkey?: string;
}

function getTauriWindow(): ReturnType<typeof getCurrentWindow> | null {
  if (typeof window === 'undefined') return null;
  const internals = (globalThis as unknown as {
    __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } };
  }).__TAURI_INTERNALS__;
  if (!internals?.metadata?.currentWindow?.label) return null;
  try {
    return getCurrentWindow();
  } catch {
    return null;
  }
}

export const TopNavigation: React.FC<TopNavigationProps> = ({
  activeTab,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  onJumpToHistoryIndex,
  onSelectTab,
  backEntries,
  forwardEntries,
  ocrStatus,
  activeProvider,
  globalHotkey,
}) => {
  const { t } = useTranslation();
  const [historyMenu, setHistoryMenu] = useState<'back' | 'forward' | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isLongPressRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const backMenuId = useId();
  const forwardMenuId = useId();

  // Listen for window maximize / restore state
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    const win = getTauriWindow();
    if (win) {
      win.isMaximized().then(setIsMaximized).catch(() => {});
      win.onResized(() => {
        win.isMaximized().then(setIsMaximized).catch(() => {});
      }).then((un) => {
        unlisten = un;
      }).catch(() => {});
    }

    return () => {
      unlisten?.();
    };
  }, []);

  const handleMinimize = useCallback(() => {
    void getTauriWindow()?.minimize().catch(() => {});
  }, []);

  const handleToggleMaximize = useCallback(async () => {
    try {
      const win = getTauriWindow();
      if (!win) return;
      await win.toggleMaximize();
      const max = await win.isMaximized();
      setIsMaximized(max);
    } catch {}
  }, []);

  const handleClose = useCallback(() => {
    void getTauriWindow()?.close().catch(() => {});
  }, []);

  const getTabLabel = useCallback((tab: AppTab): string => {
    switch (tab) {
      case 'ocr':
        return t('nav.ocr');
      case 'subtitles':
        return t('nav.subtitles');
      case 'chat':
        return t('nav.chat');
      case 'history':
        return t('nav.history');
      case 'settings':
        return t('nav.settings');
    }
  }, [t]);

  const getTabIcon = useCallback((tab: AppTab, size = 15) => {
    switch (tab) {
      case 'ocr':
        return <Camera size={size} />;
      case 'subtitles':
        return <Subtitles size={size} />;
      case 'chat':
        return <Bot size={size} />;
      case 'history':
        return <HistoryIcon size={size} />;
      case 'settings':
        return <SettingsIcon size={size} />;
    }
  }, []);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const closeHistoryMenu = useCallback(() => {
    setHistoryMenu(null);
    clearHoldTimer();
    isLongPressRef.current = false;
  }, [clearHoldTimer]);

  const handleNavPointerDown = useCallback((type: 'back' | 'forward', e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    isLongPressRef.current = false;
    clearHoldTimer();

    holdTimerRef.current = setTimeout(() => {
      isLongPressRef.current = true;
      setHistoryMenu(type);
    }, LONG_PRESS_MS);
  }, [clearHoldTimer]);

  const handleNavPointerUp = useCallback(() => {
    clearHoldTimer();
  }, [clearHoldTimer]);

  const handleNavPointerLeave = useCallback(() => {
    clearHoldTimer();
  }, [clearHoldTimer]);

  const handleNavClick = useCallback((type: 'back' | 'forward') => {
    if (isLongPressRef.current) {
      isLongPressRef.current = false;
      return;
    }
    if (historyMenu) {
      closeHistoryMenu();
      return;
    }
    if (type === 'back') {
      if (canGoBack) onGoBack();
    } else {
      if (canGoForward) onGoForward();
    }
  }, [canGoBack, canGoForward, closeHistoryMenu, historyMenu, onGoBack, onGoForward]);

  const handleNavContextMenu = useCallback((type: 'back' | 'forward', e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    clearHoldTimer();
    if ((type === 'back' && canGoBack && backEntries.length > 0) ||
        (type === 'forward' && canGoForward && forwardEntries.length > 0)) {
      setHistoryMenu(type);
    }
  }, [backEntries.length, canGoBack, canGoForward, clearHoldTimer, forwardEntries.length]);

  const handleSelectHistoryEntry = useCallback((index: number) => {
    closeHistoryMenu();
    onJumpToHistoryIndex(index);
  }, [closeHistoryMenu, onJumpToHistoryIndex]);

  // Global keyboard shortcuts (Alt+ArrowLeft / Alt+ArrowRight) and Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && historyMenu) {
        closeHistoryMenu();
        return;
      }

      // Check Alt + ArrowLeft / ArrowRight while guarding against AltGr (Ctrl+Alt)
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !isEditableTarget(e.target)) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          if (canGoBack) onGoBack();
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          if (canGoForward) onGoForward();
          return;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canGoBack, canGoForward, closeHistoryMenu, historyMenu, onGoBack, onGoForward]);

  // Close menu on outside click
  useEffect(() => {
    if (!historyMenu) return;

    const handlePointerDownOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        closeHistoryMenu();
      }
    };

    window.addEventListener('mousedown', handlePointerDownOutside);
    return () => window.removeEventListener('mousedown', handlePointerDownOutside);
  }, [closeHistoryMenu, historyMenu]);

  return (
    <header
      data-tauri-drag-region
      className="topbar w-full select-none flex items-center justify-between"
      ref={containerRef}
      onDoubleClick={handleToggleMaximize}
    >
      {/* Left: App Brand & Active Tab Breadcrumb */}
      <div
        data-tauri-drag-region="false"
        className="flex items-center gap-2 pl-3 shrink-0 font-medium h-full"
      >
        <button
          type="button"
          className="flex items-center gap-2 cursor-pointer select-none bg-transparent border-none p-0 text-left hover:opacity-85 transition-opacity"
          onClick={() => onSelectTab?.('ocr')}
          title="Visiglot - OCR & Subtitle Studio"
        >
          <AppLogo size={20} className="shrink-0" />
          <span className="font-bold text-sm tracking-tight text-[var(--fg-heading)]">Visiglot</span>
        </button>

        <div className="w-px h-3.5 bg-[var(--border)] mx-1 shrink-0" />

        <div className="flex items-center gap-1.5 min-w-0 text-xs text-[var(--fg-dim)]">
          <span className="text-[var(--accent)] shrink-0 flex items-center">{getTabIcon(activeTab, 15)}</span>
          <span className="font-medium text-[var(--fg)] truncate">{getTabLabel(activeTab)}</span>
          {activeTab === 'ocr' && ocrStatus && (
            <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] opacity-75 truncate max-w-xs pl-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
              <span className="truncate">{ocrStatus}</span>
            </span>
          )}
        </div>
      </div>

      {/* Center: Draggable area */}
      <div data-tauri-drag-region className="flex-1 min-w-0 h-full cursor-default" />

      {/* Right Side: Chips + Back/Forward Buttons + Windows Window Controls */}
      <div className="flex items-center h-full shrink-0">
        {/* Active Provider Chip */}
        {activeProvider && (
          <div
            data-tauri-drag-region="false"
            className="hidden lg:flex items-center gap-1.5 px-2.5 py-0.5 mr-2 rounded-full text-[11px] font-medium bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)] shadow-2xs"
            title={`Aktywny dostawca: ${activeProvider}`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
            <span className="truncate max-w-[120px]">{activeProvider}</span>
          </div>
        )}

        {/* Global Hotkey Chip */}
        {globalHotkey && (
          <div
            data-tauri-drag-region="false"
            className="hidden xl:flex items-center gap-1 px-2.5 py-0.5 mr-2 rounded-full text-[11px] font-mono bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)] shadow-2xs"
            title="Globalny skrót klawiszowy OCR"
          >
            <Command size={11} className="text-[var(--accent)] shrink-0" />
            <span>{globalHotkey}</span>
          </div>
        )}

        {/* Navigation Buttons: Back and Forward (directly next to window controls, exactly like shinden-client) */}
        <div data-tauri-drag-region="false" className="flex items-center gap-0.5 pr-1.5">
          {/* Back Button with Chrome-style hold / right-click popup */}
          <div className="relative">
            <button
              type="button"
              data-testid="nav-back-button"
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer select-none ${
                canGoBack
                  ? 'text-[var(--fg)] hover:bg-[var(--panel-hover)] active:bg-[var(--panel)]'
                  : 'text-[var(--fg-dim)] opacity-30 cursor-not-allowed pointer-events-none'
              }`}
              disabled={!canGoBack}
              title={t('nav.backTooltip')}
              aria-label={t('nav.back')}
              aria-haspopup="menu"
              aria-expanded={historyMenu === 'back'}
              aria-controls={historyMenu === 'back' ? backMenuId : undefined}
              onClick={() => handleNavClick('back')}
              onPointerDown={(e) => handleNavPointerDown('back', e)}
              onPointerUp={handleNavPointerUp}
              onPointerLeave={handleNavPointerLeave}
              onContextMenu={(e) => handleNavContextMenu('back', e)}
            >
              <ArrowLeft size={15} />
            </button>

            {historyMenu === 'back' && backEntries.length > 0 && (
              <div
                id={backMenuId}
                className="absolute right-0 top-full mt-1.5 z-[150] min-w-60 max-w-xs rounded-xl border border-[var(--border)] bg-[var(--panel)] p-1.5 shadow-2xl animate-in fade-in zoom-in-95 duration-100"
                role="menu"
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--fg-dim)] border-b border-[var(--border)]/40 mb-1 pb-1">
                  {t('nav.backHistoryTitle')}
                </div>
                <div className="flex flex-col gap-0.5 max-h-64 overflow-y-auto custom-scrollbar">
                  {backEntries.map((item) => (
                    <button
                      key={item.index}
                      type="button"
                      className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors cursor-pointer"
                      onClick={() => handleSelectHistoryEntry(item.index)}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[var(--accent)] shrink-0">{getTabIcon(item.tab, 14)}</span>
                        <span className="truncate font-medium">{getTabLabel(item.tab)}</span>
                      </div>
                      <span className="text-[10px] font-mono text-[var(--fg-dim)] shrink-0 px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                        #{item.index + 1}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Forward Button with Chrome-style hold / right-click popup */}
          <div className="relative">
            <button
              type="button"
              data-testid="nav-forward-button"
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer select-none ${
                canGoForward
                  ? 'text-[var(--fg)] hover:bg-[var(--panel-hover)] active:bg-[var(--panel)]'
                  : 'text-[var(--fg-dim)] opacity-30 cursor-not-allowed pointer-events-none'
              }`}
              disabled={!canGoForward}
              title={t('nav.forwardTooltip')}
              aria-label={t('nav.forward')}
              aria-haspopup="menu"
              aria-expanded={historyMenu === 'forward'}
              aria-controls={historyMenu === 'forward' ? forwardMenuId : undefined}
              onClick={() => handleNavClick('forward')}
              onPointerDown={(e) => handleNavPointerDown('forward', e)}
              onPointerUp={handleNavPointerUp}
              onPointerLeave={handleNavPointerLeave}
              onContextMenu={(e) => handleNavContextMenu('forward', e)}
            >
              <ArrowRight size={15} />
            </button>

            {historyMenu === 'forward' && forwardEntries.length > 0 && (
              <div
                id={forwardMenuId}
                className="absolute right-0 top-full mt-1.5 z-[150] min-w-60 max-w-xs rounded-xl border border-[var(--border)] bg-[var(--panel)] p-1.5 shadow-2xl animate-in fade-in zoom-in-95 duration-100"
                role="menu"
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--fg-dim)] border-b border-[var(--border)]/40 mb-1 pb-1">
                  {t('nav.forwardHistoryTitle')}
                </div>
                <div className="flex flex-col gap-0.5 max-h-64 overflow-y-auto custom-scrollbar">
                  {forwardEntries.map((item) => (
                    <button
                      key={item.index}
                      type="button"
                      className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors cursor-pointer"
                      onClick={() => handleSelectHistoryEntry(item.index)}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[var(--accent)] shrink-0">{getTabIcon(item.tab, 14)}</span>
                        <span className="truncate font-medium">{getTabLabel(item.tab)}</span>
                      </div>
                      <span className="text-[10px] font-mono text-[var(--fg-dim)] shrink-0 px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                        #{item.index + 1}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Windows Window Controls (Minimize, Maximize/Restore, Close) directly on the bar */}
        <div className="flex items-stretch h-full self-stretch shrink-0" data-tauri-drag-region="false">
          <button
            type="button"
            data-testid="window-minimize"
            className="w-[46px] h-full flex items-center justify-center text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer select-none"
            title={t('nav.minimize')}
            aria-label={t('nav.minimize')}
            onClick={handleMinimize}
          >
            <svg className="w-2.5 h-2.5" viewBox="0 0 10 1" fill="currentColor">
              <rect width="10" height="1" />
            </svg>
          </button>

          <button
            type="button"
            data-testid="window-maximize"
            className="w-[46px] h-full flex items-center justify-center text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer select-none"
            title={isMaximized ? t('nav.restore') : t('nav.maximize')}
            aria-label={isMaximized ? t('nav.restore') : t('nav.maximize')}
            onClick={handleToggleMaximize}
          >
            {isMaximized ? (
              <svg className="w-2.5 h-2.5" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
                <path d="M2.5 2.5V0.5H9.5V7.5H7.5" />
                <rect x="0.5" y="2.5" width="7" height="7" />
              </svg>
            ) : (
              <svg className="w-2.5 h-2.5" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
                <rect x="0.5" y="0.5" width="9" height="9" />
              </svg>
            )}
          </button>

          <button
            type="button"
            data-testid="window-close"
            className="w-[46px] h-full flex items-center justify-center text-[var(--fg-dim)] hover:text-white hover:bg-[#c42b1c] active:bg-[#b22618] transition-colors cursor-pointer select-none"
            title={t('nav.close')}
            aria-label={t('nav.close')}
            onClick={handleClose}
          >
            <svg className="w-2.5 h-2.5 stroke-current" viewBox="0 0 10 10" fill="none">
              <path d="M0.8 0.8l8.4 8.4m0-8.4l-8.4 8.4" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>
    </header>
  );
};
