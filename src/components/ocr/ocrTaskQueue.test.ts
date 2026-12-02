import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyMeasuredOcrPayload,
  cancelPendingOcrTasks,
  completeActiveOcrTask,
  createInitialOcrQueueState,
  dispatchGameHud,
  enqueueOcrTask,
  failActiveOcrTask,
  isOcrStatusError,
  MAX_TASK_HISTORY,
  runBase64OcrPipeline,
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

test('consecutive ocr_capture tasks stay strictly serialized until active task completes', () => {
  let state = createInitialOcrQueueState();
  state = enqueueOcrTask(state, { id: 'paste-1', kind: 'ocr_capture', label: 'img1.png', createdAt: 10 });
  state = enqueueOcrTask(state, { id: 'paste-2', kind: 'ocr_capture', label: 'img2.png', createdAt: 11 });

  const first = startNextOcrTask(state, 12);
  assert.equal(first.started?.id, 'paste-1');
  assert.equal(first.state.pending.length, 1);
  assert.equal(startNextOcrTask(first.state, 15).started, null);

  const afterFirst = completeActiveOcrTask(first.state, 'paste-1', 50);
  const second = startNextOcrTask(afterFirst, 51);
  assert.equal(second.started?.id, 'paste-2');
  assert.equal(second.state.pending.length, 0);
});

test('runBase64OcrPipeline handles single structured, empty single, and multi-OCR flows uniformly', async () => {
  let perfMs = -1;
  let capturedRecognized = '';
  let capturedLinesLen = -1;
  let emptySingleCalled = false;

  // 1. Single structured OCR with recognized text
  await runBase64OcrPipeline({
    imageBase64: 'AAA',
    sourceLanguage: 'en',
    isMultiOcr: false,
    activeSingleOcrEngine: 'rapid_ocr',
    multiEngines: [],
    structuredSingle: true,
    skipEmptySingleResult: true,
    startedAtMs: 100,
    nowFn: () => 145,
    ocrImageMulti: async () => [],
    ocrImageStructured: async () => ({
      recognized_text: '  Hello HUD  ',
      image_base64: 'AAA',
      lines: [{ text: 'Hello HUD', x: 1, y: 2, width: 50, height: 12, words: [] }],
    }),
    ocrImageBase64: async () => '',
    onMultiResults: () => {},
    onPerfOcrMs: (ms) => { perfMs = ms; },
    onResult: async ({ recognized, lines }) => {
      capturedRecognized = recognized;
      capturedLinesLen = lines?.length ?? 0;
    },
    onEmptyMultiResult: () => {},
    onEmptySingleResult: () => { emptySingleCalled = true; },
  });
  assert.equal(perfMs, 45);
  assert.equal(capturedRecognized, 'Hello HUD');
  assert.equal(capturedLinesLen, 1);
  assert.equal(emptySingleCalled, false);

  // 2. Empty structured single OCR invokes onEmptySingleResult without onResult
  let resultCalled = false;
  await runBase64OcrPipeline({
    imageBase64: 'AAA',
    sourceLanguage: 'en',
    isMultiOcr: false,
    activeSingleOcrEngine: 'rapid_ocr',
    multiEngines: [],
    structuredSingle: true,
    skipEmptySingleResult: true,
    startedAtMs: 10,
    nowFn: () => 30,
    ocrImageMulti: async () => [],
    ocrImageStructured: async () => ({ recognized_text: '   ', image_base64: 'AAA' }),
    ocrImageBase64: async () => '',
    onMultiResults: () => {},
    onPerfOcrMs: (ms) => { perfMs = ms; },
    onResult: async () => { resultCalled = true; },
    onEmptyMultiResult: () => {},
    onEmptySingleResult: () => { emptySingleCalled = true; },
  });
  assert.equal(perfMs, 20);
  assert.equal(resultCalled, false);
  assert.equal(emptySingleCalled, true);

  // 3. Multi-OCR picks first non-empty successful engine result
  let multiCount = 0;
  await runBase64OcrPipeline({
    imageBase64: 'BBB',
    sourceLanguage: 'ja',
    isMultiOcr: true,
    activeSingleOcrEngine: 'rapid_ocr',
    multiEngines: ['windows_ocr', 'rapid_ocr'],
    startedAtMs: 0,
    nowFn: () => 88,
    ocrImageMulti: async () => [
      { engine: 'windows_ocr', success: false, text: '', error: 'fail', duration_ms: 40 },
      { engine: 'rapid_ocr', success: true, text: 'テキスト', duration_ms: 88 },
    ],
    ocrImageStructured: async () => ({ recognized_text: '', image_base64: '' }),
    ocrImageBase64: async () => '',
    onMultiResults: (res) => { multiCount = res.length; },
    onPerfOcrMs: (ms) => { perfMs = ms; },
    onResult: async ({ recognized, multiResults }) => {
      capturedRecognized = recognized;
      assert.equal(multiResults?.length, 2);
    },
    onEmptyMultiResult: () => {},
  });
  assert.equal(multiCount, 2);
  assert.equal(perfMs, 88);
  assert.equal(capturedRecognized, 'テキスト');
});

test('applyMeasuredOcrPayload measures capture duration and guards null, empty, and aborted states', async () => {
  let tick = 1000;
  let perfMs = -1;
  let shutterCalled = 0;
  let forwardedText = '';

  const ok = await applyMeasuredOcrPayload({
    nowFn: () => tick,
    capture: async () => {
      tick = 1042;
      return {
        recognized_text: 'Quest Complete',
        image_base64: 'IMG',
        lines: [],
      };
    },
    onBeforeApply: () => {
      shutterCalled += 1;
    },
    onPerfOcrMs: (ms) => {
      perfMs = ms;
    },
    onOcrResult: async (res, ms) => {
      forwardedText = `${res.recognized_text}:${ms}`;
    },
  });
  assert.equal(ok, true);
  assert.equal(shutterCalled, 1);
  assert.equal(perfMs, 42);
  assert.equal(forwardedText, 'Quest Complete:42');

  let emptyApplied = false;
  const skippedEmpty = await applyMeasuredOcrPayload({
    requireNonEmptyText: true,
    capture: async () => ({ recognized_text: '   ', image_base64: 'IMG' }),
    onPerfOcrMs: () => {
      emptyApplied = true;
    },
    onOcrResult: async () => {
      emptyApplied = true;
    },
  });
  assert.equal(skippedEmpty, false);
  assert.equal(emptyApplied, false);

  const aborted = await applyMeasuredOcrPayload({
    isAborted: () => true,
    capture: async () => ({ recognized_text: 'Valid', image_base64: 'IMG' }),
    onPerfOcrMs: () => {
      emptyApplied = true;
    },
    onOcrResult: async () => {
      emptyApplied = true;
    },
  });
  assert.equal(aborted, false);
  assert.equal(emptyApplied, false);

  const cancelled = await applyMeasuredOcrPayload({
    capture: async () => null,
    onPerfOcrMs: () => {
      emptyApplied = true;
    },
    onOcrResult: async () => {
      emptyApplied = true;
    },
  });
  assert.equal(cancelled, false);
});

test('dispatchGameHud forwards bounds with inplace mode fallback and catches rejection', async () => {
  const calls: unknown[][] = [];
  const errors: unknown[] = [];

  await dispatchGameHud({
    showGameHud: async (...args) => {
      calls.push(args);
    },
    text: 'Witaj',
    bounds: { x: 10, y: 20, width: 300, height: 40 },
    gameHudMode: '',
  });
  assert.deepEqual(calls, [['Witaj', 10, 20, 300, 40, 'inplace', undefined, undefined]]);

  await dispatchGameHud({
    showGameHud: async () => {
      throw new Error('hud failed');
    },
    text: 'Err',
    bounds: { x: 0, y: 0, width: 10, height: 10 },
    gameHudMode: 'subtitle',
    onError: (err) => errors.push(err),
  });
  assert.equal(errors.length, 1);
});
