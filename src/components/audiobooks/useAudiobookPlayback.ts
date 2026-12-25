import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api/tauri';
import { isSegmentReady } from '../../services/audiobookHelpers';
import type { AudiobookProject } from '../../types';

export interface PlaybackQueueItem {
  chapterId: string;
  chapterTitle: string;
  segmentId: string;
  segmentIndex: number;
  audioFile: string;
  pauseAfterMs: number;
  previewText: string;
}

export interface UseAudiobookPlaybackParams {
  projectRef: React.MutableRefObject<AudiobookProject | null>;
  onActivateChapter?: (chapterId: string) => void;
}

function buildPlaylist(project: AudiobookProject, startChapterId?: string, startSegmentId?: string): {
  items: PlaybackQueueItem[];
  startIdx: number;
} {
  const items: PlaybackQueueItem[] = [];
  let startIdx = 0;
  let foundStart = false;

  for (const ch of project.chapters) {
    if (!ch.included && ch.id !== startChapterId) continue;
    for (let i = 0; i < ch.segments.length; i++) {
      const seg = ch.segments[i];
      if (!isSegmentReady(seg) || !seg.audioFile) continue;
      if (
        !foundStart &&
        startChapterId &&
        ch.id === startChapterId &&
        (!startSegmentId || seg.id === startSegmentId)
      ) {
        startIdx = items.length;
        foundStart = true;
      }
      const isLast = i + 1 === ch.segments.length;
      items.push({
        chapterId: ch.id,
        chapterTitle: ch.title,
        segmentId: seg.id,
        segmentIndex: seg.index,
        audioFile: seg.audioFile,
        pauseAfterMs: isLast ? ch.pauseAfterMs : seg.pauseAfterMs,
        previewText: seg.text.slice(0, 72),
      });
    }
  }
  return { items, startIdx };
}

export function useAudiobookPlayback({
  projectRef,
  onActivateChapter,
}: UseAudiobookPlaybackParams) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pauseTimerRef = useRef<number | null>(null);
  const boundaryStopTimerRef = useRef<number | null>(null);
  const boundaryRef = useRef<{
    secondSegmentId: string;
    secondAudioPath: string;
    pauseAfterMs: number;
  } | null>(null);
  const playlistRef = useRef<PlaybackQueueItem[]>([]);
  const playlistIdxRef = useRef<number>(-1);
  const autoAdvanceRef = useRef<boolean>(false);
  const rateRef = useRef<number>(1.0);
  const playAtIndexRef = useRef<(idx: number) => Promise<void>>(async () => {});

  const [playingSegmentId, setPlayingSegmentId] = useState<string | null>(null);
  const [playingAudioFile, setPlayingAudioFile] = useState<string | null>(null);
  const [playingChapterTitle, setPlayingChapterTitle] = useState<string>('');
  const [playingPreviewText, setPlayingPreviewText] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isContinuous, setIsContinuous] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRateState] = useState(1.0);
  const [queuePos, setQueuePos] = useState(0);
  const [queueLen, setQueueLen] = useState(0);

  const clearPauseTimer = useCallback(() => {
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (boundaryStopTimerRef.current !== null) {
      window.clearTimeout(boundaryStopTimerRef.current);
      boundaryStopTimerRef.current = null;
    }
    boundaryRef.current = null;
  }, []);

  const stopPlayback = useCallback(() => {
    clearPauseTimer();
    autoAdvanceRef.current = false;
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    playlistRef.current = [];
    playlistIdxRef.current = -1;
    setIsPlaying(false);
    setIsContinuous(false);
    setPlayingSegmentId(null);
    setPlayingAudioFile(null);
    setPlayingChapterTitle('');
    setPlayingPreviewText('');
    setCurrentTime(0);
    setDuration(0);
    setQueuePos(0);
    setQueueLen(0);
  }, [clearPauseTimer]);

  const ensureAudioElement = useCallback(() => {
    if (audioRef.current) return audioRef.current;
    const el = new Audio();
    el.preload = 'auto';
    el.playbackRate = rateRef.current;
    el.addEventListener('timeupdate', () => {
      setCurrentTime(el.currentTime || 0);
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDuration(el.duration);
      }
    });
    el.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDuration(el.duration);
      }
    });
    el.addEventListener('play', () => setIsPlaying(true));
    el.addEventListener('pause', () => {
      if (!el.ended) setIsPlaying(false);
    });
    el.addEventListener('ended', () => {
      setIsPlaying(false);
      if (boundaryRef.current) {
        const nextBoundary = boundaryRef.current;
        boundaryRef.current = null;
        const delayMs = Math.min(3000, Math.max(0, Math.round(nextBoundary.pauseAfterMs / rateRef.current)));
        if (pauseTimerRef.current !== null) window.clearTimeout(pauseTimerRef.current);
        pauseTimerRef.current = window.setTimeout(() => {
          void (async () => {
            try {
              const dataUrl = await api.readDubbingAudioDataUrl(nextBoundary.secondAudioPath);
              if (!dataUrl || !audioRef.current) return;
              const secondEl = audioRef.current;
              setPlayingSegmentId(nextBoundary.secondSegmentId);
              setPlayingAudioFile(nextBoundary.secondAudioPath);
              secondEl.src = dataUrl;
              secondEl.playbackRate = rateRef.current;
              await secondEl.play();
              if (boundaryStopTimerRef.current !== null) window.clearTimeout(boundaryStopTimerRef.current);
              boundaryStopTimerRef.current = window.setTimeout(() => {
                stopPlayback();
              }, Math.round(2200 / rateRef.current));
            } catch {
              stopPlayback();
            }
          })();
        }, delayMs);
        return;
      }
      if (!autoAdvanceRef.current) {
        setPlayingSegmentId(null);
        return;
      }
      const nextIdx = playlistIdxRef.current + 1;
      const currentItem = playlistRef.current[playlistIdxRef.current];
      if (nextIdx >= playlistRef.current.length) {
        stopPlayback();
        return;
      }
      const delayMs = Math.min(2500, Math.max(80, Math.round((currentItem?.pauseAfterMs ?? 250) / rateRef.current)));
      clearPauseTimer();
      pauseTimerRef.current = window.setTimeout(() => {
        void playAtIndexRef.current(nextIdx);
      }, delayMs);
    });
    audioRef.current = el;
    return el;
  }, [clearPauseTimer, stopPlayback]);

  const playAtIndex = useCallback(
    async (idx: number) => {
      const item = playlistRef.current[idx];
      if (!item) {
        stopPlayback();
        return;
      }
      clearPauseTimer();
      playlistIdxRef.current = idx;
      setQueuePos(idx + 1);
      setQueueLen(playlistRef.current.length);
      setPlayingSegmentId(item.segmentId);
      setPlayingAudioFile(item.audioFile);
      setPlayingChapterTitle(item.chapterTitle);
      setPlayingPreviewText(item.previewText);
      setCurrentTime(0);
      setDuration(0);
      onActivateChapter?.(item.chapterId);

      try {
        const dataUrl = await api.readDubbingAudioDataUrl(item.audioFile);
        if (!dataUrl || playlistIdxRef.current !== idx) {
          if (playlistIdxRef.current === idx && autoAdvanceRef.current) {
            void playAtIndexRef.current(idx + 1);
          }
          return;
        }
        const el = ensureAudioElement();
        el.src = dataUrl;
        el.playbackRate = rateRef.current;
        await el.play();
      } catch {
        if (autoAdvanceRef.current && playlistIdxRef.current === idx) {
          void playAtIndexRef.current(idx + 1);
        } else {
          setIsPlaying(false);
        }
      }
    },
    [clearPauseTimer, ensureAudioElement, onActivateChapter, stopPlayback]
  );

  useEffect(() => {
    playAtIndexRef.current = playAtIndex;
  }, [playAtIndex]);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  const playSegment = useCallback(
    async (segmentId: string, audioPath: string) => {
      clearPauseTimer();
      autoAdvanceRef.current = false;
      setIsContinuous(false);
      const current = projectRef.current;
      let chTitle = '';
      let preview = '';
      if (current) {
        for (const ch of current.chapters) {
          const found = ch.segments.find((s) => s.id === segmentId);
          if (found) {
            chTitle = ch.title;
            preview = found.text.slice(0, 72);
            break;
          }
        }
      }
      playlistRef.current = [
        {
          chapterId: '',
          chapterTitle: chTitle,
          segmentId,
          segmentIndex: 0,
          audioFile: audioPath,
          pauseAfterMs: 0,
          previewText: preview,
        },
      ];
      playlistIdxRef.current = 0;
      setQueuePos(1);
      setQueueLen(1);
      setPlayingSegmentId(segmentId);
      setPlayingAudioFile(audioPath);
      setPlayingChapterTitle(chTitle);
      setPlayingPreviewText(preview);
      setCurrentTime(0);
      setDuration(0);

      try {
        const dataUrl = await api.readDubbingAudioDataUrl(audioPath);
        if (!dataUrl) return;
        const el = ensureAudioElement();
        el.src = dataUrl;
        el.playbackRate = rateRef.current;
        await el.play();
      } catch {
        setIsPlaying(false);
      }
    },
    [clearPauseTimer, ensureAudioElement, projectRef]
  );

  const playBoundary = useCallback(
    async (
      firstSegmentId: string,
      firstAudioPath: string,
      pauseAfterMs: number,
      secondSegmentId: string,
      secondAudioPath: string
    ) => {
      clearPauseTimer();
      autoAdvanceRef.current = false;
      setIsContinuous(false);
      boundaryRef.current = { secondSegmentId, secondAudioPath, pauseAfterMs };
      setQueuePos(1);
      setQueueLen(2);
      setPlayingSegmentId(firstSegmentId);
      setPlayingAudioFile(firstAudioPath);
      setPlayingChapterTitle('Join Preview');
      setPlayingPreviewText(`Pause: ${pauseAfterMs} ms`);
      setCurrentTime(0);
      setDuration(0);

      try {
        const dataUrl = await api.readDubbingAudioDataUrl(firstAudioPath);
        if (!dataUrl) {
          boundaryRef.current = null;
          return;
        }
        const el = ensureAudioElement();
        el.src = dataUrl;
        el.playbackRate = rateRef.current;
        const seekTail = () => {
          if (Number.isFinite(el.duration) && el.duration > 2.2) {
            el.currentTime = Math.max(0, el.duration - 2.0);
          }
        };
        if (el.readyState >= 1) {
          seekTail();
        } else {
          el.addEventListener('loadedmetadata', seekTail, { once: true });
        }
        await el.play();
      } catch {
        boundaryRef.current = null;
        setIsPlaying(false);
      }
    },
    [clearPauseTimer, ensureAudioElement]
  );

  const playFromChapter = useCallback(
    (chapterId: string, startSegmentId?: string) => {
      const current = projectRef.current;
      if (!current) return;
      const { items, startIdx } = buildPlaylist(current, chapterId, startSegmentId);
      if (items.length === 0) return;
      autoAdvanceRef.current = true;
      setIsContinuous(true);
      playlistRef.current = items;
      void playAtIndex(startIdx);
    },
    [playAtIndex, projectRef]
  );

  const togglePlayPause = useCallback(() => {
    const el = audioRef.current;
    if (!el || !el.src) return;
    clearPauseTimer();
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [clearPauseTimer]);

  const seek = useCallback((seconds: number) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(seconds)) return;
    el.currentTime = Math.max(0, Math.min(el.duration || seconds, seconds));
    setCurrentTime(el.currentTime);
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    const clamped = Math.max(0.5, Math.min(2.5, rate));
    rateRef.current = clamped;
    setPlaybackRateState(clamped);
    if (audioRef.current) {
      audioRef.current.playbackRate = clamped;
    }
  }, []);

  const skipPrev = useCallback(() => {
    if (playlistRef.current.length === 0) return;
    const prevIdx = Math.max(0, playlistIdxRef.current - 1);
    void playAtIndex(prevIdx);
  }, [playAtIndex]);

  const skipNext = useCallback(() => {
    if (playlistRef.current.length === 0) return;
    const nextIdx = playlistIdxRef.current + 1;
    if (nextIdx < playlistRef.current.length) {
      void playAtIndex(nextIdx);
    } else {
      stopPlayback();
    }
  }, [playAtIndex, stopPlayback]);

  return {
    playingSegmentId,
    playingAudioFile,
    playingChapterTitle,
    playingPreviewText,
    isPlaying,
    isContinuous,
    currentTime,
    duration,
    playbackRate,
    queuePos,
    queueLen,
    playSegment,
    playBoundary,
    playFromChapter,
    togglePlayPause,
    seek,
    setPlaybackRate,
    skipPrev,
    skipNext,
    stopPlayback,
  };
}
