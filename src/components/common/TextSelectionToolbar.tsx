import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Bot, Check, Copy, Volume2 } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { writeTextToClipboard } from '../../shared-ui';
import { speakText } from '../../utils/speech';
import {
  computeSelectionBarPosition,
  normalizeSelectionSnippet,
  type FloatingToolbarPosition,
} from '../../utils/textSelection';
import type { AppSettings } from '../../types';

export interface TextSelectionToolbarProps {
  containerRef: React.RefObject<HTMLElement | null>;
  sourceLang?: string;
  targetLang?: string;
  ttsSettings?: AppSettings['tts'];
  onQuickAddGlossary?: (selectedText: string) => void;
  onAskAiExplain?: (selectedText: string) => void;
}

interface ActiveSelectionState {
  text: string;
  position: FloatingToolbarPosition;
}

export const TextSelectionToolbar: React.FC<TextSelectionToolbarProps> = React.memo(({
  containerRef,
  sourceLang,
  ttsSettings,
  onQuickAddGlossary,
  onAskAiExplain,
}) => {
  const { t } = useTranslation();
  const [selectionState, setSelectionState] = useState<ActiveSelectionState | null>(null);
  const [copied, setCopied] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inspectRafRef = useRef<number | null>(null);

  const dismiss = useCallback(() => {
    setSelectionState(null);
    setCopied(false);
  }, []);

  const inspectSelection = useCallback(() => {
    const container = containerRef.current;
    if (!container || container.offsetParent === null || typeof window === 'undefined') {
      setSelectionState((prev) => (prev ? null : prev));
      return;
    }

    const viewport = {
      width: window.innerWidth || 1280,
      height: window.innerHeight || 800,
    };
    const containerRect = container.getBoundingClientRect();
    const horizontalBounds = {
      minX: Math.max(0, containerRect.left),
      maxX: Math.min(viewport.width, containerRect.right),
    };

    // 1. Check active <textarea> inside container
    const activeEl = document.activeElement;
    if (
      activeEl instanceof HTMLTextAreaElement &&
      container.contains(activeEl) &&
      activeEl.selectionStart !== activeEl.selectionEnd
    ) {
      const rawText = activeEl.value.slice(activeEl.selectionStart, activeEl.selectionEnd);
      const snippet = normalizeSelectionSnippet(rawText);
      if (snippet) {
        const taRect = activeEl.getBoundingClientRect();
        const pointer = lastPointerRef.current;
        const anchorRect =
          pointer &&
          pointer.x >= taRect.left &&
          pointer.x <= taRect.right &&
          pointer.y >= taRect.top &&
          pointer.y <= taRect.bottom
            ? { left: pointer.x - 40, top: pointer.y - 14, width: 80, height: 22 }
            : { left: taRect.left + taRect.width / 2 - 40, top: taRect.top + 16, width: 80, height: 22 };

        setSelectionState({
          text: snippet,
          position: computeSelectionBarPosition(anchorRect, viewport, 340, 36, 10, horizontalBounds),
        });
        setCopied(false);
        return;
      }
    }

    // 2. Check standard DOM text selection inside container
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelectionState(null);
      return;
    }

    const anchorNode = sel.anchorNode;
    const focusNode = sel.focusNode;
    if (!anchorNode || !focusNode) {
      setSelectionState(null);
      return;
    }

    const anchorEl = anchorNode.nodeType === Node.ELEMENT_NODE ? anchorNode : anchorNode.parentElement;
    const focusEl = focusNode.nodeType === Node.ELEMENT_NODE ? focusNode : focusNode.parentElement;
    if (!anchorEl || !focusEl || !container.contains(anchorEl) || !container.contains(focusEl)) {
      setSelectionState(null);
      return;
    }

    // Do not trigger inside inputs/buttons
    if (
      anchorEl instanceof HTMLElement &&
      anchorEl.closest('button, input, [data-testid="text-selection-toolbar"]')
    ) {
      setSelectionState(null);
      return;
    }

    const snippet = normalizeSelectionSnippet(sel.toString());
    if (!snippet) {
      setSelectionState(null);
      return;
    }

    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setSelectionState(null);
      return;
    }

    setSelectionState({
      text: snippet,
      position: computeSelectionBarPosition(
        { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        viewport,
        340,
        36,
        10,
        horizontalBounds
      ),
    });
    setCopied(false);
  }, [containerRef]);

  const isToolbarOpen = selectionState !== null;

  useEffect(() => {
    const scheduleInspect = () => {
      const container = containerRef.current;
      if (!container || container.offsetParent === null) return;
      if (inspectRafRef.current !== null) {
        cancelAnimationFrame(inspectRafRef.current);
      }
      inspectRafRef.current = requestAnimationFrame(() => {
        inspectRafRef.current = null;
        inspectSelection();
      });
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (toolbarRef.current && e.target instanceof Node && toolbarRef.current.contains(e.target)) {
        return;
      }
      const container = containerRef.current;
      if (!container || container.offsetParent === null) return;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      scheduleInspect();
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismiss();
        return;
      }
      if (e.shiftKey || e.key === 'a' || e.key === 'A') {
        lastPointerRef.current = null;
        scheduleInspect();
      }
    };

    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('keyup', handleKeyUp);

    return () => {
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('keyup', handleKeyUp);
      if (inspectRafRef.current !== null) {
        cancelAnimationFrame(inspectRafRef.current);
        inspectRafRef.current = null;
      }
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, [containerRef, inspectSelection, dismiss]);

  // Attach dismissal listeners (mousedown + capture-phase scroll) ONLY while the floating toolbar is open
  useEffect(() => {
    if (!isToolbarOpen) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (toolbarRef.current && e.target instanceof Node && toolbarRef.current.contains(e.target)) {
        return;
      }
      setSelectionState(null);
    };

    const handleScroll = () => {
      setSelectionState(null);
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });

    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [isToolbarOpen]);

  if (!selectionState) return null;

  const handleCopy = async () => {
    await writeTextToClipboard(selectionState.text);
    setCopied(true);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => {
      setCopied(false);
      dismiss();
    }, 900);
  };

  const toolbarNode = (
    <div
      ref={toolbarRef}
      data-testid="text-selection-toolbar"
      role="toolbar"
      aria-label={t('selectionBar.toolbarAria')}
      onMouseDown={(e) => e.preventDefault()}
      style={{
        left: `${selectionState.position.left}px`,
        top: `${selectionState.position.top}px`,
        transform: 'translateX(-50%)',
      }}
      className="fixed z-[70] flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border-strong)] shadow-xl backdrop-blur-md text-[11px] font-medium select-none animate-in fade-in zoom-in-95 duration-100"
    >
      {onQuickAddGlossary && (
        <button
          type="button"
          data-testid="selection-bar-glossary"
          onClick={() => {
            const snippet = selectionState.text;
            dismiss();
            onQuickAddGlossary(snippet);
          }}
          className="flex items-center gap-1 px-2 py-1 rounded-md text-[var(--fg)] hover:text-[var(--accent)] hover:bg-[var(--accent)]/12 transition-colors cursor-pointer whitespace-nowrap"
          title={t('selectionBar.addGlossary')}
        >
          <BookOpen size={12} className="text-[var(--accent)] shrink-0" />
          <span>{t('selectionBar.addGlossary')}</span>
        </button>
      )}

      {onAskAiExplain && (
        <button
          type="button"
          data-testid="selection-bar-explain"
          onClick={() => {
            const snippet = selectionState.text;
            dismiss();
            onAskAiExplain(snippet);
          }}
          className="flex items-center gap-1 px-2 py-1 rounded-md text-[var(--fg)] hover:text-[var(--accent)] hover:bg-[var(--accent)]/12 transition-colors cursor-pointer whitespace-nowrap"
          title={t('selectionBar.explainInAi')}
        >
          <Bot size={12} className="text-[var(--accent)] shrink-0" />
          <span>{t('selectionBar.explainInAi')}</span>
        </button>
      )}

      <button
        type="button"
        data-testid="selection-bar-tts"
        onClick={() => {
          speakText(selectionState.text, sourceLang || 'auto', ttsSettings);
        }}
        className="flex items-center gap-1 px-2 py-1 rounded-md text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors cursor-pointer whitespace-nowrap"
        title={t('selectionBar.listen')}
      >
        <Volume2 size={12} className="shrink-0" />
        <span>{t('selectionBar.listen')}</span>
      </button>

      <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />

      <button
        type="button"
        data-testid="selection-bar-copy"
        onClick={() => void handleCopy()}
        className="flex items-center gap-1 px-2 py-1 rounded-md text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors cursor-pointer whitespace-nowrap"
        title={t('selectionBar.copy')}
      >
        {copied ? (
          <>
            <Check size={12} className="text-emerald-400 shrink-0" />
            <span className="text-emerald-400">{t('selectionBar.copied')}</span>
          </>
        ) : (
          <>
            <Copy size={12} className="shrink-0" />
            <span>{t('selectionBar.copy')}</span>
          </>
        )}
      </button>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(toolbarNode, document.body) : toolbarNode;
});
