import test from 'node:test';
import assert from 'node:assert/strict';
import { computePodiumLayout, MAX_VISIBLE_PODIUM_CARDS } from './podiumLayout.ts';

test('enables scrollable viewport and stretches columns when both OCR and translators exceed 4 items', () => {
  const plan = computePodiumLayout(9, 17);
  assert.equal(plan.maxVisibleCards, MAX_VISIBLE_PODIUM_CARDS);
  assert.equal(plan.maxVisibleCards, 4);
  assert.equal(plan.ocrScrollable, true);
  assert.equal(plan.translatorScrollable, true);
  assert.equal(plan.shouldStretchColumns, true);
});

test('stretches columns cleanly when both sides have exactly 4 items without scrollbar', () => {
  const plan = computePodiumLayout(4, 4);
  assert.equal(plan.ocrScrollable, false);
  assert.equal(plan.translatorScrollable, false);
  assert.equal(plan.shouldStretchColumns, true);
});

test('keeps items-start when translator count is below 4 (offline_privacy) so no empty box stretches', () => {
  const plan = computePodiumLayout(8, 1);
  assert.equal(plan.ocrScrollable, true);
  assert.equal(plan.translatorScrollable, false);
  assert.equal(plan.shouldStretchColumns, false);
});

test('handles zero counts safely', () => {
  const plan = computePodiumLayout(0, 0);
  assert.equal(plan.ocrScrollable, false);
  assert.equal(plan.translatorScrollable, false);
  assert.equal(plan.shouldStretchColumns, false);
});
