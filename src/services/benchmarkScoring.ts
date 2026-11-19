import type { Rect } from '../types/index.ts';
import {
  assessTranslationPenalties,
  computePlaceholderPreservation,
  detectStubOrEchoTranslation,
  matchesTermBoundary,
  detectPolarityMismatch,
} from './benchmarkMetrics.ts';
import type {
  TranslationBenchmarkSample,
  TranslationSampleEvaluation,
} from './benchmarkEngine.ts';

// ---------------------------------------------------------------------------
// Pure Mathematical Metrics (CER, WER, IoU, chrF++, Ghosting & Layout Fit)
// ---------------------------------------------------------------------------

export function levenshteinDistance<T>(a: readonly T[], b: readonly T[]): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Int32Array(n + 1);
  let curr = new Int32Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

export function computeCer(recognized: string, reference: string): number {
  const normRec = recognized.trim().replace(/\s+/g, ' ');
  const normRef = reference.trim().replace(/\s+/g, ' ');
  if (normRef.length === 0) return normRec.length === 0 ? 0 : 100;
  const recChars = Array.from(normRec);
  const refChars = Array.from(normRef);
  const dist = levenshteinDistance(recChars, refChars);
  return Math.min(100, Number(((dist / refChars.length) * 100).toFixed(2)));
}

export function computeWer(recognized: string, reference: string): number {
  const recWords = recognized.trim().split(/\s+/).filter(Boolean);
  const refWords = reference.trim().split(/\s+/).filter(Boolean);
  if (refWords.length === 0) return recWords.length === 0 ? 0 : 100;
  const dist = levenshteinDistance(recWords, refWords);
  return Math.min(100, Number(((dist / refWords.length) * 100).toFixed(2)));
}

export function computeBoundingBoxIoU(a: Rect, b: Rect): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);

  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;

  const areaA = Math.max(0, a.w) * Math.max(0, a.h);
  const areaB = Math.max(0, b.w) * Math.max(0, b.h);
  const unionArea = areaA + areaB - interArea;

  if (unionArea <= 0) return 0;
  return Number(((interArea / unionArea) * 100).toFixed(2));
}

export function computeRectOverflowPct(inner: Rect, outer: Rect): number {
  const innerArea = Math.max(0, inner.w) * Math.max(0, inner.h);
  if (innerArea <= 0) return 0;

  const x1 = Math.max(inner.x, outer.x);
  const y1 = Math.max(inner.y, outer.y);
  const x2 = Math.min(inner.x + inner.w, outer.x + outer.w);
  const y2 = Math.min(inner.y + inner.h, outer.y + outer.h);

  const insideArea = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const overflowArea = Math.max(0, innerArea - insideArea);
  return Number(((overflowArea / innerArea) * 100).toFixed(2));
}

export function computeChrfScore(hypothesis: string, reference: string): number {
  const hyp = hypothesis.trim().toLowerCase().replace(/\s+/g, ' ');
  const ref = reference.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!ref && !hyp) return 100;
  if (!ref || !hyp) return 0;
  if (hyp === ref) return 100;

  const maxN = 4;
  let totalF = 0;
  let validOrders = 0;
  const betaSq = 4;

  for (let n = 1; n <= maxN; n++) {
    if (hyp.length < n || ref.length < n) continue;
    validOrders++;

    const hypCounts = new Map<string, number>();
    for (let i = 0; i <= hyp.length - n; i++) {
      const gram = hyp.slice(i, i + n);
      hypCounts.set(gram, (hypCounts.get(gram) ?? 0) + 1);
    }

    const refCounts = new Map<string, number>();
    for (let i = 0; i <= ref.length - n; i++) {
      const gram = ref.slice(i, i + n);
      refCounts.set(gram, (refCounts.get(gram) ?? 0) + 1);
    }

    let matches = 0;
    let totalHyp = 0;
    let totalRef = 0;

    for (const [gram, count] of hypCounts.entries()) {
      totalHyp += count;
      const rCount = refCounts.get(gram) ?? 0;
      matches += Math.min(count, rCount);
    }
    for (const count of refCounts.values()) {
      totalRef += count;
    }

    const precision = totalHyp > 0 ? matches / totalHyp : 0;
    const recall = totalRef > 0 ? matches / totalRef : 0;

    if (precision + recall > 0) {
      const f = ((1 + betaSq) * precision * recall) / (betaSq * precision + recall);
      totalF += f;
    }
  }

  if (validOrders === 0) return 0;
  return Number(((totalF / validOrders) * 100).toFixed(1));
}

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
