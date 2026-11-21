import type { Rect } from '../../types/index.ts';

// ---------------------------------------------------------------------------
// Pure Mathematical Benchmark Metrics (CER, WER, IoU, Overflow, chrF++)
// Zero-dependency leaf module shared across scoring, credibility, and labs.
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
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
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

export function normalizeCompareText(text: string): string {
  return (text || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface PairwiseOverlapStats {
  comparedCount: number;
  exactMatches: number;
  exactPct: number;
  avgSimilarity: number;
}

export interface PairwiseOverlapMatch extends PairwiseOverlapStats {
  suspectId: string;
  canonicalId: string;
}

export function findPairwiseTextOverlaps<T extends { id: string }>(
  candidates: readonly T[],
  options: {
    canonicalPriority: readonly string[];
    minCompared: number;
    getSamples: (item: T) => Readonly<Record<string, string | null | undefined>>;
    isMatch: (stats: PairwiseOverlapStats) => boolean;
    tieBreaker?: (a: T, b: T) => number;
  }
): Record<string, PairwiseOverlapMatch> {
  const priorityScore = (id: string) => {
    const idx = options.canonicalPriority.indexOf(id);
    return idx >= 0 ? idx : 1000;
  };

  const ordered = [...candidates].sort((a, b) => {
    const pa = priorityScore(a.id);
    const pb = priorityScore(b.id);
    if (pa !== pb) return pa - pb;
    if (options.tieBreaker) {
      const tie = options.tieBreaker(a, b);
      if (tie !== 0) return tie;
    }
    return a.id.localeCompare(b.id);
  });

  const sampleMaps = ordered.map((item) => options.getSamples(item));
  const result: Record<string, PairwiseOverlapMatch> = {};

  for (let i = 0; i < ordered.length; i++) {
    for (let j = i + 1; j < ordered.length; j++) {
      const canonical = ordered[i];
      const suspect = ordered[j];
      if (result[suspect.id]) continue;

      const canonicalSamples = sampleMaps[i];
      const suspectSamples = sampleMaps[j];

      let comparedCount = 0;
      let exactMatches = 0;
      let simSum = 0;

      for (const [key, canonRaw] of Object.entries(canonicalSamples)) {
        const normC = normalizeCompareText(canonRaw || '');
        const normS = normalizeCompareText(suspectSamples[key] || '');
        if (!normC || !normS) continue;
        comparedCount++;
        if (normC === normS) {
          exactMatches++;
          simSum += 100;
        } else {
          simSum += computeChrfScore(normS, normC);
        }
      }

      if (comparedCount >= options.minCompared) {
        const stats: PairwiseOverlapStats = {
          comparedCount,
          exactMatches,
          exactPct: Math.round((exactMatches / comparedCount) * 100),
          avgSimilarity: simSum / comparedCount,
        };
        if (options.isMatch(stats)) {
          result[suspect.id] = {
            suspectId: suspect.id,
            canonicalId: canonical.id,
            ...stats,
          };
        }
      }
    }
  }

  return result;
}

