import { rankQuickSearchItems, type QuickSearchItem } from '../shared-ui/utils/quickSearch.ts';

export type SearchableSettingsTabId =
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

export interface SettingsSearchEntry {
  id: string;
  tab: SearchableSettingsTabId;
  subTab?: string;
  titleKey: string;
  descriptionKey: string;
  /** Cross-locale fallback keywords (EN/PL/DE/technical IDs) for forgiving search */
  keywords: string[];
}

export interface SettingsSearchMatch {
  entry: SettingsSearchEntry;
  score: number;
}

export const SETTINGS_SEARCH_INDEX: readonly SettingsSearchEntry[] = [
  {
    id: 'general-language',
    tab: 'general',
    titleKey: 'settings.language',
    descriptionKey: 'settings.languageDesc',
    keywords: ['language', 'locale', 'język', 'sprache', 'polski', 'english', 'deutsch', 'arabic', 'rtl', 'i18n'],
  },
  {
    id: 'general-presets',
    tab: 'general',
    titleKey: 'settings.languagePresetsTitle',
    descriptionKey: 'settings.languagePresetsDesc',
    keywords: ['presets', 'presety', 'pairs', 'pary językowe', 'vorlagen'],
  },
  {
    id: 'general-backup',
    tab: 'general',
    titleKey: 'settings.backupTitle',
    descriptionKey: 'settings.backupDesc',
    keywords: ['backup', 'restore', 'export', 'import', 'json', 'kopia', 'eksport', 'przywróć', 'profil', 'sicherung'],
  },
  {
    id: 'general-audio-cues',
    tab: 'general',
    titleKey: 'settings.soundCuesTitle',
    descriptionKey: 'settings.soundCuesDesc',
    keywords: ['sound', 'audio', 'chime', 'dźwięk', 'efekty', 'ton'],
  },
  {
    id: 'appearance-theme',
    tab: 'appearance',
    titleKey: 'settings.navAppearance',
    descriptionKey: 'settings.appearanceSearchDesc',
    keywords: ['theme', 'dark', 'light', 'accent', 'font', 'contrast', 'motyw', 'wygląd', 'czcionka', 'kolor', 'kontrast', 'sidebar'],
  },
  {
    id: 'hotkeys-global',
    tab: 'hotkeys',
    titleKey: 'settings.navHotkeys',
    descriptionKey: 'settings.hotkeysSearchDesc',
    keywords: ['hotkey', 'shortcut', 'keybind', 'skróty', 'klawiszowe', 'altgr', 'capture', 'selection', 'dictation', 'tastenkürzel'],
  },
  {
    id: 'ocr-engine',
    tab: 'ocr',
    subTab: 'engine',
    titleKey: 'settings.ocrSectionTitle',
    descriptionKey: 'settings.ocrSearchDesc',
    keywords: ['ocr', 'tesseract', 'rapidocr', 'paddleocr', 'pp-ocrv6', 'doclayout', 'windows ocr', 'mirage', 'capture2text', 'rozpoznawanie'],
  },
  {
    id: 'ocr-cleaner',
    tab: 'ocr',
    subTab: 'behavior',
    titleKey: 'settings.ocrTextCleanTitle',
    descriptionKey: 'settings.ocrTextCleanDesc',
    keywords: ['regex', 'clean', 'filter', 'czyszczenie', 'duplikaty', 'noise', 'szum', 'brackets'],
  },
  {
    id: 'translation-provider',
    tab: 'translation',
    subTab: 'engine',
    titleKey: 'settings.translationSectionTitle',
    descriptionKey: 'settings.translationSearchDesc',
    keywords: ['translate', 'deepl', 'google', 'opus', 'grok', 'tłumaczenia', 'übersetzung', 'provider'],
  },
  {
    id: 'translation-clipboard',
    tab: 'translation',
    subTab: 'behavior',
    titleKey: 'settings.translationClipboardSection',
    descriptionKey: 'settings.translationClipboardAutoDesc',
    keywords: ['clipboard', 'schowek', 'auto translate', 'watcher', 'zwischentext'],
  },
  {
    id: 'translation-glossary',
    tab: 'translation',
    subTab: 'behavior',
    titleKey: 'settings.glossaryTitle',
    descriptionKey: 'settings.glossaryDesc',
    keywords: ['glossary', 'glosariusz', 'terminology', 'dictionary', 'słownik', 'pamięć tłumaczeń', 'memory', 'wörterbuch', 'terms'],
  },
  {
    id: 'translation-cleanup-rules',
    tab: 'translation',
    subTab: 'behavior',
    titleKey: 'settings.cleanupRulesTitle',
    descriptionKey: 'settings.cleanupRulesDesc',
    keywords: ['regex', 'cleanup', 'clean', 'replace', 'rules', 'reguły', 'czyszczenie', 'tags', 'zamiana', 'pre', 'post'],
  },
  {
    id: 'llm-models',
    tab: 'llm',
    subTab: 'provider',
    titleKey: 'settings.llmSectionTitle',
    descriptionKey: 'settings.llmSearchDesc',
    keywords: ['llm', 'ai', 'openai', 'ollama', 'lm studio', 'groq', 'openrouter', 'deepseek', 'api key', 'model'],
  },
  {
    id: 'llm-roles',
    tab: 'llm',
    subTab: 'roles',
    titleKey: 'settings.llmRolesSection',
    descriptionKey: 'settings.llmSystemPromptDesc',
    keywords: ['llm', 'roles', 'role', 'temperature', 'max tokens', 'prompt', 'vision', 'chat', 'parametry'],
  },
  {
    id: 'speech-stt',
    tab: 'speech',
    subTab: 'engine',
    titleKey: 'settings.speechSectionTitle',
    descriptionKey: 'settings.speechSearchDesc',
    keywords: ['speech', 'stt', 'whisper', 'microphone', 'mikrofon', 'mowa', 'edge speech', 'groq whisper'],
  },
  {
    id: 'speech-dictation',
    tab: 'speech',
    subTab: 'behavior',
    titleKey: 'settings.speechDictationBehaviorSection',
    descriptionKey: 'settings.speechTriggerModeDesc',
    keywords: ['dictation', 'dyktowanie', 'paste', 'wklejanie', 'overlay', 'vad', 'fillers', 'custom words'],
  },
  {
    id: 'speech-runtime',
    tab: 'speech',
    subTab: 'runtime',
    titleKey: 'settings.speechRuntimeTitleShort',
    descriptionKey: 'settings.speechRuntimeSectionDesc',
    keywords: ['asr', 'gpu', 'vram', 'cuda', 'aligner', 'crisperwhisper', 'gguf', 'whisper'],
  },
  {
    id: 'tts-voices',
    tab: 'tts',
    subTab: 'engine',
    titleKey: 'settings.ttsSectionTitle',
    descriptionKey: 'settings.ttsSearchDesc',
    keywords: ['tts', 'voice', 'piper', 'pocket', 'lektor', 'synteza', 'głos', 'read aloud', 'speed', 'pitch', 'sprachausgabe', 'gemini'],
  },
  {
    id: 'tts-cloning',
    tab: 'tts',
    subTab: 'voice',
    titleKey: 'settings.ttsCloningSectionTitle',
    descriptionKey: 'settings.ttsVoiceProfilesDesc',
    keywords: ['cloning', 'klonowanie', 'voice profile', 'profile', 'style', 'prosody', 'wav', 'sample'],
  },
  {
    id: 'tts-runtime',
    tab: 'tts',
    subTab: 'runtime',
    titleKey: 'settings.ttsHardwareSectionTitle',
    descriptionKey: 'settings.ttsAdvancedDubbingSectionDesc',
    keywords: ['dubbing', 'gpu', 'vram', 'cuda', 'audiocpp', 'drama3', 'fish speech', 'voxcpm', 'dots'],
  },
  {
    id: 'models-center',
    tab: 'models',
    titleKey: 'nav.settingsTabs.models',
    descriptionKey: 'modelCenter.searchDesc',
    keywords: ['model center', 'models', 'modele', 'vram', 'cuda', 'gpu', 'ffmpeg', 'transcribe.cpp', 'audiocpp', 'drama3', 'gguf', 'whisper', 'qwen', 'fish', 'dots', 'voxcpm', 'cache', 'huggingface'],
  },
  {
    id: 'subtitles-config',
    tab: 'subtitles',
    titleKey: 'settings.navSubtitles',
    descriptionKey: 'settings.subtitlesSearchDesc',
    keywords: ['subtitles', 'srt', 'ass', 'napisy', 'chunk', 'dual', 'ffmpeg', 'donghua', 'untertitel', 'prompt'],
  },
  {
    id: 'subtitles-smart-cleanup',
    tab: 'subtitles',
    titleKey: 'settings.smartCleanupEnabled',
    descriptionKey: 'settings.smartCleanupEnabledDesc',
    keywords: [
      'cleanup',
      'smart cleanup',
      'auto detect',
      'oczyszczanie',
      'wykrywanie',
      'usuwanie',
      'bezużyteczne',
      'zbędne',
      'piosenki',
      'automatyczne',
      'bereinigung',
      'napisy',
      'subtitles',
    ],
  },
  {
    id: 'plugins-manager',
    tab: 'plugins',
    titleKey: 'settings.navPlugins',
    descriptionKey: 'settings.pluginsSearchDesc',
    keywords: ['plugins', 'extensions', 'dll', 'js', 'marketplace', 'wtyczki', 'rozszerzenia', 'sklep', 'audit'],
  },
  {
    id: 'diagnostics-logs',
    tab: 'diagnostics',
    titleKey: 'settings.navDiagnostics',
    descriptionKey: 'settings.diagnosticsSearchDesc',
    keywords: ['diagnostics', 'logs', 'debug', 'diagnostyka', 'logi', 'wersja', 'version', 'report', 'raport'],
  },
  {
    id: 'about-app',
    tab: 'about',
    titleKey: 'nav.settingsTabs.about',
    descriptionKey: 'settings.aboutSearchDesc',
    keywords: ['about', 'version', 'license', 'author', 'github', 'shared-ui', 'o programie', 'wersja', 'licencja', 'autor', 'über', 'lizenz', 'حول'],
  },
];

interface IndexedSettingsQuickSearchItem extends QuickSearchItem<SearchableSettingsTabId> {
  entry: SettingsSearchEntry;
}

/**
 * Searches all Settings sections using both translated labels/descriptions and
 * multilingual fallback keywords, returning results ranked by relevance.
 */
export function searchSettingsIndex(
  query: string,
  translate: (key: string) => string,
  entries: readonly SettingsSearchEntry[] = SETTINGS_SEARCH_INDEX
): SettingsSearchMatch[] {
  const items: IndexedSettingsQuickSearchItem[] = entries.map((entry) => ({
    id: entry.id,
    targetId: entry.tab,
    title: translate(entry.titleKey),
    description: translate(entry.descriptionKey),
    keywords: entry.keywords,
    entry,
  }));

  return rankQuickSearchItems(query, items).map(({ item, score }) => ({
    entry: item.entry,
    score,
  }));
}
