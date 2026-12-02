import test from 'node:test';
import assert from 'node:assert/strict';
import type { MicLevelTester, MicLevelTestStartOptions } from '../utils/audioCaptureSession.ts';
import { runMicLevelTestToggle } from './useMicLevelTest.ts';

function createFakeTester(overrides?: {
  onStart?: (opts: MicLevelTestStartOptions) => Promise<void>;
}) {
  let started = false;
  let stoppedCount = 0;
  let cancelledCount = 0;
  let lastStartOpts: MicLevelTestStartOptions | null = null;

  const tester: MicLevelTester & {
    getCounts: () => { stopped: number; cancelled: number };
    triggerLevel: (v: number) => void;
    triggerTimeout: () => void;
  } = {
    start: async (opts) => {
      lastStartOpts = opts;
      if (overrides?.onStart) {
        await overrides.onStart(opts);
      }
      started = true;
      return 'native';
    },
    stop: async () => {
      started = false;
      stoppedCount += 1;
    },
    cancel: () => {
      started = false;
      cancelledCount += 1;
    },
    isActive: () => started,
    getCounts: () => ({ stopped: stoppedCount, cancelled: cancelledCount }),
    triggerLevel: (v) => lastStartOpts?.onLevel(v),
    triggerTimeout: () => lastStartOpts?.onTimeout?.(),
  };

  return tester;
}

test('runMicLevelTestToggle starts, forwards levels, handles timeout, and stops cleanly', async () => {
  const tester = createFakeTester();
  let isTesting = false;
  let volume = 0;
  let startCount = 0;
  let timeoutCount = 0;
  let stopCount = 0;

  await runMicLevelTestToggle({
    isTesting,
    getTester: () => tester,
    deviceId: 'mic-1',
    preferNative: true,
    timeoutMs: 4000,
    stopMode: 'stop',
    setTesting: (v) => {
      isTesting = v;
    },
    setVolume: (v) => {
      volume = v;
    },
    onStart: () => {
      startCount += 1;
    },
    onTimeout: () => {
      timeoutCount += 1;
    },
    onStopped: () => {
      stopCount += 1;
    },
  });

  assert.equal(isTesting, true);
  assert.equal(startCount, 1);
  tester.triggerLevel(72);
  assert.equal(volume, 72);

  // Stopping while active uses stopMode: 'stop' and resets volume to 0.
  await runMicLevelTestToggle({
    isTesting,
    getTester: () => tester,
    timeoutMs: 4000,
    stopMode: 'stop',
    setTesting: (v) => {
      isTesting = v;
    },
    setVolume: (v) => {
      volume = v;
    },
    onStopped: () => {
      stopCount += 1;
    },
  });
  assert.equal(isTesting, false);
  assert.equal(volume, 0);
  assert.equal(stopCount, 1);
  assert.deepEqual(tester.getCounts(), { stopped: 1, cancelled: 0 });

  // Timeout resets testing state and volume.
  await runMicLevelTestToggle({
    isTesting: false,
    getTester: () => tester,
    timeoutMs: 4000,
    setTesting: (v) => {
      isTesting = v;
    },
    setVolume: (v) => {
      volume = v;
    },
    onTimeout: () => {
      timeoutCount += 1;
    },
  });
  tester.triggerLevel(40);
  tester.triggerTimeout();
  assert.equal(isTesting, false);
  assert.equal(volume, 0);
  assert.equal(timeoutCount, 1);
});

test('runMicLevelTestToggle resets state and calls onError when start rejects', async () => {
  const tester = createFakeTester({
    onStart: async () => {
      throw new Error('Mic permission denied');
    },
  });
  let isTesting = false;
  let volume = 50;
  let capturedError: unknown = null;

  await runMicLevelTestToggle({
    isTesting: false,
    getTester: () => tester,
    timeoutMs: 20000,
    setTesting: (v) => {
      isTesting = v;
    },
    setVolume: (v) => {
      volume = v;
    },
    onError: (err) => {
      capturedError = err;
    },
  });

  assert.equal(isTesting, false);
  assert.equal(volume, 0);
  assert.match(String(capturedError), /Mic permission denied/);
});
