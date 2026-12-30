import React, { useEffect, useState } from 'react';
import { Pause, Play, SkipBack, SkipForward, Square } from 'lucide-react';
import { api } from '../../api/tauri';
import { useTranslation } from '../../i18n';

export interface AudiobookMiniPlayerProps {
  chapterTitle: string;
  previewText: string;
  audioPath?: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  queuePos: number;
  queueLen: number;
  onTogglePlayPause: () => void;
  onSeek: (seconds: number) => void;
  onChangeRate: (rate: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onStop: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2];

function formatClock(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const AudiobookMiniPlayer: React.FC<AudiobookMiniPlayerProps> = ({
  chapterTitle,
  previewText,
  audioPath,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  queuePos,
  queueLen,
  onTogglePlayPause,
  onSeek,
  onChangeRate,
  onPrev,
  onNext,
  onStop,
}) => {
  const { t } = useTranslation();
  const maxDur = duration > 0 ? duration : 1;
  const [loadedPeaks, setLoadedPeaks] = useState<{ path: string; peaks: number[] } | null>(null);

  useEffect(() => {
    const cleanPath = audioPath?.trim();
    if (!cleanPath) return;
    let cancelled = false;
    void api
      .getAudioWaveformPeaks(cleanPath, 96)
      .then((res) => {
        if (!cancelled && Array.isArray(res?.peaks) && res.peaks.length > 0) {
          setLoadedPeaks({ path: cleanPath, peaks: res.peaks });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [audioPath]);

  const peaks = audioPath && loadedPeaks?.path === audioPath ? loadedPeaks.peaks : null;
  const progressRatio = Math.max(0, Math.min(1, currentTime / maxDur));

  return (
    <div
      data-testid="audiobook-mini-player"
      className="shrink-0 border-t border-[var(--border)] bg-[var(--panel)] px-3 py-2 flex flex-wrap items-center gap-3 text-[11px]"
    >
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          disabled={queuePos <= 1}
          onClick={onPrev}
          title={t('audiobooks.player.prev', { defaultValue: 'Previous segment' })}
          className="h-7 w-7 rounded-md border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] flex items-center justify-center disabled:opacity-40 cursor-pointer"
        >
          <SkipBack size={12} />
        </button>
        <button
          type="button"
          onClick={onTogglePlayPause}
          title={
            isPlaying
              ? t('audiobooks.player.pause', { defaultValue: 'Pause' })
              : t('audiobooks.player.play', { defaultValue: 'Play' })
          }
          className="h-7 w-7 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] flex items-center justify-center cursor-pointer"
        >
          {isPlaying ? <Pause size={12} /> : <Play size={12} />}
        </button>
        <button
          type="button"
          disabled={queuePos >= queueLen}
          onClick={onNext}
          title={t('audiobooks.player.next', { defaultValue: 'Next segment' })}
          className="h-7 w-7 rounded-md border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] flex items-center justify-center disabled:opacity-40 cursor-pointer"
        >
          <SkipForward size={12} />
        </button>
        <button
          type="button"
          onClick={onStop}
          title={t('audiobooks.stop', { defaultValue: 'Stop' })}
          className="h-7 w-7 rounded-md border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--c-errored)] flex items-center justify-center cursor-pointer"
        >
          <Square size={11} />
        </button>
      </div>

      <div className="flex flex-col min-w-[140px] max-w-[260px] shrink-0">
        <span className="font-semibold text-[var(--fg-heading)] truncate">
          {chapterTitle}
          {queueLen > 1 && (
            <span className="ms-1.5 font-normal text-[var(--fg-dim)] tabular-nums">
              {queuePos}/{queueLen}
            </span>
          )}
        </span>
        <span className="text-[10.5px] text-[var(--fg-dim)] truncate">{previewText}</span>
      </div>

      <div className="flex-1 min-w-[160px] flex items-center gap-2">
        <span className="tabular-nums text-[var(--fg-dim)] w-9 text-end">
          {formatClock(currentTime)}
        </span>
        {peaks ? (
          <button
            type="button"
            dir="ltr"
            data-testid="audiobook-mini-player-waveform"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return;
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              onSeek(ratio * maxDur);
            }}
            aria-label={t('audiobooks.player.seek', { defaultValue: 'Seek playback position' })}
            className="flex-1 h-7 rounded-md bg-[var(--control-bg)]/60 border border-[var(--border)] px-1 flex items-center cursor-pointer overflow-hidden"
          >
            <svg
              viewBox={`0 0 ${peaks.length * 4} 24`}
              preserveAspectRatio="none"
              className="w-full h-5"
              aria-hidden="true"
            >
              {peaks.map((amp, idx) => {
                const h = Math.max(2, Math.round((amp / 255) * 22));
                const played = idx / peaks.length <= progressRatio;
                return (
                  <rect
                    key={idx}
                    x={idx * 4 + 0.5}
                    y={(24 - h) / 2}
                    width={2.5}
                    height={h}
                    rx={1}
                    fill={played ? 'var(--accent)' : 'var(--border-strong)'}
                  />
                );
              })}
            </svg>
          </button>
        ) : (
          <input
            type="range"
            min={0}
            max={maxDur}
            step={0.1}
            value={Math.min(currentTime, maxDur)}
            onChange={(e) => onSeek(Number(e.target.value))}
            className="flex-1 accent-[var(--accent)]"
            aria-label={t('audiobooks.player.seek', { defaultValue: 'Seek playback position' })}
          />
        )}
        <span className="tabular-nums text-[var(--fg-dim)] w-9">
          {formatClock(duration)}
        </span>
      </div>

      <label className="flex items-center gap-1 text-[var(--fg-dim)] shrink-0">
        <select
          value={playbackRate}
          onChange={(e) => onChangeRate(Number(e.target.value))}
          aria-label={t('audiobooks.player.speed', { defaultValue: 'Playback speed' })}
          className="h-7 px-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[11px] tabular-nums"
        >
          {SPEED_OPTIONS.map((r) => (
            <option key={r} value={r}>
              {r}x
            </option>
          ))}
        </select>
      </label>
    </div>
  );
};
