import test from 'node:test';
import assert from 'node:assert/strict';
import { computeWordDiff } from './wordDiff.ts';

test('computeWordDiff returns 100% similarity and no changed segments for identical strings', () => {
  const res = computeWordDiff('Ancient Dragon Shrine Gate', 'Ancient Dragon Shrine Gate');
  assert.equal(res.similarityPct, 100);
  assert.equal(res.changedWords, 0);
  assert.equal(res.matchedWords, 4);
  assert.equal(res.segments.length, 1);
  assert.equal(res.segments[0].type, 'equal');
  assert.equal(res.segments[0].text, 'Ancient Dragon Shrine Gate');
});

test('computeWordDiff highlights substituted and inserted words while preserving punctuation', () => {
  const base = 'Brama Starożytnej Świątyni Smoka.';
  const target = 'Wrota Starożytnej Świątyni Wielkiego Smoka!';
  const res = computeWordDiff(base, target);

  assert.equal(res.matchedWords, 3);
  assert.equal(res.changedWords, 2);
  assert.equal(res.totalWords, 5);
  assert.equal(res.similarityPct, Math.round((2 * 3) / (4 + 5) * 100));

  const reconstructed = res.segments.map((s) => s.text).join('');
  assert.equal(reconstructed, target);

  const changedTexts = res.segments.filter((s) => s.type === 'changed').map((s) => s.text);
  assert.deepEqual(changedTexts, ['Wrota', 'Wielkiego']);
});

test('computeWordDiff handles case-insensitive matching and empty inputs gracefully', () => {
  const caseRes = computeWordDiff('Critical Strike', 'critical STRIKE');
  assert.equal(caseRes.similarityPct, 100);
  assert.equal(caseRes.changedWords, 0);

  const emptyBase = computeWordDiff('', 'Hello world');
  assert.equal(emptyBase.similarityPct, 0);
  assert.equal(emptyBase.changedWords, 2);

  const bothEmpty = computeWordDiff('', '');
  assert.equal(bothEmpty.similarityPct, 100);
  assert.equal(bothEmpty.segments.length, 0);
});

test('computeWordDiff handles very long texts via bounded fallback without hanging', () => {
  const base = Array.from({ length: 500 }, (_, i) => `word${i}`).join(' ');
  const target = Array.from({ length: 500 }, (_, i) => (i % 10 === 0 ? `alt${i}` : `word${i}`)).join(' ');
  const res = computeWordDiff(base, target);
  assert.equal(res.matchedWords, 450);
  assert.equal(res.changedWords, 50);
  assert.equal(res.similarityPct, 90);
});
