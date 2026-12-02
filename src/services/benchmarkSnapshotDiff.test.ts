import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBenchmarkMarkdownReport,
  compareBenchmarkSnapshotDetailedJson,
  computeDetailedSnapshotDiff,
  formatBenchmarkHardwareLabel,
  formatEnhancedMarkdownReport,
  parseSnapshotJsonToEnhancedRows,
  serializeEnhancedSnapshotJson,
  type EnhancedSnapshotEngineRow,
} from './benchmarkSnapshotDiff.ts';
import {
  ensureMeasuredBenchmarkDataLoaded,
  saveUserMeasuredTranslatorEngine,
  type OcrEngineBenchmarkProfile,
  type TranslatorEngineBenchmarkProfile,
} from './benchmarkEngine.ts';

const BASELINE_ROWS: EnhancedSnapshotEngineRow[] = [
  {
    id: 'rapid_ocr',
    name: 'RapidOCR',
    kind: 'ocr',
    tested: true,
    overallScore: 80.0,
    qualityScore: 84.0,
    warmP50Ms: 140,
    p99Ms: 220,
    ghostingRiskPct: 9.5,
    costUnitUsd: 0,
    valueScore: 88,
    category: 'offline',
  },
  {
    id: 'windows_ocr',
    name: 'Windows OCR',
    kind: 'ocr',
    tested: true,
    overallScore: 76.0,
    qualityScore: 78.0,
    warmP50Ms: 95,
    p99Ms: 160,
    ghostingRiskPct: 12.0,
    costUnitUsd: 0,
    valueScore: 84,
    category: 'offline',
  },
  {
    id: 'GoogleFree',
    name: 'Google Free',
    kind: 'translator',
    tested: true,
    overallScore: 85.0,
    qualityScore: 87.0,
    warmP50Ms: 260,
    p99Ms: 420,
    ghostingRiskPct: null,
    costUnitUsd: 0,
    valueScore: 91,
    category: 'free_web',
  },
  {
    id: 'DeepL',
    name: 'DeepL',
    kind: 'translator',
    tested: true,
    overallScore: 92.0,
    qualityScore: 95.0,
    warmP50Ms: 310,
    p99Ms: 510,
    ghostingRiskPct: null,
    costUnitUsd: 25,
    valueScore: 73,
    category: 'api_key',
  },
];

test('serializeEnhancedSnapshotJson and parseSnapshotJsonToEnhancedRows round-trip cleanly', () => {
  const json = serializeEnhancedSnapshotJson(BASELINE_ROWS, 'Baseline v1', '2026-06-01T12:00:00.000Z');
  const parsed = parseSnapshotJsonToEnhancedRows(json, 'Fallback');
  assert.ok(parsed);
  assert.equal(parsed.label, 'Baseline v1');
  assert.equal(parsed.exportedAt, '2026-06-01T12:00:00.000Z');
  assert.equal(parsed.rows.length, BASELINE_ROWS.length);
  assert.equal(parsed.rows[0].id, 'rapid_ocr');
  assert.equal(parsed.rows[0].ghostingRiskPct, 9.5);
});

test('parseSnapshotJsonToEnhancedRows rejects malformed JSON and non-snapshot objects', () => {
  assert.equal(parseSnapshotJsonToEnhancedRows(''), null);
  assert.equal(parseSnapshotJsonToEnhancedRows('{invalid json'), null);
  assert.equal(parseSnapshotJsonToEnhancedRows('[]'), null);
  assert.equal(parseSnapshotJsonToEnhancedRows('{"hello":"world"}'), null);
});

test('computeDetailedSnapshotDiff reports zero deltas for identical snapshots', () => {
  const report = computeDetailedSnapshotDiff(BASELINE_ROWS, BASELINE_ROWS, {
    baselineLabel: 'Run A',
    currentLabel: 'Run B',
  });
  assert.equal(report.baselineCount, 4);
  assert.equal(report.currentCount, 4);
  assert.equal(report.sharedCount, 4);
  assert.equal(report.improvedCount, 0);
  assert.equal(report.regressedCount, 0);
  assert.equal(report.unchangedCount, 4);
  assert.equal(report.avgScoreDelta, 0);
  assert.equal(report.avgP50DeltaMs, 0);
  assert.equal(report.avgGhostingDeltaPct, 0);
});

test('computeDetailedSnapshotDiff classifies improved, regressed, added, and removed engines accurately', () => {
  const currentRows: EnhancedSnapshotEngineRow[] = [
    // Improved: +4.5 score, -35ms warmP50, -3.5% ghosting
    {
      ...BASELINE_ROWS[0],
      overallScore: 84.5,
      qualityScore: 88.0,
      warmP50Ms: 105,
      ghostingRiskPct: 6.0,
      valueScore: 92,
    },
    // Regressed: +4.5% ghosting & -3.0 score
    {
      ...BASELINE_ROWS[1],
      overallScore: 73.0,
      warmP50Ms: 170,
      ghostingRiskPct: 16.5,
      valueScore: 80,
    },
    // Unchanged: tiny jitter within thresholds
    {
      ...BASELINE_ROWS[2],
      overallScore: 85.4,
      warmP50Ms: 255,
    },
    // DeepL removed, Gemini added
    {
      id: 'gemini',
      name: 'Gemini',
      kind: 'translator',
      tested: true,
      overallScore: 93.0,
      qualityScore: 94.0,
      warmP50Ms: 490,
      p99Ms: 780,
      ghostingRiskPct: null,
      costUnitUsd: 0.35,
      valueScore: 94,
      category: 'llm',
    },
  ];

  const report = computeDetailedSnapshotDiff(BASELINE_ROWS, currentRows, {
    baselineLabel: 'Before',
    currentLabel: 'After',
  });

  assert.equal(report.improvedCount, 1);
  assert.equal(report.regressedCount, 1);
  assert.equal(report.unchangedCount, 1);
  assert.equal(report.addedCount, 1);
  assert.equal(report.removedCount, 1);
  assert.equal(report.sharedCount, 3);

  // Regressed should sort first
  assert.equal(report.deltas[0].id, 'windows_ocr');
  assert.equal(report.deltas[0].status, 'regressed');
  assert.equal(report.deltas[0].deltaScore, -3);
  assert.equal(report.deltas[0].deltaWarmP50Ms, 75);
  assert.equal(report.deltas[0].deltaGhostingPct, 4.5);

  // Improved second
  assert.equal(report.deltas[1].id, 'rapid_ocr');
  assert.equal(report.deltas[1].status, 'improved');
  assert.equal(report.deltas[1].deltaScore, 4.5);
  assert.equal(report.deltas[1].deltaGhostingPct, -3.5);

  // Added third, removed fourth, unchanged last
  assert.equal(report.deltas[2].id, 'gemini');
  assert.equal(report.deltas[2].status, 'added');
  assert.equal(report.deltas[3].id, 'DeepL');
  assert.equal(report.deltas[3].status, 'removed');
  assert.equal(report.deltas[4].id, 'GoogleFree');
  assert.equal(report.deltas[4].status, 'unchanged');
});

test('computeDetailedSnapshotDiff honors latency-only and ghosting-only boundary thresholds and ignores untested rows', () => {
  const base: EnhancedSnapshotEngineRow[] = [
    { ...BASELINE_ROWS[0], id: 'lat_reg', overallScore: 80, warmP50Ms: 100, ghostingRiskPct: 10 },
    { ...BASELINE_ROWS[0], id: 'lat_imp', overallScore: 80, warmP50Ms: 100, ghostingRiskPct: 10 },
    { ...BASELINE_ROWS[0], id: 'ghost_reg', overallScore: 80, warmP50Ms: 100, ghostingRiskPct: 10 },
    { ...BASELINE_ROWS[0], id: 'ghost_imp', overallScore: 80, warmP50Ms: 100, ghostingRiskPct: 10 },
    { ...BASELINE_ROWS[0], id: 'untested_row', tested: false },
  ];
  const curr: EnhancedSnapshotEngineRow[] = [
    { ...base[0], overallScore: 80.0, warmP50Ms: 160 }, // +60ms & score <= 0 -> regressed
    { ...base[1], overallScore: 79.5, warmP50Ms: 60 },  // -40ms & score >= -0.5 -> improved
    { ...base[2], ghostingRiskPct: 13.0 },              // +3.0% ghosting -> regressed
    { ...base[3], ghostingRiskPct: 7.0 },               // -3.0% ghosting -> improved
    { ...base[4], tested: false, overallScore: 10 },    // still untested -> ignored
  ];

  const report = computeDetailedSnapshotDiff(base, curr);
  assert.equal(report.baselineCount, 4);
  assert.equal(report.currentCount, 4);
  assert.equal(report.deltas.find((d) => d.id === 'lat_reg')?.status, 'regressed');
  assert.equal(report.deltas.find((d) => d.id === 'lat_imp')?.status, 'improved');
  assert.equal(report.deltas.find((d) => d.id === 'ghost_reg')?.status, 'regressed');
  assert.equal(report.deltas.find((d) => d.id === 'ghost_imp')?.status, 'improved');
  assert.equal(report.deltas.find((d) => d.id === 'untested_row'), undefined);
});

test('formatEnhancedMarkdownReport produces localized English and Polish Markdown with optional diff table', () => {
  const diff = computeDetailedSnapshotDiff(BASELINE_ROWS, [
    { ...BASELINE_ROWS[0], overallScore: 86.0, warmP50Ms: 110, ghostingRiskPct: 5.5 },
    ...BASELINE_ROWS.slice(1),
  ]);

  const mdEn = formatEnhancedMarkdownReport({
    schemaVersion: 'v2.4',
    useCaseTitle: 'Game HUD Live',
    hardwareLabel: 'WIN32 (x64)',
    locale: 'en',
    generatedAtIso: '2026-06-01T12:00:00Z',
    topOcrs: [
      {
        name: 'RapidOCR',
        overallScore: 86,
        warmP50Ms: 110,
        deviceBucket: 'cpu',
        ghostingRiskPct: 5.5,
        valueScore: 92,
      },
    ],
    topTranslators: [
      {
        name: 'DeepL',
        overallScore: 92,
        warmP50Ms: 310,
        chrf: 95,
        usdPer1MChars: 25,
        valueScore: 73,
      },
    ],
    e2eSummary: {
      ocrName: 'RapidOCR',
      translatorName: 'DeepL',
      combinedScore: 89,
      estimatedWarmLatencyMs: 420,
    },
    audioSummary: {
      stt: { engineId: 'qwen3-asr', sttScore: 95, avgAccuracyPct: 98, avgRealTimeFactor: 0.14 },
      tts: { engineId: 'audiocpp', ttsScore: 92, avgSynthesisMs: 280, avgCharsPerSec: 185 },
      dubbing: {
        engineId: 'audiocpp',
        asrEngineId: 'qwen3-asr',
        dubbingScore: 94,
        slotFitPct: 100,
        avgAsrFidelityPct: 97,
        avgLufs: -16.1,
      },
    },
    diffReport: diff,
  });

  assert.match(mdEn, /## Visiglot Benchmark Report \(v2\.4\)/);
  assert.match(mdEn, /Recommended E2E Combo/);
  assert.match(mdEn, /Audio \/ Speech & Dubbing Lab/);
  assert.match(mdEn, /Dubbing Loop \| audiocpp \+ qwen3-asr \| 94\/100/);
  assert.match(mdEn, /\| 1 \| RapidOCR \| CPU \| 86 pts \| 110 ms \| 5\.5% \| 92\/100 \|/);
  assert.match(mdEn, /\$25\.00/);
  assert.match(mdEn, /### Before vs After Comparison \(Snapshot Diff\)/);
  assert.match(mdEn, /\+6 pts/);
  assert.match(mdEn, /-30 ms/);
  assert.match(mdEn, /-4%/);

  const mdPl = formatEnhancedMarkdownReport({
    schemaVersion: 'v2.4',
    useCaseTitle: 'HUD w Grach',
    hardwareLabel: 'WIN32 (x64)',
    locale: 'pl',
    topOcrs: [],
    topTranslators: [],
    diffReport: diff,
  });

  assert.match(mdPl, /Porównanie Przed vs Po \(Snapshot Diff\)/);
  assert.match(mdPl, /Poprawa/);

  const mdStandalone = formatEnhancedMarkdownReport({
    schemaVersion: 'v3.2-test',
    useCaseTitle: 'Real-Time Games',
    hardwareLabel: 'WIN32 (x64)',
    locale: 'pl',
    topOcrs: [
      { name: 'RapidOCR PP-OCRv4', overallScore: 93.4, warmP50Ms: 48, deviceBucket: 'gpu' },
    ],
    topTranslators: [
      { name: 'DeepL', overallScore: 95.2, warmP50Ms: 310, chrf: 94.1 },
    ],
    e2eSummary: {
      ocrName: 'RapidOCR PP-OCRv4',
      translatorName: 'DeepL',
      combinedScore: 94.3,
      estimatedWarmLatencyMs: 358,
    },
  });

  assert.match(mdStandalone, /## Visiglot Benchmark Report \(v3\.2-test\)/);
  assert.match(mdStandalone, /RapidOCR PP-OCRv4/);
  assert.match(mdStandalone, /DeepL/);
  assert.match(mdStandalone, /94\.3 pkt/);
  assert.ok(!mdStandalone.includes('Snapshot Diff'));
});

test('compareBenchmarkSnapshotDetailedJson handles both portable v1 snapshots and invalid JSON', () => {
  assert.equal(compareBenchmarkSnapshotDetailedJson('{bad'), null);
  const json = serializeEnhancedSnapshotJson(BASELINE_ROWS, 'Baseline v1', '2026-06-01T12:00:00.000Z');
  const diff = compareBenchmarkSnapshotDetailedJson(json, 'Fallback Label');
  assert.ok(diff);
  assert.equal(diff.baselineLabel, 'Baseline v1');
  assert.equal(diff.baselineCount, BASELINE_ROWS.length);
});

test('buildBenchmarkMarkdownReport sorts top tested profiles with optional cost and ghosting columns', () => {
  const ocrProfiles = [
    {
      id: 'windows_ocr',
      name: 'Windows OCR',
      tested: true,
      overallScore: 76,
      warmP50Ms: 95,
      avgLatencyMs: 100,
      deviceBucket: 'cpu',
      category: 'offline',
      scores: { ghostingFree: 88 },
    },
    {
      id: 'rapid_ocr',
      name: 'RapidOCR',
      tested: true,
      overallScore: 91,
      warmP50Ms: 60,
      avgLatencyMs: 70,
      deviceBucket: 'gpu',
      category: 'offline',
      scores: { ghostingFree: 94 },
    },
    {
      id: 'untested_ocr',
      name: 'Untested OCR',
      tested: false,
      overallScore: 99,
      warmP50Ms: 10,
      avgLatencyMs: 10,
      deviceBucket: 'cpu',
      category: 'offline',
      scores: { ghostingFree: 99 },
    },
  ] as unknown as OcrEngineBenchmarkProfile[];

  const translatorProfiles = [
    {
      id: 'GoogleFree',
      name: 'Google Free',
      tested: true,
      overallScore: 84,
      warmP50Ms: 240,
      avgLatencyMs: 260,
      category: 'free_web',
      scores: { contextualQuality: 85 },
    },
    {
      id: 'DeepL',
      name: 'DeepL',
      tested: true,
      overallScore: 93,
      warmP50Ms: 310,
      avgLatencyMs: 320,
      category: 'api_key',
      scores: { contextualQuality: 95 },
    },
  ] as unknown as TranslatorEngineBenchmarkProfile[];

  const mdWithCost = buildBenchmarkMarkdownReport({
    schemaVersion: 'v3.2',
    useCaseTitle: 'HUD Live',
    hardwareLabel: 'WIN32 (x64)',
    locale: 'en',
    ocrProfiles,
    translatorProfiles,
    includeCostAndGhosting: true,
  });
  assert.match(mdWithCost, /\| 1 \| RapidOCR \| GPU \| 91 pts \| 60 ms \| 6% \| \d+\/100 \|/);
  assert.match(mdWithCost, /\| 1 \| DeepL \| 93 pts \| 95% \| 310 ms \|/);
  assert.ok(!mdWithCost.includes('Untested OCR'));

  const mdMinimal = buildBenchmarkMarkdownReport({
    schemaVersion: 'v3.2',
    useCaseTitle: 'HUD Live',
    hardwareLabel: 'WIN32 (x64)',
    locale: 'en',
    ocrProfiles,
    translatorProfiles,
    includeCostAndGhosting: false,
  });
  assert.match(mdMinimal, /\| 1 \| RapidOCR \| GPU \| 91 pts \| 60 ms \| — \| — \|/);
  assert.match(mdMinimal, /\| 1 \| DeepL \| 93 pts \| 95% \| 310 ms \| — \| — \|/);
});

test('parseSnapshotJsonToEnhancedRows parses Format 2 empirical store JSON using imported store metrics', async () => {
  await ensureMeasuredBenchmarkDataLoaded();
  const empiricalJson = JSON.stringify({
    exportedAt: '2026-07-01T10:00:00.000Z',
    ocr: {
      rapid_ocr: {
        id: 'rapid_ocr',
        name: 'RapidOCR',
        tested: true,
        successCount: 1,
        totalScenes: 1,
        avgLatencyMs: 77,
        p95LatencyMs: 95,
        warmP50Ms: 72,
        scenes: {
          scene_game_main_menu: {
            success: true,
            durationMs: 77,
            recognizedText: 'PLAY\nOPTIONS',
            lines: [],
          },
        },
      },
    },
    translators: {
      GoogleFree: {
        id: 'GoogleFree',
        name: 'Google Free',
        tested: true,
        successCount: 1,
        totalSamples: 1,
        avgLatencyMs: 185,
        p95LatencyMs: 240,
        warmP50Ms: 180,
        samples: {
          sample_hud_button: {
            success: true,
            translatedText: 'LISTA ŻYCZEŃ NA STEAM',
            durationMs: 180,
          },
        },
      },
    },
  });

  const parsed = parseSnapshotJsonToEnhancedRows(empiricalJson, 'Imported Empirical');
  assert.ok(parsed);
  assert.equal(parsed.label, 'Imported Empirical');
  assert.equal(parsed.exportedAt, '2026-07-01T10:00:00.000Z');
  const ocrRow = parsed.rows.find((r) => r.id === 'rapid_ocr');
  const trRow = parsed.rows.find((r) => r.id === 'GoogleFree');
  assert.ok(ocrRow && ocrRow.tested);
  assert.equal(ocrRow.warmP50Ms, 72);
  assert.ok(trRow && trRow.tested);
  assert.equal(trRow.warmP50Ms, 180);

  // Verify isolation from live inMemoryUserStore and inclusion of snapshot-only custom engines
  saveUserMeasuredTranslatorEngine({
    id: 'live_session_only_engine',
    name: 'Live Session Only',
    tested: true,
    testedInEnvironment: 'user_pc_live',
    testedAt: '2026-07-02T00:00:00.000Z',
    successCount: 1,
    totalSamples: 1,
    avgLatencyMs: 99,
    p95LatencyMs: 99,
    errorReason: null,
    samples: {
      sample_hud_button: {
        success: true,
        translatedText: 'LISTA ŻYCZEŃ NA STEAM',
        durationMs: 99,
      },
    },
  });

  const snapshotWithCustomEngine = JSON.stringify({
    exportedAt: '2026-07-01T10:00:00.000Z',
    ocr: {},
    translators: {
      snapshot_custom_tr: {
        id: 'snapshot_custom_tr',
        name: 'Snapshot Custom Translator',
        tested: true,
        successCount: 1,
        totalSamples: 1,
        avgLatencyMs: 123,
        p95LatencyMs: 150,
        warmP50Ms: 120,
        samples: {
          sample_hud_button: {
            success: true,
            translatedText: 'LISTA ŻYCZEŃ NA STEAM',
            durationMs: 120,
          },
        },
      },
    },
  });
  const parsedIsolated = parseSnapshotJsonToEnhancedRows(snapshotWithCustomEngine, 'Isolated');
  assert.ok(parsedIsolated);
  assert.ok(parsedIsolated.rows.some((r) => r.id === 'snapshot_custom_tr' && r.tested));
  assert.ok(!parsedIsolated.rows.some((r) => r.id === 'live_session_only_engine'));

  assert.equal(
    formatBenchmarkHardwareLabel({ os: 'windows', arch: 'x86_64', cpuCores: 16 }),
    'WINDOWS (x86_64) • CPU 16T'
  );
  assert.equal(
    formatBenchmarkHardwareLabel({ os: 'linux', arch: 'aarch64', cpuCores: null }),
    'LINUX (aarch64) • CPU ?T'
  );
});
