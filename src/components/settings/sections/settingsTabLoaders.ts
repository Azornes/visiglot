import { lazyWithRetry } from '../../../shared-ui';
import type { SettingsTabId } from '../../../utils/tabHistory';

export const VISIGLOT_APP_VERSION =
  typeof __VISIGLOT_APP_VERSION__ === 'string' && __VISIGLOT_APP_VERSION__.length > 0
    ? __VISIGLOT_APP_VERSION__
    : '3.1.4';

const loadGeneralSettingsTab = () =>
  import('../tabs/GeneralSettingsTab').then((m) => ({ default: m.GeneralSettingsTab }));
const loadSubtitlesSettingsTab = () =>
  import('../tabs/SubtitlesSettingsTab').then((m) => ({ default: m.SubtitlesSettingsTab }));
const loadTranslationSettingsTab = () =>
  import('../tabs/TranslationSettingsTab').then((m) => ({ default: m.TranslationSettingsTab }));
const loadLlmSettingsTab = () =>
  import('../tabs/LlmSettingsTab').then((m) => ({ default: m.LlmSettingsTab }));
const loadOcrSettingsTab = () =>
  import('../tabs/OcrSettingsTab').then((m) => ({ default: m.OcrSettingsTab }));
const loadSpeechSettingsTab = () =>
  import('../tabs/SpeechSettingsTab').then((m) => ({ default: m.SpeechSettingsTab }));
const loadTtsSettingsTab = () =>
  import('../tabs/TtsSettingsTab').then((m) => ({ default: m.TtsSettingsTab }));
const loadModelCenterTab = () =>
  import('../tabs/ModelCenterTab').then((m) => ({ default: m.ModelCenterTab }));
const loadPluginsSettingsTab = () =>
  import('../tabs/PluginsSettingsTab').then((m) => ({ default: m.PluginsSettingsTab }));

export const SETTINGS_TAB_PREFETCH_LOADERS: Partial<Record<SettingsTabId, () => Promise<unknown>>> = {
  general: loadGeneralSettingsTab,
  subtitles: loadSubtitlesSettingsTab,
  translation: loadTranslationSettingsTab,
  llm: loadLlmSettingsTab,
  ocr: loadOcrSettingsTab,
  speech: loadSpeechSettingsTab,
  tts: loadTtsSettingsTab,
  models: loadModelCenterTab,
  plugins: loadPluginsSettingsTab,
};

export const SETTINGS_IDLE_PREFETCH_ORDER: readonly SettingsTabId[] = [
  'general',
  'ocr',
  'translation',
  'llm',
  'models',
  'plugins',
  'subtitles',
  'speech',
  'tts',
];

export const prefetchedSettingsTabs = new Set<SettingsTabId>();

export const GeneralSettingsTab = lazyWithRetry(loadGeneralSettingsTab, {
  label: 'GeneralSettingsTab',
  reloadPath: '/src/components/settings/tabs/GeneralSettingsTab.tsx',
});
export const SubtitlesSettingsTab = lazyWithRetry(loadSubtitlesSettingsTab, {
  label: 'SubtitlesSettingsTab',
  reloadPath: '/src/components/settings/tabs/SubtitlesSettingsTab.tsx',
});
export const TranslationSettingsTab = lazyWithRetry(loadTranslationSettingsTab, {
  label: 'TranslationSettingsTab',
  reloadPath: '/src/components/settings/tabs/TranslationSettingsTab.tsx',
});
export const LlmSettingsTab = lazyWithRetry(loadLlmSettingsTab, {
  label: 'LlmSettingsTab',
  reloadPath: '/src/components/settings/tabs/LlmSettingsTab.tsx',
});
export const OcrSettingsTab = lazyWithRetry(loadOcrSettingsTab, {
  label: 'OcrSettingsTab',
  reloadPath: '/src/components/settings/tabs/OcrSettingsTab.tsx',
});
export const SpeechSettingsTab = lazyWithRetry(loadSpeechSettingsTab, {
  label: 'SpeechSettingsTab',
  reloadPath: '/src/components/settings/tabs/SpeechSettingsTab.tsx',
});
export const TtsSettingsTab = lazyWithRetry(loadTtsSettingsTab, {
  label: 'TtsSettingsTab',
  reloadPath: '/src/components/settings/tabs/TtsSettingsTab.tsx',
});
export const ModelCenterTab = lazyWithRetry(loadModelCenterTab, {
  label: 'ModelCenterTab',
  reloadPath: '/src/components/settings/tabs/ModelCenterTab.tsx',
});
export const PluginsSettingsTab = lazyWithRetry(loadPluginsSettingsTab, {
  label: 'PluginsSettingsTab',
  reloadPath: '/src/components/settings/tabs/PluginsSettingsTab.tsx',
});
export const ScaffoldPluginModal = lazyWithRetry(
  () => import('../ScaffoldPluginModal').then((m) => ({ default: m.ScaffoldPluginModal })),
  { label: 'ScaffoldPluginModal', reloadPath: '/src/components/settings/ScaffoldPluginModal.tsx' }
);
export const LanguagePresetsModal = lazyWithRetry(
  () => import('../../ocr/LanguagePresetsModal').then((m) => ({ default: m.LanguagePresetsModal })),
  { label: 'LanguagePresetsModal', reloadPath: '/src/components/ocr/LanguagePresetsModal.tsx' }
);
export const OnboardingModal = lazyWithRetry(
  () => import('../../common/OnboardingModal').then((m) => ({ default: m.OnboardingModal })),
  { label: 'OnboardingModal', reloadPath: '/src/components/common/OnboardingModal.tsx' }
);
export const WhatsNewModal = lazyWithRetry(
  () => import('../../common/WhatsNewModal').then((m) => ({ default: m.WhatsNewModal })),
  { label: 'WhatsNewModal', reloadPath: '/src/components/common/WhatsNewModal.tsx' }
);
