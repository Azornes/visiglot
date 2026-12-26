import type { NativePluginInfo } from '../../types/index.ts';
import type { SearchableSelectOption } from '../../components/common/SearchableSelect.tsx';
import { getTranslatorInfo } from '../translatorDetails.ts';
import { stripPluginPrefixes, normalizePluginId } from '../pluginSchemas.ts';
import i18n from '../../i18n/index.ts';

export const engineT = (key: string, opts?: Record<string, unknown>): string =>
  String(opts ? i18n.t(key, opts) : i18n.t(key));

export const cleanPluginName = (name: string): string =>
  name.replace(/\s*\(\.(dll|rs)\)\s*/gi, '').trim();

export type PluginDomainKind = 'ocr' | 'translator' | 'speech' | 'tts';

export function createPluginDisabledChecker(
  disabledPlugins: readonly string[],
  domainSuffix: PluginDomainKind
): (id: string) => boolean {
  return (id: string) =>
    disabledPlugins.includes(id) || disabledPlugins.includes(`${id}_${domainSuffix}`);
}

export function hasNativePlugin(
  nativePlugins: readonly NativePluginInfo[],
  candidateIds: string | readonly string[],
  prefixMatch = false
): boolean {
  const candidates = Array.isArray(candidateIds) ? candidateIds : [candidateIds];
  return nativePlugins.some((p) =>
    prefixMatch
      ? candidates.some((prefix) => p.id.startsWith(prefix))
      : candidates.includes(p.id)
  );
}

export function filterExternalNativePlugins(
  nativePlugins: readonly NativePluginInfo[],
  capabilityFlag: 'has_ocr' | 'has_translator' | 'has_speech' | 'has_tts',
  builtinIds: ReadonlySet<string>,
  isDisabled: (id: string) => boolean
): NativePluginInfo[] {
  return nativePlugins.filter(
    (p) => Boolean(p[capabilityFlag]) && !builtinIds.has(p.id) && !isDisabled(p.id)
  );
}

export interface BuildExternalPluginOptionConfig {
  usePluginPrefix?: boolean;
  getDescription: (plugin: NativePluginInfo) => string;
  roleKeyword?: string;
  includeInfoData?: boolean;
}

export function buildExternalNativePluginOption(
  plugin: NativePluginInfo,
  opts: BuildExternalPluginOptionConfig
): SearchableSelectOption {
  const value = opts.usePluginPrefix ? `plugin:${plugin.id}` : plugin.id;
  const cleanName = cleanPluginName(plugin.name);
  return {
    value,
    label: cleanName,
    description: opts.getDescription(plugin),
    badge: '.DLL',
    badgeType: 'dll' as const,
    iconId: value,
    keywords: opts.roleKeyword
      ? [plugin.id, plugin.name, opts.roleKeyword, 'plugin', 'dll']
      : ['plugin', 'dll', plugin.id, plugin.name],
    ...(opts.includeInfoData ? { infoData: getTranslatorInfo(value) } : {}),
    readiness: createReadiness(
      'ready',
      engineT('engineMeta.readiness.nativeDll', { name: cleanName })
    ),
  };
}

export function buildExternalNativePluginOptions(
  plugins: readonly NativePluginInfo[],
  opts: BuildExternalPluginOptionConfig
): SearchableSelectOption[] {
  return plugins.map((plugin) => buildExternalNativePluginOption(plugin, opts));
}

export const BUILTIN_TRANSLATOR_IDS = new Set([
  'google_free_translator',
  'deepl_translator',
  'custom_llm_translator',
  'grok_translator',
  'grok_translator_plugin',
]);

export type ReadinessStatus = 'ready' | 'needs_config' | 'needs_model' | 'disabled';

export interface EngineReadiness {
  status: ReadinessStatus;
  dotColor: string;
  title?: string;
}

export function createReadiness(
  status: ReadinessStatus,
  title?: string
): EngineReadiness {
  switch (status) {
    case 'ready':
      return {
        status,
        dotColor: 'bg-emerald-500',
        title: title || engineT('engineMeta.readiness.readyDefault'),
      };
    case 'needs_config':
      return {
        status,
        dotColor: 'bg-amber-400',
        title: title || engineT('engineMeta.readiness.needsConfigDefault'),
      };
    case 'needs_model':
      return {
        status,
        dotColor: 'bg-sky-400',
        title: title || engineT('engineMeta.readiness.needsModelDefault'),
      };
    case 'disabled':
      return {
        status,
        dotColor: 'bg-zinc-500',
        title: title || engineT('engineMeta.readiness.disabledDefault'),
      };
  }
}

export interface TranslationReadinessOptions {
  disabledPlugins?: string[];
  deeplApiKey?: string;
  openaiApiKey?: string;
  llmApiKey?: string;
  openaiApiUrl?: string;
  hideUnready?: boolean;
}

/**
 * Returns true if the given OpenAI-compatible URL targets a local inference server
 * (localhost, loopback, 0.0.0.0, or default Ollama/LM Studio ports).
 */
export function isLocalLlmEndpoint(url?: string | null): boolean {
  const normalized = (url || '').trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized.includes('localhost') ||
    normalized.includes('127.0.0.1') ||
    normalized.includes('0.0.0.0') ||
    normalized.includes('11434') ||
    normalized.includes('1234')
  );
}

/**
 * Checks whether a translation provider is enabled and has required credentials/endpoints ready.
 */
export function isTranslationProviderReady(
  providerId: string,
  options: TranslationReadinessOptions = {}
): boolean {
  const {
    disabledPlugins = [],
    deeplApiKey = '',
    openaiApiKey = '',
    llmApiKey = '',
    openaiApiUrl = '',
    hideUnready = false,
  } = options;

  const raw = providerId.trim();
  const stripped = stripPluginPrefixes(raw);
  const lower = stripped.toLowerCase();
  const canonical = normalizePluginId(raw, 'translator');

  const isDisabled = disabledPlugins.some((disabledId) => {
    const disabledLower = stripPluginPrefixes(disabledId).toLowerCase();
    return (
      raw === disabledId ||
      raw === `plugin:${disabledId}` ||
      raw === `dynamic:${disabledId}` ||
      disabledLower === lower ||
      disabledLower === `${lower}_translator` ||
      normalizePluginId(disabledId, 'translator').toLowerCase() === canonical.toLowerCase()
    );
  });

  if (isDisabled) return false;
  if (lower === 'disabled') return true;
  if (lower === 'grokweb') return true;
  if (canonical === 'deepl_translator') {
    return !hideUnready || Boolean(deeplApiKey.trim());
  }
  if (canonical === 'custom_llm_translator') {
    return (
      !hideUnready ||
      isLocalLlmEndpoint(openaiApiUrl) ||
      Boolean(openaiApiKey.trim() || llmApiKey.trim())
    );
  }
  if (canonical === 'grok_translator') {
    return !hideUnready;
  }
  return true;
}

export type EngineKind = 'offline' | 'web_free' | 'api_key' | 'llm' | 'disabled';

export interface EngineCategoryMeta {
  category: EngineKind;
  categoryLabel: string;
  badgeLabel: string;
  badgeClass: string;
  description: string;
}
