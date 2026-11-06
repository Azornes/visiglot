import React, { useEffect, useState, useRef, useCallback } from 'react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { api } from '../../api/tauri';

interface GameHudPayload {
  text: string;
  width?: number;
  height?: number;
}

export interface GameHudOverlayProps {
  text?: string;
  initialX?: number;
  initialY?: number;
  width?: number;
  height?: number;
  onClose?: () => void;
}

export const GameHudOverlay: React.FC<GameHudOverlayProps> = ({
  text: initialText,
  onClose,
}) => {
  const [text, setText] = useState<string>(initialText || '');
  const [hudSize, setHudSize] = useState<{ width: number; height: number }>({ width: 300, height: 40 });
  const [fontSizeOffset, setFontSizeOffset] = useState<number>(0);
  const [isFading, setIsFading] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = useCallback(async () => {
    onClose?.();
    try {
      await api.hideGameHud();
    } catch (err) {
      console.error('Failed to hide game hud:', err);
    }
  }, [onClose]);

  // Ensure window base and html/body are transparent so the blurred glass widget floats cleanly
  useEffect(() => {
    document.documentElement.classList.add('bg-transparent-hud');
    document.body.classList.add('bg-transparent-hud');
    document.documentElement.style.setProperty('background', 'transparent', 'important');
    document.body.style.setProperty('background', 'transparent', 'important');
    const root = document.getElementById('root');
    if (root) {
      root.style.setProperty('background', 'transparent', 'important');
    }
  }, []);

  useEffect(() => {
    if (initialText) {
      setText(initialText);
    }
  }, [initialText]);

  // Handle incoming translation updates & auto-dismiss (60s like Python version)
  useEffect(() => {
    let unlisten: (() => void) | undefined;

    const resetTimer = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
      setIsFading(false);

      // Start fade out at 57 seconds
      fadeTimerRef.current = setTimeout(() => {
        setIsFading(true);
      }, 57000);

      // Dismiss completely at 60 seconds (like original Python version)
      timerRef.current = setTimeout(() => {
        close();
      }, 60000);
    };

    listen<GameHudPayload>('game-hud-update', (event) => {
      if (event.payload && event.payload.text) {
        setText(event.payload.text);
        if (event.payload.width && event.payload.height) {
          setHudSize({ width: event.payload.width, height: event.payload.height });
        }
        resetTimer();
      }
    }).then((un) => {
      unlisten = un;
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      if (unlisten) unlisten();
      if (timerRef.current) clearTimeout(timerRef.current);
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [close]);

  // Mouse controls (identical to original Python program):
  // - Left click (button 0): Smooth native window drag across any monitor
  // - Middle click (button 1): Instant destroy/close
  // - Right click: Instant destroy/close
  const handleMouseDown = async (e: React.MouseEvent) => {
    if (e.button === 1) {
      e.preventDefault();
      e.stopPropagation();
      await close();
      return;
    }
    if (e.button === 0) {
      // First try Rust backend command for direct compositor dragging
      try {
        await api.dragGameHud();
      } catch {
        try {
          const appWindow = getCurrentWebviewWindow();
          await appWindow.startDragging();
        } catch {
          // Fallback to data-tauri-drag-region
        }
      }
    }
  };

  const handleContextMenu = async (e: React.MouseEvent) => {
    e.preventDefault();
    await close();
  };

  // Ctrl+Wheel to resize font size on the fly
  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) {
      e.preventDefault();
      setFontSizeOffset((prev) => Math.max(-6, Math.min(14, prev + (e.deltaY < 0 ? 1 : -1))));
    }
  };

  // Double-click to copy text quickly
  const handleDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (text) {
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    }
  };

  // Dynamic font size proportional to selection height and text length
  const computeFontSize = () => {
    const h = hudSize.height || 36;
    const len = text.length;
    let base = Math.floor(h * 0.52);
    if (len > 120) base = Math.min(base, 13);
    else if (len > 60) base = Math.min(base, 15);
    else if (len > 30) base = Math.min(base, 17);
    else base = Math.min(base, 21);

    return `${Math.max(12, Math.min(28, base + fontSizeOffset))}px`;
  };

  return (
    <div
      id="game-hud-root"
      data-tauri-drag-region
      onMouseDown={handleMouseDown}
      onContextMenu={handleContextMenu}
      onWheel={handleWheel}
      onDoubleClick={handleDoubleClick}
      title="Przeciągaj lewym przyciskiem myszy. Kliknij kółkiem (środkowym) lub prawym, aby zamknąć."
      className="w-screen h-screen flex items-center justify-center select-none box-border cursor-move overflow-hidden p-1.5"
      style={{
        backgroundColor: 'rgba(12, 16, 24, 0.52)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        borderRadius: '10px',
        border: '1px solid rgba(255, 255, 255, 0.14)',
        boxShadow: '0 4px 20px rgba(0, 0, 0, 0.45)',
        opacity: isFading ? 0 : 1,
        transition: 'opacity 3s ease-out',
      }}
    >
      <div
        data-tauri-drag-region
        className="w-full h-full flex items-center justify-center text-center px-2 pointer-events-none"
      >
        <span
          data-tauri-drag-region
          className="font-bold text-white tracking-wide leading-snug break-words select-none"
          style={{
            fontSize: computeFontSize(),
            color: '#ffffff',
            textShadow:
              '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, -2px 0 0 #000, 2px 0 0 #000, 0 -2px 0 #000, 0 2px 0 #000, 0 2px 4px rgba(0,0,0,0.95)',
          }}
        >
          {text}
        </span>
      </div>

      {copied && (
        <div className="absolute bottom-0 right-1 text-[9px] bg-black/80 text-emerald-400 font-mono px-1 py-0.2 rounded border border-emerald-500/40 pointer-events-none">
          Skopiowano!
        </div>
      )}
    </div>
  );
};
