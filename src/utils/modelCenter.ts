import sharedCatalog from '../../catalog.json' with { type: 'json' };
import type {
  ModelCapabilities,
  ModelInventoryRequest,
  ModelQuantOption,
  RuntimeModelCatalogItem,
  RuntimeModelInventoryItem,
  PythonModelDownloadProgress,
} from '../types';

export type ModelCapabilityFilter = 'all' | 'tts' | 'clone' | 'lora' | 'hfBase' | 'asr' | 'align' | 'diarize' | 'installed';

export type ModelLicenseTier = 'commercial-safe' | 'conditional' | 'non-commercial' | 'unknown';

export function resolveModelLicenseTier(
  meta: Pick<RuntimeModelCatalogItem, 'license' | 'modelCapabilities'> | null | undefined
): ModelLicenseTier {
  const safe = meta?.modelCapabilities?.commercialSafe;
  if (safe === true) return 'commercial-safe';
  if (safe === false) return 'non-commercial';
  if (safe === 'conditional') return 'conditional';
  return classifyModelLicense(meta?.license);
}

export function classifyModelLicense(license: string | null | undefined): ModelLicenseTier {
  const norm = (license ?? '').trim().toLowerCase();
  if (!norm) return 'unknown';
  if (
    norm.includes('non-commercial') ||
    norm.includes('noncommercial') ||
    norm.includes('cc-by-nc') ||
    norm.includes('research license') ||
    norm.includes('research only') ||
    norm.includes('cpml') ||
    /\bnc\b/.test(norm)
  ) {
    return 'non-commercial';
  }
  if (
    norm.includes('community') ||
    norm.includes('commercial license') ||
    norm === 'other' ||
    norm.includes('custom') ||
    norm.includes('proprietary') ||
    norm.includes('funasr')
  ) {
    return 'conditional';
  }
  if (
    norm === 'mit' ||
    norm.startsWith('apache-2') ||
    norm.startsWith('bsd') ||
    norm === 'cc-by-4.0' ||
    norm === 'cc0' ||
    norm === 'isc' ||
    norm === 'unlicense'
  ) {
    return 'commercial-safe';
  }
  return 'unknown';
}

export function isCommercialSafeLicense(license: string | null | undefined): boolean {
  return classifyModelLicense(license) === 'commercial-safe';
}

export interface ActiveTtsLicenseInfo {
  license: string;
  tier: ModelLicenseTier;
  modelValue: string;
}

export function resolveActiveTtsLicenseInfo(
  provider: string | null | undefined,
  model: string | null | undefined,
  catalogItems: readonly RuntimeModelCatalogItem[] = buildCatalogFallbackItems()
): ActiveTtsLicenseInfo | null {
  const normProvider = (provider ?? '').trim().toLowerCase();
  const normModel = (model ?? '').trim().toLowerCase();
  if (!normProvider && !normModel) return null;

  const exact = normModel
    ? catalogItems.find(
        (c) =>
          (c.value.toLowerCase() === normModel || c.modelId.toLowerCase() === normModel) &&
          (!normProvider || c.backend.toLowerCase() === normProvider || normProvider === 'audiocpp')
      )
    : undefined;
  const match =
    exact ??
    (normProvider === 'audiocpp' && !normModel
      ? catalogItems.find((c) => c.backend === 'audiocpp' && c.value === 'drama-3')
      : catalogItems.find((c) => c.backend.toLowerCase() === normProvider && c.license));

  if (!match?.license) return null;
  return {
    license: match.license,
    tier: resolveModelLicenseTier(match),
    modelValue: match.value,
  };
}

export type HardwareTier = 'gpu-high' | 'gpu-mid' | 'gpu-low' | 'cpu';

export type ModelRuntimeRequirement = 'transcribe_cpp' | 'audiocpp';

export interface ModelBackendMeta {
  backend: string;
  displayName: string;
  runtime: string;
  runtimeKind: ModelRuntimeRequirement;
  capabilities: string[];
}

export interface ModelInventoryGroup {
  groupKey: string;
  backend: string;
  displayName: string;
  titleKey?: string;
  runtime: string;
  runtimeKind: ModelRuntimeRequirement;
  package: string;
  capabilities: string[];
  runtimeAvailable: boolean;
  primaryItems: RuntimeModelInventoryItem[];
  secondaryItems: RuntimeModelInventoryItem[];
  allItems: RuntimeModelInventoryItem[];
  installedCount: number;
  hfCacheCount: number;
  loadedCount: number;
}

interface AudiocppSubgroupSpec {
  groupKey: string;
  displayName: string;
  titleKey: string;
  capabilities: string[];
  searchKeywords: string;
}

const AUDIOCPP_SUBGROUP_BY_CATALOG_GROUP: Record<string, AudiocppSubgroupSpec> = {
  'audio.cpp models': {
    groupKey: 'audiocpp::tts',
    displayName: 'audio.cpp — TTS & Voice',
    titleKey: 'modelCenter.audiocppGroups.tts',
    capabilities: ['synthesize'],
    searchKeywords: 'tts voice clone narration speech synthesis',
  },
  'audio.cpp audio generation': {
    groupKey: 'audiocpp::audio-gen',
    displayName: 'audio.cpp — SFX & Music',
    titleKey: 'modelCenter.audiocppGroups.audioGen',
    capabilities: ['audio_gen'],
    searchKeywords: 'sfx music audio generation ambience bgm sound effects',
  },
  'audio.cpp enhancement': {
    groupKey: 'audiocpp::enhancement',
    displayName: 'audio.cpp — Enhancement',
    titleKey: 'modelCenter.audiocppGroups.enhancement',
    capabilities: ['enhance'],
    searchKeywords: 'enhancement denoising restore super-resolution bandwidth',
  },
  'audio.cpp separation': {
    groupKey: 'audiocpp::separation',
    displayName: 'audio.cpp — Separation',
    titleKey: 'modelCenter.audiocppGroups.separation',
    capabilities: ['separate'],
    searchKeywords: 'separation stems vocal accompaniment dnr speaker',
  },
  'audio.cpp analysis': {
    groupKey: 'audiocpp::analysis',
    displayName: 'audio.cpp — Analysis',
    titleKey: 'modelCenter.audiocppGroups.analysis',
    capabilities: ['analyze'],
    searchKeywords: 'analysis embeddings speaker similarity verification',
  },
};

function resolveAudiocppSubgroup(catalogGroup?: string | null): AudiocppSubgroupSpec {
  const normalized = (catalogGroup ?? '').trim().toLowerCase();
  return (
    AUDIOCPP_SUBGROUP_BY_CATALOG_GROUP[normalized] ??
    AUDIOCPP_SUBGROUP_BY_CATALOG_GROUP['audio.cpp models']
  );
}

export function getEffectiveModelCapabilities(
  item: Pick<RuntimeModelInventoryItem, 'backend' | 'capabilities'>,
  catalogMeta?: Pick<RuntimeModelCatalogItem, 'group'> | null
): string[] {
  if (item.backend === 'audiocpp') {
    return resolveAudiocppSubgroup(catalogMeta?.group).capabilities;
  }
  return item.capabilities;
}

const TRANSCRIBE_CPP_BACKENDS = new Set([
  'whisper',
  'parakeet',
  'cohere-transcribe',
  'canary',
  'nemotron-asr',
  'voxtral',
  'sensevoice',
  'gigaam',
  'granite-speech',
  'moonshine',
  'funasr-nano',
  'medasr',
  'diarize',
  'turn-detection',
]);

const QUANT_DISPLAY_ORDER = ['Q4_K_M', 'Q5_K_M', 'Q6_K', 'Q8_0', 'F16', 'BF16', 'F32'];

function quantDisplayRank(quant: string): number {
  const idx = QUANT_DISPLAY_ORDER.indexOf(quant.trim().toUpperCase());
  return idx === -1 ? 99 : idx;
}

function parseCatalogQuants(raw: unknown): ModelQuantOption[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const out: ModelQuantOption[] = [];
  for (const [quant, info] of Object.entries(raw as Record<string, unknown>)) {
    if (!info || typeof info !== 'object') continue;
    const obj = info as Record<string, unknown>;
    const filename = typeof obj.filename === 'string' ? obj.filename.trim() : '';
    const sizeBytes = typeof obj.sizeBytes === 'number' && Number.isFinite(obj.sizeBytes) ? obj.sizeBytes : 0;
    if (!filename || sizeBytes <= 0) continue;
    out.push({
      quant,
      filename,
      sizeBytes,
      sha256: typeof obj.sha256 === 'string' && obj.sha256.trim() ? obj.sha256.trim() : null,
    });
  }
  return out.sort(
    (a, b) => quantDisplayRank(a.quant) - quantDisplayRank(b.quant) || a.quant.localeCompare(b.quant)
  );
}

export function detectHardwareTier(params: {
  hasSelectableGpu: boolean;
  vramGb?: number | null;
  forcedCpu?: boolean;
}): HardwareTier {
  if (params.forcedCpu || !params.hasSelectableGpu) return 'cpu';
  if (typeof params.vramGb === 'number' && Number.isFinite(params.vramGb) && params.vramGb > 0) {
    if (params.vramGb >= 7.5) return 'gpu-high';
    if (params.vramGb >= 3.5) return 'gpu-mid';
    return 'gpu-low';
  }
  return 'gpu-low';
}

export function estimateVramGbFromSize(
  sizeBytes: number | null | undefined,
  fallback?: number | null
): number | null {
  if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return fallback ?? null;
  }
  const gb = sizeBytes / 1024 ** 3;
  if (gb <= 0.15) return 0.4;
  if (gb <= 0.4) return 0.8;
  return Math.round(Math.max(0.8, gb * 1.45 + 0.4) * 10) / 10;
}

export interface QuantRecommendationOptions {
  vramGb?: number | null;
  preferFullPrecision?: boolean;
}

export function recommendQuantForHardware(
  quants: readonly ModelQuantOption[],
  tier: HardwareTier,
  defaultQuant?: string | null,
  options?: QuantRecommendationOptions
): string | null {
  if (quants.length === 0) return defaultQuant ?? null;
  const byName = new Map(quants.map((q) => [q.quant.toUpperCase(), q]));
  const pickFirst = (order: string[]): string | null => {
    for (const q of order) {
      const hit = byName.get(q);
      if (hit) return hit.quant;
    }
    return null;
  };
  const q8Size = byName.get('Q8_0')?.sizeBytes ?? 0;

  if (tier === 'cpu') {
    if (q8Size > 0 && q8Size <= 600 * 1024 * 1024) {
      return pickFirst(['Q8_0', 'Q6_K', 'Q5_K_M', 'Q4_K_M']) ?? defaultQuant ?? quants[0].quant;
    }
    return pickFirst(['Q4_K_M', 'Q5_K_M', 'Q6_K', 'Q8_0']) ?? defaultQuant ?? quants[0].quant;
  }
  if (tier === 'gpu-low') {
    if (q8Size > 0 && q8Size <= 1024 * 1024 * 1024) {
      return pickFirst(['Q8_0', 'Q6_K', 'Q5_K_M', 'Q4_K_M']) ?? defaultQuant ?? quants[0].quant;
    }
    return pickFirst(['Q4_K_M', 'Q5_K_M', 'Q6_K', 'Q8_0']) ?? defaultQuant ?? quants[0].quant;
  }
  if (tier === 'gpu-mid') {
    if (q8Size > 0 && q8Size <= 2.4 * 1024 ** 3) {
      return pickFirst(['Q8_0', 'Q6_K', 'Q5_K_M', 'Q4_K_M']) ?? defaultQuant ?? quants[0].quant;
    }
    return pickFirst(['Q6_K', 'Q5_K_M', 'Q4_K_M', 'Q8_0']) ?? defaultQuant ?? quants[0].quant;
  }
  if (
    options?.preferFullPrecision &&
    typeof options.vramGb === 'number' &&
    Number.isFinite(options.vramGb) &&
    options.vramGb > 0
  ) {
    const budgetGb = options.vramGb * 0.65;
    for (const qName of ['BF16', 'F16']) {
      const candidate = byName.get(qName);
      if (!candidate) continue;
      const neededGb = estimateVramGbFromSize(candidate.sizeBytes);
      if (neededGb !== null && neededGb <= budgetGb) {
        return candidate.quant;
      }
    }
  }
  return pickFirst(['Q8_0', 'Q6_K', 'F16', 'BF16', 'Q5_K_M', 'Q4_K_M']) ?? defaultQuant ?? quants[0].quant;
}

export function getBackendRuntimeRequirement(backend: string): ModelRuntimeRequirement {
  const normalized = backend.trim().toLowerCase();
  const backendsMap = (sharedCatalog as { backends?: Record<string, { runtime?: string }> }).backends ?? {};
  if (backendsMap[normalized]?.runtime === 'transcribe_cpp' || TRANSCRIBE_CPP_BACKENDS.has(normalized)) {
    return 'transcribe_cpp';
  }
  return 'audiocpp';
}

export function formatModelBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 'B';
  for (const next of units) {
    value /= 1024;
    unit = next;
    if (value < 1024 || next === units[units.length - 1]) break;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${unit}`;
}

export function formatDownloadEta(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const rounded = Math.ceil(seconds);
  if (rounded < 60) return `${rounded}s`;
  const minutes = Math.floor(rounded / 60);
  const rem = rounded % 60;
  if (minutes < 60) return `${minutes}m ${String(rem).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

export function computeDownloadFraction(progress: Pick<PythonModelDownloadProgress, 'progress' | 'downloadedBytes' | 'totalBytes'>): number | null {
  if (typeof progress.progress === 'number' && Number.isFinite(progress.progress)) {
    return Math.max(0, Math.min(1, progress.progress));
  }
  if (
    typeof progress.totalBytes === 'number' &&
    progress.totalBytes > 0 &&
    Number.isFinite(progress.downloadedBytes)
  ) {
    return Math.max(0, Math.min(1, progress.downloadedBytes / progress.totalBytes));
  }
  return null;
}

export function buildCatalogFallbackItems(): RuntimeModelCatalogItem[] {
  const modelsMap = (sharedCatalog as { models?: Record<string, Array<Record<string, unknown>>> }).models ?? {};
  const backendsMap = (sharedCatalog as { backends?: Record<string, Record<string, unknown>> }).backends ?? {};
  const result: RuntimeModelCatalogItem[] = [];

  for (const [backend, entries] of Object.entries(modelsMap)) {
    const meta = backendsMap[backend] ?? {};
    const capabilities = Array.isArray(meta.capabilities)
      ? meta.capabilities.map((c) => String(c))
      : [];
    const pkg = String(meta.package ?? meta.runtime ?? backend);

    for (const entry of entries) {
      result.push({
        backend,
        value: String(entry.value ?? ''),
        modelId: String(entry.modelId ?? entry.value ?? ''),
        label: String(entry.label ?? entry.value ?? ''),
        group: String(entry.group ?? backend),
        description: String(entry.description ?? ''),
        recommended: Boolean(entry.recommended),
        license: entry.license ? String(entry.license) : null,
        package: pkg,
        capabilities,
        runtimeAvailable: false,
        cuda: false,
        estimatedSizeBytes: typeof entry.estimatedSizeBytes === 'number' ? entry.estimatedSizeBytes : null,
        estimatedVramGb: typeof entry.estimatedVramGb === 'number' ? entry.estimatedVramGb : null,
        cudaRecommended: Boolean(entry.cudaRecommended),
        parameters: typeof entry.parameters === 'string' ? entry.parameters : null,
        languages: Array.isArray(entry.languages) ? entry.languages.map((l) => String(l)) : [],
        streaming: Boolean(entry.streaming),
        perfAccel: typeof entry.perfAccel === 'number' ? entry.perfAccel : null,
        perfCpu: typeof entry.perfCpu === 'number' ? entry.perfCpu : null,
        accuracy:
          entry.accuracy && typeof entry.accuracy === 'object'
            ? (entry.accuracy as Record<string, number>)
            : undefined,
        defaultQuant: typeof entry.defaultQuant === 'string' ? entry.defaultQuant : null,
        quants: parseCatalogQuants(entry.quants),
        modelCapabilities:
          entry.modelCapabilities && typeof entry.modelCapabilities === 'object' && !Array.isArray(entry.modelCapabilities)
            ? (entry.modelCapabilities as ModelCapabilities)
            : null,
      });
    }
  }
  return result;
}

export function buildDefaultInventoryRequests(
  catalogItems: readonly RuntimeModelCatalogItem[] = buildCatalogFallbackItems()
): ModelInventoryRequest[] {
  const seen = new Set<string>();
  const requests: ModelInventoryRequest[] = [];
  for (const item of catalogItems) {
    const key = `${item.backend}::${item.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    requests.push({
      backend: item.backend,
      displayName: item.label || item.modelId,
      modelPath: item.value,
    });
  }
  return requests;
}

export function filterInventoryItems(
  items: readonly RuntimeModelInventoryItem[],
  filter: ModelCapabilityFilter,
  query: string,
  options?: {
    commercialOnly?: boolean;
    catalogByRef?: ReadonlyMap<string, RuntimeModelCatalogItem>;
  }
): RuntimeModelInventoryItem[] {
  const q = query.trim().toLowerCase();
  const commercialOnly = Boolean(options?.commercialOnly);
  const catalogByRef = options?.catalogByRef;
  return items.filter((item) => {
    const meta = catalogByRef?.get(`${item.backend}::${item.configuredReference}`);
    const caps = meta?.modelCapabilities;
    const effectiveCaps = getEffectiveModelCapabilities(item, meta);
    if (filter === 'tts' && !effectiveCaps.includes('synthesize')) return false;
    if (filter === 'clone' && !caps?.voiceCloning) return false;
    if (
      filter === 'lora' &&
      caps?.loraRuntime !== 'session' &&
      caps?.loraRuntime !== 'per_request' &&
      caps?.loraTraining !== 'supported'
    ) {
      return false;
    }
    if (
      filter === 'hfBase' &&
      caps?.loraTraining !== 'supported' &&
      caps?.loraTraining !== 'external_only' &&
      typeof caps?.hfEstimatedSizeBytes !== 'number'
    ) {
      return false;
    }
    if (filter === 'asr' && !effectiveCaps.includes('transcribe')) return false;
    if (filter === 'align' && !effectiveCaps.includes('align')) return false;
    if (
      filter === 'diarize' &&
      !effectiveCaps.includes('diarize') &&
      !effectiveCaps.includes('turn')
    ) {
      return false;
    }
    if (filter === 'installed' && !item.downloaded && !item.loaded && !item.hfCacheDownloaded) return false;
    if (commercialOnly && catalogByRef) {
      if (resolveModelLicenseTier(meta) !== 'commercial-safe') return false;
    }
    if (!q) return true;
    const backendMeta = getModelBackendMeta(item.backend);
    const audiocppSubgroup =
      item.backend === 'audiocpp' ? resolveAudiocppSubgroup(meta?.group) : null;
    const backendDisplayName = (audiocppSubgroup?.displayName ?? backendMeta.displayName).toLowerCase();
    const subgroupKeywords = audiocppSubgroup ? ` ${audiocppSubgroup.searchKeywords}` : '';
    const runtimeKeywords =
      backendMeta.runtimeKind === 'audiocpp'
        ? `audio.cpp audiocpp gguf native${subgroupKeywords}`
        : 'transcribe.cpp transcribe whisper gguf native';
    return (
      item.displayName.toLowerCase().includes(q) ||
      item.backend.toLowerCase().includes(q) ||
      backendDisplayName.includes(q) ||
      item.configuredReference.toLowerCase().includes(q) ||
      item.package.toLowerCase().includes(q) ||
      runtimeKeywords.includes(q)
    );
  });
}

export function summarizeModelInventory(items: readonly RuntimeModelInventoryItem[]) {
  let installedCount = 0;
  let loadedCount = 0;
  let totalDiskBytes = 0;
  let estimatedVramGb = 0;
  for (const item of items) {
    if (item.downloaded) installedCount += 1;
    if (item.loaded) {
      loadedCount += 1;
      if (typeof item.estimatedVramGb === 'number') {
        estimatedVramGb += item.estimatedVramGb;
      }
    }
    if (typeof item.sizeBytes === 'number') {
      totalDiskBytes += item.sizeBytes;
    }
  }
  return {
    totalCount: items.length,
    installedCount,
    loadedCount,
    totalDiskBytes,
    estimatedVramGb,
  };
}

export function getModelBackendMeta(backend: string): ModelBackendMeta {
  const backendsMap = (sharedCatalog as { backends?: Record<string, Record<string, unknown>> }).backends ?? {};
  const meta = backendsMap[backend] ?? {};
  return {
    backend,
    displayName: typeof meta.displayName === 'string' && meta.displayName.trim() ? meta.displayName : backend,
    runtime: typeof meta.runtime === 'string' && meta.runtime.trim() ? meta.runtime : 'audiocpp',
    runtimeKind: getBackendRuntimeRequirement(backend),
    capabilities: Array.isArray(meta.capabilities) ? meta.capabilities.map((c) => String(c)) : [],
  };
}

export interface ParsedModelRowTitle {
  name: string;
  tagline: string | null;
}

const TRAILING_QUANT_GGUF_RE = /\s*\((?:Q\d(?:_[A-Z0-9]+)*|F16|BF16|F32)\s+GGUF\)\s*$/i;

function normalizeModelLabelRaw(displayName: string): string {
  return displayName
    .replace(/\s+—\s+download from Hugging Face$/i, '')
    .replace(/\s+—\s+local project model$/i, ' (local)')
    .replace(TRAILING_QUANT_GGUF_RE, '')
    .trim();
}

export function formatModelRowTitle(displayName: string): string {
  return normalizeModelLabelRaw(displayName);
}

export function parseModelRowTitle(displayName: string): ParsedModelRowTitle {
  const cleaned = normalizeModelLabelRaw(displayName);
  const sepIdx = cleaned.indexOf(' — ');
  if (sepIdx === -1) {
    return { name: cleaned, tagline: null };
  }
  const name = cleaned.slice(0, sepIdx).trim();
  const rawTagline = cleaned.slice(sepIdx + 3).trim();
  if (!rawTagline) {
    return { name, tagline: null };
  }
  const tagline = rawTagline.charAt(0).toUpperCase() + rawTagline.slice(1);
  return { name: name || cleaned, tagline };
}

export function isRedundantCatalogEntry(
  item: RuntimeModelInventoryItem,
  catalogMeta?: RuntimeModelCatalogItem
): boolean {
  if (item.loaded) return false;
  const ref = item.configuredReference;
  // Compatibility aliases share weights with canonical checkpoints (large -> large-v3, turbo -> large-v3-turbo)
  if (item.backend === 'whisper' && (ref === 'large' || ref === 'turbo')) {
    return true;
  }
  if (item.downloaded) return false;
  if (
    catalogMeta?.group === 'Local project models' ||
    ref.startsWith('models\\') ||
    ref.startsWith('models/')
  ) {
    return true;
  }
  return false;
}

export function isSecondaryModelVariant(
  item: RuntimeModelInventoryItem,
  catalogMeta?: RuntimeModelCatalogItem,
  preferredLanguages?: readonly string[]
): boolean {
  if (item.downloaded || item.loaded) return false;
  if (item.backend === 'whisper') {
    if (catalogMeta?.group === 'English and distilled' || item.configuredReference === 'large-v1') {
      return true;
    }
    if (catalogMeta?.group === 'Specialized Whisper') {
      const normalizedPrefs = (preferredLanguages ?? []).map((l) =>
        l.trim().toLowerCase().split(/[-_]/)[0]
      );
      const wantsZh = normalizedPrefs.some((l) => l === 'zh' || l === 'yue' || l === 'cmn');
      if (!wantsZh) return true;
    }
  }
  if (item.backend === 'crisperwhisper') {
    return catalogMeta?.group === 'Pro models' || item.configuredReference.endsWith('_pro');
  }
  if (item.backend === 'moonshine') {
    return catalogMeta?.group === 'Multilingual & Tiny';
  }
  if (catalogMeta?.group === 'Extra variants') {
    return true;
  }
  return false;
}

export type ModelSortKey = 'default' | 'quality' | 'speed' | 'size';
export type ModelSortDir = 'asc' | 'desc';

export interface SortInventoryContext {
  catalogByRef: ReadonlyMap<string, RuntimeModelCatalogItem>;
  preferredLanguages: readonly string[];
  hardwareTier: HardwareTier;
  selectedQuants: Readonly<Record<string, string>>;
  quantOptions?: QuantRecommendationOptions;
}

export function getDisplayMetricsForItem(
  item: RuntimeModelInventoryItem,
  catalogMeta: RuntimeModelCatalogItem | undefined,
  hardwareTier: HardwareTier,
  selectedQuant?: string,
  quantOptions?: QuantRecommendationOptions
): {
  rowQuants: ModelQuantOption[];
  recQuant: string | null;
  chosenQuant: string;
  chosenQuantObj: ModelQuantOption | undefined;
  displayDiskBytes: number | null;
  displayVramGb: number | null;
  displaySpeed: number | null;
} {
  const rowQuants = item.availableQuants?.length
    ? item.availableQuants
    : (catalogMeta?.quants ?? []);
  const recQuant = recommendQuantForHardware(
    rowQuants,
    hardwareTier,
    catalogMeta?.defaultQuant,
    quantOptions
  );
  const chosenQuant = selectedQuant || item.installedQuant || recQuant || '';
  const chosenQuantObj = rowQuants.find(
    (q) => q.quant.toUpperCase() === chosenQuant.toUpperCase()
  );
  const displayDiskBytes = item.downloaded
    ? (item.sizeBytes ?? item.estimatedSizeBytes ?? null)
    : (chosenQuantObj?.sizeBytes ?? item.sizeBytes ?? item.estimatedSizeBytes ?? null);
  const displayVramGb = item.downloaded
    ? (item.estimatedVramGb ?? null)
    : estimateVramGbFromSize(chosenQuantObj?.sizeBytes, item.estimatedVramGb);
  const displaySpeed =
    hardwareTier === 'cpu'
      ? (catalogMeta?.perfCpu ?? catalogMeta?.perfAccel ?? null)
      : (catalogMeta?.perfAccel ?? null);
  return {
    rowQuants,
    recQuant,
    chosenQuant,
    chosenQuantObj,
    displayDiskBytes,
    displayVramGb,
    displaySpeed,
  };
}

export function sortInventoryItems(
  items: readonly RuntimeModelInventoryItem[],
  sortKey: ModelSortKey,
  sortDir: ModelSortDir,
  ctx: SortInventoryContext
): RuntimeModelInventoryItem[] {
  if (sortKey === 'default') return [...items];
  const factor = sortDir === 'asc' ? 1 : -1;
  const getVal = (item: RuntimeModelInventoryItem): number | null => {
    const key = `${item.backend}::${item.configuredReference}`;
    const meta = ctx.catalogByRef.get(key);
    if (sortKey === 'quality') {
      const grade = computeModelGrade(meta, ctx.preferredLanguages);
      return grade ? grade.error : null;
    }
    const metrics = getDisplayMetricsForItem(
      item,
      meta,
      ctx.hardwareTier,
      ctx.selectedQuants[key],
      ctx.quantOptions
    );
    if (sortKey === 'speed') return metrics.displaySpeed;
    return metrics.displayDiskBytes;
  };
  return [...items].sort((a, b) => {
    const valA = getVal(a);
    const valB = getVal(b);
    if (valA === null && valB === null) return 0;
    if (valA === null) return 1;
    if (valB === null) return -1;
    return (valA - valB) * factor;
  });
}

const BACKEND_DISPLAY_ORDER = [
  'qwen3-asr',
  'whisper',
  'parakeet',
  'cohere-transcribe',
  'canary',
  'nemotron-asr',
  'voxtral',
  'moonshine',
  'funasr-nano',
  'sensevoice',
  'gigaam',
  'granite-speech',
  'medasr',
  'crisperwhisper',
  'moss-transcribe-diarize',
  'diarize',
  'turn-detection',
  'qwen3-forced-aligner',
  'dots-tts',
  'fish-speech',
  'voxcpm',
  'audiocpp::tts',
  'audiocpp::audio-gen',
  'audiocpp::enhancement',
  'audiocpp::separation',
  'audiocpp::analysis',
  'audiocpp',
];

export const MODEL_GRADE_CEILINGS = { A: 4, B: 7, C: 12, D: 20 } as const;

export type ModelGradeLetter = 'A' | 'B' | 'C' | 'D' | 'F';
export type ModelPickRole = 'recommended' | 'fastest' | 'accurate';

export function gradeForError(errorPct: number): { letter: ModelGradeLetter; error: number } {
  if (errorPct <= MODEL_GRADE_CEILINGS.A) return { letter: 'A', error: errorPct };
  if (errorPct <= MODEL_GRADE_CEILINGS.B) return { letter: 'B', error: errorPct };
  if (errorPct <= MODEL_GRADE_CEILINGS.C) return { letter: 'C', error: errorPct };
  if (errorPct <= MODEL_GRADE_CEILINGS.D) return { letter: 'D', error: errorPct };
  return { letter: 'F', error: errorPct };
}

export function computeModelGrade(
  meta: Pick<RuntimeModelCatalogItem, 'accuracy' | 'languages'> | undefined,
  preferredLanguages: readonly string[]
): { letter: ModelGradeLetter; error: number } | null {
  if (!meta?.accuracy) return null;
  const normalizedPrefs = preferredLanguages
    .map((l) => l.trim().toLowerCase().split(/[-_]/)[0])
    .filter((l) => l && l !== 'auto');
  const keys = normalizedPrefs.length > 0 ? normalizedPrefs : ['en', 'pl'];

  const matchedErrors: number[] = [];
  for (const lang of keys) {
    const val = meta.accuracy[lang];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      matchedErrors.push(val);
    }
  }
  if (matchedErrors.length === 0) {
    const fallbackEn = meta.accuracy.en;
    if (typeof fallbackEn === 'number' && Number.isFinite(fallbackEn)) {
      return gradeForError(fallbackEn);
    }
    return null;
  }
  const product = matchedErrors.reduce((acc, v) => acc * Math.max(v, 0.01), 1);
  const geoMean = Math.pow(product, 1 / matchedErrors.length);
  return gradeForError(Math.round(geoMean * 100) / 100);
}

export function computeModelSpeedLevel(perfAccel: number | null | undefined): 1 | 2 | 3 | 4 | null {
  if (typeof perfAccel !== 'number' || !Number.isFinite(perfAccel) || perfAccel <= 0) {
    return null;
  }
  if (perfAccel >= 15) return 4;
  if (perfAccel >= 5) return 3;
  if (perfAccel >= 1.5) return 2;
  return 1;
}

export function computeCatalogPicks(
  catalogItems: readonly RuntimeModelCatalogItem[],
  preferredLanguages: readonly string[],
  hardwareTier?: HardwareTier
): Map<string, ModelPickRole> {
  const picks = new Map<string, ModelPickRole>();
  const normalizedPrefs = preferredLanguages
    .map((l) => l.trim().toLowerCase().split(/[-_]/)[0])
    .filter((l) => l && l !== 'auto');
  const targetLangs = normalizedPrefs.length > 0 ? normalizedPrefs : ['en', 'pl'];

  const maxVramGb =
    hardwareTier === 'cpu'
      ? 2.5
      : hardwareTier === 'gpu-low'
        ? 4.5
        : hardwareTier === 'gpu-mid'
          ? 8.5
          : null;

  const allCandidates = catalogItems
    .filter((m) => m.capabilities.includes('transcribe') && m.accuracy)
    .map((m) => {
      const coversAll = targetLangs.every(
        (lang) => typeof m.accuracy?.[lang] === 'number' && Number.isFinite(m.accuracy[lang])
      );
      if (!coversAll) return null;
      const grade = computeModelGrade(m, targetLangs);
      if (!grade) return null;
      const speed = hardwareTier === 'cpu' ? (m.perfCpu ?? m.perfAccel ?? 0) : (m.perfAccel ?? 0);
      return {
        key: `${m.backend}::${m.value}`,
        error: grade.error,
        speed,
        vramGb: m.estimatedVramGb ?? 0,
      };
    })
    .filter((x): x is { key: string; error: number; speed: number; vramGb: number } => x !== null);

  if (allCandidates.length === 0) return picks;

  const budgeted =
    maxVramGb !== null ? allCandidates.filter((c) => c.vramGb <= maxVramGb) : allCandidates;
  const candidates = budgeted.length > 0 ? budgeted : allCandidates;

  const byAccuracy = [...candidates].sort((a, b) => a.error - b.error || b.speed - a.speed);
  picks.set(byAccuracy[0].key, 'accurate');

  const bySpeed = [...candidates]
    .filter((c) => c.error <= MODEL_GRADE_CEILINGS.C && c.speed > 0)
    .sort((a, b) => b.speed - a.speed || a.error - b.error);
  if (bySpeed.length > 0 && !picks.has(bySpeed[0].key)) {
    picks.set(bySpeed[0].key, 'fastest');
  }

  if (hardwareTier) {
    const byBalance = [...candidates]
      .filter((c) => c.error <= MODEL_GRADE_CEILINGS.C && c.speed > 0)
      .sort((a, b) => {
        const scoreA = a.error + 30 / Math.max(a.speed, 0.5);
        const scoreB = b.error + 30 / Math.max(b.speed, 0.5);
        return scoreA - scoreB;
      });
    if (byBalance.length > 0 && !picks.has(byBalance[0].key)) {
      picks.set(byBalance[0].key, 'recommended');
    }
  }
  return picks;
}

export function groupInventoryByBackend(
  items: readonly RuntimeModelInventoryItem[],
  catalogByRef: ReadonlyMap<string, RuntimeModelCatalogItem>,
  options?: {
    includeRedundant?: boolean;
    activeDownloadKeys?: ReadonlySet<string>;
    preferredLanguages?: readonly string[];
  }
): ModelInventoryGroup[] {
  const includeRedundant = options?.includeRedundant ?? false;
  const activeDownloadKeys = options?.activeDownloadKeys;
  const preferredLanguages = options?.preferredLanguages;
  const grouped = new Map<string, ModelInventoryGroup>();

  for (const item of items) {
    const key = `${item.backend}::${item.configuredReference}`;
    const catalogMeta = catalogByRef.get(key);
    const isActiveDownload = activeDownloadKeys?.has(key) ?? false;

    if (!includeRedundant && !isActiveDownload && isRedundantCatalogEntry(item, catalogMeta)) {
      continue;
    }

    const isAudiocpp = item.backend === 'audiocpp';
    const audiocppSubgroup = isAudiocpp ? resolveAudiocppSubgroup(catalogMeta?.group) : null;
    const groupKey = audiocppSubgroup ? audiocppSubgroup.groupKey : item.backend;

    let group = grouped.get(groupKey);
    if (!group) {
      const backendMeta = getModelBackendMeta(item.backend);
      group = {
        groupKey,
        backend: item.backend,
        displayName: audiocppSubgroup ? audiocppSubgroup.displayName : backendMeta.displayName,
        titleKey: audiocppSubgroup?.titleKey,
        runtime: backendMeta.runtime,
        runtimeKind: backendMeta.runtimeKind,
        package: item.package,
        capabilities: audiocppSubgroup
          ? audiocppSubgroup.capabilities
          : item.capabilities.length > 0
            ? item.capabilities
            : backendMeta.capabilities,
        runtimeAvailable: item.runtimeAvailable,
        primaryItems: [],
        secondaryItems: [],
        allItems: [],
        installedCount: 0,
        hfCacheCount: 0,
        loadedCount: 0,
      };
      grouped.set(groupKey, group);
    }

    group.runtimeAvailable = group.runtimeAvailable || item.runtimeAvailable;
    if (item.downloaded) group.installedCount += 1;
    else if (item.hfCacheDownloaded) group.hfCacheCount += 1;
    if (item.loaded) group.loadedCount += 1;
    group.allItems.push(item);

    if (!isActiveDownload && isSecondaryModelVariant(item, catalogMeta, preferredLanguages)) {
      group.secondaryItems.push(item);
    } else {
      group.primaryItems.push(item);
    }
  }

  return Array.from(grouped.values()).sort((a, b) => {
    const idxA = BACKEND_DISPLAY_ORDER.indexOf(a.groupKey);
    const idxB = BACKEND_DISPLAY_ORDER.indexOf(b.groupKey);
    const rankA = idxA === -1 ? Number.MAX_SAFE_INTEGER : idxA;
    const rankB = idxB === -1 ? Number.MAX_SAFE_INTEGER : idxB;
    if (rankA !== rankB) return rankA - rankB;
    return a.displayName.localeCompare(b.displayName);
  });
}
