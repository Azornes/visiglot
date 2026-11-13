import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeLatencyBreakdown,
  cleanOcrTextVisiglot,
  hasUiIconContamination,
  matchOcrLinesToBlocks,
  resolveSceneOcrLang,
  computeOcrCoverageAdjustedScore,
  parseSubtitleChunkResponse,
  evaluateSubtitleChunkBatch,
  evaluateFrameStability,
  type GtBlockLike,
  type OcrLineLike,
} from './benchmarkMetrics.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../../');

test('computeLatencyBreakdown separates cold-start model load spikes from steady-state Warm P50/P95', () => {
  // Real measured PP-OCRv6 Tiny profile: one 27431ms cold load + 11 fast runs ~280-370ms
  const rawOcrPath = path.join(rootDir, 'src/data/measuredOcrRaw.json');
  const rawOcr = JSON.parse(fs.readFileSync(rawOcrPath, 'utf8'));

  const tinyDurations = Object.values(rawOcr['pp_ocrv6:tiny'].scenes)
    .filter((s: any) => s.success)
    .map((s: any) => s.durationMs as number);
  const tinyBreakdown = computeLatencyBreakdown(tinyDurations);

  assert.equal(tinyBreakdown.hasColdStartOutlier, true);
  assert.ok(tinyBreakdown.coldStartMs && tinyBreakdown.coldStartMs >= 27000);
  assert.ok(tinyBreakdown.warmP50Ms < 400, `Expected Warm P50 < 400ms, got ${tinyBreakdown.warmP50Ms}`);
  assert.ok(tinyBreakdown.avgMs > 2000, 'Raw avg must still reflect cold start spike');

  // Windows OCR has no massive cold-start outlier
  const winDurations = Object.values(rawOcr['windows_ocr'].scenes)
    .filter((s: any) => s.success)
    .map((s: any) => s.durationMs as number);
  const winBreakdown = computeLatencyBreakdown(winDurations);
  assert.equal(winBreakdown.hasColdStartOutlier, false);
  assert.ok(winBreakdown.warmP50Ms >= 200 && winBreakdown.warmP50Ms <= 350);

  // Explicit warmup + warm latencies
  const explicitBreakdown = computeLatencyBreakdown([4100, 145, 160, 152, 175], {
    coldStartMs: 4100,
    warmLatencies: [145, 160, 152, 175],
  });
  assert.equal(explicitBreakdown.hasColdStartOutlier, true);
  assert.equal(explicitBreakdown.coldStartMs, 4100);
  assert.equal(explicitBreakdown.warmP50Ms, 152);
  assert.equal(explicitBreakdown.warmP95Ms, 175);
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
