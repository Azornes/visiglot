import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeOcrId, areOcrIdsEquivalent, getOcrDisplayName } from './engineCategories.ts';

test('canonicalizeOcrId normalizes windows ocr aliases', () => {
  assert.equal(canonicalizeOcrId('windows_ocr'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('windows_local'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('windows'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('WINDOWS'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('plugin:windows_ocr'), 'windows_ocr');
});

test('canonicalizeOcrId normalizes other known engines', () => {
  assert.equal(canonicalizeOcrId('google_free'), 'google_free');
  assert.equal(canonicalizeOcrId('google_vision_free'), 'google_free');
  assert.equal(canonicalizeOcrId('dynamic:google_vision_free'), 'google_free');

  assert.equal(canonicalizeOcrId('tesseract'), 'tesseract');
  assert.equal(canonicalizeOcrId('tesseract_ocr'), 'tesseract');
  assert.equal(canonicalizeOcrId('plugin:tesseract_ocr'), 'tesseract');

  assert.equal(canonicalizeOcrId('rapid_ocr'), 'rapid_ocr');
  assert.equal(canonicalizeOcrId('rapid'), 'rapid_ocr');

  assert.equal(canonicalizeOcrId('baidu'), 'baidu');
  assert.equal(canonicalizeOcrId('baidu_ocr'), 'baidu');

  assert.equal(canonicalizeOcrId('capture2text'), 'capture2text');
  assert.equal(canonicalizeOcrId('capture2text_ocr'), 'capture2text');

  assert.equal(canonicalizeOcrId('google_api'), 'google_vision_ocr');
  assert.equal(canonicalizeOcrId('google_vision'), 'google_vision_ocr');
  assert.equal(canonicalizeOcrId('google_vision_ocr'), 'google_vision_ocr');
});

test('areOcrIdsEquivalent matches different alias pairs', () => {
  assert.equal(areOcrIdsEquivalent('windows_ocr', 'windows_local'), true);
  assert.equal(areOcrIdsEquivalent('windows', 'plugin:windows_ocr'), true);
  assert.equal(areOcrIdsEquivalent('tesseract', 'tesseract_ocr'), true);
  assert.equal(areOcrIdsEquivalent('rapid', 'rapid_ocr'), true);
  assert.equal(areOcrIdsEquivalent('windows_ocr', 'tesseract'), false);
});

test('getOcrDisplayName returns unified display name for aliases', () => {
  assert.equal(getOcrDisplayName('windows_local'), 'Windows OCR');
  assert.equal(getOcrDisplayName('windows_ocr'), 'Windows OCR');
  assert.equal(getOcrDisplayName('tesseract_ocr'), 'Tesseract');
  assert.equal(getOcrDisplayName('rapid'), 'RapidOCR');
});
