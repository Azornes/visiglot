import { useState, useEffect } from 'react';
import { Film, X, Check, Loader2, FileText, AlertCircle } from 'lucide-react';
import { api } from '../../api/tauri';
import { open } from '@tauri-apps/plugin-dialog';
import type { SubtitleTrackInfo } from '../../types';

interface VideoExtractDialogProps {
  isOpen: boolean;
  onClose: () => void;
  initialVideoPath?: string | null;
  onSubtitlesExtracted: (subPath: string) => void;
}

export const VideoExtractDialog = ({
  isOpen,
  onClose,
  initialVideoPath,
  onSubtitlesExtracted,
}: VideoExtractDialogProps) => {
  const [videoPath, setVideoPath] = useState<string>(initialVideoPath || '');
  const [tracks, setTracks] = useState<SubtitleTrackInfo[]>([]);
  const [selectedTrackIndex, setSelectedTrackIndex] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (initialVideoPath) {
      setVideoPath(initialVideoPath);
      loadTracks(initialVideoPath);
    }
  }, [initialVideoPath]);

  const loadTracks = async (filePath: string) => {
    if (!filePath) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const result = await api.listVideoSubtitleTracks(filePath);
      setTracks(result);
      if (result.length > 0) {
        setSelectedTrackIndex(result[0].track_index);
      } else {
        setErrorMessage('W tym pliku wideo nie wykryto żadnych wbudowanych ścieżek napisów.');
      }
    } catch (err: unknown) {
      setErrorMessage(`Błąd skanowania wideo (FFmpeg): ${err}`);
      setTracks([]);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePickVideo = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: 'Pliki wideo z napisami',
            extensions: ['mkv', 'mp4', 'webm', 'avi', 'mov'],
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

  const handleExtract = async () => {
    if (!videoPath || tracks.length === 0) return;
    setIsExtracting(true);
    setErrorMessage(null);

    try {
      const extractedPath = await api.extractVideoSubtitles(videoPath, selectedTrackIndex);
      onSubtitlesExtracted(extractedPath);
      onClose();
    } catch (err: unknown) {
      setErrorMessage(`Błąd wyodrębniania napisów: ${err}`);
    } finally {
      setIsExtracting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-xl shadow-2xl max-w-lg w-full overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--border)] bg-[var(--bg-header)]">
          <div className="flex items-center gap-2">
            <Film size={15} color="var(--accent)" />
            <h3 className="text-sm font-semibold text-[var(--fg)]">
              Wyodrębnij napisy z pliku wideo (FFmpeg)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn"
            style={{ width: '26px', height: '26px' }}
          >
            <X size={14} />
          </button>
        </div>

        {/* Body */}
        <div className="p-3.5 flex flex-col gap-2.5">
          <div className="form-group">
            <label className="form-label text-xs">Ścieżka pliku wideo (MKV, MP4):</label>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={videoPath}
                placeholder="Wybierz plik wideo..."
                className="form-input text-xs font-mono flex-1 truncate"
              />
              <button
                type="button"
                onClick={handlePickVideo}
                className="btn-secondary text-xs px-3 py-1.5 flex items-center gap-1.5 whitespace-nowrap"
              >
                <Film size={13} />
                <span>Przeglądaj...</span>
              </button>
            </div>
          </div>

          {isLoading ? (
            <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-[var(--fg-dim)]">
              <Loader2 size={20} className="animate-spin text-[var(--accent)]" />
              <span>Skanowanie ścieżek napisów w kontenerze FFmpeg...</span>
            </div>
          ) : tracks.length > 0 ? (
            <div className="flex flex-col gap-2">
              <label className="form-label text-xs">
                Dostępne ścieżki napisów ({tracks.length}):
              </label>
              <div className="flex flex-col gap-1.5 max-h-52 overflow-y-auto pr-1">
                {tracks.map((t) => (
                  <label
                    key={t.track_index}
                    className={`flex items-center justify-between p-2.5 rounded-lg border text-xs cursor-pointer transition-all ${
                      selectedTrackIndex === t.track_index
                        ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)] font-semibold'
                        : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <input
                        type="radio"
                        name="subtitle_track"
                        checked={selectedTrackIndex === t.track_index}
                        onChange={() => setSelectedTrackIndex(t.track_index)}
                      />
                      <FileText size={14} color="var(--accent)" />
                      <span className="truncate">{t.display_name}</span>
                    </div>
                    <span className="text-[10.5px] uppercase font-mono px-2 py-0.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                      {t.codec_name}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          {errorMessage && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-xs text-red-400 flex items-start gap-2">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Action Footer */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={onClose}
              disabled={isExtracting}
              className="btn-secondary text-xs py-2 px-3"
            >
              Anuluj
            </button>
            <button
              type="button"
              onClick={handleExtract}
              disabled={tracks.length === 0 || isExtracting}
              className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5 font-bold"
            >
              {isExtracting ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Wyodrębnianie napisów...</span>
                </>
              ) : (
                <>
                  <Check size={14} />
                  <span>Wyodrębnij i Załaduj</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
