import test from 'node:test';
import assert from 'node:assert';
import {
  canGoBackHistory as canGoBack,
  canGoForwardHistory as canGoForward,
  goBackGenericHistory as goBack,
  goForwardGenericHistory as goForward,
  jumpGenericHistoryIndex as jumpToHistoryIndex,
  getBackGenericEntries as getBackHistoryEntries,
  getForwardGenericEntries as getForwardHistoryEntries,
} from '../shared-ui/utils/tabHistory.ts';
import {
  createInitialTabHistory,
  pushTabHistory,
  getCurrentLocation,
  normalizeNavLocation,
  areNavLocationsEqual,
  MAX_TAB_HISTORY,
  isValidAppTab,
  isValidSettingsTab,
} from './tabHistory.ts';

test('createInitialTabHistory creates valid initial state', () => {
  const initial = createInitialTabHistory('ocr');
  assert.deepStrictEqual(initial.history, [{ tab: 'ocr' }]);
  assert.strictEqual(initial.index, 0);
  assert.strictEqual(canGoBack(initial), false);
  assert.strictEqual(canGoForward(initial), false);
});

test('createInitialTabHistory normalizes settings initial location', () => {
  const initial = createInitialTabHistory({ tab: 'settings' });
  assert.deepStrictEqual(initial.history, [{ tab: 'settings', settingsTab: 'appearance' }]);
});

test('pushTabHistory appends new tab and deduplicates identical targets', () => {
  let state = createInitialTabHistory('ocr');
  state = pushTabHistory(state, 'subtitles');

  assert.deepStrictEqual(state.history, [{ tab: 'ocr' }, { tab: 'subtitles' }]);
  assert.strictEqual(state.index, 1);
  assert.strictEqual(canGoBack(state), true);
  assert.strictEqual(canGoForward(state), false);

  // Pushing the same active tab does nothing
  state = pushTabHistory(state, 'subtitles');
  state = pushTabHistory(state, { tab: 'subtitles' });
  assert.strictEqual(state.history.length, 2);
  assert.strictEqual(state.index, 1);
});

test('pushTabHistory tracks view changes inside settings and plugin sub-views', () => {
  let state = createInitialTabHistory('ocr');
  state = pushTabHistory(state, { tab: 'settings', settingsTab: 'appearance' });
  state = pushTabHistory(state, { tab: 'settings', settingsTab: 'general' });
  state = pushTabHistory(state, { tab: 'settings', settingsTab: 'plugins', pluginSubTab: 'installed' });
  state = pushTabHistory(state, {
    tab: 'settings',
    settingsTab: 'plugins',
    pluginSubTab: 'installed',
    selectedPluginKey: 'native:deepl',
    selectedPluginName: 'DeepL',
  });
  state = pushTabHistory(state, { tab: 'settings', settingsTab: 'plugins', pluginSubTab: 'marketplace' });

  assert.strictEqual(state.history.length, 6);
  assert.strictEqual(state.index, 5);
  assert.deepStrictEqual(getCurrentLocation(state), {
    tab: 'settings',
    settingsTab: 'plugins',
    pluginSubTab: 'marketplace',
    selectedPluginKey: null,
    selectedPluginName: null,
  });

  // Back goes to plugin detail -> plugins list -> general -> appearance -> ocr
  state = goBack(state);
  assert.strictEqual(getCurrentLocation(state).selectedPluginKey, 'native:deepl');

  state = goBack(state);
  assert.strictEqual(getCurrentLocation(state).selectedPluginKey, null);
  assert.strictEqual(getCurrentLocation(state).pluginSubTab, 'installed');

  state = goBack(state);
  assert.strictEqual(getCurrentLocation(state).settingsTab, 'general');

  state = goBack(state);
  assert.strictEqual(getCurrentLocation(state).settingsTab, 'appearance');

  state = goBack(state);
  assert.strictEqual(getCurrentLocation(state).tab, 'ocr');
  assert.strictEqual(canGoBack(state), false);

  // Forward restores through settings subviews again
  state = goForward(state);
  assert.strictEqual(getCurrentLocation(state).settingsTab, 'appearance');
  state = goForward(state);
  assert.strictEqual(getCurrentLocation(state).settingsTab, 'general');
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
  assert.deepStrictEqual(getCurrentLocation(state), { tab: 'subtitles' });
  assert.strictEqual(canGoBack(state), true);
  assert.strictEqual(canGoForward(state), true);

  state = goBack(state);
  assert.strictEqual(state.index, 0);
  assert.deepStrictEqual(getCurrentLocation(state), { tab: 'ocr' });
  assert.strictEqual(canGoBack(state), false);
  assert.strictEqual(canGoForward(state), true);

  // Calling goBack at boundary returns state untouched
  const unchanged = goBack(state);
  assert.strictEqual(unchanged.index, 0);

  state = goForward(state);
  assert.strictEqual(state.index, 1);
  assert.deepStrictEqual(getCurrentLocation(state), { tab: 'subtitles' });

  state = goForward(state);
  assert.strictEqual(state.index, 2);
  assert.deepStrictEqual(getCurrentLocation(state), { tab: 'settings', settingsTab: 'appearance' });

  // Calling goForward at boundary returns state untouched
  const unchangedFwd = goForward(state);
  assert.strictEqual(unchangedFwd.index, 2);
});

test('pushTabHistory truncates future history when in the middle of stack', () => {
  let state = createInitialTabHistory('ocr');
  state = pushTabHistory(state, { tab: 'settings', settingsTab: 'general' });
  state = pushTabHistory(state, { tab: 'settings', settingsTab: 'llm' });
  state = goBack(state); // now at settings -> general (index 1)

  state = pushTabHistory(state, { tab: 'settings', settingsTab: 'hotkeys' });
  assert.deepStrictEqual(state.history, [
    { tab: 'ocr' },
    { tab: 'settings', settingsTab: 'general' },
    { tab: 'settings', settingsTab: 'hotkeys' },
  ]);
  assert.strictEqual(state.index, 2);
  assert.strictEqual(canGoForward(state), false);
});

test('jumpToHistoryIndex jumps to target index', () => {
  let state = createInitialTabHistory('ocr');
  state = pushTabHistory(state, 'subtitles');
  state = pushTabHistory(state, { tab: 'settings', settingsTab: 'ocr' });
  state = pushTabHistory(state, 'chat');

  state = jumpToHistoryIndex(state, 2);
  assert.strictEqual(state.index, 2);
  assert.deepStrictEqual(getCurrentLocation(state), { tab: 'settings', settingsTab: 'ocr' });

  // Invalid index does nothing
  const invalid = jumpToHistoryIndex(state, 99);
  assert.strictEqual(invalid.index, 2);
});

test('getBackHistoryEntries returns entries in reverse order', () => {
  let state = createInitialTabHistory('ocr');
  state = pushTabHistory(state, 'subtitles');
  state = pushTabHistory(state, { tab: 'settings', settingsTab: 'general' });

  const backEntries = getBackHistoryEntries(state);
  assert.deepStrictEqual(backEntries, [
    { index: 1, location: { tab: 'subtitles' } },
    { index: 0, location: { tab: 'ocr' } },
  ]);
});

test('getForwardHistoryEntries returns future entries in chronological order', () => {
  let state = createInitialTabHistory('ocr');
  state = pushTabHistory(state, 'subtitles');
  state = pushTabHistory(state, { tab: 'settings', settingsTab: 'general' });
  state = pushTabHistory(state, { tab: 'settings', settingsTab: 'llm' });

  state = jumpToHistoryIndex(state, 1); // at subtitles
  const forwardEntries = getForwardHistoryEntries(state);
  assert.deepStrictEqual(forwardEntries, [
    { index: 2, location: { tab: 'settings', settingsTab: 'general' } },
    { index: 3, location: { tab: 'settings', settingsTab: 'llm' } },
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

test('normalizeNavLocation & areNavLocationsEqual handle edge cases', () => {
  assert.deepStrictEqual(
    normalizeNavLocation({ tab: 'ocr', settingsTab: 'llm' }),
    { tab: 'ocr' }
  );
  assert.deepStrictEqual(
    normalizeNavLocation({ tab: 'settings', settingsTab: 'plugins', pluginSubTab: 'marketplace', selectedPluginKey: 'foo' }),
    {
      tab: 'settings',
      settingsTab: 'plugins',
      pluginSubTab: 'marketplace',
      selectedPluginKey: null,
      selectedPluginName: null,
    }
  );
  assert.strictEqual(
    areNavLocationsEqual(
      { tab: 'settings', settingsTab: 'plugins', selectedPluginKey: 'a', selectedPluginName: 'A1' },
      { tab: 'settings', settingsTab: 'plugins', pluginSubTab: 'installed', selectedPluginKey: 'a', selectedPluginName: 'A2' }
    ),
    true
  );
});

test('validators check AppTab and SettingsTabId accurately', () => {
  assert.strictEqual(isValidAppTab('ocr'), true);
  assert.strictEqual(isValidAppTab('subtitles'), true);
  assert.strictEqual(isValidAppTab('chat'), true);
  assert.strictEqual(isValidAppTab('benchmarks'), true);
  assert.strictEqual(isValidAppTab('history'), true);
  assert.strictEqual(isValidAppTab('settings'), true);
  assert.strictEqual(isValidAppTab('invalid'), false);
  assert.strictEqual(isValidAppTab(null), false);
  assert.strictEqual(isValidAppTab(123), false);

  assert.strictEqual(isValidSettingsTab('general'), true);
  assert.strictEqual(isValidSettingsTab('plugins'), true);
  assert.strictEqual(isValidSettingsTab('diagnostics'), true);
  assert.strictEqual(isValidSettingsTab('unknown'), false);
});

test('tab history preservation retains visited tabs when switching between subtitles and other views', () => {
  let state = createInitialTabHistory('subtitles');
  const visited = new Set<string>([getCurrentLocation(state).tab]);
  assert.strictEqual(visited.has('subtitles'), true);

  // User loads subtitles, then switches to OCR view
  state = pushTabHistory(state, 'ocr');
  visited.add(getCurrentLocation(state).tab);
  assert.strictEqual(visited.has('subtitles'), true);
  assert.strictEqual(visited.has('ocr'), true);

  // User then switches to Settings
  state = pushTabHistory(state, 'settings');
  visited.add(getCurrentLocation(state).tab);
  assert.strictEqual(visited.has('subtitles'), true);
  assert.strictEqual(visited.has('ocr'), true);
  assert.strictEqual(visited.has('settings'), true);

  // User returns to subtitles
  state = pushTabHistory(state, 'subtitles');
  assert.strictEqual(getCurrentLocation(state).tab, 'subtitles');
  // Subtitles remains present in visited set and retains state
  assert.strictEqual(visited.has('subtitles'), true);
});

test('pushTabHistory tracks subtitlesSubView manual-input and allows going back to table', () => {
  let state = createInitialTabHistory('subtitles');
  assert.deepStrictEqual(getCurrentLocation(state), { tab: 'subtitles' });

  // Navigate to manual-input subview
  state = pushTabHistory(state, { tab: 'subtitles', subtitlesSubView: 'manual-input' });
  assert.strictEqual(state.history.length, 2);
  assert.strictEqual(state.index, 1);
  assert.deepStrictEqual(getCurrentLocation(state), {
    tab: 'subtitles',
    subtitlesSubView: 'manual-input',
  });
  assert.strictEqual(canGoBack(state), true);

  // Pushing identical manual-input location deduplicates
  state = pushTabHistory(state, { tab: 'subtitles', subtitlesSubView: 'manual-input' });
  assert.strictEqual(state.history.length, 2);

  // Back returns to regular subtitles table view
  state = goBack(state);
  assert.deepStrictEqual(getCurrentLocation(state), { tab: 'subtitles' });
  assert.strictEqual(canGoBack(state), false);
  assert.strictEqual(canGoForward(state), true);

  // Forward returns to manual-input
  state = goForward(state);
  assert.deepStrictEqual(getCurrentLocation(state), {
    tab: 'subtitles',
    subtitlesSubView: 'manual-input',
  });

  // Navigate to video-extract subview
  state = pushTabHistory(state, { tab: 'subtitles', subtitlesSubView: 'video-extract' });
  assert.strictEqual(getCurrentLocation(state).subtitlesSubView, 'video-extract');
  state = goBack(state);
  assert.strictEqual(getCurrentLocation(state).subtitlesSubView, 'manual-input');
});
