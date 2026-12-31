/**
 * Pure grouping, stage ordering, filtering, and compact metadata formatting
 * for pre-generated voice showcase samples (`manifest.json` v1 & v2).
 */

import type { VoiceShowcaseSample } from '../types/index.ts';

export type ShowcaseGroupBy = 'model' | 'voice' | 'sentence';

export type ShowcaseStage = 'native' | 'zero-shot' | 'smoke' | 'pilot' | 'full';

export const SHOWCASE_STAGE_ORDER: readonly ShowcaseStage[] = [
  'native',
  'zero-shot',
  'smoke',
  'pilot',
  'full',
];

export interface ShowcaseGroup {
  key: string;
  label: string;
  samples: VoiceShowcaseSample[];
}

export function resolveShowcaseStage(sample: VoiceShowcaseSample): ShowcaseStage {
  const raw = (sample.stage ?? '').trim().toLowerCase();
  if (
    raw === 'native' ||
    raw === 'zero-shot' ||
    raw === 'smoke' ||
    raw === 'pilot' ||
    raw === 'full'
  ) {
    return raw;
  }
  if (sample.mode === 'native') return 'native';
  if (sample.mode === 'clone') return 'zero-shot';
  if (typeof sample.trainClips === 'number') {
    if (sample.trainClips >= 300) return 'full';
    if (sample.trainClips >= 60) return 'pilot';
    return 'smoke';
  }
  return 'smoke';
}

export function resolveShowcaseVoiceKey(sample: VoiceShowcaseSample): string {
  const explicit = (sample.voiceGroup ?? '').trim();
  if (explicit) return explicit;
  return sample.mode === 'native' ? 'native' : 'cloned';
}

export function resolveShowcaseVoiceLabel(
  sample: VoiceShowcaseSample,
  fallbackNative: string,
  fallbackCloned: string
): string {
  const explicit = (sample.voiceName ?? '').trim();
  if (explicit) return explicit;
  return sample.mode === 'native' ? fallbackNative : fallbackCloned;
}

export function resolveShowcaseSentenceKey(sample: VoiceShowcaseSample): string {
  const explicit = (sample.sentenceId ?? '').trim();
  if (explicit) return explicit;
  const lang = (sample.language ?? 'other').toLowerCase();
  const txt = (sample.text ?? '').trim();
  if (txt.length > 0) return `${lang}:${txt.slice(0, 28)}`;
  return `${lang}:default`;
}

export function resolveShowcaseSentenceLabel(sample: VoiceShowcaseSample): string {
  const explicit = (sample.sentenceLabel ?? '').trim();
  if (explicit) return explicit;
  const lang = (sample.language ?? '').toUpperCase();
  const snippet = (sample.text ?? '').trim();
  if (snippet.length > 0) {
    const short = snippet.length > 36 ? `${snippet.slice(0, 35)}…` : snippet;
    return lang ? `${lang} · ${short}` : short;
  }
  return lang || sample.label;
}

export function getAvailableShowcaseStages(
  samples: readonly VoiceShowcaseSample[]
): ShowcaseStage[] {
  const present = new Set<ShowcaseStage>();
  for (const s of samples) {
    present.add(resolveShowcaseStage(s));
  }
  return SHOWCASE_STAGE_ORDER.filter((stage) => present.has(stage));
}

export function filterShowcaseSamples(
  samples: readonly VoiceShowcaseSample[],
  opts: { stage?: ShowcaseStage | null; voiceGroup?: string | null }
): VoiceShowcaseSample[] {
  return samples.filter((s) => {
    if (opts.stage && resolveShowcaseStage(s) !== opts.stage) return false;
    if (opts.voiceGroup && resolveShowcaseVoiceKey(s) !== opts.voiceGroup) return false;
    return true;
  });
}

function stageRank(sample: VoiceShowcaseSample): number {
  return SHOWCASE_STAGE_ORDER.indexOf(resolveShowcaseStage(sample));
}

export function sortShowcaseSamples(
  samples: readonly VoiceShowcaseSample[]
): VoiceShowcaseSample[] {
  return [...samples].sort((a, b) => {
    const sa = stageRank(a);
    const sb = stageRank(b);
    if (sa !== sb) return sa - sb;
    const stepA = a.trainSteps ?? 0;
    const stepB = b.trainSteps ?? 0;
    if (stepA !== stepB) return stepA - stepB;
    const sentA = resolveShowcaseSentenceKey(a);
    const sentB = resolveShowcaseSentenceKey(b);
    if (sentA !== sentB) return sentA.localeCompare(sentB);
    return a.label.localeCompare(b.label);
  });
}

export function groupShowcaseSamples(
  samples: readonly VoiceShowcaseSample[],
  groupBy: ShowcaseGroupBy,
  opts: {
    getModelLabel?: (modelKey: string) => string;
    fallbackNativeVoice?: string;
    fallbackClonedVoice?: string;
  } = {}
): ShowcaseGroup[] {
  const map = new Map<string, ShowcaseGroup>();
  const getModelLabel = opts.getModelLabel ?? ((k) => k);
  const fallbackNative = opts.fallbackNativeVoice ?? 'Native model voice';
  const fallbackCloned = opts.fallbackClonedVoice ?? 'Cloned voice';

  for (const sample of samples) {
    let key: string;
    let label: string;
    if (groupBy === 'voice') {
      key = resolveShowcaseVoiceKey(sample);
      label = resolveShowcaseVoiceLabel(sample, fallbackNative, fallbackCloned);
    } else if (groupBy === 'sentence') {
      key = resolveShowcaseSentenceKey(sample);
      label = resolveShowcaseSentenceLabel(sample);
    } else {
      key = sample.modelKey;
      label = getModelLabel(sample.modelKey);
    }
    let group = map.get(key);
    if (!group) {
      group = { key, label, samples: [] };
      map.set(key, group);
    }
    group.samples.push(sample);
  }

  const groups = Array.from(map.values()).map((g) => ({
    ...g,
    samples: sortShowcaseSamples(g.samples),
  }));

  if (groupBy === 'voice') {
    groups.sort((a, b) => {
      if (a.key === 'lektor-pl') return -1;
      if (b.key === 'lektor-pl') return 1;
      if (a.key === 'native') return 1;
      if (b.key === 'native') return -1;
      return a.label.localeCompare(b.label);
    });
  } else if (groupBy === 'sentence') {
    const order = ['pl-s1', 'pl-s2', 'en-s1', 'ja-s1'];
    groups.sort((a, b) => {
      const ia = order.indexOf(a.key);
      const ib = order.indexOf(b.key);
      if (ia !== -1 || ib !== -1) {
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      }
      return a.label.localeCompare(b.label);
    });
  }
  return groups;
}

/** Compact scientific formatting for tiny learning rates (e.g. 0.000002 -> "2e-6"). */
export function formatCompactLearningRate(lr: number): string {
  if (!Number.isFinite(lr) || lr <= 0) return String(lr);
  if (lr >= 0.001) return lr.toString();
  return lr.toExponential(1).replace(/\.0e/, 'e').replace(/e\+?(-?)0+/, 'e$1');
}

/** Formats audio sample rate concisely (e.g. 44100 -> "44.1 kHz", 24000 -> "24 kHz"). */
export function formatSampleRateKhz(sr: number): string {
  if (!Number.isFinite(sr) || sr <= 0) return '';
  const khz = sr / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

/** Formats dataset size concisely without redundant units. */
export function formatDatasetSummary(sample: VoiceShowcaseSample): string | null {
  const explicit = (sample.datasetLabel ?? '').trim();
  if (explicit) return explicit;
  const parts: string[] = [];
  if (typeof sample.datasetHours === 'number' && Number.isFinite(sample.datasetHours)) {
    if (sample.datasetHours >= 0.1) {
      parts.push(`${sample.datasetHours.toFixed(2)} h`);
    } else {
      parts.push(`${Math.round(sample.datasetHours * 60)} min`);
    }
  }
  if (typeof sample.trainClips === 'number' && Number.isFinite(sample.trainClips)) {
    parts.push(`${sample.trainClips}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** Formats training duration concisely (e.g. 65.1 -> "65 s", 185.4 -> "3m 05s"). */
export function formatTrainDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  if (sec < 120) return `${Math.round(sec)} s`;
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}
