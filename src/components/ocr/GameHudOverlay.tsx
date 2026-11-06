import React, { useEffect, useState, useRef, useCallback } from 'react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { api } from '../../api/tauri';
import type { ColorSpan, DetectedLine, TextColorProfile } from '../../types';

interface GameHudPayload {
  text: string;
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
  const [hudMode, setHudMode] = useState<'floating' | 'inplace'>('floating');
  const [lines, setLines] = useState<DetectedLine[]>([]);
  const [colorProfile, setColorProfile] = useState<TextColorProfile | undefined>();
  const [hudSize, setHudSize] = useState<{ width: number; height: number }>({ width: 300, height: 40 });
  const [fontSizeOffset, setFontSizeOffset] = useState<number>(0);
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

  const close = useCallback(async () => {
    onClose?.();
    try {
      await api.hideGameHud();
    } catch (err) {
      console.error('Failed to hide game hud:', err);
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

    listen<GameHudPayload>('game-hud-update', (event) => {
      if (event.payload && event.payload.text) {
        setText(event.payload.text);
        if (event.payload.mode) {
          setHudMode(event.payload.mode);
        }
        if (event.payload.lines) {
          setLines(event.payload.lines);
        }
        if (event.payload.colorProfile) {
          setColorProfile(event.payload.colorProfile);
        }
        if (event.payload.width && event.payload.height) {
          setHudSize({ width: event.payload.width, height: event.payload.height });
        }
        hudCoordsRef.current = {
          originX: event.payload.originX,
          originY: event.payload.originY,
          selW: event.payload.selW,
          selH: event.payload.selH,
        };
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
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [close]);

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
        console.error('Failed to init pointer drag:', err);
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

  // Ctrl+Wheel to resize font size dynamically
  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) {
      e.preventDefault();
      setFontSizeOffset((prev) => Math.max(-6, Math.min(14, prev + (e.deltaY < 0 ? 1 : -1))));
    }
  };

  // Double-click to quickly copy text to clipboard
  const handleDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (text) {
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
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
    const transLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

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
        title="Wklejony tekst w miejsce gry. Przeciągaj myszą. Kliknij kółkiem lub prawym aby zamknąć."
        className="w-full h-full select-none box-border cursor-move overflow-visible relative"
        style={{
          backgroundColor: 'transparent',
          opacity: isFading ? 0 : 1,
          transition: 'opacity 3s ease-out',
        }}
      >
        <div data-tauri-drag-region className="w-full h-full relative pointer-events-none">
          {lines && lines.length > 0 ? (
            lines.map((line, idx) => {
              const lineText = line.translated_text || (lines.length === 1 ? text : (transLines[idx] || line.text));
              if (!lineText) return null;

              // If translated text is identical to source text (e.g. unchanged native UI or language bypass),
              // skip drawing an overlay box so the native, pristine OS graphics remain visible!
              const isUnchanged = lineText.trim().toLowerCase() === line.text.trim().toLowerCase();
              if (isUnchanged) {
                return null;
              }

              const lineH = line.height || 20;

              const lineBold = line.is_bold ?? false;
              const lineBg = line.bg_color || bgColor;
              const lineTextCol = line.text_color || textColor;

              // Font size: calibrated to native typographic scale (minimum 11-13px, default 14-15px for body)
              const baseFont = (line.font_size && line.font_size >= 11)
                ? line.font_size
                : Math.max(14, Math.round(lineH * 0.84));

              const minFont = baseFont <= 12 ? 11 : 13;
              let effectiveFont = Math.max(minFont, Math.min(34, baseFont + fontSizeOffset));
              const transLen = Math.max(1, lineText.length);

              // Check if another line is horizontally adjacent ON THE SAME VERTICAL ROW
              let maxAvailableW = 1600;
              for (const other of lines) {
                if (other !== line && other.x > line.x) {
                  const otherH = other.height || 20;
                  const vertOverlap = Math.min(line.y + Math.max(lineH, 36), other.y + otherH) - Math.max(line.y, other.y);
                  // Only lines that physically share vertical vertical row (overlap >= 2px) constrain width
                  if (vertOverlap >= 2) {
                    const gap = other.x - line.x - 8;
                    if (gap > 0 && gap < maxAvailableW) {
                      maxAvailableW = gap;
                    }
                  }
                }
              }

              // Realistic character factor: bold & title text are wider (~0.68), standard text ~0.60
              const charFactor = (lineBold || effectiveFont >= 17) ? 0.68 : 0.60;
              let estimatedTransWidth = Math.round(transLen * (effectiveFont * charFactor));

              // Multi-line wrap decision:
              // - Short titles, labels, badges, buttons, and filenames (transLen <= 30 and no \n) are NEVER multi-line
              // 1. Explicit newline in text
              // 2. Detected physical line_count > 1 on a block that is physically tall enough (lineH >= 28) with transLen >= 25
              // 3. Fallback: block with height >= 32px and >= 40 chars
              // 4. Long prose/bullet item (>= 50 chars) where translation exceeds available column width
              const isShortTitleOrItem = transLen <= 30 && !lineText.includes('\n');
              const isMultiLine = !isShortTitleOrItem && (
                lineText.includes('\n') ||
                (line.line_count !== undefined && line.line_count > 1 && lineH >= 28 && transLen >= 25 && !lineBold) ||
                (lineH >= 32 && transLen >= 40 && !lineBold) ||
                (transLen >= 50 && !lineBold && line.width >= 200 && estimatedTransWidth > line.width + 16)
              );

              // Auto-fit font size for single-line titles/badges/table cells that exceed maxAvailableW
              if (!isMultiLine && estimatedTransWidth > maxAvailableW && effectiveFont > 11) {
                while (effectiveFont > 11 && Math.round(transLen * (effectiveFont * charFactor)) > maxAvailableW) {
                  effectiveFont--;
                }
              }

              // Left-aligned anchor & vertical container expansion without clipping
              const patchH = isMultiLine
                ? Math.max(lineH + 4, Math.ceil(transLen / Math.max(20, Math.floor(line.width / (effectiveFont * 0.58)))) * Math.round(effectiveFont * 1.35))
                : Math.max(lineH + 2, Math.round(effectiveFont * 1.30));
              const patchTop = isMultiLine
                ? Math.max(0, line.y - 2)
                : Math.max(0, line.y - Math.round((patchH - lineH) / 2));
              const patchLeft = Math.max(0, line.x - 2);

              // Width: for multi-line, strictly preserve the original paragraph column width (+ small padding)
              // so it wraps vertically within its column and NEVER spills over into sidebars!
              // For single-line, expand horizontally to fit translation up to column boundary.
              const desiredW = isMultiLine
                ? Math.min(line.width + 8, maxAvailableW)
                : Math.min(Math.max(line.width + 6, estimatedTransWidth + 10), maxAvailableW);
              const patchW = isMultiLine
                ? desiredW
                : Math.max(line.width + 4, Math.min(maxAvailableW, desiredW));

              // Detect pill badges, tags, or buttons (e.g. Help/question cyan badge, Dołącz button, GitHub tag)
              // Standard metadata keys (with colons ':'), dates, and table cells must NOT be rendered as rounded pills
              const isBadgeOrPill =
                transLen <= 20 &&
                lineH >= 16 &&
                lineH <= 26 &&
                line.bg_color &&
                line.bg_color !== bgColor &&
                !lineText.includes(':') &&
                !/^\d{4}-\d{2}-\d{2}/.test(lineText);

              const patchRadius = isBadgeOrPill
                ? `${Math.round(patchH / 2)}px`
                : '3px';

              return (
                <div
                  key={idx}
                  data-tauri-drag-region
                  className={`absolute ${isMultiLine ? 'block' : 'flex items-center justify-start'} overflow-hidden pointer-events-auto`}
                  style={{
                    left: `${patchLeft}px`,
                    top: `${patchTop}px`,
                    width: `${patchW}px`,
                    height: isMultiLine ? undefined : `${patchH}px`,
                    minHeight: `${patchH}px`,
                    backgroundColor: lineBg,
                    borderRadius: patchRadius,
                    paddingLeft: isBadgeOrPill ? '8px' : '4px',
                    paddingRight: isBadgeOrPill ? '8px' : '4px',
                    boxShadow: `0 0 3px 1px ${lineBg}`, // Soft 1px feathering cleanly dissolves borders
                  }}
                >
                  {isMultiLine ? (
                    <div
                      data-tauri-drag-region
                      className={`text-left select-none ${
                        lineBold ? 'font-bold' : 'font-normal'
                      }`}
                      style={{
                        fontSize: `${effectiveFont}px`,
                        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
                        textShadow: 'none',
                        lineHeight: 1.35,
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                      }}
                    >
                      {renderLineWithColorSpans(lineText, lineTextCol, line.color_spans)}
                    </div>
                  ) : (
                    <span
                      data-tauri-drag-region
                      className={`text-left select-none whitespace-nowrap overflow-hidden text-ellipsis ${
                        lineBold ? 'font-bold' : 'font-normal'
                      }`}
                      style={{
                        fontSize: `${effectiveFont}px`,
                        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
                        textShadow: 'none',
                        lineHeight: 1.25,
                        maxWidth: '100%',
                        display: 'inline-block',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {renderLineWithColorSpans(lineText, lineTextCol, line.color_spans)}
                    </span>
                  )}
                </div>
              );
            })
          ) : (
            // No line bounds detected: cover selected region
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
            Skopiowano!
          </div>
        )}
      </div>
    );
  }

  // RENDER: Floating Frosted Tooltip Mode (Default)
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
      title="Przeciągaj lewym przyciskiem myszy. Kliknij kółkiem (środkowym) lub prawym, aby zamknąć."
      className="w-full h-full flex items-center justify-center select-none box-border cursor-move p-1 overflow-hidden"
      style={{
        backgroundColor: 'rgba(16, 20, 28, 0.72)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        borderRadius: '8px',
        border: '1px solid rgba(255, 255, 255, 0.22)',
        boxShadow: '0 6px 20px rgba(0, 0, 0, 0.50)',
        opacity: isFading ? 0 : 1,
        transition: 'opacity 3s ease-out',
      }}
    >
      <div
        data-tauri-drag-region
        className="w-full h-full flex items-center justify-center text-center px-2 pointer-events-none"
      >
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
          Skopiowano!
        </div>
      )}
    </div>
  );
};
