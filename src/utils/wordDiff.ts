/**
 * Lightweight word-level diff & similarity helper for Multi-Provider result comparison.
 * Preserves whitespace, punctuation, and Unicode letters (Latin, Polish, Cyrillic, CJK, Arabic).
 */

export type WordDiffSegmentType = 'equal' | 'changed';

export interface WordDiffSegment {
  type: WordDiffSegmentType;
  text: string;
}

export interface WordDiffResult {
  segments: WordDiffSegment[];
  similarityPct: number;
  matchedWords: number;
  changedWords: number;
  totalWords: number;
}

interface Token {
  raw: string;
  isWord: boolean;
  norm: string;
}

const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;
const TOKEN_SPLIT_RE = /([\p{L}\p{N}_]+|[^\p{L}\p{N}_]+)/gu;

// Cap DP table size to guarantee sub-millisecond UI updates even on very long texts
const MAX_LCS_WORDS = 450;

function tokenize(text: string): Token[] {
  if (!text) return [];
  const rawParts = text.match(TOKEN_SPLIT_RE);
  if (!rawParts) return [];
  return rawParts.map((raw) => {
    const isWord = WORD_CHAR_RE.test(raw);
    return {
      raw,
      isWord,
      norm: isWord ? raw.toLocaleLowerCase() : raw,
    };
  });
}

function mergeAdjacentSegments(segments: WordDiffSegment[]): WordDiffSegment[] {
  if (segments.length <= 1) return segments;
  const merged: WordDiffSegment[] = [];
  for (const seg of segments) {
    if (!seg.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.type === seg.type) {
      prev.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Computes Longest Common Subsequence indices of matched words in `targetWords`
 * against `baseWords`. Falls back to frequency-bounded multiset matching if either
 * side exceeds MAX_LCS_WORDS so UI rendering stays instant.
 */
function findMatchedTargetWordIndices(
  baseWords: string[],
  targetWords: string[]
): Set<number> {
  const n = baseWords.length;
  const m = targetWords.length;
  const matched = new Set<number>();

  if (n === 0 || m === 0) return matched;

  if (n > MAX_LCS_WORDS || m > MAX_LCS_WORDS) {
    const counts = new Map<string, number>();
    for (const w of baseWords) {
      counts.set(w, (counts.get(w) || 0) + 1);
    }
    for (let j = 0; j < m; j++) {
      const w = targetWords[j];
      const rem = counts.get(w) || 0;
      if (rem > 0) {
        matched.add(j);
        counts.set(w, rem - 1);
      }
    }
    return matched;
  }

  const stride = m + 1;
  const dp = new Uint16Array((n + 1) * stride);

  for (let i = n - 1; i >= 0; i--) {
    const row = i * stride;
    const nextRow = (i + 1) * stride;
    for (let j = m - 1; j >= 0; j--) {
      if (baseWords[i] === targetWords[j]) {
        dp[row + j] = dp[nextRow + j + 1] + 1;
      } else {
        const down = dp[nextRow + j];
        const right = dp[row + j + 1];
        dp[row + j] = down >= right ? down : right;
      }
    }
  }

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (baseWords[i] === targetWords[j]) {
      matched.add(j);
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
      i++;
    } else {
      j++;
    }
  }

  return matched;
}

/**
 * Compares `targetText` word-by-word against `baseText`, returning renderable segments
 * (marking words in `targetText` that differ from `baseText`) and a Dice/LCS similarity score (0..100).
 */
export function computeWordDiff(baseText: string, targetText: string): WordDiffResult {
  const baseTokens = tokenize(baseText || '');
  const targetTokens = tokenize(targetText || '');

  const baseWords = baseTokens.filter((t) => t.isWord).map((t) => t.norm);
  const targetWords = targetTokens.filter((t) => t.isWord).map((t) => t.norm);

  if (baseWords.length === 0 && targetWords.length === 0) {
    return {
      segments: targetText ? [{ type: 'equal', text: targetText }] : [],
      similarityPct: baseText.trim() === targetText.trim() ? 100 : 0,
      matchedWords: 0,
      changedWords: 0,
      totalWords: 0,
    };
  }

  if (baseWords.length === 0) {
    return {
      segments: targetTokens.map((tok) => ({
        type: tok.isWord ? 'changed' : 'equal',
        text: tok.raw,
      })),
      similarityPct: 0,
      matchedWords: 0,
      changedWords: targetWords.length,
      totalWords: targetWords.length,
    };
  }

  if (targetWords.length === 0) {
    return {
      segments: targetText ? [{ type: 'equal', text: targetText }] : [],
      similarityPct: 0,
      matchedWords: 0,
      changedWords: 0,
      totalWords: 0,
    };
  }

  const matchedIndices = findMatchedTargetWordIndices(baseWords, targetWords);
  const segments: WordDiffSegment[] = [];

  let wordIdx = 0;
  for (const tok of targetTokens) {
    if (tok.isWord) {
      segments.push({
        type: matchedIndices.has(wordIdx) ? 'equal' : 'changed',
        text: tok.raw,
      });
      wordIdx++;
    } else {
      segments.push({
        type: 'equal',
        text: tok.raw,
      });
    }
  }

  const matchedWords = matchedIndices.size;
  const changedWords = targetWords.length - matchedWords;
  const similarityPct = Math.round(
    ((2 * matchedWords) / (baseWords.length + targetWords.length)) * 100
  );

  return {
    segments: mergeAdjacentSegments(segments),
    similarityPct: Math.max(0, Math.min(100, similarityPct)),
    matchedWords,
    changedWords,
    totalWords: targetWords.length,
  };
}
