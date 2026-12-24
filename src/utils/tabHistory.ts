import { MAX_HISTORY_ENTRIES } from '../shared-ui/utils/tabHistory.ts';

export type AppTab = 'ocr' | 'subtitles' | 'audiobooks' | 'chat' | 'benchmarks' | 'history' | 'settings';

export type SettingsTabId =
  | 'general'
  | 'appearance'
  | 'hotkeys'
  | 'ocr'
  | 'translation'
  | 'llm'
  | 'speech'
  | 'tts'
  | 'models'
  | 'subtitles'
  | 'plugins'
  | 'diagnostics'
  | 'about';

export type PluginSubTabId = 'installed' | 'marketplace';

export type SubtitlesSubView = 'table' | 'manual-input' | 'video-extract' | 'video-export';

export interface NavLocation {
  tab: AppTab;
  settingsTab?: SettingsTabId;
  pluginSubTab?: PluginSubTabId;
  selectedPluginKey?: string | null;
  selectedPluginName?: string | null;
  subtitlesSubView?: SubtitlesSubView;
}

export type NavTarget = AppTab | NavLocation;

export const MAX_TAB_HISTORY = MAX_HISTORY_ENTRIES;

export const VALID_APP_TABS: AppTab[] = ['ocr', 'subtitles', 'audiobooks', 'chat', 'benchmarks', 'history', 'settings'];

export const VALID_SETTINGS_TABS: SettingsTabId[] = [
  'general',
  'appearance',
  'hotkeys',
  'ocr',
  'translation',
  'llm',
  'speech',
  'tts',
  'models',
  'subtitles',
  'plugins',
  'diagnostics',
  'about',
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
    if (raw.subtitlesSubView === 'video-export') {
      return { tab: 'subtitles', subtitlesSubView: 'video-export' };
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
