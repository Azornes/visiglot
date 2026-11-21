import test from 'node:test';
import assert from 'node:assert/strict';
import {
  levenshteinDistance,
  computeCer,
  computeWer,
  computeBoundingBoxIoU,
  computeRectOverflowPct,
  computeChrfScore,
  normalizeCompareText,
  findPairwiseTextOverlaps,
} from './pureMetrics.ts';

test('levenshteinDistance handles empty arrays, identical arrays, and edits', () => {
  assert.equal(levenshteinDistance([], []), 0);
  assert.equal(levenshteinDistance(['a', 'b'], []), 2);
  assert.equal(levenshteinDistance([], ['x', 'y', 'z']), 3);
  assert.equal(levenshteinDistance(['a', 'b', 'c'], ['a', 'b', 'c']), 0);
  assert.equal(levenshteinDistance(Array.from('kitten'), Array.from('sitting')), 3);
  assert.equal(levenshteinDistance([1, 2, 3], [1, 4, 3, 5]), 2);
});

test('computeCer normalizes whitespace, handles empties, and counts Unicode code points accurately', () => {
  assert.equal(computeCer('', ''), 0);
  assert.equal(computeCer('   ', ''), 0);
  assert.equal(computeCer('abc', ''), 100);
  assert.equal(computeCer('', 'abc'), 100);
  assert.equal(computeCer('  Hello   World  ', 'Hello World'), 0);
  assert.equal(computeCer('abXd', 'abcd'), 25);
  // Surrogate pair (emoji = 1 code point, 2 UTF-16 code units): 1 substitution out of 2 code points = 50%
  assert.equal(computeCer('🔥b', '🔥a'), 50);
  // Clamps to 100 even when recognized string is much longer than reference
  assert.equal(computeCer('abcdefghij', 'a'), 100);
});

test('computeWer handles empty strings, identical words, and word edits', () => {
  assert.equal(computeWer('', ''), 0);
  assert.equal(computeWer('extra', ''), 100);
  assert.equal(computeWer('Continue   Campaign', 'Continue Campaign'), 0);
  assert.equal(computeWer('Continue Game', 'Continue Campaign'), 50);
});

test('computeBoundingBoxIoU handles identical, disjoint, partial, and zero-area rects', () => {
  const a = { x: 10, y: 20, w: 100, h: 50 };
  assert.equal(computeBoundingBoxIoU(a, a), 100);
  assert.equal(computeBoundingBoxIoU(a, { x: 500, y: 500, w: 50, h: 50 }), 0);
  assert.equal(computeBoundingBoxIoU({ x: 0, y: 0, w: 0, h: 10 }, a), 0);
  // Overlap 50x50 = 2500; union = 5000 + 5000 - 2500 = 7500 -> 33.33%
  assert.equal(computeBoundingBoxIoU(a, { x: 60, y: 20, w: 100, h: 50 }), 33.33);
});

test('computeRectOverflowPct handles inside, outside, partial overflow, and zero-area inner rect', () => {
  const outer = { x: 100, y: 100, w: 200, h: 40 };
  assert.equal(computeRectOverflowPct({ x: 110, y: 105, w: 180, h: 30 }, outer), 0);
  assert.equal(computeRectOverflowPct({ x: 0, y: 0, w: 50, h: 20 }, outer), 100);
  assert.equal(computeRectOverflowPct({ x: 100, y: 100, w: 250, h: 40 }, outer), 20);
  assert.equal(computeRectOverflowPct({ x: 100, y: 100, w: 0, h: 40 }, outer), 0);
});

test('computeChrfScore handles empty strings, exact matches, short strings, and partial matches', () => {
  assert.equal(computeChrfScore('', ''), 100);
  assert.equal(computeChrfScore('abc', ''), 0);
  assert.equal(computeChrfScore('', 'abc'), 0);
  assert.equal(computeChrfScore('  Złam   pieczęć ', 'złam pieczęć'), 100);
  assert.equal(computeChrfScore('a', 'b'), 0);
  const partial = computeChrfScore('Złam pieczęć', 'Złam obsydianową pieczęć');
  assert.ok(partial > 40 && partial < 90);
});

test('normalizeCompareText and findPairwiseTextOverlaps enforce priority, tieBreaker, minCompared, and thresholds', () => {
  assert.equal(normalizeCompareText('  Hello\n  WORLD\t! '), 'hello world !');
  assert.equal(normalizeCompareText(''), '');

  const baseSamples = {
    s1: 'Press Shift to sprint',
    s2: 'Open the ancient gate',
    s3: 'Inventory is currently full',
    s4: 'Quest completed successfully',
  };

  const overlaps = findPairwiseTextOverlaps(
    [
      { id: 'wrapper_clone', samples: { ...baseSamples, s1: '  press   shift to sprint ' } },
      { id: 'canonical_engine', samples: baseSamples },
      { id: 'too_few_samples', samples: { s1: baseSamples.s1, s2: baseSamples.s2 } },
      {
        id: 'distinct_engine',
        samples: {
          s1: 'Naciśnij Shift',
          s2: 'Otwórz bramę',
          s3: 'Pełny ekwipunek',
          s4: 'Misja ukończona',
        },
      },
    ],
    {
      canonicalPriority: ['canonical_engine'],
      minCompared: 4,
      getSamples: (item) => item.samples,
      isMatch: (stats) => Math.round(stats.avgSimilarity) >= 92,
    }
  );

  assert.equal(overlaps['canonical_engine'], undefined);
  assert.ok(overlaps['wrapper_clone']);
  assert.equal(overlaps['wrapper_clone'].canonicalId, 'canonical_engine');
  assert.equal(overlaps['wrapper_clone'].exactMatches, 4);
  assert.equal(overlaps['wrapper_clone'].exactPct, 100);
  assert.equal(overlaps['wrapper_clone'].comparedCount, 4);
  assert.equal(overlaps['too_few_samples'], undefined);
  assert.equal(overlaps['distinct_engine'], undefined);

  // Tie-breaker picks candidate with more samples when neither is in canonicalPriority
  const tieRes = findPairwiseTextOverlaps(
    [
      { id: 'alpha_small', samples: { s1: 'One', s2: 'Two' } },
      { id: 'zeta_large', samples: { s1: 'One', s2: 'Two', s3: 'Three' } },
    ],
    {
      canonicalPriority: [],
      minCompared: 2,
      getSamples: (item) => item.samples,
      tieBreaker: (a, b) => Object.keys(b.samples).length - Object.keys(a.samples).length,
      isMatch: (stats) => stats.exactPct >= 100,
    }
  );
  assert.equal(tieRes['zeta_large'], undefined);
  assert.equal(tieRes['alpha_small']?.canonicalId, 'zeta_large');
});
