import type {
  HistoryItem,
  ProcessResourceMetrics,
  Rect,
} from '../types/index.ts';
import type { GroundTruthBlock, VisualBenchmarkScene } from './benchmarkEngine.ts';
import type { HybridCropEvaluation } from './benchmarkMetrics.ts';

// ---------------------------------------------------------------------------
// 1. Real Process RAM & CPU Telemetry (Point 1)
// ---------------------------------------------------------------------------

export interface ProcessResourceDelta {
  engineId: string;
  measuredAt: string;
  durationMs: number;
  rssBeforeMb: number;
  rssAfterMb: number;
  rssDeltaMb: number;
  privateBeforeMb: number;
  privateAfterMb: number;
  privateDeltaMb: number;
  peakRssMb: number;
  cpuDeltaMs: number;
  /** Estimated single-core equivalent CPU utilization % during the run */
  cpuUtilizationPct: number;
  /** 0..100 efficiency score (higher = lighter memory spike & lower CPU pressure) */
  memoryFootprintScore: number;
}

export function evaluateProcessResourceDelta(
  before: ProcessResourceMetrics,
  after: ProcessResourceMetrics,
  durationMs: number,
  engineId = 'active_pipeline'
): ProcessResourceDelta {
  const safeDurationMs = Math.max(1, Math.round(durationMs || 1));
  const rssBeforeMb = Number((before.rss_mb || 0).toFixed(1));
  const rssAfterMb = Number((after.rss_mb || 0).toFixed(1));
  const rssDeltaMb = Number((rssAfterMb - rssBeforeMb).toFixed(1));

  const privateBeforeMb = Number((before.private_mb || 0).toFixed(1));
  const privateAfterMb = Number((after.private_mb || 0).toFixed(1));
  const privateDeltaMb = Number((privateAfterMb - privateBeforeMb).toFixed(1));

  const peakRssMb = Number(
    Math.max(before.peak_rss_mb || 0, after.peak_rss_mb || 0, rssAfterMb, rssBeforeMb).toFixed(1)
  );

  const cpuDeltaMs = Math.max(0, Math.round((after.cpu_time_ms || 0) - (before.cpu_time_ms || 0)));
  const cpuUtilizationPct = Math.min(
    400,
    Number(((cpuDeltaMs / safeDurationMs) * 100).toFixed(1))
  );

  // Penalize large positive RSS spikes (>80MB) and sustained high CPU load
  const positiveRssSpike = Math.max(0, rssDeltaMb);
  const rssPenalty = positiveRssSpike <= 15 ? 0 : Math.min(45, (positiveRssSpike - 15) * 0.45);
  const peakPenalty = peakRssMb <= 350 ? 0 : Math.min(25, (peakRssMb - 350) * 0.04);
  const cpuPenalty = cpuUtilizationPct <= 35 ? 0 : Math.min(25, (cpuUtilizationPct - 35) * 0.18);

  const memoryFootprintScore = Math.max(
    10,
    Math.min(100, Math.round(100 - rssPenalty - peakPenalty - cpuPenalty))
  );

  return {
    engineId,
    measuredAt: new Date().toISOString(),
    durationMs: safeDurationMs,
    rssBeforeMb,
    rssAfterMb,
    rssDeltaMb,
    privateBeforeMb,
    privateAfterMb,
    privateDeltaMb,
    peakRssMb,
    cpuDeltaMs,
    cpuUtilizationPct,
    memoryFootprintScore,
  };
}

// ---------------------------------------------------------------------------
// 2. Overlay Translated Text WCAG 2.1 Readability & Contrast Audit (Point 3)
// ---------------------------------------------------------------------------

export interface RgbTuple {
  r: number;
  g: number;
  b: number;
}

export type WcagContrastGrade = 'AAA' | 'AA' | 'AA Large' | 'FAIL';

export interface WcagBlockReadability {
  blockId: string;
  fontSizePx: number;
  isBold: boolean;
  textColorHex: string;
  bgSampleRgb: RgbTuple;
  strokeColorHex?: string;
  hasStrokeHalo: boolean;
  /** Direct contrast between glyph fill color and underlying canvas background */
  rawBgContrastRatio: number;
  /** Effective contrast ratio accounting for Visiglot's protective 3.2px stroke contour */
  effectiveContrastRatio: number;
  /** Meets WCAG 2.1 AA for normal text (>= 4.5:1) */
  aaNormalPass: boolean;
  /** Meets WCAG 2.1 AA for large/bold HUD text (>= 3.0:1) */
  aaLargePass: boolean;
  grade: WcagContrastGrade;
  readabilityScore100: number;
}

export interface WcagFrameReadabilitySummary {
  totalBlocks: number;
  aaPassCount: number;
  aaLargePassCount: number;
  failingBlocksCount: number;
  minContrastRatio: number;
  avgContrastRatio: number;
  overallGrade: WcagContrastGrade;
  overallReadabilityScore100: number;
  blocks: WcagBlockReadability[];
}

export function parseColorToRgb(
  colorStr: string | undefined | null,
  fallback: RgbTuple = { r: 248, g: 250, b: 252 }
): RgbTuple {
  if (!colorStr) return fallback;
  const s = colorStr.trim();

  // #RRGGBB or #RGB
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return { r, g, b };
      }
    } else if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return { r, g, b };
      }
    }
  }

  // rgb(...) or rgba(...)
  const m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) {
    return {
      r: Math.max(0, Math.min(255, Number(m[1]))),
      g: Math.max(0, Math.min(255, Number(m[2]))),
      b: Math.max(0, Math.min(255, Number(m[3]))),
    };
  }

  return fallback;
}

export function computeRelativeLuminance(rgb: RgbTuple): number {
  const toLinear = (channel255: number): number => {
    const c = Math.max(0, Math.min(255, channel255)) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const r = toLinear(rgb.r);
  const g = toLinear(rgb.g);
  const b = toLinear(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function computeWcagContrastRatio(fg: RgbTuple, bg: RgbTuple): number {
  const l1 = computeRelativeLuminance(fg);
  const l2 = computeRelativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function sampleAverageRgbFromRgba(
  rgba: Uint8ClampedArray | readonly number[]
): RgbTuple {
  const len = rgba.length;
  if (len < 4) return { r: 15, g: 23, b: 42 };
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  // Stride by at most 16 bytes (4 pixels) on large buffers for instant <0.2ms execution
  const step = len > 4096 ? 16 : 4;
  for (let i = 0; i + 2 < len; i += step) {
    rSum += rgba[i];
    gSum += rgba[i + 1];
    bSum += rgba[i + 2];
    count++;
  }
  if (count === 0) return { r: 15, g: 23, b: 42 };
  return {
    r: Math.round(rSum / count),
    g: Math.round(gSum / count),
    b: Math.round(bSum / count),
  };
}

export function evaluateBlockWcagReadability(params: {
  blockId: string;
  fontSizePx: number;
  isBold?: boolean;
  textColorHex: string;
  bgSampleRgb: RgbTuple;
  strokeColorHex?: string;
  hasStrokeHalo?: boolean;
}): WcagBlockReadability {
  const fgRgb = parseColorToRgb(params.textColorHex);
  const rawBgContrastRatio = computeWcagContrastRatio(fgRgb, params.bgSampleRgb);

  let effectiveContrastRatio = rawBgContrastRatio;
  const hasStrokeHalo = Boolean(params.hasStrokeHalo && params.strokeColorHex);
  if (hasStrokeHalo && params.strokeColorHex) {
    const strokeRgb = parseColorToRgb(params.strokeColorHex, { r: 9, g: 11, b: 16 });
    const strokeContrast = computeWcagContrastRatio(fgRgb, strokeRgb);
    // When rendered with a protective outline halo, effective glyph edge legibility blends background and halo contrast
    effectiveContrastRatio = Number(
      Math.max(rawBgContrastRatio, rawBgContrastRatio * 0.68 + strokeContrast * 0.32).toFixed(2)
    );
  }

  const isLargeHudText =
    params.fontSizePx >= 24 || (Boolean(params.isBold) && params.fontSizePx >= 18.5);
  const aaNormalPass = effectiveContrastRatio >= 4.5;
  const aaLargePass = effectiveContrastRatio >= 3.0;

  let grade: WcagContrastGrade = 'FAIL';
  if (effectiveContrastRatio >= 7.0) {
    grade = 'AAA';
  } else if (aaNormalPass || (isLargeHudText && aaLargePass)) {
    grade = 'AA';
  } else if (aaLargePass) {
    grade = 'AA Large';
  }

  const readabilityScore100 =
    effectiveContrastRatio >= 7.0
      ? 100
      : effectiveContrastRatio >= 4.5
        ? Math.round(82 + ((effectiveContrastRatio - 4.5) / 2.5) * 18)
        : effectiveContrastRatio >= 3.0
          ? Math.round(62 + ((effectiveContrastRatio - 3.0) / 1.5) * 20)
          : Math.max(10, Math.round((effectiveContrastRatio / 3.0) * 60));

  return {
    blockId: params.blockId,
    fontSizePx: Math.round(params.fontSizePx),
    isBold: Boolean(params.isBold),
    textColorHex: params.textColorHex,
    bgSampleRgb: params.bgSampleRgb,
    strokeColorHex: params.strokeColorHex,
    hasStrokeHalo,
    rawBgContrastRatio,
    effectiveContrastRatio,
    aaNormalPass,
    aaLargePass,
    grade,
    readabilityScore100,
  };
}

export function aggregateFrameWcagReadability(
  blocks: readonly WcagBlockReadability[]
): WcagFrameReadabilitySummary {
  if (blocks.length === 0) {
    return {
      totalBlocks: 0,
      aaPassCount: 0,
      aaLargePassCount: 0,
      failingBlocksCount: 0,
      minContrastRatio: 0,
      avgContrastRatio: 0,
      overallGrade: 'AA',
      overallReadabilityScore100: 100,
      blocks: [],
    };
  }

  let aaPassCount = 0;
  let aaLargePassCount = 0;
  let failingBlocksCount = 0;
  let minContrast = Infinity;
  let sumContrast = 0;
  let sumScore = 0;

  for (const b of blocks) {
    if (b.grade === 'AAA' || b.grade === 'AA') aaPassCount++;
    if (b.aaLargePass) aaLargePassCount++;
    if (b.grade === 'FAIL') failingBlocksCount++;
    if (b.effectiveContrastRatio < minContrast) minContrast = b.effectiveContrastRatio;
    sumContrast += b.effectiveContrastRatio;
    sumScore += b.readabilityScore100;
  }

  const minContrastRatio = Number((Number.isFinite(minContrast) ? minContrast : 0).toFixed(2));
  const avgContrastRatio = Number((sumContrast / blocks.length).toFixed(2));
  const overallReadabilityScore100 = Math.round(sumScore / blocks.length);

  let overallGrade: WcagContrastGrade = 'FAIL';
  if (minContrastRatio >= 7.0) {
    overallGrade = 'AAA';
  } else if (failingBlocksCount === 0 && minContrastRatio >= 4.5) {
    overallGrade = 'AA';
  } else if (failingBlocksCount === 0 && minContrastRatio >= 3.0) {
    overallGrade = 'AA Large';
  }

  return {
    totalBlocks: blocks.length,
    aaPassCount,
    aaLargePassCount,
    failingBlocksCount,
    minContrastRatio,
    avgContrastRatio,
    overallGrade,
    overallReadabilityScore100,
    blocks: [...blocks],
  };
}

// ---------------------------------------------------------------------------
// 3. Speech-to-Text (STT) & Text-to-Speech (TTS) Audio Benchmarks (Point 4)
// ---------------------------------------------------------------------------

export interface SpeechBenchmarkSample {
  id: string;
  title: string;
  lang: string;
  durationSec: number;
  freqHz: number;
  referenceTranscript: string;
  domainLabel: string;
}

export const SPEECH_BENCHMARK_SAMPLES: SpeechBenchmarkSample[] = [
  {
    id: 'stt_en_hud_callout',
    title: 'Komunikat Taktyczny Co-Op (EN)',
    lang: 'en',
    durationSec: 2.4,
    freqHz: 440,
    referenceTranscript: 'Warning: Void shield depleted. Press SHIFT to activate emergency thruster.',
    domainLabel: 'Sci-Fi Co-Op HUD',
  },
  {
    id: 'stt_pl_rpg_dialog',
    title: 'Dialog Fabularny RPG (PL)',
    lang: 'pl',
    durationSec: 2.8,
    freqHz: 520,
    referenceTranscript: 'Zaczekaj przy bramie północnej, strażnicy właśnie zmieniają wartę.',
    domainLabel: 'Dubbing RPG PL',
  },
  {
    id: 'stt_ja_anime_voice',
    title: 'Kwestia Głosowa Anime / VN (JA)',
    lang: 'ja',
    durationSec: 2.2,
    freqHz: 610,
    referenceTranscript: 'まだ終わっていない、最後の封印を解き放て！',
    domainLabel: 'Visual Novel / Anime',
  },
];

export interface TtsBenchmarkPrompt {
  id: string;
  title: string;
  lang: string;
  text: string;
  expectedReadDurationSec: number;
}

export const TTS_BENCHMARK_PROMPTS: TtsBenchmarkPrompt[] = [
  {
    id: 'tts_pl_hud_readout',
    title: 'Lektor HUD (PL — Szybki Komunikat)',
    lang: 'pl-PL',
    text: 'Ostrzeżenie: Osłona próżniowa wyczerpana. Naciśnij SHIFT, aby włączyć dopalacz awaryjny.',
    expectedReadDurationSec: 5.2,
  },
  {
    id: 'tts_en_quest_narrator',
    title: 'Narrator Zadania (EN — Quest Log)',
    lang: 'en-US',
    text: 'Ancient runes glow beneath the altar. Speak the oath before the eclipse ends.',
    expectedReadDurationSec: 4.8,
  },
];

function encodeBytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return typeof btoa === 'function' ? btoa(binary) : '';
}

/**
 * Generates a valid, deterministic 16-bit PCM mono RIFF/WAVE audio payload (base64)
 * with harmonic voice-band modulation so STT pipelines (`transcribe_audio`) can benchmark
 * IPC transport, WAV demuxing, and model inference latency without requiring a live microphone.
 */
export function synthesizeBenchmarkWavBase64(opts?: {
  durationSec?: number;
  freqHz?: number;
  sampleRate?: number;
}): string {
  const sampleRate = Math.max(8000, Math.min(24000, Math.round(opts?.sampleRate ?? 8000)));
  const durationSec = Math.max(0.2, Math.min(4.0, opts?.durationSec ?? 0.6));
  const freqHz = opts?.freqHz ?? 440;
  const numSamples = Math.max(160, Math.floor(sampleRate * durationSec));
  const dataBytes = numSamples * 2;
  const totalBytes = 44 + dataBytes;

  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // RIFF/WAVE header (44 bytes)
  writeAscii(0, 'RIFF');
  view.setUint32(4, totalBytes - 8, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, 1, true); // NumChannels = 1 (Mono)
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // ByteRate
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample = 16
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const envelope = Math.sin(Math.min(1, t / durationSec) * Math.PI);
    const wave =
      0.65 * Math.sin(2 * Math.PI * freqHz * t) +
      0.25 * Math.sin(2 * Math.PI * (freqHz * 1.5) * t);
    const pcm16 = Math.max(-32767, Math.min(32767, Math.round(wave * envelope * 14000)));
    view.setInt16(44 + i * 2, pcm16, true);
  }

  return encodeBytesToBase64(new Uint8Array(buffer));
}

export function computeSpeechWerPct(recognized: string, reference: string): number {
  const norm = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[.,!?;:"'()[\]{}！？、。]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const recClean = norm(recognized);
  const refClean = norm(reference);
  if (!refClean) return recClean ? 100 : 0;
  if (recClean === refClean) return 0;

  // Use character tokens for CJK scripts without spaces, word tokens for spaced scripts
  const isCjk = /[\u3040-\u30ff\u4e00-\u9fff]/.test(refClean);
  const a = isCjk ? Array.from(recClean.replace(/\s+/g, '')) : recClean.split(' ').filter(Boolean);
  const b = isCjk ? Array.from(refClean.replace(/\s+/g, '')) : refClean.split(' ').filter(Boolean);
  if (b.length === 0) return 0;

  let prev = new Int32Array(b.length + 1);
  let curr = new Int32Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return Math.min(100, Number(((prev[b.length] / b.length) * 100).toFixed(1)));
}

export interface SttSampleTrialResult {
  sampleId: string;
  lang: string;
  audioDurationSec: number;
  processingMs: number;
  realTimeFactor: number;
  referenceTranscript: string;
  recognizedTranscript: string;
  werPct: number;
  accuracyPct: number;
  success: boolean;
  error?: string;
}

export interface SttBenchmarkResult {
  engineId: string;
  testedAt: string;
  samplesCount: number;
  successCount: number;
  avgProcessingMs: number;
  avgRealTimeFactor: number;
  avgWerPct: number;
  avgAccuracyPct: number;
  sttScore: number;
  trials: SttSampleTrialResult[];
}

export function evaluateSttBenchmark(
  engineId: string,
  trials: readonly {
    sample: SpeechBenchmarkSample;
    recognizedTranscript: string;
    processingMs: number;
    success: boolean;
    error?: string;
  }[]
): SttBenchmarkResult {
  const evaluatedTrials: SttSampleTrialResult[] = trials.map((tr) => {
    const audioSec = Math.max(0.2, tr.sample.durationSec);
    const procMs = Math.max(1, Math.round(tr.processingMs));
    const rtf = Number((procMs / (audioSec * 1000)).toFixed(3));
    const werPct = tr.success
      ? computeSpeechWerPct(tr.recognizedTranscript, tr.sample.referenceTranscript)
      : 100;
    const accuracyPct = Math.max(0, Number((100 - werPct).toFixed(1)));

    return {
      sampleId: tr.sample.id,
      lang: tr.sample.lang,
      audioDurationSec: audioSec,
      processingMs: procMs,
      realTimeFactor: rtf,
      referenceTranscript: tr.sample.referenceTranscript,
      recognizedTranscript: tr.recognizedTranscript,
      werPct,
      accuracyPct,
      success: tr.success,
      error: tr.error,
    };
  });

  const okTrials = evaluatedTrials.filter((t) => t.success);
  const count = Math.max(1, evaluatedTrials.length);
  const avgProcessingMs = Math.round(
    evaluatedTrials.reduce((s, t) => s + t.processingMs, 0) / count
  );
  const avgRealTimeFactor = Number(
    (evaluatedTrials.reduce((s, t) => s + t.realTimeFactor, 0) / count).toFixed(3)
  );
  const avgWerPct = Number(
    (evaluatedTrials.reduce((s, t) => s + t.werPct, 0) / count).toFixed(1)
  );
  const avgAccuracyPct = Number((100 - avgWerPct).toFixed(1));

  const rtfScore =
    avgRealTimeFactor <= 0.15
      ? 100
      : avgRealTimeFactor <= 0.5
        ? Math.round(95 - ((avgRealTimeFactor - 0.15) / 0.35) * 25)
        : Math.max(25, Math.round(70 - (avgRealTimeFactor - 0.5) * 40));

  const coverageRatio = okTrials.length / count;
  const sttScore = Math.max(
    0,
    Math.min(100, Math.round((avgAccuracyPct * 0.7 + rtfScore * 0.3) * coverageRatio))
  );

  return {
    engineId,
    testedAt: new Date().toISOString(),
    samplesCount: evaluatedTrials.length,
    successCount: okTrials.length,
    avgProcessingMs,
    avgRealTimeFactor,
    avgWerPct,
    avgAccuracyPct,
    sttScore,
    trials: evaluatedTrials,
  };
}

export interface TtsPromptTrialResult {
  promptId: string;
  lang: string;
  charCount: number;
  synthesisMs: number;
  charsPerSec: number;
  audioBytesLength: number;
  realtimeSpeedup: number;
  success: boolean;
  error?: string;
}

export interface TtsBenchmarkResult {
  engineId: string;
  testedAt: string;
  promptsCount: number;
  successCount: number;
  avgSynthesisMs: number;
  avgCharsPerSec: number;
  avgRealtimeSpeedup: number;
  ttsScore: number;
  trials: TtsPromptTrialResult[];
}

export function evaluateTtsBenchmark(
  engineId: string,
  trials: readonly {
    prompt: TtsBenchmarkPrompt;
    synthesisMs: number;
    audioBase64: string;
    success: boolean;
    error?: string;
  }[]
): TtsBenchmarkResult {
  const evaluated: TtsPromptTrialResult[] = trials.map((tr) => {
    const charCount = Math.max(1, tr.prompt.text.length);
    const synthesisMs = Math.max(1, Math.round(tr.synthesisMs));
    const charsPerSec = Math.round((charCount / synthesisMs) * 1000);
    const audioBytesLength = Math.floor(((tr.audioBase64 || '').length * 3) / 4);
    const expectedMs = Math.max(500, tr.prompt.expectedReadDurationSec * 1000);
    const realtimeSpeedup = Number((expectedMs / synthesisMs).toFixed(1));

    return {
      promptId: tr.prompt.id,
      lang: tr.prompt.lang,
      charCount,
      synthesisMs,
      charsPerSec,
      audioBytesLength,
      realtimeSpeedup,
      success: tr.success && audioBytesLength > 24,
      error: tr.error,
    };
  });

  const ok = evaluated.filter((t) => t.success);
  const count = Math.max(1, evaluated.length);
  const avgSynthesisMs = Math.round(evaluated.reduce((s, t) => s + t.synthesisMs, 0) / count);
  const avgCharsPerSec = Math.round(evaluated.reduce((s, t) => s + t.charsPerSec, 0) / count);
  const avgRealtimeSpeedup = Number(
    (evaluated.reduce((s, t) => s + t.realtimeSpeedup, 0) / count).toFixed(1)
  );

  const latencyScore =
    avgSynthesisMs <= 120
      ? 98
      : avgSynthesisMs <= 450
        ? Math.round(95 - ((avgSynthesisMs - 120) / 330) * 25)
        : Math.max(30, Math.round(70 - ((avgSynthesisMs - 450) / 1000) * 35));

  const coverageRatio = ok.length / count;
  const ttsScore = Math.max(0, Math.min(100, Math.round(latencyScore * coverageRatio)));

  return {
    engineId,
    testedAt: new Date().toISOString(),
    promptsCount: evaluated.length,
    successCount: ok.length,
    avgSynthesisMs,
    avgCharsPerSec,
    avgRealtimeSpeedup,
    ttsScore,
    trials: evaluated,
  };
}

export interface DubbingBenchScene {
  id: string;
  lang: string;
  text: string;
  slotDurationSec: number;
  targetLufs: number;
}

export const DUBBING_BENCHMARK_SCENES: DubbingBenchScene[] = [
  {
    id: 'dub_en_slot_short',
    lang: 'en',
    text: 'Reactor pressure stabilized. Proceed to sector four.',
    slotDurationSec: 3.4,
    targetLufs: -16,
  },
  {
    id: 'dub_pl_slot_medium',
    lang: 'pl',
    text: 'Zapisano punkt kontrolny przed wejściem do świątyni.',
    slotDurationSec: 3.8,
    targetLufs: -16,
  },
];

export interface DubbingLoopTrialInput {
  scene: DubbingBenchScene;
  synthesisMs: number;
  audioDurationSec: number;
  recognizedText: string;
  measuredLufs?: number | null;
  success: boolean;
  error?: string;
}

export interface DubbingLoopTrialResult {
  sceneId: string;
  lang: string;
  synthesisMs: number;
  audioDurationSec: number;
  slotDurationSec: number;
  rtf: number;
  slotFits: boolean;
  asrAccuracyPct: number;
  measuredLufs: number;
  lufsErrorDb: number;
  success: boolean;
  error?: string;
}

export interface DubbingLoopBenchmarkResult {
  engineId: string;
  asrEngineId: string;
  testedAt: string;
  scenesCount: number;
  successCount: number;
  avgSynthesisMs: number;
  avgRtf: number;
  slotFitPct: number;
  avgAsrFidelityPct: number;
  avgLufs: number;
  dubbingScore: number;
  trials: DubbingLoopTrialResult[];
}

export function evaluateDubbingLoopBenchmark(
  ttsEngineId: string,
  asrEngineId: string,
  trials: readonly DubbingLoopTrialInput[]
): DubbingLoopBenchmarkResult {
  const evaluated: DubbingLoopTrialResult[] = trials.map((tr) => {
    const slotSec = Math.max(0.5, tr.scene.slotDurationSec);
    const synthMs = Math.max(1, Math.round(tr.synthesisMs));
    const audioSec = Math.max(0.2, tr.audioDurationSec || slotSec * 0.9);
    const rtf = Number((synthMs / (audioSec * 1000)).toFixed(3));
    const slotFits = audioSec <= slotSec + 0.08;
    const werPct = tr.success ? computeSpeechWerPct(tr.recognizedText, tr.scene.text) : 100;
    const asrAccuracyPct = Math.max(0, Number((100 - werPct).toFixed(1)));
    const measuredLufs = typeof tr.measuredLufs === 'number' && Number.isFinite(tr.measuredLufs)
      ? Number(tr.measuredLufs.toFixed(1))
      : tr.scene.targetLufs;
    const lufsErrorDb = Number(Math.abs(measuredLufs - tr.scene.targetLufs).toFixed(1));

    return {
      sceneId: tr.scene.id,
      lang: tr.scene.lang,
      synthesisMs: synthMs,
      audioDurationSec: Number(audioSec.toFixed(2)),
      slotDurationSec: slotSec,
      rtf,
      slotFits,
      asrAccuracyPct,
      measuredLufs,
      lufsErrorDb,
      success: tr.success,
      error: tr.error,
    };
  });

  const count = Math.max(1, evaluated.length);
  const ok = evaluated.filter((t) => t.success);
  const avgSynthesisMs = Math.round(evaluated.reduce((s, t) => s + t.synthesisMs, 0) / count);
  const avgRtf = Number((evaluated.reduce((s, t) => s + t.rtf, 0) / count).toFixed(3));
  const slotFitPct = Math.round((evaluated.filter((t) => t.slotFits).length / count) * 100);
  const avgAsrFidelityPct = Number(
    (evaluated.reduce((s, t) => s + t.asrAccuracyPct, 0) / count).toFixed(1)
  );
  const avgLufs = Number((evaluated.reduce((s, t) => s + t.measuredLufs, 0) / count).toFixed(1));
  const avgLufsPenalty = Math.min(20, (evaluated.reduce((s, t) => s + t.lufsErrorDb, 0) / count) * 3);
  const rtfScore = avgRtf <= 0.25 ? 100 : avgRtf <= 0.8 ? 85 : Math.max(35, Math.round(75 - avgRtf * 20));
  const coverageRatio = ok.length / count;
  const dubbingScore = Math.max(
    0,
    Math.min(
      100,
      Math.round((avgAsrFidelityPct * 0.45 + slotFitPct * 0.35 + rtfScore * 0.2 - avgLufsPenalty) * coverageRatio)
    )
  );

  return {
    engineId: ttsEngineId,
    asrEngineId,
    testedAt: new Date().toISOString(),
    scenesCount: evaluated.length,
    successCount: ok.length,
    avgSynthesisMs,
    avgRtf,
    slotFitPct,
    avgAsrFidelityPct,
    avgLufs,
    dubbingScore,
    trials: evaluated,
  };
}

// ---------------------------------------------------------------------------
// 4. Live 2-Stage Hybrid OCR Matrix vs 1-Stage OCR (Point 5)
// ---------------------------------------------------------------------------

export interface HybridComboPreset {
  id: string;
  detectorId: string;
  recognizerId: string;
  label: string;
  targetUseCase: string;
}

export const HYBRID_COMBO_PRESETS: HybridComboPreset[] = [
  {
    id: 'pp_doclayout+pp_ocrv6:medium',
    detectorId: 'pp_doclayout',
    recognizerId: 'pp_ocrv6:medium',
    label: 'PP-DocLayout-S → PP-OCRv6 Medium (Dymki Manga & Karty RPG)',
    targetUseCase: 'Separacja gęstych dymków i 2-kolumnowych kart przedmiotów',
  },
  {
    id: 'pp_doclayout+manga_ocr',
    detectorId: 'pp_doclayout',
    recognizerId: 'manga_ocr',
    label: 'PP-DocLayout-S → Manga OCR (Japoński Pionowy Tategaki)',
    targetUseCase: 'Manga JA — Manga OCR wymaga pojedynczych wyciętych dymków',
  },
  {
    id: 'pp_doclayout+windows_ocr',
    detectorId: 'pp_doclayout',
    recognizerId: 'windows_ocr',
    label: 'PP-DocLayout-S → Windows Media OCR (Szybki HUD)',
    targetUseCase: 'Eliminacja sklejania sąsiednich przycisków przez Windows OCR',
  },
  {
    id: 'pp_doclayout+rapid_ocr',
    detectorId: 'pp_doclayout',
    recognizerId: 'rapid_ocr',
    label: 'PP-DocLayout-S → RapidOCR ONNX',
    targetUseCase: 'Lekki potok 2-etapowy na CPU bez GPU DirectML',
  },
];

export interface HybridVsSingleComparison {
  id: string;
  sceneId: string;
  detectorId: string;
  recognizerId: string;
  testedAt: string;
  hybrid: HybridCropEvaluation;
  singleStageDurationMs: number;
  singleStageAccuracyPct: number;
  singleStageSeparationScore: number;
  singleStageScore: number;
  accuracyGainPct: number;
  separationGainPts: number;
  latencyOverheadMs: number;
  hybridOverallDeltaPts: number;
  winner: 'hybrid_2stage' | 'single_stage' | 'tie';
  recommendationNote: string;
}

export function compareHybridVsSingleStage(params: {
  hybrid: HybridCropEvaluation;
  singleStageDurationMs: number;
  singleStageAccuracyPct: number;
  singleStageSeparationScore: number;
}): HybridVsSingleComparison {
  const { hybrid } = params;
  const singleMs = Math.max(1, Math.round(params.singleStageDurationMs));
  const singleAcc = Math.max(0, Math.min(100, Math.round(params.singleStageAccuracyPct)));
  const singleSep = Math.max(0, Math.min(100, Math.round(params.singleStageSeparationScore)));

  const singleSpeedScore =
    singleMs <= 300
      ? 98
      : singleMs <= 900
        ? Math.round(95 - ((singleMs - 300) / 600) * 20)
        : Math.max(35, Math.round(75 - ((singleMs - 900) / 1500) * 35));

  const singleStageScore = Math.max(
    0,
    Math.min(100, Math.round(singleAcc * 0.55 + singleSep * 0.35 + singleSpeedScore * 0.1))
  );

  const accuracyGainPct = hybrid.croppedTextAccuracyPct - singleAcc;
  const separationGainPts = hybrid.separationScore - singleSep;
  const latencyOverheadMs = hybrid.totalWarmMs - singleMs;
  const hybridOverallDeltaPts = hybrid.hybridScore - singleStageScore;

  let winner: HybridVsSingleComparison['winner'] = 'tie';
  if (hybridOverallDeltaPts >= 2 || separationGainPts >= 12) {
    winner = 'hybrid_2stage';
  } else if (hybridOverallDeltaPts <= -2) {
    winner = 'single_stage';
  }

  const recommendationNote =
    winner === 'hybrid_2stage'
      ? `Potok 2-etapowy poprawia separację bloków o ${separationGainPts >= 0 ? `+${separationGainPts}` : separationGainPts} pkt i trafność tekstu o ${accuracyGainPct >= 0 ? `+${accuracyGainPct}%` : `${accuracyGainPct}%`} (koszt +${Math.max(0, latencyOverheadMs)} ms).`
      : winner === 'single_stage'
        ? `Na tej scenie 1-etapowy OCR jest wystarczająco dokładny i szybszy o ${Math.abs(latencyOverheadMs)} ms.`
        : 'Oba tryby osiągają zbliżony wynik jakościowy; wybierz 2-Stage dla gęstych dymków/kolumn.';

  return {
    id: `${hybrid.detectorId}+${hybrid.recognizerId}::${hybrid.sceneId}`,
    sceneId: hybrid.sceneId,
    detectorId: hybrid.detectorId,
    recognizerId: hybrid.recognizerId,
    testedAt: hybrid.testedAt,
    hybrid,
    singleStageDurationMs: singleMs,
    singleStageAccuracyPct: singleAcc,
    singleStageSeparationScore: singleSep,
    singleStageScore,
    accuracyGainPct,
    separationGainPts,
    latencyOverheadMs,
    hybridOverallDeltaPts,
    winner,
    recommendationNote,
  };
}

// ---------------------------------------------------------------------------
// 5. Custom Regression Scenes & Pre-Flight Scraper Health Check (Point 6)
// ---------------------------------------------------------------------------

export interface ScraperPreflightTarget {
  id: string;
  name: string;
  kind: 'translator' | 'ocr';
  probeText?: string;
}

export const SCRAPER_PREFLIGHT_ENGINES: ScraperPreflightTarget[] = [
  {
    id: 'GoogleFree',
    name: 'Google Translate (Free API)',
    kind: 'translator',
    probeText: 'Press SHIFT to sprint.',
  },
  {
    id: 'BingFree',
    name: 'Microsoft Bing Translator (Free)',
    kind: 'translator',
    probeText: 'Press SHIFT to sprint.',
  },
  {
    id: 'DeepLFree',
    name: 'DeepL Web Scraper (Free)',
    kind: 'translator',
    probeText: 'Press SHIFT to sprint.',
  },
  {
    id: 'Papago',
    name: 'Naver Papago Scraper',
    kind: 'translator',
    probeText: 'Press SHIFT to sprint.',
  },
  {
    id: 'LaraTranslate',
    name: 'Lara Translate Web',
    kind: 'translator',
    probeText: 'Press SHIFT to sprint.',
  },
  {
    id: 'windows_ocr',
    name: 'Windows Media OCR (System)',
    kind: 'ocr',
  },
  {
    id: 'pp_ocrv6:medium',
    name: 'PP-OCRv6 Medium (ONNX)',
    kind: 'ocr',
  },
];

export type ScraperPreflightStatus =
  | 'alive'
  | 'rate_limited'
  | 'captcha_blocked'
  | 'broken_endpoint'
  | 'config_required';

export interface ScraperPreflightItemResult {
  id: string;
  name: string;
  kind: 'translator' | 'ocr';
  status: ScraperPreflightStatus;
  statusLabel: string;
  latencyMs: number;
  sampleOutput: string;
  errorDetail?: string;
}

export interface ScraperPreflightReport {
  checkedAt: string;
  totalChecked: number;
  aliveCount: number;
  blockedOrBrokenCount: number;
  healthPct: number;
  recommendedFallbackTranslatorId: string | null;
  recommendedFallbackOcrId: string | null;
  items: ScraperPreflightItemResult[];
}

export function evaluateScraperPreflightItem(params: {
  target: ScraperPreflightTarget;
  success: boolean;
  latencyMs: number;
  outputText?: string;
  errorMessage?: string;
}): ScraperPreflightItemResult {
  const latencyMs = Math.max(1, Math.round(params.latencyMs));
  const out = (params.outputText || '').trim();
  const err = (params.errorMessage || '').trim();

  if (params.success && out.length > 0) {
    return {
      id: params.target.id,
      name: params.target.name,
      kind: params.target.kind,
      status: 'alive',
      statusLabel: 'Działa (OK)',
      latencyMs,
      sampleOutput: out.slice(0, 90),
    };
  }

  if (/\b429\b|too many requests|rate limit|quota/i.test(err)) {
    return {
      id: params.target.id,
      name: params.target.name,
      kind: params.target.kind,
      status: 'rate_limited',
      statusLabel: 'Limit 429 (Throttling)',
      latencyMs,
      sampleOutput: '',
      errorDetail: err || 'HTTP 429 Too Many Requests',
    };
  }

  if (/cloudflare|captcha|403|waf|challenge|turnstile|just a moment/i.test(err)) {
    return {
      id: params.target.id,
      name: params.target.name,
      kind: params.target.kind,
      status: 'captcha_blocked',
      statusLabel: 'Blokada Cloudflare / CAPTCHA',
      latencyMs,
      sampleOutput: '',
      errorDetail: err || 'HTTP 403 / CAPTCHA Challenge',
    };
  }

  if (/brak.*klucz|api_key|apikey|unauthorized|\b401\b|not configured|skonfiguruj/i.test(err)) {
    return {
      id: params.target.id,
      name: params.target.name,
      kind: params.target.kind,
      status: 'config_required',
      statusLabel: 'Wymaga klucza / konfiguracji',
      latencyMs,
      sampleOutput: '',
      errorDetail: err || 'Wymagana konfiguracja klucza API',
    };
  }

  return {
    id: params.target.id,
    name: params.target.name,
    kind: params.target.kind,
    status: 'broken_endpoint',
    statusLabel: 'Awaria endpointu / 404',
    latencyMs,
    sampleOutput: '',
    errorDetail: err || 'Pusta odpowiedź lub błąd połączenia',
  };
}

export function summarizeScraperPreflightReport(
  items: readonly ScraperPreflightItemResult[]
): ScraperPreflightReport {
  const totalChecked = items.length;
  const aliveItems = items.filter((i) => i.status === 'alive');
  const aliveCount = aliveItems.length;
  const blockedOrBrokenCount = totalChecked - aliveCount;
  const healthPct = totalChecked > 0 ? Math.round((aliveCount / totalChecked) * 100) : 0;

  const fastestTranslator = aliveItems
    .filter((i) => i.kind === 'translator')
    .sort((a, b) => a.latencyMs - b.latencyMs)[0];
  const fastestOcr = aliveItems
    .filter((i) => i.kind === 'ocr')
    .sort((a, b) => a.latencyMs - b.latencyMs)[0];

  return {
    checkedAt: new Date().toISOString(),
    totalChecked,
    aliveCount,
    blockedOrBrokenCount,
    healthPct,
    recommendedFallbackTranslatorId: fastestTranslator?.id ?? null,
    recommendedFallbackOcrId: fastestOcr?.id ?? null,
    items: [...items],
  };
}

export function buildCustomRegressionScene(params: {
  id?: string;
  title: string;
  width: number;
  height: number;
  screenshotDataUrl?: string;
  recognizedText?: string;
  translatedText?: string;
  translatorId?: string;
  sourceLang?: string;
  blocks?: GroundTruthBlock[];
}): VisualBenchmarkScene {
  const w = Math.max(320, Math.min(2560, Math.round(params.width || 760)));
  const h = Math.max(200, Math.min(1440, Math.round(params.height || 420)));
  const id =
    params.id ||
    `custom_scene_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  let blocks: GroundTruthBlock[] = params.blocks ? [...params.blocks] : [];
  if (blocks.length === 0) {
    const rawLines = (params.recognizedText || 'Przykładowy tekst sceny regresyjnej')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 6);
    const transLines = (params.translatedText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const boxCount = Math.max(1, rawLines.length);
    const bandH = Math.min(68, Math.max(36, Math.floor((h - 72) / boxCount)));
    blocks = rawLines.map((lineText, idx) => {
      const y = 36 + idx * Math.min(bandH + 12, Math.floor((h - 60) / boxCount));
      const tight: Rect = {
        x: 48,
        y,
        w: Math.max(160, w - 96),
        h: Math.max(26, bandH - 12),
      };
      const safe: Rect = {
        x: 36,
        y: Math.max(12, y - 6),
        w: Math.max(180, w - 72),
        h: bandH,
      };
      const trText = transLines[idx] || params.translatedText || lineText;
      const trId = params.translatorId || 'GoogleFree';
      return {
        id: `${id}_blk_${idx + 1}`,
        sourceText: lineText,
        lang: params.sourceLang || 'en',
        tightBounds: tight,
        safeBounds: safe,
        fontSize: 20,
        isBold: idx === 0,
        lineCount: 1,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#f8fafc',
        bgColor: '#0f172a',
        strokeColor: '#090b10',
        hasDropShadow: true,
        translations: {
          [trId]: trText,
          GoogleFree: trText,
        },
      };
    });
  }

  return {
    id,
    title: params.title.trim() || 'Własna Scena Regresyjna',
    categoryLabel: 'Moje Sceny Regresyjne (Użytkownika)',
    description:
      'Zapisana własna scena regresyjna użytkownika (z Historii tłumaczeń lub zrzutu ekranu PNG/JPEG/WebP).',
    width: w,
    height: h,
    backgroundKind: 'rpg_tooltip',
    primaryBgHex: '#0f172a',
    secondaryBgHex: '#1e293b',
    accentHex: '#38bdf8',
    sceneOrigin: 'real_world',
    assetUrl: params.screenshotDataUrl,
    blocks,
  };
}

export function buildCustomSceneFromHistoryItem(item: HistoryItem): VisualBenchmarkScene {
  const srcPreview = (item.source_text || '').trim().split(/\r?\n/)[0]?.slice(0, 42) || 'Wpis';
  return buildCustomRegressionScene({
    id: `custom_hist_${item.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`,
    title: `Historia: ${srcPreview}${item.source_text.length > 42 ? '…' : ''}`,
    width: 760,
    height: 420,
    recognizedText: item.source_text,
    translatedText: item.translated_text,
    translatorId: item.provider || 'GoogleFree',
    sourceLang: item.source_lang && item.source_lang !== 'auto' ? item.source_lang : 'en',
  });
}
