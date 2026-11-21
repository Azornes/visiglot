import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSelectionBarPosition,
  MAX_SELECTION_LENGTH,
  normalizeSelectionSnippet,
} from './textSelection.ts';

test('normalizeSelectionSnippet trims whitespace, rejects single-char or empty, and clamps long text', () => {
  assert.equal(normalizeSelectionSnippet(''), null);
  assert.equal(normalizeSelectionSnippet('   \n\t  '), null);
  assert.equal(normalizeSelectionSnippet('a'), null);
  assert.equal(normalizeSelectionSnippet('  Spirit   Qi \n '), 'Spirit Qi');

  const huge = 'word '.repeat(60);
  const clamped = normalizeSelectionSnippet(huge);
  assert.ok(clamped !== null);
  assert.ok(clamped.length <= MAX_SELECTION_LENGTH);
});

test('computeSelectionBarPosition places bar above selection and clamps within horizontal viewport', () => {
  const pos = computeSelectionBarPosition(
    { left: 400, top: 200, width: 120, height: 20 },
    { width: 1280, height: 800 },
    260,
    36
  );
  assert.equal(pos.placement, 'above');
  assert.equal(pos.left, 460);
  assert.equal(pos.top, 200 - 36 - 8);

  // Near left edge should clamp left
  const nearLeft = computeSelectionBarPosition(
    { left: 5, top: 200, width: 30, height: 20 },
    { width: 1280, height: 800 },
    260,
    36,
    10
  );
  assert.equal(nearLeft.left, 140);
});

test('computeSelectionBarPosition flips below when selection is near top edge', () => {
  const pos = computeSelectionBarPosition(
    { left: 500, top: 18, width: 80, height: 20 },
    { width: 1280, height: 800 },
    260,
    36,
    10
  );
  assert.equal(pos.placement, 'below');
  assert.equal(pos.top, 18 + 20 + 8);
});

test('computeSelectionBarPosition clamps within horizontal container bounds to avoid sidebar overlap', () => {
  const pos = computeSelectionBarPosition(
    { left: 225, top: 260, width: 100, height: 20 },
    { width: 1440, height: 900 },
    340,
    36,
    10,
    { minX: 200, maxX: 1420 }
  );
  // minLeft = (200 + 10) + 170 = 380 so left edge of 340px toolbar stays at 210 (>= 200 sidebar edge)
  assert.equal(pos.left, 380);
  assert.equal(pos.placement, 'above');
});
