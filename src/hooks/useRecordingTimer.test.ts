import test from 'node:test';
import assert from 'node:assert/strict';
import { createIntervalTimerController } from './useRecordingTimer.ts';

test('createIntervalTimerController replaces existing timer and cleans up on stop', () => {
  let nextId = 1;
  const cleared: number[] = [];
  const callbacks = new Map<number, () => void>();

  const ctrl = createIntervalTimerController({
    setIntervalFn: (fn) => {
      const id = nextId++;
      callbacks.set(id, fn);
      return id;
    },
    clearIntervalFn: (id) => {
      cleared.push(id);
      callbacks.delete(id);
    },
  });

  let ticks = 0;
  ctrl.start(() => {
    ticks += 1;
  });
  assert.equal(ctrl.isRunning(), true);
  callbacks.get(1)?.();
  assert.equal(ticks, 1);

  // Starting again must clear the previous interval before registering a new one.
  ctrl.start(() => {
    ticks += 10;
  });
  assert.deepEqual(cleared, [1]);
  assert.equal(ctrl.isRunning(), true);
  callbacks.get(2)?.();
  assert.equal(ticks, 11);

  ctrl.stop();
  assert.deepEqual(cleared, [1, 2]);
  assert.equal(ctrl.isRunning(), false);

  // Calling stop repeatedly is a safe no-op.
  ctrl.stop();
  assert.deepEqual(cleared, [1, 2]);
});
