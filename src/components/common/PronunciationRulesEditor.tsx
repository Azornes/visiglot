import React, { useRef, useState } from 'react';
import { BookA, Download, Plus, Trash2, Upload } from 'lucide-react';
import { downloadTextFile } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import {
  exportPronunciationRulesJson,
  exportPronunciationRulesPls,
  mergePronunciationRules,
  parsePronunciationRulesImport,
} from '../../utils/pronunciationLexicon';
import type { PronunciationRule } from '../../types';

export interface PronunciationRulesEditorProps {
  rules: PronunciationRule[];
  onChange: (next: PronunciationRule[]) => void;
  title?: string;
  language?: string;
  testIdPrefix?: string;
  maxHeightClass?: string;
}

export const PronunciationRulesEditor: React.FC<PronunciationRulesEditorProps> = ({
  rules,
  onChange,
  title,
  language = 'pl-PL',
  testIdPrefix = 'pronunciation',
  maxHeightClass = 'max-h-[160px]',
}) => {
  const { t } = useTranslation();
  const [newTerm, setNewTerm] = useState('');
  const [newSpoken, setNewSpoken] = useState('');
  const [newIsRegex, setNewIsRegex] = useState(false);
  const [newCaseSensitive, setNewCaseSensitive] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAddRule = () => {
    const term = newTerm.trim();
    if (!term) return;
    if (newIsRegex) {
      try {
        new RegExp(term, newCaseSensitive ? 'g' : 'gi');
      } catch (err) {
        setStatusIsError(true);
        setStatusMsg(
          t('audiobooks.pronunciationInvalidRegex', {
            error: err instanceof Error ? err.message : String(err),
            defaultValue: 'Invalid regular expression: {{error}}',
          })
        );
        return;
      }
    }
    const nextRule: PronunciationRule = {
      id: `pr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      term,
      spoken: newSpoken,
      is_regex: newIsRegex,
      case_sensitive: newCaseSensitive,
      enabled: true,
    };
    onChange([...rules, nextRule]);
    setNewTerm('');
    setNewSpoken('');
    setStatusMsg(null);
    setStatusIsError(false);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parsePronunciationRulesImport(text);
      if (parsed.length === 0) {
        setStatusIsError(true);
        setStatusMsg(
          t('audiobooks.pronunciationImportEmpty', {
            defaultValue: 'No valid rules found in selected file.',
          })
        );
        return;
      }
      const merged = mergePronunciationRules(rules, parsed);
      const added = merged.length - rules.length;
      onChange(merged);
      setStatusIsError(false);
      setStatusMsg(
        t('audiobooks.pronunciationImportDone', {
          count: added,
          defaultValue: 'Imported {{count}} new rule(s).',
        })
      );
    } catch {
      setStatusIsError(true);
      setStatusMsg(
        t('audiobooks.pronunciationImportEmpty', {
          defaultValue: 'No valid rules found in selected file.',
        })
      );
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[var(--fg-heading)] flex items-center gap-1.5">
          <BookA size={12} className="text-[var(--accent)]" />
          <span>
            {title ??
              t('audiobooks.pronunciationTitle', {
                defaultValue: 'Pronunciation dictionary (project lexicon)',
              })}
          </span>
          <span className="text-[10.5px] font-normal text-[var(--fg-dim)] tabular-nums">
            ({rules.length})
          </span>
        </span>
        <div className="flex items-center gap-1">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.pls,.xml"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
          <button
            type="button"
            data-testid={`${testIdPrefix}-import-btn`}
            onClick={() => fileInputRef.current?.click()}
            className="h-6 px-2 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[10px] flex items-center gap-1 cursor-pointer"
          >
            <Upload size={10} />
            <span>{t('audiobooks.pronunciationImportBtn', { defaultValue: 'Import' })}</span>
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-export-json-btn`}
            disabled={rules.length === 0}
            onClick={() =>
              downloadTextFile(
                exportPronunciationRulesJson(rules),
                'pronunciation-lexicon.json',
                'application/json;charset=utf-8'
              )
            }
            className="h-6 px-2 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[10px] flex items-center gap-1 disabled:opacity-40 cursor-pointer"
          >
            <Download size={10} />
            <span>JSON</span>
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-export-pls-btn`}
            disabled={rules.length === 0}
            onClick={() =>
              downloadTextFile(
                exportPronunciationRulesPls(rules, language),
                'pronunciation-lexicon.pls',
                'application/pls+xml;charset=utf-8'
              )
            }
            className="h-6 px-2 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[10px] flex items-center gap-1 disabled:opacity-40 cursor-pointer"
          >
            <Download size={10} />
            <span>PLS</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <input
          type="text"
          data-testid={`${testIdPrefix}-term-input`}
          value={newTerm}
          onChange={(e) => setNewTerm(e.target.value)}
          placeholder={t('audiobooks.pronunciationTermPlaceholder', {
            defaultValue: 'Term or regex (e.g. C++)',
          })}
          className="flex-1 min-w-[120px] h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)]"
        />
        <input
          type="text"
          data-testid={`${testIdPrefix}-spoken-input`}
          value={newSpoken}
          onChange={(e) => setNewSpoken(e.target.value)}
          placeholder={t('audiobooks.pronunciationSpokenPlaceholder', {
            defaultValue: 'Spoken form (e.g. C plus plus)',
          })}
          className="flex-1 min-w-[130px] h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)]"
        />
        <label className="inline-flex items-center gap-1 text-[10.5px] text-[var(--fg-dim)] cursor-pointer">
          <input
            type="checkbox"
            checked={newIsRegex}
            onChange={(e) => setNewIsRegex(e.target.checked)}
          />
          <span>{t('audiobooks.pronunciationRegex', { defaultValue: 'Regex' })}</span>
        </label>
        <label className="inline-flex items-center gap-1 text-[10.5px] text-[var(--fg-dim)] cursor-pointer">
          <input
            type="checkbox"
            checked={newCaseSensitive}
            onChange={(e) => setNewCaseSensitive(e.target.checked)}
          />
          <span>{t('audiobooks.pronunciationCase', { defaultValue: 'Case' })}</span>
        </label>
        <button
          type="button"
          data-testid={`${testIdPrefix}-add-btn`}
          disabled={!newTerm.trim()}
          onClick={handleAddRule}
          className="h-7 px-2.5 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] font-medium flex items-center gap-1 disabled:opacity-45 cursor-pointer"
        >
          <Plus size={11} />
          <span>{t('audiobooks.addRule', { defaultValue: 'Add' })}</span>
        </button>
      </div>

      {statusMsg && (
        <div
          role={statusIsError ? 'alert' : 'status'}
          className={`text-[10.5px] ${
            statusIsError ? 'text-[var(--c-errored)]' : 'text-[var(--c-working)]'
          }`}
        >
          {statusMsg}
        </div>
      )}

      {rules.length > 0 && (
        <div className={`${maxHeightClass} overflow-y-auto flex flex-col gap-1`}>
          {rules.map((rule) => (
            <div
              key={rule.id}
              className="flex items-center gap-2 rounded border border-[var(--border)] bg-[var(--control-bg)]/40 px-2 py-1 text-[11px]"
            >
              <input
                type="checkbox"
                checked={rule.enabled !== false}
                onChange={(e) =>
                  onChange(
                    rules.map((r) =>
                      r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                    )
                  )
                }
              />
              <span className="font-mono text-[var(--fg)] truncate">{rule.term}</span>
              <span className="text-[var(--fg-dim)]">→</span>
              <span className="text-[var(--accent)] truncate flex-1">{rule.spoken}</span>
              {rule.is_regex && (
                <span className="text-[9.5px] uppercase px-1 rounded border border-[var(--border)] text-[var(--fg-dim)]">
                  re
                </span>
              )}
              {rule.case_sensitive && (
                <span className="text-[9.5px] uppercase px-1 rounded border border-[var(--border)] text-[var(--fg-dim)]">
                  Aa
                </span>
              )}
              <button
                type="button"
                onClick={() => onChange(rules.filter((r) => r.id !== rule.id))}
                className="text-[var(--fg-dim)] hover:text-[var(--c-errored)] cursor-pointer"
                aria-label={t('audiobooks.deleteRule', { defaultValue: 'Delete rule' })}
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
