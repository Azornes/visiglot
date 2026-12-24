import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Loader2,
  Merge,
  Mic,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { AudiobookChapter, AudiobookSegment, VoiceProfile } from '../../types';
import {
  filterAudiobookSegments,
  formatAudiobookDuration,
  isSegmentReady,
  type AudiobookSegmentFilter,
} from '../../services/audiobookHelpers';

export interface AudiobookSegmentListProps {
  chapter: AudiobookChapter | null;
  voiceProfiles: VoiceProfile[];
  playingSegmentId: string | null;
  activeGeneratingSegmentId: string | null;
  isGenerating: boolean;
  onUpdateSegment: (segmentId: string, patch: Partial<AudiobookSegment>) => void;
  onAddSegment: () => void;
  onSplitSegment: (segmentId: string) => void;
  onMergeWithNext: (segmentId: string) => void;
  onMoveSegment: (segmentId: string, direction: -1 | 1) => void;
  onDeleteSegment: (segmentId: string) => void;
  onGenerateSegment: (segmentId: string, forceRegenerate: boolean) => void;
  onPlaySegment: (segmentId: string, audioPath: string) => void;
  onStopPlayback: () => void;
  onSelectTake: (segmentId: string, takeAudioFile: string) => void;
}

export const AudiobookSegmentList: React.FC<AudiobookSegmentListProps> = ({
  chapter,
  voiceProfiles,
  playingSegmentId,
  activeGeneratingSegmentId,
  isGenerating,
  onUpdateSegment,
  onAddSegment,
  onSplitSegment,
  onMergeWithNext,
  onMoveSegment,
  onDeleteSegment,
  onGenerateSegment,
  onPlaySegment,
  onStopPlayback,
  onSelectTake,
}) => {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<AudiobookSegmentFilter>('all');
  const [query, setQuery] = useState('');
  const [expandedSpokenIds, setExpandedSpokenIds] = useState<Record<string, boolean>>({});

  if (!chapter) {
    return (
      <div className="flex-1 flex items-center justify-center text-[12px] text-[var(--fg-dim)]">
        {t('audiobooks.selectChapterPrompt', {
          defaultValue: 'Select a chapter from the sidebar to inspect and edit narration segments.',
        })}
      </div>
    );
  }

  const visibleSegments = filterAudiobookSegments(chapter.segments, filter, query);

  const filterChips: Array<{ id: AudiobookSegmentFilter; label: string }> = [
    { id: 'all', label: t('audiobooks.filterAll', { defaultValue: 'All' }) },
    { id: 'missing', label: t('audiobooks.filterMissing', { defaultValue: 'Missing' }) },
    { id: 'completed', label: t('audiobooks.filterCompleted', { defaultValue: 'Ready' }) },
    { id: 'warning', label: t('audiobooks.filterWarnings', { defaultValue: 'Warnings' }) },
    { id: 'failed', label: t('audiobooks.filterFailed', { defaultValue: 'Failed' }) },
  ];

  const toggleSpoken = (id: string) => {
    setExpandedSpokenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section className="flex-1 min-w-0 flex flex-col min-h-0 bg-[var(--bg)]">
      {/* Sub-header filter & search bar */}
      <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--panel)]/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <h2 className="text-[13px] font-semibold text-[var(--fg-heading)] me-2 truncate max-w-[260px]">
            {chapter.title}
          </h2>
          {filterChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border transition-colors cursor-pointer ${
                filter === chip.id
                  ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="relative">
            <Search
              size={12}
              className="absolute start-2 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('audiobooks.searchSegments', { defaultValue: 'Search text...' })}
              className="h-7 ps-6 pe-2 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)] text-[11px] w-[170px] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <button
            type="button"
            onClick={onAddSegment}
            className="h-7 px-2.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
          >
            <Plus size={12} />
            <span>{t('audiobooks.addSegment', { defaultValue: 'Add segment' })}</span>
          </button>
        </div>
      </div>

      {/* Scrollable segment cards */}
      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5">
        {visibleSegments.length === 0 ? (
          <div className="text-[12px] text-[var(--fg-dim)] text-center py-10">
            {chapter.segments.length === 0
              ? t('audiobooks.chapterEmpty', {
                  defaultValue: 'This chapter has no segments yet. Click "Add segment" to start writing.',
                })
              : t('audiobooks.noSegmentsMatchFilter', {
                  defaultValue: 'No segments match the current filter.',
                })}
          </div>
        ) : (
          visibleSegments.map((seg) => {
            const fullIndex = chapter.segments.findIndex((s) => s.id === seg.id);
            const ready = isSegmentReady(seg);
            const isPlaying = playingSegmentId === seg.id;
            const isBusy =
              seg.status === 'processing' || activeGeneratingSegmentId === seg.id;
            const isFailed = seg.status === 'failed' || Boolean(seg.error?.trim());
            const isQualityWarn =
              seg.audioQuality === 'warning' || seg.audioQuality === 'critical';
            const showSpoken =
              Boolean(expandedSpokenIds[seg.id]) ||
              Boolean(seg.spokenTextOverride?.trim());

            return (
              <article
                key={seg.id}
                data-testid={`audiobook-segment-${fullIndex}`}
                className={`rounded-xl border p-3 flex flex-col gap-2 transition-colors bg-[var(--panel)] ${
                  isBusy
                    ? 'border-[var(--c-processing)]'
                    : isFailed
                      ? 'border-[var(--c-errored)]/70'
                      : isQualityWarn
                        ? 'border-[var(--c-new)]/70'
                        : ready
                          ? 'border-[var(--border-strong)]'
                          : 'border-[var(--border)]'
                }`}
              >
                {/* Card top metadata row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    <span className="font-mono font-semibold text-[var(--fg-dim)] bg-[var(--control-bg)] border border-[var(--border)] rounded px-1.5 py-0.5 tabular-nums">
                      #{fullIndex + 1}
                    </span>
                    {isBusy && (
                      <span className="inline-flex items-center gap-1 text-[var(--c-processing)] font-medium">
                        <Loader2 size={11} className="animate-spin" />
                        <span>{t('audiobooks.statusProcessing', { defaultValue: 'Generating...' })}</span>
                      </span>
                    )}
                    {!isBusy && ready && !isQualityWarn && (
                      <span className="inline-flex items-center gap-1 text-[var(--c-working)] font-medium">
                        <CheckCircle2 size={11} />
                        <span>{formatAudiobookDuration(seg.audioDuration || 0)}</span>
                      </span>
                    )}
                    {!isBusy && ready && isQualityWarn && (
                      <span
                        className="inline-flex items-center gap-1 text-[var(--c-new)] font-medium"
                        title={seg.audioQualityIssues.join('; ')}
                      >
                        <AlertTriangle size={11} />
                        <span>{formatAudiobookDuration(seg.audioDuration || 0)}</span>
                      </span>
                    )}
                    {typeof seg.audioLufs === 'number' && (
                      <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)] tabular-nums">
                        {seg.audioLufs.toFixed(1)} LUFS
                      </span>
                    )}
                    <span className="text-[var(--fg-dim)] tabular-nums">
                      {seg.text.length} {t('audiobooks.chars', { defaultValue: 'ch' })}
                    </span>
                    {seg.voiceName && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]">
                        <Mic size={10} />
                        <span>{seg.voiceName}</span>
                      </span>
                    )}
                  </div>

                  {/* Audio & structural action buttons */}
                  <div className="flex flex-wrap items-center gap-1">
                    {ready && seg.audioFile && (
                      <button
                        type="button"
                        onClick={() =>
                          isPlaying
                            ? onStopPlayback()
                            : onPlaySegment(seg.id, seg.audioFile!)
                        }
                        className={`h-6 px-2 rounded border text-[10.5px] font-medium flex items-center gap-1 cursor-pointer ${
                          isPlaying
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg,#fff)]'
                            : 'border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)]'
                        }`}
                      >
                        {isPlaying ? <Square size={10} /> : <Play size={10} />}
                        <span>
                          {isPlaying
                            ? t('audiobooks.stop', { defaultValue: 'Stop' })
                            : t('audiobooks.play', { defaultValue: 'Play' })}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy || (isGenerating && !ready)}
                      onClick={() => onGenerateSegment(seg.id, ready)}
                      className="h-6 px-2 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[10.5px] font-medium flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                      title={
                        ready
                          ? t('audiobooks.regenerateSegment', { defaultValue: 'Regenerate audio' })
                          : t('audiobooks.generateSegment', { defaultValue: 'Generate audio' })
                      }
                    >
                      {ready ? <RefreshCw size={10} /> : <Sparkles size={10} />}
                      <span>
                        {ready
                          ? t('audiobooks.regen', { defaultValue: 'Regen' })
                          : t('audiobooks.generate', { defaultValue: 'Generate' })}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onSplitSegment(seg.id)}
                      className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center justify-center cursor-pointer"
                      title={t('audiobooks.splitSegment', { defaultValue: 'Split segment' })}
                    >
                      <Scissors size={11} />
                    </button>

                    <button
                      type="button"
                      disabled={fullIndex < 0 || fullIndex + 1 >= chapter.segments.length}
                      onClick={() => onMergeWithNext(seg.id)}
                      className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center justify-center disabled:opacity-35 cursor-pointer"
                      title={t('audiobooks.mergeNext', { defaultValue: 'Merge with next segment' })}
                    >
                      <Merge size={11} />
                    </button>

                    <button
                      type="button"
                      disabled={fullIndex <= 0}
                      onClick={() => onMoveSegment(seg.id, -1)}
                      className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center justify-center disabled:opacity-35 cursor-pointer"
                      title={t('audiobooks.moveUp', { defaultValue: 'Move up' })}
                    >
                      <ArrowUp size={11} />
                    </button>

                    <button
                      type="button"
                      disabled={fullIndex < 0 || fullIndex + 1 >= chapter.segments.length}
                      onClick={() => onMoveSegment(seg.id, 1)}
                      className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center justify-center disabled:opacity-35 cursor-pointer"
                      title={t('audiobooks.moveDown', { defaultValue: 'Move down' })}
                    >
                      <ArrowDown size={11} />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteSegment(seg.id)}
                      className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--c-errored)] flex items-center justify-center cursor-pointer"
                      title={t('audiobooks.deleteSegment', { defaultValue: 'Delete segment' })}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>

                {/* Main editable display text */}
                <textarea
                  value={seg.text}
                  rows={Math.min(7, Math.max(2, Math.ceil(seg.text.length / 95)))}
                  onChange={(e) =>
                    onUpdateSegment(seg.id, {
                      text: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 text-[12.5px] leading-relaxed text-[var(--fg)] focus:outline-none focus:border-[var(--accent)] resize-y"
                />

                {/* Optional spoken-text override (display != spoken) */}
                {showSpoken && (
                  <div className="flex flex-col gap-1">
                    <div className="text-[10.5px] text-[var(--fg-dim)] flex items-center gap-1">
                      <Volume2 size={11} />
                      <span>
                        {t('audiobooks.spokenOverrideLabel', {
                          defaultValue: 'Spoken text override (sent to TTS instead of display text)',
                        })}
                      </span>
                    </div>
                    <textarea
                      value={seg.spokenTextOverride ?? ''}
                      rows={2}
                      placeholder={t('audiobooks.spokenOverridePlaceholder', {
                        defaultValue: 'Optional phonetic or expanded text for TTS...',
                      })}
                      onChange={(e) =>
                        onUpdateSegment(seg.id, {
                          spokenTextOverride: e.target.value || null,
                        })
                      }
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/70 px-2.5 py-1.5 text-[11.5px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)] resize-y"
                    />
                  </div>
                )}

                {/* Per-segment controls footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[var(--fg-dim)]">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleSpoken(seg.id)}
                      className="underline decoration-dotted hover:text-[var(--fg)] cursor-pointer"
                    >
                      {showSpoken
                        ? t('audiobooks.hideSpokenOverride', { defaultValue: 'Hide TTS text' })
                        : t('audiobooks.editSpokenOverride', { defaultValue: 'TTS text override' })}
                    </button>

                    <label className="flex items-center gap-1">
                      <span>{t('audiobooks.pauseMs', { defaultValue: 'Pause:' })}</span>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        step={50}
                        value={seg.pauseAfterMs}
                        onChange={(e) =>
                          onUpdateSegment(seg.id, {
                            pauseAfterMs: Math.max(0, Math.min(10000, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-16 px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[10.5px] text-end tabular-nums"
                      />
                      <span>ms</span>
                    </label>

                    <select
                      value={seg.voiceProfileId || ''}
                      onChange={(e) =>
                        onUpdateSegment(seg.id, {
                          voiceProfileId: e.target.value || null,
                        })
                      }
                      className="h-6 px-1.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[10.5px] max-w-[160px]"
                    >
                      <option value="">
                        {t('audiobooks.inheritVoice', { defaultValue: 'Inherit voice' })}
                      </option>
                      {voiceProfiles.map((vp) => (
                        <option key={vp.id} value={vp.id}>
                          {vp.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Takes selector */}
                  {seg.takes.length > 1 && (
                    <select
                      value={seg.audioFile || ''}
                      onChange={(e) => onSelectTake(seg.id, e.target.value)}
                      className="h-6 px-1.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[10.5px] max-w-[180px]"
                      title={t('audiobooks.selectTake', { defaultValue: 'Switch generated take' })}
                    >
                      {seg.takes.map((take, tIdx) => (
                        <option key={take.id} value={take.audioFile}>
                          #{tIdx + 1} · {take.voiceName || take.backend || 'take'} (
                          {formatAudiobookDuration(take.audioDuration || 0)})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {isFailed && seg.error && (
                  <div className="rounded-lg border border-[var(--c-errored)]/50 bg-[var(--c-errored)]/10 px-2.5 py-1.5 text-[11px] text-[var(--c-errored)]">
                    {seg.error}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
};
