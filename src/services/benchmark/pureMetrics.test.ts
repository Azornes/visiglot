import test from 'node:test';
import assert from 'node:assert/strict';
import {
  levenshteinDistance,
  computeCer,
  computeWer,
  computeBoundingBoxIoU,
  computeRectOverflowPct,
  computeChrfScore,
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
