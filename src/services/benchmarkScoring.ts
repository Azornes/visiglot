import {
  assessTranslationPenalties,
  computePlaceholderPreservation,
  detectStubOrEchoTranslation,
  matchesTermBoundary,
  detectPolarityMismatch,
} from './benchmarkMetrics.ts';
import { computeChrfScore } from './benchmark/pureMetrics.ts';
import type {
  TranslationBenchmarkSample,
  TranslationSampleEvaluation,
} from './benchmarkEngine.ts';

export function evaluateTranslationSample(
  hypothesis: string,
  sample: Pick<
    TranslationBenchmarkSample,
    | 'id'
    | 'sourceText'
    | 'referenceTranslation'
    | 'referenceTranslations'
    | 'requiredTerms'
    | 'forbiddenCalques'
    | 'mustPreserveTags'
    | 'maxHudLengthRatio'
  > & { sourceLang?: string; targetLang?: string },
  engineId = 'custom'
): TranslationSampleEvaluation {
  const cleanHyp = hypothesis.trim();
  const stubCheck = detectStubOrEchoTranslation(
    cleanHyp,
    sample.sourceText,
    sample.sourceLang || 'en',
    sample.targetLang || 'pl'
  );
  if (stubCheck.isStubOrEcho) {
    return {
      sampleId: sample.id,
      engineId,
      outputText: cleanHyp,
      chrfScore: 0,
      matchedReference: sample.referenceTranslation,
      termHitRatePct: 0,
      tagPreservationPct: 0,
      placeholderPreservationPct: 0,
      missingPlaceholders: [],
      lengthRatio: 0,
      hudFitScore: 0,
      chattyPenalty: 0,
      untranslatedPenalty: 100,
      cjkLeakPct: 0,
      hasChattyPreamble: false,
      isStubOrEcho: true,
      stubReason: stubCheck.detail || stubCheck.reason || 'Stub lub echo źródła',
      polarityMismatch: false,
      compositeScore: 0,
    };
  }

  const refs = [
    sample.referenceTranslation,
    ...(sample.referenceTranslations ?? []),
  ].filter((r) => Boolean(r && r.trim()));

  let chrfScore = 0;
  let matchedReference = sample.referenceTranslation;
  for (const ref of refs) {
    const score = computeChrfScore(cleanHyp, ref);
    if (score >= chrfScore) {
      chrfScore = score;
      matchedReference = ref;
    }
  }

  const penalties = assessTranslationPenalties(
    cleanHyp,
    sample.sourceText,
    sample.sourceLang || 'en',
    sample.targetLang || 'pl'
  );

  let termHits = 0;
  if (sample.requiredTerms.length === 0) {
    termHits = 1;
  } else {
    for (const term of sample.requiredTerms) {
      if (matchesTermBoundary(cleanHyp, term)) {
        termHits++;
      }
    }
  }
  const termHitRatePct =
    sample.requiredTerms.length > 0
      ? Number(((termHits / sample.requiredTerms.length) * 100).toFixed(1))
      : 100;

  let calquePenalty = 0;
  if (sample.forbiddenCalques) {
    for (const bad of sample.forbiddenCalques) {
      if (bad && matchesTermBoundary(cleanHyp, bad)) {
        calquePenalty += 18;
      }
    }
  }

  const polarityCheck = detectPolarityMismatch(
    sample.sourceText,
    cleanHyp,
    sample.sourceLang || 'en'
  );
  const polarityPenalty = polarityCheck.mismatch ? 24 : 0;

  const tags = sample.mustPreserveTags ?? [];
  let preservedTags = 0;
  if (tags.length === 0) {
    preservedTags = 1;
  } else {
    for (const tag of tags) {
      if (cleanHyp.includes(tag)) preservedTags++;
    }
  }
  const tagPreservationPct =
    tags.length > 0 ? Number(((preservedTags / tags.length) * 100).toFixed(1)) : 100;

  const placeholderRes = computePlaceholderPreservation(sample.sourceText, cleanHyp);
  const placeholderPenalty =
    placeholderRes.totalTokens > 0
      ? Math.min(15, placeholderRes.missingTokens.length * 6)
      : 0;

  const effectiveFormattingPct =
    tags.length > 0 && placeholderRes.totalTokens > 0
      ? Math.round((tagPreservationPct + placeholderRes.preservationPct) / 2)
      : tags.length > 0
        ? tagPreservationPct
        : placeholderRes.totalTokens > 0
          ? placeholderRes.preservationPct
          : 100;

  const srcLen = Math.max(1, sample.sourceText.trim().length);
  const hypLen = Math.max(1, cleanHyp.length);
  const lengthRatio = Number((hypLen / srcLen).toFixed(2));
  const maxAllowed = sample.maxHudLengthRatio || 1.35;

  let hudFitScore = 100;
  if (lengthRatio > maxAllowed) {
    const excess = lengthRatio - maxAllowed;
    hudFitScore = Math.max(20, Math.round(100 - excess * 85));
  }

  const rawComposite =
    chrfScore * 0.42 +
    termHitRatePct * 0.30 +
    hudFitScore * 0.16 +
    effectiveFormattingPct * 0.12 -
    calquePenalty -
    placeholderPenalty -
    polarityPenalty -
    penalties.chattyPenalty -
    penalties.untranslatedPenalty;

  return {
    sampleId: sample.id,
    engineId,
    outputText: cleanHyp,
    chrfScore,
    matchedReference,
    termHitRatePct,
    tagPreservationPct: effectiveFormattingPct,
    placeholderPreservationPct: placeholderRes.preservationPct,
    missingPlaceholders: placeholderRes.missingTokens,
    lengthRatio,
    hudFitScore,
    chattyPenalty: penalties.chattyPenalty,
    untranslatedPenalty: penalties.untranslatedPenalty,
    cjkLeakPct: penalties.cjkLeakPct,
    hasChattyPreamble: penalties.hasChattyPreamble || penalties.hasMarkdownFence,
    isStubOrEcho: false,
    polarityMismatch: polarityCheck.mismatch,
    polarityDetail: polarityCheck.detail,
    compositeScore: Math.max(0, Math.min(100, Number(rawComposite.toFixed(1)))),
  };
}
