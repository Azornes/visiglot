import test from 'node:test';
import assert from 'node:assert/strict';
import { writeTextToClipboard, readTextFromClipboard } from './clipboard.ts';

test('writeTextToClipboard returns false when text is empty', async () => {
  const result = await writeTextToClipboard('');
  assert.equal(result, false);
});

test('writeTextToClipboard returns false when navigator is undefined', async () => {
  const origNavigator = (globalThis as unknown as { navigator?: unknown }).navigator;
  try {
    delete (globalThis as { navigator?: unknown }).navigator;
    const result = await writeTextToClipboard('test');
    assert.equal(result, false);
  } finally {
    if (origNavigator !== undefined) {
      (globalThis as unknown as { navigator?: unknown }).navigator = origNavigator;
    }
  }
});

test('writeTextToClipboard and readTextFromClipboard succeed with mock navigator.clipboard', async () => {
  let clipboardData = '';
  const mockNavigator = {
    clipboard: {
      writeText: async (text: string) => {
        clipboardData = text;
      },
      readText: async () => clipboardData,
    },
  };

  (globalThis as unknown as { navigator: typeof mockNavigator }).navigator = mockNavigator;

  const writeSuccess = await writeTextToClipboard('Visiglot Subtitles & OCR');
  assert.equal(writeSuccess, true);
  assert.equal(clipboardData, 'Visiglot Subtitles & OCR');

  const readValue = await readTextFromClipboard();
  assert.equal(readValue, 'Visiglot Subtitles & OCR');
});
