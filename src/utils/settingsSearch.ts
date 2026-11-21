export type SearchableSettingsTabId =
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

export interface SettingsSearchEntry {
  id: string;
  tab: SearchableSettingsTabId;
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
    titleKey: 'settings.ocrSectionTitle',
    descriptionKey: 'settings.ocrSearchDesc',
    keywords: ['ocr', 'tesseract', 'rapidocr', 'paddleocr', 'pp-ocrv6', 'doclayout', 'windows ocr', 'mirage', 'capture2text', 'rozpoznawanie'],
  },
  {
    id: 'ocr-cleaner',
    tab: 'ocr',
    titleKey: 'settings.ocrTextCleanTitle',
    descriptionKey: 'settings.ocrTextCleanDesc',
    keywords: ['regex', 'clean', 'filter', 'czyszczenie', 'duplikaty', 'noise', 'szum', 'brackets'],
  },
  {
    id: 'translation-provider',
    tab: 'translation',
    titleKey: 'settings.translationSectionTitle',
    descriptionKey: 'settings.translationSearchDesc',
    keywords: ['translate', 'deepl', 'google', 'opus', 'grok', 'clipboard', 'schowek', 'tłumaczenia', 'übersetzung', 'provider'],
  },
  {
    id: 'translation-glossary',
    tab: 'translation',
    titleKey: 'settings.glossaryTitle',
    descriptionKey: 'settings.glossaryDesc',
    keywords: ['glossary', 'glosariusz', 'terminology', 'dictionary', 'słownik', 'pamięć tłumaczeń', 'memory', 'wörterbuch', 'terms'],
  },
  {
    id: 'translation-cleanup-rules',
    tab: 'translation',
    titleKey: 'settings.cleanupRulesTitle',
    descriptionKey: 'settings.cleanupRulesDesc',
    keywords: ['regex', 'cleanup', 'clean', 'replace', 'rules', 'reguły', 'czyszczenie', 'tags', 'zamiana', 'pre', 'post'],
  },
  {
    id: 'llm-models',
    tab: 'llm',
    titleKey: 'settings.llmSectionTitle',
    descriptionKey: 'settings.llmSearchDesc',
    keywords: ['llm', 'ai', 'openai', 'ollama', 'lm studio', 'groq', 'openrouter', 'deepseek', 'api key', 'prompt', 'temperature', 'model'],
  },
  {
    id: 'speech-stt',
    tab: 'speech',
    titleKey: 'settings.speechSectionTitle',
    descriptionKey: 'settings.speechSearchDesc',
    keywords: ['speech', 'stt', 'whisper', 'microphone', 'mikrofon', 'dyktowanie', 'mowa', 'vad', 'edge speech', 'groq whisper'],
  },
  {
    id: 'tts-voices',
    tab: 'tts',
    titleKey: 'settings.ttsSectionTitle',
    descriptionKey: 'settings.ttsSearchDesc',
    keywords: ['tts', 'voice', 'piper', 'pocket', 'lektor', 'synteza', 'głos', 'read aloud', 'speed', 'pitch', 'sprachausgabe'],
  },
  {
    id: 'subtitles-config',
    tab: 'subtitles',
    titleKey: 'settings.navSubtitles',
    descriptionKey: 'settings.subtitlesSearchDesc',
    keywords: ['subtitles', 'srt', 'ass', 'napisy', 'chunk', 'dual', 'ffmpeg', 'donghua', 'untertitel', 'prompt'],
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
];

function normalizeQuery(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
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
  const normalized = normalizeQuery(query);
  if (!normalized) return [];

  const tokens = normalized.split(/\s+/).filter(Boolean);
  const matches: SettingsSearchMatch[] = [];

  for (const entry of entries) {
    const title = normalizeQuery(translate(entry.titleKey));
    const description = normalizeQuery(translate(entry.descriptionKey));
    const tabId = normalizeQuery(entry.tab);
    const keywordsNorm = entry.keywords.map(normalizeQuery);

    let score = 0;
    let allTokensMatched = true;

    for (const token of tokens) {
      let tokenScore = 0;
      if (title === token) tokenScore = 100;
      else if (title.startsWith(token)) tokenScore = 70;
      else if (title.includes(token)) tokenScore = 50;
      else if (tabId.includes(token)) tokenScore = 45;
      else if (keywordsNorm.some((kw) => kw === token)) tokenScore = 40;
      else if (keywordsNorm.some((kw) => kw.includes(token))) tokenScore = 25;
      else if (description.includes(token)) tokenScore = 15;

      if (tokenScore === 0) {
        allTokensMatched = false;
        break;
      }
      score += tokenScore;
    }

    if (allTokensMatched && score > 0) {
      matches.push({ entry, score });
    }
  }

  return matches.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));
}
