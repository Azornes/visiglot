import type { AppSettings, HistoryItem, LlmProviderProfile } from '../types/index.ts';
import type { LanguagePreset } from './languages.ts';
import type { GameSceneProfile } from './gameProfiles.ts';
import type { TranslationMemoryEntry } from './translationMemory.ts';
import { sanitizeGlossaryEntries } from './glossary.ts';

export const SETTINGS_BACKUP_SCHEMA_VERSION = 2;

export interface VisiglotProfileBackup {
  app: 'visiglot';
  schemaVersion: number;
  exportedAt: string;
  redactedSecrets: boolean;
  settings: AppSettings;
  languagePresets?: LanguagePreset[];
  gameProfiles?: GameSceneProfile[];
  translationMemory?: TranslationMemoryEntry[];
  history?: HistoryItem[];
}

export interface SerializeSettingsBackupOptions {
  includeSecrets?: boolean;
  languagePresets?: LanguagePreset[];
  gameProfiles?: GameSceneProfile[];
  translationMemory?: TranslationMemoryEntry[];
  history?: HistoryItem[];
  exportedAt?: string;
}

export interface SerializeSettingsBackupResult {
  json: string;
  redactedSecrets: boolean;
  redactedCount: number;
  backup: VisiglotProfileBackup;
}

export interface ParseSettingsBackupOptions {
  preserveExistingSecrets?: boolean;
}

export interface ParseSettingsBackupResult {
  settings: AppSettings;
  languagePresets?: LanguagePreset[];
  gameProfiles?: GameSceneProfile[];
  translationMemory?: TranslationMemoryEntry[];
  history?: HistoryItem[];
  importedSections: string[];
  preservedSecretsCount: number;
  schemaVersion: number;
  wasRedacted: boolean;
}

const SECRET_KEY_RE = /(api[_-]?key|secret|token|password|cookie)/i;

const KNOWN_SECTIONS = [
  'ocr',
  'translation',
  'llm',
  'subtitles',
  'speech',
  'tts',
  'ui',
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Strips API keys, secrets, and tokens from an AppSettings object so profiles
 * can be safely shared or moved between machines without leaking credentials.
 */
export function redactSettingsSecrets(settings: AppSettings): {
  sanitized: AppSettings;
  redactedCount: number;
} {
  const sanitized = deepClone(settings);
  let redactedCount = 0;

  const clearIfNonEmpty = (obj: Record<string, unknown> | undefined, key: string) => {
    if (!obj) return;
    const val = obj[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      obj[key] = '';
      redactedCount += 1;
    }
  };

  clearIfNonEmpty(sanitized.ocr as unknown as Record<string, unknown>, 'baidu_api_key');
  clearIfNonEmpty(sanitized.ocr as unknown as Record<string, unknown>, 'baidu_secret_key');
  clearIfNonEmpty(sanitized.translation as unknown as Record<string, unknown>, 'deepl_api_key');
  clearIfNonEmpty(sanitized.translation as unknown as Record<string, unknown>, 'openai_api_key');
  clearIfNonEmpty(sanitized.llm as unknown as Record<string, unknown>, 'api_key');
  clearIfNonEmpty(sanitized.speech as unknown as Record<string, unknown>, 'groq_api_key');
  clearIfNonEmpty(sanitized.speech as unknown as Record<string, unknown>, 'openai_api_key');
  clearIfNonEmpty(sanitized.tts as unknown as Record<string, unknown>, 'openai_api_key');
  clearIfNonEmpty(sanitized.tts as unknown as Record<string, unknown>, 'gemini_api_key');

  if (sanitized.llm && isPlainObject(sanitized.llm.providers)) {
    for (const providerKey of Object.keys(sanitized.llm.providers)) {
      const profile = sanitized.llm.providers[providerKey];
      if (isPlainObject(profile)) {
        clearIfNonEmpty(profile as unknown as Record<string, unknown>, 'api_key');
      }
    }
  }

  if (isPlainObject(sanitized.plugin_configs)) {
    for (const pluginId of Object.keys(sanitized.plugin_configs)) {
      const cfg = sanitized.plugin_configs[pluginId];
      if (!isPlainObject(cfg)) continue;
      for (const fieldKey of Object.keys(cfg)) {
        if (SECRET_KEY_RE.test(fieldKey)) {
          const val = cfg[fieldKey];
          if (typeof val === 'string' && val.trim().length > 0) {
            cfg[fieldKey] = '';
            redactedCount += 1;
          }
        }
      }
    }
  }

  return { sanitized, redactedCount };
}

/**
 * Serializes the user's Visiglot configuration profile (and optional language presets)
 * into a versioned JSON backup string. By default, API keys and secrets are redacted.
 */
export function serializeSettingsBackup(
  settings: AppSettings,
  options: SerializeSettingsBackupOptions = {}
): SerializeSettingsBackupResult {
  const includeSecrets = Boolean(options.includeSecrets);
  const { sanitized, redactedCount } = includeSecrets
    ? { sanitized: deepClone(settings), redactedCount: 0 }
    : redactSettingsSecrets(settings);

  const backup: VisiglotProfileBackup = {
    app: 'visiglot',
    schemaVersion: SETTINGS_BACKUP_SCHEMA_VERSION,
    exportedAt: options.exportedAt || new Date().toISOString(),
    redactedSecrets: !includeSecrets,
    settings: sanitized,
    ...(options.languagePresets && options.languagePresets.length > 0
      ? { languagePresets: deepClone(options.languagePresets) }
      : {}),
    ...(options.gameProfiles && options.gameProfiles.length > 0
      ? { gameProfiles: deepClone(options.gameProfiles) }
      : {}),
    ...(options.translationMemory && options.translationMemory.length > 0
      ? { translationMemory: deepClone(options.translationMemory) }
      : {}),
    ...(options.history && options.history.length > 0
      ? {
          history: options.history.map((item) => {
            const copy = deepClone(item);
            // Strip heavy base64 thumbnails from JSON profile backups to keep file size portable
            if ('thumbnail_base64' in copy) {
              delete (copy as { thumbnail_base64?: string }).thumbnail_base64;
            }
            return copy;
          }),
        }
      : {}),
  };

  return {
    json: JSON.stringify(backup, null, 2),
    redactedSecrets: !includeSecrets,
    redactedCount,
    backup,
  };
}

function restoreSecretIfEmpty(
  target: Record<string, unknown>,
  existing: Record<string, unknown> | undefined,
  key: string
): boolean {
  if (!existing) return false;
  const incomingVal = target[key];
  const existingVal = existing[key];
  if (
    (incomingVal === undefined || incomingVal === null || (typeof incomingVal === 'string' && incomingVal.trim() === '')) &&
    typeof existingVal === 'string' &&
    existingVal.trim().length > 0
  ) {
    target[key] = existingVal;
    return true;
  }
  return false;
}

function sanitizeLanguagePresets(raw: unknown): LanguagePreset[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid: LanguagePreset[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const from = typeof item.from === 'string' ? item.from.trim() : '';
    const to = typeof item.to === 'string' ? item.to.trim() : '';
    if (!from || !to) continue;
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `${from}-${to}`;
    const label =
      typeof item.label === 'string' && item.label.trim()
        ? item.label.trim()
        : `${from.toUpperCase()} → ${to.toUpperCase()}`;
    valid.push({ id, label, from, to });
  }
  return valid.length > 0 ? valid : undefined;
}

function sanitizeGameProfiles(raw: unknown): GameSceneProfile[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid: GameSceneProfile[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : '';
    if (!id || !name) continue;
    valid.push(deepClone(item as unknown as GameSceneProfile));
  }
  return valid.length > 0 ? valid : undefined;
}

function sanitizeTranslationMemory(raw: unknown): TranslationMemoryEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid: TranslationMemoryEntry[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    if (
      typeof item.key === 'string' &&
      typeof item.contextKey === 'string' &&
      typeof item.sourceText === 'string' &&
      typeof item.normalizedSource === 'string' &&
      typeof item.translatedText === 'string'
    ) {
      valid.push(deepClone(item as unknown as TranslationMemoryEntry));
    }
  }
  return valid.length > 0 ? valid : undefined;
}

function sanitizeHistoryItems(raw: unknown): HistoryItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid: HistoryItem[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    if (
      typeof item.id === 'string' &&
      typeof item.source_text === 'string' &&
      typeof item.translated_text === 'string'
    ) {
      valid.push({
        id: item.id,
        timestamp: typeof item.timestamp === 'string' ? item.timestamp : new Date().toLocaleString(),
        type:
          item.type === 'subtitles' || item.type === 'translation' ? item.type : 'ocr',
        source_text: item.source_text,
        translated_text: item.translated_text,
        provider: typeof item.provider === 'string' ? item.provider : 'Imported',
        source_lang: typeof item.source_lang === 'string' ? item.source_lang : 'auto',
        target_lang: typeof item.target_lang === 'string' ? item.target_lang : 'pl',
        ...(typeof item.is_favorite === 'boolean' ? { is_favorite: item.is_favorite } : {}),
        ...(Array.isArray(item.tags)
          ? { tags: item.tags.filter((t): t is string => typeof t === 'string') }
          : {}),
      });
    }
  }
  return valid.length > 0 ? valid : undefined;
}

/**
 * Parses and validates a Visiglot JSON profile backup (v1 or v2) and merges it safely onto
 * `currentSettings`. When importing a secret-redacted backup (or when incoming
 * secret fields are blank), existing local API keys are preserved by default.
 */
export function parseAndMergeSettingsBackup(
  rawJson: string,
  currentSettings: AppSettings,
  options: ParseSettingsBackupOptions = {}
): ParseSettingsBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('INVALID_JSON');
  }

  if (!isPlainObject(parsed)) {
    throw new Error('INVALID_BACKUP_FORMAT');
  }

  let incomingSettings: Record<string, unknown>;
  let schemaVersion = SETTINGS_BACKUP_SCHEMA_VERSION;
  let wasRedacted = false;
  let languagePresets: LanguagePreset[] | undefined;
  let gameProfiles: GameSceneProfile[] | undefined;
  let translationMemory: TranslationMemoryEntry[] | undefined;
  let history: HistoryItem[] | undefined;

  if (parsed.app === 'visiglot' && isPlainObject(parsed.settings)) {
    incomingSettings = parsed.settings;
    schemaVersion =
      typeof parsed.schemaVersion === 'number' && Number.isFinite(parsed.schemaVersion)
        ? parsed.schemaVersion
        : 1;
    wasRedacted = Boolean(parsed.redactedSecrets);
    languagePresets = sanitizeLanguagePresets(parsed.languagePresets);
    gameProfiles = sanitizeGameProfiles(parsed.gameProfiles);
    translationMemory = sanitizeTranslationMemory(parsed.translationMemory);
    history = sanitizeHistoryItems(parsed.history);
  } else {
    const hasAnyKnownSection = KNOWN_SECTIONS.some((sec) => isPlainObject(parsed[sec]));
    if (!hasAnyKnownSection) {
      throw new Error('UNRECOGNIZED_BACKUP_PAYLOAD');
    }
    incomingSettings = parsed;
    languagePresets = sanitizeLanguagePresets(parsed.languagePresets);
    gameProfiles = sanitizeGameProfiles(parsed.gameProfiles);
    translationMemory = sanitizeTranslationMemory(parsed.translationMemory);
    history = sanitizeHistoryItems(parsed.history);
  }

  const preserveSecrets = options.preserveExistingSecrets ?? true;
  const merged = deepClone(currentSettings);
  const importedSections: string[] = [];
  let preservedSecretsCount = 0;

  if (isPlainObject(incomingSettings.ocr)) {
    const incomingOcr = incomingSettings.ocr;
    merged.ocr = {
      ...merged.ocr,
      ...incomingOcr,
      text_clean: isPlainObject(incomingOcr.text_clean)
        ? {
            ...(merged.ocr.text_clean || {
              enabled: true,
              remove_duplicate_chars: false,
              max_duplicate_chars: 2,
              trim_symbols_noise: true,
              remove_empty_lines: true,
              remove_dialogue_brackets: false,
              custom_rules: [],
            }),
            ...incomingOcr.text_clean,
          }
        : merged.ocr.text_clean,
    };
    importedSections.push('ocr');
  }

  if (isPlainObject(incomingSettings.translation)) {
    const incomingTranslation = incomingSettings.translation;
    merged.translation = {
      ...merged.translation,
      ...incomingTranslation,
      ...(Array.isArray(incomingTranslation.glossary_entries)
        ? { glossary_entries: sanitizeGlossaryEntries(incomingTranslation.glossary_entries) }
        : {}),
    };
    importedSections.push('translation');
  }

  if (isPlainObject(incomingSettings.llm)) {
    const incomingLlm = incomingSettings.llm;
    const mergedProviders: Record<string, LlmProviderProfile> = deepClone(merged.llm?.providers || {});
    if (isPlainObject(incomingLlm.providers)) {
      for (const [providerKey, rawProfile] of Object.entries(incomingLlm.providers)) {
        if (!isPlainObject(rawProfile)) continue;
        const existingProfile = mergedProviders[providerKey];
        mergedProviders[providerKey] = {
          ...(existingProfile || {}),
          ...rawProfile,
        } as LlmProviderProfile;
      }
    }
    merged.llm = {
      ...merged.llm,
      ...incomingLlm,
      providers: mergedProviders,
    };
    importedSections.push('llm');
  }

  if (isPlainObject(incomingSettings.subtitles)) {
    merged.subtitles = {
      ...merged.subtitles,
      ...incomingSettings.subtitles,
    };
    importedSections.push('subtitles');
  }

  if (isPlainObject(incomingSettings.speech)) {
    merged.speech = {
      ...merged.speech,
      ...incomingSettings.speech,
    };
    importedSections.push('speech');
  }

  if (isPlainObject(incomingSettings.tts)) {
    merged.tts = {
      ...merged.tts,
      ...incomingSettings.tts,
    };
    importedSections.push('tts');
  }

  if (isPlainObject(incomingSettings.ui)) {
    merged.ui = {
      ...merged.ui,
      ...incomingSettings.ui,
    };
    importedSections.push('ui');
  }

  if (typeof incomingSettings.global_models_dir === 'string') {
    merged.global_models_dir = incomingSettings.global_models_dir;
    importedSections.push('global_models_dir');
  }

  if (Array.isArray(incomingSettings.extra_models_dirs)) {
    merged.extra_models_dirs = incomingSettings.extra_models_dirs
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
    importedSections.push('extra_models_dirs');
  }

  if (typeof incomingSettings.huggingface_cache_dir === 'string') {
    merged.huggingface_cache_dir = incomingSettings.huggingface_cache_dir.trim();
    importedSections.push('huggingface_cache_dir');
  }

  if (Array.isArray(incomingSettings.disabled_plugins)) {
    merged.disabled_plugins = incomingSettings.disabled_plugins.filter(
      (item): item is string => typeof item === 'string'
    );
    importedSections.push('disabled_plugins');
  }

  if (isPlainObject(incomingSettings.plugin_configs)) {
    const nextPluginConfigs = deepClone(merged.plugin_configs || {});
    for (const [pluginId, rawCfg] of Object.entries(incomingSettings.plugin_configs)) {
      if (!isPlainObject(rawCfg)) continue;
      nextPluginConfigs[pluginId] = {
        ...(nextPluginConfigs[pluginId] || {}),
        ...(rawCfg as Record<string, string | number | boolean>),
      };
    }
    merged.plugin_configs = nextPluginConfigs;
    importedSections.push('plugin_configs');
  }

  if (importedSections.length === 0) {
    throw new Error('EMPTY_BACKUP_PAYLOAD');
  }

  if (preserveSecrets) {
    const pairs: Array<[Record<string, unknown>, Record<string, unknown> | undefined, string]> = [
      [merged.ocr as unknown as Record<string, unknown>, currentSettings.ocr as unknown as Record<string, unknown>, 'baidu_api_key'],
      [merged.ocr as unknown as Record<string, unknown>, currentSettings.ocr as unknown as Record<string, unknown>, 'baidu_secret_key'],
      [merged.translation as unknown as Record<string, unknown>, currentSettings.translation as unknown as Record<string, unknown>, 'deepl_api_key'],
      [merged.translation as unknown as Record<string, unknown>, currentSettings.translation as unknown as Record<string, unknown>, 'openai_api_key'],
      [merged.llm as unknown as Record<string, unknown>, currentSettings.llm as unknown as Record<string, unknown>, 'api_key'],
      [merged.speech as unknown as Record<string, unknown>, currentSettings.speech as unknown as Record<string, unknown>, 'groq_api_key'],
      [merged.speech as unknown as Record<string, unknown>, currentSettings.speech as unknown as Record<string, unknown>, 'openai_api_key'],
      [merged.tts as unknown as Record<string, unknown>, currentSettings.tts as unknown as Record<string, unknown>, 'openai_api_key'],
      [merged.tts as unknown as Record<string, unknown>, currentSettings.tts as unknown as Record<string, unknown>, 'gemini_api_key'],
    ];

    for (const [target, existing, key] of pairs) {
      if (restoreSecretIfEmpty(target, existing, key)) {
        preservedSecretsCount += 1;
      }
    }

    if (merged.llm?.providers && currentSettings.llm?.providers) {
      for (const providerKey of Object.keys(merged.llm.providers)) {
        const targetProfile = merged.llm.providers[providerKey] as unknown as Record<string, unknown>;
        const existingProfile = currentSettings.llm.providers[providerKey] as unknown as
          | Record<string, unknown>
          | undefined;
        if (restoreSecretIfEmpty(targetProfile, existingProfile, 'api_key')) {
          preservedSecretsCount += 1;
        }
      }
    }

    if (merged.plugin_configs && currentSettings.plugin_configs) {
      for (const pluginId of Object.keys(merged.plugin_configs)) {
        const targetCfg = merged.plugin_configs[pluginId] as unknown as Record<string, unknown>;
        const existingCfg = currentSettings.plugin_configs[pluginId] as unknown as
          | Record<string, unknown>
          | undefined;
        if (!existingCfg) continue;
        for (const fieldKey of Object.keys(existingCfg)) {
          if (SECRET_KEY_RE.test(fieldKey) && restoreSecretIfEmpty(targetCfg, existingCfg, fieldKey)) {
            preservedSecretsCount += 1;
          }
        }
      }
    }
  }

  return {
    settings: merged,
    languagePresets,
    gameProfiles,
    translationMemory,
    history,
    importedSections,
    preservedSecretsCount,
    schemaVersion,
    wasRedacted,
  };
}
