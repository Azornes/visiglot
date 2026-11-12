import test from 'node:test';
import assert from 'node:assert/strict';
import { mapMultiOcrToGridItems, mapMultiTranslationToGridItems } from './multiResults.ts';
import type { MultiOcrResult, MultiTranslationResult } from '../types/index.ts';

test('mapMultiOcrToGridItems maps OCR results with metadata and main selection flag', () => {
  const ocrResults: MultiOcrResult[] = [
    {
      engine: 'windows_ocr',
      success: true,
      duration_ms: 120,
      text: 'Main recognized text',
      error: null,
    },
    {
      engine: 'tesseract',
      success: false,
      duration_ms: 300,
      text: '',
      error: '[tesseract] Failed to load tessdata',
    },
  ];

  const t = (_key: string, def?: string) => def || '';
  const items = mapMultiOcrToGridItems(ocrResults, t, 'Main recognized text');

  assert.equal(items.length, 2);
  assert.equal(items[0].id, 'windows_ocr');
  assert.equal(items[0].isMain, true);
  assert.equal(items[0].success, true);
  assert.equal(items[0].durationMs, 120);

  assert.equal(items[1].id, 'tesseract');
  assert.equal(items[1].isMain, false);
  assert.equal(items[1].success, false);
  assert.equal(items[1].error, '[tesseract] Failed to load tessdata');
});

test('mapMultiTranslationToGridItems maps translation results and strips dynamic prefix', () => {
  const transResults: MultiTranslationResult[] = [
    {
      provider: 'dynamic:google_free',
      success: true,
      duration_ms: 85,
      text: 'Przetłumaczony tekst',
      error: null,
    },
  ];

  const items = mapMultiTranslationToGridItems(transResults, 'Przetłumaczony tekst');

  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'dynamic:google_free');
  assert.equal(items[0].title, 'google_free');
  assert.equal(items[0].isMain, true);
  assert.equal(items[0].success, true);
});
