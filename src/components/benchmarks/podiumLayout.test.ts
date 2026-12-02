import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePodiumLayout,
  getPodiumCardBorderClass,
  getPodiumRankBadgeClass,
  getProvenanceBadgeClass,
  MAX_VISIBLE_PODIUM_CARDS,
  resolveHeadToHeadOpponentId,
} from './podiumLayout.ts';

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

test('getPodiumRankBadgeClass and getPodiumCardBorderClass style podium ranks and active state', () => {
  assert.match(getPodiumRankBadgeClass(0), /amber/);
  assert.match(getPodiumRankBadgeClass(1), /slate/);
  assert.match(getPodiumRankBadgeClass(2), /orange/);
  assert.match(getPodiumRankBadgeClass(5), /--fg-dim/);

  assert.equal(getPodiumCardBorderClass(true, 3), 'border-[var(--accent)]');
  assert.equal(getPodiumCardBorderClass(false, 0), 'border-emerald-500/40');
  assert.equal(getPodiumCardBorderClass(false, 2), 'border-[var(--border)]');
});

test('getProvenanceBadgeClass and resolveHeadToHeadOpponentId handle variants cleanly', () => {
  assert.match(getProvenanceBadgeClass(true, 'user_pc_live'), /amber/);
  assert.match(getProvenanceBadgeClass(false, 'user_pc_live'), /emerald/);
  assert.match(getProvenanceBadgeClass(false, 'measured_baseline'), /sky/);

  assert.equal(resolveHeadToHeadOpponentId(['a', 'b', 'c'], 'a'), 'b');
  assert.equal(resolveHeadToHeadOpponentId(['a', 'b', 'c'], 'b'), 'a');
  assert.equal(resolveHeadToHeadOpponentId(['only'], 'only'), 'only');
  assert.equal(resolveHeadToHeadOpponentId([], 'a'), null);
});
