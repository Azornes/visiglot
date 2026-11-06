import React, { useEffect, useState, useRef, useCallback } from 'react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { api } from '../../api/tauri';

interface GameHudPayload {
  text: string;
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

      // Dismiss completely at 60 seconds
      timerRef.current = setTimeout(() => {
        close();
      }, 60000);
    };

    listen<GameHudPayload>('game-hud-update', (event) => {
      if (event.payload && event.payload.text) {
        setText(event.payload.text);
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

  // Mouse controls:
  // - Left click (button 0): Native window drag across any monitor
  // - Middle click (button 1): Instant destroy/close (identical to original Python program)
  // - Right click: Instant close
  const handleMouseDown = async (e: React.MouseEvent) => {
    if (e.button === 1) {
      e.preventDefault();
      e.stopPropagation();
      await close();
      return;
    }
    if (e.button === 0) {
      try {
        const appWindow = getCurrentWebviewWindow();
        await appWindow.startDragging();
      } catch {
        // Fallback to data-tauri-drag-region
      }
    }
  };

  const handleContextMenu = async (e: React.MouseEvent) => {
    e.preventDefault();
    await close();
  };

  // Optional: Ctrl+Wheel to resize font size on the fly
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

  // Dynamic base font size according to text length
  const computeFontSize = () => {
    const len = text.length;
    let base = 18;
    if (len > 220) base = 13;
    else if (len > 140) base = 14;
    else if (len > 80) base = 16;
    else if (len < 25) base = 20;

    return `${base + fontSizeOffset}px`;
  };

  return (
    <div
      data-tauri-drag-region
      onMouseDown={handleMouseDown}
      onContextMenu={handleContextMenu}
      onWheel={handleWheel}
      onDoubleClick={handleDoubleClick}
      title="Przeciągaj lewym przyciskiem myszy. Kliknij kółkiem (środkowym) lub prawym, aby zamknąć."
      className="w-screen h-screen flex flex-col items-center justify-center p-3 select-none box-border cursor-move overflow-hidden"
      style={{
        backgroundColor: 'rgba(10, 12, 18, 0.58)',
        backdropFilter: 'blur(22px)',
        WebkitBackdropFilter: 'blur(22px)',
        borderRadius: '16px',
        border: '1px solid rgba(255, 255, 255, 0.16)',
        boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.65)',
        opacity: isFading ? 0 : 1,
        transition: 'opacity 3s ease-out, background-color 0.2s ease',
      }}
    >
      <div
        data-tauri-drag-region
        className="w-full h-full flex items-center justify-center text-center px-2 pointer-events-none"
      >
        <div
          data-tauri-drag-region
          className="font-bold text-white tracking-wide leading-snug break-words max-h-full overflow-hidden"
          style={{
            fontSize: computeFontSize(),
            textShadow:
              '-1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000, 0 3px 8px rgba(0,0,0,0.95)',
          }}
        >
          {text || 'Oczekiwanie na tłumaczenie...'}
        </div>
      </div>

      {copied && (
        <div className="absolute bottom-1 right-2 text-[10px] bg-emerald-500/80 text-white font-mono px-1.5 py-0.5 rounded shadow pointer-events-none animate-pulse">
          Skopiowano!
        </div>
      )}
    </div>
  );
};
