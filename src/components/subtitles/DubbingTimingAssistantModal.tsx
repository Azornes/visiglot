import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock, Loader2, Play, Square, Wand2 } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import { Modal } from '../../shared-ui';
import {
  formatSubtitleTimestampMs,
  parseSubtitleTimestampMs,
} from '../../services/dubbingQualityReview';
import type { ForcedAlignItem, SubtitleEntry } from '../../types';

interface DubbingTimingAssistantModalProps {
  entries: SubtitleEntry[];
  initialRowIndex: number;
  playingRowIndex: number | null;
  onPlayRowAudio: (index: number) => void;
  onStopAudio: () => void;
  onUpdateRowTiming: (index: number, startMs: number, endMs: number, startTime: string, endTime: string) => void;
  onClose: () => void;
}

export const DubbingTimingAssistantModal: React.FC<DubbingTimingAssistantModalProps> = ({
  entries,
  initialRowIndex,
  playingRowIndex,
  onPlayRowAudio,
  onStopAudio,
  onUpdateRowTiming,
  onClose,
}) => {
  const { t } = useTranslation();
  const [selectedIndex, setSelectedIndex] = useState<number>(
    initialRowIndex || entries[0]?.index || 1
  );
  const selectedEntry = useMemo(
    () => entries.find((e) => e.index === selectedIndex) ?? entries[0] ?? null,
    [entries, selectedIndex]
  );

  const [timingDraft, setTimingDraft] = useState<{
    index: number;
    start: string;
    end: string;
    status: string;
    isError: boolean;
  }>({
    index: selectedEntry?.index ?? 0,
    start: selectedEntry?.start_time ?? '',
    end: selectedEntry?.end_time ?? '',
    status: '',
    isError: false,
  });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wordAudioRef = useRef<HTMLAudioElement | null>(null);
  const [alignBusy, setAlignBusy] = useState(false);
  const [alignedWords, setAlignedWords] = useState<ForcedAlignItem[]>([]);
  const [alignError, setAlignError] = useState<string | null>(null);

  const handleRunWordAlign = async () => {
    const audioPath = selectedEntry?.audio_file?.trim();
    const text = (selectedEntry?.translated_text || selectedEntry?.original_text || '').trim();
    if (!audioPath || !text) return;
    setAlignBusy(true);
    setAlignError(null);
    setAlignedWords([]);
    try {
      const res = await api.alignAudio({
        backend: 'qwen3-forced-aligner',
        audioPath,
        text,
        modelPath: '',
        useGpu: true,
        autoReleaseModels: true,
      });
      setAlignedWords(res.items ?? []);
    } catch (err) {
      setAlignError(String(err));
    } finally {
      setAlignBusy(false);
    }
  };

  const handlePlayWordSlice = async (word: ForcedAlignItem) => {
    const audioPath = selectedEntry?.audio_file?.trim();
    if (!audioPath) return;
    try {
      if (wordAudioRef.current) {
        wordAudioRef.current.pause();
        wordAudioRef.current = null;
      }
      const dataUrl = await api.readDubbingAudioDataUrl(audioPath);
      const audio = new Audio(dataUrl);
      wordAudioRef.current = audio;
      audio.currentTime = Math.max(0, word.startTime);
      const stopAt = word.endTime + 0.08;
      audio.ontimeupdate = () => {
        if (audio.currentTime >= stopAt) {
          audio.pause();
        }
      };
      await audio.play();
    } catch {
      // ignore preview playback errors in non-audio environments
    }
  };

  const startInput =
    selectedEntry && timingDraft.index === selectedEntry.index
      ? timingDraft.start
      : selectedEntry?.start_time ?? '';
  const endInput =
    selectedEntry && timingDraft.index === selectedEntry.index
      ? timingDraft.end
      : selectedEntry?.end_time ?? '';
  const statusText =
    selectedEntry && timingDraft.index === selectedEntry.index ? timingDraft.status : '';
  const statusIsError =
    selectedEntry && timingDraft.index === selectedEntry.index ? timingDraft.isError : false;

  const selectRow = (entry: SubtitleEntry) => {
    setSelectedIndex(entry.index);
    setAlignedWords([]);
    setAlignError(null);
    setTimingDraft({
      index: entry.index,
      start: entry.start_time,
      end: entry.end_time,
      status: '',
      isError: false,
    });
  };

  // Render PCM waveform from audio data URL when available
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const accent =
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#d97757';
    const dim =
      getComputedStyle(document.documentElement).getPropertyValue('--border-strong').trim() || '#666';

    const drawBaseline = () => {
      ctx.strokeStyle = dim;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
    };

    drawBaseline();
    const audioPath = selectedEntry?.audio_file?.trim();
    if (!audioPath || typeof AudioContext === 'undefined') return;

    const controller = new AbortController();
    void (async () => {
      try {
        const dataUrl = await api.readDubbingAudioDataUrl(audioPath);
        if (controller.signal.aborted) return;
        const resp = await fetch(dataUrl);
        const arrayBuf = await resp.arrayBuffer();
        const audioCtx = new AudioContext();
        try {
          const decoded = await audioCtx.decodeAudioData(arrayBuf);
          if (controller.signal.aborted) return;
          const samples = decoded.getChannelData(0);
          const buckets = 140;
          const blockSize = Math.max(1, Math.floor(samples.length / buckets));
          ctx.clearRect(0, 0, w, h);
          drawBaseline();
          ctx.fillStyle = accent;
          const barW = Math.max(2, (w - buckets) / buckets);
          for (let b = 0; b < buckets; b += 1) {
            const start = b * blockSize;
            let peak = 0;
            for (let j = 0; j < blockSize && start + j < samples.length; j += 1) {
              const abs = Math.abs(samples[start + j]);
              if (abs > peak) peak = abs;
            }
            const barH = Math.max(3, peak * (h - 10));
            const x = b * (w / buckets);
            const y = (h - barH) / 2;
            ctx.fillRect(x, y, barW, barH);
          }
        } finally {
          await audioCtx.close().catch(() => {});
        }
      } catch {
        // Keep baseline canvas in environments without audio decoding
      }
    })();

    return () => {
      controller.abort();
    };
  }, [selectedEntry?.audio_file]);

  const commitTiming = (nextStartMs: number, nextEndMs: number) => {
    if (!selectedEntry) return;
    if (nextEndMs <= nextStartMs + 100) {
      setTimingDraft({
        index: selectedEntry.index,
        start: startInput,
        end: endInput,
        status: t('subtitles.dubbingTimingInvalidRange'),
        isError: true,
      });
      return;
    }
    const startTime = formatSubtitleTimestampMs(nextStartMs, selectedEntry.start_time);
    const endTime = formatSubtitleTimestampMs(nextEndMs, selectedEntry.end_time);
    onUpdateRowTiming(selectedEntry.index, nextStartMs, nextEndMs, startTime, endTime);
    setTimingDraft({
      index: selectedEntry.index,
      start: startTime,
      end: endTime,
      status: t('subtitles.dubbingTimingApplied'),
      isError: false,
    });
  };

  const handleApplyManual = () => {
    const startMs = parseSubtitleTimestampMs(startInput);
    const endMs = parseSubtitleTimestampMs(endInput);
    if (startMs === null || endMs === null) {
      if (selectedEntry) {
        setTimingDraft({
          index: selectedEntry.index,
          start: startInput,
          end: endInput,
          status: t('subtitles.dubbingTimingInvalidRange'),
          isError: true,
        });
      }
      return;
    }
    commitTiming(startMs, endMs);
  };

  const handleShiftBoth = (deltaMs: number) => {
    if (!selectedEntry) return;
    const nextStart = Math.max(0, selectedEntry.start_ms + deltaMs);
    const duration = Math.max(200, selectedEntry.end_ms - selectedEntry.start_ms);
    commitTiming(nextStart, nextStart + duration);
  };

  const handleFitSlotToAudio = () => {
    if (!selectedEntry?.audio_duration) return;
    const audioMs = Math.ceil(selectedEntry.audio_duration * 1000) + 80;
    commitTiming(selectedEntry.start_ms, selectedEntry.start_ms + Math.max(300, audioMs));
  };

  const isPlaying = Boolean(selectedEntry && playingRowIndex === selectedEntry.index);

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={t('subtitles.dubbingTimingAssistantTitle')}
      icon={<Clock size={17} className="text-[var(--accent)]" />}
      maxWidth="840px"
      bodyClassName="text-xs"
    >
      <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-3">
        <div className="border border-[var(--border)] rounded-lg bg-[var(--panel)] max-h-[380px] overflow-y-auto divide-y divide-[var(--border)]/50">
          {entries.map((entry) => {
            const active = selectedEntry?.index === entry.index;
            return (
              <button
                key={entry.index}
                type="button"
                onClick={() => selectRow(entry)}
                className={`w-full text-start px-2.5 py-2 transition cursor-pointer ${
                  active ? 'bg-[var(--accent)]/15 text-[var(--fg-heading)]' : 'hover:bg-[var(--panel-hover)]'
                }`}
              >
                <div className="flex items-center justify-between text-[10.5px] font-mono text-[var(--fg-dim)]">
                  <span>#{entry.index}</span>
                  <span>
                    {((entry.end_ms - entry.start_ms) / 1000).toFixed(2)}s
                    {entry.audio_duration ? ` / ${entry.audio_duration.toFixed(2)}s` : ''}
                  </span>
                </div>
                <div className="truncate text-[11px] font-medium">
                  {entry.translated_text || entry.original_text}
                </div>
              </button>
            );
          })}
        </div>

        {selectedEntry && (
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2 bg-[var(--panel)] border border-[var(--border)] rounded-lg p-2.5">
              <div className="min-w-0">
                <div className="font-semibold text-[var(--fg-heading)]">
                  #{selectedEntry.index} · {selectedEntry.speaker || 'Default'}
                </div>
                <div className="text-[11px] text-[var(--fg-dim)] mt-0.5 break-words">
                  {selectedEntry.translated_text || selectedEntry.original_text}
                </div>
              </div>
              <button
                type="button"
                disabled={!selectedEntry.audio_file}
                onClick={() => (isPlaying ? onStopAudio() : onPlayRowAudio(selectedEntry.index))}
                className="btn-secondary !py-1 !px-2.5 text-[11px] shrink-0 disabled:opacity-45"
              >
                {isPlaying ? <Square size={12} /> : <Play size={12} />}
                <span>{isPlaying ? t('subtitles.stopBtn') : t('subtitles.dubbingPlayAudioBtn')}</span>
              </button>
            </div>

            <canvas
              ref={canvasRef}
              width={540}
              height={88}
              className="w-full h-[88px] rounded-lg border border-[var(--border)] bg-[var(--control-bg)]"
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--fg-dim)]">
                  {t('subtitles.dubbingTimingStartLabel')}
                </span>
                <input
                  type="text"
                  value={startInput}
                  onChange={(e) =>
                    setTimingDraft({
                      index: selectedEntry.index,
                      start: e.target.value,
                      end: endInput,
                      status: statusText,
                      isError: statusIsError,
                    })
                  }
                  className="form-input text-xs w-full font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--fg-dim)]">
                  {t('subtitles.dubbingTimingEndLabel')}
                </span>
                <input
                  type="text"
                  value={endInput}
                  onChange={(e) =>
                    setTimingDraft({
                      index: selectedEntry.index,
                      start: startInput,
                      end: e.target.value,
                      status: statusText,
                      isError: statusIsError,
                    })
                  }
                  className="form-input text-xs w-full font-mono"
                />
              </label>
              <button
                type="button"
                onClick={handleApplyManual}
                className="btn-primary !py-1.5 !px-3 text-xs justify-center"
              >
                <Check size={13} />
                <span>{t('common.apply')}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleShiftBoth(-100)}
                className="btn-secondary !py-1 !px-2.5 text-[11px] font-mono"
              >
                −100 ms
              </button>
              <button
                type="button"
                onClick={() => handleShiftBoth(100)}
                className="btn-secondary !py-1 !px-2.5 text-[11px] font-mono"
              >
                +100 ms
              </button>
              <button
                type="button"
                disabled={!selectedEntry.audio_duration}
                onClick={handleFitSlotToAudio}
                className="btn-secondary !py-1 !px-2.5 text-[11px] disabled:opacity-45"
              >
                <Wand2 size={12} className="text-[var(--accent)]" />
                <span>{t('subtitles.dubbingFitSlotToAudioBtn')}</span>
              </button>
              <button
                type="button"
                disabled={alignBusy || !selectedEntry.audio_file}
                onClick={() => void handleRunWordAlign()}
                data-testid="timing-word-align-btn"
                className="btn-secondary !py-1 !px-2.5 text-[11px] inline-flex items-center gap-1 disabled:opacity-45"
              >
                {alignBusy && <Loader2 size={11} className="animate-spin" />}
                <span>
                  {t('subtitles.dubbingAlignWordsBtn', {
                    defaultValue: 'Align words',
                  })}
                </span>
              </button>
            </div>

            {alignError && (
              <div className="text-[10.5px] font-mono text-[var(--c-errored)]">{alignError}</div>
            )}

            {alignedWords.length > 0 && (
              <div
                data-testid="timing-aligned-words-strip"
                className="p-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] space-y-1.5"
              >
                <div className="text-[10px] text-[var(--fg-dim)]">
                  {t('subtitles.dubbingAlignWordsHint', {
                    defaultValue: 'Click any word to audition from its aligned timestamp:',
                  })}
                </div>
                <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                  {alignedWords.map((w, idx) => (
                    <button
                      key={`${w.text}-${idx}`}
                      type="button"
                      onClick={() => void handlePlayWordSlice(w)}
                      title={`${w.startTime.toFixed(2)}s – ${w.endTime.toFixed(2)}s`}
                      className="px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:border-[var(--accent)] hover:text-[var(--accent)] text-[10.5px] font-mono cursor-pointer transition-colors"
                    >
                      {w.text}{' '}
                      <span className="text-[9.5px] text-[var(--fg-dim)]">
                        {w.startTime.toFixed(2)}s
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {statusText && (
              <div
                role={statusIsError ? 'alert' : 'status'}
                className={`text-[11px] font-medium ${
                  statusIsError ? 'text-[var(--c-errored)]' : 'text-[var(--c-working)]'
                }`}
              >
                {statusText}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
