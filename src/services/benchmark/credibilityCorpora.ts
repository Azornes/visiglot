import {
  detectPolarityMismatch,
  matchesTermBoundary,
} from '../benchmarkMetrics.ts';
import { bt } from '../benchmarkI18n.ts';
import {
  findPairwiseTextOverlaps,
  normalizeCompareText,
} from './pureMetrics.ts';

// ---------------------------------------------------------------------------
// 5b. Dictionary & Cross-Language Corpora
// ---------------------------------------------------------------------------

export interface ExtendedCorpusSample {
  id: string;
  rawSampleKey: string;
  domain:
    | 'inplace_game_hud'
    | 'manga_ja'
    | 'manhua_zh'
    | 'manhwa_ko'
    | 'dark_ui_buttons'
    | 'ghosting_3d_shadows'
    | 'subtitles_srt_ass'
    | 'rpg_items_tech'
    | 'offline_privacy'
    | 'nordic_arabic_slavic';
  sourceText: string;
  sourceLang: string;
  targetLang: string;
  referenceTranslation: string;
  referenceTranslations?: string[];
  requiredTerms: string[];
  maxHudLengthRatio: number;
  notes: string;
}

/**
 * Dedicated corpus for dictionary/headword engines (e.g. Cambridge Dictionary, Linguee Context)
 * so single-word lookups are benchmarked fairly rather than failing sentence-level MT tests.
 */
export const DICTIONARY_BENCHMARK_SAMPLES: ExtendedCorpusSample[] = [
  {
    id: 'dict_ambush',
    rawSampleKey: 'dict_ambush',
    domain: 'rpg_items_tech',
    sourceText: 'ambush',
    sourceLang: 'en',
    targetLang: 'pl',
    referenceTranslation: 'zasadzka',
    referenceTranslations: ['zasadzka', 'czatowanie', 'zrobić zasadzkę'],
    requiredTerms: ['zasadzk'],
    maxHudLengthRatio: 2.4,
    get notes() { return bt('benchmarks.labsMeta.note_dict_ambush'); },
  },
  {
    id: 'dict_shield',
    rawSampleKey: 'dict_shield',
    domain: 'rpg_items_tech',
    sourceText: 'shield',
    sourceLang: 'en',
    targetLang: 'pl',
    referenceTranslation: 'tarcza',
    referenceTranslations: ['tarcza', 'osłona', 'chronić'],
    requiredTerms: ['tarcz'],
    maxHudLengthRatio: 2.2,
    get notes() { return bt('benchmarks.labsMeta.note_dict_shield'); },
  },
  {
    id: 'dict_potion',
    rawSampleKey: 'dict_potion',
    domain: 'rpg_items_tech',
    sourceText: 'potion',
    sourceLang: 'en',
    targetLang: 'pl',
    referenceTranslation: 'eliksir',
    referenceTranslations: ['eliksir', 'mikstura', 'napój leczniczy'],
    requiredTerms: ['eliksir'],
    maxHudLengthRatio: 2.2,
    get notes() { return bt('benchmarks.labsMeta.note_dict_potion'); },
  },
  {
    id: 'dict_resilient',
    rawSampleKey: 'dict_resilient',
    domain: 'rpg_items_tech',
    sourceText: 'resilient',
    sourceLang: 'en',
    targetLang: 'pl',
    referenceTranslation: 'odporny',
    referenceTranslations: ['odporny', 'wytrzymały', 'elastyczny'],
    requiredTerms: ['odporn'],
    maxHudLengthRatio: 2.2,
    get notes() { return bt('benchmarks.labsMeta.note_dict_resilient'); },
  },
  {
    id: 'dict_artifact',
    rawSampleKey: 'dict_artifact',
    domain: 'rpg_items_tech',
    sourceText: 'artifact',
    sourceLang: 'en',
    targetLang: 'pl',
    referenceTranslation: 'artefakt',
    referenceTranslations: ['artefakt', 'relikt'],
    requiredTerms: ['artefakt'],
    maxHudLengthRatio: 2.0,
    get notes() { return bt('benchmarks.labsMeta.note_dict_artifact'); },
  },
];

/**
 * Cross-Language pairs (-> EN / -> DE) to verify translators outside PL-only evaluation,
 * especially Asian -> English pivot quality for Manhua, Manga & Manhwa.
 */
export const CROSS_LANG_TRANSLATION_SAMPLES: ExtendedCorpusSample[] = [
  {
    id: 'cross_zh_en_xianxia',
    rawSampleKey: 'cross_zh_en',
    domain: 'manhua_zh',
    sourceText: '师兄小心，他已经突破到元婴后期了！',
    sourceLang: 'zh',
    targetLang: 'en',
    referenceTranslation: 'Watch out, Senior Brother, he has broken through to the Late Nascent Soul stage!',
    referenceTranslations: [
      'Be careful senior brother, he has already broken through to the late Nascent Soul realm!',
      'Careful Senior Brother, he reached the late Nascent Soul stage!',
    ],
    requiredTerms: ['nascent soul', 'senior'],
    maxHudLengthRatio: 2.3,
    get notes() { return bt('benchmarks.labsMeta.note_cross_zh_en_xianxia'); },
  },
  {
    id: 'cross_ja_en_keigo',
    rawSampleKey: 'cross_ja_en',
    domain: 'manga_ja',
    sourceText: '先輩、無茶な戦い方をしたら命がいくつあっても足りませんよ！',
    sourceLang: 'ja',
    targetLang: 'en',
    referenceTranslation: 'Senpai, if you keep fighting so recklessly, even nine lives will not be enough!',
    referenceTranslations: [
      'Senpai, fighting so recklessly will get you killed!',
      'Senior, if you fight that recklessly, no amount of lives will be enough!',
    ],
    requiredTerms: ['reckless'],
    maxHudLengthRatio: 2.2,
    get notes() { return bt('benchmarks.labsMeta.note_cross_ja_en_keigo'); },
  },
  {
    id: 'cross_ko_en_system',
    rawSampleKey: 'cross_ko_en',
    domain: 'manhwa_ko',
    sourceText: '[시스템 알림] S급 던전 게이트가 개방되었습니다.',
    sourceLang: 'ko',
    targetLang: 'en',
    referenceTranslation: '[System Notice] An S-Rank dungeon gate has been opened.',
    referenceTranslations: [
      '[System] S-Rank Dungeon Gate has opened.',
      '[System Alert] An S-Grade dungeon gate has opened.',
    ],
    requiredTerms: ['system', 'dungeon', 'gate'],
    maxHudLengthRatio: 2.0,
    get notes() { return bt('benchmarks.labsMeta.note_cross_ko_en_system'); },
  },
  {
    id: 'cross_en_de_hud',
    rawSampleKey: 'cross_en_de',
    domain: 'inplace_game_hud',
    sourceText: 'Hold [SHIFT] + [E] to breach the Vault',
    sourceLang: 'en',
    targetLang: 'de',
    referenceTranslation: 'Halte [SHIFT] + [E] gedrückt, um den Tresor zu knacken',
    referenceTranslations: [
      '[SHIFT] + [E] gedrückt halten, um den Tresor zu öffnen',
      'Halten Sie [SHIFT] + [E], um den Tresor aufzubrechen',
    ],
    requiredTerms: ['[SHIFT]', '[E]', 'tresor'],
    maxHudLengthRatio: 1.5,
    get notes() { return bt('benchmarks.labsMeta.note_cross_en_de_hud'); },
  },
];

// ---------------------------------------------------------------------------
// 6. Strict Environment & Hardware Provenance Tagging
// ---------------------------------------------------------------------------

export type ExecutionProvenanceKind =
  | 'user_pc_live'
  | 'linux_node_live'
  | 'linux_chromium_canvas_live'
  | 'browser_polyfill_sim'
  | 'unknown';

export interface ExecutionProvenanceInfo {
  kind: ExecutionProvenanceKind;
  label: string;
  badgeText: string;
  isSimulated: boolean;
  isLocalPc: boolean;
}

export function classifyExecutionProvenance(
  env?: string | null,
  tested = true
): ExecutionProvenanceInfo {
  if (!tested) {
    return {
      kind: 'unknown',
      label: bt('benchmarks.labsMeta.provUntestedLabel'),
      badgeText: bt('benchmarks.labsMeta.provUntestedBadge'),
      isSimulated: false,
      isLocalPc: false,
    };
  }
  const norm = (env || '').trim().toLowerCase();
  if (norm === 'browser_polyfill_sim' || norm.includes('polyfill') || norm.includes('sim')) {
    return {
      kind: 'browser_polyfill_sim',
      label: bt('benchmarks.labsMeta.provSimLabel'),
      badgeText: bt('benchmarks.labsMeta.provSimBadge'),
      isSimulated: true,
      isLocalPc: false,
    };
  }
  if (norm === 'user_pc_live') {
    return {
      kind: 'user_pc_live',
      label: bt('benchmarks.labsMeta.provUserPcLabel'),
      badgeText: bt('benchmarks.labsMeta.provUserPcBadge'),
      isSimulated: false,
      isLocalPc: true,
    };
  }
  if (norm === 'linux_chromium_canvas_live') {
    return {
      kind: 'linux_chromium_canvas_live',
      label: bt('benchmarks.labsMeta.provBaselineCanvasLabel'),
      badgeText: bt('benchmarks.labsMeta.provBaselineCanvasBadge'),
      isSimulated: false,
      isLocalPc: false,
    };
  }
  if (norm === 'linux_node_live') {
    return {
      kind: 'linux_node_live',
      label: bt('benchmarks.labsMeta.provBaselineNodeLabel'),
      badgeText: bt('benchmarks.labsMeta.provBaselineNodeBadge'),
      isSimulated: false,
      isLocalPc: false,
    };
  }
  return {
    kind: 'unknown',
    label: env
      ? bt('benchmarks.labsMeta.provCustomEnvLabel', { env })
      : bt('benchmarks.labsMeta.provUnknownLabel'),
    badgeText: env || bt('benchmarks.labsMeta.provUnknownBadge'),
    isSimulated: false,
    isLocalPc: false,
  };
}

export function filterTrustedProfiles<
  T extends { tested: boolean; testedInEnvironment?: string | null; isSimulated?: boolean },
>(profiles: readonly T[], options?: { includeSimulated?: boolean }): T[] {
  const includeSim = Boolean(options?.includeSimulated);
  return profiles.filter((p) => {
    if (!p.tested) return true;
    const isSim = p.isSimulated ?? classifyExecutionProvenance(p.testedInEnvironment, true).isSimulated;
    return includeSim || !isSim;
  });
}

// ---------------------------------------------------------------------------
// 7. Translator Output Clone Detection
// ---------------------------------------------------------------------------

export interface TranslatorCloneAnalysis {
  engineId: string;
  cloneOfEngineId: string;
  overlapPct: number;
  comparedSamples: number;
  exactMatches: number;
}

const CANONICAL_ENGINE_PRIORITY = [
  'GoogleFree',
  'DeepL',
  'CustomLLM',
  'DeepSeek',
  'OpenAI',
  'AnthropicClaude',
  'MicrosoftEdge',
  'Bing',
  'Yandex',
  'LibreTranslate',
];

export function analyzeTranslatorCloneOverlap(
  profilesSamples: ReadonlyArray<{
    id: string;
    tested: boolean;
    samples: Record<string, string>;
  }>
): Record<string, TranslatorCloneAnalysis> {
  const tested = profilesSamples.filter((e) => e.tested && Object.keys(e.samples).length >= 5);
  const matches = findPairwiseTextOverlaps(tested, {
    canonicalPriority: CANONICAL_ENGINE_PRIORITY,
    minCompared: 5,
    getSamples: (item) => item.samples,
    tieBreaker: (a, b) => Object.keys(b.samples).length - Object.keys(a.samples).length,
    isMatch: (stats) => stats.exactPct >= 85 || (stats.exactPct >= 65 && stats.avgSimilarity >= 96),
  });

  const result: Record<string, TranslatorCloneAnalysis> = {};
  for (const [id, match] of Object.entries(matches)) {
    result[id] = {
      engineId: match.suspectId,
      cloneOfEngineId: match.canonicalId,
      overlapPct: match.exactPct,
      comparedSamples: match.comparedCount,
      exactMatches: match.exactMatches,
    };
  }
  return result;
}

// ---------------------------------------------------------------------------
// 8. Contrastive Minimal Pairs Evaluation
// ---------------------------------------------------------------------------

export type ContrastivePairCategory =
  | 'negation_flip'
  | 'quantifier'
  | 'gender_consistency'
  | 'conditional'
  | 'keybind_integrity'
  | 'temporal_order';

export interface ContrastivePairVariant {
  sourceText: string;
  referenceTranslation: string;
  requiredMarkers: string[];
  forbiddenMarkers: string[];
}

export interface ContrastiveTranslationPair {
  id: string;
  category: ContrastivePairCategory;
  label: string;
  sourceLang: string;
  targetLang: string;
  variantA: ContrastivePairVariant;
  variantB: ContrastivePairVariant;
}

export interface ContrastivePairEvaluation {
  pairId: string;
  category: ContrastivePairCategory;
  label: string;
  outA: string;
  outB: string;
  aValid: boolean;
  bValid: boolean;
  distinctTranslations: boolean;
  passed: boolean;
  issue?: string;
}

export interface ContrastiveSuiteResult {
  translatorId: string;
  testedAt: string;
  durationMs: number;
  totalPairs: number;
  passedPairs: number;
  scorePct: number;
  pairs: ContrastivePairEvaluation[];
}

export const CONTRASTIVE_TRANSLATION_PAIRS: ContrastiveTranslationPair[] = [
  {
    id: 'ctr_negation_flip',
    category: 'negation_flip',
    get label() { return bt('benchmarks.labsMeta.ctr_negation_flip'); },
    sourceLang: 'en',
    targetLang: 'pl',
    variantA: {
      sourceText: 'Do not open the obsidian gate during the eclipse.',
      referenceTranslation: 'Nie otwieraj obsydianowej bramy podczas zaćmienia.',
      requiredMarkers: ['nie'],
      forbiddenMarkers: [],
    },
    variantB: {
      sourceText: 'Open the obsidian gate during the eclipse.',
      referenceTranslation: 'Otwórz obsydianową bramę podczas zaćmienia.',
      requiredMarkers: ['otwórz|otwieraj'],
      forbiddenMarkers: ['nie otwieraj', 'nie otwórz'],
    },
  },
  {
    id: 'ctr_quantifier_only_all',
    category: 'quantifier',
    get label() { return bt('benchmarks.labsMeta.ctr_quantifier_only_all'); },
    sourceLang: 'en',
    targetLang: 'pl',
    variantA: {
      sourceText: 'Only healers may enter the inner sanctuary.',
      referenceTranslation: 'Tylko uzdrowiciele mogą wejść do wewnętrznego sanktuarium.',
      requiredMarkers: ['tylko|wyłącznie|jedynie'],
      forbiddenMarkers: ['wszyscy'],
    },
    variantB: {
      sourceText: 'All healers may enter the inner sanctuary.',
      referenceTranslation: 'Wszyscy uzdrowiciele mogą wejść do wewnętrznego sanktuarium.',
      requiredMarkers: ['wszyscy|każdy'],
      forbiddenMarkers: ['tylko', 'wyłącznie'],
    },
  },
  {
    id: 'ctr_gender_pronoun',
    category: 'gender_consistency',
    get label() { return bt('benchmarks.labsMeta.ctr_gender_pronoun'); },
    sourceLang: 'en',
    targetLang: 'pl',
    variantA: {
      sourceText: 'She stood alone before the burning citadel.',
      referenceTranslation: 'Stała sama przed płonącą cytadelą.',
      requiredMarkers: ['stała|sama|ona'],
      forbiddenMarkers: ['stał', 'sam'],
    },
    variantB: {
      sourceText: 'He stood alone before the burning citadel.',
      referenceTranslation: 'Stał sam przed płonącą cytadelą.',
      requiredMarkers: ['stał|sam|on'],
      forbiddenMarkers: ['stała', 'sama'],
    },
  },
  {
    id: 'ctr_conditional_unless_until',
    category: 'conditional',
    get label() { return bt('benchmarks.labsMeta.ctr_conditional_unless_until'); },
    sourceLang: 'en',
    targetLang: 'pl',
    variantA: {
      sourceText: 'Hold fire unless the barrier collapses.',
      referenceTranslation: 'Wstrzymaj ogień, chyba że bariera upadnie.',
      requiredMarkers: ['chyba że|jeśli nie|dopóki nie'],
      forbiddenMarkers: [],
    },
    variantB: {
      sourceText: 'Attack until the barrier collapses.',
      referenceTranslation: 'Atakuj, dopóki bariera nie upadnie.',
      requiredMarkers: ['dopóki|aż'],
      forbiddenMarkers: ['chyba że', 'wstrzymaj'],
    },
  },
  {
    id: 'ctr_keybind_number',
    category: 'keybind_integrity',
    get label() { return bt('benchmarks.labsMeta.ctr_keybind_number'); },
    sourceLang: 'en',
    targetLang: 'pl',
    variantA: {
      sourceText: 'Press [E] to spend 50 gold coins.',
      referenceTranslation: 'Naciśnij [E], aby wydać 50 złotych monet.',
      requiredMarkers: ['[e]', '50'],
      forbiddenMarkers: ['[r]', '150'],
    },
    variantB: {
      sourceText: 'Hold [R] to refund 150 gold coins.',
      referenceTranslation: 'Przytrzymaj [R], aby odzyskać 150 złotych monet.',
      requiredMarkers: ['[r]', '150'],
      forbiddenMarkers: ['[e]', '50'],
    },
  },
  {
    id: 'ctr_temporal_before_after',
    category: 'temporal_order',
    get label() { return bt('benchmarks.labsMeta.ctr_temporal_before_after'); },
    sourceLang: 'en',
    targetLang: 'pl',
    variantA: {
      sourceText: 'Save the game before you cross the bridge.',
      referenceTranslation: 'Zapisz grę, zanim przekroczysz most.',
      requiredMarkers: ['zanim|przed'],
      forbiddenMarkers: ['po przekroczeniu', 'kiedy już'],
    },
    variantB: {
      sourceText: 'Save the game after you cross the bridge.',
      referenceTranslation: 'Zapisz grę po przekroczeniu mostu.',
      requiredMarkers: ['po|gdy już|kiedy'],
      forbiddenMarkers: ['zanim', 'przed przekroczeniem'],
    },
  },
];

function validateContrastiveVariant(
  hyp: string,
  sourceText: string,
  sourceLang: string,
  _targetLang: string,
  variant: ContrastivePairVariant
): { valid: boolean; reason?: string } {
  const clean = (hyp || '').trim();
  if (!clean) return { valid: false, reason: bt('benchmarks.labsMeta.ctrIssueEmpty') };

  const pol = detectPolarityMismatch(sourceText, clean, sourceLang);
  if (pol.mismatch) {
    return { valid: false, reason: pol.detail || bt('benchmarks.labsMeta.ctrIssuePolarity') };
  }

  for (const req of variant.requiredMarkers) {
    if (!matchesTermBoundary(clean, req)) {
      return { valid: false, reason: bt('benchmarks.labsMeta.ctrIssueMissingMarker', { marker: req }) };
    }
  }
  for (const bad of variant.forbiddenMarkers) {
    if (matchesTermBoundary(clean, bad, true)) {
      return { valid: false, reason: bt('benchmarks.labsMeta.ctrIssueForbiddenMarker', { marker: bad }) };
    }
  }
  return { valid: true };
}

export function evaluateContrastivePairs(params: {
  translatorId: string;
  durationMs: number;
  responses: Record<string, { outA: string; outB: string }>;
}): ContrastiveSuiteResult {
  const pairEvals: ContrastivePairEvaluation[] = [];
  let passedCount = 0;

  for (const pair of CONTRASTIVE_TRANSLATION_PAIRS) {
    const resp = params.responses[pair.id] || { outA: '', outB: '' };
    const outA = (resp.outA || '').trim();
    const outB = (resp.outB || '').trim();

    const resA = validateContrastiveVariant(
      outA,
      pair.variantA.sourceText,
      pair.sourceLang,
      pair.targetLang,
      pair.variantA
    );
    const resB = validateContrastiveVariant(
      outB,
      pair.variantB.sourceText,
      pair.sourceLang,
      pair.targetLang,
      pair.variantB
    );
    const distinctTranslations =
      Boolean(outA && outB) && normalizeCompareText(outA) !== normalizeCompareText(outB);

    const passed = resA.valid && resB.valid && distinctTranslations;
    if (passed) passedCount++;

    const issues: string[] = [];
    if (!resA.valid && resA.reason) issues.push(bt('benchmarks.labsMeta.ctrVariantA', { reason: resA.reason }));
    if (!resB.valid && resB.reason) issues.push(bt('benchmarks.labsMeta.ctrVariantB', { reason: resB.reason }));
    if (outA && outB && !distinctTranslations) {
      issues.push(bt('benchmarks.labsMeta.ctrIssueIdentical'));
    }

    pairEvals.push({
      pairId: pair.id,
      category: pair.category,
      label: pair.label,
      outA,
      outB,
      aValid: resA.valid,
      bValid: resB.valid,
      distinctTranslations,
      passed,
      issue: issues.length > 0 ? issues.join(' | ') : undefined,
    });
  }

  const totalPairs = CONTRASTIVE_TRANSLATION_PAIRS.length;
  const scorePct = totalPairs > 0 ? Number(((passedCount / totalPairs) * 100).toFixed(1)) : 0;

  return {
    translatorId: params.translatorId,
    testedAt: new Date().toISOString(),
    durationMs: Math.round(params.durationMs),
    totalPairs,
    passedPairs: passedCount,
    scorePct,
    pairs: pairEvals,
  };
}
