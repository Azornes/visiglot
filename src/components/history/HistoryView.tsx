import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  History,
  Trash2,
  Copy,
  Check,
  Search,
  Calendar,
  ArrowUpRight,
  Download,
  LayoutGrid,
  List,
  Type,
  Code,
  Sparkles,
  Languages,
  ScanText,
  X,
  AlertTriangle,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  Star,
  Volume2,
  RotateCcw,
  CheckSquare,
} from 'lucide-react';
import type { HistoryItem } from '../../types';
import { useTranslation, normalizeLocale } from '../../i18n';
import { useClipboard } from '../../hooks/useClipboard';
import { writeTextToClipboard } from '../../utils/clipboard';
import { EngineIcon } from '../common/EngineIcons';
import { LocaleFlagIcon } from '../FlagIcons';
import { normalizeLanguageCode } from '../../utils/languages';

interface HistoryViewProps {
  history: HistoryItem[];
  onClearHistory: () => void;
  onDeleteItem?: (id: string) => void;
  onDeleteBatchItems?: (ids: string[]) => void;
  onSelectForOcr?: (text: string) => void;
  onToggleFavorite?: (id: string) => void;
  onRestoreItem?: (item: HistoryItem, index?: number) => void;
  onRestoreBatchItems?: (items: HistoryItem[]) => void;
}

// Helper: Calculate text statistics (words & characters)
function getTextStats(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return { words: 0, chars: 0 };
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  const chars = trimmed.length;
  return { words, chars };
}

// Helper: Parse date string handling European DD.MM.YYYY, ISO, and standard locales
function parseCustomDate(raw: string): Date | null {
  if (!raw) return null;
  // Match DD.MM.YYYY or DD/MM/YYYY with optional time
  const dmyMatch = raw.match(
    /^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[,\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/
  );
  if (dmyMatch) {
    const [, d, m, y, h, min, s] = dmyMatch;
    const date = new Date(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(h || 0),
      Number(min || 0),
      Number(s || 0)
    );
    if (!isNaN(date.getTime())) return date;
  }
  const fallback = new Date(raw);
  return isNaN(fallback.getTime()) ? null : fallback;
}

// Helper: Check if raw timestamp occurred today in local time
function isToday(raw: string): boolean {
  const d = parseCustomDate(raw);
  if (!d) return false;
  const now = new Date();
  return (
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear()
  );
}

// Helper: Format raw timestamp into localized date & human relative time
function formatTimestamp(raw: string, locale: string): { formatted: string; relative: string } {
  const d = parseCustomDate(raw);
  if (!d) {
    return { formatted: raw, relative: '' };
  }

  const now = Date.now();
  const diffSec = Math.floor((now - d.getTime()) / 1000);

  let relative = '';
  if (diffSec < 60 && diffSec >= -5) {
    relative =
      locale === 'pl'
        ? 'przed chwilą'
        : locale === 'de'
        ? 'gerade eben'
        : locale === 'ar'
        ? 'منذ لحظات'
        : 'just now';
  } else if (diffSec < 3600 && diffSec >= 60) {
    const mins = Math.floor(diffSec / 60);
    relative =
      locale === 'pl'
        ? `${mins} min temu`
        : locale === 'de'
        ? `vor ${mins} Min.`
        : locale === 'ar'
        ? `منذ ${mins} دقيقة`
        : `${mins}m ago`;
  } else if (diffSec < 86400 && diffSec >= 3600) {
    const hrs = Math.floor(diffSec / 3600);
    relative =
      locale === 'pl'
        ? `${hrs} godz. temu`
        : locale === 'de'
        ? `vor ${hrs} Std.`
        : locale === 'ar'
        ? `منذ ${hrs} ساعة`
        : `${hrs}h ago`;
  } else if (diffSec < 172800 && diffSec >= 86400) {
    relative =
      locale === 'pl'
        ? 'wczoraj'
        : locale === 'de'
        ? 'gestern'
        : locale === 'ar'
        ? 'أمس'
        : 'yesterday';
  } else if (diffSec >= 172800) {
    const days = Math.floor(diffSec / 86400);
    relative =
      locale === 'pl'
        ? `${days} dni temu`
        : locale === 'de'
        ? `vor ${days} Tagen`
        : locale === 'ar'
        ? `منذ ${days} يوم`
        : `${days}d ago`;
  }

  const formatted = d.toLocaleString(
    locale === 'pl'
      ? 'pl-PL'
      : locale === 'de'
      ? 'de-DE'
      : locale === 'ar'
      ? 'ar-SA'
      : 'en-US',
    {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }
  );

  return { formatted, relative };
}

// Helper: Highlight matching query inside text
function highlightMatch(text: string, query: string): React.ReactNode {
  if (!query || !query.trim()) return text;
  const trimmed = query.trim();
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));

  return parts.map((part, i) =>
    part.toLowerCase() === trimmed.toLowerCase() ? (
      <mark
        key={i}
        className="bg-amber-500/35 text-amber-100 font-semibold px-0.5 rounded border-b border-amber-400/80"
      >
        {part}
      </mark>
    ) : (
      part
    )
  );
}

// Helper: Trigger browser download for text/json blobs
function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Helper: Speak text via browser speech synthesis
function speakText(text: string, langCode?: string) {
  if (!('speechSynthesis' in window) || !text.trim()) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  if (langCode) {
    const norm = normalizeLanguageCode(langCode);
    const langMap: Record<string, string> = {
      pl: 'pl-PL',
      en: 'en-US',
      de: 'de-DE',
      fr: 'fr-FR',
      es: 'es-ES',
      it: 'it-IT',
      ja: 'ja-JP',
      zh: 'zh-CN',
      ko: 'ko-KR',
      ru: 'ru-RU',
      uk: 'uk-UA',
    };
    if (langMap[norm]) {
      utterance.lang = langMap[norm];
    }
  }
  window.speechSynthesis.speak(utterance);
}

export const HistoryView = ({
  history,
  onClearHistory,
  onDeleteItem,
  onDeleteBatchItems,
  onSelectForOcr,
  onToggleFavorite,
  onRestoreItem,
  onRestoreBatchItems,
}: HistoryViewProps) => {
  const { t, i18n } = useTranslation();
  const currentLocale = normalizeLocale(i18n.language);

  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<string>('all');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [onlyToday, setOnlyToday] = useState(false);
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [viewMode, setViewMode] = useState<'cards' | 'compact'>('cards');
  const [isMonospace, setIsMonospace] = useState(false);

  // Batch Selection State
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const [copiedBatch, setCopiedBatch] = useState(false);
  const [recentlyDeletedBatch, setRecentlyDeletedBatch] = useState<{ items: HistoryItem[] } | null>(null);

  // Interaction State
  const { copy: copyToClipboard, copiedId } = useClipboard();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [recentlyDeleted, setRecentlyDeleted] = useState<{ item: HistoryItem; index: number } | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const undoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Extract unique providers for quick filter pills
  const providers = useMemo(() => {
    const set = new Set<string>();
    history.forEach((item) => {
      if (item.provider) set.add(item.provider);
    });
    return Array.from(set);
  }, [history]);

  // Total favorites count
  const favoritesCount = useMemo(() => {
    return history.filter((i) => i.is_favorite).length;
  }, [history]);

  // Total items captured today
  const todayCount = useMemo(() => {
    return history.filter((i) => isToday(i.timestamp)).length;
  }, [history]);

  // Filtered and sorted history items
  const filtered = useMemo(() => {
    let result = history.filter((item) => {
      // Today filter
      if (onlyToday && !isToday(item.timestamp)) {
        return false;
      }
      // Favorites filter
      if (onlyFavorites && !item.is_favorite) {
        return false;
      }
      // Provider filter
      if (selectedProvider !== 'all' && item.provider !== selectedProvider) {
        return false;
      }
      // Search term
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchesSrc = item.source_text.toLowerCase().includes(q);
        const matchesTrans = item.translated_text
          ? item.translated_text.toLowerCase().includes(q)
          : false;
        const matchesProv = item.provider ? item.provider.toLowerCase().includes(q) : false;
        return matchesSrc || matchesTrans || matchesProv;
      }
      return true;
    });

    // Sorting
    result = [...result].sort((a, b) => {
      // Pinned / Favorites stay at top if sorting newest
      if (a.is_favorite && !b.is_favorite) return -1;
      if (!a.is_favorite && b.is_favorite) return 1;

      const timeA = parseCustomDate(a.timestamp)?.getTime() || 0;
      const timeB = parseCustomDate(b.timestamp)?.getTime() || 0;
      return sortOrder === 'desc' ? timeB - timeA : timeA - timeB;
    });

    return result;
  }, [history, selectedProvider, onlyFavorites, onlyToday, searchTerm, sortOrder]);

  const toggleSelect = useCallback((id: string) => {
    setIsSelectionMode(true);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setLastSelectedId(id);
  }, []);

  // Professional standardized desktop selection handler (Ctrl, Shift, Checkbox, Range)
  const handleItemSelect = (
    e: React.MouseEvent,
    item: HistoryItem,
    index: number,
    isDirectCheckboxClick: boolean = false
  ) => {
    // If clicking on text and user made a text selection (highlight), ignore row click
    if (!isDirectCheckboxClick) {
      const sel = window.getSelection()?.toString();
      if (sel && sel.trim().length > 0) {
        return;
      }
    }

    const isShift = e.shiftKey;
    const isCtrlOrMeta = e.ctrlKey || e.metaKey;

    // 1. Shift + Click -> Standard Range Selection
    if (isShift) {
      e.preventDefault();
      setIsSelectionMode(true);

      const anchorIndex = lastSelectedId
        ? filtered.findIndex((i) => i.id === lastSelectedId)
        : -1;

      const start = anchorIndex !== -1 ? Math.min(anchorIndex, index) : 0;
      const end = anchorIndex !== -1 ? Math.max(anchorIndex, index) : index;
      const rangeIds = filtered.slice(start, end + 1).map((i) => i.id);

      setSelectedIds((prev) => {
        if (isCtrlOrMeta) {
          // Shift + Ctrl adds the range to existing selections
          const next = new Set(prev);
          rangeIds.forEach((id) => next.add(id));
          return next;
        } else {
          // Standard Shift+Click replaces selection with the range
          return new Set(rangeIds);
        }
      });

      // Keep original anchor if it exists, otherwise set to current
      if (!lastSelectedId) {
        setLastSelectedId(item.id);
      }
      return;
    }

    // 2. Ctrl / Cmd + Click -> Toggle individual entry without clearing others
    if (isCtrlOrMeta) {
      e.preventDefault();
      setIsSelectionMode(true);

      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(item.id)) {
          next.delete(item.id);
        } else {
          next.add(item.id);
        }
        return next;
      });

      setLastSelectedId(item.id);
      return;
    }

    // 3. Direct Checkbox Click -> Toggle item and activate selection mode
    if (isDirectCheckboxClick) {
      setIsSelectionMode(true);

      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(item.id)) {
          next.delete(item.id);
        } else {
          next.add(item.id);
        }
        return next;
      });

      setLastSelectedId(item.id);
      return;
    }

    // 4. Regular row click in Selection Mode -> Toggle item
    if (isSelectionMode) {
      toggleSelect(item.id);
    }
  };

  // Global & Batch Keyboard Shortcuts (Ctrl+F, Esc, Ctrl+A, Del, Ctrl+C, Shift+Arrows)
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const activeEl = document.activeElement;
      const isInputFocused =
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          (activeEl as HTMLElement).isContentEditable);

      // Search shortcut: Ctrl+F
      if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      // Escape key: clear search or exit batch selection
      if (e.key === 'Escape') {
        if (isInputFocused && activeEl === searchInputRef.current && searchTerm) {
          e.preventDefault();
          setSearchTerm('');
          return;
        }
        if (isSelectionMode || selectedIds.size > 0) {
          e.preventDefault();
          setSelectedIds(new Set());
          setIsSelectionMode(false);
          setLastSelectedId(null);
          return;
        }
        if (searchTerm) {
          setSearchTerm('');
          return;
        }
      }

      // If user is focused on an input/textarea, do NOT intercept Ctrl+A, Delete, or Ctrl+C
      if (isInputFocused) {
        return;
      }

      // Select All: Ctrl+A / Cmd+A
      if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
        if (filtered.length > 0) {
          e.preventDefault();
          setIsSelectionMode(true);
          setSelectedIds(new Set(filtered.map((item) => item.id)));
          if (!lastSelectedId && filtered.length > 0) {
            setLastSelectedId(filtered[0].id);
          }
        }
        return;
      }

      // Delete Selected: Delete or Backspace
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.size > 0) {
          e.preventDefault();
          handleDeleteSelected();
          return;
        }
      }

      // Copy Selected: Ctrl+C / Cmd+C (when no text is highlighted on page)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C')) {
        const textSelected = window.getSelection()?.toString();
        if (!textSelected && selectedIds.size > 0) {
          e.preventDefault();
          handleCopySelected();
          return;
        }
      }

      // Shift + ArrowDown / ArrowUp: Extend range selection
      if (e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        if (filtered.length === 0) return;
        e.preventDefault();
        setIsSelectionMode(true);

        const currentAnchor = lastSelectedId
          ? filtered.findIndex((i) => i.id === lastSelectedId)
          : 0;

        const nextIndex =
          e.key === 'ArrowDown'
            ? Math.min(filtered.length - 1, currentAnchor + 1)
            : Math.max(0, currentAnchor - 1);

        if (nextIndex !== currentAnchor) {
          const nextItem = filtered[nextIndex];
          setSelectedIds((prev) => {
            const next = new Set(prev);
            next.add(nextItem.id);
            return next;
          });
          setLastSelectedId(nextItem.id);
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [searchTerm, isSelectionMode, selectedIds, filtered, lastSelectedId]);

  // Close export dropdown on click outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    }
    if (showExportMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showExportMenu]);

  const handleToggleSelectAll = () => {
    if (selectedIds.size === filtered.length && filtered.length > 0) {
      setSelectedIds(new Set());
      setLastSelectedId(null);
    } else {
      setSelectedIds(new Set(filtered.map((item) => item.id)));
      if (filtered.length > 0) {
        setLastSelectedId(filtered[0].id);
      }
    }
  };

  const handleCopySelected = () => {
    const selectedItems = history.filter((i) => selectedIds.has(i.id));
    if (selectedItems.length === 0) return;
    const text = selectedItems
      .map(
        (it, idx) =>
          `=== #${idx + 1} | ${it.timestamp} | ${it.provider} ===\n[${t('history.source')}]:\n${
            it.source_text
          }\n\n[${t('history.translation')}]:\n${it.translated_text || ''}\n`
      )
      .join('\n----------------------------------------\n\n');
    void writeTextToClipboard(text);
    setCopiedBatch(true);
    setTimeout(() => setCopiedBatch(false), 2000);
  };

  const handleExportSelected = () => {
    const selectedItems = history.filter((i) => selectedIds.has(i.id));
    if (selectedItems.length === 0) return;
    const txtContent = selectedItems
      .map(
        (it, idx) =>
          `#${idx + 1} [${it.timestamp}] [${it.provider}]\nORIGINAL:\n${it.source_text}\nTRANSLATION:\n${
            it.translated_text || ''
          }\n`
      )
      .join('\n' + '='.repeat(40) + '\n\n');

    const dateStr = new Date().toISOString().slice(0, 10);
    downloadBlob(txtContent, `ocr-selected-${dateStr}.txt`, 'text/plain;charset=utf-8');
  };

  const handleDeleteSelected = () => {
    const idsArray = Array.from(selectedIds);
    if (idsArray.length === 0) return;
    const itemsToDelete = history.filter((i) => selectedIds.has(i.id));

    if (onDeleteBatchItems) {
      onDeleteBatchItems(idsArray);
    } else if (onDeleteItem) {
      idsArray.forEach((id) => onDeleteItem(id));
    }

    setRecentlyDeletedBatch({ items: itemsToDelete });
    setSelectedIds(new Set());
    setLastSelectedId(null);
    if (undoTimeoutRef.current) clearTimeout(undoTimeoutRef.current);
    undoTimeoutRef.current = setTimeout(() => {
      setRecentlyDeletedBatch(null);
    }, 6000);
  };

  const handleUndoBatchDelete = () => {
    if (!recentlyDeletedBatch) return;
    if (onRestoreBatchItems) {
      onRestoreBatchItems(recentlyDeletedBatch.items);
    } else if (onRestoreItem) {
      recentlyDeletedBatch.items.forEach((item) => onRestoreItem(item));
    }
    setRecentlyDeletedBatch(null);
    if (undoTimeoutRef.current) clearTimeout(undoTimeoutRef.current);
  };

  // Copy helper
  const copyText = (id: string, text: string) => {
    copyToClipboard(text, id);
  };

  // Copy paired source + translation
  const copyPair = (item: HistoryItem) => {
    const pair = `[${t('history.source')}]\n${item.source_text}\n\n[${t('history.translation')}]\n${
      item.translated_text || ''
    }`;
    copyText(`${item.id}-pair`, pair);
  };

  // Safe delete with undo
  const handleDeleteWithUndo = (item: HistoryItem) => {
    const index = history.findIndex((i) => i.id === item.id);
    onDeleteItem?.(item.id);

    setRecentlyDeleted({ item, index });
    if (undoTimeoutRef.current) clearTimeout(undoTimeoutRef.current);
    undoTimeoutRef.current = setTimeout(() => {
      setRecentlyDeleted(null);
    }, 5500);
  };

  // Restore deleted item
  const handleUndoDelete = () => {
    if (!recentlyDeleted) return;
    onRestoreItem?.(recentlyDeleted.item, recentlyDeleted.index);
    setRecentlyDeleted(null);
    if (undoTimeoutRef.current) clearTimeout(undoTimeoutRef.current);
  };

  // Copy all visible entries to clipboard
  const handleCopyAllVisible = () => {
    if (filtered.length === 0) return;
    const all = filtered
      .map(
        (it, idx) =>
          `=== #${idx + 1} | ${it.timestamp} | ${it.provider} ===\n[${t('history.source')}]:\n${
            it.source_text
          }\n\n[${t('history.translation')}]:\n${it.translated_text || '(brak)'}\n`
      )
      .join('\n----------------------------------------\n\n');
    copyText('all-visible', all);
    setShowExportMenu(false);
  };

  // Export as TXT
  const handleExportTxt = () => {
    if (filtered.length === 0) return;
    const txtContent = filtered
      .map(
        (it, idx) =>
          `#${idx + 1} [${it.timestamp}] [${it.provider}]\nORIGINAL:\n${it.source_text}\nTRANSLATION:\n${
            it.translated_text || ''
          }\n`
      )
      .join('\n' + '='.repeat(40) + '\n\n');

    const dateStr = new Date().toISOString().slice(0, 10);
    downloadBlob(txtContent, `ocr-history-${dateStr}.txt`, 'text/plain;charset=utf-8');
    setShowExportMenu(false);
  };

  // Export as JSON
  const handleExportJson = () => {
    if (filtered.length === 0) return;
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadBlob(
      JSON.stringify(filtered, null, 2),
      `ocr-history-${dateStr}.json`,
      'application/json;charset=utf-8'
    );
    setShowExportMenu(false);
  };

  // Toggle card expansion
  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="flex flex-col h-full p-3 md:p-5 gap-3 overflow-hidden relative">
      {/* Top Header Card - Exact .dense-card Standard */}
      <div className="dense-card flex-none border border-[var(--border)] bg-[var(--bg)] rounded-xl shadow-xs">
        <div className="dense-card-header !bg-[var(--panel)] flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
          {/* Title & Count Badge */}
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[var(--accent)]/15 border border-[var(--accent)]/30 flex items-center justify-center text-[var(--accent)] shadow-xs">
              <History size={16} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-xs tracking-tight text-[var(--fg-heading)] m-0">
                  {t('history.title')}
                </h3>
                <span className="pill calm text-[10.5px] px-2 py-0.2 rounded-full font-mono font-medium">
                  {history.length}
                </span>
                {filtered.length !== history.length && (
                  <span className="text-[10.5px] text-[var(--accent)] bg-[var(--accent)]/10 px-2 py-0.2 rounded-full border border-[var(--accent)]/20 font-medium">
                    {t('history.foundCount', { count: filtered.length, total: history.length })}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Search & Actions Bar */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Search Box with Ref */}
            <div className="relative flex items-center">
              <Search
                size={13}
                className="absolute left-2.5 text-[var(--fg-dim)] pointer-events-none"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={`${t('history.searchPlaceholder')} (Ctrl+F)`}
                className="bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] text-xs rounded-lg pl-8 pr-7 py-1 w-44 md:w-60 focus:outline-none focus:border-[var(--accent)] transition-colors placeholder:text-[var(--fg-dim)]/60"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-0.5 rounded cursor-pointer"
                  title={t('history.clearSearch')}
                >
                  <X size={11} />
                </button>
              )}
            </div>

            {/* View Mode Toggle (Cards vs Compact List) */}
            <div className="flex items-center bg-[var(--control-bg)] border border-[var(--border)] rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title={t('history.viewCards')}
              >
                <LayoutGrid size={12} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('compact')}
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                  viewMode === 'compact'
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title={t('history.viewCompact')}
              >
                <List size={12} />
              </button>
            </div>

            {/* Font Style Toggle (Sans vs Monospace) */}
            <button
              type="button"
              onClick={() => setIsMonospace(!isMonospace)}
              className={`p-1.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] text-xs transition-colors cursor-pointer ${
                isMonospace ? 'text-[var(--accent)] border-[var(--accent)]/50' : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
              title={isMonospace ? t('history.fontSans') : t('history.fontMono')}
            >
              {isMonospace ? <Code size={12} /> : <Type size={12} />}
            </button>

            {/* Sort Order Toggle */}
            <button
              type="button"
              onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')}
              className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] text-xs transition-colors flex items-center gap-1 cursor-pointer"
              title={sortOrder === 'desc' ? t('history.sortNewest') : t('history.sortOldest')}
            >
              <ArrowUpDown size={12} />
            </button>

            {/* Batch Selection Mode Toggle */}
            <button
              type="button"
              onClick={() => {
                const nextMode = !isSelectionMode;
                setIsSelectionMode(nextMode);
                if (!nextMode) {
                  setSelectedIds(new Set());
                }
              }}
              className={`p-1.5 rounded-lg border text-xs transition-colors flex items-center gap-1.5 cursor-pointer ${
                isSelectionMode
                  ? 'bg-[var(--accent)] text-white border-[var(--accent)] shadow-xs font-medium'
                  : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
              title={t('history.selectMode')}
            >
              <CheckSquare size={12} />
              <span className="hidden sm:inline text-[11px]">{t('history.selectMode')}</span>
              {selectedIds.size > 0 && (
                <span className="bg-white/20 text-white text-[10px] px-1.5 py-0.2 rounded-full font-mono font-medium">
                  {selectedIds.size}
                </span>
              )}
            </button>

            {/* Export Dropdown Menu */}
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={() => setShowExportMenu(!showExportMenu)}
                className="btn-secondary flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg disabled:opacity-40"
                title={t('history.export')}
              >
                <Download size={12} />
                <span className="hidden sm:inline">{t('history.export')}</span>
                <ChevronDown size={10} className="opacity-70" />
              </button>

              {showExportMenu && (
                <div className="absolute right-0 mt-1.5 w-52 bg-[var(--menu-bg)] border border-[var(--border-strong)] rounded-xl shadow-xl py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                  <button
                    type="button"
                    onClick={handleCopyAllVisible}
                    className="w-full text-left px-3 py-2 text-xs flex items-center gap-2 text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors"
                  >
                    <Copy size={13} className="text-[var(--accent)]" />
                    <span>{t('history.copyAll')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportTxt}
                    className="w-full text-left px-3 py-2 text-xs flex items-center gap-2 text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors"
                  >
                    <Download size={13} className="text-emerald-400" />
                    <span>{t('history.exportTxt')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="w-full text-left px-3 py-2 text-xs flex items-center gap-2 text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors"
                  >
                    <Download size={13} className="text-blue-400" />
                    <span>{t('history.exportJson')}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Clear All Button */}
            <button
              type="button"
              onClick={() => setShowClearConfirm(true)}
              disabled={history.length === 0}
              className="btn-secondary flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg text-red-400 hover:text-red-300 hover:border-red-500/40 disabled:opacity-40 transition-colors"
              title={t('history.clearAll')}
            >
              <Trash2 size={12} />
              <span className="hidden sm:inline">{t('common.clear')}</span>
            </button>
          </div>
        </div>

        {/* Filter Bar: All, Favorites ⭐, Providers */}
        {history.length > 0 && (
          <div className="px-3.5 py-1.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)]/50 text-xs bg-[var(--bg)]">
            <span className="text-[var(--fg-dim)] text-[11px] font-medium mr-1 flex items-center gap-1">
              <SlidersHorizontal size={11} />
              {t('history.filterAll')}:
            </span>

            {/* All Chip */}
            <button
              type="button"
              onClick={() => {
                setSelectedProvider('all');
                setOnlyFavorites(false);
                setOnlyToday(false);
              }}
              className={`px-2 py-0.5 rounded text-[11px] transition-all cursor-pointer ${
                selectedProvider === 'all' && !onlyFavorites && !onlyToday
                  ? 'bg-[var(--accent)] text-white font-medium shadow-xs'
                  : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] border border-[var(--border)]'
              }`}
            >
              {t('common.all')} ({history.length})
            </button>

            {/* Today Chip 📅 */}
            <button
              type="button"
              onClick={() => setOnlyToday(!onlyToday)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] transition-all cursor-pointer ${
                onlyToday
                  ? 'bg-blue-600 text-white font-semibold shadow-xs'
                  : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-blue-500 border border-[var(--border)]'
              }`}
            >
              <Calendar size={11} className={onlyToday ? 'text-white' : 'text-blue-500'} />
              <span>{t('history.today')}</span>
              <span className="opacity-75 text-[10px]">({todayCount})</span>
            </button>

            {/* Favorites Chip ⭐ */}
            <button
              type="button"
              onClick={() => setOnlyFavorites(!onlyFavorites)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] transition-all cursor-pointer ${
                onlyFavorites
                  ? 'bg-amber-500 text-black font-semibold shadow-xs'
                  : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-amber-500 border border-[var(--border)]'
              }`}
            >
              <Star size={11} className={onlyFavorites ? 'fill-current' : 'text-amber-500'} />
              <span>{t('history.favorites')}</span>
              <span className="opacity-75 text-[10px]">({favoritesCount})</span>
            </button>

            {/* Provider Chips */}
            {providers.map((p) => {
              const count = history.filter((i) => i.provider === p).length;
              const isSelected = selectedProvider === p && !onlyFavorites && !onlyToday;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setSelectedProvider(isSelected ? 'all' : p);
                    setOnlyFavorites(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--accent)] text-white font-medium shadow-xs'
                      : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] border border-[var(--border)]'
                  }`}
                >
                  <EngineIcon id={p} size={11} />
                  <span>{p}</span>
                  <span className="opacity-60 text-[10px]">({count})</span>
                </button>
              );
            })}

            {(selectedProvider !== 'all' || onlyFavorites || onlyToday || searchTerm) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedProvider('all');
                  setOnlyFavorites(false);
                  setOnlyToday(false);
                  setSearchTerm('');
                }}
                className="ml-auto text-[11px] text-[var(--accent)] hover:underline flex items-center gap-0.5"
              >
                <X size={11} />
                {t('history.clearSearch')}
              </button>
            )}
          </div>
        )}

        {/* Clear All Confirmation Banner */}
        {showClearConfirm && (
          <div className="mx-3.5 mb-2.5 p-2.5 rounded-lg bg-red-950/40 border border-red-500/40 flex items-center justify-between gap-3 text-xs animate-in fade-in duration-150">
            <div className="flex items-center gap-2 text-red-200">
              <AlertTriangle size={14} className="text-red-400 shrink-0" />
              <span>
                {t('history.confirmClearDesc', { count: history.length })}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="btn-secondary px-2.5 py-0.5 text-xs rounded-md"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setShowClearConfirm(false);
                }}
                className="px-2.5 py-0.5 text-xs rounded-md bg-red-600 hover:bg-red-500 text-white font-medium shadow-sm transition-colors"
              >
                {t('common.confirm')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* History Items Container */}
      <div className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded-xl p-2.5 md:p-3 overflow-y-auto space-y-2.5 shadow-inner">
        {history.length === 0 ? (
          /* Empty State */
          <div className="flex flex-col items-center justify-center h-full text-center p-6 gap-3 select-none">
            <div className="w-13 h-13 rounded-2xl bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center text-[var(--accent)] shadow-sm">
              <History size={26} className="opacity-75" />
            </div>
            <div className="max-w-md space-y-1">
              <h4 className="text-sm font-semibold text-[var(--fg-heading)]">
                {t('history.title')}
              </h4>
              <p className="text-xs text-[var(--fg-dim)] leading-relaxed">
                {t('history.empty')}
              </p>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          /* Zero Search Matches */
          <div className="flex flex-col items-center justify-center h-full text-center p-6 gap-3 select-none">
            <div className="w-11 h-11 rounded-xl bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center text-[var(--fg-dim)]">
              <Search size={20} className="opacity-60" />
            </div>
            <div className="space-y-1">
              <h4 className="text-xs font-semibold text-[var(--fg-heading)]">
                {t('history.noMatches')}
              </h4>
              <p className="text-xs text-[var(--fg-dim)]">
                &quot;{searchTerm}&quot;
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setSelectedProvider('all');
                  setOnlyFavorites(false);
                  setOnlyToday(false);
                }}
                className="btn-secondary px-3 py-1 text-xs rounded-md mt-2"
              >
                {t('history.clearSearch')}
              </button>
            </div>
          </div>
        ) : viewMode === 'compact' ? (
          /* ================= COMPACT TABLE / LIST VIEW ================= */
          <div className="divide-y divide-[var(--border)]/60 bg-[var(--bg)] border border-[var(--border)] rounded-lg overflow-hidden shadow-xs">
            {filtered.map((item, idx) => {
              const { formatted, relative } = formatTimestamp(item.timestamp, currentLocale);
              const isSelected = selectedIds.has(item.id);
              return (
                <div
                  key={item.id}
                  onClick={(e) => handleItemSelect(e, item, idx, false)}
                  className={`flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 p-2.5 hover:bg-[var(--panel)]/40 transition-colors group cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--accent)]/[0.12] border-l-2 border-l-[var(--accent)]'
                      : ''
                  }`}
                >
                  {/* Left: Checkbox, Star, Time & Provider */}
                  <div className="flex items-center gap-2 min-w-[210px] shrink-0">
                    {/* Batch Selection Checkbox */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleItemSelect(e, item, idx, true);
                      }}
                      className={`w-4 h-4 rounded border flex items-center justify-center transition-all shrink-0 ${
                        isSelected
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-white shadow-xs opacity-100'
                          : isSelectionMode
                          ? 'border-[var(--border-strong)] bg-[var(--control-bg)] hover:border-[var(--accent)] text-transparent opacity-100'
                          : 'border-[var(--border-strong)]/80 bg-[var(--control-bg)] hover:border-[var(--accent)] text-transparent opacity-0 group-hover:opacity-70 hover:!opacity-100'
                      }`}
                      title={isSelected ? t('history.deselectAll') : `${t('history.selectAll')} (Ctrl+Klik / Shift+Klik)`}
                    >
                      <Check size={11} strokeWidth={3} className={isSelected ? 'block' : 'opacity-0'} />
                    </button>

                    {onToggleFavorite && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(item.id);
                        }}
                        className={`p-1 rounded hover:bg-white/10 transition-colors ${
                          item.is_favorite ? 'text-amber-400' : 'text-[var(--fg-dim)]/50 hover:text-amber-300'
                        }`}
                        title={item.is_favorite ? 'Usuń z ulubionych' : 'Oznacz jako ulubione'}
                      >
                        <Star size={12} className={item.is_favorite ? 'fill-current' : ''} />
                      </button>
                    )}

                    <div className="flex flex-col">
                      <span className="text-[11px] font-medium text-[var(--fg-heading)]">
                        {formatted}
                      </span>
                      {relative && (
                        <span className="text-[9.5px] text-[var(--fg-dim)]">
                          {relative}
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-medium bg-[var(--chip-bg)] border border-[var(--border)] text-[var(--fg)] shrink-0">
                      <EngineIcon id={item.provider} size={10} />
                      <span>{item.provider}</span>
                    </span>
                  </div>

                  {/* Middle: Content Previews */}
                  <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-2 min-w-0 w-full text-xs">
                    <div className="truncate text-[var(--fg)] font-mono text-[11px] bg-[var(--control-bg)] px-2 py-1 rounded border border-[var(--border)]/60 select-text">
                      <span className="text-[9.5px] uppercase font-semibold text-[var(--fg-dim)] mr-1">SRC:</span>
                      {highlightMatch(item.source_text.replace(/\s+/g, ' '), searchTerm)}
                    </div>
                    {item.translated_text ? (
                      <div className="truncate text-[var(--fg-heading)] font-mono text-[11px] bg-[var(--control-bg)] px-2 py-1 rounded border border-[var(--accent)]/30 select-text">
                        <span className="text-[9.5px] uppercase font-semibold text-[var(--accent)] mr-1">TR:</span>
                        {highlightMatch(item.translated_text.replace(/\s+/g, ' '), searchTerm)}
                      </div>
                    ) : (
                      <div className="text-[var(--fg-dim)] text-[10.5px] italic px-2 py-1">
                        (brak tłumaczenia)
                      </div>
                    )}
                  </div>

                  {/* Right: Quick Actions */}
                  <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        copyText(`${item.id}-trans`, item.translated_text || item.source_text);
                      }}
                      className="icon-btn p-1.5 rounded hover:bg-[var(--panel)] text-[var(--accent)]"
                      title={t('ocr.copyTranslation')}
                    >
                      {copiedId === `${item.id}-trans` ? (
                        <Check size={12} className="text-emerald-400" />
                      ) : (
                        <Copy size={12} />
                      )}
                    </button>

                    {onSelectForOcr && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectForOcr(item.source_text);
                        }}
                        className="icon-btn p-1.5 rounded hover:bg-[var(--panel)] text-[var(--accent)]"
                        title={t('history.useInOcr')}
                      >
                        <ArrowUpRight size={12} />
                      </button>
                    )}

                    {onDeleteItem && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteWithUndo(item);
                        }}
                        className="icon-btn p-1.5 rounded hover:bg-red-500/15 text-[var(--fg-dim)] hover:text-red-400"
                        title={t('history.deleteItem')}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* ================= ELEVATED POLISHED CARDS VIEW ================= */
          filtered.map((item, idx) => {
            const { formatted, relative } = formatTimestamp(item.timestamp, currentLocale);
            const srcStats = getTextStats(item.source_text);
            const trStats = item.translated_text ? getTextStats(item.translated_text) : null;
            const isExpanded = expandedIds.has(item.id);
            const isLong = item.source_text.length > 250 || (item.translated_text && item.translated_text.length > 250);

            const srcLangCode = normalizeLanguageCode(item.source_lang);
            const trLangCode = normalizeLanguageCode(item.target_lang || 'pl');
            const isSelected = selectedIds.has(item.id);

            return (
              <div
                key={item.id}
                onClick={(e) => handleItemSelect(e, item, idx, false)}
                className={`group/card dense-card !bg-[var(--panel)]/15 border rounded-xl overflow-hidden shadow-xs hover:shadow-md transition-all duration-150 ${
                  isSelectionMode ? 'cursor-pointer select-none' : ''
                } ${
                  isSelected
                    ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/50 bg-[var(--accent)]/[0.04]'
                    : item.is_favorite
                    ? 'border-amber-500/40 ring-1 ring-amber-500/20'
                    : 'border-[var(--border)] hover:border-[var(--accent)]/45'
                }`}
              >
                {/* Unified Header Bar */}
                <div className="dense-card-header !bg-[var(--panel)] !min-h-[36px] !py-1.5 !px-3.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs">
                  {/* Left: Star, Date, Relative Time, Engine Chip, Flag Badges */}
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Batch Selection Checkbox */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleItemSelect(e, item, idx, true);
                      }}
                      className={`w-4 h-4 rounded border flex items-center justify-center transition-all shrink-0 ${
                        isSelected
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-white shadow-xs opacity-100'
                          : isSelectionMode
                          ? 'border-[var(--border-strong)] bg-[var(--control-bg)] hover:border-[var(--accent)] text-transparent opacity-100'
                          : 'border-[var(--border-strong)]/80 bg-[var(--control-bg)] hover:border-[var(--accent)] text-transparent opacity-0 group-hover/card:opacity-70 hover:!opacity-100'
                      }`}
                      title={isSelected ? t('history.deselectAll') : `${t('history.selectAll')} (Ctrl+Klik / Shift+Klik)`}
                    >
                      <Check size={11} strokeWidth={3} className={isSelected ? 'block' : 'opacity-0'} />
                    </button>

                    {/* Star Favorite Button */}
                    {onToggleFavorite && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(item.id);
                        }}
                        className={`p-0.5 rounded transition-colors ${
                          item.is_favorite
                            ? 'text-amber-400 hover:text-amber-300'
                            : 'text-[var(--fg-dim)]/40 hover:text-amber-300'
                        }`}
                        title={item.is_favorite ? 'Usuń z ulubionych' : 'Oznacz jako ulubione'}
                      >
                        <Star size={13} className={item.is_favorite ? 'fill-current' : ''} />
                      </button>
                    )}

                    <span className="flex items-center gap-1.5 font-semibold text-[var(--fg-heading)] text-xs">
                      <Calendar size={12} className="text-[var(--accent)] shrink-0" />
                      {formatted}
                    </span>

                    {relative && (
                      <span className="text-[11px] text-[var(--fg-dim)] font-normal">
                        &bull; {relative}
                      </span>
                    )}

                    {/* Provider badge with Brand SVG */}
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--chip-bg)] border border-[var(--border-strong)]/60 text-[var(--fg)]">
                      <EngineIcon id={item.provider} size={11} />
                      <span>{item.provider}</span>
                    </span>

                    {/* Flags & Language direction badge */}
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--chip-bg)] text-[var(--fg)] border border-[var(--border)]">
                      <LocaleFlagIcon code={srcLangCode} size={11} />
                      <span className="font-mono text-[10px] uppercase opacity-85">
                        {srcLangCode === 'auto' ? 'Auto' : srcLangCode}
                      </span>
                      <span className="text-[var(--accent)] font-bold px-0.5">&rarr;</span>
                      <LocaleFlagIcon code={trLangCode} size={11} />
                      <span className="font-mono text-[10px] uppercase opacity-85">{trLangCode}</span>
                    </span>
                  </div>

                  {/* Right: Quick Action Buttons */}
                  <div className="flex items-center gap-1">
                    {/* Copy Translation (Primary quick action) */}
                    {item.translated_text && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          copyText(`${item.id}-trans`, item.translated_text!);
                        }}
                        className="px-2.5 py-0.5 rounded-md text-[11px] text-[var(--accent)] hover:bg-[var(--accent)]/15 border border-[var(--accent)]/30 transition-colors flex items-center gap-1.5 font-medium"
                        title={t('ocr.copyTranslation')}
                      >
                        {copiedId === `${item.id}-trans` ? (
                          <>
                            <Check size={11} className="text-emerald-400" />
                            <span className="text-emerald-400">{t('history.copied')}</span>
                          </>
                        ) : (
                          <>
                            <Copy size={11} />
                            <span>{t('history.translation')}</span>
                          </>
                        )}
                      </button>
                    )}

                    {/* Copy Pair Button */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        copyPair(item);
                      }}
                      className="icon-btn p-1.5 rounded hover:bg-white/10 text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors"
                      title={t('history.copyPair')}
                    >
                      {copiedId === `${item.id}-pair` ? (
                        <Check size={12} className="text-emerald-400" />
                      ) : (
                        <Copy size={12} />
                      )}
                    </button>

                    {/* Open in OCR */}
                    {onSelectForOcr && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectForOcr(item.source_text);
                        }}
                        className="icon-btn p-1.5 rounded hover:bg-[var(--accent)]/15 text-[var(--accent)] hover:text-[var(--accent-hover)] transition-colors"
                        title={t('history.useInOcr')}
                      >
                        <ArrowUpRight size={13} />
                      </button>
                    )}

                    {/* Delete Entry with Undo */}
                    {onDeleteItem && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteWithUndo(item);
                        }}
                        className="icon-btn p-1.5 rounded hover:bg-red-500/15 text-[var(--fg-dim)] hover:text-red-400 transition-colors"
                        title={t('history.deleteItem')}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Card Body - Clean 2-column split, NO nested wireframe boxes */}
                <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--border)] bg-[var(--bg)]">
                  {/* Left Column: Recognized Text (Original) */}
                  <div className="group/src p-3.5 flex flex-col justify-between">
                    <div>
                      {/* Sub-header with label and on-hover copy / TTS */}
                      <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-[var(--border)]/35 text-[11px]">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-dim)] flex items-center gap-1.5">
                          <ScanText size={12} />
                          <span>{t('history.source')}</span>
                          <span className="text-[10px] text-[var(--fg-dim)]/70 font-mono font-normal ml-1">
                            &bull; {srcStats.words} {t('history.words')} ({srcStats.chars} {t('history.chars')})
                          </span>
                        </span>

                        <div className="flex items-center gap-1 opacity-0 group-hover/src:opacity-100 transition-opacity">
                          {/* TTS Pronunciation for Source */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              speakText(item.source_text, item.source_lang);
                            }}
                            className="p-1 rounded text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-white/10 transition-colors"
                            title={t('history.listen')}
                          >
                            <Volume2 size={11} />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyText(`${item.id}-src`, item.source_text);
                            }}
                            className="p-1 rounded text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-white/10 transition-colors"
                            title={t('ocr.copyOriginal')}
                          >
                            {copiedId === `${item.id}-src` ? (
                              <Check size={11} className="text-emerald-400" />
                            ) : (
                              <Copy size={11} />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Text content directly on dark card background */}
                      <div
                        className={`text-[var(--fg)] text-[12.5px] leading-relaxed whitespace-pre-wrap select-text ${
                          isMonospace ? 'font-mono text-[11.5px]' : 'font-sans'
                        } ${!isExpanded && isLong ? 'max-h-28 overflow-hidden relative' : ''}`}
                      >
                        {highlightMatch(item.source_text, searchTerm)}
                        {!isExpanded && isLong && (
                          <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[var(--bg)] to-transparent pointer-events-none" />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Translated Text */}
                  <div className="group/tr p-3.5 flex flex-col justify-between bg-[var(--accent)]/[0.012]">
                    {item.translated_text ? (
                      <div>
                        {/* Sub-header with label and on-hover copy / TTS */}
                        <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-[var(--border)]/35 text-[11px]">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)] flex items-center gap-1.5">
                            <Languages size={12} />
                            <span>{t('history.translation')}</span>
                            {trStats && (
                              <span className="text-[10px] text-[var(--accent)]/70 font-mono font-normal ml-1">
                                &bull; {trStats.words} {t('history.words')} ({trStats.chars} {t('history.chars')})
                              </span>
                            )}
                          </span>

                          <div className="flex items-center gap-1 opacity-0 group-hover/tr:opacity-100 transition-opacity">
                            {/* TTS Pronunciation for Translation */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                speakText(item.translated_text!, item.target_lang);
                              }}
                              className="p-1 rounded text-[var(--accent)] hover:bg-[var(--accent)]/15 transition-colors"
                              title={t('history.listen')}
                            >
                              <Volume2 size={11} />
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                copyText(`${item.id}-trans`, item.translated_text!);
                              }}
                              className="p-1 rounded text-[var(--accent)] hover:bg-[var(--accent)]/15 transition-colors"
                              title={t('ocr.copyTranslation')}
                            >
                              {copiedId === `${item.id}-trans` ? (
                                <Check size={11} className="text-emerald-400" />
                              ) : (
                                <Copy size={11} />
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Text content directly on dark card background */}
                        <div
                          className={`text-[var(--fg-heading)] text-[12.5px] font-medium leading-relaxed whitespace-pre-wrap select-text ${
                            isMonospace ? 'font-mono text-[11.5px]' : 'font-sans'
                          } ${!isExpanded && isLong ? 'max-h-28 overflow-hidden relative' : ''}`}
                        >
                          {highlightMatch(item.translated_text, searchTerm)}
                          {!isExpanded && isLong && (
                            <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[var(--bg)] to-transparent pointer-events-none" />
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center h-full text-center text-[var(--fg-dim)] text-xs gap-1 opacity-60">
                        <Sparkles size={14} className="opacity-40" />
                        <span className="text-[11px]">(Brak tłumaczenia)</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Single Unified Expand/Collapse Bar across full card width */}
                {isLong && (
                  <div className="border-t border-[var(--border)]/40 bg-[var(--panel)]/25 px-3 py-1 flex items-center justify-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpand(item.id);
                      }}
                      className="text-[11px] text-[var(--accent)] hover:underline flex items-center gap-1 font-medium transition-colors"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp size={12} />
                          <span>{t('history.showLess')}</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown size={12} />
                          <span>{t('history.showMore')} ({Math.max(srcStats.words, trStats?.words || 0)} {t('history.words')})</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Floating Batch Selection Toolbar */}
      {isSelectionMode && (
        <div className="absolute bottom-4 inset-x-3 sm:inset-x-6 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 bg-[var(--menu-bg)]/95 border border-[var(--border-strong)] shadow-2xl rounded-2xl px-4 py-2 flex flex-wrap items-center justify-between gap-3 z-40 animate-in slide-in-from-bottom-4 duration-150 backdrop-blur-md">
          {/* Left: Counter & Select/Deselect All & Shortcut hints */}
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-heading)]">
              <CheckSquare size={14} className="text-[var(--accent)]" />
              <span>{t('history.selectedCount', { count: selectedIds.size })}</span>
            </span>

            <button
              type="button"
              onClick={handleToggleSelectAll}
              className="text-[11px] text-[var(--accent)] hover:underline font-medium px-1.5 py-0.5 rounded hover:bg-[var(--accent)]/10 transition-colors"
            >
              {selectedIds.size === filtered.length && filtered.length > 0
                ? t('history.deselectAll')
                : `${t('history.selectAll')} (${filtered.length})`}
            </button>

            {/* Desktop Shortcut Badges */}
            <div className="hidden lg:flex items-center gap-2 pl-2 border-l border-[var(--border)] text-[10.5px] text-[var(--fg-dim)] select-none">
              <span className="flex items-center gap-1" title="Zaznacz zakres klikając z wciśniętym Shift">
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono text-[9.5px] text-[var(--fg)]">Shift+Klik</kbd>
                <span>{t('history.rangeSelect')}</span>
              </span>
              <span className="flex items-center gap-1" title="Zaznacz wszystkie widoczne wpisy">
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono text-[9.5px] text-[var(--fg)]">Ctrl+A</kbd>
                <span>{t('common.all')}</span>
              </span>
              <span className="flex items-center gap-1" title="Usuń zaznaczone wpisy">
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono text-[9.5px] text-[var(--fg)]">Del</kbd>
                <span>{t('common.delete')}</span>
              </span>
              <span className="flex items-center gap-1" title="Kopiuj zaznaczone wpisy do schowka">
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono text-[9.5px] text-[var(--fg)]">Ctrl+C</kbd>
                <span>{t('common.copy')}</span>
              </span>
              <span className="flex items-center gap-1" title="Odznacz i wyjdź z trybu zaznaczania">
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono text-[9.5px] text-[var(--fg)]">Esc</kbd>
                <span>{t('common.close')}</span>
              </span>
            </div>
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-1.5">
            {/* Copy Selected */}
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={handleCopySelected}
              className="btn-secondary flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg disabled:opacity-40"
              title={`${t('history.copySelected')} (Ctrl+C)`}
            >
              {copiedBatch ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
              <span>{t('history.copySelected')}</span>
            </button>

            {/* Export Selected */}
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={handleExportSelected}
              className="btn-secondary flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg disabled:opacity-40"
              title={t('history.exportSelected')}
            >
              <Download size={12} />
              <span>{t('history.exportSelected')}</span>
            </button>

            {/* Delete Selected */}
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={handleDeleteSelected}
              className="btn-secondary flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg text-red-400 hover:text-red-300 hover:border-red-500/40 disabled:opacity-40 transition-colors"
              title={`${t('history.deleteSelected')} (Del)`}
            >
              <Trash2 size={12} />
              <span>{t('history.deleteSelected')}</span>
            </button>

            {/* Exit Selection Mode Button */}
            <button
              type="button"
              onClick={() => {
                setIsSelectionMode(false);
                setSelectedIds(new Set());
                setLastSelectedId(null);
              }}
              className="p-1 rounded-lg text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-white/10 transition-colors ml-1"
              title={`${t('common.cancel')} (Esc)`}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Floating Undo Toast Notification */}
      {(recentlyDeleted || recentlyDeletedBatch) && (
        <div
          className={`absolute ${
            isSelectionMode ? 'bottom-16' : 'bottom-5'
          } left-1/2 -translate-x-1/2 bg-[var(--panel)] border border-[var(--border-strong)] text-[var(--fg)] text-xs px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-3 z-50 animate-in slide-in-from-bottom-3 duration-200`}
        >
          <span>
            {recentlyDeletedBatch
              ? t('history.batchDeleted', { count: recentlyDeletedBatch.items.length })
              : t('history.itemDeleted')}
          </span>
          <button
            type="button"
            onClick={recentlyDeletedBatch ? handleUndoBatchDelete : handleUndoDelete}
            className="flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[var(--accent)] text-white font-medium hover:bg-[var(--accent-hover)] transition-colors text-[11.5px]"
          >
            <RotateCcw size={11} />
            <span>{t('history.undo')}</span>
          </button>
        </div>
      )}
    </div>
  );
};
