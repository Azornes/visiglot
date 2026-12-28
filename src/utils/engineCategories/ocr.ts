import type { DynamicExtensionInfo, NativePluginInfo } from '../../types/index.ts';
import type { SearchableSelectGroup, SearchableSelectOption } from '../../components/common/SearchableSelect.tsx';
import { getRegisteredDynamicOcr } from '../translatorDetails.ts';
import { stripPluginPrefixes } from '../pluginSchemas.ts';
import sharedCatalog from '../../../catalog.json' with { type: 'json' };
import {
  buildExternalNativePluginOptions,
  createPluginDisabledChecker,
  createReadiness,
  engineT as t,
  filterExternalNativePlugins,
  hasNativePlugin,
  type EngineCategoryMeta,
} from './shared.ts';

// ---------------------------------------------------------------------------
// OCR Engines Categorization
// ---------------------------------------------------------------------------

const ocrAliasRules = sharedCatalog.rules.ocrAliases;
const ocrAliasToCanonical = new Map<string, string>();
for (const [canonical, aliases] of Object.entries(ocrAliasRules.aliases)) {
  ocrAliasToCanonical.set(canonical, canonical);
  for (const alias of aliases) {
    ocrAliasToCanonical.set(alias, canonical);
  }
}

export function canonicalizeOcrId(id: string): string {
  const cleanId = stripPluginPrefixes(id).toLowerCase();
  if (ocrAliasRules.ppocrv6Prefixes.some((prefix) => cleanId.startsWith(prefix))) {
    const tier = cleanId.split(':')[1] || '';
    const norm =
      (ocrAliasRules.ppocrv6Tiers as Record<string, string | undefined>)[tier] ||
      ocrAliasRules.defaultPpocrv6Tier;
    return `pp_ocrv6:${norm}`;
  }
  return ocrAliasToCanonical.get(cleanId) ?? cleanId;
}

export function areOcrIdsEquivalent(idA: string, idB: string): boolean {
  return canonicalizeOcrId(idA) === canonicalizeOcrId(idB);
}

export function getOcrDisplayName(id: string): string {
  const canonical = canonicalizeOcrId(id);
  const ext = getRegisteredDynamicOcr(canonical) || getRegisteredDynamicOcr(id);
  if (ext?.name) {
    return ext.name;
  }
  switch (canonical) {
    case 'windows_ocr':
      return 'Windows OCR';
    case 'one_ocr':
      return 'Windows OneOCR';
    case 'google_free':
      return 'Google Vision Free';
    case 'tesseract':
      return 'Tesseract';
    case 'rapid_ocr':
      return 'RapidOCR';
    case 'pp_ocrv6':
      return 'PP-OCRv6 Small (PaddlePaddle 2026)';
    case 'pp_ocrv6:tiny':
      return t('engineMeta.displayNames.ppOcrv6Tiny');
    case 'pp_ocrv6:small':
      return t('engineMeta.displayNames.ppOcrv6Small');
    case 'pp_ocrv6:medium':
      return t('engineMeta.displayNames.ppOcrv6Medium');
    case 'pp_doclayout':
      return t('engineMeta.displayNames.ppDocLayout');
    case 'baidu':
      return 'Baidu AIP';
    case 'capture2text':
      return 'Capture2Text';
    case 'google_vision_ocr':
      return 'Google Cloud Vision';
    case 'mirage_ocr':
      return 'Mirage OCR (Cactus)';
    default:
      return id;
  }
}

export function getOcrMeta(id: string): EngineCategoryMeta {
  const cleanId = id.trim().toLowerCase();

  if (
    cleanId.includes('windows') ||
    cleanId.includes('one_ocr') ||
    cleanId.includes('oneocr') ||
    cleanId.includes('tesseract') ||
    cleanId.includes('rapid') ||
    cleanId.includes('pp_ocr') ||
    cleanId.includes('ppocr') ||
    cleanId.includes('doclayout') ||
    cleanId.includes('capture2text') ||
    cleanId.includes('mirage') ||
    cleanId.includes('cactus')
  ) {
    return {
      category: 'offline',
      categoryLabel: t('engineMeta.categories.ocrLocalCategory'),
      badgeLabel: t('engineMeta.badges.local'),
      badgeClass: 'new',
      description: t('engineMeta.categories.ocrLocalDesc'),
    };
  }

  if (cleanId.includes('baidu') || cleanId === 'google_vision' || cleanId === 'googlevision') {
    return {
      category: 'api_key',
      categoryLabel: t('engineMeta.categories.ocrApiCategory'),
      badgeLabel: t('engineMeta.badges.apiKey'),
      badgeClass: 'awaiting_permission',
      description: t('engineMeta.categories.ocrApiDesc'),
    };
  }

  return {
    category: 'web_free',
    categoryLabel: t('engineMeta.categories.ocrWebCategory'),
    badgeLabel: 'Web Free',
    badgeClass: 'working',
    description: t('engineMeta.categories.ocrWebDesc'),
  };
}

export const BUILTIN_OCR_IDS = new Set([
  'windows_ocr',
  'one_ocr',
  'oneocr',
  'google_free',
  'google_vision_free',
  'rapid_ocr',
  'pp_ocrv6',
  'pp_doclayout',
  'mirage_ocr',
  'tesseract',
  'tesseract_ocr',
  'capture2text',
  'capture2text_ocr',
  'baidu',
  'baidu_ocr',
  'google_vision',
  'google_vision_ocr',
  'captcha_resolver',
]);

export function isWindowsDesktopHost(): boolean {
  if (typeof navigator === 'undefined' || !navigator.userAgent) {
    return true;
  }
  const ua = navigator.userAgent;
  if (/macintosh|mac os x|darwin|linux|x11/i.test(ua) && !/android/i.test(ua)) {
    return false;
  }
  return true;
}

export interface BuildOcrGroupsOptions {
  dynamicOcrEngines?: DynamicExtensionInfo[];
  nativePlugins?: NativePluginInfo[];
  disabledPlugins?: string[];
  tesseractExePath?: string;
  capture2textExePath?: string;
  baiduApiKey?: string;
  baiduSecretKey?: string;
  googleVisionCredsPath?: string;
  ocrAvailability?: Record<string, boolean>;
  hideUnready?: boolean;
  includeWindowsOnly?: boolean;
  locale?: string;
}

export function buildOcrSelectGroups(
  options: BuildOcrGroupsOptions = {}
): SearchableSelectGroup[] {
  const {
    dynamicOcrEngines = [],
    nativePlugins = [],
    disabledPlugins = [],
    tesseractExePath = '',
    capture2textExePath = '',
    baiduApiKey = '',
    baiduSecretKey = '',
    googleVisionCredsPath = '',
    ocrAvailability = {},
    hideUnready = false,
    includeWindowsOnly = isWindowsDesktopHost(),
  } = options;

  const isPluginDisabled = createPluginDisabledChecker(disabledPlugins, 'ocr');

  const isProbeUnavailable = (id: string) =>
    ocrAvailability[id] === false || ocrAvailability[`${id}_ocr`] === false;

  const isWindowsDll = hasNativePlugin(nativePlugins, 'windows_ocr');
  const isOneOcrDll = hasNativePlugin(nativePlugins, 'one_ocr');
  const isRapidDll = hasNativePlugin(nativePlugins, 'rapid_ocr');
  const isTessDll = hasNativePlugin(nativePlugins, ['tesseract_ocr', 'tesseract']);
  const isC2tDll = hasNativePlugin(nativePlugins, ['capture2text_ocr', 'capture2text']);
  const isGoogleDll = hasNativePlugin(nativePlugins, ['google_free', 'google_vision_free']);
  const isBaiduDll = hasNativePlugin(nativePlugins, ['baidu_ocr', 'baidu']);
  const isGVisionDll = hasNativePlugin(nativePlugins, ['google_vision_ocr', 'google_vision']);

  const externalOcrPlugins = filterExternalNativePlugins(
    nativePlugins,
    'has_ocr',
    BUILTIN_OCR_IDS,
    isPluginDisabled
  );

  const localOptions: SearchableSelectOption[] = [];

  // 1. Windows OCR (Windows only)
  const isWindowsReady =
    includeWindowsOnly && !isPluginDisabled('windows_ocr') && !isProbeUnavailable('windows_ocr');
  if (includeWindowsOnly && (isWindowsReady || !hideUnready)) {
    if (!isPluginDisabled('windows_ocr')) {
      localOptions.push({
        value: 'windows_ocr',
        label: 'Windows Media OCR',
        description: t('engineDescriptions.winrtOcr'),
        badge: isWindowsDll ? '.DLL' : t('engineBadges.builtin'),
        badgeType: isWindowsDll ? 'dll' : 'offline',
        badges: [
          {
            text: isWindowsDll ? '.DLL' : t('engineBadges.builtin'),
            type: isWindowsDll ? 'dll' : 'offline',
          },
          { text: t('engineBadges.readyInstant'), type: 'free' },
        ],
        iconId: 'windows_ocr',
        keywords: ['windows', 'winrt', 'offline', 'lokalny', 'systemowy', 'wbudowany', 'inplace'],
        readiness: isProbeUnavailable('windows_ocr')
          ? createReadiness('disabled', t('engineMeta.readiness.unavailableSystem'))
          : createReadiness('ready', t('engineMeta.readiness.builtinWinrt')),
      });
    }
  }

  // 1b. Windows OneOCR (Snipping Tool / Photos AI, Windows only)
  const isOneOcrReady =
    includeWindowsOnly && !isPluginDisabled('one_ocr') && !isProbeUnavailable('one_ocr');
  if (includeWindowsOnly && (isOneOcrReady || !hideUnready)) {
    if (!isPluginDisabled('one_ocr')) {
      localOptions.push({
        value: 'one_ocr',
        label: 'Windows OneOCR (AI)',
        description: t('engineDescriptions.oneOcr'),
        badge: isOneOcrDll ? '.DLL' : t('engineBadges.local'),
        badgeType: isOneOcrDll ? 'dll' : 'offline',
        badges: [
          {
            text: isOneOcrDll ? '.DLL' : t('engineBadges.local'),
            type: isOneOcrDll ? 'dll' : 'offline',
          },
          { text: 'WINDOWS 11 AI', type: 'neural' },
        ],
        iconId: 'one_ocr',
        keywords: [
          'windows',
          'oneocr',
          'one_ocr',
          'snipping',
          'photos',
          'paint',
          'offline',
          'lokalny',
          'inplace',
          'ai',
          'neural',
        ],
        readiness: isProbeUnavailable('one_ocr')
          ? createReadiness('needs_model', t('engineMeta.readiness.needsOneOcr'))
          : createReadiness('ready', t('engineMeta.readiness.oneOcrReady')),
      });
    }
  }

  // 2. PP-OCRv6 (PaddlePaddle)
  const isPpOcrReady = !isPluginDisabled('pp_ocrv6');
  if (isPpOcrReady || !hideUnready) {
    if (!isPluginDisabled('pp_ocrv6')) {
      localOptions.push({
        value: 'pp_ocrv6',
        label: 'PP-OCRv6 (PaddlePaddle 2026)',
        description: t('engineDescriptions.paddleOcr'),
        badge: t('engineBadges.local'),
        badgeType: 'offline',
        badges: [
          { text: t('engineBadges.local'), type: 'offline' },
          { text: 'NEURAL ONNX', type: 'neural' },
        ],
        iconId: 'pp_ocrv6',
        keywords: ['paddle', 'ppocr', 'pp_ocrv6', 'lokalny', 'offline', 'inplace', 'onnx', 'rust', 'neural', 'ai'],
        readiness:
          ocrAvailability['pp_ocrv6'] === false
            ? createReadiness('needs_model', t('engineMeta.readiness.needsOnnxModel'))
            : createReadiness('ready', t('engineMeta.readiness.rustOnnxReady')),
      });
    }
  }

  // 3. PP-DocLayout-S
  const isPpDocReady = !isPluginDisabled('pp_doclayout');
  if (isPpDocReady || !hideUnready) {
    if (!isPluginDisabled('pp_doclayout')) {
      localOptions.push({
        value: 'pp_doclayout',
        label: t('engineLabels.ppDocLayoutBubbles'),
        description: t('engineDescriptions.docLayout'),
        badge: t('engineBadges.local'),
        badgeType: 'offline',
        badges: [
          { text: t('engineBadges.local'), type: 'offline' },
          { text: t('engineBadges.aiLayout'), type: 'neural' },
        ],
        iconId: 'pp_doclayout',
        keywords: ['doclayout', 'layout', 'struktura', 'tabele', 'dymki', 'lokalny', 'inplace', 'ai', 'neural'],
        readiness:
          ocrAvailability['pp_doclayout'] === false
            ? createReadiness('needs_model', t('engineMeta.readiness.needsDocLayout'))
            : createReadiness('ready', t('engineMeta.readiness.docLayoutReady')),
      });
    }
  }

  // 4. Mirage OCR (Cactus VLM)
  const isMirageReady = !isPluginDisabled('mirage_ocr');
  if (isMirageReady || !hideUnready) {
    if (!isPluginDisabled('mirage_ocr')) {
      localOptions.push({
        value: 'mirage_ocr',
        label: 'Mirage OCR (Cactus VLM)',
        description: t('engineDescriptions.cactusVlm'),
        badge: 'AI / VLM',
        badgeType: 'ai',
        badges: [
          { text: t('engineBadges.local'), type: 'offline' },
          { text: 'AI / VLM', type: 'ai' },
        ],
        iconId: 'mirage_ocr',
        keywords: [
          'mirage',
          'cactus',
          'vlm',
          'llm',
          'ai',
          'model',
          'lokalny',
          'offline',
          'inplace',
          'sztuczna inteligencja',
        ],
        readiness:
          ocrAvailability['mirage_ocr'] === false
            ? createReadiness('needs_model', t('engineMeta.readiness.needsMirage'))
            : createReadiness('ready', t('engineMeta.readiness.mirageReady')),
      });
    }
  }

  // 5. RapidOCR
  const isRapidReady = !isPluginDisabled('rapid_ocr') && !isProbeUnavailable('rapid_ocr');
  if (isRapidReady || !hideUnready) {
    if (!isPluginDisabled('rapid_ocr')) {
      localOptions.push({
        value: 'rapid_ocr',
        label: 'RapidOCR (ONNX)',
        description: t('engineDescriptions.nativeOnnxOcr'),
        badge: isRapidDll ? '.DLL' : t('engineBadges.local'),
        badgeType: isRapidDll ? 'dll' : 'offline',
        badges: [
          { text: isRapidDll ? '.DLL' : t('engineBadges.local'), type: isRapidDll ? 'dll' : 'offline' },
          { text: 'NEURAL ONNX', type: 'neural' },
        ],
        iconId: 'rapid_ocr',
        keywords: ['rapid', 'rapidocr', 'onnx', 'rust', 'offline', 'lokalny', 'inplace', 'neural', 'ai'],
        readiness:
          ocrAvailability['rapid_ocr'] === false
            ? createReadiness('needs_model', t('engineMeta.readiness.needsRapidOcr'))
            : createReadiness('ready', t('engineMeta.readiness.nativeOnnxReady')),
      });
    }
  }

  // 6. Tesseract OCR
  const tessConfigured = Boolean(tesseractExePath?.trim()) && !isProbeUnavailable('tesseract');
  if (tessConfigured || !hideUnready) {
    if (!isPluginDisabled('tesseract_ocr') && !isPluginDisabled('tesseract')) {
      localOptions.push({
        value: 'tesseract',
        label: t('engineMeta.options.tesseractLabel'),
        description: tessConfigured
          ? t('engineMeta.options.tesseractReadyDesc')
          : t('engineMeta.options.tesseractNeedsDesc'),
        badge: tessConfigured
          ? isTessDll
            ? '.DLL'
            : t('engineBadges.exeFile')
          : t('engineBadges.noFile'),
        badgeType: tessConfigured ? (isTessDll ? 'dll' : 'offline') : 'api',
        badges: [
          {
            text: tessConfigured
              ? isTessDll
                ? '.DLL'
                : t('engineBadges.exeFile')
              : t('engineBadges.noFile'),
            type: tessConfigured ? (isTessDll ? 'dll' : 'offline') : 'api',
          },
          { text: 'OFFLINE', type: 'default' },
        ],
        iconId: 'tesseract',
        keywords: ['tesseract', 'tess', 'offline', 'lokalny', 'dymek', 'exe'],
        readiness: tessConfigured
          ? createReadiness('ready', t('engineMeta.readiness.tesseractConfigured'))
          : createReadiness('needs_config', t('engineMeta.readiness.tesseractRequired')),
      });
    }
  }

  // 7. Capture2Text (Windows only)
  const c2tConfigured =
    includeWindowsOnly && Boolean(capture2textExePath?.trim()) && !isProbeUnavailable('capture2text');
  if (includeWindowsOnly && (c2tConfigured || !hideUnready)) {
    if (!isPluginDisabled('capture2text_ocr') && !isPluginDisabled('capture2text')) {
      localOptions.push({
        value: 'capture2text',
        label: t('engineMeta.options.c2tLabel'),
        description: c2tConfigured
          ? t('engineMeta.options.c2tReadyDesc')
          : t('engineMeta.options.c2tNeedsDesc'),
        badge: c2tConfigured
          ? isC2tDll
            ? '.DLL'
            : t('engineBadges.exeFile')
          : t('engineBadges.noFile'),
        badgeType: c2tConfigured ? (isC2tDll ? 'dll' : 'offline') : 'api',
        badges: [
          {
            text: c2tConfigured
              ? isC2tDll
                ? '.DLL'
                : t('engineBadges.exeFile')
              : t('engineBadges.noFile'),
            type: c2tConfigured ? (isC2tDll ? 'dll' : 'offline') : 'api',
          },
          { text: 'OFFLINE', type: 'default' },
        ],
        iconId: 'capture2text',
        keywords: ['capture2text', 'cli', 'offline', 'lokalny', 'dymek', 'exe'],
        readiness: c2tConfigured
          ? createReadiness('ready', t('engineMeta.readiness.c2tConfigured'))
          : createReadiness('needs_config', t('engineMeta.readiness.c2tRequired')),
      });
    }
  }

  // Web Free options
  const webFreeOptions: SearchableSelectOption[] = [];

  const isGoogleFreeReady =
    !isPluginDisabled('google_free') && !isPluginDisabled('google_vision_free');
  if (isGoogleFreeReady || !hideUnready) {
    if (!isPluginDisabled('google_free') && !isPluginDisabled('google_vision_free')) {
      webFreeOptions.push({
        value: 'google_free',
        label: 'Google Vision Free Proxy',
        description: t('engineDescriptions.googleVisionFree'),
        badge: isGoogleDll ? '.DLL' : 'WEB FREE',
        badgeType: isGoogleDll ? 'dll' : 'free',
        badges: [
          { text: isGoogleDll ? '.DLL' : 'WEB FREE', type: isGoogleDll ? 'dll' : 'free' },
          { text: t('engineBadges.readyInstant'), type: 'free' },
        ],
        iconId: 'google_free',
        keywords: ['google', 'vision', 'free', 'darmowy', 'web', 'inplace', 'captcha', 'proxy'],
        readiness: createReadiness('ready', t('engineMeta.readiness.freeWebEndpoint')),
      });
    }
  }

  const validDynamic = dynamicOcrEngines.filter(
    (d) =>
      (!hideUnready ||
        (d.enabled &&
          !d.id.toLowerCase().includes('template') &&
          !d.id.toLowerCase().includes('example'))) &&
      !isPluginDisabled(d.id) &&
      d.id !== 'google_vision_free'
  );

  for (const d of validDynamic) {
    webFreeOptions.push({
      value: d.id,
      label: d.name,
      description: d.description || t('engineMeta.options.quickjsDesc', { version: d.version }),
      badge: d.enabled ? `JS v${d.version}` : t('engineBadges.disabled'),
      badgeType: d.enabled ? 'dynamic' : 'api',
      badges: [
        {
          text: d.enabled ? `JS v${d.version}` : t('engineBadges.disabled'),
          type: d.enabled ? 'dynamic' : 'api',
        },
        { text: 'WEB OCR', type: 'default' },
      ],
      iconId: d.id,
      keywords: ['js', 'quickjs', d.id, d.name, 'dynamiczny'],
      readiness: createReadiness(
        d.enabled ? 'ready' : 'disabled',
        d.enabled
          ? t('engineMeta.readiness.quickjsReady', { version: d.version })
          : t('engineMeta.readiness.disabledDefault')
      ),
    });
  }

  // Cloud API Key options
  const apiKeyOptions: SearchableSelectOption[] = [];

  const baiduConfigured =
    Boolean(baiduApiKey?.trim() && baiduSecretKey?.trim()) && !isProbeUnavailable('baidu');
  if (baiduConfigured || !hideUnready) {
    if (!isPluginDisabled('baidu_ocr') && !isPluginDisabled('baidu')) {
      apiKeyOptions.push({
        value: 'baidu',
        label: t('engineMeta.options.baiduLabel'),
        description: baiduConfigured
          ? t('engineMeta.options.baiduReadyDesc')
          : t('engineMeta.options.baiduNeedsDesc'),
        badge: baiduConfigured
          ? isBaiduDll
            ? '.DLL'
            : t('engineBadges.cloudApi')
          : t('engineBadges.noKey'),
        badgeType: 'api',
        badges: [
          {
            text: baiduConfigured
              ? isBaiduDll
                ? '.DLL'
                : t('engineBadges.cloudApi')
              : t('engineBadges.noKey'),
            type: 'api',
          },
        ],
        iconId: 'baidu',
        keywords: ['baidu', 'api', 'chmura', 'cloud', 'chinese', 'dymek'],
        readiness: baiduConfigured
          ? createReadiness('ready', t('engineMeta.readiness.baiduConfigured'))
          : createReadiness('needs_config', t('engineMeta.readiness.baiduRequired')),
      });
    }
  }

  const gVisionConfigured =
    Boolean(googleVisionCredsPath?.trim()) && !isProbeUnavailable('google_vision');
  if (gVisionConfigured || !hideUnready) {
    if (!isPluginDisabled('google_vision_ocr') && !isPluginDisabled('google_vision')) {
      apiKeyOptions.push({
        value: 'google_vision_ocr',
        label: t('engineMeta.options.gvisionLabel'),
        description: gVisionConfigured
          ? t('engineMeta.options.gvisionReadyDesc')
          : t('engineMeta.options.gvisionNeedsDesc'),
        badge: gVisionConfigured
          ? isGVisionDll
            ? '.DLL'
            : t('engineBadges.cloudApi')
          : t('engineBadges.noKey'),
        badgeType: 'api',
        badges: [
          {
            text: gVisionConfigured
              ? isGVisionDll
                ? '.DLL'
                : t('engineBadges.cloudApi')
              : t('engineBadges.noKey'),
            type: 'api',
          },
          { text: 'AI VISION', type: 'ai' },
        ],
        iconId: 'google_vision_ocr',
        keywords: ['google', 'vision', 'cloud', 'api', 'service_account', 'inplace', 'ai'],
        readiness: gVisionConfigured
          ? createReadiness('ready', t('engineMeta.readiness.gvisionConfigured'))
          : createReadiness('needs_config', t('engineMeta.readiness.gvisionRequired')),
      });
    }
  }

  // Native plugin DLLs (.DLL)
  const pluginOptions: SearchableSelectOption[] = buildExternalNativePluginOptions(
    externalOcrPlugins,
    {
      getDescription: (p) => t('engineMeta.options.nativeDllDesc', { fileName: p.file_name }),
      roleKeyword: 'ocr',
    }
  );

  const groups: SearchableSelectGroup[] = [];

  if (localOptions.length > 0) {
    groups.push({
      label: t('engineLabels.localOcrEngines'),
      iconId: 'windows_ocr',
      options: localOptions,
    });
  }

  if (webFreeOptions.length > 0) {
    groups.push({
      label: t('engineLabels.freeWebEngines'),
      iconId: 'google_free',
      options: webFreeOptions,
    });
  }

  if (apiKeyOptions.length > 0) {
    groups.push({
      label: t('engineLabels.officialCloudApi'),
      iconId: 'baidu',
      options: apiKeyOptions,
    });
  }

  if (pluginOptions.length > 0) {
    groups.push({
      label: t('engineMeta.groups.nativeOcrPlugins'),
      iconId: 'plugin',
      options: pluginOptions,
    });
  }

  return groups;
}
