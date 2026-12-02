import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countHiddenSelectOptions,
  readHideUnreadyPref,
  reconcileMultiEngineSelection,
  resolveSelectedEnginePillItems,
  writeHideUnreadyPref,
} from './enginePoolHelpers.ts';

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

test('countHiddenSelectOptions computes non-negative hidden count across groups', () => {
  const all = [
    { label: 'A', options: [{ value: '1', label: '1' }, { value: '2', label: '2' }] },
    { label: 'B', options: [{ value: '3', label: '3' }] },
  ];
  const visible = [{ label: 'A', options: [{ value: '1', label: '1' }] }];

  assert.equal(countHiddenSelectOptions(all, visible), 2);
  assert.equal(countHiddenSelectOptions(visible, all), 0);
});

test('reconcileMultiEngineSelection preserves valid selection, filters unready, and falls back', () => {
  const visible = [
    {
      label: 'Ready',
      options: [
        { value: 'windows_ocr', label: 'Windows OCR' },
        { value: 'rapid_ocr', label: 'RapidOCR' },
      ],
    },
  ];

  const unchanged = ['windows_ocr', 'rapid_ocr'];
  assert.equal(reconcileMultiEngineSelection(unchanged, visible, 'windows_ocr'), unchanged);

  assert.deepEqual(
    reconcileMultiEngineSelection(['windows_ocr', 'baidu_ocr'], visible, 'windows_ocr'),
    ['windows_ocr']
  );

  assert.deepEqual(
    reconcileMultiEngineSelection(['baidu_ocr'], visible, 'windows_ocr'),
    ['windows_ocr']
  );

  const withoutPreferred = [
    {
      label: 'Ready',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
        { value: 'c', label: 'C' },
      ],
    },
  ];
  assert.deepEqual(
    reconcileMultiEngineSelection(['missing'], withoutPreferred, 'windows_ocr'),
    ['a', 'b']
  );
  assert.deepEqual(reconcileMultiEngineSelection(['missing'], [], 'GoogleFree'), ['GoogleFree']);
});

test('readHideUnreadyPref and writeHideUnreadyPref safely persist boolean strings', () => {
  const store = new Map<string, string>();
  const origWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
  };

  try {
    assert.equal(readHideUnreadyPref('k1', true), true);
    writeHideUnreadyPref('k1', false);
    assert.equal(readHideUnreadyPref('k1', true), false);
    writeHideUnreadyPref('k1', true);
    assert.equal(readHideUnreadyPref('k1', false), true);
  } finally {
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  }
});
