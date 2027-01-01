import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCatalogFallbackItems,
  buildDefaultInventoryRequests,
  classifyModelLicense,
  computeCatalogPicks,
  computeDownloadFraction,
  computeModelGrade,
  computeModelSpeedLevel,
  detectHardwareTier,
  estimateVramGbFromSize,
  filterInventoryItems,
  formatDownloadEta,
  formatModelBytes,
  formatModelRowTitle,
  getBackendRuntimeRequirement,
  getModelBackendMeta,
  gradeForError,
  groupInventoryByBackend,
  isCommercialSafeLicense,
  isRedundantCatalogEntry,
  isSecondaryModelVariant,
  parseModelRowTitle,
  recommendQuantForHardware,
  resolveActiveTtsLicenseInfo,
  sortInventoryItems,
  summarizeModelInventory,
} from './modelCenter.ts';
import type { RuntimeModelCatalogItem, RuntimeModelInventoryItem } from '../types/index.ts';

test('modelCenter — formatters handle bytes and ETA cleanly', () => {
  assert.equal(formatModelBytes(null), '—');
  assert.equal(formatModelBytes(512), '512 B');
  assert.equal(formatModelBytes(1024 * 1024 * 5), '5.0 MB');
  assert.equal(formatDownloadEta(95), '1m 35s');
  assert.equal(formatDownloadEta(3665), '1h 01m');
});

test('modelCenter — computeDownloadFraction clamps explicit and byte ratios', () => {
  assert.equal(computeDownloadFraction({ downloadedBytes: 50, totalBytes: 100, progress: null }), 0.5);
  assert.equal(computeDownloadFraction({ downloadedBytes: 120, totalBytes: 100, progress: 1.5 }), 1);
  assert.equal(computeDownloadFraction({ downloadedBytes: 0, totalBytes: null, progress: null }), null);
});

test('modelCenter — buildCatalogFallbackItems loads shared catalog entries', () => {
  const catalog = buildCatalogFallbackItems();
  assert.ok(catalog.length >= 10);
  const requests = buildDefaultInventoryRequests(catalog);
  assert.equal(requests.length, catalog.length);
  assert.ok(catalog.some((c) => c.backend === 'whisper' && c.capabilities.includes('transcribe')));
  assert.ok(catalog.some((c) => c.backend === 'fish-speech' && c.capabilities.includes('synthesize')));
});

test('modelCenter — filterInventoryItems and summarizeModelInventory aggregate accurately', () => {
  const sample: RuntimeModelInventoryItem[] = [
    {
      backend: 'whisper',
      displayName: 'Whisper Base',
      package: 'faster-whisper',
      capabilities: ['transcribe'],
      runtimeAvailable: true,
      cuda: true,
      estimatedSizeBytes: 150_000_000,
      estimatedVramGb: 1.0,
      cudaRecommended: true,
      configuredReference: 'base',
      resolvedReference: null,
      downloaded: true,
      sizeBytes: 150_000_000,
      loaded: true,
      loadedCount: 1,
      canDownload: true,
      canDelete: true,
      status: 'loaded',
    },
    {
      backend: 'dots-tts',
      displayName: 'dots.tts MF',
      package: 'dots-tts',
      capabilities: ['synthesize'],
      runtimeAvailable: false,
      cuda: true,
      estimatedSizeBytes: 2_500_000_000,
      estimatedVramGb: 4.5,
      cudaRecommended: true,
      configuredReference: 'dots-studio/dots.tts-mf',
      resolvedReference: null,
      downloaded: false,
      sizeBytes: null,
      loaded: false,
      loadedCount: 0,
      canDownload: true,
      canDelete: false,
      status: 'not-downloaded',
    },
  ];

  assert.equal(filterInventoryItems(sample, 'asr', '').length, 1);
  assert.equal(filterInventoryItems(sample, 'tts', 'dots').length, 1);
  assert.equal(filterInventoryItems(sample, 'installed', '').length, 1);

  const summary = summarizeModelInventory(sample);
  assert.equal(summary.totalCount, 2);
  assert.equal(summary.installedCount, 1);
  assert.equal(summary.loadedCount, 1);
  assert.equal(summary.totalDiskBytes, 150_000_000);
  assert.equal(summary.estimatedVramGb, 1.0);
});

test('modelCenter — grouping hides redundant presets/aliases and separates secondary variants', () => {
  const catalog = buildCatalogFallbackItems();
  const catalogByRef = new Map<string, RuntimeModelCatalogItem>();
  for (const item of catalog) {
    catalogByRef.set(`${item.backend}::${item.value}`, item);
  }

  const inventory: RuntimeModelInventoryItem[] = catalog.map((item) => ({
    backend: item.backend,
    displayName: item.label || item.modelId,
    package: item.package,
    capabilities: item.capabilities,
    runtimeAvailable: item.runtimeAvailable,
    cuda: item.cuda,
    estimatedSizeBytes: item.estimatedSizeBytes ?? null,
    estimatedVramGb: item.estimatedVramGb ?? null,
    cudaRecommended: item.cudaRecommended,
    configuredReference: item.value,
    resolvedReference: null,
    downloaded: false,
    sizeBytes: null,
    loaded: false,
    loadedCount: 0,
    canDownload: true,
    canDelete: false,
    status: 'not-downloaded',
  }));

  const groups = groupInventoryByBackend(inventory, catalogByRef);
  const qwenGroup = groups.find((g) => g.backend === 'qwen3-asr');
  assert.ok(qwenGroup);
  assert.equal(qwenGroup.displayName, 'Qwen3-ASR');
  assert.equal(qwenGroup.allItems.length, 2); // excludes models\Qwen3-ASR-* local presets

  const whisperGroup = groups.find((g) => g.backend === 'whisper');
  assert.ok(whisperGroup);
  assert.ok(!whisperGroup.allItems.some((i) => i.configuredReference === 'large' || i.configuredReference === 'turbo'));
  assert.ok(whisperGroup.primaryItems.some((i) => i.configuredReference === 'large-v3'));
  assert.ok(whisperGroup.secondaryItems.some((i) => i.configuredReference === 'tiny.en'));

  const crisperGroup = groups.find((g) => g.backend === 'crisperwhisper');
  assert.ok(crisperGroup);
  assert.equal(crisperGroup.displayName, 'CrisperWhisper');
  assert.equal(crisperGroup.primaryItems.length, 4);
  assert.equal(crisperGroup.secondaryItems.length, 4);

  assert.equal(formatModelRowTitle('Qwen3-ASR 0.6B — download from Hugging Face'), 'Qwen3-ASR 0.6B');
  assert.equal(formatModelRowTitle('large-v3 — highest quality (Q8_0 GGUF)'), 'large-v3 — highest quality');
  assert.deepEqual(parseModelRowTitle('large-v3 — highest quality (Q8_0 GGUF)'), {
    name: 'large-v3',
    tagline: 'Highest quality',
  });
  assert.deepEqual(parseModelRowTitle('large-v2 (Q8_0 GGUF)'), {
    name: 'large-v2',
    tagline: null,
  });
  assert.deepEqual(parseModelRowTitle('MOSS Transcribe-Diarize 0.9B — reference weights (BF16 GGUF)'), {
    name: 'MOSS Transcribe-Diarize 0.9B',
    tagline: 'Reference weights',
  });

  // Compatibility aliases stay hidden even when reported as downloaded (unless actively loaded)
  const turboItem = inventory.find((i) => i.backend === 'whisper' && i.configuredReference === 'turbo')!;
  assert.equal(isRedundantCatalogEntry({ ...turboItem, downloaded: true }), true);
  assert.equal(isRedundantCatalogEntry({ ...turboItem, downloaded: true, loaded: true }), false);

  // Specialized Whisper models (Breeze-ASR-25) collapse to secondary unless zh is preferred
  const breezeItem = inventory.find((i) => i.backend === 'whisper' && i.configuredReference === 'Breeze-ASR-25')!;
  const breezeMeta = catalogByRef.get('whisper::Breeze-ASR-25');
  assert.equal(isSecondaryModelVariant(breezeItem, breezeMeta, ['en', 'pl']), true);
  assert.equal(isSecondaryModelVariant(breezeItem, breezeMeta, ['zh', 'en']), false);
  assert.equal(getModelBackendMeta('fish-speech').displayName, 'Fish Speech');
  assert.equal(getModelBackendMeta('audiocpp').displayName, 'audio.cpp');
  assert.equal(getBackendRuntimeRequirement('audiocpp'), 'audiocpp');
  assert.equal(getBackendRuntimeRequirement('qwen3-asr'), 'audiocpp');
  assert.equal(getBackendRuntimeRequirement('qwen3-forced-aligner'), 'audiocpp');
  assert.equal(getBackendRuntimeRequirement('crisperwhisper'), 'audiocpp');
  assert.equal(getBackendRuntimeRequirement('dots-tts'), 'audiocpp');
  assert.equal(getBackendRuntimeRequirement('fish-speech'), 'audiocpp');
  assert.equal(getBackendRuntimeRequirement('voxcpm'), 'audiocpp');
  assert.equal(getBackendRuntimeRequirement('whisper'), 'transcribe_cpp');
  assert.equal(getBackendRuntimeRequirement('parakeet'), 'transcribe_cpp');
  assert.equal(getBackendRuntimeRequirement('cohere-transcribe'), 'transcribe_cpp');
  assert.equal(getBackendRuntimeRequirement('canary'), 'transcribe_cpp');
  assert.equal(getBackendRuntimeRequirement('nemotron-asr'), 'transcribe_cpp');
  assert.equal(getBackendRuntimeRequirement('voxtral'), 'transcribe_cpp');
  assert.equal(getBackendRuntimeRequirement('sensevoice'), 'transcribe_cpp');
  assert.equal(getBackendRuntimeRequirement('gigaam'), 'transcribe_cpp');
  assert.equal(getBackendRuntimeRequirement('granite-speech'), 'transcribe_cpp');

  const audiocppGroup = groups.find((g) => g.backend === 'audiocpp');
  const fishGroup = groups.find((g) => g.backend === 'fish-speech');
  const parakeetGroup = groups.find((g) => g.backend === 'parakeet');
  assert.ok(audiocppGroup);
  assert.equal(audiocppGroup.groupKey, 'audiocpp::tts');
  assert.equal(audiocppGroup.displayName, 'audio.cpp — TTS & Voice');
  assert.ok(groups.every((g) => g.displayName !== 'Drama 3'));
  const audiocppGroups = groups.filter((g) => g.backend === 'audiocpp');
  assert.deepEqual(
    audiocppGroups.map((g) => g.groupKey),
    [
      'audiocpp::tts',
      'audiocpp::audio-gen',
      'audiocpp::enhancement',
      'audiocpp::separation',
      'audiocpp::analysis',
    ]
  );
  assert.equal(
    audiocppGroups.reduce((sum, g) => sum + g.allItems.length, 0),
    39
  );
  assert.deepEqual(audiocppGroups[1].capabilities, ['audio_gen']);
  assert.deepEqual(audiocppGroups[2].capabilities, ['enhance']);
  assert.deepEqual(audiocppGroups[3].capabilities, ['separate']);
  assert.deepEqual(audiocppGroups[4].capabilities, ['analyze']);
  const ttsFiltered = filterInventoryItems(inventory, 'tts', '', { catalogByRef });
  assert.ok(ttsFiltered.some((i) => i.configuredReference === 'drama-3'));
  assert.ok(ttsFiltered.some((i) => i.configuredReference === 'kokoro-82m-multilingual'));
  assert.ok(ttsFiltered.some((i) => i.configuredReference === 'cosyvoice3'));
  assert.ok(ttsFiltered.some((i) => i.configuredReference === 'audio8-tts'));
  assert.ok(ttsFiltered.some((i) => i.configuredReference === 'moss-tts-nano'));
  assert.ok(ttsFiltered.some((i) => i.configuredReference === 'fireredtts3'));
  assert.ok(ttsFiltered.some((i) => i.configuredReference === 'fireredtts3-instruct'));
  assert.ok(!ttsFiltered.some((i) => i.configuredReference === 'stable-audio-3-small-sfx'));
  assert.ok(!ttsFiltered.some((i) => i.configuredReference === 'ace-step-1.5'));
  assert.ok(!ttsFiltered.some((i) => i.configuredReference === 'audio-flamingo'));
  assert.ok(!ttsFiltered.some((i) => i.configuredReference === 'mossformer2-se-48k'));
  assert.ok(!ttsFiltered.some((i) => i.configuredReference === 'dbs-tiger-dnr'));
  assert.ok(!ttsFiltered.some((i) => i.configuredReference === 'wespeaker-resnet34-lm'));
  assert.ok(filterInventoryItems(inventory, 'all', 'separation', { catalogByRef }).some((i) => i.configuredReference === 'dbs-tiger-dnr'));
  assert.ok(filterInventoryItems(inventory, 'all', 'sfx', { catalogByRef }).some((i) => i.configuredReference === 'stable-audio-3-small-sfx'));
  assert.ok(fishGroup);
  assert.ok(parakeetGroup);
  assert.equal(parakeetGroup.runtimeKind, 'transcribe_cpp');
  assert.equal(parakeetGroup.primaryItems.length, 14);
  assert.equal(audiocppGroup.runtimeKind, 'audiocpp');
  assert.equal(qwenGroup.runtimeKind, 'audiocpp');
  assert.equal(fishGroup.runtimeKind, 'audiocpp');
  assert.equal(whisperGroup.runtimeKind, 'transcribe_cpp');
  assert.ok(filterInventoryItems(inventory, 'all', 'audio.cpp').some((i) => i.backend === 'audiocpp'));
  assert.ok(filterInventoryItems(inventory, 'all', 'audio.cpp').some((i) => i.backend === 'fish-speech'));

  assert.equal(isRedundantCatalogEntry(inventory.find((i) => i.configuredReference === 'models\\Qwen3-ASR-0.6B')!), true);
  assert.equal(isSecondaryModelVariant(inventory.find((i) => i.configuredReference === 'small_pro')!), true);
});

test('modelCenter — grades, speed levels, and picks match benchmark rubric', () => {
  assert.equal(gradeForError(3.5).letter, 'A');
  assert.equal(gradeForError(6.2).letter, 'B');
  assert.equal(gradeForError(10.0).letter, 'C');
  assert.equal(gradeForError(18.0).letter, 'D');
  assert.equal(gradeForError(25.0).letter, 'F');
  assert.equal(computeModelSpeedLevel(25), 4);
  assert.equal(computeModelSpeedLevel(9), 3);
  assert.equal(computeModelSpeedLevel(2.5), 2);
  assert.equal(computeModelSpeedLevel(0.8), 1);
  assert.equal(computeModelSpeedLevel(null), null);

  const items = buildCatalogFallbackItems();
  const cohere2 = items.find((i) => i.value === 'cohere-transcribe-2.0');
  assert.ok(cohere2, 'cohere-transcribe-2.0 must exist in catalog');
  const gradePl = computeModelGrade(cohere2, ['pl']);
  assert.ok(gradePl && gradePl.letter === 'A', `expected A for pl, got ${gradePl?.letter}`);

  const picks = computeCatalogPicks(items, ['en', 'pl']);
  assert.equal(picks.get('cohere-transcribe::cohere-transcribe-2.0'), 'accurate');

  // Quantization catalog enrichment & new Handy backends
  assert.ok(cohere2.quants && cohere2.quants.length >= 4);
  assert.ok(cohere2.quants.some((q) => q.quant === 'Q4_K_M'));
  assert.ok(cohere2.quants.some((q) => q.quant === 'Q8_0'));
  assert.equal(cohere2.defaultQuant, 'Q8_0');
  assert.ok(items.some((i) => i.backend === 'moonshine' && i.value === 'moonshine-base'));
  assert.ok(items.some((i) => i.backend === 'funasr-nano' && i.value === 'Fun-ASR-MLT-Nano-2512'));
  assert.ok(items.some((i) => i.backend === 'medasr' && i.value === 'medasr'));
  assert.ok(items.some((i) => i.backend === 'diarize' && i.value === 'Nemotron-3-Diarization'));
  assert.ok(items.some((i) => i.backend === 'turn-detection' && i.value === 'smart-turn-v3.2'));

  // Hardware tier & quantization recommendations
  assert.equal(detectHardwareTier({ hasSelectableGpu: false, forcedCpu: false }), 'cpu');
  assert.equal(detectHardwareTier({ hasSelectableGpu: true, vramGb: 12 }), 'gpu-high');
  assert.equal(detectHardwareTier({ hasSelectableGpu: true, vramGb: 6 }), 'gpu-mid');
  assert.equal(detectHardwareTier({ hasSelectableGpu: true, vramGb: 2 }), 'gpu-low');
  assert.equal(detectHardwareTier({ hasSelectableGpu: true, vramGb: 16, forcedCpu: true }), 'cpu');

  assert.equal(recommendQuantForHardware(cohere2.quants, 'cpu', cohere2.defaultQuant), 'Q4_K_M');
  assert.equal(recommendQuantForHardware(cohere2.quants, 'gpu-high', cohere2.defaultQuant), 'Q8_0');
  assert.equal(
    recommendQuantForHardware(
      [
        { quant: 'Q8_0', filename: 'm-q8.gguf', sizeBytes: 2.2 * 1024 ** 3 },
        { quant: 'BF16', filename: 'm-bf16.gguf', sizeBytes: 4.0 * 1024 ** 3 },
        { quant: 'F16', filename: 'm-f16.gguf', sizeBytes: 4.0 * 1024 ** 3 },
      ],
      'gpu-high',
      'Q8_0',
      { vramGb: 24, preferFullPrecision: true }
    ),
    'BF16'
  );
  assert.equal(
    recommendQuantForHardware(
      [
        { quant: 'Q8_0', filename: 'm-q8.gguf', sizeBytes: 6.0 * 1024 ** 3 },
        { quant: 'BF16', filename: 'm-bf16.gguf', sizeBytes: 12.0 * 1024 ** 3 },
      ],
      'gpu-high',
      'Q8_0',
      { vramGb: 24, preferFullPrecision: true }
    ),
    'Q8_0'
  );
  assert.equal(
    recommendQuantForHardware(
      [
        { quant: 'Q8_0', filename: 'm-q8.gguf', sizeBytes: 2.2 * 1024 ** 3 },
        { quant: 'F16', filename: 'm-f16.gguf', sizeBytes: 4.0 * 1024 ** 3 },
      ],
      'gpu-high',
      'Q8_0',
      { vramGb: 24, preferFullPrecision: false }
    ),
    'Q8_0'
  );
  assert.ok((estimateVramGbFromSize(cohere2.quants[0].sizeBytes) ?? 0) > 0);

  const cpuPicks = computeCatalogPicks(items, ['en', 'pl'], 'cpu');
  assert.ok(cpuPicks.size > 0);
});

test('modelCenter — classifyModelLicense and commercial-safe filtering work accurately', () => {
  assert.equal(classifyModelLicense('MIT'), 'commercial-safe');
  assert.equal(classifyModelLicense('Apache-2.0'), 'commercial-safe');
  assert.equal(classifyModelLicense('cc-by-4.0'), 'commercial-safe');
  assert.equal(classifyModelLicense('CC-BY-NC-4.0'), 'non-commercial');
  assert.equal(classifyModelLicense('Fish Audio Research License'), 'non-commercial');
  assert.equal(classifyModelLicense('Non-commercial research'), 'non-commercial');
  assert.equal(classifyModelLicense('Fish Audio Community License (<$500k/yr)'), 'conditional');
  assert.equal(classifyModelLicense('other'), 'conditional');
  assert.equal(classifyModelLicense(null), 'unknown');

  assert.equal(isCommercialSafeLicense('MIT'), true);
  assert.equal(isCommercialSafeLicense('CC-BY-NC-4.0'), false);

  const catalog = buildCatalogFallbackItems();
  const byRef = new Map(catalog.map((c) => [`${c.backend}::${c.value}`, c]));
  const omni = catalog.find((c) => c.value === 'omnivoice');
  assert.equal(omni?.license, 'CC-BY-NC-4.0');
  const kugel = catalog.find((c) => c.value === 'kugelaudio-0-open');
  assert.equal(kugel?.license, 'MIT');
  const moss = catalog.find((c) => c.value === 'moss-tts-local-v1.5');
  assert.equal(moss?.license, 'Apache-2.0');
  const drama = catalog.find((c) => c.value === 'drama-3');
  assert.equal(drama?.license, 'Fish Audio Community License (<$500k/yr)');

  const inv: RuntimeModelInventoryItem[] = [omni!, kugel!, moss!, drama!].map((item) => ({
    backend: item.backend,
    displayName: item.label || item.modelId,
    package: item.package,
    capabilities: item.capabilities,
    runtimeAvailable: true,
    cuda: true,
    estimatedSizeBytes: item.estimatedSizeBytes ?? null,
    estimatedVramGb: item.estimatedVramGb ?? null,
    cudaRecommended: item.cudaRecommended,
    configuredReference: item.value,
    resolvedReference: null,
    downloaded: false,
    sizeBytes: null,
    loaded: false,
    loadedCount: 0,
    canDownload: true,
    canDelete: false,
    status: 'not-downloaded',
  }));
  const safe = filterInventoryItems(inv, 'all', '', {
    commercialOnly: true,
    catalogByRef: byRef,
  });
  assert.deepEqual(
    safe.map((s) => s.configuredReference).sort(),
    ['kugelaudio-0-open', 'moss-tts-local-v1.5']
  );

  const omniLic = resolveActiveTtsLicenseInfo('audiocpp', 'omnivoice', catalog);
  assert.equal(omniLic?.tier, 'non-commercial');
  assert.equal(omniLic?.license, 'CC-BY-NC-4.0');
  const kugelLic = resolveActiveTtsLicenseInfo('audiocpp', 'kugelaudio-0-open', catalog);
  assert.equal(kugelLic?.tier, 'commercial-safe');
  const dramaLic = resolveActiveTtsLicenseInfo('audiocpp', '', catalog);
  assert.equal(dramaLic?.tier, 'conditional');

  const sidonLic = resolveActiveTtsLicenseInfo('audiocpp', 'dialogue-sidon2', catalog);
  assert.equal(sidonLic?.tier, 'non-commercial');
  assert.equal(sidonLic?.license, 'CC-BY-NC-4.0');
  const roformerLic = resolveActiveTtsLicenseInfo('audiocpp', 'bs-roformer-ep368', catalog);
  assert.equal(roformerLic?.tier, 'non-commercial');
  assert.equal(isCommercialSafeLicense(roformerLic?.license), false);

  const redimLic = resolveActiveTtsLicenseInfo('audiocpp', 'redimnet2-plus-lmft', catalog);
  assert.equal(redimLic?.tier, 'non-commercial');

  const voxMeta = catalog.find((c) => c.value === 'openbmb/VoxCPM2');
  assert.equal(voxMeta?.modelCapabilities?.loraRuntime, 'session');
  assert.equal(voxMeta?.modelCapabilities?.loraTraining, 'supported');
  assert.equal(voxMeta?.modelCapabilities?.trainingSampleRateHz, 16000);

  const loraFiltered = filterInventoryItems(inv, 'lora', '', { catalogByRef: byRef });
  assert.deepEqual(
    loraFiltered.map((x) => x.configuredReference).sort(),
    ['drama-3', 'omnivoice']
  );
  const cloneFiltered = filterInventoryItems(inv, 'clone', '', { catalogByRef: byRef });
  assert.equal(cloneFiltered.length, 3);
});

test('modelCenter — sortInventoryItems orders metrics and keeps nulls last', () => {
  const catalog = buildCatalogFallbackItems();
  const byRef = new Map(catalog.map((c) => [`${c.backend}::${c.value}`, c]));
  const refs = ['tiny', 'base', 'large-v3', 'large-v1'];
  const items: RuntimeModelInventoryItem[] = refs.map((ref) => {
    const meta = byRef.get(`whisper::${ref}`)!;
    return {
      backend: meta.backend,
      displayName: meta.label,
      package: meta.package,
      capabilities: meta.capabilities,
      runtimeAvailable: true,
      cuda: true,
      estimatedSizeBytes: meta.estimatedSizeBytes ?? null,
      estimatedVramGb: meta.estimatedVramGb ?? null,
      cudaRecommended: meta.cudaRecommended,
      configuredReference: meta.value,
      resolvedReference: null,
      downloaded: false,
      sizeBytes: null,
      loaded: false,
      loadedCount: 0,
      canDownload: true,
      canDelete: false,
      status: 'not-downloaded',
    };
  });
  const ctx = {
    catalogByRef: byRef,
    preferredLanguages: ['en', 'pl'],
    hardwareTier: 'gpu-high' as const,
    selectedQuants: {},
  };

  const byQualityAsc = sortInventoryItems(items, 'quality', 'asc', ctx).map((i) => i.configuredReference);
  assert.equal(byQualityAsc[0], 'large-v3');
  assert.equal(byQualityAsc[byQualityAsc.length - 1], 'large-v1');

  const bySpeedDesc = sortInventoryItems(items, 'speed', 'desc', ctx).map((i) => i.configuredReference);
  assert.equal(bySpeedDesc[0], 'tiny');
  assert.equal(bySpeedDesc[bySpeedDesc.length - 1], 'large-v1');

  const bySizeAsc = sortInventoryItems(items, 'size', 'asc', ctx).map((i) => i.configuredReference);
  assert.equal(bySizeAsc[0], 'tiny');
});

test('modelCenter — installed filter and group hfCacheCount include raw HF training weights separately', () => {
  const catalog = buildCatalogFallbackItems();
  const byRef = new Map(catalog.map((c) => [`${c.backend}::${c.value}`, c]));
  const makeItem = (
    backend: string,
    ref: string,
    overrides: Partial<RuntimeModelInventoryItem>
  ): RuntimeModelInventoryItem => {
    const meta = byRef.get(`${backend}::${ref}`)!;
    return {
      backend,
      displayName: meta.label,
      package: meta.package,
      capabilities: meta.capabilities,
      runtimeAvailable: true,
      cuda: true,
      estimatedSizeBytes: meta.estimatedSizeBytes ?? null,
      estimatedVramGb: meta.estimatedVramGb ?? null,
      cudaRecommended: true,
      configuredReference: ref,
      resolvedReference: null,
      downloaded: false,
      sizeBytes: null,
      loaded: false,
      loadedCount: 0,
      canDownload: true,
      canDelete: false,
      status: 'not-downloaded',
      ...overrides,
    };
  };

  const items = [
    makeItem('audiocpp', 'drama-3', {
      downloaded: true,
      modelRevision: 'gguf',
      hfCacheDownloaded: true,
    }),
    makeItem('audiocpp', 'qwen3-tts-1.7b-base', {
      downloaded: false,
      hfCacheDownloaded: true,
      hfCacheRepoId: 'Qwen/Qwen3-TTS-12Hz-1.7B-Base',
      hfCacheSizeBytes: 4_500_000_000,
    }),
    makeItem('audiocpp', 'omnivoice', {
      downloaded: false,
      hfCacheDownloaded: false,
    }),
  ];

  const installed = filterInventoryItems(items, 'installed', '', { catalogByRef: byRef });
  assert.deepEqual(
    installed.map((i) => i.configuredReference),
    ['drama-3', 'qwen3-tts-1.7b-base']
  );

  const groups = groupInventoryByBackend(items, byRef);
  const ttsGroup = groups.find((g) => g.groupKey === 'audiocpp::tts');
  assert.ok(ttsGroup);
  assert.equal(ttsGroup.installedCount, 1);
  assert.equal(ttsGroup.hfCacheCount, 1);
});

test('modelCenter — hfBase filter and HF metadata for training bases', () => {
  const catalog = buildCatalogFallbackItems();
  const byRef = new Map<string, RuntimeModelCatalogItem>();
  for (const item of catalog) {
    byRef.set(`${item.backend}::${item.value}`, item);
  }

  const qwen06Meta = byRef.get('audiocpp::qwen3-tts-0.6b-base');
  assert.ok(qwen06Meta);
  assert.equal(qwen06Meta.modelCapabilities?.hfEstimatedSizeBytes, 2_516_100_892);
  assert.ok(
    qwen06Meta.modelCapabilities?.hfCompanionRepos?.some(
      (c) => c.repoId === 'Qwen/Qwen3-TTS-Tokenizer-12Hz'
    )
  );

  const omnivoiceMeta = byRef.get('audiocpp::omnivoice');
  assert.ok(omnivoiceMeta);
  assert.equal(omnivoiceMeta.modelCapabilities?.hfEstimatedSizeBytes, 3_267_454_826);

  const inventory: RuntimeModelInventoryItem[] = catalog.map((meta) => ({
    backend: meta.backend,
    displayName: meta.label,
    package: meta.package,
    capabilities: meta.capabilities,
    runtimeAvailable: true,
    cuda: true,
    estimatedSizeBytes: meta.estimatedSizeBytes ?? null,
    estimatedVramGb: meta.estimatedVramGb ?? null,
    cudaRecommended: true,
    configuredReference: meta.value,
    resolvedReference: null,
    downloaded: false,
    sizeBytes: null,
    loaded: false,
    loadedCount: 0,
    canDownload: true,
    canDelete: false,
    status: 'not-downloaded',
  }));

  const hfBases = filterInventoryItems(inventory, 'hfBase', '', { catalogByRef: byRef });
  assert.ok(hfBases.length >= 17);
  assert.ok(hfBases.some((i) => i.configuredReference === 'qwen3-tts-0.6b-base'));
  assert.ok(hfBases.some((i) => i.configuredReference === 'omnivoice'));
  assert.ok(!hfBases.some((i) => i.configuredReference === 'kokoro-82m-multilingual'));
});
