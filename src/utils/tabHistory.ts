export type AppTab = 'ocr' | 'subtitles' | 'chat' | 'benchmarks' | 'history' | 'settings';

export type SettingsTabId =
  | 'general'
  | 'appearance'
  | 'hotkeys'
  | 'ocr'
  | 'translation'
  | 'llm'
  | 'speech'
  | 'tts'
  | 'subtitles'
  | 'plugins'
  | 'diagnostics';

export type PluginSubTabId = 'installed' | 'marketplace';

export type SubtitlesSubView = 'table' | 'manual-input' | 'video-extract';

export interface NavLocation {
  tab: AppTab;
  settingsTab?: SettingsTabId;
  pluginSubTab?: PluginSubTabId;
  selectedPluginKey?: string | null;
  selectedPluginName?: string | null;
  subtitlesSubView?: SubtitlesSubView;
}

export type NavTarget = AppTab | NavLocation;

export interface TabHistoryState {
  history: NavLocation[];
  index: number;
}

export interface TabHistoryItem {
  index: number;
  location: NavLocation;
}

export const MAX_TAB_HISTORY = 50;
export const LONG_PRESS_MS = 400;

export const VALID_APP_TABS: AppTab[] = ['ocr', 'subtitles', 'chat', 'benchmarks', 'history', 'settings'];

export const VALID_SETTINGS_TABS: SettingsTabId[] = [
  'general',
  'appearance',
  'hotkeys',
  'ocr',
  'translation',
  'llm',
  'speech',
  'tts',
  'subtitles',
  'plugins',
  'diagnostics',
];

export const DEFAULT_SETTINGS_TAB: SettingsTabId = 'appearance';

export function isValidAppTab(tab: unknown): tab is AppTab {
  return typeof tab === 'string' && VALID_APP_TABS.includes(tab as AppTab);
}

export function isValidSettingsTab(tab: unknown): tab is SettingsTabId {
  return typeof tab === 'string' && VALID_SETTINGS_TABS.includes(tab as SettingsTabId);
}

export function normalizeNavLocation(target: NavTarget): NavLocation {
  const raw: NavLocation = typeof target === 'string' ? { tab: target } : target;
  const tab: AppTab = isValidAppTab(raw.tab) ? raw.tab : 'ocr';

  if (tab === 'subtitles') {
    if (raw.subtitlesSubView === 'manual-input') {
      return { tab: 'subtitles', subtitlesSubView: 'manual-input' };
    }
    if (raw.subtitlesSubView === 'video-extract') {
      return { tab: 'subtitles', subtitlesSubView: 'video-extract' };
    }
    return { tab: 'subtitles' };
  }

  if (tab !== 'settings') {
    return { tab };
  }

  const settingsTab: SettingsTabId = isValidSettingsTab(raw.settingsTab)
    ? raw.settingsTab
    : DEFAULT_SETTINGS_TAB;

  if (settingsTab !== 'plugins') {
    return { tab: 'settings', settingsTab };
  }

  const pluginSubTab: PluginSubTabId =
    raw.pluginSubTab === 'marketplace' ? 'marketplace' : 'installed';

  if (pluginSubTab === 'marketplace') {
    return {
      tab: 'settings',
      settingsTab: 'plugins',
      pluginSubTab: 'marketplace',
      selectedPluginKey: null,
      selectedPluginName: null,
    };
  }

  const selectedPluginKey =
    typeof raw.selectedPluginKey === 'string' && raw.selectedPluginKey.length > 0
      ? raw.selectedPluginKey
      : null;

  return {
    tab: 'settings',
    settingsTab: 'plugins',
    pluginSubTab: 'installed',
    selectedPluginKey,
    selectedPluginName: selectedPluginKey ? raw.selectedPluginName ?? null : null,
  };
}

export function areNavLocationsEqual(a: NavLocation, b: NavLocation): boolean {
  const na = normalizeNavLocation(a);
  const nb = normalizeNavLocation(b);
  return (
    na.tab === nb.tab &&
    na.settingsTab === nb.settingsTab &&
    na.pluginSubTab === nb.pluginSubTab &&
    (na.selectedPluginKey ?? null) === (nb.selectedPluginKey ?? null) &&
    (na.subtitlesSubView ?? 'table') === (nb.subtitlesSubView ?? 'table')
  );
}

export function getCurrentLocation(state: TabHistoryState): NavLocation {
  return state.history[state.index] ?? { tab: 'ocr' };
}

export function createInitialTabHistory(initialTarget: NavTarget = 'ocr'): TabHistoryState {
  return {
    history: [normalizeNavLocation(initialTarget)],
    index: 0,
  };
}

export function pushTabHistory(state: TabHistoryState, nextTarget: NavTarget): TabHistoryState {
  if (typeof nextTarget === 'string') {
    if (!isValidAppTab(nextTarget)) return state;
  } else if (!nextTarget || !isValidAppTab(nextTarget.tab)) {
    return state;
  }

  const nextLoc = normalizeNavLocation(nextTarget);
  const currentLoc = state.history[state.index];

  if (currentLoc && areNavLocationsEqual(currentLoc, nextLoc)) {
    return state;
  }

  // Prune any forward history after current index
  const truncated = state.history.slice(0, state.index + 1);
  const updated = [...truncated, nextLoc];

  // Limit stack size
  if (updated.length > MAX_TAB_HISTORY) {
    updated.shift();
  }

  return {
    history: updated,
    index: updated.length - 1,
  };
}

export function canGoBack(state: TabHistoryState): boolean {
  return state.index > 0 && state.history.length > 1;
}

export function canGoForward(state: TabHistoryState): boolean {
  return state.index >= 0 && state.index < state.history.length - 1;
}

export function goBack(state: TabHistoryState): TabHistoryState {
  if (!canGoBack(state)) return state;
  return {
    ...state,
    index: state.index - 1,
  };
}

export function goForward(state: TabHistoryState): TabHistoryState {
  if (!canGoForward(state)) return state;
  return {
    ...state,
    index: state.index + 1,
  };
}

export function jumpToHistoryIndex(state: TabHistoryState, targetIndex: number): TabHistoryState {
  if (targetIndex < 0 || targetIndex >= state.history.length || targetIndex === state.index) {
    return state;
  }
  return {
    ...state,
    index: targetIndex,
  };
}

export function getBackHistoryEntries(state: TabHistoryState): TabHistoryItem[] {
  if (state.index <= 0) return [];
  return state.history
    .slice(0, state.index)
    .map((location, idx) => ({ index: idx, location }))
    .reverse();
}

export function getForwardHistoryEntries(state: TabHistoryState): TabHistoryItem[] {
  if (state.index >= state.history.length - 1) return [];
  const base = state.index + 1;
  return state.history
    .slice(base)
    .map((location, idx) => ({ index: base + idx, location }));
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT'
  );
}
