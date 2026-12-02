import { useCallback, useEffect, useRef, useState } from 'react';

export interface IntervalTimerApi {
  setIntervalFn: (fn: () => void, ms: number) => number;
  clearIntervalFn: (id: number) => void;
}

export interface IntervalTimerController {
  start: (onTick: () => void, intervalMs?: number) => void;
  stop: () => void;
  isRunning: () => boolean;
}

/**
 * Pure interval timer controller for recording duration counters, decoupled from React
 * so start/stop/replace/unmount lifecycle transitions can be tested deterministically.
 */
export function createIntervalTimerController(
  api: IntervalTimerApi = {
    setIntervalFn: (fn, ms) => window.setInterval(fn, ms),
    clearIntervalFn: (id) => window.clearInterval(id),
  }
): IntervalTimerController {
  let activeId: number | null = null;

  const stop = () => {
    if (activeId !== null) {
      api.clearIntervalFn(activeId);
      activeId = null;
    }
  };

  const start = (onTick: () => void, intervalMs = 1000) => {
    stop();
    activeId = api.setIntervalFn(onTick, intervalMs);
  };

  const isRunning = () => activeId !== null;

  return { start, stop, isRunning };
}

/**
 * Shared recording duration timer hook with automatic cleanup on unmount.
 */
export function useRecordingTimer() {
  const [seconds, setSeconds] = useState(0);
  const controllerRef = useRef<IntervalTimerController | null>(null);

  const getController = useCallback(() => {
    if (!controllerRef.current) {
      controllerRef.current = createIntervalTimerController();
    }
    return controllerRef.current;
  }, []);

  const stopTimer = useCallback(() => {
    controllerRef.current?.stop();
  }, []);

  const resetTimer = useCallback(() => {
    controllerRef.current?.stop();
    setSeconds(0);
  }, []);

  const startTimer = useCallback(
    (onTick?: (nextSeconds: number) => void) => {
      setSeconds(0);
      getController().start(() => {
        setSeconds((prev) => {
          const next = prev + 1;
          onTick?.(next);
          return next;
        });
      }, 1000);
    },
    [getController]
  );

  useEffect(() => {
    return () => {
      controllerRef.current?.stop();
    };
  }, []);

  return {
    seconds,
    setSeconds,
    startTimer,
    stopTimer,
    resetTimer,
  };
}
