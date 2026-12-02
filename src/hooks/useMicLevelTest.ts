import { useCallback, useEffect, useRef, useState } from 'react';
import type { MicLevelTester } from '../utils/audioCaptureSession.ts';

export interface MicLevelTestToggleParams {
  isTesting: boolean;
  getTester: () => MicLevelTester;
  deviceId?: string;
  preferNative?: boolean;
  timeoutMs: number;
  stopMode?: 'stop' | 'cancel';
  setTesting: (testing: boolean) => void;
  setVolume: (vol: number) => void;
  onBeforeStart?: () => Promise<void> | void;
  onStart?: () => void;
  onStopped?: () => void;
  onTimeout?: () => void;
  onNativeFallback?: (err: unknown) => void;
  onError?: (err: unknown) => void;
}

/**
 * Pure state-transition runner for toggling microphone level testing,
 * supporting both graceful stop (`stopMode: 'stop'`) and immediate cancel (`stopMode: 'cancel'`).
 */
export async function runMicLevelTestToggle(params: MicLevelTestToggleParams): Promise<void> {
  const {
    isTesting,
    getTester,
    deviceId,
    preferNative = true,
    timeoutMs,
    stopMode = 'cancel',
    setTesting,
    setVolume,
    onBeforeStart,
    onStart,
    onStopped,
    onTimeout,
    onNativeFallback,
    onError,
  } = params;

  const tester = getTester();

  if (isTesting) {
    if (stopMode === 'stop') {
      await tester.stop();
    } else {
      tester.cancel();
    }
    setTesting(false);
    setVolume(0);
    onStopped?.();
    return;
  }

  try {
    if (onBeforeStart) {
      await onBeforeStart();
    }
    setTesting(true);
    setVolume(0);
    onStart?.();

    await tester.start({
      deviceId,
      preferNative,
      timeoutMs,
      onLevel: (vol) => setVolume(vol),
      onNativeFallback,
      onTimeout: () => {
        setTesting(false);
        setVolume(0);
        onTimeout?.();
      },
    });
  } catch (err) {
    setTesting(false);
    setVolume(0);
    onError?.(err);
  }
}

export interface UseMicLevelTestOptions {
  createTester: () => MicLevelTester;
  timeoutMs: number;
  stopMode?: 'stop' | 'cancel';
  onBeforeStart?: () => Promise<void> | void;
  onStart?: () => void;
  onStopped?: () => void;
  onTimeout?: () => void;
  onNativeFallback?: (err: unknown) => void;
  onError?: (err: unknown) => void;
}

/**
 * Shared React hook for live microphone level testing with automatic unmount cancellation.
 */
export function useMicLevelTest(options: UseMicLevelTestOptions) {
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [micVolume, setMicVolume] = useState(0);
  const testerRef = useRef<MicLevelTester | null>(null);
  const optionsRef = useRef(options);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  const getTester = useCallback(() => {
    if (!testerRef.current) {
      testerRef.current = optionsRef.current.createTester();
    }
    return testerRef.current;
  }, []);

  const stopMicTest = useCallback(() => {
    testerRef.current?.cancel();
    setIsTestingMic(false);
    setMicVolume(0);
  }, []);

  const toggleMicTest = useCallback(
    async (startParams?: { deviceId?: string; preferNative?: boolean }) => {
      const opts = optionsRef.current;
      await runMicLevelTestToggle({
        isTesting: isTestingMic,
        getTester,
        deviceId: startParams?.deviceId,
        preferNative: startParams?.preferNative,
        timeoutMs: opts.timeoutMs,
        stopMode: opts.stopMode,
        setTesting: setIsTestingMic,
        setVolume: setMicVolume,
        onBeforeStart: opts.onBeforeStart,
        onStart: opts.onStart,
        onStopped: opts.onStopped,
        onTimeout: opts.onTimeout,
        onNativeFallback: opts.onNativeFallback,
        onError: opts.onError,
      });
    },
    [getTester, isTestingMic]
  );

  useEffect(() => {
    return () => {
      testerRef.current?.cancel();
    };
  }, []);

  return {
    isTestingMic,
    micVolume,
    stopMicTest,
    toggleMicTest,
  };
}
