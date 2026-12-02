import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  summarizeLatencySample,
  computeLatencyBreakdown,
  cleanOcrTextVisiglot,
  hasUiIconContamination,
  matchOcrLinesToBlocks,
  evaluateOcrScene,
  evaluateOcrSceneBlocks,
  resolveSceneOcrLang,
  computeOcrCoverageAdjustedScore,
  evaluateSubtitleChunkBatch,
  evaluateFrameStability,
  assessTranslationPenalties,
  evaluateBurstStressResult,
  assessProfileConsistency,
  getMissingSceneIds,
  computePlaceholderPreservation,
  evaluateHybridCropMetrics,
  detectStubOrEchoTranslation,
  computeLineAlignmentPct,
  computeHybridStageSpeedScore,
  type GtBlockLike,
  type OcrLineLike,
} from './benchmarkMetrics.ts';
import {
  computeBoundingBoxIoU,
  computeRectIntersectionArea,
  computeRectOverflowPct,
} from './benchmark/pureMetrics.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../../');

test('summarizeLatencySample computes count, avg, p50, and p95 while filtering invalid values', () => {
  assert.equal(summarizeLatencySample([]), null);
  assert.equal(summarizeLatencySample([0, -10, Number.NaN, Number.POSITIVE_INFINITY]), null);

  const single = summarizeLatencySample([124.6]);
  assert.deepEqual(single, { count: 1, avgMs: 125, p50Ms: 125, p95Ms: 125 });

  const multi = summarizeLatencySample([300, 100, 0, 200, -1, 400]);
  assert.deepEqual(multi, { count: 4, avgMs: 250, p50Ms: 200, p95Ms: 400 });
});

test('computeLatencyBreakdown separates cold-start model load spikes from steady-state Warm P50/P95', () => {
  // Representative PP-OCRv6 Tiny cold-load spike profile: one 27431ms load + 11 fast runs ~285-370ms
  const tinyDurations = [27431, 310, 345, 295, 360, 325, 285, 340, 315, 355, 330, 305];
  const tinyBreakdown = computeLatencyBreakdown(tinyDurations);

  assert.equal(tinyBreakdown.hasColdStartOutlier, true);
  assert.ok(tinyBreakdown.coldStartMs && tinyBreakdown.coldStartMs >= 27000);
  assert.ok(tinyBreakdown.warmP50Ms < 400, `Expected Warm P50 < 400ms, got ${tinyBreakdown.warmP50Ms}`);
  assert.ok(tinyBreakdown.avgMs > 1500, 'Raw avg must still reflect cold start spike');

  // Measured Windows OCR core scenes from disk (steady low latency without cold outlier)
  const rawOcrPath = path.join(rootDir, 'src/data/measuredOcrRaw.json');
  const rawOcr = JSON.parse(fs.readFileSync(rawOcrPath, 'utf8'));
  const winCoreDurations = Object.entries(rawOcr['windows_ocr'].scenes)
    .filter(([k, s]: [string, any]) => k.startsWith('scene_') && s.success)
    .map(([, s]: [string, any]) => s.durationMs as number);
  const winBreakdown = computeLatencyBreakdown(winCoreDurations);
  assert.equal(winBreakdown.hasColdStartOutlier, false);
  assert.ok(winBreakdown.warmP50Ms > 0 && winBreakdown.warmP50Ms <= 600);

  // Explicit warmup + warm latencies
  const explicitBreakdown = computeLatencyBreakdown([4100, 145, 160, 152, 175], {
    coldStartMs: 4100,
    warmLatencies: [145, 160, 152, 175],
  });
  assert.equal(explicitBreakdown.hasColdStartOutlier, true);
  assert.equal(explicitBreakdown.coldStartMs, 4100);
  assert.equal(explicitBreakdown.warmP50Ms, 152);
  assert.equal(explicitBreakdown.warmP95Ms, 175);

  // Empty or non-positive durations should safely return zeroed breakdown
  const emptyBreakdown = computeLatencyBreakdown([0, -5, Number.NaN]);
  assert.equal(emptyBreakdown.avgMs, 0);
  assert.equal(emptyBreakdown.warmP50Ms, 0);
  assert.equal(emptyBreakdown.warmP95Ms, 0);
  assert.equal(emptyBreakdown.hasColdStartOutlier, false);
});

test('cleanOcrTextVisiglot and hasUiIconContamination mirror Rust cleaner.rs & layout_engine.rs', () => {
  assert.equal(hasUiIconContamination('Q Search plugins...'), true);
  assert.equal(hasUiIconContamination('Filter: All Categories ▼'), true);
  assert.equal(hasUiIconContamination('CONTINUE CAMPAIGN'), false);

  const dirty = '| Q Search plugins...\nFilter: All Categories ▼\n---===\nDzień doooobryyy!';
  const cleaned = cleanOcrTextVisiglot(dirty);
  assert.equal(cleaned.cleaned, 'Search plugins..\nFilter: All Categories\nDzień doobryy!');
  assert.equal(cleaned.strippedIconArtifacts, 2);
  assert.equal(cleaned.strippedNoiseLines, 1);
});

test('matchOcrLinesToBlocks aggregates multi-line blocks and penalizes column over-merging', () => {
  const blocks: GtBlockLike[] = [
    {
      id: 'blk_para',
      sourceText: 'First line of lore Second line of lore Third line of lore',
      lang: 'en',
      tightBounds: { x: 40, y: 40, w: 300, h: 90 },
      safeBounds: { x: 30, y: 30, w: 320, h: 110 },
      lineCount: 3,
    },
    {
      id: 'blk_right_col',
      sourceText: 'Right Column Title',
      lang: 'en',
      tightBounds: { x: 400, y: 40, w: 220, h: 30 },
      safeBounds: { x: 390, y: 30, w: 240, h: 45 },
      lineCount: 1,
    },
  ];

  // 1. Clean multi-line output (3 separate lines matching blk_para + 1 matching blk_right_col)
  const cleanLines: OcrLineLike[] = [
    { text: 'First line of lore', x: 42, y: 42, width: 280, height: 24 },
    { text: 'Second line of lore', x: 42, y: 72, width: 285, height: 24 },
    { text: 'Third line of lore', x: 42, y: 102, width: 270, height: 24 },
    { text: 'Right Column Title', x: 402, y: 42, width: 210, height: 26 },
  ];

  const cleanReport = matchOcrLinesToBlocks(blocks, cleanLines);
  assert.equal(cleanReport.overMergeCount, 0);
  assert.equal(cleanReport.separationScore, 100);
  assert.equal(cleanReport.matchesByBlockId['blk_para'].fragmentCount, 3);
  assert.equal(
    cleanReport.matchesByBlockId['blk_para'].recognizedText,
    'First line of lore Second line of lore Third line of lore'
  );
  assert.deepEqual(cleanReport.matchesByBlockId['blk_para'].unionRect, {
    x: 42,
    y: 42,
    w: 285,
    h: 84,
  });

  // 2. Over-merged line spanning across both columns + UI icon noise
  const overMergedLines: OcrLineLike[] = [
    { text: 'Q First line of lore Right Column Title', x: 40, y: 40, width: 580, height: 28 },
  ];
  const badReport = matchOcrLinesToBlocks(blocks, overMergedLines);
  assert.equal(badReport.overMergeCount, 1);
  assert.equal(badReport.iconNoiseCount, 1);
  assert.ok(badReport.separationScore <= 70);
  assert.ok(badReport.matchesByBlockId['blk_para'].overMergedWith.includes('blk_right_col'));
});

test('resolveSceneOcrLang returns auto for mixed/CJK scenes and explicit iso otherwise', () => {
  assert.equal(resolveSceneOcrLang({ blocks: [{ lang: 'en' }, { lang: 'en' }] }), 'eng');
  assert.equal(resolveSceneOcrLang({ blocks: [{ lang: 'ja' }, { lang: 'zh' }] }), 'auto');
  assert.equal(resolveSceneOcrLang({ blocks: [{ lang: 'en' }, { lang: 'de' }] }), 'auto');
  assert.equal(resolveSceneOcrLang({ blocks: [{ lang: 'ja' }] }), 'ja');
});

test('computeOcrCoverageAdjustedScore rewards full 12/12 coverage over 1/12 partial cherry-pick', () => {
  const full = computeOcrCoverageAdjustedScore(75, 85, 12, 12);
  const partial = computeOcrCoverageAdjustedScore(75, 85, 1, 12);
  assert.equal(full.coverageRatio, 1);
  assert.equal(partial.coverageRatio, 0.08);
  assert.ok(full.overallScore > partial.overallScore + 20);
});

test('parseSubtitleChunkResponse & evaluateSubtitleChunkBatch enforce ChunkManager rules', () => {
  const batch = [
    {
      index: 1,
      sourceText: '{\\an8}[Watch out! The ambush starts now!]',
      requiredTags: ['{\\an8}'],
      requiredTerms: ['zasadzk'],
    },
    {
      index: 2,
      sourceText: '{\\i1}Do not look back until dawn.{\\i0}',
      requiredTags: ['{\\i1}', '{\\i0}'],
      requiredTerms: ['świt'],
    },
  ];

  const goodOut = '1. {\\an8}[Uważaj! Zasadzka właśnie się zaczyna!]\n2. {\\i1}Nie oglądaj się aż do świtu.{\\i0}';
  const goodEval = evaluateSubtitleChunkBatch(goodOut, batch, 48);
  assert.equal(goodEval.lineAlignmentPct, 100);
  assert.equal(goodEval.assTagPreservationPct, 100);
  assert.equal(goodEval.termAccuracyPct, 100);
  assert.equal(goodEval.alignmentError, null);
  assert.equal(goodEval.compositeScore, 100);

  // Merged 2 lines into 1 + lost tags -> harsh penalty
  const brokenOut = '1. Uważaj, zasadzka zaczyna się teraz i nie oglądaj się do świtu.';
  const brokenEval = evaluateSubtitleChunkBatch(brokenOut, batch, 48);
  assert.ok(brokenEval.lineAlignmentPct < 50);
  assert.equal(brokenEval.assTagPreservationPct, 0);
  assert.ok(brokenEval.alignmentError !== null);
  assert.ok(brokenEval.compositeScore < 45);
});

test('evaluateFrameStability measures 0 jitter on stable frames and penalizes box jitter & text flicker', () => {
  const blocks: GtBlockLike[] = [
    {
      id: 'b1',
      sourceText: 'CURRENT OBJECTIVE: SECURE BEACON',
      lang: 'en',
      tightBounds: { x: 50, y: 40, w: 320, h: 24 },
      safeBounds: { x: 40, y: 30, w: 360, h: 44 },
      lineCount: 1,
    },
  ];

  const frame1: OcrLineLike[] = [
    { text: 'CURRENT OBJECTIVE: SECURE BEACON', x: 50, y: 40, width: 320, height: 24 },
  ];
  const frame2Stable: OcrLineLike[] = [
    { text: 'CURRENT OBJECTIVE: SECURE BEACON', x: 50, y: 40, width: 320, height: 24 },
  ];
  const frame3Jitter: OcrLineLike[] = [
    { text: 'CURRENT 0BJECTIVE: SECURE BEACON', x: 56, y: 44, width: 328, height: 26 },
  ];

  const perfect = evaluateFrameStability(blocks, [frame1, frame2Stable, frame2Stable]);
  assert.equal(perfect.avgBoxJitterPx, 0);
  assert.equal(perfect.textFlickerPct, 0);
  assert.equal(perfect.stabilityScore, 100);

  const shaky = evaluateFrameStability(blocks, [frame1, frame2Stable, frame3Jitter]);
  assert.ok(shaky.avgBoxJitterPx > 1.5);
  assert.ok(shaky.textFlickerPct > 40);
  assert.ok(shaky.stabilityScore < 75);
});

test('matchOcrLinesToBlocks aggregates real Rust inpaint_bounds and safe_bounds from OcrLineLike', () => {
  const blocks: GtBlockLike[] = [
    {
      id: 'blk1',
      sourceText: 'Line one Line two',
      lang: 'en',
      tightBounds: { x: 20, y: 20, w: 180, h: 52 },
      safeBounds: { x: 10, y: 12, w: 220, h: 68 },
      lineCount: 2,
    },
  ];
  const lines: OcrLineLike[] = [
    {
      text: 'Line one',
      x: 20,
      y: 20,
      width: 120,
      height: 22,
      inpaint_bounds: { x: 16, y: 17, w: 130, h: 28 },
      safe_bounds: { x: 10, y: 12, w: 220, h: 68 },
    },
    {
      text: 'Line two',
      x: 20,
      y: 48,
      width: 140,
      height: 22,
      inpaint_bounds: { x: 16, y: 44, w: 150, h: 30 },
      safe_bounds: { x: 10, y: 12, w: 220, h: 68 },
    },
  ];

  const report = matchOcrLinesToBlocks(blocks, lines);
  assert.deepEqual(report.matchesByBlockId['blk1'].realInpaintBounds, {
    x: 16,
    y: 17,
    w: 150,
    h: 57,
  });
  assert.deepEqual(report.matchesByBlockId['blk1'].realSafeBounds, {
    x: 10,
    y: 12,
    w: 220,
    h: 68,
  });
});

test('assessTranslationPenalties detects chatty LLM preambles, markdown fences, and untranslated leakage', () => {
  const clean = assessTranslationPenalties(
    'WŁĄCZ V-SYNC',
    'ENABLE V-SYNC',
    'en',
    'pl'
  );
  assert.equal(clean.chattyPenalty, 0);
  assert.equal(clean.untranslatedPenalty, 0);

  const chatty = assessTranslationPenalties(
    'Oto tłumaczenie:\n```Włącz V-Sync```',
    'Enable V-Sync',
    'en',
    'pl'
  );
  assert.equal(chatty.hasChattyPreamble, true);
  assert.equal(chatty.hasMarkdownFence, true);
  assert.equal(chatty.chattyPenalty, 30);

  const cjkLeak = assessTranslationPenalties(
    'Senpai, 無茶な戦い方をしたら nie przeżyjesz!',
    '先輩、そんな無茶な戦い方をしたら命が持ちませんよ！',
    'ja',
    'pl'
  );
  assert.equal(cjkLeak.isUnderTranslated, true);
  assert.ok(cjkLeak.cjkLeakPct > 20);
  assert.ok(cjkLeak.untranslatedPenalty > 8);

  const sourceEcho = assessTranslationPenalties(
    'Restore Default Keybindings',
    'Restore Default Keybindings',
    'en',
    'pl'
  );
  assert.equal(sourceEcho.isUnderTranslated, true);
  assert.equal(sourceEcho.untranslatedPenalty, 35);
});

test('evaluateBurstStressResult scores 5x consecutive requests, HTTP 429 rate limits, and P95 degradation', () => {
  const healthy = evaluateBurstStressResult('GoogleFree', [
    { success: true, durationMs: 140 },
    { success: true, durationMs: 150 },
    { success: true, durationMs: 135 },
    { success: true, durationMs: 160 },
    { success: true, durationMs: 148 },
  ]);
  assert.equal(healthy.burstSuccessRatePct, 100);
  assert.equal(healthy.rateLimitedCount, 0);
  assert.equal(healthy.burstScore, 100);

  const throttled = evaluateBurstStressResult('Yandex', [
    { success: true, durationMs: 200 },
    { success: true, durationMs: 520 },
    { success: false, durationMs: 410, error: 'HTTP 429 Too many requests' },
    { success: false, durationMs: 390, error: 'HTTP 429 Too many requests' },
    { success: true, durationMs: 680 },
  ]);
  assert.equal(throttled.burstSuccessRatePct, 60);
  assert.equal(throttled.rateLimitedCount, 2);
  assert.ok(throttled.degradationRatio > 2.5);
  assert.ok(throttled.burstScore < 20);
});

test('assessProfileConsistency and getMissingSceneIds detect CPU vs DirectML mismatch and 8/12 partial legacy runs', () => {
  const legacyMismatch = assessProfileConsistency({
    id: 'pp_ocrv6',
    tested: true,
    testedScenesCount: 8,
    totalScenesCount: 12,
    warmP50Ms: 4279,
    executionProfile: null,
    activeDevice: 'directml',
    currentSchemaVersion: '2026.11.v2',
  });
  assert.equal(legacyMismatch.hasWarning, true);
  assert.equal(legacyMismatch.warningKind, 'device_mismatch');
  assert.equal(legacyMismatch.recordedDevice, 'cpu');
  assert.equal(legacyMismatch.activeDevice, 'directml');
  assert.equal(legacyMismatch.missingCount, 4);

  const legacyPartial = assessProfileConsistency({
    id: 'windows_ocr',
    tested: true,
    testedScenesCount: 8,
    totalScenesCount: 12,
    warmP50Ms: 230,
    executionProfile: { device: 'cpu' },
    activeDevice: 'cpu',
    currentSchemaVersion: '2026.11.v2',
  });
  assert.equal(legacyPartial.hasWarning, true);
  assert.equal(legacyPartial.warningKind, 'partial_legacy');
  assert.equal(legacyPartial.missingCount, 4);

  const missing = getMissingSceneIds(
    ['s1', 's2', 's3', 's4'],
    { s1: { success: true }, s3: { success: false } }
  );
  assert.deepEqual(missing, ['s2', 's3', 's4']);
});

test('computePlaceholderPreservation preserves keybinds [SHIFT]/[E], sprintf %s/%d, and signed stats +24.5%', () => {
  const intact = computePlaceholderPreservation(
    'Hold [SHIFT] + [E] to deal +24.5% damage (%d hits) to {0}',
    'Przytrzymaj [SHIFT] + [E], aby zadać +24,5% obrażeń (%d trafień) w {0}'
  );
  assert.equal(intact.preservationPct, 100);
  assert.deepEqual(intact.missingTokens, []);

  const broken = computePlaceholderPreservation(
    'Hold [SHIFT] + [E] to deal %d fire damage',
    'Przytrzymaj [ZMIANA] + [E], aby zadać obrażenia od ognia'
  );
  assert.equal(broken.totalTokens, 3);
  assert.equal(broken.preservedTokens, 1);
  assert.ok(broken.preservationPct < 40);
  assert.deepEqual(broken.missingTokens, ['[SHIFT]', '%d']);
});

test('evaluateHybridCropMetrics scores real 2-stage detector + recognizer crop results', () => {
  const res = evaluateHybridCropMetrics({
    detectorId: 'pp_doclayout',
    recognizerId: 'pp_ocrv6:small',
    sceneId: 'scene_manga_bubbles',
    detectorMs: 95,
    separationScore: 96,
    crops: [
      {
        blockId: 'blk1',
        referenceText: 'AWAKEN: CELESTIAL REALM!',
        recognizedText: 'AWAKEN: CELESTIAL REALM!',
        durationMs: 65,
        success: true,
      },
      {
        blockId: 'blk2',
        referenceText: 'CHAPTER 142',
        recognizedText: 'CHAPTER 142',
        durationMs: 55,
        success: true,
      },
    ],
  });
  assert.equal(res.totalWarmMs, 215);
  assert.equal(res.croppedTextAccuracyPct, 100);
  assert.equal(res.cropSuccessCount, 2);
  assert.ok(res.hybridScore >= 95);

  const midSpeed = evaluateHybridCropMetrics({
    detectorId: 'pp_doclayout',
    recognizerId: 'pp_ocrv6:small',
    sceneId: 'scene_mid',
    detectorMs: 200,
    separationScore: 96,
    crops: [
      {
        blockId: 'blk1',
        referenceText: 'Hello World',
        recognizedText: '  hello   world ',
        durationMs: 400,
        success: true,
      },
    ],
  });
  assert.equal(midSpeed.totalWarmMs, 600);
  assert.equal(midSpeed.croppedTextAccuracyPct, 100);
  assert.equal(midSpeed.hybridScore, 97);

  const slowSpeed = evaluateHybridCropMetrics({
    detectorId: 'pp_doclayout',
    recognizerId: 'pp_ocrv6:small',
    sceneId: 'scene_slow',
    detectorMs: 500,
    separationScore: 92,
    crops: [
      {
        blockId: 'blk1',
        referenceText: 'Enable V-Sync',
        recognizedText: 'Enable V-Sync',
        durationMs: 1000,
        success: true,
      },
    ],
  });
  assert.equal(slowSpeed.totalWarmMs, 1500);
  assert.equal(slowSpeed.hybridScore, 94);
});

test('evaluateSubtitleChunkBatch scores lineAlignmentPct across aligned and mismatched line counts', () => {
  const lines = [
    { index: 1, sourceText: 'First line', referenceTranslation: 'Pierwsza linia', requiredTags: [], requiredTerms: [] },
    { index: 2, sourceText: 'Second line', referenceTranslation: 'Druga linia', requiredTags: [], requiredTerms: [] },
  ];
  const aligned = evaluateSubtitleChunkBatch('1. Pierwsza linia\n2. Druga linia', lines, 42);
  assert.equal(aligned.lineAlignmentPct, 100);

  const mismatched = evaluateSubtitleChunkBatch('1. Pierwsza linia', lines, 42);
  assert.equal(mismatched.lineAlignmentPct, 33);
});

test('detectStubOrEchoTranslation normalizes whitespace and casing before echo comparison', () => {
  assert.equal(detectStubOrEchoTranslation('   ENABLE   v-sync  ', 'Enable V-Sync').isStubOrEcho, true);
  assert.equal(detectStubOrEchoTranslation('Włącz V-Sync', 'Enable V-Sync').isStubOrEcho, false);
});

test('computeBoundingBoxIoU and computeRectOverflowPct accurately measure geometry intersections', () => {
  const rectA = { x: 10, y: 10, w: 100, h: 50 };
  const rectB = { x: 60, y: 10, w: 100, h: 50 };
  assert.equal(computeRectIntersectionArea(rectA, rectA), 5000);
  assert.equal(computeRectIntersectionArea(rectA, rectB), 2500);
  assert.equal(computeRectIntersectionArea(rectA, { x: 200, y: 200, w: 10, h: 10 }), 0);

  assert.equal(computeBoundingBoxIoU(rectA, rectA), 100);
  assert.equal(computeBoundingBoxIoU(rectA, { x: 200, y: 200, w: 10, h: 10 }), 0);
  assert.equal(computeBoundingBoxIoU(rectA, rectB), 33.33);

  assert.equal(computeRectOverflowPct({ x: 20, y: 20, w: 50, h: 20 }, rectA), 0);
  assert.equal(computeRectOverflowPct(rectB, rectA), 50);
  assert.equal(computeRectOverflowPct({ x: 0, y: 0, w: 0, h: 10 }, rectA), 0);
});

test('computeLineAlignmentPct and computeHybridStageSpeedScore cover threshold branches', () => {
  assert.equal(computeLineAlignmentPct(0, 0, false), 100);
  assert.equal(computeLineAlignmentPct(3, 5, true), 100);
  assert.equal(computeLineAlignmentPct(1, 2, false), 33);
  assert.equal(computeLineAlignmentPct(1, 5, false, 60), 12);

  assert.equal(computeHybridStageSpeedScore(250), 98);
  assert.equal(computeHybridStageSpeedScore(600), 85);
  assert.equal(computeHybridStageSpeedScore(1500), 61);
  assert.equal(computeHybridStageSpeedScore(10000), 35);
});

test('evaluateOcrSceneBlocks scores boxed OCR lines and falls back to plain-text accuracy', () => {
  const blocks: GtBlockLike[] = [
    {
      id: 'b1',
      sourceText: 'Start Game',
      lang: 'en',
      tightBounds: { x: 10, y: 10, w: 100, h: 30 },
      safeBounds: { x: 8, y: 8, w: 104, h: 34 },
      lineCount: 1,
    },
    {
      id: 'b2',
      sourceText: 'Options',
      lang: 'en',
      tightBounds: { x: 10, y: 60, w: 80, h: 25 },
      safeBounds: { x: 8, y: 58, w: 84, h: 29 },
      lineCount: 1,
    },
  ];

  const boxedEval = evaluateOcrSceneBlocks(
    blocks,
    {
      recognizedText: 'Start Game',
      lines: [{ text: 'Start Game', x: 12, y: 12, width: 96, height: 26 }],
    },
    () => 0
  );
  assert.equal(boxedEval.length, 2);
  assert.equal(boxedEval[0].accuracy, 100);
  assert.ok(boxedEval[0].unionRect !== null);
  assert.equal(boxedEval[1].accuracy, 0);
  assert.equal(boxedEval[1].unionRect, null);

  const plainEval = evaluateOcrSceneBlocks(
    blocks,
    {
      recognizedText: 'Start Game\nOptions',
      lines: [],
    },
    (source, lines) => (lines.includes(source) ? 95 : 0)
  );
  assert.deepEqual(
    plainEval.map((e) => ({ id: e.block.id, accuracy: e.accuracy, unionRect: e.unionRect })),
    [
      { id: 'b1', accuracy: 95, unionRect: null },
      { id: 'b2', accuracy: 95, unionRect: null },
    ]
  );

  const emptyPlainEval = evaluateOcrSceneBlocks(
    blocks,
    { recognizedText: '   ', lines: [] },
    () => 99
  );
  assert.deepEqual(emptyPlainEval.map((e) => e.accuracy), [0, 0]);

  const fullScene = evaluateOcrScene(
    blocks,
    {
      recognizedText: 'Start Game',
      lines: [{ text: 'Start Game', x: 12, y: 12, width: 96, height: 26 }],
    },
    () => 0
  );
  assert.ok(fullScene.matchReport !== null);
  assert.equal(fullScene.blockEvaluations[0].match?.recognizedText, 'Start Game');
  assert.equal(fullScene.blockEvaluations[1].match, null);
});


