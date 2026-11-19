import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cancelPendingOcrTasks,
  completeActiveOcrTask,
  createInitialOcrQueueState,
  enqueueOcrTask,
  failActiveOcrTask,
  isOcrStatusError,
  MAX_TASK_HISTORY,
  startNextOcrTask,
} from './ocrTaskQueue.ts';

test('enqueueOcrTask and startNextOcrTask process tasks in FIFO order', () => {
  let state = createInitialOcrQueueState();
  state = enqueueOcrTask(state, { id: 't1', kind: 'ocr_capture', label: 'Capture #1', createdAt: 100 });
  state = enqueueOcrTask(state, { id: 't2', kind: 'translate', label: 'Translate #2', createdAt: 110 });

  assert.equal(state.active, null);
  assert.equal(state.pending.length, 2);

  const first = startNextOcrTask(state, 120);
  assert.equal(first.started?.id, 't1');
  assert.equal(first.started?.status, 'running');
  assert.equal(first.state.pending.length, 1);

  // Starting again while active should be a no-op
  const noop = startNextOcrTask(first.state, 130);
  assert.equal(noop.started, null);
  assert.equal(noop.state.active?.id, 't1');

  state = completeActiveOcrTask(first.state, 't1', 250);
  assert.equal(state.active, null);
  assert.equal(state.history.length, 1);
  assert.equal(state.history[0].durationMs, 130);
  assert.equal(state.history[0].status, 'completed');

  const second = startNextOcrTask(state, 260);
  assert.equal(second.started?.id, 't2');
  assert.equal(second.state.pending.length, 0);
});

test('failActiveOcrTask records error and clears active slot', () => {
  let state = createInitialOcrQueueState();
  state = enqueueOcrTask(state, { id: 't1', kind: 'ocr_rerun', label: 'Re-run', createdAt: 10 });
  const { state: running } = startNextOcrTask(state, 20);

  const failed = failActiveOcrTask(running, 't1', 'Engine timeout', 100);
  assert.equal(failed.active, null);
  assert.equal(failed.history[0].status, 'failed');
  assert.equal(failed.history[0].error, 'Engine timeout');
  assert.equal(failed.history[0].durationMs, 80);
});

test('cancelPendingOcrTasks cancels queued jobs while leaving active job running', () => {
  let state = createInitialOcrQueueState();
  state = enqueueOcrTask(state, { id: 't1', kind: 'ocr_capture', label: 'A', createdAt: 1 });
  state = enqueueOcrTask(state, { id: 't2', kind: 'translate', label: 'B', createdAt: 2 });
  state = enqueueOcrTask(state, { id: 't3', kind: 'clipboard', label: 'C', createdAt: 3 });

  const { state: running } = startNextOcrTask(state, 10);
  const cancelled = cancelPendingOcrTasks(running, 20);

  assert.equal(cancelled.active?.id, 't1');
  assert.equal(cancelled.pending.length, 0);
  assert.equal(cancelled.history.length, 2);
  assert.equal(cancelled.history.every((item) => item.status === 'cancelled'), true);
});

test('history is bounded to MAX_TASK_HISTORY items', () => {
  let state = createInitialOcrQueueState();
  for (let i = 0; i < MAX_TASK_HISTORY + 5; i += 1) {
    state = enqueueOcrTask(state, { id: `t-${i}`, kind: 'translate', label: `Task ${i}`, createdAt: i });
    const { state: running } = startNextOcrTask(state, i + 1);
    state = completeActiveOcrTask(running, `t-${i}`, i + 2);
  }
  assert.equal(state.history.length, MAX_TASK_HISTORY);
  assert.equal(state.history[0].id, `t-${MAX_TASK_HISTORY + 4}`);
});

test('isOcrStatusError matches errors across PL, EN, DE, and AR', () => {
  assert.equal(isOcrStatusError('Błąd OCR: timeout'), true);
  assert.equal(isOcrStatusError('Error: network failed'), true);
  assert.equal(isOcrStatusError('Fehler: Zeitüberschreitung'), true);
  assert.equal(isOcrStatusError('خطأ OCR: فشل الاتصال'), true);
  assert.equal(isOcrStatusError('Ready'), false);
  assert.equal(isOcrStatusError('Gotowy do pracy'), false);
});
