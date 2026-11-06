import React, { useState, useMemo, useRef, useEffect } from 'react';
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
  Clock,
  Sparkles,
  Languages,
  ScanText,
  X,
  AlertTriangle,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
} from 'lucide-react';
import type { HistoryItem } from '../../types';
import { useTranslation, normalizeLocale } from '../../i18n';
import { EngineIcon } from '../common/EngineIcons';

interface HistoryViewProps {
  history: HistoryItem[];
  onClearHistory: () => void;
  onDeleteItem?: (id: string) => void;
  onSelectForOcr?: (text: string) => void;
  onToggleFavorite?: (id: string) => void;
  onRestoreItem?: (item: HistoryItem, index?: number) => void;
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

export const HistoryView = ({
  history,
  onClearHistory,
  onDeleteItem,
  onSelectForOcr,
}: HistoryViewProps) => {
  const { t, i18n } = useTranslation();
  const currentLocale = normalizeLocale(i18n.language);

  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [viewMode, setViewMode] = useState<'cards' | 'compact'>('cards');
  const [isMonospace, setIsMonospace] = useState(false);

  // Interaction State
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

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

  // Extract unique providers for quick filter pills
  const providers = useMemo(() => {
    const set = new Set<string>();
    history.forEach((item) => {
      if (item.provider) set.add(item.provider);
    });
    return Array.from(set);
  }, [history]);

  // Filtered and sorted history items
  const filtered = useMemo(() => {
    let result = history.filter((item) => {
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
      const timeA = parseCustomDate(a.timestamp)?.getTime() || 0;
      const timeB = parseCustomDate(b.timestamp)?.getTime() || 0;
      return sortOrder === 'desc' ? timeB - timeA : timeA - timeB;
    });

    return result;
  }, [history, selectedProvider, searchTerm, sortOrder]);

  // Copy helper
  const copyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Copy paired source + translation
  const copyPair = (item: HistoryItem) => {
    const pair = `[${t('history.source')}]\n${item.source_text}\n\n[${t('history.translation')}]\n${
      item.translated_text || ''
    }`;
    copyText(`${item.id}-pair`, pair);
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
    <div className="flex flex-col h-full p-3 md:p-5 gap-3 overflow-hidden">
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
            {/* Search Box */}
            <div className="relative flex items-center">
              <Search
                size={13}
                className="absolute left-2.5 text-[var(--fg-dim)] pointer-events-none"
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t('history.searchPlaceholder')}
                className="bg-black/40 border border-[var(--border)] text-[var(--fg)] text-xs rounded-lg pl-8 pr-7 py-1 w-40 md:w-56 focus:outline-none focus:border-[var(--accent)] transition-colors placeholder:text-[var(--fg-dim)]/60"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-0.5 rounded"
                  title={t('history.clearSearch')}
                >
                  <X size={11} />
                </button>
              )}
            </div>

            {/* View Mode Toggle (Cards vs Compact List) */}
            <div className="flex items-center bg-black/40 border border-[var(--border)] rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`p-1.5 rounded-md transition-colors ${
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
                className={`p-1.5 rounded-md transition-colors ${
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
              className={`p-1.5 rounded-lg border border-[var(--border)] bg-black/40 text-xs transition-colors ${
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
              className="p-1.5 rounded-lg border border-[var(--border)] bg-black/40 text-[var(--fg-dim)] hover:text-[var(--fg)] text-xs transition-colors flex items-center gap-1"
              title={sortOrder === 'desc' ? t('history.sortNewest') : t('history.sortOldest')}
            >
              <ArrowUpDown size={12} />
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

        {/* Filter Pills Row (by Provider) */}
        {providers.length > 1 && (
          <div className="px-3.5 py-1.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)]/50 text-xs bg-[var(--bg)]">
            <span className="text-[var(--fg-dim)] text-[11px] font-medium mr-1 flex items-center gap-1">
              <SlidersHorizontal size={11} />
              {t('history.filterAll')}:
            </span>

            <button
              type="button"
              onClick={() => setSelectedProvider('all')}
              className={`px-2 py-0.5 rounded text-[11px] transition-all ${
                selectedProvider === 'all'
                  ? 'bg-[var(--accent)] text-white font-medium shadow-xs'
                  : 'bg-black/30 text-[var(--fg-dim)] hover:text-[var(--fg)] border border-[var(--border)]'
              }`}
            >
              {t('common.all')} ({history.length})
            </button>

            {providers.map((p) => {
              const count = history.filter((i) => i.provider === p).length;
              const isSelected = selectedProvider === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setSelectedProvider(isSelected ? 'all' : p)}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] transition-all ${
                    isSelected
                      ? 'bg-[var(--accent)] text-white font-medium shadow-xs'
                      : 'bg-black/30 text-[var(--fg-dim)] hover:text-[var(--fg)] border border-[var(--border)]'
                  }`}
                >
                  <EngineIcon id={p} size={11} />
                  <span>{p}</span>
                  <span className="opacity-60 text-[10px]">({count})</span>
                </button>
              );
            })}

            {(selectedProvider !== 'all' || searchTerm) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedProvider('all');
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

      {/* History Items Container - Native Dark Background */}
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
            {filtered.map((item) => {
              const { formatted, relative } = formatTimestamp(item.timestamp, currentLocale);
              return (
                <div
                  key={item.id}
                  className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 p-2.5 hover:bg-[var(--panel)]/40 transition-colors group"
                >
                  {/* Left: Time & Provider */}
                  <div className="flex items-center gap-2 min-w-[200px] shrink-0">
                    <Clock size={11} className="text-[var(--fg-dim)] shrink-0" />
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
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-medium bg-black/40 border border-[var(--border)] text-[var(--fg)] shrink-0">
                      <EngineIcon id={item.provider} size={10} />
                      <span>{item.provider}</span>
                    </span>
                  </div>

                  {/* Middle: Content Previews */}
                  <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-2 min-w-0 w-full text-xs">
                    <div className="truncate text-[var(--fg)] font-mono text-[11px] bg-black/35 px-2 py-1 rounded border border-[var(--border)]/60 select-text">
                      <span className="text-[9.5px] uppercase font-semibold text-[var(--fg-dim)] mr-1">SRC:</span>
                      {highlightMatch(item.source_text.replace(/\s+/g, ' '), searchTerm)}
                    </div>
                    {item.translated_text ? (
                      <div className="truncate text-[var(--fg-heading)] font-mono text-[11px] bg-black/35 px-2 py-1 rounded border border-[var(--accent)]/30 select-text">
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
                      onClick={() => copyText(`${item.id}-trans`, item.translated_text || item.source_text)}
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
                        onClick={() => onSelectForOcr(item.source_text)}
                        className="icon-btn p-1.5 rounded hover:bg-[var(--panel)] text-[var(--accent)]"
                        title={t('history.useInOcr')}
                      >
                        <ArrowUpRight size={12} />
                      </button>
                    )}

                    {onDeleteItem && (
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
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
          filtered.map((item) => {
            const { formatted, relative } = formatTimestamp(item.timestamp, currentLocale);
            const srcStats = getTextStats(item.source_text);
            const trStats = item.translated_text ? getTextStats(item.translated_text) : null;
            const isExpanded = expandedIds.has(item.id);
            const isLong = item.source_text.length > 250 || (item.translated_text && item.translated_text.length > 250);

            return (
              <div
                key={item.id}
                className="group/card dense-card !bg-[var(--panel)]/15 border border-[var(--border)] hover:border-[var(--accent)]/45 rounded-xl overflow-hidden shadow-xs hover:shadow-md transition-all duration-150"
              >
                {/* Unified Header Bar */}
                <div className="dense-card-header !bg-[var(--panel)] !min-h-[36px] !py-1.5 !px-3.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs">
                  {/* Left: Date, Relative Time, Engine Chip, Language Direction */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1.5 font-semibold text-[var(--fg-heading)] text-xs">
                      <Calendar size={13} className="text-[var(--accent)] shrink-0" />
                      {formatted}
                    </span>

                    {relative && (
                      <span className="text-[11px] text-[var(--fg-dim)]">
                        &bull; {relative}
                      </span>
                    )}

                    {/* Provider badge with Brand SVG */}
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-black/35 border border-[var(--border-strong)]/60 text-[var(--fg)]">
                      <EngineIcon id={item.provider} size={12} />
                      <span>{item.provider}</span>
                    </span>

                    {/* Language direction indicator if present */}
                    {(item.source_lang || item.target_lang) && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-mono bg-black/25 text-[var(--fg-dim)] border border-[var(--border)]">
                        <span>{item.source_lang || 'auto'}</span>
                        <span className="text-[var(--accent)]">&rarr;</span>
                        <span>{item.target_lang || 'pl'}</span>
                      </span>
                    )}
                  </div>

                  {/* Right: Quick Action Buttons */}
                  <div className="flex items-center gap-1">
                    {/* Copy Translation (Primary quick action) */}
                    {item.translated_text && (
                      <button
                        type="button"
                        onClick={() => copyText(`${item.id}-trans`, item.translated_text!)}
                        className="px-2 py-0.5 rounded text-[11px] text-[var(--accent)] hover:bg-[var(--accent)]/15 border border-[var(--accent)]/30 transition-colors flex items-center gap-1 font-medium"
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
                      onClick={() => copyPair(item)}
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
                        onClick={() => onSelectForOcr(item.source_text)}
                        className="icon-btn p-1.5 rounded hover:bg-[var(--accent)]/15 text-[var(--accent)] hover:text-[var(--accent-hover)] transition-colors"
                        title={t('history.useInOcr')}
                      >
                        <ArrowUpRight size={13} />
                      </button>
                    )}

                    {/* Delete Entry */}
                    {onDeleteItem && (
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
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
                      {/* Sub-header with label and on-hover copy */}
                      <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-[var(--border)]/35 text-[11px]">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-dim)] flex items-center gap-1.5">
                          <ScanText size={12} />
                          <span>{t('history.source')}</span>
                          <span className="text-[10px] text-[var(--fg-dim)]/70 font-mono font-normal ml-1">
                            &bull; {srcStats.words} {t('history.words')} ({srcStats.chars} {t('history.chars')})
                          </span>
                        </span>

                        <button
                          type="button"
                          onClick={() => copyText(`${item.id}-src`, item.source_text)}
                          className="opacity-0 group-hover/src:opacity-100 p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-white/10 transition-all flex items-center gap-1 text-[10px]"
                          title={t('ocr.copyOriginal')}
                        >
                          {copiedId === `${item.id}-src` ? (
                            <Check size={11} className="text-emerald-400" />
                          ) : (
                            <Copy size={11} />
                          )}
                        </button>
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
                        {/* Sub-header with label and on-hover copy */}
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

                          <button
                            type="button"
                            onClick={() => copyText(`${item.id}-trans`, item.translated_text!)}
                            className="opacity-0 group-hover/tr:opacity-100 p-0.5 rounded text-[var(--accent)] hover:bg-[var(--accent)]/15 transition-all flex items-center gap-1 text-[10px]"
                            title={t('ocr.copyTranslation')}
                          >
                            {copiedId === `${item.id}-trans` ? (
                              <Check size={11} className="text-emerald-400" />
                            ) : (
                              <Copy size={11} />
                            )}
                          </button>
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
                      onClick={() => toggleExpand(item.id)}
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
    </div>
  );
};
