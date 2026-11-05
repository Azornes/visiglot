import { useState } from 'react';
import { History, Trash2, Copy, Check, Search, Calendar, ArrowUpRight } from 'lucide-react';
import type { HistoryItem } from '../../types';
import { useTranslation } from '../../i18n';

interface HistoryViewProps {
  history: HistoryItem[];
  onClearHistory: () => void;
  onSelectForOcr?: (text: string) => void;
}

export const HistoryView = ({
  history,
  onClearHistory,
  onSelectForOcr,
}: HistoryViewProps) => {
  const { t } = useTranslation();
  const [searchTerm, setSearchTerm] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = history.filter(
    (item) =>
      item.source_text.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (item.translated_text &&
        item.translated_text.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const copyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="flex flex-col h-full p-6 gap-4 overflow-hidden">
      {/* Top Banner & Search (Agent Monitor Style) */}
      <div className="settings-card">
        <div className="settings-card-header">
          <div className="settings-card-title">
            <History size={18} color="var(--accent)" />
            <h3>{t('history.title')}</h3>
            <span className="pill calm">{history.length}</span>
          </div>

          <div className="flex items-center gap-3">
            {/* Search Box from Agent Monitor */}
            <div className="search-box">
              <Search size={14} color="var(--fg-dim)" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t('history.searchPlaceholder')}
              />
            </div>

            <button
              type="button"
              onClick={onClearHistory}
              disabled={history.length === 0}
              className="btn-secondary"
              style={{ padding: '6px 12px', fontSize: '12px' }}
              title={t('history.clearAll')}
            >
              <Trash2 size={13} />
              <span>{t('common.clear')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* History Cards List */}
      <div className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded-xl p-4 overflow-y-auto space-y-3">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-[var(--fg-dim)] text-xs gap-2">
            <History size={32} opacity={0.35} color="var(--accent)" />
            <span>{t('history.empty')}</span>
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className="settings-card"
            >
              <div className="settings-card-header" style={{ padding: '9px 14px' }}>
                <span className="flex items-center gap-1.5 font-medium text-[var(--fg-heading)] text-xs">
                  <Calendar size={13} color="var(--accent)" />
                  {item.timestamp}
                </span>

                <span className="settings-badge active">
                  {item.provider}
                </span>
              </div>

              {/* Source & Translated Panels */}
              <div className="settings-card-body" style={{ padding: '12px 14px' }}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="bg-[var(--control-bg)] p-3 rounded-lg border border-[var(--border)] flex flex-col justify-between">
                    <div className="text-[var(--fg-dim)] text-[10.5px] uppercase font-semibold mb-1">
                      {t('ocr.recognizedText')}
                    </div>
                    <div className="text-[var(--fg)] font-mono text-xs whitespace-pre-wrap select-text mb-2">
                      {item.source_text}
                    </div>
                    <div className="flex justify-end gap-1.5 pt-1 border-t border-[var(--border)]">
                      {onSelectForOcr && (
                        <button
                          type="button"
                          onClick={() => onSelectForOcr(item.source_text)}
                          className="icon-btn"
                          style={{ width: '26px', height: '26px' }}
                          title="Użyj tekstu w OCR"
                        >
                          <ArrowUpRight size={12} color="var(--accent)" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => copyText(`${item.id}-src`, item.source_text)}
                        className="icon-btn"
                        style={{ width: '26px', height: '26px' }}
                        title={t('ocr.copyOriginal')}
                      >
                        {copiedId === `${item.id}-src` ? (
                          <Check size={12} color="var(--c-new)" />
                        ) : (
                          <Copy size={12} />
                        )}
                      </button>
                    </div>
                  </div>

                  {item.translated_text && (
                    <div className="bg-[var(--control-bg)] p-3 rounded-lg border border-[var(--border)] flex flex-col justify-between">
                      <div className="text-[var(--accent)] text-[10.5px] uppercase font-semibold mb-1">
                        {t('ocr.translatedText')}
                      </div>
                      <div className="text-[var(--fg)] font-mono text-xs whitespace-pre-wrap select-text mb-2">
                        {item.translated_text}
                      </div>
                      <div className="flex justify-end pt-1 border-t border-[var(--border)]">
                        <button
                          type="button"
                          onClick={() => copyText(`${item.id}-trans`, item.translated_text!)}
                          className="icon-btn"
                          style={{ width: '26px', height: '26px' }}
                          title={t('ocr.copyTranslation')}
                        >
                          {copiedId === `${item.id}-trans` ? (
                            <Check size={12} color="var(--c-new)" />
                          ) : (
                            <Copy size={12} />
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
