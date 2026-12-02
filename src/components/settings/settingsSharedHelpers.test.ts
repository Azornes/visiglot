import test from 'node:test';
import assert from 'node:assert/strict';
import type { CudaGpuInfo, DynamicExtensionInfo } from '../../types/index.ts';
import {
  buildModelCenterActiveCardArgs,
  buildModelCenterStatusSummary,
  filterSelectableCudaGpus,
  getPluginBadgeClassName,
  resolveActiveEngineCardArgs,
} from './settingsSharedHelpers.ts';
import { canonicalizeOcrId } from '../../utils/engineCategories.ts';
import { normalizePluginId } from '../../utils/pluginSchemas.ts';

test('getPluginBadgeClassName resolves tone classes and optional modifiers', () => {
  assert.match(getPluginBadgeClassName('success'), /bg-emerald-500\/15/);
  assert.match(getPluginBadgeClassName('warning'), /bg-amber-500\/15/);
  assert.match(getPluginBadgeClassName('info'), /bg-sky-500\/15/);
  assert.match(getPluginBadgeClassName('blue'), /bg-blue-500\/15/);
  assert.match(getPluginBadgeClassName('purple'), /bg-purple-500\/15/);
  assert.match(getPluginBadgeClassName('accent'), /var\(--accent\)/);
  assert.match(getPluginBadgeClassName('success', 'font-mono truncate'), /font-mono truncate/);
});

test('filterSelectableCudaGpus keeps only selectable GPUs with non-null cudaIndex', () => {
  const input: CudaGpuInfo[] = [
    { name: 'RTX 4090', cudaIndex: 0, selectable: true, backend: 'cuda' } as CudaGpuInfo,
    { name: 'Integrated', cudaIndex: null, selectable: true, backend: 'vulkan' } as unknown as CudaGpuInfo,
    { name: 'Disabled GPU', cudaIndex: 1, selectable: false, backend: 'cuda' } as CudaGpuInfo,
  ];
  const filtered = filterSelectableCudaGpus(input);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].name, 'RTX 4090');
  assert.equal(filtered[0].cudaIndex, 0);
});

test('buildModelCenterStatusSummary handles loading, missing binary/weights, ready, and HTTP override states', () => {
  const t = (key: string, opts?: Record<string, unknown>) =>
    opts ? `${key}:${JSON.stringify(opts)}` : key;

  const loading = buildModelCenterStatusSummary({
    descriptor: { runtimeLabel: 'Audio.cpp' },
    modelRef: 'whisper-small',
    runtimeInstalled: false,
    modelDownloaded: false,
    isLoading: true,
    t,
  });
  assert.equal(loading.tone, 'neutral');
  assert.equal(loading.isReady, false);
  assert.equal(loading.statusTitle, 'settings.runtimeCheckingStatus');

  const missingRuntime = buildModelCenterStatusSummary({
    descriptor: { runtimeLabel: 'Audio.cpp' },
    modelRef: 'whisper-small',
    runtimeInstalled: false,
    modelDownloaded: false,
    isLoading: false,
    t,
  });
  assert.equal(missingRuntime.tone, 'warning');
  assert.match(missingRuntime.statusTitle, /settings\.runtimeBinaryMissingTitle/);

  const missingWeights = buildModelCenterStatusSummary({
    descriptor: { runtimeLabel: 'Audio.cpp' },
    modelRef: 'whisper-small',
    runtimeInstalled: true,
    modelDownloaded: false,
    isLoading: false,
    t,
  });
  assert.equal(missingWeights.tone, 'warning');
  assert.match(missingWeights.statusTitle, /settings\.runtimeWeightsMissingTitle/);

  const ready = buildModelCenterStatusSummary({
    descriptor: { runtimeLabel: 'Audio.cpp' },
    modelRef: 'whisper-small',
    runtimeInstalled: true,
    modelDownloaded: true,
    isLoading: false,
    t,
  });
  assert.equal(ready.tone, 'ready');
  assert.equal(ready.isReady, true);
  assert.match(ready.statusTitle, /settings\.runtimeModelCenterReadyTitle/);

  const httpOverride = buildModelCenterStatusSummary({
    descriptor: { runtimeLabel: 'Fish Speech' },
    modelRef: 'fish-1.5',
    runtimeInstalled: false,
    modelDownloaded: false,
    isLoading: false,
    readyOverride: {
      title: 'Fish HTTP',
      description: 'http://127.0.0.1:8080',
    },
    t,
  });
  assert.equal(httpOverride.tone, 'ready');
  assert.equal(httpOverride.isReady, true);
  assert.equal(httpOverride.statusTitle, 'Fish HTTP');
  assert.equal(httpOverride.statusDesc, 'http://127.0.0.1:8080');
});

test('resolveActiveEngineCardArgs handles special cards, schemas, customMatch, and fallback across domains', () => {
  const dynTranslators: DynamicExtensionInfo[] = [
    {
      id: 'lingva',
      name: 'Lingva Scraper',
      version: '1.0',
      description: 'Web mirror',
      enabled: true,
      configSchema: [{ id: 'instance_url', label: 'URL', type: 'text', required: false }],
    } as DynamicExtensionInfo,
    {
      id: 'simple_dyn',
      name: 'Simple Dynamic',
      version: '1.0',
      description: 'No config ext',
      enabled: true,
    } as DynamicExtensionInfo,
  ];

  // Translation: special card match via normalized GoogleFree -> google_free_translator
  const gfreeCard = resolveActiveEngineCardArgs({
    rawEngineId: 'GoogleFree',
    defaultEngineId: 'GoogleFree',
    category: 'translator',
    dynamicExtensions: dynTranslators,
    useDynamicIdAsNormalized: true,
    keepDynamicPrefixWhenConfigured: true,
    configIcon: 'cfg-icon',
    specialCards: {
      google_free_translator: {
        cleanId: 'google_free_translator',
        statusSummary: { sectionTitle: 'Google Translate', sectionDescription: 'desc', title: 'ok', tone: 'ready' },
      },
    },
    fallback: { icon: 'fb-icon', defaultDescription: 'def', readyTitle: 'ready' },
  });
  assert.equal(gfreeCard.cleanId, 'google_free_translator');
  assert.equal(gfreeCard.statusSummary?.tone, 'ready');

  // Translation: dynamic with schema keeps dynamic: prefix in cleanId
  const dynCard = resolveActiveEngineCardArgs({
    rawEngineId: 'dynamic:lingva',
    defaultEngineId: 'GoogleFree',
    category: 'translator',
    dynamicExtensions: dynTranslators,
    useDynamicIdAsNormalized: true,
    keepDynamicPrefixWhenConfigured: true,
    configIcon: 'cfg-icon',
    getConfiguredExtras: (id) => ({ rendererFooter: id === 'lingva' ? 'footer' : undefined }),
    fallback: { icon: 'fb-icon', defaultDescription: 'def', readyTitle: 'ready' },
  });
  assert.equal(dynCard.cleanId, 'dynamic:lingva');
  assert.equal(dynCard.titleName, 'Lingva Scraper');
  assert.equal(dynCard.dynamicSchema?.length, 1);

  // Translation: dynamic without schema falls back to no-extra-config card without dynamic: prefix
  const dynFallbackCard = resolveActiveEngineCardArgs({
    rawEngineId: 'dynamic:simple_dyn',
    defaultEngineId: 'GoogleFree',
    category: 'translator',
    dynamicExtensions: dynTranslators,
    useDynamicIdAsNormalized: true,
    keepDynamicPrefixWhenConfigured: true,
    configIcon: 'cfg-icon',
    fallback: { icon: 'fb-icon', defaultDescription: 'def', readyTitle: 'ready' },
  });
  assert.equal(dynFallbackCard.cleanId, 'simple_dyn');
  assert.equal(dynFallbackCard.openCardId, 'dynamic:simple_dyn');
  assert.equal(dynFallbackCard.statusSummary?.sectionDescription, 'No config ext');

  // OCR: canonicalizeOcrId normalizes tesseract -> tesseract_ocr with schema
  const ocrCard = resolveActiveEngineCardArgs({
    rawEngineId: 'tesseract',
    defaultEngineId: 'windows_ocr',
    canonicalizeId: canonicalizeOcrId,
    matchDynamicExtension: (ext, _s, cleanId) => normalizePluginId(ext.id) === cleanId,
    configIcon: 'ocr-icon',
    fallback: { icon: 'fb-icon', defaultDescription: 'def', readyTitle: 'ready' },
  });
  assert.equal(ocrCard.cleanId, 'tesseract_ocr');
  assert.equal(ocrCard.icon, 'ocr-icon');

  // Speech: ChromeSpeech maps to special chrome_speech card
  const speechCard = resolveActiveEngineCardArgs({
    rawEngineId: 'ChromeSpeech',
    defaultEngineId: 'chrome_speech',
    category: 'speech',
    configIcon: 'mic-icon',
    specialCards: {
      chrome_speech: {
        cleanId: 'chrome_speech',
        statusSummary: { sectionTitle: 'Chrome', sectionDescription: 'desc', title: 'ok', tone: 'ready' },
      },
    },
    fallback: { icon: 'fb-icon', defaultDescription: 'def', readyTitle: 'ready' },
  });
  assert.equal(speechCard.cleanId, 'chrome_speech');

  // TTS: customMatch intercepts gemini-tts when hasConfig is false
  const geminiTtsCard = resolveActiveEngineCardArgs({
    rawEngineId: 'gemini-tts',
    defaultEngineId: 'web_speech',
    category: 'tts',
    configIcon: 'tts-icon',
    customMatch: ({ normalizedId }) =>
      normalizedId === 'gemini-tts'
        ? { cleanId: 'gemini-tts', titleName: 'Gemini TTS API', openCardId: null }
        : null,
    fallback: { icon: 'fb-icon', defaultDescription: 'def', readyTitle: 'ready' },
  });
  assert.equal(geminiTtsCard.cleanId, 'gemini-tts');
  assert.equal(geminiTtsCard.openCardId, null);
});

test('buildModelCenterActiveCardArgs builds unified card args or returns null without descriptor', () => {
  const t = (key: string, opts?: Record<string, unknown>) =>
    opts ? `${key}:${JSON.stringify(opts)}` : key;

  assert.equal(
    buildModelCenterActiveCardArgs({
      descriptor: null,
      modelRef: 'small',
      runtimeInstalled: false,
      modelDownloaded: false,
      isLoading: false,
      icon: 'icon',
      renderActions: () => 'actions',
      t,
    }),
    null
  );

  const card = buildModelCenterActiveCardArgs({
    descriptor: { backend: 'audiocpp', displayName: 'Audio.cpp', runtimeLabel: 'Audio.cpp' },
    modelRef: 'drama-3',
    runtimeInstalled: true,
    modelDownloaded: false,
    isLoading: false,
    icon: 'hd-icon',
    renderActions: ({ isReady, isLoading }) => `ready=${isReady},loading=${isLoading}`,
    children: 'override-row',
    t,
  });

  assert.ok(card);
  assert.equal(card.cleanId, 'audiocpp');
  assert.equal(card.titleName, 'Audio.cpp');
  assert.equal(card.openCardId, null);
  assert.equal(card.statusSummary?.tone, 'warning');
  assert.equal(card.statusSummary?.actions, 'ready=false,loading=false');
  assert.equal(card.children, 'override-row');
});
