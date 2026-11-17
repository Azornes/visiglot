import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAndClampPixelValue } from '../shared-ui/utils/pixelInput.ts';

test('parseAndClampPixelValue returns valid value within range', () => {
  assert.equal(parseAndClampPixelValue('12', 10, 24, 14), 12);
  assert.equal(parseAndClampPixelValue('10', 10, 24, 14), 10);
  assert.equal(parseAndClampPixelValue('24', 10, 24, 14), 24);
});

test('parseAndClampPixelValue clamps values exceeding range', () => {
  assert.equal(parseAndClampPixelValue('5', 10, 24, 14), 10);
  assert.equal(parseAndClampPixelValue('102', 10, 24, 14), 24);
  assert.equal(parseAndClampPixelValue('999', 10, 24, 14), 24);
  assert.equal(parseAndClampPixelValue('0', 10, 24, 14), 10);
});

test('parseAndClampPixelValue falls back to default on empty or invalid input', () => {
  assert.equal(parseAndClampPixelValue('', 10, 24, 14), 14);
  assert.equal(parseAndClampPixelValue('   ', 10, 24, 14), 14);
  assert.equal(parseAndClampPixelValue('abc', 10, 24, 14), 14);
});

test('parseAndClampPixelValue works for code font boundaries', () => {
  assert.equal(parseAndClampPixelValue('8', 8, 22, 12), 8);
  assert.equal(parseAndClampPixelValue('22', 8, 22, 12), 22);
  assert.equal(parseAndClampPixelValue('3', 8, 22, 12), 8);
  assert.equal(parseAndClampPixelValue('35', 8, 22, 12), 22);
});
