import type { VoiceTrainingEngineDescriptor } from '../types';
import { classifyModelLicense, type ModelLicenseTier } from '../utils/modelCenter.ts';

export type VoiceArenaMode = 'native' | 'profile' | 'upload' | 'lora';

export type VoiceArenaCategory = 'tts' | 'asr' | 'music';

export interface CatalogModelLite {
  value: string;
  label?: string;
  description?: string;
  license?: string | null;
  estimatedVramGb?: number;
  estimatedSizeBytes?: number;
  languages?: string[];
  backend: string;
}

export interface VoiceArenaModelEntry {
  key: string;
  catalogModelId: string | null;
  trainingEngineId: string | null;
  backend: string;
  label: string;
  category: VoiceArenaCategory;
  license: string;
  licenseTier: ModelLicenseTier;
  commercialSafe: boolean;
  vramGb: number | null;
  diskGb: number | null;
  sampleRate: number | null;
  polishNative: boolean;
  supportsNativeVoice: boolean;
  supportsZeroShotClone: boolean;
  supportsRuntimeLora: boolean;
  supportsMergeLora: boolean;
  loraPrefix: string | null;
  recommendedLoraScale: number | null;
  runnableInArena: boolean;
  installed: boolean;
  notes: string;
}

export interface VoiceArenaFilters {
  category: 'tts' | 'all';
  search: string;
  commercialSafeOnly: boolean;
  polishOnly: boolean;
  runtimeLoraOnly: boolean;
  cloneOnly: boolean;
  installedOnly: boolean;
}

export type ModeCompatibilityStatus = 'ready' | 'warn' | 'unsupported';

export interface ModeCompatibility {
  status: ModeCompatibilityStatus;
  reasonKey:
    | 'ok'
    | 'nonTtsCategory'
    | 'noNativeFallback'
    | 'noZeroShotClone'
    | 'mergeOnlyLora'
    | 'noLoraSupport'
    | 'missingRefAudio'
    | 'missingLoraPath'
    | 'nonPolishBase'
    | 'notInstalled';
}

export interface VoiceArenaRunResult {
  status: 'ok' | 'unavailable' | 'error';
  mode: VoiceArenaMode;
  wallMs?: number;
  durationSec?: number;
  rtf?: number;
  snrDb?: number | null;
  lufs?: number | null;
  acousticScore?: number | null;
  asrSimilarity?: number | null;
  werPct?: number | null;
  asrError?: string | null;
  speakerSimilarityPct?: number | null;
  speakerError?: string | null;
  audioFile?: string | null;
  message?: string;
}

export interface VoiceArenaBlindVote {
  timestamp: string;
  mode: VoiceArenaMode;
  winnerKey: string;
  candidates: string[];
}

/** Canonical mapping between VoiceTraining engine IDs and catalog.json model values. */
const TRAINING_TO_CATALOG_ID: Record<string, string> = {
  voxcpm2: 'openbmb/VoxCPM2',
  voxcpm1: 'voxcpm1',
  'qwen3-tts-0.6b-base': 'qwen3-tts-0.6b-base',
  'qwen3-tts-1.7b-base': 'qwen3-tts-1.7b-base',
  omnivoice: 'omnivoice',
  cosyvoice3: 'cosyvoice3',
  chatterbox: 'chatterbox',
  vibevoice: 'vibevoice',
  'irodori-tts-v5': 'irodori-tts-v5',
  'f5-tts': 'f5-tts',
  'outetts-1.0': 'outetts-1.0',
  'fish-drama3': 'drama-3',
  'fish-s2-pro': 'fishaudio/s2-pro',
  'zonos3-mini': 'zonos3-mini',
  'ace-step-1.5': 'ace-step-1.5',
  'ace-music-v1-flash': 'ace-music-v1-flash',
  yue2: 'yue2',
  'audio-flamingo': 'audio-flamingo',
};

/** Catalog / training TTS models that do NOT support zero-shot reference cloning. */
const NO_ZERO_SHOT_CLONE_IDS = new Set<string>([
  'kokoro-82m-multilingual',
  'kugelaudio-0-open',
  'qwen3-tts-1.7b-voicedesign',
  'fireredtts3-instruct',
]);

/** Base / cloning-only TTS models that require a reference prompt (no built-in native voice). */
const NO_NATIVE_VOICE_IDS = new Set<string>([
  'cosyvoice3',
  'qwen3-tts-1.7b-base',
  'qwen3-tts-0.6b-base',
  'f5-tts',
  'vibevoice',
]);

/** Catalog TTS models with native Polish support even without a training engine entry. */
const EXTRA_POLISH_NATIVE_IDS = new Set<string>([
  'openbmb/VoxCPM2',
  'drama-3',
  'chatterbox',
  'omnivoice',
  'kugelaudio-0-open',
  'moss-tts-local-v1.5',
  'moss-tts-nano',
  'audio8-tts',
  'fireredtts3',
  'fireredtts3-instruct',
  'zonos3-mini',
  'zonos3-mini-raw-ref',
  'fishaudio/s2-pro',
]);

/** Non-TTS utility entries inside catalog.json `audiocpp` bucket. */
const NON_TTS_AUDIOCPP_PATTERN =
  /dnr|roformer|sidon|overtone|wespeaker|redimnet|mossformer|sfx|music|ace-step|yue2|flamingo/i;

function normalizeMatchId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export function isModelInstalled(
  entry: Pick<VoiceArenaModelEntry, 'catalogModelId' | 'trainingEngineId' | 'key'>,
  installedAudioCppModels: readonly string[]
): boolean {
  if (installedAudioCppModels.length === 0) return false;
  const targets = [entry.catalogModelId, entry.trainingEngineId, entry.key]
    .filter((v): v is string => Boolean(v))
    .map((v) => {
      const tail = v.includes('/') ? v.split('/').pop() ?? v : v;
      return normalizeMatchId(tail);
    })
    .filter((v) => v.length >= 3);

  return installedAudioCppModels.some((raw) => {
    const norm = normalizeMatchId(raw);
    return targets.some((t) => norm === t || norm.includes(t) || t.includes(norm));
  });
}

function cleanLabel(raw: string, modelId?: string): string {
  const base = raw.split('—')[0].trim();
  const idLow = (modelId ?? '').toLowerCase();
  if (idLow === 'dots-studio/dots.tts-mf' || base === 'MF') return 'Dots.TTS MF';
  if (idLow === 'dots-studio/dots.tts-soar' || base === 'SOAR') return 'Dots.TTS SOAR';
  if (idLow === 'dots-studio/dots.tts-base' || base === 'Base') return 'Dots.TTS Base';
  if (idLow === 'fishaudio/s2-pro' || base === 'S2 Pro') return 'Fish Audio S2 Pro';
  if (idLow === 'zonos3-mini-raw-ref' || /raw-reference encoder/i.test(base)) {
    return 'ZONOS3-Mini (Raw-Ref)';
  }
  return base;
}

export function buildVoiceArenaModels(
  trainingEngines: readonly VoiceTrainingEngineDescriptor[],
  catalogModels: readonly CatalogModelLite[],
  installedAudioCppModels: readonly string[] = []
): VoiceArenaModelEntry[] {
  const byCatalogId = new Map<string, CatalogModelLite>();
  for (const m of catalogModels) {
    if (m.backend === 'audiocpp' && NON_TTS_AUDIOCPP_PATTERN.test(m.value)) continue;
    byCatalogId.set(m.value, m);
  }

  const usedCatalogIds = new Set<string>();
  const entries: VoiceArenaModelEntry[] = [];

  for (const eng of trainingEngines) {
    const catId = TRAINING_TO_CATALOG_ID[eng.id] ?? null;
    const cat = catId ? byCatalogId.get(catId) : undefined;
    if (cat && catId) {
      usedCatalogIds.add(catId);
    }

    const license = cat?.license ?? eng.license;
    const licenseTier = classifyModelLicense(license);
    const category: VoiceArenaCategory =
      eng.category === 'asr' ? 'asr' : eng.category === 'music' ? 'music' : 'tts';
    const isTts = category === 'tts';
    const runnableInArena = Boolean(isTts && cat && (cat.backend === 'audiocpp' || cat.backend === 'voxcpm'));
    const supportsRuntimeLora = Boolean(eng.runtimeLoraSupported);
    const supportsMergeLora = Boolean(eng.mergeLoraFamily || eng.id === 'chatterbox' || eng.id === 'zonos3-mini');

    const draft: VoiceArenaModelEntry = {
      key: cat?.value ?? eng.id,
      catalogModelId: cat?.value ?? null,
      trainingEngineId: eng.id,
      backend: cat?.backend ?? 'training-only',
      label: cat?.label ? cleanLabel(cat.label, cat.value) : cleanLabel(eng.label.split('(')[0].trim(), eng.id),
      category,
      license,
      licenseTier,
      commercialSafe: eng.commercialSafe && licenseTier === 'commercial-safe',
      vramGb:
        typeof cat?.estimatedVramGb === 'number'
          ? cat.estimatedVramGb
          : typeof eng.minVramGb === 'number'
            ? eng.minVramGb
            : null,
      diskGb:
        typeof cat?.estimatedSizeBytes === 'number'
          ? Number((cat.estimatedSizeBytes / 1_000_000_000).toFixed(2))
          : null,
      sampleRate: eng.sampleRate ?? null,
      polishNative: Boolean(eng.supportsPolishNative || (cat && EXTRA_POLISH_NATIVE_IDS.has(cat.value))),
      supportsNativeVoice:
        isTts && !NO_NATIVE_VOICE_IDS.has(eng.id) && !(cat && NO_NATIVE_VOICE_IDS.has(cat.value)),
      supportsZeroShotClone: isTts && !(cat && NO_ZERO_SHOT_CLONE_IDS.has(cat.value)),
      supportsRuntimeLora,
      supportsMergeLora,
      loraPrefix: eng.runtimeLoraPrefix ?? null,
      recommendedLoraScale: eng.recommendedLoraScale ?? null,
      runnableInArena,
      installed: false,
      notes: eng.notes ?? cat?.description ?? '',
    };
    draft.installed = isModelInstalled(draft, installedAudioCppModels);
    entries.push(draft);
  }

  for (const [catId, cat] of byCatalogId.entries()) {
    if (usedCatalogIds.has(catId)) continue;
    const license = cat.license ?? 'unknown';
    const licenseTier = classifyModelLicense(license);
    const hasPl =
      EXTRA_POLISH_NATIVE_IDS.has(catId) ||
      Boolean(cat.languages?.some((l) => l.toLowerCase() === 'pl'));
    const runnableInArena = cat.backend === 'audiocpp' || cat.backend === 'voxcpm';

    const draft: VoiceArenaModelEntry = {
      key: catId,
      catalogModelId: catId,
      trainingEngineId: null,
      backend: cat.backend,
      label: cat.label ? cleanLabel(cat.label, catId) : catId,
      category: 'tts',
      license,
      licenseTier,
      commercialSafe: licenseTier === 'commercial-safe',
      vramGb: typeof cat.estimatedVramGb === 'number' ? cat.estimatedVramGb : null,
      diskGb:
        typeof cat.estimatedSizeBytes === 'number'
          ? Number((cat.estimatedSizeBytes / 1_000_000_000).toFixed(2))
          : null,
      sampleRate: null,
      polishNative: hasPl,
      supportsNativeVoice: !NO_NATIVE_VOICE_IDS.has(catId),
      supportsZeroShotClone: !NO_ZERO_SHOT_CLONE_IDS.has(catId),
      supportsRuntimeLora: false,
      supportsMergeLora: false,
      loraPrefix: null,
      recommendedLoraScale: null,
      runnableInArena,
      installed: false,
      notes: cat.description ?? '',
    };
    draft.installed = isModelInstalled(draft, installedAudioCppModels);
    entries.push(draft);
  }

  return entries.sort((a, b) => {
    if (a.category !== b.category) {
      const order: Record<VoiceArenaCategory, number> = { tts: 0, asr: 1, music: 2 };
      return order[a.category] - order[b.category];
    }
    if (a.runnableInArena !== b.runnableInArena) return a.runnableInArena ? -1 : 1;
    if (a.installed !== b.installed) return a.installed ? -1 : 1;
    if (a.supportsRuntimeLora !== b.supportsRuntimeLora) return a.supportsRuntimeLora ? -1 : 1;
    if (a.polishNative !== b.polishNative) return a.polishNative ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
}

export function filterVoiceArenaModels(
  models: readonly VoiceArenaModelEntry[],
  filters: VoiceArenaFilters
): VoiceArenaModelEntry[] {
  const q = filters.search.trim().toLowerCase();
  return models.filter((m) => {
    if (filters.category === 'tts' && m.category !== 'tts') return false;
    if (filters.commercialSafeOnly && !m.commercialSafe) return false;
    if (filters.polishOnly && !m.polishNative) return false;
    if (filters.runtimeLoraOnly && !m.supportsRuntimeLora) return false;
    if (filters.cloneOnly && !m.supportsZeroShotClone) return false;
    if (filters.installedOnly && !m.installed) return false;
    if (q) {
      const hay = `${m.label} ${m.key} ${m.license} ${m.loraPrefix ?? ''} ${m.notes}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function evaluateModeCompatibility(
  model: VoiceArenaModelEntry,
  mode: VoiceArenaMode,
  opts: {
    hasRefAudio: boolean;
    hasLoraPath: boolean;
    language: string;
  }
): ModeCompatibility {
  if (model.category !== 'tts' || !model.runnableInArena) {
    return { status: 'unsupported', reasonKey: 'nonTtsCategory' };
  }
  if (mode === 'upload' || mode === 'profile') {
    if (!model.supportsZeroShotClone) {
      return { status: 'unsupported', reasonKey: 'noZeroShotClone' };
    }
    if (!opts.hasRefAudio && mode === 'upload') {
      return { status: 'warn', reasonKey: 'missingRefAudio' };
    }
  }
  if (mode === 'lora') {
    if (!model.supportsRuntimeLora && model.supportsMergeLora) {
      return { status: 'unsupported', reasonKey: 'mergeOnlyLora' };
    }
    if (!model.supportsRuntimeLora) {
      return { status: 'unsupported', reasonKey: 'noLoraSupport' };
    }
    if (!opts.hasLoraPath) {
      return { status: 'warn', reasonKey: 'missingLoraPath' };
    }
  }
  if (opts.language.toLowerCase().startsWith('pl') && !model.polishNative) {
    return { status: 'warn', reasonKey: 'nonPolishBase' };
  }
  if (!model.installed && model.backend === 'audiocpp') {
    return { status: 'warn', reasonKey: 'notInstalled' };
  }
  return { status: 'ready', reasonKey: 'ok' };
}

export function buildVoiceArenaExportJson(params: {
  mode: VoiceArenaMode;
  language: string;
  promptText: string;
  referenceAudioPath: string;
  loraPath: string;
  loraScale: number;
  seed: number | null;
  verifyWithWhisper: boolean;
  measureSpeakerSimilarity: boolean;
  models: readonly VoiceArenaModelEntry[];
  results: Record<string, VoiceArenaRunResult>;
  blindVotes: readonly VoiceArenaBlindVote[];
}): string {
  const payload = {
    generatedAt: new Date().toISOString(),
    mode: params.mode,
    language: params.language,
    promptText: params.promptText,
    referenceAudioPath: params.referenceAudioPath || null,
    loraPath: params.loraPath || null,
    loraScale: params.mode === 'lora' ? params.loraScale : null,
    seed: params.seed,
    verifyWithWhisper: params.verifyWithWhisper,
    measureSpeakerSimilarity: params.measureSpeakerSimilarity,
    models: params.models.map((m) => {
      const r = params.results[m.key];
      return {
        key: m.key,
        label: m.label,
        backend: m.backend,
        category: m.category,
        license: m.license,
        commercialSafe: m.commercialSafe,
        polishNative: m.polishNative,
        supportsZeroShotClone: m.supportsZeroShotClone,
        supportsRuntimeLora: m.supportsRuntimeLora,
        supportsMergeLora: m.supportsMergeLora,
        loraPrefix: m.loraPrefix,
        vramGb: m.vramGb,
        diskGb: m.diskGb,
        status: r?.status ?? 'not_run',
        wallMs: r?.wallMs ?? null,
        durationSec: r?.durationSec ?? null,
        rtf: r?.rtf ?? null,
        snrDb: r?.snrDb ?? null,
        lufs: r?.lufs ?? null,
        dspQualityScore: r?.acousticScore ?? null,
        asrSimilarity: r?.asrSimilarity ?? null,
        werPct: r?.werPct ?? null,
        speakerSimilarityPct: r?.speakerSimilarityPct ?? null,
        message: r?.message ?? null,
      };
    }),
    blindVotes: params.blindVotes,
  };
  return JSON.stringify(payload, null, 2);
}
