import React, { useState, useMemo, useRef } from 'react';
import {
  BookOpen,
  Plus,
  Trash2,
  Download,
  Upload,
  Sparkles,
  Check,
  Search,
  FileUp,
  AlertCircle,
} from 'lucide-react';
import type { GlossaryEntry } from '../../../types';
import { useTranslation } from '../../../i18n';
import { SettingRow, SettingSection } from '../../../shared-ui';
import {
  applyGlossaryPostProcess,
  formatGlossaryAsCsv,
  formatGlossaryAsJson,
  formatGlossaryAsTsv,
  mergeGlossaryImport,
  parseGlossaryAutoImport,
  previewGlossaryImport,
  type GlossaryMergeMode,
} from '../../../utils/glossary';
import { downloadTextFile } from '../../../utils/download';

export interface GlossaryManagerSectionProps {
  enabled: boolean;
  entries: GlossaryEntry[];
  sourceLanguage: string;
  targetLanguage: string;
  onToggleEnabled: (enabled: boolean) => void;
  onChangeEntries: (entries: GlossaryEntry[]) => void;
}

export const GlossaryManagerSection: React.FC<GlossaryManagerSectionProps> = ({
  enabled,
  entries,
  sourceLanguage,
  targetLanguage,
  onToggleEnabled,
  onChangeEntries,
}) => {
  const { t } = useTranslation();

  const [newSource, setNewSource] = useState('');
  const [newTarget, setNewTarget] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newCaseSensitive, setNewCaseSensitive] = useState(false);
  const [newIsRegex, setNewIsRegex] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const [showImportBox, setShowImportBox] = useState(false);
  const [importText, setImportText] = useState('');
  const [mergeMode, setMergeMode] = useState<GlossaryMergeMode>('overwrite');
  const [testSample, setTestSample] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredEntries = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.source.toLowerCase().includes(q) ||
        e.target.toLowerCase().includes(q) ||
        (e.notes || '').toLowerCase().includes(q)
    );
  }, [entries, filterQuery]);

  const previewResult = useMemo(() => {
    if (!testSample.trim()) return null;
    return applyGlossaryPostProcess(testSample, entries, {
      sourceLang: sourceLanguage,
      targetLang: targetLanguage,
    });
  }, [testSample, entries, sourceLanguage, targetLanguage]);

  const parsedImport = useMemo(() => {
    if (!importText.trim()) return null;
    return parseGlossaryAutoImport(importText);
  }, [importText]);

  const importPreview = useMemo(() => {
    if (!parsedImport || parsedImport.error || parsedImport.entries.length === 0) return null;
    return previewGlossaryImport(entries, parsedImport.entries);
  }, [parsedImport, entries]);

  const handleAdd = () => {
    const source = newSource.trim();
    const target = newTarget.trim();
    if (!source || !target) return;

    const entry: GlossaryEntry = {
      id: `gloss-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      source,
      target,
      case_sensitive: newCaseSensitive,
      is_regex: newIsRegex,
      enabled: true,
      notes: newNotes.trim() || undefined,
    };
    onChangeEntries([entry, ...entries]);
    setNewSource('');
    setNewTarget('');
    setNewNotes('');
    setNewCaseSensitive(false);
    setNewIsRegex(false);
    if (!enabled) {
      onToggleEnabled(true);
    }
  };

  const handleToggleItem = (id: string) => {
    onChangeEntries(
      entries.map((e) => (e.id === id ? { ...e, enabled: !e.enabled } : e))
    );
  };

  const handleDeleteItem = (id: string) => {
    onChangeEntries(entries.filter((e) => e.id !== id));
  };

  const handleBulkImport = () => {
    if (!importPreview || importPreview.entries.length === 0) return;
    const merged = mergeGlossaryImport(entries, importPreview.entries, mergeMode);
    onChangeEntries(merged);
    setImportText('');
    setShowImportBox(false);
    if (!enabled) {
      onToggleEnabled(true);
    }
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
        setShowImportBox(true);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleExportTsv = () => {
    if (entries.length === 0) return;
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      formatGlossaryAsTsv(entries),
      `visiglot-glossary-${dateStr}.tsv`,
      'text/tab-separated-values;charset=utf-8'
    );
  };

  const handleExportCsv = () => {
    if (entries.length === 0) return;
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      formatGlossaryAsCsv(entries),
      `visiglot-glossary-${dateStr}.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const handleExportJson = () => {
    if (entries.length === 0) return;
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      formatGlossaryAsJson(entries),
      `visiglot-glossary-${dateStr}.json`,
      'application/json;charset=utf-8'
    );
  };

  return (
    <SettingSection
      title={t('settings.glossaryTitle')}
      description={t('settings.glossaryDesc')}
    >
      <SettingRow
        label={t('settings.glossaryEnableLabel')}
        description={t('settings.glossaryEnableDesc')}
        badge={
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] font-medium border border-[var(--accent)]/30">
            {t('settings.glossaryCountBadge', { count: entries.filter((e) => e.enabled).length })}
          </span>
        }
        control={
          <label className="switch">
            <input
              type="checkbox"
              data-testid="glossary-enabled-toggle"
              className="switch-input"
              checked={enabled}
              onChange={(e) => onToggleEnabled(e.target.checked)}
            />
            <span className="switch-track" />
          </label>
        }
      />

      <div className="px-4 py-3 space-y-3 border-t border-[var(--border)]">
        {/* Add new glossary entry form */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
          <div className="md:col-span-4 space-y-1 min-w-0">
            <label className="text-[11px] font-medium text-[var(--fg-dim)] block truncate">
              {t('settings.glossarySourceLabel')}
            </label>
            <input
              type="text"
              data-testid="glossary-source-input"
              value={newSource}
              onChange={(e) => setNewSource(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
              placeholder={t('settings.glossarySourcePlaceholder')}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)]"
            />
          </div>
          <div className="md:col-span-4 space-y-1 min-w-0">
            <label className="text-[11px] font-medium text-[var(--fg-dim)] block truncate">
              {t('settings.glossaryTargetLabel')}
            </label>
            <input
              type="text"
              data-testid="glossary-target-input"
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
              placeholder={t('settings.glossaryTargetPlaceholder')}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)]"
            />
          </div>
          <div className="md:col-span-2 space-y-1 min-w-0">
            <label className="text-[11px] font-medium text-[var(--fg-dim)] block truncate">
              {t('settings.glossaryNotesLabel')}
            </label>
            <input
              type="text"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder={t('settings.glossaryNotesPlaceholder')}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)]"
            />
          </div>
          <div className="md:col-span-2 min-w-0">
            <button
              type="button"
              data-testid="glossary-add-btn"
              onClick={handleAdd}
              disabled={!newSource.trim() || !newTarget.trim()}
              className="btn-primary w-full justify-center !py-1.5 !px-3 text-xs whitespace-nowrap"
            >
              <Plus size={13} className="shrink-0" />
              <span>{t('settings.glossaryAddBtn')}</span>
            </button>
          </div>
        </div>

        {/* Entry options + toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-4">
            <label className="inline-flex items-center gap-1.5 text-[var(--fg-dim)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={newCaseSensitive}
                onChange={(e) => setNewCaseSensitive(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>{t('settings.glossaryCaseSensitive')}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-[var(--fg-dim)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={newIsRegex}
                onChange={(e) => setNewIsRegex(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>{t('settings.glossaryRegexMode')}</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.csv,.tsv,.txt"
              data-testid="glossary-import-file-input"
              onChange={handleImportFileChange}
              className="hidden"
            />
            <button
              type="button"
              data-testid="glossary-import-toggle-btn"
              onClick={() => setShowImportBox((prev) => !prev)}
              className="btn-secondary !py-1 !px-2 text-[11px] flex items-center gap-1"
            >
              <Upload size={11} />
              <span>{t('settings.glossaryImportTsvBtn')}</span>
            </button>
            <button
              type="button"
              data-testid="glossary-export-json-btn"
              onClick={handleExportJson}
              disabled={entries.length === 0}
              className="btn-secondary !py-1 !px-2 text-[11px] flex items-center gap-1 disabled:opacity-40"
            >
              <Download size={11} />
              <span>{t('settings.glossaryExportJsonBtn')}</span>
            </button>
            <button
              type="button"
              data-testid="glossary-export-csv-btn"
              onClick={handleExportCsv}
              disabled={entries.length === 0}
              className="btn-secondary !py-1 !px-2 text-[11px] flex items-center gap-1 disabled:opacity-40"
            >
              <Download size={11} />
              <span>{t('settings.glossaryExportCsvBtn')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportTsv}
              disabled={entries.length === 0}
              className="btn-secondary !py-1 !px-2 text-[11px] flex items-center gap-1 disabled:opacity-40"
            >
              <Download size={11} />
              <span>{t('settings.glossaryExportTsvBtn')}</span>
            </button>
          </div>
        </div>

        {/* Bulk import box (JSON / CSV / TSV / Text with live duplicate preview) */}
        {showImportBox && (
          <div className="p-2.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-[var(--fg-dim)]">
                {t('settings.glossaryImportFormatsHint')}
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-secondary !py-0.5 !px-2 text-[11px] inline-flex items-center gap-1"
              >
                <FileUp size={11} />
                <span>{t('settings.glossaryImportFileBtn')}</span>
              </button>
            </div>
            <textarea
              rows={4}
              data-testid="glossary-import-textarea"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'Soul Core => Spirit Core\nsource,target,notes\n"Starfall Blade","Astral Sword","Weapon"'}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs font-mono text-[var(--fg)] placeholder:text-[var(--fg-dim)]"
            />
            {parsedImport?.error && (
              <div className="flex items-center gap-1.5 text-[11px] text-rose-400">
                <AlertCircle size={12} className="shrink-0" />
                <span>{t('settings.glossaryImportInvalidJson')}</span>
              </div>
            )}
            {importPreview && (
              <div
                data-testid="glossary-import-preview"
                className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[var(--bg)] border border-[var(--border)] text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono uppercase text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30">
                    {parsedImport?.format}
                  </span>
                  <span className="text-[var(--fg)]">
                    {t('settings.glossaryImportPreviewSummary', {
                      newCount: importPreview.newCount,
                      updatedCount: importPreview.updatedCount,
                      identicalCount: importPreview.identicalCount,
                    })}
                  </span>
                </div>
                <label className="inline-flex items-center gap-1.5 text-[var(--fg-dim)]">
                  <span>{t('settings.glossaryImportMergeLabel')}</span>
                  <select
                    data-testid="glossary-import-merge-mode"
                    value={mergeMode}
                    onChange={(e) => setMergeMode(e.target.value as GlossaryMergeMode)}
                    className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[11px] text-[var(--fg)] outline-none"
                  >
                    <option value="overwrite">{t('settings.glossaryMergeOverwrite')}</option>
                    <option value="skip">{t('settings.glossaryMergeSkip')}</option>
                  </select>
                </label>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportBox(false)}
                className="btn-secondary !py-1 !px-2.5 text-xs"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                data-testid="glossary-import-confirm-btn"
                onClick={handleBulkImport}
                disabled={!importPreview || importPreview.entries.length === 0}
                className="btn-primary !py-1 !px-2.5 text-xs disabled:opacity-40"
              >
                <Check size={12} />
                <span>{t('settings.glossaryImportConfirm')}</span>
              </button>
            </div>
          </div>
        )}

        {/* Filter + entries list */}
        {entries.length > 0 ? (
          <div className="space-y-2">
            {entries.length >= 4 && (
              <div className="relative">
                <Search
                  size={12}
                  className="absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none"
                />
                <input
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder={t('settings.glossaryFilterPlaceholder')}
                  className="w-full ps-7 pe-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)]"
                />
              </div>
            )}

            <div
              data-testid="glossary-entries-list"
              className="max-h-56 overflow-y-auto divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--bg)]/50"
            >
              {filteredEntries.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex items-center justify-between gap-2 px-3 py-2 text-xs ${
                    entry.enabled ? '' : 'opacity-50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={entry.enabled}
                      onChange={() => handleToggleItem(entry.id)}
                      aria-label={entry.source}
                      className="accent-[var(--accent)] shrink-0"
                    />
                    <span className="font-mono text-[var(--fg-heading)] truncate">{entry.source}</span>
                    <span className="text-[var(--fg-dim)] shrink-0">→</span>
                    <span className="font-mono text-[var(--accent)] truncate">{entry.target}</span>
                    {entry.case_sensitive && (
                      <span className="text-[9.5px] px-1 py-0.2 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)]">
                        Aa
                      </span>
                    )}
                    {entry.is_regex && (
                      <span className="text-[9.5px] px-1 py-0.2 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)]">
                        .*
                      </span>
                    )}
                    {entry.notes && (
                      <span className="text-[10.5px] text-[var(--fg-dim)] truncate hidden sm:inline">
                        ({entry.notes})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteItem(entry.id)}
                    aria-label={t('settings.glossaryDeleteAria', { term: entry.source })}
                    className="p-1 rounded text-[var(--fg-dim)] hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-[var(--fg-dim)] py-2 px-3 rounded-lg bg-[var(--control-bg)]/40 border border-dashed border-[var(--border)]">
            <BookOpen size={14} className="shrink-0 text-[var(--accent)]" />
            <span>{t('settings.glossaryEmptyHint')}</span>
          </div>
        )}

        {/* Live test preview */}
        {entries.length > 0 && (
          <div className="pt-2 border-t border-[var(--border)]/60 space-y-1.5">
            <label className="text-[11px] font-medium text-[var(--fg-dim)] flex items-center gap-1.5">
              <Sparkles size={11} className="text-[var(--accent)]" />
              <span>{t('settings.glossaryPreviewLabel')}</span>
            </label>
            <input
              type="text"
              value={testSample}
              onChange={(e) => setTestSample(e.target.value)}
              placeholder={t('settings.glossaryPreviewPlaceholder')}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)]"
            />
            {previewResult && (
              <div className="text-xs px-2.5 py-1.5 rounded bg-[var(--control-bg)] border border-[var(--border)] flex items-center justify-between gap-2">
                <span className="font-mono text-[var(--fg-heading)] break-words">
                  {previewResult.text}
                </span>
                <span className="text-[10px] shrink-0 px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                  {t('settings.glossaryMatchedCount', { count: previewResult.appliedCount })}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </SettingSection>
  );
};
