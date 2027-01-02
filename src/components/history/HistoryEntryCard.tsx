import React from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Bot,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CopyPlus,
  FlaskConical,
  Languages,
  Plus,
  ScanText,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { HistoryItem } from '../../types';
import type { PersistentHistoryItem } from '../../utils/persistentStore';
import type { QuickGlossaryDraft } from '../../utils/glossary';
import type { ExplainNuanceRequest } from '../../utils/chatSessions';
import { useTranslation } from '../../i18n';
import { LocaleFlagIcon } from '../../shared-ui';
import { EngineIcon } from '../common/EngineIcons';
import { normalizeLanguageCode } from '../../utils/languages';
import { normalizeHistoryTag } from '../../utils/historyExport';
import { speakText } from '../../utils/speech';
import {
  formatProviderChipLabel,
  formatTimestamp,
  getTextStats,
  highlightMatch,
} from './historyHelpers';

export interface HistoryEntryCardProps {
  variant?: 'card' | 'compact';
  item: HistoryItem;
  idx: number;
  currentLocale: string;
  searchTerm: string;
  isSelectionMode: boolean;
  isSelected: boolean;
  isExpanded: boolean;
  isMonospace: boolean;
  copiedId: string | null;
  addingTagForId: string | null;
  tagDraft: string;
  onSelect: (e: React.MouseEvent, item: HistoryItem, idx: number, fromCheckbox: boolean) => void;
  onToggleFavorite?: (id: string) => void;
  onCopyText: (id: string, text: string) => void;
  onCopyPair: (item: HistoryItem) => void;
  onSelectForOcr?: (text: string) => void;
  onOpenGlossaryDraft?: (draft: QuickGlossaryDraft) => void;
  onAskAiExplain?: (req: Omit<ExplainNuanceRequest, 'id'>) => void;
  onAddToBenchmark?: (item: HistoryItem) => void;
  onDeleteWithUndo?: (item: HistoryItem) => void;
  onPreviewThumbnail: (url: string) => void;
  onToggleExpand: (id: string) => void;
  onToggleTagFilter: (tag: string) => void;
  onUpdateTags?: (id: string, tags: string[]) => void;
  onRemoveTag: (item: HistoryItem, tag: string) => void;
  onStartAddTag: (id: string) => void;
  onChangeTagDraft: (val: string) => void;
  onCommitTag: (item: HistoryItem) => void;
  onCancelAddTag: () => void;
}

export const HistoryEntryCard: React.FC<HistoryEntryCardProps> = React.memo(({
  variant = 'card',
  item,
  idx,
  currentLocale,
  searchTerm,
  isSelectionMode,
  isSelected,
  isExpanded,
  isMonospace,
  copiedId,
  addingTagForId,
  tagDraft,
  onSelect,
  onToggleFavorite,
  onCopyText,
  onCopyPair,
  onSelectForOcr,
  onOpenGlossaryDraft,
  onAskAiExplain,
  onAddToBenchmark,
  onDeleteWithUndo,
  onPreviewThumbnail,
  onToggleExpand,
  onToggleTagFilter,
  onUpdateTags,
  onRemoveTag,
  onStartAddTag,
  onChangeTagDraft,
  onCommitTag,
  onCancelAddTag,
}) => {
  const { t } = useTranslation();

  const { formatted, relative } = formatTimestamp(item.timestamp, currentLocale);
  const srcStats = getTextStats(item.source_text);
  const trStats = item.translated_text ? getTextStats(item.translated_text) : null;
  const formatWordsLabel = (count: number) => {
    const rule = new Intl.PluralRules(currentLocale || 'en').select(count);
    if (rule === 'one') return t('history.wordOne', { defaultValue: 'word' });
    if (rule === 'few') return t('history.wordsFew', { defaultValue: 'words' });
    return t('history.words', { defaultValue: 'words' });
  };
  const isLong =
    item.source_text.length > 250 || Boolean(item.translated_text && item.translated_text.length > 250);

  const srcLangCode = normalizeLanguageCode(item.source_lang);
  const trLangCode = normalizeLanguageCode(item.target_lang || 'pl');
  const thumbnailBase64 = (item as PersistentHistoryItem).thumbnail_base64;
  const isCompact = variant === 'compact';

  const selectionCheckbox = (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onSelect(e, item, idx, true);
      }}
      className={`w-4 h-4 rounded border flex items-center justify-center transition-all shrink-0 ${
        isSelected
          ? 'bg-[var(--accent)] border-[var(--accent)] text-white shadow-xs opacity-100'
          : isSelectionMode
          ? 'border-[var(--border-strong)] bg-[var(--control-bg)] hover:border-[var(--accent)] text-transparent opacity-100'
          : isCompact
          ? 'border-[var(--border-strong)]/80 bg-[var(--control-bg)] hover:border-[var(--accent)] text-transparent opacity-0 group-hover:opacity-70 hover:!opacity-100'
          : 'border-[var(--border-strong)]/80 bg-[var(--control-bg)] hover:border-[var(--accent)] text-transparent opacity-0 group-hover/card:opacity-70 hover:!opacity-100'
      }`}
      title={
        isSelected
          ? t('history.deselectAll')
          : isCompact
          ? `${t('history.selectAll')} (Ctrl+Klik / Shift+Klik)`
          : t('history.selectAll')
      }
    >
      <Check size={11} strokeWidth={3} className={isSelected ? 'block' : 'opacity-0'} />
    </button>
  );

  const favoriteButton = onToggleFavorite && (
    <button
      type="button"
      data-testid={`history-pin-btn-${item.id}`}
      aria-pressed={Boolean(item.is_favorite)}
      onClick={(e) => {
        e.stopPropagation();
        onToggleFavorite(item.id);
      }}
      className={`${
        isCompact ? 'p-1 rounded hover:bg-white/10' : 'p-0.5 rounded'
      } transition-colors ${
        item.is_favorite
          ? 'text-amber-400 hover:text-amber-300'
          : 'text-[var(--fg-dim)] hover:text-amber-400'
      }`}
      title={item.is_favorite ? t('history.unpinFavorite') : t('history.pinFavorite')}
    >
      <Star size={isCompact ? 12 : 13} className={item.is_favorite ? 'fill-current' : ''} />
    </button>
  );

  const sharedTailActions = (
    <>
      {onSelectForOcr && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectForOcr(item.source_text);
          }}
          className={
            isCompact
              ? 'icon-btn p-1.5 rounded hover:bg-[var(--panel)] text-[var(--accent)]'
              : 'icon-btn p-1.5 rounded hover:bg-[var(--accent)]/15 text-[var(--accent)] hover:text-[var(--accent-hover)] transition-colors'
          }
          title={t('history.useInOcr')}
        >
          <ArrowUpRight size={isCompact ? 12 : 13} className="rtl:-scale-x-100" />
        </button>
      )}

      {onOpenGlossaryDraft && (
        <button
          type="button"
          data-testid={`history-glossary-btn-${item.id}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpenGlossaryDraft({
              source: item.source_text,
              target: item.translated_text || '',
              source_lang: item.source_lang,
              target_lang: item.target_lang,
            });
          }}
          className={
            isCompact
              ? 'icon-btn p-1.5 rounded hover:bg-[var(--panel)] text-[var(--accent)]'
              : 'px-2 py-0.5 rounded-md text-[11px] text-[var(--fg)] hover:text-[var(--accent)] hover:bg-[var(--accent)]/12 border border-[var(--border)] hover:border-[var(--accent)]/40 transition-colors flex items-center gap-1 font-medium cursor-pointer'
          }
          title={t('quickGlossary.buttonTooltip')}
        >
          <BookOpen size={isCompact ? 12 : 11} className={isCompact ? undefined : 'text-[var(--accent)]'} />
          {!isCompact && <span>{t('quickGlossary.buttonLabel')}</span>}
        </button>
      )}

      {onAskAiExplain && (
        <button
          type="button"
          data-testid={`history-explain-ai-btn-${item.id}`}
          onClick={(e) => {
            e.stopPropagation();
            onAskAiExplain({
              sourceText: item.source_text,
              translatedText: item.translated_text,
              sourceLang: item.source_lang,
              targetLang: item.target_lang,
              origin: 'history',
            });
          }}
          className={
            isCompact
              ? 'icon-btn p-1.5 rounded hover:bg-[var(--panel)] text-[var(--accent)] cursor-pointer'
              : 'icon-btn p-1.5 rounded hover:bg-[var(--accent)]/15 text-[var(--accent)] hover:text-[var(--accent-hover)] transition-colors cursor-pointer'
          }
          title={t('chat.explainInAiTooltip')}
          aria-label={t('chat.explainInAiTooltip')}
        >
          <Bot size={isCompact ? 12 : 13} />
        </button>
      )}

      {onAddToBenchmark && (
        <button
          type="button"
          data-testid={`history-add-benchmark-btn-${item.id}`}
          onClick={(e) => {
            e.stopPropagation();
            onAddToBenchmark(item);
          }}
          className={
            isCompact
              ? 'icon-btn p-1.5 rounded hover:bg-[var(--panel)] text-emerald-400'
              : 'icon-btn p-1.5 rounded hover:bg-emerald-500/15 text-emerald-400 hover:text-emerald-300 transition-colors'
          }
          title={t('history.addToBenchmark')}
        >
          <FlaskConical size={isCompact ? 12 : 13} />
        </button>
      )}

      {onDeleteWithUndo && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDeleteWithUndo(item);
          }}
          className="icon-btn p-1.5 rounded hover:bg-red-500/15 text-[var(--fg-dim)] hover:text-red-400 transition-colors"
          title={t('history.deleteItem')}
        >
          <Trash2 size={12} />
        </button>
      )}
    </>
  );

  if (isCompact) {
    return (
      <div
        data-testid={`history-entry-card-${item.id}`}
        onClick={(e) => onSelect(e, item, idx, false)}
        className={`flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 px-3 py-1.5 hover:bg-[var(--panel)]/40 transition-colors group cursor-pointer ${
          isSelected ? 'bg-[var(--accent)]/[0.12] border-s-2 border-s-[var(--accent)]' : ''
        }`}
      >
        {/* Left: Checkbox, Star, Time & Provider */}
        <div className="flex items-center gap-2 min-w-[210px] shrink-0">
          {selectionCheckbox}
          {favoriteButton}
          <div className="flex flex-col">
            <span className="text-[11px] font-medium text-[var(--fg-heading)]">{formatted}</span>
            {relative && <span className="text-[9.5px] text-[var(--fg-dim)]">{relative}</span>}
          </div>
          <span
            className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-medium bg-[var(--chip-bg)] border border-[var(--border)] text-[var(--fg)] shrink-0 max-w-[140px]"
            title={item.provider}
          >
            <EngineIcon id={item.provider} size={10} />
            <span className="truncate">{formatProviderChipLabel(item.provider)}</span>
          </span>
        </div>

        {/* Middle: Content Previews */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-2 min-w-0 w-full text-xs">
          <div className="truncate text-[var(--fg)] font-mono text-[11px] bg-[var(--control-bg)] px-2 py-1 rounded border border-[var(--border)]/60 select-text">
            <span className="text-[9.5px] uppercase font-semibold text-[var(--fg-dim)] me-1">
              SRC:
            </span>
            {highlightMatch(item.source_text.replace(/\s+/g, ' '), searchTerm)}
          </div>
          {item.translated_text ? (
            <div className="truncate text-[var(--fg-heading)] font-mono text-[11px] bg-[var(--control-bg)] px-2 py-1 rounded border border-[var(--accent)]/30 select-text">
              <span className="text-[9.5px] uppercase font-semibold text-[var(--accent)] me-1">
                TR:
              </span>
              {highlightMatch(item.translated_text.replace(/\s+/g, ' '), searchTerm)}
            </div>
          ) : (
            <div className="text-[var(--fg-dim)] text-[10.5px] italic px-2 py-1">
              {t('history.noTranslation')}
            </div>
          )}
        </div>

        {/* Right: Quick Actions */}
        <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCopyText(`${item.id}-trans`, item.translated_text || item.source_text);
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
          {sharedTailActions}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid={`history-entry-card-${item.id}`}
      onClick={(e) => onSelect(e, item, idx, false)}
      className={`group/card dense-card !bg-[var(--panel)]/15 border rounded-lg overflow-hidden hover:border-[var(--accent)]/45 transition-colors duration-150 ${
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
      <div className="dense-card-header !bg-[var(--panel)] !min-h-[32px] !py-1 !px-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs">
        {/* Left: Star, Date, Relative Time, Engine Chip, Flag Badges */}
        <div className="flex flex-wrap items-center gap-2">
          {selectionCheckbox}
          {favoriteButton}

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
          <span
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--chip-bg)] border border-[var(--border-strong)]/60 text-[var(--fg)] max-w-[180px]"
            title={item.provider}
          >
            <EngineIcon id={item.provider} size={11} />
            <span className="truncate">{formatProviderChipLabel(item.provider)}</span>
          </span>

          {/* Flags & Language direction badge */}
          <span dir="ltr" className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--chip-bg)] text-[var(--fg)] border border-[var(--border)]">
            <span className="inline-flex rounded-[2px] ring-1 ring-[var(--border-strong)]/60 overflow-hidden shrink-0">
              <LocaleFlagIcon code={srcLangCode} size={11} />
            </span>
            <span className="font-mono text-[10px] uppercase opacity-85">
              {srcLangCode === 'auto' ? 'Auto' : srcLangCode}
            </span>
            <span className="text-[var(--accent)] font-bold px-0.5">&rarr;</span>
            <span className="inline-flex rounded-[2px] ring-1 ring-[var(--border-strong)]/60 overflow-hidden shrink-0">
              <LocaleFlagIcon code={trLangCode} size={11} />
            </span>
            <span className="font-mono text-[10px] uppercase opacity-85">{trLangCode}</span>
          </span>
        </div>

        {/* Right: Quick Action Buttons */}
        <div className="flex items-center gap-1">
          {item.translated_text && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCopyText(`${item.id}-trans`, item.translated_text!);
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
                  <span>{t('common.copy')}</span>
                </>
              )}
            </button>
          )}

          <span aria-hidden="true" className="w-px h-3.5 bg-[var(--border)] mx-0.5" />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCopyPair(item);
            }}
            className="icon-btn p-1.5 rounded hover:bg-white/10 text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors"
            title={t('history.copyPair')}
          >
            {copiedId === `${item.id}-pair` ? (
              <Check size={12} className="text-emerald-400" />
            ) : (
              <CopyPlus size={12} />
            )}
          </button>

          {sharedTailActions}
        </div>
      </div>

      {/* Card Body - Clean 2-column split */}
      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--border)] bg-[var(--bg)]">
        {/* Left Column: Recognized Text (Original) */}
        <div className="group/src p-2.5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-1 mb-1.5 border-b border-[var(--border)]/35 text-[11px]">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg)] flex items-center gap-1.5">
                <ScanText size={12} />
                <span>{t('history.source')}</span>
                <span className="text-[10px] text-[var(--fg-dim)] font-mono font-normal ms-1">
                  &bull; {srcStats.words} {formatWordsLabel(srcStats.words)} ({srcStats.chars} {t('history.chars')})
                </span>
              </span>

              <div className="flex items-center gap-1 opacity-0 group-hover/src:opacity-100 transition-opacity">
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
                    onCopyText(`${item.id}-src`, item.source_text);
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

            {thumbnailBase64 && (
              <button
                type="button"
                data-testid={`history-thumb-${item.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onPreviewThumbnail(thumbnailBase64);
                }}
                className="mb-2 block rounded-md overflow-hidden border border-[var(--border)] hover:border-[var(--accent)] transition cursor-pointer max-w-[180px]"
                title={t('history.viewThumbnailTooltip')}
              >
                <img
                  src={thumbnailBase64}
                  alt={t('history.thumbnailAlt')}
                  className="max-h-16 w-auto object-contain bg-black/30"
                  loading="lazy"
                  decoding="async"
                />
              </button>
            )}

            <div
              data-testid={`history-source-text-${item.id}`}
              dir="auto"
              className={`text-[var(--fg)] text-[12.5px] leading-relaxed whitespace-pre-wrap select-text ${
                isMonospace ? 'code-font' : 'content-font'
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
        <div className="group/tr p-2.5 flex flex-col justify-between bg-[var(--accent)]/[0.012]">
          {item.translated_text ? (
            <div>
              <div className="flex items-center justify-between pb-1 mb-1.5 border-b border-[var(--border)]/35 text-[11px]">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)] flex items-center gap-1.5">
                  <Languages size={12} />
                  <span>{t('history.translation')}</span>
                  {trStats && (
                    <span className="text-[10px] text-[var(--accent)] font-mono font-normal ms-1">
                      &bull; {trStats.words} {formatWordsLabel(trStats.words)} ({trStats.chars} {t('history.chars')})
                    </span>
                  )}
                </span>

                <div className="flex items-center gap-1 opacity-0 group-hover/tr:opacity-100 transition-opacity">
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
                      onCopyText(`${item.id}-trans`, item.translated_text!);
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

              <div
                data-testid={`history-translated-text-${item.id}`}
                dir="auto"
                className={`text-[var(--fg-heading)] text-[12.5px] font-medium leading-relaxed whitespace-pre-wrap select-text ${
                  isMonospace ? 'code-font' : 'content-font'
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
              <span className="text-[11px]">{t('history.noTranslation')}</span>
            </div>
          )}
        </div>
      </div>

      {/* Unified Compact Footer: Tags (start) + Expand/Collapse (end) */}
      {(onUpdateTags || (item.tags && item.tags.length > 0) || isLong) && (
        <div
          className="border-t border-[var(--border)]/40 bg-[var(--panel)]/15 px-3 py-1 flex flex-wrap items-center justify-between gap-2 text-[11px]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {(onUpdateTags || (item.tags && item.tags.length > 0)) && (
              <>
                <Tag size={11} className="text-[var(--fg-dim)] shrink-0" />
                {(item.tags || []).map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[10.5px] text-[var(--fg)]"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleTagFilter(tag)}
                      className="hover:text-[var(--accent)] cursor-pointer"
                    >
                      <bdi dir="auto">#{normalizeHistoryTag(tag) || tag}</bdi>
                    </button>
                    {onUpdateTags && (
                      <button
                        type="button"
                        onClick={() => onRemoveTag(item, tag)}
                        aria-label={t('history.removeTagAria', { tag })}
                        className="text-[var(--fg-dim)] hover:text-red-400 cursor-pointer"
                      >
                        <X size={9} />
                      </button>
                    )}
                  </span>
                ))}
                {onUpdateTags &&
                  (addingTagForId === item.id ? (
                    <input
                      type="text"
                      data-testid={`history-tag-input-${item.id}`}
                      autoFocus
                      value={tagDraft}
                      onChange={(e) => onChangeTagDraft(e.target.value)}
                      onBlur={() => onCommitTag(item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          onCommitTag(item);
                        } else if (e.key === 'Escape') {
                          onCancelAddTag();
                        }
                      }}
                      placeholder={t('history.tagPlaceholder')}
                      className="px-1.5 py-0.5 text-[10.5px] w-24 rounded bg-[var(--control-bg)] border border-[var(--accent)] outline-none text-[var(--fg)]"
                    />
                  ) : (
                    <button
                      type="button"
                      data-testid={`history-add-tag-btn-${item.id}`}
                      onClick={() => onStartAddTag(item.id)}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10.5px] text-[var(--fg-dim)] hover:text-[var(--accent)] hover:bg-[var(--control-bg)] transition-colors cursor-pointer"
                    >
                      <Plus size={10} />
                      <span>{t('history.addTag')}</span>
                    </button>
                  ))}
              </>
            )}
          </div>

          {isLong && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand(item.id);
              }}
              className="text-[11px] text-[var(--accent)] hover:underline flex items-center gap-1 font-medium transition-colors ms-auto shrink-0 cursor-pointer"
            >
              {isExpanded ? (
                <>
                  <ChevronUp size={12} />
                  <span>{t('history.showLess')}</span>
                </>
              ) : (
                <>
                  <ChevronDown size={12} />
                  <span>
                    {t('history.showMore')} ({Math.max(srcStats.words, trStats?.words || 0)} {formatWordsLabel(Math.max(srcStats.words, trStats?.words || 0))})
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
});
