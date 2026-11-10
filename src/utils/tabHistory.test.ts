import test from 'node:test';
import assert from 'node:assert';
import {
  createInitialTabHistory,
  pushTabHistory,
  canGoBack,
  canGoForward,
  goBack,
  goForward,
  jumpToHistoryIndex,
  getBackHistoryEntries,
  getForwardHistoryEntries,
  MAX_TAB_HISTORY,
  isValidAppTab,
} from './tabHistory.ts';

test('createInitialTabHistory creates valid initial state', () => {
  const initial = createInitialTabHistory('ocr');
  assert.deepStrictEqual(initial.history, ['ocr']);
  assert.strictEqual(initial.index, 0);
  assert.strictEqual(canGoBack(initial), false);
  assert.strictEqual(canGoForward(initial), false);
});

test('pushTabHistory appends new tab and updates index', () => {
  let state = createInitialTabHistory('ocr');
  state = pushTabHistory(state, 'subtitles');

  assert.deepStrictEqual(state.history, ['ocr', 'subtitles']);
  assert.strictEqual(state.index, 1);
  assert.strictEqual(canGoBack(state), true);
  assert.strictEqual(canGoForward(state), false);

  // Pushing the same active tab does nothing
  state = pushTabHistory(state, 'subtitles');
  assert.deepStrictEqual(state.history, ['ocr', 'subtitles']);
  assert.strictEqual(state.index, 1);
});

test('goBack and goForward move index within bounds', () => {
  let state = createInitialTabHistory('ocr');
  state = pushTabHistory(state, 'subtitles');
  state = pushTabHistory(state, 'settings');

  assert.strictEqual(state.index, 2);
  assert.strictEqual(canGoBack(state), true);
  assert.strictEqual(canGoForward(state), false);

  state = goBack(state);
  assert.strictEqual(state.index, 1);
  assert.strictEqual(state.history[state.index], 'subtitles');
  assert.strictEqual(canGoBack(state), true);
  assert.strictEqual(canGoForward(state), true);

  state = goBack(state);
  assert.strictEqual(state.index, 0);
  assert.strictEqual(state.history[state.index], 'ocr');
  assert.strictEqual(canGoBack(state), false);
  assert.strictEqual(canGoForward(state), true);

  // Calling goBack at boundary returns state untouched
  const unchanged = goBack(state);
  assert.strictEqual(unchanged.index, 0);

  state = goForward(state);
  assert.strictEqual(state.index, 1);
  assert.strictEqual(state.history[state.index], 'subtitles');

  state = goForward(state);
  assert.strictEqual(state.index, 2);
  assert.strictEqual(state.history[state.index], 'settings');

  // Calling goForward at boundary returns state untouched
  const unchangedFwd = goForward(state);
  assert.strictEqual(unchangedFwd.index, 2);
});

test('pushTabHistory truncates future history when in the middle of stack', () => {
  let state = createInitialTabHistory('ocr');
  state = pushTabHistory(state, 'subtitles');
  state = pushTabHistory(state, 'settings');
  state = goBack(state); // now at 'subtitles' (index 1)

  state = pushTabHistory(state, 'chat');
  assert.deepStrictEqual(state.history, ['ocr', 'subtitles', 'chat']);
  assert.strictEqual(state.index, 2);
  assert.strictEqual(canGoForward(state), false);
});

test('jumpToHistoryIndex jumps to target index', () => {
  let state = createInitialTabHistory('ocr');
  state = pushTabHistory(state, 'subtitles');
  state = pushTabHistory(state, 'history');
  state = pushTabHistory(state, 'settings');

  state = jumpToHistoryIndex(state, 1);
  assert.strictEqual(state.index, 1);
  assert.strictEqual(state.history[state.index], 'subtitles');

  // Invalid index does nothing
  const invalid = jumpToHistoryIndex(state, 99);
  assert.strictEqual(invalid.index, 1);
});

test('getBackHistoryEntries returns entries in reverse order', () => {
  let state = createInitialTabHistory('ocr');
  state = pushTabHistory(state, 'subtitles');
  state = pushTabHistory(state, 'settings');

  const backEntries = getBackHistoryEntries(state);
  assert.deepStrictEqual(backEntries, [
    { index: 1, tab: 'subtitles' },
    { index: 0, tab: 'ocr' },
  ]);
});

test('getForwardHistoryEntries returns future entries in chronological order', () => {
  let state = createInitialTabHistory('ocr');
  state = pushTabHistory(state, 'subtitles');
  state = pushTabHistory(state, 'history');
  state = pushTabHistory(state, 'settings');

  state = jumpToHistoryIndex(state, 1); // at subtitles
  const forwardEntries = getForwardHistoryEntries(state);
  assert.deepStrictEqual(forwardEntries, [
    { index: 2, tab: 'history' },
    { index: 3, tab: 'settings' },
  ]);
});

test('history stack is capped at MAX_TAB_HISTORY', () => {
  let state = createInitialTabHistory('ocr');
  for (let i = 0; i < MAX_TAB_HISTORY + 10; i++) {
    const tab = i % 2 === 0 ? 'subtitles' : 'chat';
    state = pushTabHistory(state, tab);
  }

  assert.strictEqual(state.history.length, MAX_TAB_HISTORY);
  assert.strictEqual(state.index, MAX_TAB_HISTORY - 1);
});

test('isValidAppTab validates tabs properly', () => {
  assert.strictEqual(isValidAppTab('ocr'), true);
  assert.strictEqual(isValidAppTab('subtitles'), true);
  assert.strictEqual(isValidAppTab('chat'), true);
  assert.strictEqual(isValidAppTab('history'), true);
  assert.strictEqual(isValidAppTab('settings'), true);
  assert.strictEqual(isValidAppTab('invalid'), false);
  assert.strictEqual(isValidAppTab(null), false);
  assert.strictEqual(isValidAppTab(123), false);
});
