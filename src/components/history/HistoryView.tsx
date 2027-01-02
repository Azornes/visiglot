import React, { useState, useMemo, useRef, useEffect, useCallback, useDeferredValue, Suspense } from 'react';
import {
  History,
  Trash2,
  Copy,
  Search,
  Download,
  LayoutGrid,
  List,
  Code,
  X,
  AlertTriangle,
  ArrowUpDown,
  ChevronDown,
  CheckSquare,
  FileText,
  BookOpen,
  Type,
} from 'lucide-react';
import type { GlossaryEntry, HistoryItem } from '../../types';
import { useTranslation, normalizeLocale, parseFlexibleDate } from '../../i18n';
import { lazyWithRetry, useClipboard, useVirtualList, writeTextToClipboard } from '../../shared-ui';
import { TextSelectionToolbar } from '../common/TextSelectionToolbar';

const QuickGlossaryModal = lazyWithRetry(
  () => import('../common/QuickGlossaryModal').then((m) => ({ default: m.QuickGlossaryModal })),
  { label: 'QuickGlossaryModal', reloadPath: '/src/components/common/QuickGlossaryModal.tsx' }
);
import { downloadTextFile } from '../../utils/download';
import type { QuickGlossaryDraft } from '../../utils/glossary';
import {
  exportHistoryTxtFile,
  formatHistoryAsAnkiTsv,
  formatHistoryAsCsv,
  formatHistoryAsMarkdown,
  formatHistoryForClipboard,
  collectAllHistoryTags,
  normalizeHistoryTag,
} from '../../utils/historyExport';
import {
  searchHistoryEntries,
  type PersistentHistoryItem,
} from '../../utils/persistentStore';
import { isToday } from './historyHelpers';
import { HistoryBatchToolbar } from './HistoryBatchToolbar';
import { HistoryFiltersBar } from './HistoryFiltersBar';
import { HistoryEntryCard } from './HistoryEntryCard';
import type { ExplainNuanceRequest } from '../../utils/chatSessions';

interface HistoryViewProps {
  history: HistoryItem[];
  onClearHistory: () => void;
  onDeleteItem?: (id: string) => void;
  onDeleteBatchItems?: (ids: string[]) => void;
  onSelectForOcr?: (text: string) => void;
  onToggleFavorite?: (id: string) => void;
  onUpdateTags?: (id: string, tags: string[]) => void;
  onRestoreItem?: (item: HistoryItem, index?: number) => void;
  onRestoreBatchItems?: (items: HistoryItem[]) => void;
  onAddToBenchmark?: (item: HistoryItem) => void;
  onQuickAddGlossary?: (draft: QuickGlossaryDraft) => GlossaryEntry[] | null | Promise<GlossaryEntry[] | null>;
  onAskAiExplain?: (req: Omit<ExplainNuanceRequest, 'id'>) => void;
  isActive?: boolean;
}

export const HistoryView = React.memo(({
  history,
  onClearHistory,
  onDeleteItem,
  onDeleteBatchItems,
  onSelectForOcr,
  onToggleFavorite,
  onUpdateTags,
  onRestoreItem,
  onRestoreBatchItems,
  onAddToBenchmark,
  onQuickAddGlossary,
  onAskAiExplain,
  isActive = true,
}: HistoryViewProps) => {
  const { t, i18n } = useTranslation();
  const currentLocale = normalizeLocale(i18n.language);

  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const [selectedProvider, setSelectedProvider] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [onlyToday, setOnlyToday] = useState(false);
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [viewMode, setViewMode] = useState<'cards' | 'compact'>('cards');
  const [isMonospace, setIsMonospace] = useState(false);
  const [addingTagForId, setAddingTagForId] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState('');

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
  const [glossaryDraft, setGlossaryDraft] = useState<QuickGlossaryDraft | null>(null);
  const [previewThumbnailUrl, setPreviewThumbnailUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!previewThumbnailUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setPreviewThumbnailUrl(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [previewThumbnailUrl]);
  const [recentlyDeleted, setRecentlyDeleted] = useState<{ item: HistoryItem; index: number } | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);
  const undoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Extract unique providers for quick filter pills
  const providers = useMemo(() => {
    const set = new Set<string>();
    history.forEach((item) => {
      if (item.provider) set.add(item.provider);
    });
    return Array.from(set);
  }, [history]);

  // Extract unique tags across all history items
  const allTags = useMemo(() => collectAllHistoryTags(history), [history]);

  // Total favorites count
  const favoritesCount = useMemo(() => {
    return history.filter((i) => i.is_favorite).length;
  }, [history]);

  // Total items captured today
  const todayCount = useMemo(() => {
    return history.filter((i) => isToday(i.timestamp)).length;
  }, [history]);

  // Precompute parsed timestamps once per history update (O(N) instead of O(N log N) inside sort)
  const timestampMsById = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of history) {
      const ms = item.timestamp ? parseFlexibleDate(item.timestamp).getTime() : 0;
      map.set(item.id, Number.isNaN(ms) ? 0 : ms);
    }
    return map;
  }, [history]);

  // Filtered and sorted history items
  const filtered = useMemo(() => {
    const preFiltered = history.filter((item) => {
      if (onlyToday && !isToday(item.timestamp)) return false;
      if (onlyFavorites && !item.is_favorite) return false;
      if (selectedProvider !== 'all' && item.provider !== selectedProvider) return false;
      if (
        selectedTag !== 'all' &&
        !(item.tags || []).some(
          (tVal) => normalizeHistoryTag(tVal) === normalizeHistoryTag(selectedTag)
        )
      ) {
        return false;
      }
      return true;
    });

    const searched = deferredSearchTerm.trim()
      ? searchHistoryEntries(preFiltered as PersistentHistoryItem[], deferredSearchTerm)
      : preFiltered;

    // Sorting
    return [...searched].sort((a, b) => {
      // Pinned / Favorites stay at top if sorting newest
      if (a.is_favorite && !b.is_favorite) return -1;
      if (!a.is_favorite && b.is_favorite) return 1;

      const timeA = timestampMsById.get(a.id) ?? 0;
      const timeB = timestampMsById.get(b.id) ?? 0;
      return sortOrder === 'desc' ? timeB - timeA : timeA - timeB;
    });
  }, [
    history,
    selectedProvider,
    selectedTag,
    onlyFavorites,
    onlyToday,
    deferredSearchTerm,
    sortOrder,
    timestampMsById,
  ]);

  const virtualList = useVirtualList({
    containerRef: listContainerRef,
    itemCount: filtered.length,
    itemHeight: viewMode === 'compact' ? 44 : 148,
    overscan: 6,
    threshold: 40,
  });

  const visibleItems = useMemo(() => {
    if (!virtualList.isVirtualized || virtualList.endIndex < virtualList.startIndex) {
      return filtered.map((item, idx) => ({ item, idx }));
    }
    return filtered
      .slice(virtualList.startIndex, virtualList.endIndex + 1)
      .map((item, i) => ({ item, idx: virtualList.startIndex + i }));
  }, [filtered, virtualList.isVirtualized, virtualList.startIndex, virtualList.endIndex]);

  const tagDraftRef = useRef(tagDraft);
  const selectedTagRef = useRef(selectedTag);
  const historyRef = useRef(history);
  const filteredRef = useRef(filtered);
  const lastSelectedIdRef = useRef(lastSelectedId);
  const isSelectionModeRef = useRef(isSelectionMode);
  useEffect(() => {
    tagDraftRef.current = tagDraft;
    selectedTagRef.current = selectedTag;
    historyRef.current = history;
    filteredRef.current = filtered;
    lastSelectedIdRef.current = lastSelectedId;
    isSelectionModeRef.current = isSelectionMode;
  });

  const handleCommitTag = useCallback(
    (item: HistoryItem) => {
      const clean = normalizeHistoryTag(tagDraftRef.current);
      if (clean && onUpdateTags) {
        const current = item.tags || [];
        if (!current.includes(clean)) {
          onUpdateTags(item.id, [...current, clean]);
        }
      }
      setTagDraft('');
      setAddingTagForId(null);
    },
    [onUpdateTags]
  );

  const handleRemoveTag = useCallback(
    (item: HistoryItem, tagToRemove: string) => {
      if (!onUpdateTags) return;
      const next = (item.tags || []).filter((tVal) => tVal !== tagToRemove);
      onUpdateTags(item.id, next);
      if (selectedTagRef.current === tagToRemove && next.length === 0) {
        setSelectedTag('all');
      }
    },
    [onUpdateTags]
  );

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

  const handleCopySelected = useCallback(() => {
    const selectedItems = history.filter((i) => selectedIds.has(i.id));
    if (selectedItems.length === 0) return;
    const text = formatHistoryForClipboard(selectedItems, {
      sourceLabel: t('history.source'),
      translationLabel: t('history.translation'),
    });
    void writeTextToClipboard(text);
    setCopiedBatch(true);
    setTimeout(() => setCopiedBatch(false), 2000);
  }, [history, selectedIds, t]);

  const handleDeleteSelected = useCallback(() => {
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
  }, [history, selectedIds, onDeleteBatchItems, onDeleteItem, setSelectedIds, setLastSelectedId]);

  // Professional standardized desktop selection handler (Ctrl, Shift, Checkbox, Range)
  const handleItemSelect = useCallback(
    (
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
      const currentFiltered = filteredRef.current;
      const currentLastSelectedId = lastSelectedIdRef.current;

      // 1. Shift + Click -> Standard Range Selection
      if (isShift) {
        e.preventDefault();
        setIsSelectionMode(true);

        const anchorIndex = currentLastSelectedId
          ? currentFiltered.findIndex((i) => i.id === currentLastSelectedId)
          : -1;

        const start = anchorIndex !== -1 ? Math.min(anchorIndex, index) : 0;
        const end = anchorIndex !== -1 ? Math.max(anchorIndex, index) : index;
        const rangeIds = currentFiltered.slice(start, end + 1).map((i) => i.id);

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
        if (!currentLastSelectedId) {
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
      if (isSelectionModeRef.current) {
        toggleSelect(item.id);
      }
    },
    [toggleSelect]
  );

  // Global & Batch Keyboard Shortcuts (Ctrl+F, Esc, Ctrl+A, Del, Ctrl+C, Shift+Arrows)
  useEffect(() => {
    if (!isActive) return;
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
  }, [
    isActive,
    searchTerm,
    isSelectionMode,
    selectedIds,
    filtered,
    lastSelectedId,
    handleDeleteSelected,
    handleCopySelected,
  ]);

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

  const handleExportSelected = () => {
    const selectedItems = history.filter((i) => selectedIds.has(i.id));
    exportHistoryTxtFile(selectedItems, 'ocr-selected');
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
  const copyText = useCallback(
    (id: string, text: string) => {
      copyToClipboard(text, id);
    },
    [copyToClipboard]
  );

  // Copy paired source + translation
  const copyPair = useCallback(
    (item: HistoryItem) => {
      const pair = `[${t('history.source')}]\n${item.source_text}\n\n[${t('history.translation')}]\n${
        item.translated_text || ''
      }`;
      copyText(`${item.id}-pair`, pair);
    },
    [copyText, t]
  );

  // Safe delete with undo
  const handleDeleteWithUndo = useCallback(
    (item: HistoryItem) => {
      const index = historyRef.current.findIndex((i) => i.id === item.id);
      onDeleteItem?.(item.id);

      setRecentlyDeleted({ item, index });
      if (undoTimeoutRef.current) clearTimeout(undoTimeoutRef.current);
      undoTimeoutRef.current = setTimeout(() => {
        setRecentlyDeleted(null);
      }, 5500);
    },
    [onDeleteItem]
  );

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
    const all = formatHistoryForClipboard(filtered, {
      sourceLabel: t('history.source'),
      translationLabel: t('history.translation'),
      emptyTranslation: t('history.noTranslation'),
    });
    copyText('all-visible', all);
    setShowExportMenu(false);
  };

  // Export as TXT
  const handleExportTxt = () => {
    exportHistoryTxtFile(filtered, 'ocr-history');
    setShowExportMenu(false);
  };

  // Export as JSON
  const handleExportJson = () => {
    if (filtered.length === 0) return;
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      JSON.stringify(filtered, null, 2),
      `ocr-history-${dateStr}.json`,
      'application/json;charset=utf-8'
    );
    setShowExportMenu(false);
  };

  // Export as Markdown
  const handleExportMarkdown = () => {
    if (filtered.length === 0) return;
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      formatHistoryAsMarkdown(filtered),
      `visiglot-history-${dateStr}.md`,
      'text/markdown;charset=utf-8'
    );
    setShowExportMenu(false);
  };

  // Export as CSV
  const handleExportCsv = () => {
    if (filtered.length === 0) return;
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      formatHistoryAsCsv(filtered),
      `visiglot-history-${dateStr}.csv`,
      'text/csv;charset=utf-8'
    );
    setShowExportMenu(false);
  };

  // Export as Anki Flashcards TSV (embeds compressed OCR thumbnails when available)
  const handleExportAnki = () => {
    const sourceItems = (
      isSelectionMode && selectedIds.size > 0
        ? history.filter((i) => selectedIds.has(i.id))
        : filtered
    ) as PersistentHistoryItem[];
    if (sourceItems.length === 0) return;

    const enriched = sourceItems.map((item) =>
      item.thumbnail_base64
        ? {
            ...item,
            source_text: `${item.source_text}<br><img src="${item.thumbnail_base64}" />`,
          }
        : item
    );
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      formatHistoryAsAnkiTsv(enriched),
      `visiglot-anki-${dateStr}.tsv`,
      'text/tab-separated-values;charset=utf-8'
    );
    setShowExportMenu(false);
  };

  // Toggle card expansion
  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleToggleTagFilter = useCallback((tag: string) => {
    setSelectedTag((prev) => (prev === tag ? 'all' : tag));
  }, []);

  const handleStartAddTag = useCallback((id: string) => {
    setAddingTagForId(id);
    setTagDraft('');
  }, []);

  const handleCancelAddTag = useCallback(() => {
    setTagDraft('');
    setAddingTagForId(null);
  }, []);

  return (
    <div className="flex flex-col h-full min-h-0 bg-[var(--bg)] overflow-hidden relative">
      {/* Flat Edge-to-Edge Header & Filters Strip (matches Subtitles & Audiobooks) */}
      <div className="shrink-0 !overflow-visible relative z-20 flex-none bg-[var(--panel)] border-b border-[var(--border)]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
          {/* Title & Count Badge */}
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-md bg-[var(--accent)]/15 border border-[var(--accent)]/30 flex items-center justify-center text-[var(--accent)] shrink-0">
              <History size={14} />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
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
                className="absolute start-2.5 text-[var(--fg-dim)] pointer-events-none"
              />
              <input
                ref={searchInputRef}
                data-testid="history-search-input"
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                disabled={history.length === 0}
                aria-label={t('history.searchPlaceholder')}
                placeholder={`${t('history.searchPlaceholder')} (Ctrl+F)`}
                className="h-7 bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] text-xs rounded-lg ps-8 pe-7 w-44 md:w-60 focus:outline-none focus:border-[var(--accent)] transition-colors placeholder:text-[var(--fg-dim)] disabled:opacity-75 disabled:cursor-not-allowed"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute end-2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-0.5 rounded cursor-pointer"
                  title={t('history.clearSearch')}
                >
                  <X size={11} />
                </button>
              )}
            </div>

            {/* View Mode Toggle (Cards vs Compact List) */}
            <div
              className={`h-7 flex items-center bg-[var(--control-bg)] border border-[var(--border)] rounded-lg p-0.5 ${
                history.length === 0 ? 'opacity-75' : ''
              }`}
            >
              <button
                type="button"
                disabled={history.length === 0}
                onClick={() => setViewMode('cards')}
                className={`h-full px-1.5 rounded-md transition-colors flex items-center justify-center disabled:cursor-not-allowed ${
                  viewMode === 'cards'
                    ? 'bg-[color-mix(in_srgb,var(--accent)_65%,#1f0701)] text-white shadow-xs'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                } ${history.length === 0 ? '' : 'cursor-pointer'}`}
                title={t('history.viewCards')}
              >
                <LayoutGrid size={12} />
              </button>
              <button
                type="button"
                disabled={history.length === 0}
                onClick={() => setViewMode('compact')}
                className={`h-full px-1.5 rounded-md transition-colors flex items-center justify-center disabled:cursor-not-allowed ${
                  viewMode === 'compact'
                    ? 'bg-[color-mix(in_srgb,var(--accent)_65%,#1f0701)] text-white shadow-xs'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                } ${history.length === 0 ? '' : 'cursor-pointer'}`}
                title={t('history.viewCompact')}
              >
                <List size={12} />
              </button>
            </div>

            {/* Font Style Toggle (Sans vs Monospace) */}
            <button
              type="button"
              disabled={history.length === 0}
              onClick={() => setIsMonospace(!isMonospace)}
              className={`h-7 w-7 inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--control-bg)] text-xs transition-colors disabled:opacity-75 disabled:cursor-not-allowed ${
                isMonospace ? 'text-[var(--accent)] border-[var(--accent)]/50' : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              } ${history.length === 0 ? '' : 'cursor-pointer'}`}
              title={isMonospace ? t('history.fontSans') : t('history.fontMono')}
              aria-label={isMonospace ? t('history.fontSans') : t('history.fontMono')}
            >
              {isMonospace ? (
                <Code size={12} />
              ) : (
                <Type size={12} />
              )}
            </button>

            {/* Sort Order Toggle */}
            <button
              type="button"
              disabled={history.length === 0}
              onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')}
              className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] text-xs transition-colors cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed disabled:hover:text-[var(--fg-dim)]"
              title={sortOrder === 'desc' ? t('history.sortNewest') : t('history.sortOldest')}
            >
              <ArrowUpDown size={12} />
            </button>

            {/* Batch Selection Mode Toggle */}
            <button
              type="button"
              disabled={history.length === 0}
              onClick={() => {
                const nextMode = !isSelectionMode;
                setIsSelectionMode(nextMode);
                if (!nextMode) {
                  setSelectedIds(new Set());
                }
              }}
              className={`h-7 px-2 rounded-lg border text-xs transition-colors inline-flex items-center gap-1.5 disabled:opacity-75 disabled:cursor-not-allowed ${
                isSelectionMode
                  ? 'bg-[color-mix(in_srgb,var(--accent)_65%,#1f0701)] text-white border-[color-mix(in_srgb,var(--accent)_72%,#1f0701)] shadow-xs font-medium'
                  : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)] hover:text-[var(--fg-heading)]'
              } ${history.length === 0 ? '' : 'cursor-pointer'}`}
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
                data-testid="history-export-menu-btn"
                disabled={filtered.length === 0}
                onClick={() => setShowExportMenu(!showExportMenu)}
                className="btn-secondary !h-7 !min-h-0 !py-0 !px-2.5 inline-flex items-center gap-1.5 text-[11px] rounded-lg disabled:opacity-70"
                title={t('history.export')}
              >
                <Download size={12} />
                <span className="hidden sm:inline">{t('history.export')}</span>
                <ChevronDown size={10} className="opacity-70" />
              </button>

              {showExportMenu && (
                <div
                  data-testid="history-export-menu"
                  className="absolute end-0 mt-1.5 w-56 bg-[var(--menu-bg)] border border-[var(--border-strong)] rounded-xl shadow-xl py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100"
                >
                  <button
                    type="button"
                    onClick={handleCopyAllVisible}
                    className="w-full text-start px-3 py-2 text-xs flex items-center gap-2 text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors"
                  >
                    <Copy size={13} className="text-[var(--accent)]" />
                    <span>{t('history.copyAll')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportTxt}
                    className="w-full text-start px-3 py-2 text-xs flex items-center gap-2 text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors"
                  >
                    <Download size={13} className="text-emerald-400" />
                    <span>{t('history.exportTxt')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="w-full text-start px-3 py-2 text-xs flex items-center gap-2 text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors"
                  >
                    <Download size={13} className="text-blue-400" />
                    <span>{t('history.exportJson')}</span>
                  </button>
                  <div className="my-1 border-t border-[var(--border)]" />
                  <button
                    type="button"
                    data-testid="history-export-markdown"
                    onClick={handleExportMarkdown}
                    className="w-full text-start px-3 py-2 text-xs flex items-center gap-2 text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors"
                  >
                    <FileText size={13} className="text-purple-400" />
                    <span>{t('history.exportMarkdown')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="history-export-csv"
                    onClick={handleExportCsv}
                    className="w-full text-start px-3 py-2 text-xs flex items-center gap-2 text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors"
                  >
                    <Download size={13} className="text-cyan-400" />
                    <span>{t('history.exportCsv')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="history-export-anki"
                    onClick={handleExportAnki}
                    className="w-full text-start px-3 py-2 text-xs flex items-center gap-2 text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors"
                  >
                    <BookOpen size={13} className="text-amber-400" />
                    <span>{t('history.exportAnki')}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Clear All Button */}
            <button
              type="button"
              onClick={() => setShowClearConfirm(true)}
              disabled={history.length === 0}
              className="btn-secondary !h-7 !min-h-0 !py-0 !px-2.5 inline-flex items-center gap-1.5 text-[11px] rounded-lg text-red-400 hover:text-red-300 hover:border-red-500/40 disabled:text-[var(--fg-dim)] disabled:border-[var(--border)] disabled:hover:text-[var(--fg-dim)] disabled:hover:border-[var(--border)] disabled:opacity-75 disabled:cursor-not-allowed transition-colors"
              title={t('history.clearAll')}
            >
              <Trash2 size={12} />
              <span className="hidden sm:inline">{t('common.clear')}</span>
            </button>
          </div>
        </div>

        {/* Filter Bar: All, Today, Favorites, Providers, Tags */}
        <HistoryFiltersBar
          history={history}
          providers={providers}
          allTags={allTags}
          todayCount={todayCount}
          favoritesCount={favoritesCount}
          selectedProvider={selectedProvider}
          selectedTag={selectedTag}
          onlyFavorites={onlyFavorites}
          onlyToday={onlyToday}
          searchTerm={searchTerm}
          onSelectProvider={(p) => {
            setSelectedProvider(p);
            setOnlyFavorites(false);
          }}
          onSelectTag={setSelectedTag}
          onToggleFavorites={() => setOnlyFavorites((prev) => !prev)}
          onToggleToday={() => setOnlyToday((prev) => !prev)}
          onResetAll={() => {
            setSelectedProvider('all');
            setOnlyFavorites(false);
            setOnlyToday(false);
          }}
          onClearSearchAndFilters={() => {
            setSelectedProvider('all');
            setSelectedTag('all');
            setOnlyFavorites(false);
            setOnlyToday(false);
            setSearchTerm('');
          }}
        />

        {/* Clear All Confirmation Banner */}
        {showClearConfirm && (
          <div
            data-testid="history-clear-confirm-banner"
            className="mx-3 mb-2 p-2 rounded-lg bg-[color-mix(in_srgb,var(--c-errored)_12%,transparent)] border border-[color-mix(in_srgb,var(--c-errored)_40%,transparent)] flex items-center justify-between gap-3 text-xs animate-in fade-in duration-150"
          >
            <div className="flex items-center gap-2 text-[var(--fg)]">
              <AlertTriangle size={14} className="text-[var(--c-errored)] shrink-0" />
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
                className="px-2.5 py-0.5 text-xs rounded-md bg-[var(--c-errored)] hover:brightness-110 text-white font-medium shadow-sm transition-colors cursor-pointer"
              >
                {t('common.confirm')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* History Items Container (edge-to-edge scrolling surface) */}
      <div
        ref={listContainerRef}
        onScroll={virtualList.onScroll}
        className={`flex-1 min-h-0 bg-[var(--bg)] overflow-y-auto ${
          viewMode === 'compact' && filtered.length > 0 ? 'p-0' : 'p-2'
        }`}
      >
        {history.length === 0 ? (
          /* Empty State */
          <div className="flex flex-col items-center justify-center h-full text-center p-6 gap-3 select-none">
            <div className="w-13 h-13 rounded-2xl bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center text-[var(--accent)] shadow-sm">
              <History size={26} className="opacity-75" />
            </div>
            <div className="max-w-md space-y-1">
              <p className="text-sm font-medium text-[var(--fg-heading)] leading-relaxed">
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
                  setSelectedTag('all');
                  setOnlyFavorites(false);
                  setOnlyToday(false);
                }}
                className="btn-secondary px-3 py-1 text-xs rounded-md mt-2"
              >
                {t('history.clearSearch')}
              </button>
            </div>
          </div>
        ) : (
          /* ================= COMPACT LIST / ELEVATED CARDS VIEW ================= */
          <div
            className={
              viewMode === 'compact'
                ? 'divide-y divide-[var(--border)]/60 border-b border-[var(--border)]/60 bg-[var(--bg)]'
                : 'space-y-2'
            }
            style={
              virtualList.isVirtualized
                ? { paddingTop: virtualList.offsetTop, minHeight: virtualList.totalHeight }
                : undefined
            }
          >
            {visibleItems.map(({ item, idx }) => {
              const isAddingTag = addingTagForId === item.id;
              const itemCopiedId =
                copiedId && copiedId.startsWith(`${item.id}-`) ? copiedId : null;
              return (
                <HistoryEntryCard
                  key={item.id}
                  variant={viewMode === 'compact' ? 'compact' : 'card'}
                  item={item}
                  idx={idx}
                  currentLocale={currentLocale}
                  searchTerm={deferredSearchTerm}
                  isSelectionMode={isSelectionMode}
                  isSelected={selectedIds.has(item.id)}
                  isExpanded={expandedIds.has(item.id)}
                  isMonospace={isMonospace}
                  copiedId={itemCopiedId}
                  addingTagForId={isAddingTag ? addingTagForId : null}
                  tagDraft={isAddingTag ? tagDraft : ''}
                  onSelect={handleItemSelect}
                  onToggleFavorite={onToggleFavorite}
                  onCopyText={copyText}
                  onCopyPair={copyPair}
                  onSelectForOcr={onSelectForOcr}
                  onOpenGlossaryDraft={onQuickAddGlossary ? setGlossaryDraft : undefined}
                  onAskAiExplain={onAskAiExplain}
                  onAddToBenchmark={onAddToBenchmark}
                  onDeleteWithUndo={onDeleteItem ? handleDeleteWithUndo : undefined}
                  onPreviewThumbnail={setPreviewThumbnailUrl}
                  onToggleExpand={toggleExpand}
                  onToggleTagFilter={handleToggleTagFilter}
                  onUpdateTags={onUpdateTags}
                  onRemoveTag={handleRemoveTag}
                  onStartAddTag={handleStartAddTag}
                  onChangeTagDraft={setTagDraft}
                  onCommitTag={handleCommitTag}
                  onCancelAddTag={handleCancelAddTag}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Floating Selection Action Toolbar for highlighted text inside History */}
      <TextSelectionToolbar
        containerRef={listContainerRef}
        onQuickAddGlossary={
          onQuickAddGlossary
            ? (selectedText) => {
                setGlossaryDraft({
                  source: selectedText,
                  target: '',
                });
              }
            : undefined
        }
        onAskAiExplain={
          onAskAiExplain
            ? (selectedText) => {
                onAskAiExplain({
                  sourceText: selectedText,
                  origin: 'history',
                });
              }
            : undefined
        }
      />

      <HistoryBatchToolbar
        isSelectionMode={isSelectionMode}
        selectedCount={selectedIds.size}
        filteredCount={filtered.length}
        copiedBatch={copiedBatch}
        onToggleSelectAll={handleToggleSelectAll}
        onCopySelected={handleCopySelected}
        onExportSelected={handleExportSelected}
        onDeleteSelected={handleDeleteSelected}
        onExitSelectionMode={() => {
          setIsSelectionMode(false);
          setSelectedIds(new Set());
          setLastSelectedId(null);
        }}
        recentlyDeleted={recentlyDeleted}
        recentlyDeletedBatch={recentlyDeletedBatch}
        onUndoDelete={handleUndoDelete}
        onUndoBatchDelete={handleUndoBatchDelete}
      />
      {/* OCR Thumbnail Lightbox Modal */}
      {previewThumbnailUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('history.thumbnailAlt')}
          data-testid="history-thumbnail-lightbox"
          onClick={() => setPreviewThumbnailUrl(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-3xl max-h-[85vh] rounded-xl border border-[var(--border-strong)] bg-[var(--panel)] p-2 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setPreviewThumbnailUrl(null)}
              aria-label={t('common.close')}
              className="absolute top-2 end-2 icon-btn icon-btn-sm bg-black/60 text-white"
            >
              <X size={14} />
            </button>
            <img
              src={previewThumbnailUrl}
              alt={t('history.thumbnailAlt')}
              className="max-h-[80vh] max-w-full rounded-lg object-contain"
            />
          </div>
        </div>
      )}

      {/* Quick Add Glossary Modal */}
      {onQuickAddGlossary && glossaryDraft !== null && (
        <Suspense fallback={null}>
          <QuickGlossaryModal
            isOpen={true}
            initialDraft={glossaryDraft}
            onClose={() => setGlossaryDraft(null)}
            onSave={async (draft) => {
              await onQuickAddGlossary(draft);
            }}
          />
        </Suspense>
      )}
    </div>
  );
});
