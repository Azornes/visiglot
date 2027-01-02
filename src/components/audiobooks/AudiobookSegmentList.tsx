import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  AudioWaveform,
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Gauge,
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
import { AudioSpectrogramPreview } from '../common/AudioSpectrogramPreview';
import type { AudiobookChapter, AudiobookSegment, VoiceProfile } from '../../types';
import {
  countAudiobookSegmentsByFilter,
  filterAudiobookSegments,
  formatAudiobookChapterTitle,
  formatAudiobookDuration,
  isSegmentReady,
  type AudiobookSegmentFilter,
} from '../../services/audiobookHelpers';

export interface AudiobookSegmentListProps {
  chapter: AudiobookChapter | null;
  voiceProfiles: VoiceProfile[];
  playingSegmentId: string | null;
  activeGeneratingSegmentId: string | null;
  activePhaseLabel?: string | null;
  activePhaseToneColor?: string | null;
  isGenerating: boolean;
  isPlayingChapter?: boolean;
  onUpdateSegment: (segmentId: string, patch: Partial<AudiobookSegment>) => void;
  onAddSegment: () => void;
  onSplitSegment: (segmentId: string, splitIndex?: number) => void;
  onSplitChapterHere: (segmentId: string) => void;
  onMergeWithNext: (segmentId: string) => void;
  onMoveSegment: (segmentId: string, direction: -1 | 1) => void;
  onDeleteSegment: (segmentId: string) => void;
  onGenerateSegment: (segmentId: string, forceRegenerate: boolean) => void;
  onGenerateRange?: (spec: string) => void;
  onReanalyzeSegment: (segmentId: string) => void;
  onPlaySegment: (segmentId: string, audioPath: string) => void;
  onPlayBoundary?: (
    firstSegmentId: string,
    firstAudioPath: string,
    pauseAfterMs: number,
    secondSegmentId: string,
    secondAudioPath: string
  ) => void;
  onPlayChapter?: () => void;
  onStopPlayback: () => void;
  onSelectTake: (segmentId: string, takeAudioFile: string) => void;
  onPreviewSpokenText?: (segmentId: string) => void;
  spokenPreviews?: Record<string, string>;
  externalFilter?: AudiobookSegmentFilter;
  hideDspBadges?: boolean;
  onUserFilterChange?: (filter: AudiobookSegmentFilter) => void;
  prevChapterTitle?: string | null;
  nextChapterTitle?: string | null;
  onSelectPrevChapter?: () => void;
  onSelectNextChapter?: () => void;
}

export const AudiobookSegmentList: React.FC<AudiobookSegmentListProps> = ({
  chapter,
  voiceProfiles,
  playingSegmentId,
  activeGeneratingSegmentId,
  activePhaseLabel = null,
  activePhaseToneColor = null,
  isGenerating,
  isPlayingChapter = false,
  onUpdateSegment,
  onAddSegment,
  onSplitSegment,
  onSplitChapterHere,
  onMergeWithNext,
  onMoveSegment,
  onDeleteSegment,
  onGenerateSegment,
  onGenerateRange,
  onReanalyzeSegment,
  onPlaySegment,
  onPlayBoundary,
  onPlayChapter,
  onStopPlayback,
  onSelectTake,
  onPreviewSpokenText,
  spokenPreviews = {},
  externalFilter,
  hideDspBadges = false,
  onUserFilterChange,
  prevChapterTitle = null,
  nextChapterTitle = null,
  onSelectPrevChapter,
  onSelectNextChapter,
}) => {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<AudiobookSegmentFilter>('all');
  const effectiveFilter = externalFilter ?? filter;
  const [query, setQuery] = useState('');
  const [rangeSpec, setRangeSpec] = useState('');
  const [expandedSpokenIds, setExpandedSpokenIds] = useState<Record<string, boolean>>({});
  const [expandedSpectrumIds, setExpandedSpectrumIds] = useState<Record<string, boolean>>({});
  const [visibleLimit, setVisibleLimit] = useState(80);
  const cursorMapRef = useRef<Record<string, number>>({});
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());

  useEffect(() => {
    if (!playingSegmentId) return;
    const node = cardRefs.current.get(playingSegmentId);
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [playingSegmentId, chapter?.id]);

  if (!chapter) {
    return (
      <div className="flex-1 flex items-center justify-center text-[12px] text-[var(--fg-dim)]">
        {t('audiobooks.selectChapterPrompt', {
          defaultValue: 'Select a chapter from the sidebar to inspect and edit narration segments.',
        })}
      </div>
    );
  }

  const visibleSegments = filterAudiobookSegments(chapter.segments, effectiveFilter, query);
  const playingVisibleIdx = playingSegmentId
    ? visibleSegments.findIndex((s) => s.id === playingSegmentId)
    : -1;
  const effectiveLimit =
    playingVisibleIdx >= visibleLimit ? playingVisibleIdx + 20 : visibleLimit;
  const renderedSegments = visibleSegments.slice(0, effectiveLimit);
  const hasMoreSegments = visibleSegments.length > renderedSegments.length;
  const readyCountInChapter = chapter.segments.filter(isSegmentReady).length;
  const filterCounts = countAudiobookSegmentsByFilter(chapter.segments);
  const displayChapterTitle = formatAudiobookChapterTitle(
    chapter.title,
    t('audiobooks.chapterDefaultName', { defaultValue: 'Chapter' })
  );

  const filterChips: Array<{ id: AudiobookSegmentFilter; label: string }> = [
    { id: 'all', label: t('audiobooks.filterAll', { defaultValue: 'All' }) },
    { id: 'missing', label: t('audiobooks.filterMissing', { defaultValue: 'Missing' }) },
    { id: 'completed', label: t('audiobooks.filterCompleted', { defaultValue: 'Ready' }) },
    { id: 'warning', label: t('audiobooks.filterWarnings', { defaultValue: 'Warnings' }) },
    { id: 'flagged', label: t('audiobooks.filterFlagged', { defaultValue: 'Flagged QA' }) },
    { id: 'failed', label: t('audiobooks.filterFailed', { defaultValue: 'Failed' }) },
  ];

  const toggleSpoken = (id: string) => {
    setExpandedSpokenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section className="flex-1 min-w-0 flex flex-col min-h-0 bg-[var(--bg)]">
      {/* Sub-header filter & search bar */}
      <div className="px-3 py-1.5 border-b border-[var(--border)] bg-[var(--panel)]/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <h2 className="text-[12.5px] font-semibold text-[var(--fg-heading)] truncate max-w-[220px]">
            {displayChapterTitle}
          </h2>
          <span className="text-[10.5px] tabular-nums text-[var(--fg)] bg-[var(--control-bg)] border border-[var(--border)] rounded px-1.5 py-0.5 me-1">
            {t('audiobooks.chapterProgressBadge', {
              ready: readyCountInChapter,
              total: chapter.segments.length,
              defaultValue: '{{ready}}/{{total}} ready',
            })}
          </span>
          {filterChips.map((chip) => {
            const count = filterCounts[chip.id];
            const isSelected = effectiveFilter === chip.id;
            const isZeroSecondary = chip.id !== 'all' && count === 0 && !isSelected;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  setFilter(chip.id);
                  onUserFilterChange?.(chip.id);
                }}
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border transition-colors cursor-pointer tabular-nums ${
                  isSelected
                    ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                    : isZeroSecondary
                      ? 'border-[var(--border)] bg-[var(--control-bg)]/65 text-[var(--fg-dim)] opacity-90 hover:opacity-100 hover:text-[var(--fg)]'
                      : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {chip.label} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onGenerateRange && (
            <form
              className="flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                if (!rangeSpec.trim() || isGenerating) return;
                onGenerateRange(rangeSpec.trim());
              }}
            >
              <input
                type="text"
                dir="ltr"
                data-testid="audiobook-range-input"
                value={rangeSpec}
                onChange={(e) => setRangeSpec(e.target.value)}
                placeholder={t('audiobooks.rangePlaceholderCompact', { defaultValue: '1-5, 9' })}
                title={t('audiobooks.rangeRegenHint', {
                  defaultValue: 'Regenerate specific 1-based segment ranges (e.g. 3-5, 9, 12-15)',
                })}
                className="h-7 px-2 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)] text-[11px] w-[148px] font-mono text-center focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                data-testid="audiobook-range-btn"
                disabled={!rangeSpec.trim() || isGenerating}
                className="h-7 px-2 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[10.5px] font-medium disabled:opacity-80 disabled:text-[var(--fg-dim)] cursor-pointer"
              >
                {t('audiobooks.regenRange', { defaultValue: 'Regen range' })}
              </button>
            </form>
          )}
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
          {onPlayChapter && (isPlayingChapter || readyCountInChapter > 1) && (
            <button
              type="button"
              onClick={() => (isPlayingChapter ? onStopPlayback() : onPlayChapter())}
              data-testid="audiobook-play-chapter-btn"
              className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                isPlayingChapter
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg,#fff)]'
                  : 'border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)]'
              }`}
            >
              {isPlayingChapter ? <Square size={11} /> : <Play size={11} />}
              <span>
                {isPlayingChapter
                  ? t('audiobooks.stop', { defaultValue: 'Stop' })
                  : t('audiobooks.playChapter', { defaultValue: 'Play chapter' })}
              </span>
            </button>
          )}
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
      <div className="flex-1 overflow-y-auto p-3">
        <div className="w-full max-w-[1200px] mx-auto flex flex-col gap-2.5">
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
          renderedSegments.map((seg) => {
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
                ref={(el) => {
                  if (el) cardRefs.current.set(seg.id, el);
                  else cardRefs.current.delete(seg.id);
                }}
                data-testid={`audiobook-segment-${fullIndex}`}
                data-read-along-active={isPlaying ? 'true' : undefined}
                className={`rounded-xl border p-3 flex flex-col gap-2 transition-colors ${
                  isPlaying
                    ? 'border-[var(--accent)] bg-[var(--accent)]/5 ring-2 ring-[var(--accent)]/50'
                    : isBusy
                      ? 'border-[var(--c-processing)] bg-[var(--panel)]'
                      : isFailed
                        ? 'border-[var(--c-errored)]/70 bg-[var(--panel)]'
                        : isQualityWarn
                          ? 'border-[var(--c-new)]/70 bg-[var(--panel)]'
                          : ready
                            ? 'border-[var(--border-strong)] bg-[var(--panel)]'
                            : 'border-[var(--border)] bg-[var(--panel)]'
                }`}
              >
                {/* Card top metadata row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    <span className="font-mono font-semibold text-[var(--fg-dim)] bg-[var(--control-bg)] border border-[var(--border)] rounded px-1.5 py-0.5 tabular-nums">
                      #{fullIndex + 1}
                    </span>
                    {isBusy && (
                      <span
                        className="inline-flex items-center gap-1 font-medium"
                        style={{ color: activePhaseToneColor || 'var(--c-processing)' }}
                      >
                        <Loader2 size={11} className="animate-spin" />
                        <span>
                          {activePhaseLabel ||
                            t('audiobooks.statusProcessing', { defaultValue: 'Generating...' })}
                        </span>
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
                    {!hideDspBadges && typeof seg.audioLufs === 'number' && (
                      <span
                        className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)] tabular-nums"
                        title={t('audiobooks.dspLufsTooltip', {
                          lufs: seg.audioLufs.toFixed(1),
                          defaultValue:
                            'Integrated loudness: {{lufs}} LUFS (typical audiobook target: -18 to -16 LUFS)',
                        })}
                      >
                        {seg.audioLufs.toFixed(1)} LUFS
                      </span>
                    )}
                    {!hideDspBadges && typeof seg.audioSnrDb === 'number' && (
                      <span
                        className={`px-1.5 py-0.5 rounded border tabular-nums ${
                          seg.audioSnrDb < 12
                            ? 'border-[var(--c-new)]/50 bg-[var(--c-new)]/10 text-[var(--c-new)]'
                            : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)]'
                        }`}
                        title={[
                          t('audiobooks.dspSnrTooltip', {
                            snr: seg.audioSnrDb.toFixed(1),
                            defaultValue:
                              'Signal-to-noise ratio (~{{snr}} dB; higher is cleaner, >30 dB is very clean)',
                          }),
                          typeof seg.audioCrestDb === 'number'
                            ? `Crest ${seg.audioCrestDb.toFixed(1)} dB`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      >
                        SNR {Math.round(seg.audioSnrDb)} dB
                      </span>
                    )}
                    {!hideDspBadges && typeof seg.audioClippingRatio === 'number' && seg.audioClippingRatio >= 0.005 && (
                      <span
                        className="px-1.5 py-0.5 rounded border border-[var(--c-errored)]/50 bg-[var(--c-errored)]/10 text-[var(--c-errored)] font-medium tabular-nums"
                        title={t('audiobooks.dspClippingTooltip', {
                          pct: (seg.audioClippingRatio * 100).toFixed(2),
                          defaultValue: 'Hard clipping detected in {{pct}}% of samples',
                        })}
                      >
                        {t('audiobooks.dspClipBadge', { defaultValue: 'CLIP' })} {(seg.audioClippingRatio * 100).toFixed(1)}%
                      </span>
                    )}
                    {!hideDspBadges && typeof seg.audioHfRolloffRatio === 'number' && seg.audioHfRolloffRatio < 0.002 && (
                      <span
                        className="px-1.5 py-0.5 rounded border border-[var(--c-new)]/50 bg-[var(--c-new)]/10 text-[var(--c-new)] font-medium"
                        title={t('audiobooks.dspMuffledTooltip', {
                          defaultValue: 'Very low high-frequency energy (>4 kHz) — possible muffled TTS output',
                        })}
                      >
                        {t('audiobooks.dspMuffledBadge', { defaultValue: 'MUFFLED' })}
                      </span>
                    )}
                    {!hideDspBadges && typeof seg.asrVerificationScore === 'number' && (
                      <span
                        data-testid={`audiobook-asr-badge-${fullIndex}`}
                        className="px-1.5 py-0.5 rounded border font-medium tabular-nums"
                        style={
                          seg.asrVerificationScore >= 0.85
                            ? {
                                borderColor: 'color-mix(in srgb, var(--c-working) 45%, transparent)',
                                backgroundColor: 'color-mix(in srgb, var(--c-working) 12%, transparent)',
                                color: 'var(--c-working)',
                              }
                            : seg.asrVerificationScore >= 0.78
                              ? {
                                  borderColor: 'color-mix(in srgb, var(--c-new) 45%, transparent)',
                                  backgroundColor: 'color-mix(in srgb, var(--c-new) 12%, transparent)',
                                  color: 'var(--c-new)',
                                }
                              : {
                                  borderColor: 'color-mix(in srgb, var(--c-errored) 45%, transparent)',
                                  backgroundColor: 'color-mix(in srgb, var(--c-errored) 12%, transparent)',
                                  color: 'var(--c-errored)',
                                }
                        }
                        title={
                          seg.asrTranscribedText
                            ? `ASR: ${seg.asrTranscribedText}`
                            : undefined
                        }
                      >
                        ASR {Math.round(seg.asrVerificationScore * 100)}%
                      </span>
                    )}
                    {!hideDspBadges && typeof seg.speakerSimilarity === 'number' && (
                      <span
                        data-testid={`audiobook-spk-badge-${fullIndex}`}
                        className="px-1.5 py-0.5 rounded border font-medium tabular-nums"
                        style={
                          seg.speakerSimilarity >= 0.7
                            ? {
                                borderColor: 'color-mix(in srgb, var(--c-working) 45%, transparent)',
                                backgroundColor: 'color-mix(in srgb, var(--c-working) 12%, transparent)',
                                color: 'var(--c-working)',
                              }
                            : seg.speakerSimilarity >= 0.55
                              ? {
                                  borderColor: 'color-mix(in srgb, var(--c-new) 45%, transparent)',
                                  backgroundColor: 'color-mix(in srgb, var(--c-new) 12%, transparent)',
                                  color: 'var(--c-new)',
                                }
                              : {
                                  borderColor: 'color-mix(in srgb, var(--c-errored) 45%, transparent)',
                                  backgroundColor: 'color-mix(in srgb, var(--c-errored) 12%, transparent)',
                                  color: 'var(--c-errored)',
                                }
                        }
                        title={t('audiobooks.speakerSimilarityTooltip', {
                          pct: Math.round(seg.speakerSimilarity * 100),
                          defaultValue: 'WeSpeaker timbre cosine similarity: {{pct}}%',
                        })}
                      >
                        ID {Math.round(seg.speakerSimilarity * 100)}%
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

                    {ready && seg.audioFile && (
                      <button
                        type="button"
                        data-testid={`audiobook-spectrum-toggle-${fullIndex}`}
                        onClick={() =>
                          setExpandedSpectrumIds((prev) => ({
                            ...prev,
                            [seg.id]: !prev[seg.id],
                          }))
                        }
                        title={t('audiobooks.spectrumToggleTooltip', {
                          defaultValue: 'Toggle FFT spectrum preview',
                        })}
                        className={`h-6 px-1.5 rounded border text-[10.5px] font-medium flex items-center gap-1 cursor-pointer ${
                          expandedSpectrumIds[seg.id]
                            ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)]'
                        }`}
                      >
                        <AudioWaveform size={11} />
                      </button>
                    )}

                    {onPlayBoundary &&
                      ready &&
                      seg.audioFile &&
                      fullIndex >= 0 &&
                      fullIndex + 1 < chapter.segments.length &&
                      isSegmentReady(chapter.segments[fullIndex + 1]) &&
                      chapter.segments[fullIndex + 1].audioFile && (
                        <button
                          type="button"
                          data-testid={`audiobook-boundary-btn-${fullIndex}`}
                          onClick={() => {
                            const nextSeg = chapter.segments[fullIndex + 1];
                            onPlayBoundary(
                              seg.id,
                              seg.audioFile!,
                              seg.pauseAfterMs,
                              nextSeg.id,
                              nextSeg.audioFile!
                            );
                          }}
                          title={t('audiobooks.boundaryPreviewHint', {
                            ms: seg.pauseAfterMs,
                            defaultValue: 'Preview join: last 2s + {{ms}}ms pause + next 2s',
                          })}
                          className="h-6 px-1.5 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--accent)] text-[10px] font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Play size={9} />
                          <span>{t('audiobooks.boundaryPreviewBtn', { defaultValue: 'Join' })}</span>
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

                    {ready && seg.audioFile && (
                      <button
                        type="button"
                        onClick={() => onReanalyzeSegment(seg.id)}
                        className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center justify-center cursor-pointer"
                        title={t('audiobooks.reanalyzeAudio', { defaultValue: 'Re-analyze audio quality (LUFS / peak / silence)' })}
                      >
                        <Gauge size={11} />
                      </button>
                    )}

                    <div className="w-px h-3.5 bg-[var(--border)] mx-0.5 shrink-0 hidden sm:block" />

                    <button
                      type="button"
                      onClick={() => onSplitSegment(seg.id, cursorMapRef.current[seg.id])}
                      className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center justify-center cursor-pointer"
                      title={t('audiobooks.splitSegment', { defaultValue: 'Split segment at cursor (or midpoint sentence)' })}
                    >
                      <Scissors size={11} />
                    </button>

                    <button
                      type="button"
                      disabled={fullIndex <= 0}
                      onClick={() => onSplitChapterHere(seg.id)}
                      className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                      title={t('audiobooks.splitChapterHere', { defaultValue: 'Start a new chapter from this segment' })}
                    >
                      <BookOpenCheck size={11} />
                    </button>

                    <button
                      type="button"
                      disabled={fullIndex < 0 || fullIndex + 1 >= chapter.segments.length}
                      onClick={() => onMergeWithNext(seg.id)}
                      className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      title={t('audiobooks.mergeNext', { defaultValue: 'Merge with next segment' })}
                    >
                      <Merge size={11} />
                    </button>

                    <button
                      type="button"
                      disabled={fullIndex <= 0}
                      onClick={() => onMoveSegment(seg.id, -1)}
                      className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      title={t('audiobooks.moveUp', { defaultValue: 'Move up' })}
                    >
                      <ArrowUp size={11} />
                    </button>

                    <button
                      type="button"
                      disabled={fullIndex < 0 || fullIndex + 1 >= chapter.segments.length}
                      onClick={() => onMoveSegment(seg.id, 1)}
                      className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      title={t('audiobooks.moveDown', { defaultValue: 'Move down' })}
                    >
                      <ArrowDown size={11} />
                    </button>

                    <div className="w-px h-3.5 bg-[var(--border)] mx-0.5 shrink-0 hidden sm:block" />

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
                  dir="auto"
                  value={seg.text}
                  rows={Math.min(7, Math.max(2, Math.ceil(seg.text.length / 95)))}
                  onSelect={(e) => {
                    cursorMapRef.current[seg.id] = e.currentTarget.selectionStart;
                  }}
                  onClick={(e) => {
                    cursorMapRef.current[seg.id] = e.currentTarget.selectionStart;
                  }}
                  onKeyUp={(e) => {
                    cursorMapRef.current[seg.id] = e.currentTarget.selectionStart;
                  }}
                  onChange={(e) => {
                    cursorMapRef.current[seg.id] = e.currentTarget.selectionStart;
                    onUpdateSegment(seg.id, {
                      text: e.target.value,
                    });
                  }}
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
                      dir="auto"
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
                    {onPreviewSpokenText && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onPreviewSpokenText(seg.id)}
                          className="text-[10.5px] text-[var(--accent)] underline decoration-dotted hover:opacity-80 cursor-pointer"
                        >
                          {t('audiobooks.previewNormalizedSpeech', {
                            defaultValue: 'Preview normalized TTS text',
                          })}
                        </button>
                      </div>
                    )}
                    {spokenPreviews[seg.id] && (
                      <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--fg-dim)]">
                        {spokenPreviews[seg.id]}
                      </div>
                    )}
                    {seg.audioFile && <AudioSpectrogramPreview path={seg.audioFile} height={36} />}
                  </div>
                )}

                {expandedSpectrumIds[seg.id] && seg.audioFile && !showSpoken && (
                  <AudioSpectrogramPreview path={seg.audioFile} height={44} />
                )}

                {/* Per-segment controls footer */}
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[10.5px] text-[var(--fg-dim)]">
                  <button
                    type="button"
                    onClick={() => toggleSpoken(seg.id)}
                    className="underline decoration-dotted hover:text-[var(--fg)] cursor-pointer"
                  >
                    {showSpoken
                      ? t('audiobooks.hideSpokenOverride', { defaultValue: 'Hide TTS text' })
                      : t('audiobooks.editSpokenOverride', { defaultValue: 'TTS text override' })}
                  </button>

                  <div className="flex flex-wrap items-center gap-2.5">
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
                      <span>{t('audiobooks.msShort', { defaultValue: 'ms' })}</span>
                    </label>

                    <label className="flex items-center gap-1">
                      <span>{t('audiobooks.voiceLabelShort', { defaultValue: 'Voice:' })}</span>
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
                    </label>
                  </div>

                  {/* A/B Takes comparison strip */}
                  {seg.takes.length > 1 && (
                    <div
                      data-testid={`audiobook-takes-${fullIndex}`}
                      className="flex flex-wrap items-center gap-1"
                    >
                      {seg.takes.map((take, tIdx) => {
                        const isActiveTake = seg.audioFile === take.audioFile;
                        return (
                          <div
                            key={take.id}
                            className={`inline-flex items-center rounded border text-[10px] overflow-hidden ${
                              isActiveTake
                                ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]'
                                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-dim)]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => onPlaySegment(seg.id, take.audioFile)}
                              className="px-1 py-0.5 hover:bg-[var(--panel-hover)] cursor-pointer"
                              title={t('audiobooks.previewTake', { defaultValue: 'Preview take' })}
                            >
                              <Play size={9} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectTake(seg.id, take.audioFile)}
                              className="px-1.5 py-0.5 hover:bg-[var(--panel-hover)] tabular-nums cursor-pointer"
                              title={
                                take.asrTranscript
                                  ? `ASR: ${take.asrTranscript}`
                                  : t('audiobooks.selectTake', {
                                      defaultValue: 'Switch generated take',
                                    })
                              }
                            >
                              {String.fromCharCode(65 + Math.min(tIdx, 25))}·
                              {formatAudiobookDuration(take.audioDuration || 0)}
                              {typeof take.seed === 'number' ? ` s${take.seed}` : ''}
                              {typeof take.asrSimilarity === 'number'
                                ? ` ${Math.round(take.asrSimilarity * 100)}%`
                                : ''}
                            </button>
                          </div>
                        );
                      })}
                    </div>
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
        {hasMoreSegments && (
          <div className="flex items-center justify-center gap-2 py-2">
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + 80)}
              className="h-7 px-3 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[11px] cursor-pointer"
            >
              {t('audiobooks.loadMoreSegments', {
                remaining: visibleSegments.length - renderedSegments.length,
                defaultValue: 'Show more ({{remaining}} remaining)',
              })}
            </button>
            <button
              type="button"
              onClick={() => setVisibleLimit(visibleSegments.length)}
              className="h-7 px-3 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] text-[11px] cursor-pointer"
            >
              {t('audiobooks.showAllSegments', { defaultValue: 'Show all' })}
            </button>
          </div>
        )}
        {(prevChapterTitle || nextChapterTitle) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 mt-1 border-t border-[var(--border)]/60">
            {prevChapterTitle && onSelectPrevChapter ? (
              <button
                type="button"
                data-testid="audiobook-prev-chapter-btn"
                onClick={onSelectPrevChapter}
                className="h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[11px] font-medium flex items-center gap-1.5 cursor-pointer max-w-[48%]"
              >
                <ChevronLeft size={13} className="shrink-0 rtl:rotate-180" />
                <span className="truncate">
                  {t('audiobooks.prevChapterNav', {
                    title: formatAudiobookChapterTitle(
                      prevChapterTitle,
                      t('audiobooks.chapterDefaultName', { defaultValue: 'Chapter' })
                    ),
                    defaultValue: 'Previous: {{title}}',
                  })}
                </span>
              </button>
            ) : (
              <span />
            )}
            {nextChapterTitle && onSelectNextChapter ? (
              <button
                type="button"
                data-testid="audiobook-next-chapter-btn"
                onClick={onSelectNextChapter}
                className="h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[11px] font-medium flex items-center gap-1.5 cursor-pointer max-w-[48%] ms-auto"
              >
                <span className="truncate">
                  {t('audiobooks.nextChapterNav', {
                    title: formatAudiobookChapterTitle(
                      nextChapterTitle,
                      t('audiobooks.chapterDefaultName', { defaultValue: 'Chapter' })
                    ),
                    defaultValue: 'Next: {{title}}',
                  })}
                </span>
                <ChevronRight size={13} className="shrink-0 rtl:rotate-180" />
              </button>
            ) : null}
          </div>
        )}
        </div>
      </div>
    </section>
  );
};
