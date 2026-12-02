import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateProcessResourceDelta,
  parseColorToRgb,
  computeRelativeLuminance,
  computeWcagContrastRatio,
  sampleAverageRgbFromRgba,
  evaluateBlockWcagReadability,
  aggregateFrameWcagReadability,
  SPEECH_BENCHMARK_SAMPLES,
  TTS_BENCHMARK_PROMPTS,
  synthesizeBenchmarkWavBase64,
  computeSpeechWerPct,
  evaluateSttBenchmark,
  evaluateTtsBenchmark,
  DUBBING_BENCHMARK_SCENES,
  evaluateDubbingLoopBenchmark,
  compareHybridVsSingleStage,
  evaluateScraperPreflightItem,
  summarizeScraperPreflightReport,
  buildCustomRegressionScene,
  buildCustomSceneFromHistoryItem,
} from './benchmarkPhase3Labs.ts';

describe('benchmarkPhase3Labs — Point 1: Process Resource Telemetry', () => {
  it('computes RSS, Private MB, Peak RSS, CPU utilization, and footprint score accurately', () => {
    const before = {
      rss_mb: 180.5,
      private_mb: 140.0,
      peak_rss_mb: 190.0,
      cpu_time_ms: 1200,
      source: 'win32_psapi',
    };
    const after = {
      rss_mb: 212.5,
      private_mb: 168.0,
      peak_rss_mb: 220.0,
      cpu_time_ms: 1450,
      source: 'win32_psapi',
    };
    const delta = evaluateProcessResourceDelta(before, after, 500, 'pp_ocrv6:medium');
    assert.equal(delta.engineId, 'pp_ocrv6:medium');
    assert.equal(delta.rssDeltaMb, 32);
    assert.equal(delta.privateDeltaMb, 28);
    assert.equal(delta.peakRssMb, 220);
    assert.equal(delta.cpuDeltaMs, 250);
    assert.equal(delta.cpuUtilizationPct, 50);
    assert.ok(delta.memoryFootprintScore >= 70 && delta.memoryFootprintScore <= 100);
  });
});

describe('benchmarkPhase3Labs — Point 3: WCAG 2.1 Readability & Contrast Audit', () => {
  it('computes 21:1 contrast for pure white on pure black and 1:1 for identical colors', () => {
    const white = parseColorToRgb('#ffffff');
    const black = parseColorToRgb('#000000');
    assert.equal(computeRelativeLuminance(black), 0);
    assert.equal(computeRelativeLuminance(white), 1);
    assert.equal(computeWcagContrastRatio(white, black), 21);
    assert.equal(computeWcagContrastRatio(white, white), 1);
  });

  it('evaluates block readability and frame summary with stroke halo protection', () => {
    const bgSample = sampleAverageRgbFromRgba(new Uint8ClampedArray([15, 23, 42, 255, 15, 23, 42, 255]));
    const blkPass = evaluateBlockWcagReadability({
      blockId: 'blk_1',
      fontSizePx: 22,
      isBold: true,
      textColorHex: '#f8fafc',
      bgSampleRgb: bgSample,
      strokeColorHex: '#090b10',
      hasStrokeHalo: true,
    });
    assert.ok(blkPass.effectiveContrastRatio >= 12);
    assert.equal(blkPass.aaNormalPass, true);
    assert.equal(blkPass.grade, 'AAA');

    const blkFail = evaluateBlockWcagReadability({
      blockId: 'blk_low',
      fontSizePx: 14,
      isBold: false,
      textColorHex: '#cbd5e1',
      bgSampleRgb: { r: 190, g: 200, b: 210 },
      hasStrokeHalo: false,
    });
    assert.equal(blkFail.aaNormalPass, false);
    assert.equal(blkFail.grade, 'FAIL');

    const summary = aggregateFrameWcagReadability([blkPass, blkFail]);
    assert.equal(summary.totalBlocks, 2);
    assert.equal(summary.aaPassCount, 1);
    assert.equal(summary.failingBlocksCount, 1);
    assert.equal(summary.overallGrade, 'FAIL');
  });
});

describe('benchmarkPhase3Labs — Point 4: STT & TTS Audio Benchmarks', () => {
  it('synthesizes valid RIFF/WAVE PCM16 base64 header and evaluates STT WER & RTF', () => {
    const wavB64 = synthesizeBenchmarkWavBase64({ durationSec: 0.25, freqHz: 440, sampleRate: 8000 });
    assert.ok(wavB64.length > 100);
    const decoded = Buffer.from(wavB64, 'base64');
    const view = new DataView(decoded.buffer, decoded.byteOffset, decoded.byteLength);
    const expectedSamples = Math.floor(8000 * 0.25);
    const expectedDataBytes = expectedSamples * 2;
    assert.equal(decoded.length, 44 + expectedDataBytes);
    assert.equal(decoded.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(view.getUint32(4, true), 36 + expectedDataBytes);
    assert.equal(decoded.subarray(8, 12).toString('ascii'), 'WAVE');
    assert.equal(decoded.subarray(12, 16).toString('ascii'), 'fmt ');
    assert.equal(view.getUint32(16, true), 16);
    assert.equal(view.getUint16(20, true), 1);
    assert.equal(view.getUint16(22, true), 1);
    assert.equal(view.getUint32(24, true), 8000);
    assert.equal(view.getUint32(28, true), 16000);
    assert.equal(view.getUint16(32, true), 2);
    assert.equal(view.getUint16(34, true), 16);
    assert.equal(decoded.subarray(36, 40).toString('ascii'), 'data');
    assert.equal(view.getUint32(40, true), expectedDataBytes);
    let hasNonZeroSample = false;
    for (let i = 44; i < decoded.length; i += 2) {
      if (view.getInt16(i, true) !== 0) {
        hasNonZeroSample = true;
        break;
      }
    }
    assert.equal(hasNonZeroSample, true);

    assert.equal(computeSpeechWerPct('Press SHIFT to activate', 'Press SHIFT to activate!'), 0);
    const sttRes = evaluateSttBenchmark('whisper_onnx', [
      {
        sample: SPEECH_BENCHMARK_SAMPLES[0],
        recognizedTranscript: SPEECH_BENCHMARK_SAMPLES[0].referenceTranscript,
        processingMs: 310,
        success: true,
      },
    ]);
    assert.equal(sttRes.avgWerPct, 0);
    assert.equal(sttRes.avgAccuracyPct, 100);
    assert.ok(sttRes.sttScore >= 90);
  });

  it('evaluates TTS synthesis latency, chars/sec, and realtime speedup', () => {
    const wavB64 = synthesizeBenchmarkWavBase64({ durationSec: 0.25 });
    const ttsRes = evaluateTtsBenchmark('edge_tts', [
      {
        prompt: TTS_BENCHMARK_PROMPTS[0],
        synthesisMs: 140,
        audioBase64: wavB64,
        success: true,
      },
    ]);
    assert.equal(ttsRes.successCount, 1);
    assert.ok(ttsRes.avgCharsPerSec > 200);
    assert.ok(ttsRes.avgRealtimeSpeedup > 10);
    assert.ok(ttsRes.ttsScore >= 85);
  });

  it('evaluates full end-to-end dubbing loop RTF, slotFitPct, ASR fidelity and LUFS', () => {
    const dubRes = evaluateDubbingLoopBenchmark('audiocpp', 'qwen3-asr', [
      {
        scene: DUBBING_BENCHMARK_SCENES[0],
        synthesisMs: 420,
        audioDurationSec: 3.1,
        recognizedText: DUBBING_BENCHMARK_SCENES[0].text,
        measuredLufs: -16.2,
        success: true,
      },
      {
        scene: DUBBING_BENCHMARK_SCENES[1],
        synthesisMs: 500,
        audioDurationSec: 3.5,
        recognizedText: DUBBING_BENCHMARK_SCENES[1].text,
        measuredLufs: -15.8,
        success: true,
      },
    ]);
    assert.equal(dubRes.successCount, 2);
    assert.equal(dubRes.slotFitPct, 100);
    assert.equal(dubRes.avgAsrFidelityPct, 100);
    assert.ok(dubRes.avgRtf < 0.2);
    assert.ok(dubRes.dubbingScore >= 90);
  });
});

describe('benchmarkPhase3Labs — Point 5: 2-Stage Hybrid vs 1-Stage Comparison', () => {
  it('identifies hybrid_2stage winner when separation and accuracy improve', () => {
    const cmp = compareHybridVsSingleStage({
      hybrid: {
        detectorId: 'pp_doclayout',
        recognizerId: 'manga_ocr',
        sceneId: 'scene_manga_bubbles',
        testedAt: new Date().toISOString(),
        detectorMs: 95,
        recognizerMs: 210,
        totalWarmMs: 305,
        cropTotalCount: 4,
        cropSuccessCount: 4,
        croppedTextAccuracyPct: 96,
        separationScore: 100,
        hybridScore: 95,
      },
      singleStageDurationMs: 240,
      singleStageAccuracyPct: 68,
      singleStageSeparationScore: 56,
    });
    assert.equal(cmp.winner, 'hybrid_2stage');
    assert.equal(cmp.accuracyGainPct, 28);
    assert.equal(cmp.separationGainPts, 44);
  });
});

describe('benchmarkPhase3Labs — Point 6: Custom Scenes & Scraper Pre-Flight Check', () => {
  it('classifies alive, 429 rate-limited, and Cloudflare 403 scraper responses', () => {
    const okItem = evaluateScraperPreflightItem({
      target: { id: 'GoogleFree', name: 'Google', kind: 'translator' },
      success: true,
      latencyMs: 145,
      outputText: 'Naciśnij SHIFT, aby biec.',
    });
    assert.equal(okItem.status, 'alive');

    const rlItem = evaluateScraperPreflightItem({
      target: { id: 'DeepLFree', name: 'DeepL', kind: 'translator' },
      success: false,
      latencyMs: 320,
      errorMessage: 'HTTP 429 Too Many Requests',
    });
    assert.equal(rlItem.status, 'rate_limited');

    const cfItem = evaluateScraperPreflightItem({
      target: { id: 'Papago', name: 'Papago', kind: 'translator' },
      success: false,
      latencyMs: 290,
      errorMessage: '403 Forbidden Cloudflare challenge',
    });
    assert.equal(cfItem.status, 'captcha_blocked');

    const cfgItem = evaluateScraperPreflightItem({
      target: { id: 'DeepLApi', name: 'DeepL API', kind: 'translator' },
      success: false,
      latencyMs: 110,
      errorMessage: 'HTTP 401 Unauthorized: brak klucza API',
    });
    assert.equal(cfgItem.status, 'config_required');

    const brokenItem = evaluateScraperPreflightItem({
      target: { id: 'BrokenScraper', name: 'Broken', kind: 'translator' },
      success: false,
      latencyMs: 500,
      errorMessage: 'HTTP 404 Not Found',
    });
    assert.equal(brokenItem.status, 'broken_endpoint');

    const report = summarizeScraperPreflightReport([okItem, rlItem, cfItem, cfgItem, brokenItem]);
    assert.equal(report.totalChecked, 5);
    assert.equal(report.aliveCount, 1);
    assert.equal(report.recommendedFallbackTranslatorId, 'GoogleFree');
  });

  it('builds custom regression scenes from HistoryItem and custom screenshots', () => {
    const histScene = buildCustomSceneFromHistoryItem({
      id: 'hist-42',
      type: 'ocr',
      source_text: 'Ancient Dragon Scale\n+25% Fire Resistance',
      translated_text: 'Pradawna Smocza Łuska\n+25% Odporności na Ogień',
      source_lang: 'en',
      target_lang: 'pl',
      provider: 'DeepL',
      timestamp: '2026-11-13T12:00:00Z',
    });
    assert.ok(histScene.id.startsWith('custom_hist_'));
    assert.equal(histScene.blocks.length, 2);
    assert.equal(histScene.blocks[0].translations.DeepL, 'Pradawna Smocza Łuska');

    const imgScene = buildCustomRegressionScene({
      title: 'Zrzut z gry Cyberpunk',
      width: 1280,
      height: 720,
      screenshotDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      recognizedText: 'SCANNING TARGET',
      translatedText: 'SKANOWANIE CELU',
    });
    assert.equal(imgScene.width, 1280);
    assert.equal(imgScene.blocks.length, 1);
  });
});
