import React, { useState, useMemo } from 'react';
import {
  ShieldAlert,
  CheckCircle2,
  Wrench,
  Filter,
  AlertTriangle,
  AlertCircle,
  X,
  Scissors,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { SubtitleQaIssue, SubtitleQaKind, SubtitleQaSummary } from '../../services/subtitleQa';

export interface SubtitleQaPanelProps {
  summary: SubtitleQaSummary;
  filterOnlyIssues: boolean;
  onToggleFilterOnlyIssues: () => void;
  onJumpToRow: (entryIndex: number) => void;
  onAutoFixAll: () => void;
  onShortenHighCps?: (entryIndex: number) => void;
  shorteningIndex?: number | null;
  onClose: () => void;
}

const QA_KINDS: SubtitleQaKind[] = [
  'batch_artifact',
  'tag_mismatch',
  'timing_overlap',
  'timing_duration',
  'glossary_mismatch',
  'high_cps',
  'long_line',
  'untranslated',
];

export const SubtitleQaPanel: React.FC<SubtitleQaPanelProps> = ({
  summary,
  filterOnlyIssues,
  onToggleFilterOnlyIssues,
  onJumpToRow,
  onAutoFixAll,
  onShortenHighCps,
  shorteningIndex = null,
  onClose,
}) => {
  const { t } = useTranslation();
  const [activeKind, setActiveKind] = useState<SubtitleQaKind | 'all'>('all');

  const visibleIssues = useMemo(() => {
    if (activeKind === 'all') return summary.issues;
    return summary.issues.filter((i) => i.kind === activeKind);
  }, [summary.issues, activeKind]);

  const getKindLabel = (kind: SubtitleQaKind): string => {
    switch (kind) {
      case 'batch_artifact':
        return t('subtitles.qaKindBatch');
      case 'tag_mismatch':
        return t('subtitles.qaKindTags');
      case 'high_cps':
        return t('subtitles.qaKindCps');
      case 'long_line':
        return t('subtitles.qaKindLongLine');
      case 'untranslated':
        return t('subtitles.qaKindUntranslated');
      case 'timing_overlap':
        return t('subtitles.qaKindTimingOverlap');
      case 'timing_duration':
        return t('subtitles.qaKindTimingDuration');
      case 'glossary_mismatch':
        return t('subtitles.qaKindGlossaryMismatch');
    }
  };

  const describeIssue = (issue: SubtitleQaIssue): string => {
    switch (issue.kind) {
      case 'batch_artifact':
        return t('subtitles.qaDescBatch', { prefix: issue.detail || '1.' });
      case 'tag_mismatch':
        return issue.detail
          ? t('subtitles.qaDescTagMissing', { tag: issue.detail })
          : t('subtitles.qaDescTagMismatch');
      case 'high_cps':
        return t('subtitles.qaDescHighCps', {
          cps: issue.metricValue ?? 0,
          limit: issue.limitValue ?? 22,
        });
      case 'long_line':
        return t('subtitles.qaDescLongLine', {
          len: issue.metricValue ?? 0,
          limit: issue.limitValue ?? 42,
        });
      case 'untranslated':
        return t('subtitles.qaDescUntranslated');
      case 'timing_overlap':
        return t('subtitles.qaDescTimingOverlap', { ms: issue.metricValue ?? 0 });
      case 'timing_duration':
        return issue.detail === 'short'
          ? t('subtitles.qaDescDurationShort', {
              ms: issue.metricValue ?? 0,
              limit: issue.limitValue ?? 700,
            })
          : t('subtitles.qaDescDurationLong', {
              ms: issue.metricValue ?? 0,
              limit: issue.limitValue ?? 7000,
            });
      case 'glossary_mismatch':
        return t('subtitles.qaDescGlossaryMismatch', {
          pair: issue.detail || '',
        });
    }
  };

  return (
    <div
      data-testid="subtitles-qa-panel"
      className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg p-2.5 flex flex-col gap-2 shrink-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {summary.issues.length > 0 ? (
            <ShieldAlert size={15} className="text-amber-400 shrink-0" />
          ) : (
            <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
          )}
          <span className="text-xs font-semibold text-[var(--fg-heading)]">
            {t('subtitles.qaPanelTitle')}
          </span>
          <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)]">
            {summary.issues.length === 0
              ? t('subtitles.qaAllClean')
              : t('subtitles.qaSummaryCounts', {
                  errors: summary.errorCount,
                  warnings: summary.warningCount,
                })}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {summary.fixableCount > 0 && (
            <button
              type="button"
              data-testid="subtitles-qa-autofix-btn"
              onClick={onAutoFixAll}
              className="btn-primary !py-1 !px-2.5 text-[11px] flex items-center gap-1"
            >
              <Wrench size={11} />
              <span>{t('subtitles.qaAutoFixBtn', { count: summary.fixableCount })}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="subtitles-qa-filter-only"
            aria-pressed={filterOnlyIssues}
            onClick={onToggleFilterOnlyIssues}
            className={`filter-chip text-[11px] ${filterOnlyIssues ? 'active' : ''}`}
          >
            <Filter size={11} />
            <span>{t('subtitles.qaFilterOnlyIssues')}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="icon-btn icon-btn-sm"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {summary.issues.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveKind('all')}
              className={`px-2 py-0.5 rounded text-[10.5px] border transition cursor-pointer ${
                activeKind === 'all'
                  ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-semibold'
                  : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              {t('subtitles.qaFilterAll', { count: summary.issues.length })}
            </button>
            {QA_KINDS.map((kind) => {
              const count = summary.countsByKind[kind];
              if (count === 0) return null;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setActiveKind(kind)}
                  className={`px-2 py-0.5 rounded text-[10.5px] border transition cursor-pointer ${
                    activeKind === kind
                      ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-semibold'
                      : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  {getKindLabel(kind)} ({count})
                </button>
              );
            })}
          </div>

          <div
            data-testid="subtitles-qa-issues-list"
            className="max-h-36 overflow-y-auto divide-y divide-[var(--border)]/60 rounded border border-[var(--border)] bg-[var(--bg)]/60"
          >
            {visibleIssues.slice(0, 80).map((issue) => (
              <div
                key={issue.id}
                className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] hover:bg-[var(--panel-hover)] transition-colors"
              >
                <button
                  type="button"
                  data-testid={`subtitles-qa-issue-${issue.entryIndex}-${issue.kind}`}
                  onClick={() => onJumpToRow(issue.entryIndex)}
                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  {issue.severity === 'error' ? (
                    <AlertCircle size={12} className="text-rose-400 shrink-0" />
                  ) : (
                    <AlertTriangle size={12} className="text-amber-400 shrink-0" />
                  )}
                  <span className="font-mono font-semibold text-[var(--accent)] shrink-0">
                    #{issue.entryIndex}
                  </span>
                  <span className="text-[var(--fg)] truncate">{describeIssue(issue)}</span>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  {issue.kind === 'high_cps' && onShortenHighCps && (
                    <button
                      type="button"
                      data-testid={`subtitles-qa-shorten-${issue.entryIndex}`}
                      disabled={shorteningIndex === issue.entryIndex}
                      onClick={() => onShortenHighCps(issue.entryIndex)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--accent)]/15 hover:bg-[var(--accent)] hover:text-white border border-[var(--accent)]/40 text-[var(--accent)] text-[10px] font-semibold transition cursor-pointer disabled:opacity-50"
                      title={t('subtitles.qaShortenTooltip')}
                    >
                      <Scissors size={10} />
                      <span>
                        {shorteningIndex === issue.entryIndex
                          ? t('subtitles.qaShorteningBtn')
                          : t('subtitles.qaShortenBtn')}
                      </span>
                    </button>
                  )}
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)] shrink-0">
                    {getKindLabel(issue.kind)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
