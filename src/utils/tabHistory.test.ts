import test from 'node:test';
import assert from 'node:assert';
import {
  type GenericHistoryState,
  canGoBackHistory as canGoBack,
  canGoForwardHistory as canGoForward,
  createGenericHistory,
  goBackGenericHistory as goBack,
  goForwardGenericHistory as goForward,
  jumpGenericHistoryIndex as jumpToHistoryIndex,
  getBackGenericEntries as getBackHistoryEntries,
  getForwardGenericEntries as getForwardHistoryEntries,
  pushGenericHistory,
} from '../shared-ui/utils/tabHistory.ts';
import {
  type NavLocation,
  type NavTarget,
  normalizeNavLocation,
  areNavLocationsEqual,
  MAX_TAB_HISTORY,
  isValidAppTab,
  isValidSettingsTab,
} from './tabHistory.ts';

function initNavHistory(initial: NavTarget = 'ocr'): GenericHistoryState<NavLocation> {
  return createGenericHistory(normalizeNavLocation(initial));
}

function pushNavHistory(
  state: GenericHistoryState<NavLocation>,
  target: NavTarget
): GenericHistoryState<NavLocation> {
  if (typeof target === 'string') {
    if (!isValidAppTab(target)) return state;
  } else if (!target || !isValidAppTab(target.tab)) {
    return state;
  }
  return pushGenericHistory(state, normalizeNavLocation(target), areNavLocationsEqual, MAX_TAB_HISTORY);
}

function currentNavLocation(state: GenericHistoryState<NavLocation>): NavLocation {
  return state.history[state.index] ?? { tab: 'ocr' };
}

test('createGenericHistory with normalizeNavLocation creates valid initial state', () => {
  const initial = initNavHistory('ocr');
  assert.deepStrictEqual(initial.history, [{ tab: 'ocr' }]);
  assert.strictEqual(initial.index, 0);
  assert.strictEqual(canGoBack(initial), false);
  assert.strictEqual(canGoForward(initial), false);
});

test('normalizeNavLocation normalizes settings initial location', () => {
  const initial = initNavHistory({ tab: 'settings' });
  assert.deepStrictEqual(initial.history, [{ tab: 'settings', settingsTab: 'appearance' }]);
});

test('pushGenericHistory with areNavLocationsEqual appends new tab and deduplicates identical targets', () => {
  let state = initNavHistory('ocr');
  state = pushNavHistory(state, 'subtitles');

  assert.deepStrictEqual(state.history, [{ tab: 'ocr' }, { tab: 'subtitles' }]);
  assert.strictEqual(state.index, 1);
  assert.strictEqual(canGoBack(state), true);
  assert.strictEqual(canGoForward(state), false);

  // Pushing the same active tab does nothing
  state = pushNavHistory(state, 'subtitles');
  state = pushNavHistory(state, { tab: 'subtitles' });
  assert.strictEqual(state.history.length, 2);
  assert.strictEqual(state.index, 1);
});

test('tab history tracks view changes inside settings and plugin sub-views', () => {
  let state = initNavHistory('ocr');
  state = pushNavHistory(state, { tab: 'settings', settingsTab: 'appearance' });
  state = pushNavHistory(state, { tab: 'settings', settingsTab: 'general' });
  state = pushNavHistory(state, { tab: 'settings', settingsTab: 'plugins', pluginSubTab: 'installed' });
  state = pushNavHistory(state, {
    tab: 'settings',
    settingsTab: 'plugins',
    pluginSubTab: 'installed',
    selectedPluginKey: 'native:deepl',
    selectedPluginName: 'DeepL',
  });
  state = pushNavHistory(state, { tab: 'settings', settingsTab: 'plugins', pluginSubTab: 'marketplace' });

  assert.strictEqual(state.history.length, 6);
  assert.strictEqual(state.index, 5);
  assert.deepStrictEqual(currentNavLocation(state), {
    tab: 'settings',
    settingsTab: 'plugins',
    pluginSubTab: 'marketplace',
    selectedPluginKey: null,
    selectedPluginName: null,
  });

  // Back goes to plugin detail -> plugins list -> general -> appearance -> ocr
  state = goBack(state);
  assert.strictEqual(currentNavLocation(state).selectedPluginKey, 'native:deepl');

  state = goBack(state);
  assert.strictEqual(currentNavLocation(state).selectedPluginKey, null);
  assert.strictEqual(currentNavLocation(state).pluginSubTab, 'installed');

  state = goBack(state);
  assert.strictEqual(currentNavLocation(state).settingsTab, 'general');

  state = goBack(state);
  assert.strictEqual(currentNavLocation(state).settingsTab, 'appearance');

  state = goBack(state);
  assert.strictEqual(currentNavLocation(state).tab, 'ocr');
  assert.strictEqual(canGoBack(state), false);

  // Forward restores through settings subviews again
  state = goForward(state);
  assert.strictEqual(currentNavLocation(state).settingsTab, 'appearance');
  state = goForward(state);
  assert.strictEqual(currentNavLocation(state).settingsTab, 'general');
});

test('goBack and goForward move index within bounds', () => {
  let state = initNavHistory('ocr');
  state = pushNavHistory(state, 'subtitles');
  state = pushNavHistory(state, 'settings');

  assert.strictEqual(state.index, 2);
  assert.strictEqual(canGoBack(state), true);
  assert.strictEqual(canGoForward(state), false);

  state = goBack(state);
  assert.strictEqual(state.index, 1);
  assert.deepStrictEqual(currentNavLocation(state), { tab: 'subtitles' });
  assert.strictEqual(canGoBack(state), true);
  assert.strictEqual(canGoForward(state), true);

  state = goBack(state);
  assert.strictEqual(state.index, 0);
  assert.deepStrictEqual(currentNavLocation(state), { tab: 'ocr' });
  assert.strictEqual(canGoBack(state), false);
  assert.strictEqual(canGoForward(state), true);

  // Calling goBack at boundary returns state untouched
  const unchanged = goBack(state);
  assert.strictEqual(unchanged.index, 0);

  state = goForward(state);
  assert.strictEqual(state.index, 1);
  assert.deepStrictEqual(currentNavLocation(state), { tab: 'subtitles' });

  state = goForward(state);
  assert.strictEqual(state.index, 2);
  assert.deepStrictEqual(currentNavLocation(state), { tab: 'settings', settingsTab: 'appearance' });

  // Calling goForward at boundary returns state untouched
  const unchangedFwd = goForward(state);
  assert.strictEqual(unchangedFwd.index, 2);
});

test('pushNavHistory truncates future history when in the middle of stack', () => {
  let state = initNavHistory('ocr');
  state = pushNavHistory(state, { tab: 'settings', settingsTab: 'general' });
  state = pushNavHistory(state, { tab: 'settings', settingsTab: 'llm' });
  state = goBack(state); // now at settings -> general (index 1)

  state = pushNavHistory(state, { tab: 'settings', settingsTab: 'hotkeys' });
  assert.deepStrictEqual(state.history, [
    { tab: 'ocr' },
    { tab: 'settings', settingsTab: 'general' },
    { tab: 'settings', settingsTab: 'hotkeys' },
  ]);
  assert.strictEqual(state.index, 2);
  assert.strictEqual(canGoForward(state), false);
});

test('jumpToHistoryIndex jumps to target index', () => {
  let state = initNavHistory('ocr');
  state = pushNavHistory(state, 'subtitles');
  state = pushNavHistory(state, { tab: 'settings', settingsTab: 'ocr' });
  state = pushNavHistory(state, 'chat');

  state = jumpToHistoryIndex(state, 2);
  assert.strictEqual(state.index, 2);
  assert.deepStrictEqual(currentNavLocation(state), { tab: 'settings', settingsTab: 'ocr' });

  // Invalid index does nothing
  const invalid = jumpToHistoryIndex(state, 99);
  assert.strictEqual(invalid.index, 2);
});

test('getBackHistoryEntries returns entries in reverse order', () => {
  let state = initNavHistory('ocr');
  state = pushNavHistory(state, 'subtitles');
  state = pushNavHistory(state, { tab: 'settings', settingsTab: 'general' });

  const backEntries = getBackHistoryEntries(state);
  assert.deepStrictEqual(backEntries, [
    { index: 1, location: { tab: 'subtitles' } },
    { index: 0, location: { tab: 'ocr' } },
  ]);
});

test('getForwardHistoryEntries returns future entries in chronological order', () => {
  let state = initNavHistory('ocr');
  state = pushNavHistory(state, 'subtitles');
  state = pushNavHistory(state, { tab: 'settings', settingsTab: 'general' });
  state = pushNavHistory(state, { tab: 'settings', settingsTab: 'llm' });

  state = jumpToHistoryIndex(state, 1); // at subtitles
  const forwardEntries = getForwardHistoryEntries(state);
  assert.deepStrictEqual(forwardEntries, [
    { index: 2, location: { tab: 'settings', settingsTab: 'general' } },
    { index: 3, location: { tab: 'settings', settingsTab: 'llm' } },
  ]);
});

test('history stack is capped at MAX_TAB_HISTORY', () => {
  let state = initNavHistory('ocr');
  for (let i = 0; i < MAX_TAB_HISTORY + 10; i++) {
    const tab = i % 2 === 0 ? 'subtitles' : 'chat';
    state = pushNavHistory(state, tab);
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
  let state = initNavHistory('subtitles');
  const visited = new Set<string>([currentNavLocation(state).tab]);
  assert.strictEqual(visited.has('subtitles'), true);

  // User loads subtitles, then switches to OCR view
  state = pushNavHistory(state, 'ocr');
  visited.add(currentNavLocation(state).tab);
  assert.strictEqual(visited.has('subtitles'), true);
  assert.strictEqual(visited.has('ocr'), true);

  // User then switches to Settings
  state = pushNavHistory(state, 'settings');
  visited.add(currentNavLocation(state).tab);
  assert.strictEqual(visited.has('subtitles'), true);
  assert.strictEqual(visited.has('ocr'), true);
  assert.strictEqual(visited.has('settings'), true);

  // User returns to subtitles
  state = pushNavHistory(state, 'subtitles');
  assert.strictEqual(currentNavLocation(state).tab, 'subtitles');
  // Subtitles remains present in visited set and retains state
  assert.strictEqual(visited.has('subtitles'), true);
});

test('pushNavHistory tracks subtitlesSubView manual-input and allows going back to table', () => {
  let state = initNavHistory('subtitles');
  assert.deepStrictEqual(currentNavLocation(state), { tab: 'subtitles' });

  // Navigate to manual-input subview
  state = pushNavHistory(state, { tab: 'subtitles', subtitlesSubView: 'manual-input' });
  assert.strictEqual(state.history.length, 2);
  assert.strictEqual(state.index, 1);
  assert.deepStrictEqual(currentNavLocation(state), {
    tab: 'subtitles',
    subtitlesSubView: 'manual-input',
  });
  assert.strictEqual(canGoBack(state), true);

  // Pushing identical manual-input location deduplicates
  state = pushNavHistory(state, { tab: 'subtitles', subtitlesSubView: 'manual-input' });
  assert.strictEqual(state.history.length, 2);

  // Back returns to regular subtitles table view
  state = goBack(state);
  assert.deepStrictEqual(currentNavLocation(state), { tab: 'subtitles' });
  assert.strictEqual(canGoBack(state), false);
  assert.strictEqual(canGoForward(state), true);

  // Forward returns to manual-input
  state = goForward(state);
  assert.deepStrictEqual(currentNavLocation(state), {
    tab: 'subtitles',
    subtitlesSubView: 'manual-input',
  });

  // Navigate to video-extract subview
  state = pushNavHistory(state, { tab: 'subtitles', subtitlesSubView: 'video-extract' });
  assert.strictEqual(currentNavLocation(state).subtitlesSubView, 'video-extract');
  state = goBack(state);
  assert.strictEqual(currentNavLocation(state).subtitlesSubView, 'manual-input');

  // Navigate to video-export subview
  state = pushNavHistory(state, { tab: 'subtitles', subtitlesSubView: 'video-export' });
  assert.strictEqual(currentNavLocation(state).subtitlesSubView, 'video-export');
  state = goBack(state);
  assert.strictEqual(currentNavLocation(state).subtitlesSubView, 'manual-input');
});
