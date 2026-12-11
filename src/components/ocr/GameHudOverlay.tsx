import { useTranslation } from '../../i18n';
import React, { useEffect, useState, useRef, useCallback } from 'react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { Languages, Lock, Unlock, X } from 'lucide-react';
import { api } from '../../api/tauri';
import { logger } from '../../services/logger';
import { solveBlockLayout, buildGlyphStrokeTextShadow } from '../../layoutSolver';
import type { ColorSpan, DetectedLine, TextColorProfile } from '../../types';
import { writeTextToClipboard } from '../../shared-ui';
import {
  resolveLineTranslation,
  splitNonEmptyLines,
} from '../../utils/translationTextPipeline';

interface GameHudPayload {
  text: string;
  sourceText?: string;
  mode?: 'floating' | 'inplace';
  width?: number;
  height?: number;
  originX?: number;
  originY?: number;
  selW?: number;
  selH?: number;
  lines?: DetectedLine[];
  colorProfile?: TextColorProfile;
}

export interface GameHudOverlayProps {
  text?: string;
  onClose?: () => void;
}

export const GameHudOverlay: React.FC<GameHudOverlayProps> = ({
  text: initialText,
  onClose,
}) => {
  const { t } = useTranslation();

  const [text, setText] = useState<string>(initialText || '');
  const [sourceText, setSourceText] = useState<string>('');
  const [hudMode, setHudMode] = useState<'floating' | 'inplace'>('floating');
  const [lines, setLines] = useState<DetectedLine[]>([]);
  const [colorProfile, setColorProfile] = useState<TextColorProfile | undefined>();
  const [hudSize, setHudSize] = useState<{ width: number; height: number }>({ width: 300, height: 40 });
  const [fontSizeOffset, setFontSizeOffset] = useState<number>(0);
  const [hudOpacity, setHudOpacity] = useState<number>(0.94);
  const [isClickThrough, setIsClickThrough] = useState<boolean>(false);
  const [showBilingual, setShowBilingual] = useState<boolean>(false);
  const [isFading, setIsFading] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  const contentRef = useRef<HTMLSpanElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hudCoordsRef = useRef<{ originX?: number; originY?: number; selW?: number; selH?: number }>({});

  // High-performance, zero-lag dragging refs
  const isDraggingRef = useRef<boolean>(false);
  const dragStartRef = useRef<{ pointerX: number; pointerY: number; winX: number; winY: number }>({
    pointerX: 0,
    pointerY: 0,
    winX: 0,
    winY: 0,
  });
  const rafRef = useRef<number | null>(null);
  const pendingPosRef = useRef<{ x: number; y: number } | null>(null);

  const toggleClickThrough = useCallback(async (forceNext?: boolean) => {
    setIsClickThrough((prev) => {
      const next = forceNext !== undefined ? forceNext : !prev;
      api.setGameHudClickThrough(next).catch((err) => {
        logger.error('GameHud', 'Failed to toggle click-through mode', err);
      });
      return next;
    });
  }, []);

  const close = useCallback(async () => {
    onClose?.();
    try {
      await api.setGameHudClickThrough(false).catch(() => {});
      await api.hideGameHud();
    } catch (err) {
      logger.error('GameHud', 'Failed to hide game hud', err);
    }
  }, [onClose]);

  // Ensure window base and html/body are completely transparent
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

  // Handle incoming translation updates & auto-dismiss (60s like Python original)
  useEffect(() => {
    let unlisten: (() => void) | undefined;

    const resetTimer = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
      setIsFading(false);

      // Fade out in the last 3 seconds
      fadeTimerRef.current = setTimeout(() => {
        setIsFading(true);
      }, 57000);

      // Dismiss completely at 60 seconds (identical to original Python version)
      timerRef.current = setTimeout(() => {
        close();
      }, 60000);
    };

    const applyPayload = (p: GameHudPayload) => {
      if (p.text !== undefined) {
        setText(p.text);
      }
      if (p.sourceText !== undefined) {
        setSourceText(p.sourceText);
      } else if (p.lines && p.lines.length > 0) {
        setSourceText(
          p.lines
            .map((l) => l.text)
            .filter(Boolean)
            .join('\n')
        );
      }
      if (p.mode) {
        setHudMode(p.mode);
      }
      if (p.lines) {
        setLines(p.lines);
      }
      if (p.colorProfile) {
        setColorProfile(p.colorProfile);
      }
      if (p.width && p.height) {
        setHudSize({ width: p.width, height: p.height });
      }
      hudCoordsRef.current = {
        originX: p.originX,
        originY: p.originY,
        selW: p.selW,
        selH: p.selH,
      };
      resetTimer();
    };

    // 1. Initial cached state from backend in case event fired before mount
    api.getGameHudState().then((cached) => {
      if (cached && (cached.text || (cached.lines && cached.lines.length > 0))) {
        applyPayload(cached);
      }
    }).catch(() => {});

    // 2. Real-time update listener (Tauri IPC + browser CustomEvent fallback)
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      listen<GameHudPayload>('game-hud-update', (event) => {
        if (event.payload && (event.payload.text || (event.payload.lines && event.payload.lines.length > 0))) {
          applyPayload(event.payload);
        }
      })
        .then((un) => {
          unlisten = un;
        })
        .catch(() => {});
    }

    const handleBrowserHudUpdate = (e: Event) => {
      const custom = e as CustomEvent<GameHudPayload>;
      if (custom.detail && (custom.detail.text || (custom.detail.lines && custom.detail.lines.length > 0))) {
        applyPayload(custom.detail);
      }
    };
    window.addEventListener('visiglot-game-hud-update', handleBrowserHudUpdate);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void close();
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        void toggleClickThrough();
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setShowBilingual((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      if (unlisten) unlisten();
      if (timerRef.current) clearTimeout(timerRef.current);
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      window.removeEventListener('visiglot-game-hud-update', handleBrowserHudUpdate);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [close, toggleClickThrough]);

  // Dynamic measuring to guarantee that text is NEVER cut off in floating mode
  useEffect(() => {
    if (hudMode === 'inplace') return;
    if (!contentRef.current || !text) return;
    const rect = contentRef.current.getBoundingClientRect();
    const measuredW = Math.ceil(rect.width) + 40;
    const measuredH = Math.ceil(rect.height) + 16;

    if (measuredW > hudSize.width || measuredH > hudSize.height) {
      const newW = Math.max(hudSize.width, measuredW);
      const newH = Math.max(hudSize.height, measuredH);
      setHudSize({ width: newW, height: newH });

      const originX = hudCoordsRef.current.originX;
      const originY = hudCoordsRef.current.originY;
      const selW = hudCoordsRef.current.selW;
      const selH = hudCoordsRef.current.selH;

      let newX: number | undefined;
      let newY: number | undefined;

      if (originX !== undefined && selW !== undefined) {
        newX = Math.max(10, Math.round(originX + (selW - newW) / 2));
      }
      if (originY !== undefined && selH !== undefined) {
        newY = originY - newH - 6 >= 0 ? originY - newH - 6 : originY + selH + 6;
      }

      api.resizeGameHud(newW, newH, newX, newY).catch(() => {});
    }
  }, [hudMode, text, fontSizeOffset, hudSize.width, hudSize.height]);

  // Mouse drag & click controls:
  // - Left click (button 0): Native OS drag or RAF-throttled smooth movement (0 lag)
  // - Middle click (button 1): Instant destroy/close (Tkinter <Button-2>)
  // - Right click (button 2): Instant destroy/close
  const handlePointerDown = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      e.stopPropagation();
      await close();
      return;
    }
    if (e.button === 0) {
      try {
        const appWindow = getCurrentWebviewWindow();
        await appWindow.startDragging();
        return;
      } catch {
        // Fallback to RAF-throttled pointer capture
      }

      try {
        const appWindow = getCurrentWebviewWindow();
        const pos = await appWindow.outerPosition();
        dragStartRef.current = {
          pointerX: e.screenX,
          pointerY: e.screenY,
          winX: pos.x,
          winY: pos.y,
        };
        isDraggingRef.current = true;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch (err) {
        logger.error('GameHud', 'Failed to init pointer drag', err);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    const dx = e.screenX - dragStartRef.current.pointerX;
    const dy = e.screenY - dragStartRef.current.pointerY;
    pendingPosRef.current = {
      x: dragStartRef.current.winX + dx,
      y: dragStartRef.current.winY + dy,
    };

    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        if (pendingPosRef.current) {
          api.setGameHudPosition(pendingPosRef.current.x, pendingPosRef.current.y).catch(() => {});
        }
        rafRef.current = null;
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDraggingRef.current && e.button === 0) {
      isDraggingRef.current = false;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {}
    }
  };

  const handleContextMenu = async (e: React.MouseEvent) => {
    e.preventDefault();
    await close();
  };

  // Ctrl+Wheel to resize font size dynamically, Alt+Wheel to adjust HUD opacity
  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) {
      e.preventDefault();
      setFontSizeOffset((prev) => Math.max(-6, Math.min(14, prev + (e.deltaY < 0 ? 1 : -1))));
    } else if (e.altKey) {
      e.preventDefault();
      setHudOpacity((prev) =>
        Math.max(0.35, Math.min(1, Number((prev + (e.deltaY < 0 ? 0.08 : -0.08)).toFixed(2))))
      );
    }
  };

  // Double-click to quickly copy text to clipboard
  const handleDoubleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (text) {
      const ok = await writeTextToClipboard(text);
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }
    }
  };

  // Universal, pixel-driven color mapper: matches pixel-detected accent spans directly to the translated text
  const renderLineWithColorSpans = (lineText: string, baseColor: string, colorSpans?: ColorSpan[]) => {
    if (!lineText) return null;
    if (!colorSpans || colorSpans.length <= 1) {
      return <span style={{ color: baseColor }}>{lineText}</span>;
    }

    const accentSpans = colorSpans.filter((s) => s.is_accent);
    if (accentSpans.length === 0) {
      return <span style={{ color: baseColor }}>{lineText}</span>;
    }

    // Segment translated text by matching words or tokens from pixel-detected accent spans
    let segments: Array<{ text: string; color: string }> = [{ text: lineText, color: baseColor }];

    for (const span of accentSpans) {
      const rawTarget = span.text.trim();
      if (!rawTarget) continue;

      // Targets: exact text (e.g. "(#2372)", "Handy", "[Sword]"), and number variants if enclosed
      const candidateTargets: string[] = [rawTarget];
      const numMatch = rawTarget.match(/\d+/);
      if (numMatch && numMatch[0] !== rawTarget) {
        candidateTargets.push(`(#${numMatch[0]})`);
        candidateTargets.push(`#${numMatch[0]}`);
      }

      let matched = false;
      for (const target of candidateTargets) {
        if (matched) break;

        const nextSegments: Array<{ text: string; color: string }> = [];
        let foundInAny = false;

        for (const seg of segments) {
          if (seg.color !== baseColor) {
            nextSegments.push(seg);
            continue;
          }

          const idx = seg.text.indexOf(target);
          if (idx !== -1 && !foundInAny) {
            foundInAny = true;
            matched = true;
            const before = seg.text.slice(0, idx);
            const match = seg.text.slice(idx, idx + target.length);
            const after = seg.text.slice(idx + target.length);
            if (before) nextSegments.push({ text: before, color: baseColor });
            nextSegments.push({ text: match, color: span.color });
            if (after) nextSegments.push({ text: after, color: baseColor });
          } else {
            nextSegments.push(seg);
          }
        }

        if (foundInAny) {
          segments = nextSegments;
        }
      }
    }

    return (
      <>
        {segments.map((seg, i) => (
          <span key={i} style={{ color: seg.color }}>
            {seg.text}
          </span>
        ))}
      </>
    );
  };

  const isDark = colorProfile?.is_dark_bg ?? true;
  const textColor = colorProfile?.text_color || '#ffffff';
  const bgColor = colorProfile?.bg_color
    ? colorProfile.bg_color
    : isDark
      ? 'rgba(16, 20, 26, 0.92)'
      : 'rgba(240, 240, 240, 0.94)';
  const strokeColor = colorProfile?.stroke_color || (isDark ? '#000000' : '#ffffff');

  // Dynamic font size for floating mode
  const computeFontSize = () => {
    const h = hudSize.height || 36;
    const len = text.length;
    let base = Math.floor(h * 0.50);
    if (len > 120) base = Math.min(base, 13);
    else if (len > 60) base = Math.min(base, 15);
    else if (len > 30) base = Math.min(base, 17);
    else base = Math.min(base, 20);

    return `${Math.max(12, Math.min(26, base + fontSizeOffset))}px`;
  };

  // RENDER: In-Place Text Replacement Mode
  if (hudMode === 'inplace') {
    const transLines = splitNonEmptyLines(text);

    return (
      <div
        id="game-hud-root"
        data-tauri-drag-region
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onContextMenu={handleContextMenu}
        onWheel={handleWheel}
        onDoubleClick={handleDoubleClick}
        title={t('tooltips.gameHudDragTip')}
        className="w-full h-full select-none box-border cursor-move overflow-visible relative"
        style={{
          backgroundColor: 'transparent',
          opacity: isFading ? 0 : hudOpacity,
          transition: 'opacity 3s ease-out',
        }}
      >
        <div data-tauri-drag-region className="w-full h-full relative pointer-events-none">
          {lines && lines.length > 0 ? (
            lines.map((line, idx) => {
              const lineText = resolveLineTranslation(line, idx, lines.length, text, transLines, {
                singleLineUsesFullText: true,
              });
              if (!lineText) return null;

              const isUnchanged = lineText.trim().toLowerCase() === line.text.trim().toLowerCase();
              const hasAnyTranslatedLine = lines.some((l, i) => {
                const lt = resolveLineTranslation(l, i, lines.length, text, transLines, {
                  singleLineUsesFullText: true,
                });
                return lt && lt.trim().toLowerCase() !== l.text.trim().toLowerCase();
              });
              if (isUnchanged && hasAnyTranslatedLine) {
                return null;
              }

              const solved = solveBlockLayout(
                {
                  ...line,
                  translated_text: lineText,
                },
                fontSizeOffset
              );

              const lineBold = line.is_bold ?? false;
              const lineBg = line.bg_color || bgColor;
              const lineTextCol = line.text_color || textColor;
              const tight = line.tight_bounds || {
                x: line.x,
                y: line.y,
                w: line.width,
                h: line.height,
              };
              const inpaintBounds = line.inpaint_bounds || tight;
              const glyphHaloShadow = buildGlyphStrokeTextShadow(lineBg, solved.fontSizePx);

              return (
                <React.Fragment key={idx}>
                  {line.inpainted_patch_url && (
                    <img
                      src={line.inpainted_patch_url}
                      alt=""
                      draggable={false}
                      data-tauri-drag-region
                      className="absolute pointer-events-none select-none"
                      style={{
                        left: `${Math.max(0, inpaintBounds.x)}px`,
                        top: `${Math.max(0, inpaintBounds.y)}px`,
                        width: `${Math.max(1, inpaintBounds.w)}px`,
                        height: `${Math.max(1, inpaintBounds.h)}px`,
                        background: 'transparent',
                        imageRendering: 'pixelated',
                      }}
                    />
                  )}

                  <div
                    data-tauri-drag-region
                    className="absolute pointer-events-auto select-none"
                    style={{
                      left: `${solved.renderBox.x}px`,
                      top: `${solved.renderBox.y}px`,
                      width:
                        solved.alignment === 'center' || solved.lines.length > 1
                          ? `${solved.renderBox.w}px`
                          : 'max-content',
                      height: solved.lines.length === 1 ? `${solved.renderBox.h}px` : undefined,
                      maxWidth: `${solved.maxAllowedW}px`,
                      maxHeight: solved.lines.length === 1 ? `${solved.renderBox.h}px` : undefined,
                      display: solved.lines.length === 1 ? 'flex' : 'block',
                      alignItems: solved.lines.length === 1 ? 'center' : undefined,
                      justifyContent:
                        solved.lines.length === 1
                          ? solved.alignment === 'center'
                            ? 'center'
                            : solved.alignment === 'right'
                              ? 'flex-end'
                              : 'flex-start'
                          : undefined,
                      overflow: 'visible',
                      background: 'transparent',
                      fontFamily: '"Roboto Condensed", "Bahnschrift", "Segoe UI Variable Text", "Arial Narrow", -apple-system, system-ui, sans-serif',
                      fontVariationSettings: `'wdth' ${solved.fontStretchPct}`,
                      letterSpacing: `${solved.letterSpacingEm}em`,
                      fontSize: `${solved.fontSizePx}px`,
                      lineHeight: solved.lines.length > 1 ? `${solved.lineHeightPx}px` : 1.0,
                      fontWeight: solved.fontWeight ?? (lineBold ? 600 : 400),
                      textTransform: solved.isAllCaps ? 'uppercase' : undefined,
                      textAlign: solved.alignment as React.CSSProperties['textAlign'],
                      WebkitTextStroke: `2.5px ${lineBg}`,
                      paintOrder: 'stroke fill',
                      textShadow: glyphHaloShadow,
                    }}
                  >
                    {solved.lines.map((lStr, lIdx) => (
                      <div
                        key={lIdx}
                        data-tauri-drag-region
                        style={{
                          whiteSpace: solved.lines.length > 1 ? 'pre-wrap' : 'nowrap',
                          wordBreak: solved.lines.length > 1 ? 'break-word' : 'normal',
                          textOverflow: 'ellipsis',
                          overflow: 'visible',
                        }}
                      >
                        {renderLineWithColorSpans(lStr, lineTextCol, line.color_spans)}
                      </div>
                    ))}
                  </div>
                </React.Fragment>
              );
            })
          ) : (
            <div
              data-tauri-drag-region
              className="w-full h-full flex items-center justify-center px-2 py-1 text-center"
              style={{
                backgroundColor: bgColor,
                borderRadius: '4px',
                boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
              }}
            >
              <span
                ref={contentRef}
                data-tauri-drag-region
                className="font-bold tracking-tight select-none leading-tight"
                style={{
                  color: textColor,
                  fontSize: computeFontSize(),
                  textShadow: `-1px -1px 0 ${strokeColor}, 1px -1px 0 ${strokeColor}, -1px 1px 0 ${strokeColor}, 1px 1px 0 ${strokeColor}`,
                  whiteSpace: text.length > 70 ? 'normal' : 'nowrap',
                  wordBreak: 'break-word',
                }}
              >
                {text}
              </span>
            </div>
          )}
        </div>

        {copied && (
          <div className="absolute bottom-1 right-1.5 text-[9px] bg-black/85 text-emerald-400 font-mono px-1.5 py-0.5 rounded border border-emerald-500/40 pointer-events-none">
            {t('common.copiedBang', { defaultValue: 'Copied!' })}
          </div>
        )}
      </div>
    );
  }

  // RENDER: Floating Frosted Tooltip Mode (Default) with Pro Gamer hover bar
  return (
    <div
      id="game-hud-root"
      data-tauri-drag-region
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={handleContextMenu}
      onWheel={handleWheel}
      onDoubleClick={handleDoubleClick}
      title={t('hud.dragAndCloseTooltip', {
        defaultValue:
          'Drag to move. Right-click or middle-click to close. Ctrl+Scroll: font, Alt+Scroll: opacity, Ctrl+Shift+L: lock.',
      })}
      className="group relative w-full h-full flex flex-col items-center justify-center select-none box-border cursor-move p-1.5 overflow-hidden"
      style={{
        backgroundColor: `rgba(16, 20, 28, ${(0.76 * hudOpacity).toFixed(2)})`,
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        borderRadius: '8px',
        border: isClickThrough
          ? '1px solid rgba(56, 189, 248, 0.55)'
          : '1px solid rgba(255, 255, 255, 0.22)',
        boxShadow: '0 6px 20px rgba(0, 0, 0, 0.50)',
        opacity: isFading ? 0 : hudOpacity,
        transition: 'opacity 0.25s ease-out',
      }}
    >
      {/* Subtle Hover Mini-Controls */}
      <div
        className="absolute top-1 right-1 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-20"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {sourceText && sourceText.trim() !== text.trim() && (
          <button
            type="button"
            onClick={() => setShowBilingual((prev) => !prev)}
            className={`p-1 rounded text-[10px] border transition-colors cursor-pointer ${
              showBilingual
                ? 'bg-sky-500/30 border-sky-400/50 text-sky-200'
                : 'bg-black/60 border-white/15 text-white/75 hover:text-white'
            }`}
            title={t('hud.bilingualToggleTooltip', { defaultValue: 'Toggle bilingual original + translation (Ctrl+Shift+B)' })}
          >
            <Languages size={11} />
          </button>
        )}
        <button
          type="button"
          onClick={() => void toggleClickThrough()}
          className={`p-1 rounded text-[10px] border transition-colors cursor-pointer ${
            isClickThrough
              ? 'bg-sky-500/30 border-sky-400/50 text-sky-200'
              : 'bg-black/60 border-white/15 text-white/75 hover:text-white'
          }`}
          title={t('hud.clickThroughTooltip', { defaultValue: 'Lock click-through mode (Ctrl+Shift+L)' })}
        >
          {isClickThrough ? <Lock size={11} /> : <Unlock size={11} />}
        </button>
        <button
          type="button"
          onClick={() => void close()}
          className="p-1 rounded bg-black/60 border border-white/15 text-white/75 hover:text-rose-300 cursor-pointer"
          title={t('common.close')}
        >
          <X size={11} />
        </button>
      </div>

      <div
        data-tauri-drag-region
        className="w-full h-full flex flex-col items-center justify-center text-center px-2 gap-1 pointer-events-none"
      >
        {showBilingual && sourceText && sourceText.trim() !== text.trim() && (
          <span
            className="text-[11px] font-medium text-white/75 leading-snug select-none pointer-events-none px-2 line-clamp-2"
            style={{ textShadow: '0 1px 3px rgba(0,0,0,0.95)' }}
          >
            {sourceText}
          </span>
        )}
        <span
          ref={contentRef}
          data-tauri-drag-region
          className="font-bold text-white tracking-wide leading-tight select-none pointer-events-none px-2"
          style={{
            fontSize: computeFontSize(),
            color: '#ffffff',
            textShadow:
              '-1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000, -2px 0 0 #000, 2px 0 0 #000, 0 -2px 0 #000, 0 2px 0 #000, 0 2px 5px rgba(0,0,0,0.95)',
            whiteSpace: text.length > 80 ? 'normal' : 'nowrap',
            wordBreak: 'break-word',
          }}
        >
          {text}
        </span>
      </div>

      {copied && (
        <div className="absolute bottom-1 right-1.5 text-[9px] bg-black/85 text-emerald-400 font-mono px-1.5 py-0.5 rounded border border-emerald-500/40 pointer-events-none">
          {t('common.copiedBang', { defaultValue: 'Copied!' })}
        </div>
      )}
    </div>
  );
};
