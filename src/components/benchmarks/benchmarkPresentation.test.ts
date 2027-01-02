import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPendingEnginesViewModel,
  clampSplitPercent,
  computeActiveVsRecommendedDelta,
  computeMissingBenchmarksSummary,
  computeRankComparison,
  formatAccuracyVerdict,
  formatBgCleanScoreVerdict,
  formatDeltaPoints,
  formatLocaleDecimal,
  formatGhostingVerdict,
  formatSpeedVerdict,
  getScoreBadgeClass,
  getScoreBarColorClass,
  getScoreTextClass,
  mergeTranslatorSampleMaps,
  partitionClonedTranslators,
  resolveCanonicalActiveOcrId,
  resolveCanonicalActiveTranslatorId,
  resolveDefaultComparedIds,
  splitEnginesByTested,
  summarizeFreshnessRange,
  resolveBenchmarkButtonState,
  buildBenchmarkFailureToastDescriptor,
  filterAndSortBenchmarkProfiles,
} from './benchmarkPresentation.ts';

test('resolveDefaultComparedIds backfills up to 3 tested engines when default selection has 0 or 1 match', () => {
  const ranked = ['GoogleFree', 'BingFree', 'Lingva', 'MyMemory'];
  assert.deepEqual(resolveDefaultComparedIds(ranked, ['GoogleFree', 'DeepL'], 3), [
    'GoogleFree',
    'BingFree',
    'Lingva',
  ]);

  assert.deepEqual(resolveDefaultComparedIds(ranked, ['DeepL'], 3), [
    'GoogleFree',
    'BingFree',
    'Lingva',
  ]);

  // Respects user explicit multi-selection when >= 2 tested engines are chosen
  assert.deepEqual(resolveDefaultComparedIds(ranked, ['BingFree', 'MyMemory'], 3), [
    'BingFree',
    'MyMemory',
  ]);
});

test('computeActiveVsRecommendedDelta computes accurate score and speed differences', () => {
  const delta = computeActiveVsRecommendedDelta({
    activeOcrId: 'tesseract',
    activeTranslatorId: 'BingFree',
    ocrRanked: [
      { id: 'windows_ocr', taskScore: 92, latencyMs: 65 },
      { id: 'tesseract', taskScore: 78, latencyMs: 145 },
    ],
    translatorRanked: [
      { id: 'GoogleFree', taskScore: 90, latencyMs: 85 },
      { id: 'BingFree', taskScore: 84, latencyMs: 125 },
    ],
  });

  assert.ok(delta);
  assert.equal(delta.isAlreadyOptimal, false);
  assert.equal(delta.recommendedCombinedScore, 91);
  assert.equal(delta.activeCombinedScore, 81);
  assert.equal(delta.scoreDelta, 10);
  assert.equal(delta.recommendedTotalLatencyMs, 150);
  assert.equal(delta.activeTotalLatencyMs, 270);
  assert.equal(delta.latencyDeltaMs, -120);
});

test('computeActiveVsRecommendedDelta marks optimal when active matches #1 and handles untested active', () => {
  const optimal = computeActiveVsRecommendedDelta({
    activeOcrId: 'pp_ocrv6:small',
    activeTranslatorId: 'GoogleFree',
    ocrRanked: [{ id: 'pp_ocrv6:small', taskScore: 94, latencyMs: 55 }],
    translatorRanked: [{ id: 'GoogleFree', taskScore: 90, latencyMs: 80 }],
  });
  assert.equal(optimal?.isAlreadyOptimal, true);
  assert.equal(optimal?.scoreDelta, 0);

  const untested = computeActiveVsRecommendedDelta({
    activeOcrId: 'mirage_ocr',
    activeTranslatorId: 'GoogleFree',
    ocrRanked: [{ id: 'windows_ocr', taskScore: 90, latencyMs: 70 }],
    translatorRanked: [{ id: 'GoogleFree', taskScore: 90, latencyMs: 80 }],
  });
  assert.equal(untested?.activeOcrTested, false);
  assert.equal(untested?.activeTranslatorTested, true);
  assert.equal(untested?.scoreDelta, null);
});

test('computeActiveVsRecommendedDelta honors recommendedOverride decimal precision and summarizeFreshnessRange detects mostly stale sets', () => {
  const delta = computeActiveVsRecommendedDelta({
    activeOcrId: 'windows_ocr',
    activeTranslatorId: 'GoogleFree',
    ocrRanked: [
      { id: 'pp_ocrv6:medium', taskScore: 86, latencyMs: 444 },
      { id: 'windows_ocr', taskScore: 85, latencyMs: 292 },
    ],
    translatorRanked: [{ id: 'GoogleFree', taskScore: 95, latencyMs: 79 }],
    recommendedOverride: {
      ocrId: 'pp_ocrv6:medium',
      translatorId: 'GoogleFree',
      combinedScore: 90.5,
      totalLatencyMs: 523,
    },
  });
  assert.ok(delta);
  assert.equal(delta.recommendedCombinedScore, 90.5);
  assert.equal(delta.activeCombinedScore, 90);
  assert.equal(delta.scoreDelta, 0.5);
  assert.equal(delta.latencyDeltaMs, 152);
  assert.equal(formatDeltaPoints(0.5), '0.5');
  assert.equal(formatDeltaPoints(0.5, 'de'), '0,5');
  assert.equal(formatDeltaPoints(0.5, 'pl'), '0,5');
  assert.equal(formatDeltaPoints(0.5, 'en'), '0.5');
  assert.equal(formatDeltaPoints(2.0), '2');
  assert.equal(formatLocaleDecimal(90.5, 'de'), '90,5');
  assert.equal(formatLocaleDecimal(2, 'pl', 1), '2,0');
  assert.equal(formatLocaleDecimal(70.7, 'ar', 1), '70.7');

  const allStale = summarizeFreshnessRange([34, 45, 45, 45, 45, 45]);
  assert.ok(allStale);
  assert.equal(allStale.minDays, 34);
  assert.equal(allStale.maxDays, 45);
  assert.equal(allStale.mostlyStale, true);

  const mixedFresh = summarizeFreshnessRange([2, 5, 10, 45]);
  assert.ok(mixedFresh);
  assert.equal(mixedFresh.mostlyStale, false);

  assert.equal(summarizeFreshnessRange([null, undefined]), null);
});

test('partitionClonedTranslators hides clones by default while keeping active engine and computeRankComparison computes diffs', () => {
  const ranked = [
    { engine: { id: 'GoogleFree', cloneOfEngineId: null }, taskScore: 95 },
    { engine: { id: 'OPUS-MT', cloneOfEngineId: 'GoogleFree' }, taskScore: 95 },
    { engine: { id: 'Lingva', cloneOfEngineId: 'GoogleFree' }, taskScore: 95 },
    { engine: { id: 'DeepL', cloneOfEngineId: null }, taskScore: 91 },
  ];

  const hidden = partitionClonedTranslators(ranked, false, 'GoogleFree');
  assert.deepEqual(
    hidden.visible.map((x) => x.engine.id),
    ['GoogleFree', 'DeepL']
  );
  assert.equal(hidden.hiddenClonesCount, 2);
  assert.equal(hidden.totalClonesCount, 2);

  const keepsActiveClone = partitionClonedTranslators(ranked, false, 'lingva');
  assert.deepEqual(
    keepsActiveClone.visible.map((x) => x.engine.id),
    ['GoogleFree', 'Lingva', 'DeepL']
  );
  assert.equal(keepsActiveClone.hiddenClonesCount, 1);

  const shown = partitionClonedTranslators(ranked, true, 'GoogleFree');
  assert.equal(shown.visible.length, 4);
  assert.equal(shown.hiddenClonesCount, 0);

  const tieFaster = computeRankComparison(86, 444, 86, 324);
  assert.equal(tieFaster.isTiedScore, true);
  assert.equal(tieFaster.scoreDelta, 0);
  assert.equal(tieFaster.latencyDeltaMs, -120);

  const lowerSlower = computeRankComparison(95, 79, 91, 140);
  assert.equal(lowerSlower.isTiedScore, false);
  assert.equal(lowerSlower.scoreDelta, -4);
  assert.equal(lowerSlower.latencyDeltaMs, 61);
});

test('canonical engine IDs, verdicts, split clamp, and partition helpers behave predictably', () => {
  assert.equal(resolveCanonicalActiveOcrId('pp_ocrv6', 'medium'), 'pp_ocrv6:medium');
  assert.equal(resolveCanonicalActiveOcrId('plugin:pp_ocrv6', 'tiny'), 'pp_ocrv6:tiny');
  assert.equal(resolveCanonicalActiveOcrId('dynamic:ocr_space', undefined), 'ocr_space');
  assert.equal(resolveCanonicalActiveOcrId(undefined, undefined), 'windows_ocr');
  assert.equal(resolveCanonicalActiveTranslatorId('dynamic:DeepL'), 'DeepL');
  assert.equal(resolveCanonicalActiveTranslatorId('google_free_translator'), 'GoogleFree');
  assert.equal(resolveCanonicalActiveTranslatorId('plugin:deepl_translator'), 'DeepL');

  assert.equal(formatSpeedVerdict(95).tier, 'instant');
  assert.equal(formatSpeedVerdict(310).tier, 'fast');
  assert.equal(formatSpeedVerdict(900).tier, 'medium');
  assert.equal(formatSpeedVerdict(2100).tier, 'slow');
  assert.equal(formatSpeedVerdict(null).tier, 'unknown');

  assert.equal(formatAccuracyVerdict(91).tier, 'high');
  assert.equal(formatAccuracyVerdict(78).tier, 'good');
  assert.equal(formatAccuracyVerdict(60).tier, 'fair');
  assert.equal(formatAccuracyVerdict(40).tier, 'low');

  assert.equal(formatGhostingVerdict(1.2).tier, 'clean');
  assert.equal(formatGhostingVerdict(5.0).tier, 'slight');
  assert.equal(formatGhostingVerdict(12.4).tier, 'bleed');

  assert.equal(formatBgCleanScoreVerdict(93).tier, 'clean');
  assert.equal(formatBgCleanScoreVerdict(85).tier, 'slight');
  assert.equal(formatBgCleanScoreVerdict(77).tier, 'trace');
  assert.equal(formatBgCleanScoreVerdict(58).tier, 'bleed');

  assert.equal(clampSplitPercent(-10), 5);
  assert.equal(clampSplitPercent(120), 95);
  assert.equal(clampSplitPercent(Number.NaN), 50);

  const split = splitEnginesByTested([
    { id: 'a', tested: true },
    { id: 'b', tested: false },
    { id: 'c', tested: true },
  ]);
  assert.equal(split.tested.length, 2);
  assert.equal(split.pending.length, 1);
});

test('computeMissingBenchmarksSummary detects missing RW/Empty/SFX scenes, stability, partial translators, and pending engines', () => {
  const summary = computeMissingBenchmarksSummary({
    ocrEngines: [
      { id: 'ocr_a', name: 'OCR A', tested: true },
      { id: 'ocr_pending', name: 'OCR Pending', tested: false },
    ],
    translatorEngines: [
      { id: 'tr_full', name: 'Tr Full', tested: true },
      { id: 'tr_partial', name: 'Tr Partial', tested: true },
      { id: 'tr_pending', name: 'Tr Pending', tested: false },
    ],
    recordedOcr: {
      ocr_a: {
        scenes: {
          s_core_1: { success: true },
          s_core_2: { success: false },
          // s_rw_1, s_empty_1, s_tategaki missing
        },
        stabilityReport: undefined,
      },
    },
    recordedTranslators: {
      tr_full: {
        samples: { k1: { success: true }, k2: { success: true } },
      },
      tr_partial: {
        samples: { k1: { success: true } },
      },
    },
    allSceneIds: ['s_core_1', 's_core_2', 's_rw_1', 's_empty_1', 's_tategaki'],
    coreSceneIds: ['s_core_1', 's_core_2'],
    realWorldSceneIds: ['s_rw_1'],
    emptyFrameSceneIds: ['s_empty_1'],
    corpusSampleKeys: ['k1', 'k2'],
  });

  assert.equal(summary.testedOcrWithMissingScenes.length, 1);
  assert.deepEqual(summary.testedOcrWithMissingScenes[0].missingSceneIds, [
    's_core_2',
    's_rw_1',
    's_empty_1',
    's_tategaki',
  ]);
  assert.equal(summary.testedOcrWithMissingScenes[0].missingCoreCount, 1);
  assert.equal(summary.testedOcrWithMissingScenes[0].missingRealWorldCount, 1);
  assert.equal(summary.testedOcrWithMissingScenes[0].missingEmptyFrameCount, 1);
  assert.equal(summary.testedOcrWithMissingScenes[0].missingExtendedCount, 1);
  assert.equal(summary.totalMissingOcrScenes, 4);
  assert.deepEqual(summary.testedOcrWithoutStabilityIds, ['ocr_a']);
  assert.equal(summary.testedTranslatorsWithMissingSamples.length, 1);
  assert.deepEqual(summary.testedTranslatorsWithMissingSamples[0].missingSampleKeys, ['k2']);
  assert.equal(summary.totalMissingTranslatorSamples, 1);
  assert.deepEqual(summary.pendingOcrIds, ['ocr_pending']);
  assert.deepEqual(summary.pendingTranslatorIds, ['tr_pending']);
  assert.equal(summary.totalMissingQuickItems, 6); // 4 scenes + 1 sample + 1 stability
  assert.equal(summary.totalPendingEngines, 2);
});

test('mergeTranslatorSampleMaps preserves earlier successful samples and computes combined latency metrics', () => {
  const merged = mergeTranslatorSampleMaps(
    {
      k1: { success: true, translatedText: 'A', durationMs: 100 },
      k2: { success: false, translatedText: '', durationMs: 50, error: 'timeout' },
    },
    {
      k1: { success: false, translatedText: '', durationMs: 20, error: 'transient' },
      k2: { success: true, translatedText: 'B', durationMs: 200 },
      k3: { success: true, translatedText: 'C', durationMs: 300 },
    }
  );

  assert.equal(merged.successCount, 3);
  assert.equal(merged.samples.k1.translatedText, 'A'); // preserved
  assert.equal(merged.samples.k2.translatedText, 'B'); // filled
  assert.equal(merged.avgLatencyMs, 200);
  assert.equal(merged.p95LatencyMs, 300);
});

test('resolveBenchmarkButtonState switches between idle, testing, hover_stop, stopping and other_disabled', () => {
  // 1. Idle when nothing is running
  assert.equal(
    resolveBenchmarkButtonState('WebSession', null, false, false, false),
    'idle'
  );

  // 2. Testing when this engine is active and not hovered
  assert.equal(
    resolveBenchmarkButtonState('WebSession', 'WebSession', false, false, false),
    'testing'
  );

  // 3. Hover_stop when this engine is active and mouse hovers over it
  assert.equal(
    resolveBenchmarkButtonState('WebSession', 'WebSession', false, false, true),
    'hover_stop'
  );

  // 4. Stopping when user clicked stop and cancellation is pending
  assert.equal(
    resolveBenchmarkButtonState('WebSession', 'WebSession', true, false, true),
    'stopping'
  );
  assert.equal(
    resolveBenchmarkButtonState('WebSession', 'WebSession', true, false, false),
    'stopping'
  );

  // 5. Other engine disabled while WebSession is testing
  assert.equal(
    resolveBenchmarkButtonState('DeepL', 'WebSession', false, false, false),
    'other_disabled'
  );
  assert.equal(
    resolveBenchmarkButtonState('DeepL', 'WebSession', false, false, true),
    'other_disabled'
  );

  // 6. Batch running disables non-active engines but allows active engine to hover_stop
  assert.equal(
    resolveBenchmarkButtonState('DeepL', 'WebSession', false, true, false),
    'other_disabled'
  );
  assert.equal(
    resolveBenchmarkButtonState('WebSession', 'WebSession', false, true, true),
    'hover_stop'
  );
});

test('getScoreBarColorClass and getScoreTextClass map score thresholds consistently', () => {
  assert.equal(getScoreBarColorClass(88), 'bg-emerald-500');
  assert.equal(getScoreBarColorClass(75), 'bg-sky-500');
  assert.equal(getScoreBarColorClass(55), 'bg-amber-500');
  assert.equal(getScoreBarColorClass(54), 'bg-red-500');

  assert.equal(getScoreTextClass(90), 'text-emerald-300');
  assert.equal(getScoreTextClass(80), 'text-sky-300');
  assert.equal(getScoreTextClass(60), 'text-amber-300');
  assert.equal(getScoreTextClass(40), 'text-red-300');

  assert.equal(
    getScoreBadgeClass(88),
    'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
  );
  assert.equal(
    getScoreBadgeClass(75),
    'bg-sky-500/15 text-sky-300 border border-sky-500/35'
  );
  assert.equal(
    getScoreBadgeClass(74),
    'bg-amber-500/15 text-amber-300 border border-amber-500/35'
  );
  assert.equal(
    getScoreBadgeClass(54),
    'bg-rose-500/20 text-rose-200 border border-rose-500/40'
  );
});

test('buildPendingEnginesViewModel categorizes, counts, falls back empty filters, and filters by search query', () => {
  const engines = [
    {
      name: 'Google Vision',
      pendingReason: 'Brak klucza API w ustawieniach',
      failedOnUserPc: true,
    },
    {
      name: 'Yandex Widget',
      pendingReason: 'HTTP 429 rate limit exceeded',
      failedOnUserPc: true,
    },
    {
      name: 'Custom Engine',
      pendingReason: 'Custom failure note',
      failedOnUserPc: true,
      errorClassification: {
        category: 'script_bug' as const,
        label: 'Błąd parsera',
        badgeLabel: 'Bug',
        shortHint: 'Sprawdź selektor',
        description: 'Custom preclassified entry',
      },
    },
  ];

  const configFiltered = buildPendingEnginesViewModel(engines, 'missing_config', '');
  assert.equal(configFiltered.categoryCounts.all, 3);
  assert.equal(configFiltered.categoryCounts.missing_config, 1);
  assert.equal(configFiltered.categoryCounts.rate_limit, 1);
  assert.equal(configFiltered.categoryCounts.script_bug, 1);
  assert.equal(configFiltered.effectiveFilter, 'missing_config');
  assert.deepEqual(
    configFiltered.filtered.map((item) => item.engine.name),
    ['Google Vision']
  );

  const staleFilter = buildPendingEnginesViewModel(engines, 'cloudflare_captcha', '   ');
  assert.equal(staleFilter.effectiveFilter, 'all');
  assert.equal(staleFilter.filtered.length, 3);

  const byReason = buildPendingEnginesViewModel(engines, 'all', 'HTTP 429');
  assert.deepEqual(
    byReason.filtered.map((item) => item.engine.name),
    ['Yandex Widget']
  );

  const byLabel = buildPendingEnginesViewModel(engines, 'all', 'parsera');
  assert.deepEqual(
    byLabel.filtered.map((item) => item.engine.name),
    ['Custom Engine']
  );
});

test('buildBenchmarkFailureToastDescriptor formats config vs generic errors and truncates long messages', () => {
  const longError = 'E'.repeat(250);
  const trCfg = buildBenchmarkFailureToastDescriptor({
    kind: 'translator',
    engineId: 'DeepL',
    lastError: longError,
    isConfigError: true,
    fallbackErrorText: 'connection error',
  });
  assert.equal(trCfg.key, 'benchmarks.runner.engineNeedsConfigToast');
  assert.equal(trCfg.params.error.length, 220);
  assert.ok(trCfg.params.error.endsWith('...'));

  const trEmpty = buildBenchmarkFailureToastDescriptor({
    kind: 'translator',
    engineId: 'BingFree',
    lastError: '   ',
    isConfigError: false,
    fallbackErrorText: 'connection error',
  });
  assert.equal(trEmpty.key, 'benchmarks.runner.translatorFailedToast');
  assert.equal(trEmpty.params.error, 'connection error');

  const ocrCfg = buildBenchmarkFailureToastDescriptor({
    kind: 'ocr',
    engineId: 'google_vision',
    lastError: 'Missing API key',
    isConfigError: true,
    fallbackErrorText: 'no result',
  });
  assert.equal(ocrCfg.key, 'benchmarks.runner.ocrNeedsConfigToast');

  const ocrErr = buildBenchmarkFailureToastDescriptor({
    kind: 'ocr',
    engineId: 'rapid_ocr',
    lastError: null,
    isConfigError: false,
    fallbackErrorText: 'no result',
  });
  assert.equal(ocrErr.key, 'benchmarks.runner.ocrFailedToast');
  assert.equal(ocrErr.params.error, 'no result');
});

test('filterAndSortBenchmarkProfiles filters by status, simulation, query, and sorts tested first', () => {
  const sample = [
    { id: 'pending_b', name: 'Zeta OCR', tested: false, overallScore: 0, extra: 'alpha' },
    { id: 'sim_a', name: 'Sim Engine', tested: true, isSimulated: true, overallScore: 99, extra: 'sim' },
    { id: 'real_low', name: 'Real Low', tested: true, isSimulated: false, overallScore: 70, extra: 'local' },
    { id: 'real_high', name: 'Real High', tested: true, isSimulated: false, overallScore: 92, extra: 'cloud' },
    {
      id: 'cfg_err',
      name: 'Config Needed',
      tested: false,
      failedOnUserPc: true,
      pendingReason: 'Brak klucza API',
      overallScore: 0,
      extra: 'key',
    },
  ];

  const allReal = filterAndSortBenchmarkProfiles(sample, {
    statusFilter: 'all',
    searchQuery: '',
    includeSimulated: false,
    sortColumn: 'overallScore',
    sortAsc: false,
    getSortValue: (item) => item.overallScore,
  });
  assert.deepEqual(
    allReal.map((item) => item.id),
    ['real_high', 'real_low', 'cfg_err', 'pending_b']
  );

  const onlySimulatedIncluded = filterAndSortBenchmarkProfiles(sample, {
    statusFilter: 'tested',
    searchQuery: '',
    includeSimulated: true,
    sortColumn: 'overallScore',
    sortAsc: true,
    getSortValue: (item) => item.overallScore,
  });
  assert.deepEqual(
    onlySimulatedIncluded.map((item) => item.id),
    ['real_low', 'real_high', 'sim_a']
  );

  const missingCfg = filterAndSortBenchmarkProfiles(sample, {
    statusFilter: 'missing_config',
    searchQuery: '',
    includeSimulated: false,
    sortColumn: 'overallScore',
    sortAsc: false,
    getSortValue: (item) => item.overallScore,
  });
  assert.deepEqual(missingCfg.map((item) => item.id), ['cfg_err']);

  const extraMatch = filterAndSortBenchmarkProfiles(sample, {
    statusFilter: 'all',
    searchQuery: 'CLOUD',
    includeSimulated: false,
    sortColumn: 'overallScore',
    sortAsc: false,
    getExtraSearchText: (item) => item.extra,
    getSortValue: (item) => item.overallScore,
  });
  assert.deepEqual(extraMatch.map((item) => item.id), ['real_high']);
});

