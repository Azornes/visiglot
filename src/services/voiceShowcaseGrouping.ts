/**
 * Pure grouping, stage ordering, filtering, and compact metadata formatting
 * for pre-generated voice showcase samples (`manifest.json` v1 & v2).
 */

import type { VoiceShowcaseSample } from '../types/index.ts';

export type ShowcaseGroupBy = 'model' | 'voice' | 'language' | 'sentence';

export type ShowcaseViewLayout = 'table' | 'matrix' | 'cards';

export interface ShowcaseMatrixRow {
  modelKey: string;
  modelLabel: string;
  diskGb: number | null;
  vramGb: number | null;
  latestDateMs: number | null;
  bestWerPct: number | null;
  bestCerPct: number | null;
  bestSpkSimPct: number | null;
  werDeltaPp: number | null;
  cells: Record<ShowcaseStage, VoiceShowcaseSample[]>;
}

export type ShowcaseSortKey =
  | 'default'
  | 'name'
  | 'wer'
  | 'cer'
  | 'spk'
  | 'model-size'
  | 'vram'
  | 'date'
  | 'duration'
  | 'dataset'
  | 'steps'
  | 'delta';

export type ShowcaseSortDir = 'asc' | 'desc';

export type RunnerSortKey = 'default' | 'name' | 'model-size' | 'vram' | 'wer' | 'spk' | 'rtf';

export interface ShowcaseModelMeta {
  diskGb?: number | null;
  vramGb?: number | null;
  supportsNativeVoice?: boolean;
  supportsZeroShotClone?: boolean;
  supportsLora?: boolean;
}

/**
 * Checks whether a model genuinely supports a given showcase stage.
 * Returns `true` when metadata is missing or a sample already exists so we
 * never falsely label a supported-but-unrendered cell as unsupported.
 */
export function isShowcaseStageSupported(
  stage: ShowcaseStage,
  meta?: ShowcaseModelMeta,
  hasSamplesInStage = false
): boolean {
  if (hasSamplesInStage || !meta) return true;
  if (stage === 'native') return meta.supportsNativeVoice !== false;
  if (stage === 'zero-shot') return meta.supportsZeroShotClone !== false;
  return meta.supportsLora !== false;
}

export interface ShowcaseGroupStats {
  bestWerPct: number | null;
  bestCerPct: number | null;
  bestSpkSimPct: number | null;
  latestDateMs: number | null;
  maxDatasetHours: number | null;
  maxTrainSteps: number | null;
  minDurationSec: number | null;
  diskGb: number | null;
  vramGb: number | null;
}

export type ShowcaseStage = 'native' | 'zero-shot' | 'smoke' | 'pilot' | 'full';

export type ShowcaseLoraTrack = 'native' | 'clone' | 'lora-smoke' | 'lora-pilot' | 'lora-full';

export const SHOWCASE_STAGE_ORDER: readonly ShowcaseStage[] = [
  'native',
  'zero-shot',
  'smoke',
  'pilot',
  'full',
];

export const SHOWCASE_TRACK_ORDER: readonly ShowcaseLoraTrack[] = [
  'native',
  'clone',
  'lora-smoke',
  'lora-pilot',
  'lora-full',
];

const LANGUAGE_ORDER = ['PL', 'EN', 'JA', 'DE', 'FR', 'ES', 'ZH', 'AR'];

export interface ShowcaseGroup {
  key: string;
  label: string;
  samples: VoiceShowcaseSample[];
}

export interface ShowcaseLoraBucket {
  track: ShowcaseLoraTrack;
  samples: VoiceShowcaseSample[];
}

export interface ShowcaseNestedSubgroup {
  key: string;
  voiceKey: string;
  voiceLabel: string;
  language: string;
  sampleCount: number;
  buckets: ShowcaseLoraBucket[];
}

export interface ShowcaseNestedGroup {
  key: string;
  label: string;
  sampleCount: number;
  subgroups: ShowcaseNestedSubgroup[];
}

export interface ShowcaseVoiceOption {
  key: string;
  label: string;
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

export function resolveShowcaseLanguage(sample: VoiceShowcaseSample): string {
  const raw = (sample.language ?? '').trim().toUpperCase();
  if (!raw) return 'OTHER';
  return raw.split(/[-_]/)[0] || 'OTHER';
}

export function resolveShowcaseTrack(sample: VoiceShowcaseSample): ShowcaseLoraTrack {
  const stage = resolveShowcaseStage(sample);
  if (stage === 'native') return 'native';
  if (stage === 'zero-shot') return 'clone';
  if (stage === 'full') return 'lora-full';
  if (stage === 'pilot') return 'lora-pilot';
  return 'lora-smoke';
}

function compareLanguages(a: string, b: string): number {
  const ia = LANGUAGE_ORDER.indexOf(a);
  const ib = LANGUAGE_ORDER.indexOf(b);
  if (ia !== -1 || ib !== -1) {
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  }
  return a.localeCompare(b);
}

function compareVoiceKeys(a: string, b: string): number {
  if (a === 'lektor-pl' && b !== 'lektor-pl') return -1;
  if (b === 'lektor-pl' && a !== 'lektor-pl') return 1;
  if (a === 'native' && b !== 'native') return 1;
  if (b === 'native' && a !== 'native') return -1;
  return a.localeCompare(b);
}

export function getAvailableShowcaseLanguages(
  samples: readonly VoiceShowcaseSample[]
): string[] {
  const present = new Set<string>();
  for (const s of samples) {
    present.add(resolveShowcaseLanguage(s));
  }
  return Array.from(present).sort(compareLanguages);
}

export function getAvailableShowcaseVoices(
  samples: readonly VoiceShowcaseSample[],
  fallbackNative = 'Native model voice',
  fallbackCloned = 'Cloned voice'
): ShowcaseVoiceOption[] {
  const map = new Map<string, string>();
  for (const s of samples) {
    const key = resolveShowcaseVoiceKey(s);
    if (!map.has(key)) {
      map.set(key, resolveShowcaseVoiceLabel(s, fallbackNative, fallbackCloned));
    }
  }
  return Array.from(map.entries())
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => compareVoiceKeys(a.key, b.key));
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
  opts: {
    stage?: ShowcaseStage | null;
    voiceGroup?: string | null;
    language?: string | null;
    sentenceId?: string | null;
  }
): VoiceShowcaseSample[] {
  const targetLang = opts.language ? opts.language.trim().toUpperCase() : null;
  return samples.filter((s) => {
    if (opts.stage && resolveShowcaseStage(s) !== opts.stage) return false;
    if (opts.voiceGroup && resolveShowcaseVoiceKey(s) !== opts.voiceGroup) return false;
    if (targetLang && resolveShowcaseLanguage(s) !== targetLang) return false;
    if (opts.sentenceId && resolveShowcaseSentenceKey(s) !== opts.sentenceId) return false;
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
    } else if (groupBy === 'language') {
      key = resolveShowcaseLanguage(sample);
      label = key;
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
    groups.sort((a, b) => compareVoiceKeys(a.key, b.key));
  } else if (groupBy === 'language') {
    groups.sort((a, b) => compareLanguages(a.key, b.key));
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

/**
 * Builds a 3-level hierarchy for effortless comparison:
 *   Top group (Model / Voice / Language / Sentence)
 *     -> Subgroup (Voice + Language pair)
 *       -> LoRA track bucket (Native / Clone / LoRA Smoke / LoRA Pilot / LoRA Full)
 */
export function buildNestedShowcaseSections(
  samples: readonly VoiceShowcaseSample[],
  groupBy: ShowcaseGroupBy,
  opts: {
    getModelLabel?: (modelKey: string) => string;
    fallbackNativeVoice?: string;
    fallbackClonedVoice?: string;
  } = {}
): ShowcaseNestedGroup[] {
  const fallbackNative = opts.fallbackNativeVoice ?? 'Native model voice';
  const fallbackCloned = opts.fallbackClonedVoice ?? 'Cloned voice';
  const topGroups = groupShowcaseSamples(samples, groupBy, opts);

  return topGroups.map((tg) => {
    const subMap = new Map<
      string,
      {
        voiceKey: string;
        voiceLabel: string;
        language: string;
        buckets: Map<ShowcaseLoraTrack, VoiceShowcaseSample[]>;
      }
    >();

    for (const sample of tg.samples) {
      const voiceKey = resolveShowcaseVoiceKey(sample);
      const voiceLabel = resolveShowcaseVoiceLabel(sample, fallbackNative, fallbackCloned);
      const language = resolveShowcaseLanguage(sample);
      const subKey = `${voiceKey}::${language}`;
      let sub = subMap.get(subKey);
      if (!sub) {
        sub = {
          voiceKey,
          voiceLabel,
          language,
          buckets: new Map<ShowcaseLoraTrack, VoiceShowcaseSample[]>(),
        };
        subMap.set(subKey, sub);
      }
      const track = resolveShowcaseTrack(sample);
      const list = sub.buckets.get(track) ?? [];
      list.push(sample);
      sub.buckets.set(track, list);
    }

    const subgroups: ShowcaseNestedSubgroup[] = Array.from(subMap.entries())
      .map(([key, sub]) => {
        const buckets: ShowcaseLoraBucket[] = SHOWCASE_TRACK_ORDER.filter((t) =>
          sub.buckets.has(t)
        ).map((track) => ({
          track,
          samples: sortShowcaseSamples(sub.buckets.get(track) ?? []),
        }));
        const sampleCount = buckets.reduce((acc, b) => acc + b.samples.length, 0);
        return {
          key,
          voiceKey: sub.voiceKey,
          voiceLabel: sub.voiceLabel,
          language: sub.language,
          sampleCount,
          buckets,
        };
      })
      .sort((a, b) => {
        const vcmp = compareVoiceKeys(a.voiceKey, b.voiceKey);
        if (vcmp !== 0) return vcmp;
        return compareLanguages(a.language, b.language);
      });

    return {
      key: tg.key,
      label: tg.label,
      sampleCount: tg.samples.length,
      subgroups,
    };
  });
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

/** Sensible initial sort direction per metric (errors/sizes asc, quality/dates desc). */
export function defaultSortDirForKey(key: ShowcaseSortKey | RunnerSortKey): ShowcaseSortDir {
  switch (key) {
    case 'spk':
    case 'date':
    case 'dataset':
    case 'steps':
      return 'desc';
    default:
      return 'asc';
  }
}

function parseSampleTimestampMs(sample: VoiceShowcaseSample): number | null {
  if (typeof sample.createdAtMs === 'number' && Number.isFinite(sample.createdAtMs)) {
    return sample.createdAtMs;
  }
  if (sample.createdAt) {
    const parsed = Date.parse(sample.createdAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function compareNullableNum(
  a: number | null | undefined,
  b: number | null | undefined,
  dir: ShowcaseSortDir
): number {
  const va = typeof a === 'number' && Number.isFinite(a) ? a : null;
  const vb = typeof b === 'number' && Number.isFinite(b) ? b : null;
  if (va === null && vb === null) return 0;
  if (va === null) return 1; // Always push missing data last
  if (vb === null) return -1;
  return dir === 'asc' ? va - vb : vb - va;
}

export function computeShowcaseGroupStats(
  group: ShowcaseNestedGroup,
  getModelMeta?: (modelKey: string) => ShowcaseModelMeta | undefined
): ShowcaseGroupStats {
  const allSamples = group.subgroups.flatMap((sg) => sg.buckets.flatMap((b) => b.samples));
  const wers = allSamples
    .map((s) => s.werPct)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const cers = allSamples
    .map((s) => s.cerPct)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const spks = allSamples
    .map((s) => s.spkSimPct)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const dates = allSamples
    .map((s) => parseSampleTimestampMs(s))
    .filter((v): v is number => v !== null);
  const hours = allSamples
    .map((s) => s.datasetHours)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const steps = allSamples
    .map((s) => s.trainSteps)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const durs = allSamples
    .map((s) => s.durationSec)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const meta = getModelMeta?.(group.key);
  return {
    bestWerPct: wers.length > 0 ? Math.min(...wers) : null,
    bestCerPct: cers.length > 0 ? Math.min(...cers) : null,
    bestSpkSimPct: spks.length > 0 ? Math.max(...spks) : null,
    latestDateMs: dates.length > 0 ? Math.max(...dates) : null,
    maxDatasetHours: hours.length > 0 ? Math.max(...hours) : null,
    maxTrainSteps: steps.length > 0 ? Math.max(...steps) : null,
    minDurationSec: durs.length > 0 ? Math.min(...durs) : null,
    diskGb: typeof meta?.diskGb === 'number' && Number.isFinite(meta.diskGb) ? meta.diskGb : null,
    vramGb: typeof meta?.vramGb === 'number' && Number.isFinite(meta.vramGb) ? meta.vramGb : null,
  };
}

function compareSamplesBySort(
  a: VoiceShowcaseSample,
  b: VoiceShowcaseSample,
  sortBy: ShowcaseSortKey,
  sortDir: ShowcaseSortDir,
  getModelMeta?: (modelKey: string) => ShowcaseModelMeta | undefined
): number {
  switch (sortBy) {
    case 'name':
      return sortDir === 'asc' ? a.label.localeCompare(b.label) : b.label.localeCompare(a.label);
    case 'wer':
      return compareNullableNum(a.werPct, b.werPct, sortDir);
    case 'cer':
      return compareNullableNum(a.cerPct, b.cerPct, sortDir);
    case 'spk':
      return compareNullableNum(a.spkSimPct, b.spkSimPct, sortDir);
    case 'date':
      return compareNullableNum(parseSampleTimestampMs(a), parseSampleTimestampMs(b), sortDir);
    case 'duration':
      return compareNullableNum(a.durationSec, b.durationSec, sortDir);
    case 'dataset':
      return compareNullableNum(a.datasetHours, b.datasetHours, sortDir);
    case 'steps':
      return compareNullableNum(a.trainSteps, b.trainSteps, sortDir);
    case 'model-size': {
      const ma = getModelMeta?.(a.modelKey);
      const mb = getModelMeta?.(b.modelKey);
      return compareNullableNum(ma?.diskGb ?? ma?.vramGb, mb?.diskGb ?? mb?.vramGb, sortDir);
    }
    case 'vram':
      return compareNullableNum(
        getModelMeta?.(a.modelKey)?.vramGb,
        getModelMeta?.(b.modelKey)?.vramGb,
        sortDir
      );
    default:
      return 0;
  }
}

export function sortNestedShowcaseGroups(
  groups: readonly ShowcaseNestedGroup[],
  sortBy: ShowcaseSortKey,
  sortDir: ShowcaseSortDir,
  getModelMeta?: (modelKey: string) => ShowcaseModelMeta | undefined
): Array<ShowcaseNestedGroup & { stats: ShowcaseGroupStats }> {
  const enriched = groups.map((g) => ({
    ...g,
    stats: computeShowcaseGroupStats(g, getModelMeta),
    subgroups:
      sortBy === 'default'
        ? g.subgroups
        : g.subgroups.map((sg) => ({
            ...sg,
            buckets: sg.buckets.map((b) => ({
              ...b,
              samples: [...b.samples].sort((a, b2) =>
                compareSamplesBySort(a, b2, sortBy, sortDir, getModelMeta)
              ),
            })),
          })),
  }));

  if (sortBy === 'default') return enriched;

  return enriched.sort((a, b) => {
    let cmp = 0;
    switch (sortBy) {
      case 'name':
        cmp = sortDir === 'asc' ? a.label.localeCompare(b.label) : b.label.localeCompare(a.label);
        break;
      case 'wer':
        cmp = compareNullableNum(a.stats.bestWerPct, b.stats.bestWerPct, sortDir);
        break;
      case 'cer':
        cmp = compareNullableNum(a.stats.bestCerPct, b.stats.bestCerPct, sortDir);
        break;
      case 'spk':
        cmp = compareNullableNum(a.stats.bestSpkSimPct, b.stats.bestSpkSimPct, sortDir);
        break;
      case 'model-size':
        cmp = compareNullableNum(
          a.stats.diskGb ?? a.stats.vramGb,
          b.stats.diskGb ?? b.stats.vramGb,
          sortDir
        );
        break;
      case 'vram':
        cmp = compareNullableNum(a.stats.vramGb, b.stats.vramGb, sortDir);
        break;
      case 'date':
        cmp = compareNullableNum(a.stats.latestDateMs, b.stats.latestDateMs, sortDir);
        break;
      case 'duration':
        cmp = compareNullableNum(a.stats.minDurationSec, b.stats.minDurationSec, sortDir);
        break;
      case 'dataset':
        cmp = compareNullableNum(a.stats.maxDatasetHours, b.stats.maxDatasetHours, sortDir);
        break;
      case 'steps':
        cmp = compareNullableNum(a.stats.maxTrainSteps, b.stats.maxTrainSteps, sortDir);
        break;
    }
    return cmp !== 0 ? cmp : a.label.localeCompare(b.label);
  });
}

/** Compact local short date label (e.g. "31.12 23:27"). */
export function formatShortTimestamp(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}.${mm} ${hh}:${min}`;
}

/**
 * Builds a Model × Stage comparison matrix so users can compare native, zero-shot,
 * smoke, pilot, and full LoRA side-by-side in a single scannable grid.
 */
export function buildShowcaseMatrix(
  samples: readonly VoiceShowcaseSample[],
  sortBy: ShowcaseSortKey,
  sortDir: ShowcaseSortDir,
  opts: {
    getModelLabel?: (modelKey: string) => string;
    getModelMeta?: (modelKey: string) => ShowcaseModelMeta | undefined;
    sentenceFilter?: string | null;
  } = {}
): { stages: ShowcaseStage[]; rows: ShowcaseMatrixRow[] } {
  const getModelLabel = opts.getModelLabel ?? ((k) => k);
  const scoped = opts.sentenceFilter
    ? samples.filter((s) => resolveShowcaseSentenceKey(s) === opts.sentenceFilter)
    : samples;

  const stages = getAvailableShowcaseStages(scoped);
  const byModel = new Map<string, VoiceShowcaseSample[]>();
  for (const s of scoped) {
    const list = byModel.get(s.modelKey) ?? [];
    list.push(s);
    byModel.set(s.modelKey, list);
  }

  const rows: ShowcaseMatrixRow[] = [];
  for (const [modelKey, list] of byModel.entries()) {
    const cells: Record<ShowcaseStage, VoiceShowcaseSample[]> = {
      native: [],
      'zero-shot': [],
      smoke: [],
      pilot: [],
      full: [],
    };
    for (const s of list) {
      cells[resolveShowcaseStage(s)].push(s);
    }
    for (const st of SHOWCASE_STAGE_ORDER) {
      cells[st] = sortShowcaseSamples(cells[st]);
    }
    const wers = list
      .map((s) => s.werPct)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const cers = list
      .map((s) => s.cerPct)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const spks = list
      .map((s) => s.spkSimPct)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const dates = list
      .map((s) => parseSampleTimestampMs(s))
      .filter((v): v is number => v !== null);
    const meta = opts.getModelMeta?.(modelKey);

    // Compare trained LoRA strictly against baseline clips with the SAME (language, sentence)
    // so e.g. a Polish LoRA is never compared against an English zero-shot clip.
    const addBestWer = (map: Map<string, number>, sample: VoiceShowcaseSample) => {
      if (typeof sample.werPct !== 'number' || !Number.isFinite(sample.werPct)) return;
      const pairKey = `${resolveShowcaseLanguage(sample)}::${resolveShowcaseSentenceKey(sample)}`;
      const prev = map.get(pairKey);
      if (prev === undefined || sample.werPct < prev) {
        map.set(pairKey, sample.werPct);
      }
    };
    const baselineByPair = new Map<string, number>();
    for (const s of cells['zero-shot']) addBestWer(baselineByPair, s);
    for (const s of cells.native) {
      if (typeof s.werPct !== 'number' || !Number.isFinite(s.werPct)) continue;
      const pairKey = `${resolveShowcaseLanguage(s)}::${resolveShowcaseSentenceKey(s)}`;
      if (!baselineByPair.has(pairKey)) {
        baselineByPair.set(pairKey, s.werPct);
      }
    }
    const trainedByPair = new Map<string, number>();
    for (const s of [...cells.smoke, ...cells.pilot, ...cells.full]) {
      addBestWer(trainedByPair, s);
    }
    const matchedDeltas: number[] = [];
    for (const [pairKey, trainedWer] of trainedByPair.entries()) {
      const baseWer = baselineByPair.get(pairKey);
      if (baseWer !== undefined) {
        matchedDeltas.push(trainedWer - baseWer);
      }
    }
    const werDeltaPp = matchedDeltas.length > 0 ? Math.min(...matchedDeltas) : null;

    rows.push({
      modelKey,
      modelLabel: getModelLabel(modelKey),
      diskGb: typeof meta?.diskGb === 'number' && Number.isFinite(meta.diskGb) ? meta.diskGb : null,
      vramGb: typeof meta?.vramGb === 'number' && Number.isFinite(meta.vramGb) ? meta.vramGb : null,
      latestDateMs: dates.length > 0 ? Math.max(...dates) : null,
      bestWerPct: wers.length > 0 ? Math.min(...wers) : null,
      bestCerPct: cers.length > 0 ? Math.min(...cers) : null,
      bestSpkSimPct: spks.length > 0 ? Math.max(...spks) : null,
      werDeltaPp,
      cells,
    });
  }

  if (sortBy !== 'default') {
    rows.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'name':
          cmp =
            sortDir === 'asc'
              ? a.modelLabel.localeCompare(b.modelLabel)
              : b.modelLabel.localeCompare(a.modelLabel);
          break;
        case 'wer':
          cmp = compareNullableNum(a.bestWerPct, b.bestWerPct, sortDir);
          break;
        case 'cer':
          cmp = compareNullableNum(a.bestCerPct, b.bestCerPct, sortDir);
          break;
        case 'spk':
          cmp = compareNullableNum(a.bestSpkSimPct, b.bestSpkSimPct, sortDir);
          break;
        case 'model-size':
          cmp = compareNullableNum(a.diskGb ?? a.vramGb, b.diskGb ?? b.vramGb, sortDir);
          break;
        case 'vram':
          cmp = compareNullableNum(a.vramGb, b.vramGb, sortDir);
          break;
        case 'date':
          cmp = compareNullableNum(a.latestDateMs, b.latestDateMs, sortDir);
          break;
        case 'delta':
          cmp = compareNullableNum(a.werDeltaPp, b.werDeltaPp, sortDir);
          break;
        default:
          cmp = 0;
      }
      return cmp !== 0 ? cmp : a.modelLabel.localeCompare(b.modelLabel);
    });
  }

  return { stages, rows };
}

export function getAvailableShowcaseSentences(
  samples: readonly VoiceShowcaseSample[]
): Array<{ key: string; label: string }> {
  const map = new Map<string, string>();
  for (const s of samples) {
    const key = resolveShowcaseSentenceKey(s);
    if (!map.has(key)) {
      map.set(key, resolveShowcaseSentenceLabel(s));
    }
  }
  const order = ['pl-s1', 'pl-s2', 'en-s1', 'ja-s1'];
  return Array.from(map.entries())
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => {
      const ia = order.indexOf(a.key);
      const ib = order.indexOf(b.key);
      if (ia !== -1 || ib !== -1) {
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      }
      return a.label.localeCompare(b.label);
    });
}
