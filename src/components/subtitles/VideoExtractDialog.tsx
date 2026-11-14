import { useState, useEffect, useRef, useCallback } from 'react';
import { Film, Check, Loader2, FileText, AlertCircle, Eye, AlertTriangle } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import { open } from '@tauri-apps/plugin-dialog';
import { Modal } from '../common/Modal';
import type { SubtitleTrackInfo, SubtitleEntry } from '../../types';
import { extractFileNameFromPath } from '../../services/subtitleOperations';

interface VideoExtractDialogProps {
  isOpen: boolean;
  onClose: () => void;
  initialVideoPath?: string | null;
  onSubtitlesExtracted: (subPath: string) => void;
}

interface TrackPreviewData {
  extractedPath: string;
  totalLines: number;
  sampleEntries: SubtitleEntry[];
  isGraphic?: boolean;
  error?: string;
}

export const VideoExtractDialog = ({
  isOpen,
  onClose,
  initialVideoPath,
  onSubtitlesExtracted,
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

  const previewCacheRef = useRef<Record<number, TrackPreviewData>>({});
  previewCacheRef.current = previewCache;
  const currentPreviewTargetRef = useRef<number | null>(null);

  const loadTrackPreview = useCallback(
    async (track: SubtitleTrackInfo, vPath: string) => {
      if (!vPath) return;
      const trackIdx = track.track_index;
      if (previewCacheRef.current[trackIdx]) {
        return;
      }

      currentPreviewTargetRef.current = trackIdx;
      const codecLower = track.codec_name.toLowerCase();
      const isGraphic =
        codecLower.includes('pgs') ||
        codecLower.includes('dvd') ||
        codecLower.includes('vob');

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
        const extractedPath = await api.extractVideoSubtitles(vPath, trackIdx);
        if (currentPreviewTargetRef.current !== trackIdx) return;

        const project = await api.loadSubtitles(extractedPath);
        if (currentPreviewTargetRef.current !== trackIdx) return;

        const data: TrackPreviewData = {
          extractedPath,
          totalLines: project.entries.length,
          sampleEntries: project.entries.slice(0, 8),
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
    [loadTrackPreview, t]
  );

  useEffect(() => {
    if (initialVideoPath && isOpen) {
      setVideoPath(initialVideoPath);
      void loadTracks(initialVideoPath);
    }
  }, [initialVideoPath, isOpen, loadTracks]);

  const handlePickVideo = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: 'Pliki wideo z napisami',
            extensions: ['mkv', 'mp4', 'webm', 'avi', 'mov', 'm4v', 'ts', 'flv'],
          },
        ],
      });
      if (selected && typeof selected === 'string') {
        setVideoPath(selected);
        await loadTracks(selected);
      }
    } catch (err) {
      setErrorMessage(`Nie udało się otworzyć pliku: ${err}`);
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
        onSubtitlesExtracted(cached.extractedPath);
        onClose();
        return;
      }

      setIsExtracting(true);
      setErrorMessage(null);

      try {
        const extractedPath = await api.extractVideoSubtitles(videoPath, idx);
        onSubtitlesExtracted(extractedPath);
        onClose();
      } catch (err: unknown) {
        setErrorMessage(`${t('subtitles.extractError')}: ${err}`);
      } finally {
        setIsExtracting(false);
      }
    },
    [videoPath, tracks, selectedTrackIndex, onSubtitlesExtracted, onClose, t]
  );

  const handleTrackDoubleClick = (track: SubtitleTrackInfo) => {
    const isGraphic =
      track.codec_name.toLowerCase().includes('pgs') ||
      track.codec_name.toLowerCase().includes('dvd') ||
      track.codec_name.toLowerCase().includes('vob');
    if (isGraphic) return;
    void handleExtract(track.track_index);
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!isExtracting) onClose();
      } else if (e.key === 'Enter' && !isExtracting && tracks.length > 0) {
        e.preventDefault();
        void handleExtract();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isExtracting, tracks, handleExtract, onClose]);

  if (!isOpen) return null;

  const fileName = extractFileNameFromPath(videoPath);
  const selectedTrack = tracks.find((t) => t.track_index === selectedTrackIndex);
  const currentPreview = previewCache[selectedTrackIndex];
  const isSelectedGraphic = currentPreview?.isGraphic;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('subtitles.extractDialogTitle', 'Wyodrębnij napisy z filmu (FFmpeg)')}
      icon={<Film size={17} color="var(--accent)" />}
      maxWidth="880px"
      footer={
        <div className="flex items-center justify-between w-full select-none">
          <span className="text-[11px] text-[var(--fg-dim)] hidden sm:inline">
            {t('subtitles.doubleClickHint', 'Wskazówka: Podwójne kliknięcie na ścieżce od razu ją ładuje')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isExtracting}
              className="btn-secondary text-xs py-2 px-3 cursor-pointer"
            >
              {t('common.cancel', 'Anuluj')}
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
                  <span>{t('subtitles.extracting', 'Wyodrębnianie napisów...')}</span>
                </>
              ) : (
                <>
                  <Check size={14} />
                  <span>{t('subtitles.extractAndLoad', 'Załaduj wybrane napisy')}</span>
                </>
              )}
            </button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {/* Video Path Bar */}
        <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Film size={15} className="text-[var(--accent)] shrink-0" />
            <span className="text-[var(--fg-dim)] shrink-0 font-medium">
              {t('subtitles.extractVideoPathLabel', 'Plik wideo:')}
            </span>
            <span className="font-semibold text-[var(--fg-heading)] truncate" title={videoPath}>
              {fileName || videoPath || '—'}
            </span>
          </div>

          <button
            type="button"
            onClick={handlePickVideo}
            className="btn-secondary text-xs px-2.5 py-1 flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer"
          >
            <span>{t('subtitles.changeVideo', 'Zmień plik...')}</span>
          </button>
        </div>

        {/* Loading Spinner */}
        {isLoading && (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-[var(--fg-dim)]">
            <Loader2 size={24} className="animate-spin text-[var(--accent)]" />
            <span>{t('subtitles.loadingPreview', 'Wczytywanie ścieżek z pliku wideo...')}</span>
          </div>
        )}

        {/* Main Split Layout: Tracks on Left, Live Subtitle Preview on Right */}
        {!isLoading && tracks.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 min-h-[340px]">
            {/* Left Column: Track List */}
            <div className="md:col-span-5 flex flex-col gap-1.5 min-h-0">
              <label className="text-xs font-semibold text-[var(--fg-dim)] flex items-center justify-between">
                <span>{t('subtitles.availableTracks', { count: tracks.length })}</span>
              </label>

              <div className="flex flex-col gap-1.5 max-h-[340px] overflow-y-auto pr-1">
                {tracks.map((tr) => {
                  const isSelected = selectedTrackIndex === tr.track_index;
                  const codec = tr.codec_name.toLowerCase();
                  const isAss = codec.includes('ass') || codec.includes('ssa');
                  const isSrt = codec.includes('subrip') || codec.includes('srt') || codec.includes('text');
                  const isPgs = codec.includes('pgs') || codec.includes('dvd') || codec.includes('vob');
                  const cached = previewCache[tr.track_index];

                  return (
                    <div
                      key={tr.track_index}
                      onClick={() => handleSelectTrack(tr)}
                      onDoubleClick={() => handleTrackDoubleClick(tr)}
                      className={`flex flex-col gap-1 p-2.5 rounded-lg border text-xs cursor-pointer transition-all select-none ${
                        isSelected
                          ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)] font-medium shadow-sm'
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
                        <div className="flex items-center justify-between text-[10.5px] text-[var(--fg-dim)] pl-6">
                          <span>
                            {cached.isGraphic
                              ? 'Napisy graficzne (bitmapy)'
                              : t('subtitles.totalTrackLines', { count: cached.totalLines })}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right Column: Live Subtitle Preview */}
            <div className="md:col-span-7 flex flex-col rounded-xl border border-[var(--border)] bg-[var(--bg-card)] overflow-hidden min-h-0">
              {/* Preview Header */}
              <div className="px-3.5 py-2 border-b border-[var(--border)] bg-[var(--panel)] flex items-center justify-between shrink-0 select-none">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fg)] truncate">
                  <Eye size={13} className="text-[var(--accent)] shrink-0" />
                  <span>{t('subtitles.trackPreviewTitle', 'Podgląd zawartości ścieżki')}</span>
                  {selectedTrack && (
                    <span className="text-[11px] font-mono text-[var(--fg-dim)] font-normal truncate">
                      ({selectedTrack.language.toUpperCase()} • {selectedTrack.codec_name})
                    </span>
                  )}
                </div>

                {currentPreview && !currentPreview.isGraphic && currentPreview.totalLines > 0 && (
                  <span className="text-[11px] font-mono font-medium px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)] shrink-0">
                    {t('subtitles.totalTrackLines', { count: currentPreview.totalLines })}
                  </span>
                )}
              </div>

              {/* Preview Body */}
              <div className="flex-1 p-3 overflow-y-auto text-xs font-mono select-text bg-[var(--bg)] flex flex-col">
                {isLoadingPreview ? (
                  <div className="flex-1 flex flex-col items-center justify-center gap-2 py-8 text-[var(--fg-dim)]">
                    <Loader2 size={20} className="animate-spin text-[var(--accent)]" />
                    <span className="text-xs">{t('subtitles.loadingPreview', 'Wczytywanie próbki dialogów...')}</span>
                  </div>
                ) : currentPreview?.isGraphic ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-3">
                    <div className="w-12 h-12 rounded-xl flex items-center justify-center bg-amber-500/10 border border-amber-500/30 text-amber-400">
                      <AlertTriangle size={24} />
                    </div>
                    <div className="flex flex-col gap-1 max-w-sm">
                      <h4 className="font-bold text-xs text-[var(--fg-heading)]">Napisy graficzne (PGS / VobSub)</h4>
                      <p className="text-[11px] text-[var(--fg-dim)] leading-relaxed">
                        {t('subtitles.graphicSubtitleNotice')}
                      </p>
                    </div>
                  </div>
                ) : currentPreview?.sampleEntries && currentPreview.sampleEntries.length > 0 ? (
                  <div className="flex flex-col gap-1">
                    {currentPreview.sampleEntries.map((entry, idx) => (
                      <div
                        key={entry.index}
                        className={`flex items-start gap-2 py-1 px-2 rounded transition-colors ${
                          idx % 2 === 0 ? 'bg-transparent' : 'bg-[var(--control-bg)]/25'
                        }`}
                      >
                        <span className="text-[var(--fg-dim)] select-none w-5 text-right shrink-0 text-[11px]">
                          {idx + 1}.
                        </span>
                        <span className="text-[10px] text-[var(--accent)] select-none px-1 rounded bg-[var(--control-bg)] shrink-0 mt-0.5">
                          {entry.start_time.split(',')[0]}
                        </span>
                        <span className="text-[var(--fg)] break-words whitespace-pre-wrap flex-1 text-xs">
                          {entry.original_text.replace(/\r?\n/g, ' ')}
                        </span>
                      </div>
                    ))}

                    <div className="mt-3 pt-2 border-t border-[var(--border)] text-[10.5px] text-[var(--fg-dim)] text-center select-none">
                      {t('subtitles.previewLinesCount', {
                        shown: currentPreview.sampleEntries.length,
                        total: currentPreview.totalLines,
                      })}
                    </div>
                  </div>
                ) : currentPreview?.error ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-4 gap-2 text-red-400">
                    <AlertCircle size={20} />
                    <span className="text-xs">{currentPreview.error}</span>
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-[var(--fg-dim)] text-xs select-none">
                    {t('subtitles.selectTrackToPreview', 'Wybierz ścieżkę, aby zobaczyć podgląd dialogów')}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Global Error Banner */}
        {errorMessage && (
          <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-xs text-red-400 flex items-start gap-2">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}
      </div>
    </Modal>
  );
};
