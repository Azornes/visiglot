import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Database,
  Download,
  Edit3,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useTranslation } from '../../../i18n';
import { SettingRow, SettingSection, soundEffects } from '../../../shared-ui';
import {
  loadTranslationMemoryEnabled,
  saveTranslationMemoryEnabled,
  translationMemory,
  type TranslationMemoryEntry,
} from '../../../utils/translationMemory';
import {
  parseTmxToTranslationMemory,
  serializeTranslationMemoryToTmx,
} from '../../../utils/tmxFormat';
import { downloadTextFile } from '../../../utils/download';

export const TranslationMemoryManagerSection: React.FC = () => {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState<boolean>(() => loadTranslationMemoryEnabled());
  const [entries, setEntries] = useState<TranslationMemoryEntry[]>(() =>
    translationMemory.exportEntries()
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(30);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refresh = () => {
    setEntries(translationMemory.exportEntries());
  };

  const stats = useMemo(() => {
    const totalHits = entries.reduce((acc, item) => acc + (item.hits || 0), 0);
    return { count: entries.length, totalHits };
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.sourceText.toLowerCase().includes(q) ||
        e.translatedText.toLowerCase().includes(q) ||
        e.provider.toLowerCase().includes(q) ||
        `${e.sourceLang}->${e.targetLang}`.toLowerCase().includes(q)
    );
  }, [entries, searchQuery]);

  const handleToggleEnabled = (next: boolean) => {
    setEnabled(next);
    saveTranslationMemoryEnabled(next);
  };

  const handleStartEdit = (entry: TranslationMemoryEntry) => {
    setEditingKey(entry.key);
    setEditDraft(entry.translatedText);
  };

  const handleSaveEdit = (key: string) => {
    if (!editDraft.trim()) return;
    if (translationMemory.updateEntryTranslation(key, editDraft)) {
      refresh();
      soundEffects.playSuccessChime();
    }
    setEditingKey(null);
    setEditDraft('');
  };

  const handleDelete = (key: string) => {
    if (translationMemory.deleteEntry(key)) {
      refresh();
    }
  };

  const handleClearAll = () => {
    translationMemory.clear();
    refresh();
    setConfirmClear(false);
    setFeedback({ type: 'success', text: t('settings.tmClearedSuccess') });
  };

  const handleExportTmx = () => {
    const tmx = serializeTranslationMemoryToTmx(entries);
    const dateTag = new Date().toISOString().slice(0, 10);
    downloadTextFile(tmx, `visiglot-tm-${dateTag}.tmx`, 'application/xml');
    soundEffects.playSuccessChime();
    setFeedback({
      type: 'success',
      text: t('settings.tmExportedTmx', { count: entries.length }),
    });
  };

  const handleExportJson = () => {
    const json = JSON.stringify(entries, null, 2);
    const dateTag = new Date().toISOString().slice(0, 10);
    downloadTextFile(json, `visiglot-tm-${dateTag}.json`, 'application/json');
    soundEffects.playSuccessChime();
    setFeedback({
      type: 'success',
      text: t('settings.tmExportedJson', { count: entries.length }),
    });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const lowerName = file.name.toLowerCase();
      let imported: TranslationMemoryEntry[] = [];
      if (lowerName.endsWith('.tmx') || lowerName.endsWith('.xml') || text.trimStart().startsWith('<')) {
        imported = parseTmxToTranslationMemory(text);
      } else {
        const parsed = JSON.parse(text);
        imported = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.translationMemory)
            ? parsed.translationMemory
            : [];
      }
      const added = translationMemory.importEntries(imported);
      refresh();
      soundEffects.playSuccessChime();
      setFeedback({
        type: 'success',
        text: t('settings.tmImportedSuccess', { count: added }),
      });
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({
        type: 'error',
        text: t('settings.tmImportError', { error: String(err) }),
      });
    }
  };

  return (
    <div data-testid="tm-manager-section">
      <SettingSection title={t('settings.tmSectionTitle')}>
        <SettingRow
          label={t('settings.tmEnableLabel')}
          description={t('settings.tmEnableDesc')}
          badge={
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] font-medium border border-[var(--accent)]/30">
              {t('settings.tmStatsBadge', {
                entries: stats.count,
                hits: stats.totalHits,
              })}
            </span>
          }
          control={
            <label className="switch">
              <input
                type="checkbox"
                data-testid="tm-enabled-toggle"
                className="switch-input"
                checked={enabled}
                onChange={(e) => handleToggleEnabled(e.target.checked)}
              />
              <span className="switch-track" />
            </label>
          }
        />

        <div className="px-4 py-3 border-t border-[var(--border)]/35 space-y-3 bg-[var(--control-bg)]/20">
          <div className="flex flex-wrap items-center gap-2 justify-between">
            <div className="relative flex-1 min-w-[180px] max-w-sm">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none"
              />
              <input
                type="text"
                data-testid="tm-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('settings.tmSearchPlaceholder')}
                className="w-full pl-8 pr-7 py-1.5 text-xs rounded-md bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
                  aria-label={t('common.clear')}
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                data-testid="tm-import-btn"
                onClick={() => fileInputRef.current?.click()}
                className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Upload size={12} />
                <span>{t('settings.tmImportBtn')}</span>
              </button>
              <button
                type="button"
                data-testid="tm-export-tmx-btn"
                onClick={handleExportTmx}
                disabled={entries.length === 0}
                className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download size={12} />
                <span>{t('settings.tmExportTmxBtn')}</span>
              </button>
              <button
                type="button"
                data-testid="tm-export-json-btn"
                onClick={handleExportJson}
                disabled={entries.length === 0}
                className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download size={12} />
                <span>JSON</span>
              </button>
              {entries.length > 0 && !confirmClear && (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-rose-500/35 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Trash2 size={12} />
                  <span>{t('settings.tmClearAllBtn')}</span>
                </button>
              )}
              {confirmClear && (
                <div className="flex items-center gap-1 bg-rose-500/10 border border-rose-500/40 rounded-md px-2 py-1">
                  <span className="text-[11px] text-rose-300">{t('settings.tmClearConfirmPrompt')}</span>
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="px-2 py-0.5 text-[11px] rounded bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
                  >
                    {t('common.confirm')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-1.5 py-0.5 text-[11px] rounded bg-[var(--control-bg)] text-[var(--fg-dim)] cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              )}
              <input
                ref={fileInputRef}
                data-testid="tm-import-input"
                type="file"
                accept=".tmx,.xml,.json,application/xml,application/json"
                className="hidden"
                onChange={handleImportFile}
              />
            </div>
          </div>

          {feedback && (
            <div
              className={`px-3 py-2 rounded-md text-xs flex items-center justify-between gap-2 border ${
                feedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X size={12} />
              </button>
            </div>
          )}

          {filteredEntries.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--fg-dim)] flex flex-col items-center gap-1.5 border border-dashed border-[var(--border)] rounded-lg bg-[var(--panel)]/40">
              <Database size={18} className="opacity-50" />
              <span>
                {entries.length === 0 ? t('settings.tmEmptyState') : t('settings.tmNoSearchMatches')}
              </span>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {filteredEntries.slice(0, visibleLimit).map((entry) => {
                const isEditing = editingKey === entry.key;
                return (
                  <div
                    key={entry.key}
                    className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--panel)]/80 flex flex-col gap-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--fg-dim)]">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono uppercase">
                          {entry.sourceLang} → {entry.targetLang}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                          {entry.provider}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--accent)]/10 text-[var(--accent)] font-medium">
                          {t('settings.tmHitsCount', { count: entry.hits })}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(entry.key)}
                              className="p-1 rounded bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 cursor-pointer"
                              title={t('common.save')}
                            >
                              <Check size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingKey(null);
                                setEditDraft('');
                              }}
                              className="p-1 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
                              title={t('common.cancel')}
                            >
                              <X size={12} />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStartEdit(entry)}
                              className="p-1 rounded hover:bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
                              title={t('common.edit')}
                            >
                              <Edit3 size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(entry.key)}
                              className="p-1 rounded hover:bg-rose-500/15 text-[var(--fg-dim)] hover:text-rose-400 cursor-pointer"
                              title={t('common.delete')}
                            >
                              <Trash2 size={12} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 items-start">
                      <div className="text-[11px] text-[var(--fg-dim)] break-words">
                        {entry.sourceText}
                      </div>
                      {isEditing ? (
                        <input
                          type="text"
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEdit(entry.key);
                            if (e.key === 'Escape') {
                              setEditingKey(null);
                              setEditDraft('');
                            }
                          }}
                          className="w-full px-2 py-1 text-xs rounded bg-[var(--control-bg)] border border-[var(--accent)] text-[var(--fg)] focus:outline-none"
                          autoFocus
                        />
                      ) : (
                        <div className="text-[11px] text-[var(--fg)] font-medium break-words">
                          {entry.translatedText}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {filteredEntries.length > visibleLimit && (
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 50)}
                  className="w-full py-1.5 text-xs rounded-md border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer transition-colors"
                >
                  {t('settings.tmShowMore', {
                    remaining: filteredEntries.length - visibleLimit,
                  })}
                </button>
              )}
            </div>
          )}
        </div>
      </SettingSection>
    </div>
  );
};
