import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSelectedEnginePillItems } from './enginePoolHelpers.ts';

test('resolveSelectedEnginePillItems maps matched options and falls back cleanly', () => {
  const items = resolveSelectedEnginePillItems({
    selectedIds: ['win', 'dynamic:bing'],
    groups: [
      {
        label: 'Local',
        options: [{ value: 'win', label: 'Windows OCR', iconId: 'windows_ocr' }],
      },
    ],
    fallbackLabel: (id) => id.replace(/^dynamic:/, ''),
  });

  assert.deepEqual(items, [
    { id: 'win', label: 'Windows OCR', iconId: 'windows_ocr' },
    { id: 'dynamic:bing', label: 'bing', iconId: 'dynamic:bing' },
  ]);
});

test('resolveSelectedEnginePillItems supports custom canonical option matching', () => {
  const items = resolveSelectedEnginePillItems({
    selectedIds: ['windows_local'],
    groups: [
      {
        label: 'Local',
        options: [{ value: 'windows_ocr', label: 'Windows Media OCR', iconId: 'windows_ocr' }],
      },
    ],
    matchOption: (opt, id) => opt.value === id || (opt.value === 'windows_ocr' && id === 'windows_local'),
    fallbackLabel: (id) => id,
  });

  assert.deepEqual(items, [
    { id: 'windows_local', label: 'Windows Media OCR', iconId: 'windows_ocr' },
  ]);
});
