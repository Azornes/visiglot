import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckSquare,
  Play,
  RefreshCw,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { EmptyState, Modal } from '../../shared-ui';
import { AudioSpectrogramPreview } from '../common/AudioSpectrogramPreview';
import {
  collectDubbingQualityReviewItems,
  filterAndSortQualityReviewItems,
  type DubbingReviewFilter,
  type DubbingReviewSort,
} from '../../services/dubbingQualityReview';
import type { SubtitleQaIssue } from '../../services/subtitleQa';
import type { SubtitleEntry } from '../../types';

interface DubbingQualityReviewModalProps {
  entries: SubtitleEntry[];
  qaIssuesByRow?: ReadonlyMap<number, SubtitleQaIssue[]>;
  playingRowIndex: number | null;
  onPlayRowAudio: (index: number) => void;
  onStopAudio: () => void;
  onJumpToRow: (index: number) => void;
  onSelectRows: (indices: number[]) => void;
  onRetryIndices: (indices: number[]) => void;
  onClearProblemAudio: (indices: number[]) => void;
  onClose: () => void;
}

export const DubbingQualityReviewModal: React.FC<DubbingQualityReviewModalProps> = ({
  entries,
  qaIssuesByRow,
  playingRowIndex,
  onPlayRowAudio,
  onStopAudio,
  onJumpToRow,
  onSelectRows,
  onRetryIndices,
  onClearProblemAudio,
  onClose,
}) => {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<DubbingReviewFilter>('all');
  const [sort, setSort] = useState<DubbingReviewSort>('severity');
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);

  const allItems = useMemo(
    () => collectDubbingQualityReviewItems(entries, qaIssuesByRow),
    [entries, qaIssuesByRow]
  );

  const visibleItems = useMemo(
    () => filterAndSortQualityReviewItems(allItems, filter, query, sort),
    [allItems, filter, query, sort]
  );

  const clampedCursor = visibleItems.length === 0 ? 0 : Math.min(cursor, visibleItems.length - 1);
  const activeItem = visibleItems[clampedCursor] ?? null;

  const visibleRowIndices = useMemo(
    () => Array.from(new Set(visibleItems.map((i) => i.index))),
    [visibleItems]
  );

  const repairableRowIndices = useMemo(
    () => Array.from(new Set(visibleItems.filter((i) => i.repairable).map((i) => i.index))),
    [visibleItems]
  );

  const errorCount = allItems.filter((i) => i.severity === 'error').length;
  const warningCount = allItems.length - errorCount;

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={t('subtitles.dubbingQualityReviewTitle')}
      icon={<AlertTriangle size={17} className="text-[var(--c-awaiting_permission)]" />}
      maxWidth="880px"
      bodyClassName="text-xs space-y-3"
    >
      {/* Summary & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--panel)] border border-[var(--border)] rounded-lg p-2.5">
        <div className="flex items-center gap-3 font-mono text-[11px]">
          <span className="text-[var(--c-errored)] font-semibold">
            {errorCount} {t('subtitles.qaErrorsLabel')}
          </span>
          <span className="text-[var(--c-awaiting_permission)] font-semibold">
            {warningCount} {t('subtitles.qaWarningsLabel')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={filter}
            aria-label={t('subtitles.dubbingReviewFilterAria')}
            onChange={(e) => {
              setFilter(e.target.value as DubbingReviewFilter);
              setCursor(0);
            }}
            className="form-select text-[11px] bg-[var(--control-bg)] border border-[var(--border)] rounded px-2 py-1"
          >
            <option value="all">{t('subtitles.dubbingReviewFilterAll')}</option>
            <option value="errors">{t('subtitles.dubbingReviewFilterErrors')}</option>
            <option value="warnings">{t('subtitles.dubbingReviewFilterWarnings')}</option>
            <option value="not-ready">{t('subtitles.dubbingReviewFilterNotReady')}</option>
            <option value="subtitle-quality">{t('subtitles.dubbingReviewFilterSubQa')}</option>
          </select>

          <div className="relative">
            <Search size={12} className="absolute start-2 top-2 text-[var(--fg-dim)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setCursor(0);
              }}
              placeholder={t('subtitles.dubbingReviewSearchPlaceholder')}
              className="form-input text-[11px] ps-6 py-1 w-44"
            />
          </div>

          <select
            value={sort}
            aria-label={t('subtitles.dubbingReviewSortAria')}
            onChange={(e) => setSort(e.target.value as DubbingReviewSort)}
            className="form-select text-[11px] bg-[var(--control-bg)] border border-[var(--border)] rounded px-2 py-1"
          >
            <option value="severity">{t('subtitles.dubbingReviewSortSeverity')}</option>
            <option value="row">{t('subtitles.dubbingReviewSortRow')}</option>
            <option value="speaker">{t('subtitles.dubbingReviewSortSpeaker')}</option>
          </select>
        </div>
      </div>

      {/* Actions & Step Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={visibleRowIndices.length === 0}
            onClick={() => onSelectRows(visibleRowIndices)}
            className="btn-secondary !py-1 !px-2 text-[11px] disabled:opacity-45"
          >
            <CheckSquare size={12} />
            <span>{t('subtitles.dubbingReviewSelectVisibleBtn')}</span>
          </button>
          <button
            type="button"
            disabled={repairableRowIndices.length === 0}
            onClick={() => {
              onRetryIndices(repairableRowIndices);
              onClose();
            }}
            className="btn-primary !py-1 !px-2.5 text-[11px] disabled:opacity-45"
          >
            <RefreshCw size={12} />
            <span>{t('subtitles.dubbingReviewRetryBtn')}</span>
          </button>
          <button
            type="button"
            disabled={visibleRowIndices.length === 0}
            onClick={() => onClearProblemAudio(visibleRowIndices)}
            className="btn-secondary !py-1 !px-2 text-[11px] disabled:opacity-45"
          >
            <Trash2 size={12} className="text-[var(--c-errored)]" />
            <span>{t('subtitles.dubbingReviewClearProblemBtn')}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={visibleItems.length === 0}
            aria-label={t('subtitles.dubbingReviewPrevIssueAria')}
            onClick={() => setCursor((c) => (c > 0 ? c - 1 : visibleItems.length - 1))}
            className="btn-secondary !py-1 !px-2 text-[11px] disabled:opacity-45"
          >
            <ArrowLeft size={12} />
          </button>
          <span className="font-mono text-[11px] text-[var(--fg-dim)] px-1">
            {visibleItems.length > 0 ? `${clampedCursor + 1}/${visibleItems.length}` : '0/0'}
          </span>
          <button
            type="button"
            disabled={visibleItems.length === 0}
            aria-label={t('subtitles.dubbingReviewNextIssueAria')}
            onClick={() => setCursor((c) => (c + 1 < visibleItems.length ? c + 1 : 0))}
            className="btn-secondary !py-1 !px-2 text-[11px] disabled:opacity-45"
          >
            <ArrowRight size={12} />
          </button>
          {activeItem && (
            <>
              <button
                type="button"
                disabled={!activeItem.hasAudio}
                aria-label={
                  playingRowIndex === activeItem.index
                    ? t('subtitles.stopBtn')
                    : t('subtitles.dubbingPlayAudioBtn')
                }
                onClick={() =>
                  playingRowIndex === activeItem.index
                    ? onStopAudio()
                    : onPlayRowAudio(activeItem.index)
                }
                className="btn-secondary !py-1 !px-2 text-[11px] disabled:opacity-45"
              >
                {playingRowIndex === activeItem.index ? <Square size={11} /> : <Play size={11} />}
              </button>
              <button
                type="button"
                onClick={() => {
                  onJumpToRow(activeItem.index);
                  onClose();
                }}
                className="btn-secondary !py-1 !px-2 text-[11px]"
              >
                {t('subtitles.dubbingReviewOpenRowBtn')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Review List */}
      {activeItem?.hasAudio && (() => {
        const activeEntry = entries.find((e) => e.index === activeItem.index);
        const audioPath = activeEntry?.audio_file?.trim();
        return audioPath ? (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40 p-2 space-y-1">
            <div className="flex items-center justify-between text-[10.5px] font-mono text-[var(--fg-dim)]">
              <span>#{activeItem.index} · {activeItem.speaker}</span>
              <span className="flex items-center gap-2">
                {activeEntry?.audio_snr_db != null && <span>SNR {Math.round(activeEntry.audio_snr_db)} dB</span>}
                {activeEntry?.speaker_similarity != null && <span>ID {Math.round(activeEntry.speaker_similarity * 100)}%</span>}
                {activeEntry?.audio_crest_db != null && <span>Crest {activeEntry.audio_crest_db.toFixed(1)} dB</span>}
                {activeEntry?.audio_clipping_ratio != null && activeEntry.audio_clipping_ratio >= 0.005 && (
                  <span className="text-[var(--c-errored)]">Clip {(activeEntry.audio_clipping_ratio * 100).toFixed(1)}%</span>
                )}
              </span>
            </div>
            <AudioSpectrogramPreview path={audioPath} height={42} />
          </div>
        ) : null;
      })()}

      {visibleItems.length === 0 ? (
        <EmptyState
          title={t('subtitles.dubbingReviewEmptyTitle')}
          description={t('subtitles.dubbingReviewEmptyDesc')}
        />
      ) : (
        <div className="max-h-[340px] overflow-y-auto border border-[var(--border)] rounded-lg divide-y divide-[var(--border)]/50 bg-[var(--bg)]">
          {visibleItems.map((item, idx) => {
            const isSelected = idx === clampedCursor;
            return (
              <div
                key={`${item.index}-${item.category}-${idx}`}
                onClick={() => setCursor(idx)}
                className={`flex items-center justify-between gap-2 px-3 py-2 cursor-pointer transition ${
                  isSelected ? 'bg-[var(--accent)]/12' : 'hover:bg-[var(--panel-hover)]'
                }`}
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase ${
                      item.severity === 'error'
                        ? 'bg-[var(--c-errored)]/15 text-[var(--c-errored)]'
                        : 'bg-[var(--c-awaiting_permission)]/15 text-[var(--c-awaiting_permission)]'
                    }`}
                  >
                    #{item.index}
                  </span>
                  <span className="font-semibold text-[var(--fg-heading)] shrink-0">
                    {item.speaker}
                  </span>
                  <span className="text-[var(--fg)] truncate">{item.summary}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-[10.5px] font-mono text-[var(--fg-dim)]">
                  {item.lufs !== null && <span>{item.lufs} LUFS</span>}
                  {item.snrDb !== null && <span>SNR {item.snrDb} dB</span>}
                  {item.speakerSimilarityPct != null && <span>ID {item.speakerSimilarityPct}%</span>}
                  {item.similarityPct !== null && <span>{item.similarityPct}% ASR</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
};
