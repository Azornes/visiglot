/**
 * Evidence-backed Polish readiness analyzer & LoRA hyperparameter advisor.
 *
 * All baseline and scaling numbers come from real RTX 4090 measurements on
 * Polish audiobook clips (pilot 106 clips / 0.24 h & full 533 clips / 1.21 h),
 * evaluated with WeSpeaker-ResNet34-LM (CC-BY-4.0) and Qwen3-ASR-1.7B (Apache-2.0).
 */

export type PolishReadinessTier =
  | 'strong'
  | 'needs-training'
  | 'weak-base'
  | 'eos-collapse'
  | 'untested';

export type ScalingBenefitLevel = 'high' | 'moderate' | 'limited' | 'none';

export interface PolishTrainingProfile {
  canonicalKey: string;
  scalingHelps: ScalingBenefitLevel;
  /** Verified recommended preset for Polish LoRA adaptation. */
  recommended: {
    epochs: number;
    learningRate: number;
    loraRank: number;
    loraAlpha: number;
    loraScale: number;
    minHours: number;
    recommendedHours: number;
  };
  /** Guardrails checked live against user-entered hyperparameters. */
  maxSafeLr?: number;
  minRecommendedEpochsPl?: number;
  minRecommendedRankPl?: number;
  wrongTokenizerForPl?: boolean;
  /** Measured smoke -> scaled WER% delta on PL_S1 (if verified experimentally). */
  measuredGain?: {
    fromLabel: string;
    toLabel: string;
    fromWerPct: number;
    toWerPct: number;
    bestSpkSimPct: number;
    steps: number;
    clips: number;
    trainSec: number;
    s2WerFromPct?: number;
    s2WerToPct?: number;
  };
  /** Optional i18n key suffix for model-specific pitfall note. */
  pitfallKey?:
    | 'qwen3EosLr'
    | 'chatterboxVocab'
    | 'cosyvoice3Steps'
    | 'voxcpm1Steps'
    | 'nonLatinJa'
    | 'enBaseOnly'
    | 'outettsLlamaOnly'
    | 'vibevoiceLmOnly'
    | 'f5SafetensorsVocos'
    | 'fishS2Wqkv';
}

export interface PolishMetricObservation {
  language?: string | null;
  mode?: string | null;
  werPct?: number | null;
  spkSimPct?: number | null;
  durationSec?: number | null;
  text?: string | null;
}

export interface PolishReadinessAssessment {
  canonicalKey: string;
  tier: PolishReadinessTier;
  bestPlWerPct: number | null;
  bestPlSpkSimPct: number | null;
  plSampleCount: number;
  eosCollapseDetected: boolean;
  profile: PolishTrainingProfile | null;
}

export interface TrainingParamWarning {
  severity: 'error' | 'warn';
  code: 'eosCollapseRisk' | 'undertrainedPl' | 'lowRankPl' | 'wrongScriptTokenizer';
  suggestedValue?: string;
}

export interface PolishReadinessSummary {
  strong: number;
  needsTraining: number;
  weakBase: number;
  eosCollapse: number;
  untested: number;
}

/** Alias map between training engine IDs and catalog.json model keys. */
const ENGINE_KEY_ALIASES: Record<string, string> = {
  voxcpm2: 'openbmb/VoxCPM2',
  'openbmb/voxcpm2': 'openbmb/VoxCPM2',
  'fish-drama3': 'drama-3',
  'drama-3': 'drama-3',
  'zonos3-mini': 'zonos3-mini',
  'zonos3-mini-raw-ref': 'zonos3-mini',
  'fish-s2-pro': 'fishaudio/s2-pro',
  'fishaudio/s2-pro': 'fishaudio/s2-pro',
  vibevoice: 'vibevoice',
  'qwen3-tts-1.7b-base': 'qwen3-tts-1.7b-base',
  'qwen3-tts-0.6b-base': 'qwen3-tts-1.7b-base',
  cosyvoice3: 'cosyvoice3',
  chatterbox: 'chatterbox',
  'chatterbox-turbo': 'chatterbox',
  voxcpm1: 'voxcpm1',
  'openbmb/voxcpm-0.5b': 'voxcpm1',
  'f5-tts': 'f5-tts',
  'outetts-1.0': 'outetts-1.0',
  'irodori-tts-v5': 'irodori-tts-v5',
};

export const VOICE_POLISH_PROFILES: Record<string, PolishTrainingProfile> = {
  'openbmb/VoxCPM2': {
    canonicalKey: 'openbmb/VoxCPM2',
    scalingHelps: 'moderate',
    recommended: {
      epochs: 2,
      learningRate: 1e-4,
      loraRank: 32,
      loraAlpha: 32,
      loraScale: 0.65,
      minHours: 0.25,
      recommendedHours: 1.0,
    },
    measuredGain: {
      fromLabel: 'zero-shot',
      toLabel: 'LoRA 0.50–0.75',
      fromWerPct: 0.0,
      toWerPct: 0.0,
      bestSpkSimPct: 75.4,
      steps: 34,
      clips: 533,
      trainSec: 180,
    },
  },
  'drama-3': {
    canonicalKey: 'drama-3',
    scalingHelps: 'moderate',
    recommended: {
      epochs: 2,
      learningRate: 1e-4,
      loraRank: 16,
      loraAlpha: 32,
      loraScale: 1.0,
      minHours: 0.25,
      recommendedHours: 1.0,
    },
  },
  'zonos3-mini': {
    canonicalKey: 'zonos3-mini',
    scalingHelps: 'moderate',
    recommended: {
      epochs: 2,
      learningRate: 1e-4,
      loraRank: 32,
      loraAlpha: 16,
      loraScale: 0.5,
      minHours: 0.25,
      recommendedHours: 1.0,
    },
    measuredGain: {
      fromLabel: 'clone',
      toLabel: 'LoRA PL',
      fromWerPct: 0.0,
      toWerPct: 0.0,
      bestSpkSimPct: 75.0,
      steps: 12,
      clips: 20,
      trainSec: 30,
      s2WerFromPct: 18.8,
      s2WerToPct: 18.8,
    },
  },
  'fishaudio/s2-pro': {
    canonicalKey: 'fishaudio/s2-pro',
    scalingHelps: 'moderate',
    recommended: {
      epochs: 2,
      learningRate: 5e-5,
      loraRank: 16,
      loraAlpha: 32,
      loraScale: 1.0,
      minHours: 0.25,
      recommendedHours: 1.0,
    },
    pitfallKey: 'fishS2Wqkv',
  },
  vibevoice: {
    canonicalKey: 'vibevoice',
    scalingHelps: 'moderate',
    recommended: {
      epochs: 1,
      learningRate: 5e-5,
      loraRank: 16,
      loraAlpha: 32,
      loraScale: 1.0,
      minHours: 0.1,
      recommendedHours: 0.5,
    },
    pitfallKey: 'vibevoiceLmOnly',
    measuredGain: {
      fromLabel: 'clone',
      toLabel: 'smoke 10 kr.',
      fromWerPct: 22.2,
      toWerPct: 11.1,
      bestSpkSimPct: 67.2,
      steps: 10,
      clips: 20,
      trainSec: 60,
      s2WerFromPct: 50.0,
      s2WerToPct: 50.0,
    },
  },
  cosyvoice3: {
    canonicalKey: 'cosyvoice3',
    scalingHelps: 'high',
    recommended: {
      epochs: 3,
      learningRate: 1e-4,
      loraRank: 32,
      loraAlpha: 64,
      loraScale: 1.0,
      minHours: 0.25,
      recommendedHours: 1.5,
    },
    minRecommendedRankPl: 32,
    pitfallKey: 'cosyvoice3Steps',
    measuredGain: {
      fromLabel: 'zero-shot',
      toLabel: '1066 kroków (1.21h)',
      fromWerPct: 100.0,
      toWerPct: 11.1,
      bestSpkSimPct: 78.0,
      steps: 1066,
      clips: 533,
      trainSec: 185,
      s2WerFromPct: 150.0,
      s2WerToPct: 43.8,
    },
  },
  'qwen3-tts-1.7b-base': {
    canonicalKey: 'qwen3-tts-1.7b-base',
    scalingHelps: 'moderate',
    recommended: {
      epochs: 2,
      learningRate: 2e-6,
      loraRank: 16,
      loraAlpha: 32,
      loraScale: 0.3,
      minHours: 0.25,
      recommendedHours: 0.5,
    },
    maxSafeLr: 5e-6,
    pitfallKey: 'qwen3EosLr',
    measuredGain: {
      fromLabel: 'smoke 40',
      toLabel: '212 kroków (2e-6)',
      fromWerPct: 33.3,
      toWerPct: 11.1,
      bestSpkSimPct: 80.7,
      steps: 212,
      clips: 106,
      trainSec: 180,
      s2WerFromPct: 87.5,
      s2WerToPct: 75.0,
    },
  },
  chatterbox: {
    canonicalKey: 'chatterbox',
    scalingHelps: 'high',
    recommended: {
      epochs: 5,
      learningRate: 1e-4,
      loraRank: 32,
      loraAlpha: 64,
      loraScale: 1.0,
      minHours: 0.5,
      recommendedHours: 1.5,
    },
    minRecommendedEpochsPl: 5,
    pitfallKey: 'chatterboxVocab',
    measuredGain: {
      fromLabel: 'smoke 6',
      toLabel: '335 kroków (1.21h)',
      fromWerPct: 77.8,
      toWerPct: 22.2,
      bestSpkSimPct: 79.5,
      steps: 335,
      clips: 533,
      trainSec: 422,
      s2WerFromPct: 68.8,
      s2WerToPct: 50.0,
    },
  },
  voxcpm1: {
    canonicalKey: 'voxcpm1',
    scalingHelps: 'moderate',
    recommended: {
      epochs: 4,
      learningRate: 1e-4,
      loraRank: 32,
      loraAlpha: 64,
      loraScale: 1.0,
      minHours: 0.25,
      recommendedHours: 0.5,
    },
    pitfallKey: 'voxcpm1Steps',
    measuredGain: {
      fromLabel: 'smoke 10',
      toLabel: '100 kroków',
      fromWerPct: 77.8,
      toWerPct: 44.4,
      bestSpkSimPct: 76.2,
      steps: 100,
      clips: 106,
      trainSec: 173,
    },
  },
  'f5-tts': {
    canonicalKey: 'f5-tts',
    scalingHelps: 'limited',
    recommended: {
      epochs: 6,
      learningRate: 1e-5,
      loraRank: 16,
      loraAlpha: 32,
      loraScale: 1.0,
      minHours: 1.0,
      recommendedHours: 3.0,
    },
    pitfallKey: 'f5SafetensorsVocos',
  },
  'outetts-1.0': {
    canonicalKey: 'outetts-1.0',
    scalingHelps: 'limited',
    recommended: {
      epochs: 5,
      learningRate: 5e-5,
      loraRank: 16,
      loraAlpha: 32,
      loraScale: 1.0,
      minHours: 1.0,
      recommendedHours: 3.0,
    },
    pitfallKey: 'outettsLlamaOnly',
  },
  'irodori-tts-v5': {
    canonicalKey: 'irodori-tts-v5',
    scalingHelps: 'none',
    recommended: {
      epochs: 2,
      learningRate: 1e-4,
      loraRank: 16,
      loraAlpha: 32,
      loraScale: 1.0,
      minHours: 0.5,
      recommendedHours: 2.0,
    },
    wrongTokenizerForPl: true,
    pitfallKey: 'nonLatinJa',
  },
};

export function resolvePolishCanonicalKey(modelOrEngineKey: string): string {
  const raw = modelOrEngineKey.trim();
  if (raw in VOICE_POLISH_PROFILES) return raw;
  const lower = raw.toLowerCase();
  return ENGINE_KEY_ALIASES[lower] ?? raw;
}

export function getPolishTrainingProfile(modelOrEngineKey: string): PolishTrainingProfile | null {
  const key = resolvePolishCanonicalKey(modelOrEngineKey);
  return VOICE_POLISH_PROFILES[key] ?? null;
}

/**
 * Flags runaway / looping EOS-collapse outputs (e.g., Qwen3-TTS trained at lr=2e-5
 * emitting 655 s of babble for a 67-character Polish sentence).
 */
export function detectEosCollapse(obs: PolishMetricObservation): boolean {
  const dur = obs.durationSec;
  if (typeof dur !== 'number' || !Number.isFinite(dur)) return false;
  const textLen = (obs.text ?? '').trim().length;
  const isShortLine = textLen === 0 || textLen <= 180;
  if (isShortLine && dur >= 25) return true;
  if (typeof obs.werPct === 'number' && obs.werPct >= 100 && dur >= 15) return true;
  return false;
}

export function assessModelPolishReadiness(
  modelOrEngineKey: string,
  observations: readonly PolishMetricObservation[],
  opts: { polishNative?: boolean } = {}
): PolishReadinessAssessment {
  const canonicalKey = resolvePolishCanonicalKey(modelOrEngineKey);
  const profile = VOICE_POLISH_PROFILES[canonicalKey] ?? null;

  const plObs = observations.filter((o) => {
    const lang = (o.language ?? '').toLowerCase();
    return lang === 'pl' || lang.startsWith('pl-') || lang.startsWith('pl_');
  });

  const eosCollapseDetected = plObs.some((o) => detectEosCollapse(o));
  const werValues = plObs
    .map((o) => o.werPct)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const spkValues = plObs
    .map((o) => o.spkSimPct)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  const bestPlWerPct = werValues.length > 0 ? Math.min(...werValues) : null;
  const bestPlSpkSimPct = spkValues.length > 0 ? Math.max(...spkValues) : null;

  let tier: PolishReadinessTier;
  if (eosCollapseDetected) {
    tier = 'eos-collapse';
  } else if (profile?.wrongTokenizerForPl) {
    tier = 'weak-base';
  } else if (bestPlWerPct !== null) {
    if (bestPlWerPct <= 15.0) {
      tier = 'strong';
    } else if (bestPlWerPct <= 60.0) {
      tier = 'needs-training';
    } else {
      tier = 'weak-base';
    }
  } else if (opts.polishNative) {
    tier = 'strong';
  } else {
    tier = 'untested';
  }

  return {
    canonicalKey,
    tier,
    bestPlWerPct,
    bestPlSpkSimPct,
    plSampleCount: plObs.length,
    eosCollapseDetected,
    profile,
  };
}

export function checkTrainingConfigWarnings(
  engineId: string,
  language: string,
  params: { epochs: number; learningRate: number; loraRank: number }
): TrainingParamWarning[] {
  const profile = getPolishTrainingProfile(engineId);
  if (!profile) return [];
  const isPl = language.toLowerCase().startsWith('pl');
  const warnings: TrainingParamWarning[] = [];

  if (profile.wrongTokenizerForPl && isPl) {
    warnings.push({ severity: 'error', code: 'wrongScriptTokenizer' });
  }
  if (typeof profile.maxSafeLr === 'number' && params.learningRate > profile.maxSafeLr) {
    warnings.push({
      severity: 'error',
      code: 'eosCollapseRisk',
      suggestedValue: String(profile.recommended.learningRate),
    });
  }
  if (
    isPl &&
    typeof profile.minRecommendedEpochsPl === 'number' &&
    params.epochs < profile.minRecommendedEpochsPl
  ) {
    warnings.push({
      severity: 'warn',
      code: 'undertrainedPl',
      suggestedValue: String(profile.recommended.epochs),
    });
  }
  if (
    isPl &&
    typeof profile.minRecommendedRankPl === 'number' &&
    params.loraRank < profile.minRecommendedRankPl
  ) {
    warnings.push({
      severity: 'warn',
      code: 'lowRankPl',
      suggestedValue: String(profile.recommended.loraRank),
    });
  }
  return warnings;
}

export function summarizePolishReadiness(
  assessments: readonly PolishReadinessAssessment[]
): PolishReadinessSummary {
  const summary: PolishReadinessSummary = {
    strong: 0,
    needsTraining: 0,
    weakBase: 0,
    eosCollapse: 0,
    untested: 0,
  };
  for (const a of assessments) {
    switch (a.tier) {
      case 'strong':
        summary.strong += 1;
        break;
      case 'needs-training':
        summary.needsTraining += 1;
        break;
      case 'weak-base':
        summary.weakBase += 1;
        break;
      case 'eos-collapse':
        summary.eosCollapse += 1;
        break;
      default:
        summary.untested += 1;
        break;
    }
  }
  return summary;
}
