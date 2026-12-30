import { useState, useEffect, useRef, useCallback } from 'react';
import { Film, Check, Loader2, FileText, AlertCircle, Eye, AlertTriangle, X, FolderOpen } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import { open } from '@tauri-apps/plugin-dialog';
import type { SubtitleTrackInfo, SubtitleEntry } from '../../types';
import {
  extractFileNameFromPath,
  isGraphicSubtitleCodec,
  tryAutoExtractSingleVideoTrack,
} from '../../services/subtitleOperations';
import { logger } from '../../services/logger';

interface VideoExtractDialogProps {
  initialVideoPath?: string | null;
  onSubtitlesExtracted: (subPath: string, originVideoPath?: string) => void;
  onCancel: () => void;
}

interface TrackPreviewData {
  extractedPath: string;
  totalLines: number;
  sampleEntries: SubtitleEntry[];
  isGraphic?: boolean;
  error?: string;
}

export const VideoExtractDialog = ({
  initialVideoPath,
  onSubtitlesExtracted,
  onCancel,
}: VideoExtractDialogProps) => {
  const { t } = useTranslation();
  const [videoPath, setVideoPath] = useState<string>(initialVideoPath || '');
  const [tracks, setTracks] = useState<SubtitleTrackInfo[]>([]);
  const [selectedTrackIndex, setSelectedTrackIndex] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewCache, setPreviewCache] = useState<Record<number, TrackPreviewData>>({});
  const [detectingBoundaries, setDetectingBoundaries] = useState(false);
  const [boundaries, setBoundaries] = useState<import('../../types').MediaBoundariesResult | null>(null);

  const handleDetectBoundaries = async () => {
    if (!videoPath) return;
    setDetectingBoundaries(true);
    try {
      const res = await api.detectMediaBoundaries(videoPath, {
        noiseDb: -35,
        minSilenceSec: 0.6,
        sceneThreshold: 0.35,
      });
      setBoundaries(res);
    } catch (err) {
      logger.warn('VideoExtract', 'Boundary detection failed', err);
      setErrorMessage(String(err));
    } finally {
      setDetectingBoundaries(false);
    }
  };

  const previewCacheRef = useRef<Record<number, TrackPreviewData>>({});
  useEffect(() => {
    previewCacheRef.current = previewCache;
  }, [previewCache]);
  const currentPreviewTargetRef = useRef<number | null>(null);

  const loadTrackPreview = useCallback(
    async (track: SubtitleTrackInfo, vPath: string) => {
      if (!vPath) return;
      const trackIdx = track.track_index;
      if (previewCacheRef.current[trackIdx]) {
        return;
      }

      currentPreviewTargetRef.current = trackIdx;
      const isGraphic = isGraphicSubtitleCodec(track.codec_name);

      if (isGraphic) {
        const data: TrackPreviewData = {
          extractedPath: '',
          totalLines: 0,
          sampleEntries: [],
          isGraphic: true,
          error: t('subtitles.graphicSubtitleNotice'),
        };
        setPreviewCache((prev) => ({ ...prev, [trackIdx]: data }));
        return;
      }

      setIsLoadingPreview(true);
      try {
        const extractedPath = await api.extractVideoSubtitles(vPath, trackIdx, undefined, track.codec_name);
        if (currentPreviewTargetRef.current !== trackIdx) return;

        const project = await api.loadSubtitles(extractedPath);
        if (currentPreviewTargetRef.current !== trackIdx) return;

        const data: TrackPreviewData = {
          extractedPath,
          totalLines: project.entries.length,
          sampleEntries: project.entries.slice(0, 60),
        };
        setPreviewCache((prev) => ({ ...prev, [trackIdx]: data }));
      } catch (err) {
        if (currentPreviewTargetRef.current !== trackIdx) return;
        const data: TrackPreviewData = {
          extractedPath: '',
          totalLines: 0,
          sampleEntries: [],
          error: `${err}`,
        };
        setPreviewCache((prev) => ({ ...prev, [trackIdx]: data }));
      } finally {
        if (currentPreviewTargetRef.current === trackIdx) {
          setIsLoadingPreview(false);
        }
      }
    },
    [t]
  );

  const loadTracks = useCallback(
    async (filePath: string) => {
      if (!filePath) return;
      setIsLoading(true);
      setErrorMessage(null);
      setTracks([]);
      setPreviewCache({});
      previewCacheRef.current = {};

      try {
        const result = await api.listVideoSubtitleTracks(filePath);
        setTracks(result);
        try {
          const autoExtracted = await tryAutoExtractSingleVideoTrack(
            filePath,
            result,
            api.extractVideoSubtitles,
            () => setIsExtracting(true)
          );
          if (autoExtracted) {
            onSubtitlesExtracted(autoExtracted.extractedPath, filePath);
            return;
          }
        } catch (err) {
          logger.warn('VideoExtractDialog', 'Auto-extract single track failed', err);
        } finally {
          setIsExtracting(false);
        }
        if (result.length > 0) {
          const firstIdx = result[0].track_index;
          setSelectedTrackIndex(firstIdx);
          void loadTrackPreview(result[0], filePath);
        } else {
          setErrorMessage(t('subtitles.noTracksDetected'));
        }
      } catch (err: unknown) {
        setErrorMessage(`${t('subtitles.videoScanError')}: ${err}`);
        setTracks([]);
      } finally {
        setIsLoading(false);
      }
    },
    [loadTrackPreview, onSubtitlesExtracted, t]
  );

  useEffect(() => {
    if (!initialVideoPath) return;
    const lifecycle = { cancelled: false };
    queueMicrotask(() => {
      if (lifecycle.cancelled) return;
      setVideoPath(initialVideoPath);
      void loadTracks(initialVideoPath);
    });
    return () => {
      lifecycle.cancelled = true;
    };
  }, [initialVideoPath, loadTracks]);

  const handlePickVideo = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: t('subtitles.videoFilesFilter', { defaultValue: 'Video files with subtitles' }),
            extensions: ['mkv', 'mp4', 'webm', 'avi', 'mov', 'm4v', 'ts', 'flv'],
          },
        ],
      });
      if (selected && typeof selected === 'string') {
        setVideoPath(selected);
        await loadTracks(selected);
      }
    } catch (err) {
      setErrorMessage(
        t('subtitles.openFileError', {
          error: String(err),
          defaultValue: 'Failed to open file: {{error}}',
        })
      );
    }
  };

  const handleSelectTrack = (track: SubtitleTrackInfo) => {
    setSelectedTrackIndex(track.track_index);
    void loadTrackPreview(track, videoPath);
  };

  const handleExtract = useCallback(
    async (targetTrackIndex?: number) => {
      const idx = targetTrackIndex !== undefined ? targetTrackIndex : selectedTrackIndex;
      if (!videoPath || tracks.length === 0) return;

      const cached = previewCacheRef.current[idx];
      if (cached?.extractedPath) {
        onSubtitlesExtracted(cached.extractedPath, videoPath);
        return;
      }

      setIsExtracting(true);
      setErrorMessage(null);

      try {
        const targetTrack = tracks.find((t) => t.track_index === idx);
        const extractedPath = await api.extractVideoSubtitles(
          videoPath,
          idx,
          undefined,
          targetTrack?.codec_name
        );
        onSubtitlesExtracted(extractedPath, videoPath);
      } catch (err: unknown) {
        setErrorMessage(`${t('subtitles.extractError')}: ${err}`);
      } finally {
        setIsExtracting(false);
      }
    },
    [videoPath, tracks, selectedTrackIndex, onSubtitlesExtracted, t]
  );

  const handleTrackDoubleClick = (track: SubtitleTrackInfo) => {
    if (isGraphicSubtitleCodec(track.codec_name)) return;
    void handleExtract(track.track_index);
  };

  const fileName = extractFileNameFromPath(videoPath);
  const selectedTrack = tracks.find((t) => t.track_index === selectedTrackIndex);
  const currentPreview = previewCache[selectedTrackIndex];
  const isSelectedGraphic = Boolean(currentPreview?.isGraphic);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!isExtracting) onCancel();
      } else if (e.key === 'Enter' && !isExtracting && tracks.length > 0 && !isSelectedGraphic) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (tag === 'BUTTON' || tag === 'A' || tag === 'SELECT' || tag === 'TEXTAREA') {
          return;
        }
        e.preventDefault();
        void handleExtract();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExtracting, tracks, isSelectedGraphic, handleExtract, onCancel]);

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-card)] shadow-md select-none">
      {/* Sub-view Header */}
      <div className="px-5 py-3 border-b border-[var(--border)] bg-[var(--panel)] flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-[var(--control-bg)] border border-[var(--border)] shrink-0">
            <Film size={18} color="var(--accent)" />
          </div>
          <div className="flex flex-col min-w-0">
            <h2 className="text-sm font-bold text-[var(--fg-heading)] truncate">
              {t('subtitles.extractDialogTitle', { defaultValue: 'Extract Subtitles from Video (FFmpeg)' })}
            </h2>
            <p className="text-xs text-[var(--fg-dim)] truncate">
              {tracks.length > 0
                ? t('subtitles.availableTracks', { count: tracks.length })
                : videoPath
                ? fileName
                : t('subtitles.selectVideoPrompt', {
                    defaultValue: 'Select a video file to detect and extract embedded subtitles',
                  })}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="icon-btn"
          style={{ width: '28px', height: '28px' }}
          title={t('common.close', { defaultValue: 'Close' })}
          aria-label={t('common.close', { defaultValue: 'Close' })}
        >
          <X size={15} />
        </button>
      </div>

      {/* Video Path Bar */}
      <div className="px-5 py-2.5 bg-[var(--control-bg)] border-b border-[var(--border)] flex items-center justify-between gap-3 text-xs shrink-0 select-none">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Film size={15} className="text-[var(--accent)] shrink-0" />
          <span className="text-[var(--fg-dim)] shrink-0 font-medium">
            {t('subtitles.extractVideoPathLabel', { defaultValue: 'Video file:' })}
          </span>
          <span className="font-semibold text-[var(--fg-heading)] truncate" title={videoPath}>
            {fileName || videoPath || '—'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {videoPath && (
            <button
              type="button"
              disabled={detectingBoundaries}
              onClick={() => void handleDetectBoundaries()}
              data-testid="video-detect-boundaries-btn"
              className="btn-secondary text-xs px-3 py-1.5 flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45"
            >
              {detectingBoundaries && <Loader2 size={12} className="animate-spin" />}
              <span>
                {t('subtitles.detectBoundariesBtn', {
                  defaultValue: 'Detect silence & scenes',
                })}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={handlePickVideo}
            className="btn-secondary text-xs px-3 py-1.5 flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer"
          >
            <FolderOpen size={13} />
            <span>{t('subtitles.changeVideo', { defaultValue: 'Change file...' })}</span>
          </button>
        </div>
      </div>

      {boundaries && (
        <div
          data-testid="video-boundaries-summary"
          className="px-5 py-1.5 bg-[var(--panel)] border-b border-[var(--border)] flex flex-wrap items-center gap-2 text-[11px] text-[var(--fg-dim)] shrink-0"
        >
          <span className="font-mono text-[var(--fg)]">
            {t('subtitles.boundariesSummary', {
              silences: boundaries.silences.length,
              scenes: boundaries.scenes.length,
              defaultValue: 'Silences: {{silences}} · Scene cuts: {{scenes}}',
            })}
          </span>
          {boundaries.scenes.slice(0, 8).map((m, idx) => (
            <span
              key={`sc-${idx}`}
              className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono text-[10px]"
            >
              {m.time_sec.toFixed(1)}s
            </span>
          ))}
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 flex flex-col min-h-0 p-3 sm:p-4 overflow-hidden relative">
        {/* Loading Spinner */}
        {isLoading && (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-xs text-[var(--fg-dim)]">
            <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
            <span className="font-medium">
              {t('subtitles.loadingTracks', { defaultValue: 'Loading tracks from video file...' })}
            </span>
          </div>
        )}

        {/* Empty State: No Video Selected */}
        {!isLoading && !videoPath && (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-4">
            <div className="w-16 h-16 rounded-2xl flex items-center justify-center bg-[var(--control-bg)] border border-[var(--border)] text-[var(--accent)]">
              <Film size={32} />
            </div>
            <div className="flex flex-col gap-1 max-w-md">
              <h3 className="text-sm font-bold text-[var(--fg-heading)]">
                {t('subtitles.selectVideoPrompt', {
                  defaultValue: 'Select a video file to detect and extract embedded subtitles',
                })}
              </h3>
              <p className="text-xs text-[var(--fg-dim)]">
                {t('subtitles.supportedVideoFormats', {
                  defaultValue: 'Supported formats: MKV, MP4, WebM, AVI, MOV, M4V, TS, FLV',
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={handlePickVideo}
              className="btn-primary flex items-center gap-2 px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              <FolderOpen size={15} />
              <span>{t('subtitles.browseVideoFile', { defaultValue: 'Select video file' })}</span>
            </button>
          </div>
        )}

        {/* Empty State: Video loaded but no tracks */}
        {!isLoading && videoPath && tracks.length === 0 && !errorMessage && (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-4">
            <div className="w-16 h-16 rounded-2xl flex items-center justify-center bg-amber-500/10 border border-amber-500/30 text-amber-400">
              <AlertTriangle size={32} />
            </div>
            <div className="flex flex-col gap-1 max-w-md">
              <h3 className="text-sm font-bold text-[var(--fg-heading)]">
                {t('subtitles.noTracksDetected', {
                  defaultValue: 'No embedded subtitle tracks were detected in this video file.',
                })}
              </h3>
            </div>
            <button
              type="button"
              onClick={handlePickVideo}
              className="btn-secondary flex items-center gap-2 px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              <FolderOpen size={15} />
              <span>{t('subtitles.changeVideo', { defaultValue: 'Change file...' })}</span>
            </button>
          </div>
        )}

        {/* Split Layout: Tracks List on Left, Live Subtitle Preview on Right */}
        {!isLoading && tracks.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 h-full min-h-0 overflow-hidden">
            {/* Left Column: Track List */}
            <div className="md:col-span-5 lg:col-span-4 flex flex-col min-h-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]">
              <div className="px-3.5 py-2.5 border-b border-[var(--border)] bg-[var(--panel)] flex items-center justify-between shrink-0 select-none">
                <span className="text-xs font-semibold text-[var(--fg)]">
                  {t('subtitles.availableTracks', { count: tracks.length })}
                </span>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[var(--control-bg)] border border-[var(--border)] text-[var(--accent)]">
                  {tracks.length}
                </span>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-2">
                {tracks.map((tr) => {
                  const isSelected = selectedTrackIndex === tr.track_index;
                  const codec = tr.codec_name.toLowerCase();
                  const isAss = codec.includes('ass') || codec.includes('ssa');
                  const isSrt = codec.includes('subrip') || codec.includes('srt') || codec.includes('text');
                  const isPgs = codec.includes('pgs') || codec.includes('dvd') || codec.includes('vob');
                  const cached = previewCache[tr.track_index];

                  return (
                    <label
                      key={tr.track_index}
                      onDoubleClick={() => handleTrackDoubleClick(tr)}
                      className={`flex flex-col gap-1.5 p-3 rounded-lg border text-xs cursor-pointer transition-all select-none ${
                        isSelected
                          ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)] font-medium shadow-sm ring-1 ring-[var(--accent)]/30'
                          : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 truncate">
                          <input
                            type="radio"
                            name="subtitle_track"
                            checked={isSelected}
                            onChange={() => handleSelectTrack(tr)}
                            className="cursor-pointer"
                          />
                          <FileText
                            size={14}
                            className={isSelected ? 'text-[var(--accent)]' : 'text-[var(--fg-dim)]'}
                          />
                          <span className="font-mono font-bold text-[11px] text-[var(--accent)]">
                            [{tr.language.toUpperCase()}]
                          </span>
                          <span className="truncate font-medium text-[var(--fg)]">
                            {tr.title || tr.display_name.split('] ')[1] || tr.display_name}
                          </span>
                        </div>

                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-semibold shrink-0 uppercase ${
                            isAss
                              ? 'bg-purple-500/15 text-purple-400 border border-purple-500/30'
                              : isSrt
                              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                              : isPgs
                              ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                              : 'bg-[var(--panel)] text-[var(--fg-dim)] border border-[var(--border)]'
                          }`}
                        >
                          {isPgs ? 'PGS' : isAss ? 'ASS' : 'SRT'}
                        </span>
                      </div>

                      {/* Line count info if available */}
                      {cached && (
                        <div className="flex items-center justify-between text-[11px] text-[var(--fg-dim)] ps-6">
                          <span>
                            {cached.isGraphic
                              ? t('subtitles.graphicSubtitlesBitmap', { defaultValue: 'Graphic subtitles (bitmap)' })
                              : t('subtitles.totalTrackLines', { count: cached.totalLines })}
                          </span>
                        </div>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Right Column: Live Subtitle Preview */}
            <div className="md:col-span-7 lg:col-span-8 flex flex-col min-h-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]">
              {/* Preview Header */}
              <div className="px-4 py-2.5 border-b border-[var(--border)] bg-[var(--panel)] flex items-center justify-between shrink-0 select-none">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--fg)] truncate">
                  <Eye size={14} className="text-[var(--accent)] shrink-0" />
                  <span>{t('subtitles.trackPreviewTitle', { defaultValue: 'Track content preview' })}</span>
                  {selectedTrack && (
                    <span className="text-[11px] font-mono text-[var(--fg-dim)] font-normal truncate">
                      ({selectedTrack.language.toUpperCase()} • {selectedTrack.codec_name})
                    </span>
                  )}
                </div>

                {currentPreview && !currentPreview.isGraphic && currentPreview.totalLines > 0 && (
                  <span className="text-[11px] font-mono font-medium px-2.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)] shrink-0">
                    {t('subtitles.totalTrackLines', { count: currentPreview.totalLines })}
                  </span>
                )}
              </div>

              {/* Preview Body */}
              <div className="flex-1 min-h-0 p-3 sm:p-4 overflow-y-auto text-xs font-mono select-text bg-[var(--bg)] flex flex-col">
                {isLoadingPreview ? (
                  <div className="flex-1 flex flex-col items-center justify-center gap-2.5 py-12 text-[var(--fg-dim)]">
                    <Loader2 size={24} className="animate-spin text-[var(--accent)]" />
                    <span className="text-xs">
                      {t('subtitles.loadingPreview', { defaultValue: 'Loading dialogue sample...' })}
                    </span>
                  </div>
                ) : currentPreview?.isGraphic ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-8 gap-3">
                    <div className="w-14 h-14 rounded-2xl flex items-center justify-center bg-amber-500/10 border border-amber-500/30 text-amber-400">
                      <AlertTriangle size={28} />
                    </div>
                    <div className="flex flex-col gap-1.5 max-w-md">
                      <h4 className="font-bold text-sm text-[var(--fg-heading)]">
                        {t('subtitles.graphicSubtitlesTitle', { defaultValue: 'Graphic subtitles (PGS / VobSub)' })}
                      </h4>
                      <p className="text-xs text-[var(--fg-dim)] leading-relaxed">
                        {t('subtitles.graphicSubtitleNotice')}
                      </p>
                    </div>
                  </div>
                ) : currentPreview?.sampleEntries && currentPreview.sampleEntries.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    {currentPreview.sampleEntries.map((entry, idx) => (
                      <div
                        key={entry.index}
                        className={`flex items-start gap-3 py-1.5 px-2.5 rounded-lg transition-colors ${
                          idx % 2 === 0 ? 'bg-transparent' : 'bg-[var(--control-bg)]/35'
                        }`}
                      >
                        <span className="text-[var(--fg-dim)] select-none w-7 text-end shrink-0 text-[11px] pt-0.5">
                          {idx + 1}.
                        </span>
                        <span className="text-[10px] font-mono text-[var(--accent)] select-none px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] shrink-0">
                          {entry.start_time.split(',')[0]}
                        </span>
                        <span className="text-[var(--fg)] break-words whitespace-pre-wrap flex-1 text-xs leading-relaxed">
                          {entry.original_text.replace(/\r?\n/g, ' ')}
                        </span>
                      </div>
                    ))}

                    <div className="mt-4 pt-2.5 border-t border-[var(--border)] text-[11px] text-[var(--fg-dim)] text-center select-none">
                      {t('subtitles.previewLinesCount', {
                        shown: currentPreview.sampleEntries.length,
                        total: currentPreview.totalLines,
                      })}
                    </div>
                  </div>
                ) : currentPreview?.error ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-2 text-red-400">
                    <AlertCircle size={24} />
                    <span className="text-xs">{currentPreview.error}</span>
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-[var(--fg-dim)] text-xs select-none">
                    {t('subtitles.selectTrackToPreview', {
                      defaultValue: 'Select a track to see a dialogue preview',
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Global Error Banner */}
        {errorMessage && (
          <div
            role="alert"
            className="mt-3 p-3 bg-[var(--c-errored)]/10 border border-[var(--c-errored)]/35 rounded-lg text-xs text-[var(--c-errored)] flex items-start gap-2 shrink-0"
          >
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}
      </div>

      {/* Sub-view Footer */}
      <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--panel)] flex items-center justify-between shrink-0 select-none">
        <span className="text-xs text-[var(--fg-dim)] hidden sm:inline">
          {t('subtitles.doubleClickHint', {
            defaultValue: 'Tip: Double-clicking a track loads it immediately',
          })}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isExtracting}
            className="btn-secondary text-xs py-2 px-3.5 cursor-pointer"
          >
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </button>
          <button
            type="button"
            onClick={() => handleExtract()}
            disabled={tracks.length === 0 || isExtracting || isSelectedGraphic}
            className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5 font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isExtracting ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                <span>{t('subtitles.extracting', { defaultValue: 'Extracting subtitles...' })}</span>
              </>
            ) : (
              <>
                <Check size={14} />
                <span>{t('subtitles.extractAndLoad', { defaultValue: 'Load selected subtitles' })}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
