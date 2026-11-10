export type AppTab = 'ocr' | 'subtitles' | 'chat' | 'history' | 'settings';

export interface TabHistoryState {
  history: AppTab[];
  index: number;
}

export interface TabHistoryItem {
  index: number;
  tab: AppTab;
}

export const MAX_TAB_HISTORY = 50;
export const LONG_PRESS_MS = 400;

export const VALID_APP_TABS: AppTab[] = ['ocr', 'subtitles', 'chat', 'history', 'settings'];

export function isValidAppTab(tab: unknown): tab is AppTab {
  return typeof tab === 'string' && VALID_APP_TABS.includes(tab as AppTab);
}

export function createInitialTabHistory(initialTab: AppTab = 'ocr'): TabHistoryState {
  const safeTab = isValidAppTab(initialTab) ? initialTab : 'ocr';
  return {
    history: [safeTab],
    index: 0,
  };
}

export function pushTabHistory(state: TabHistoryState, nextTab: AppTab): TabHistoryState {
  if (!isValidAppTab(nextTab)) return state;

  const currentTab = state.history[state.index];
  if (currentTab === nextTab) {
    return state;
  }

  // Prune any forward history after current index
  const truncated = state.history.slice(0, state.index + 1);
  const updated = [...truncated, nextTab];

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
    .map((tab, idx) => ({ index: idx, tab }))
    .reverse();
}

export function getForwardHistoryEntries(state: TabHistoryState): TabHistoryItem[] {
  if (state.index >= state.history.length - 1) return [];
  const base = state.index + 1;
  return state.history
    .slice(base)
    .map((tab, idx) => ({ index: base + idx, tab }));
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
