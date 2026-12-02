import test from 'node:test';
import assert from 'node:assert/strict';
import {
  downloadTextFile,
  exportHistoryTxtFile,
  formatHistoryAsTxt,
  readSelectedTextFile,
  readTextUploadFile,
  takeSelectedInputFile,
} from './download.ts';
import type { HistoryItem } from '../types/index.ts';

interface MockAnchor {
  href: string;
  download: string;
  click: () => void;
}

interface MockDocument {
  createElement: (tag: string) => MockAnchor;
  body: {
    appendChild: (el: MockAnchor) => void;
    removeChild: (el: MockAnchor) => void;
  };
}

const globalWithDoc = globalThis as unknown as { document?: Document | MockDocument };

test('downloadTextFile creates blob, triggers anchor click and cleans up resources', () => {
  let createdElementTag = '';
  let appended = false;
  let clicked = false;
  let removed = false;
  let revokedUrl = '';

  const mockAnchor: MockAnchor = {
    href: '',
    download: '',
    click: () => {
      clicked = true;
    },
  };

  const origDocument = globalWithDoc.document;
  const origRevoke = URL.revokeObjectURL;

  try {
    globalWithDoc.document = {
      createElement: (tag: string) => {
        createdElementTag = tag;
        return mockAnchor;
      },
      body: {
        appendChild: (el: MockAnchor) => {
          if (el === mockAnchor) appended = true;
        },
        removeChild: (el: MockAnchor) => {
          if (el === mockAnchor) removed = true;
        },
      },
    };

    URL.revokeObjectURL = (url: string) => {
      revokedUrl = url;
    };

    downloadTextFile('Test content', 'test-file.txt', 'text/plain');

    assert.equal(createdElementTag, 'a');
    assert.equal(mockAnchor.download, 'test-file.txt');
    assert.ok(mockAnchor.href.startsWith('blob:'));
    assert.equal(appended, true);
    assert.equal(clicked, true);
    assert.equal(removed, true);
    assert.equal(revokedUrl, mockAnchor.href);
  } finally {
    globalWithDoc.document = origDocument;
    URL.revokeObjectURL = origRevoke;
  }
});

test('formatHistoryAsTxt formats entries with separators and index markers', () => {
  const dummy: HistoryItem[] = [
    {
      id: 'h1',
      timestamp: '2026-11-08 10:00:00',
      type: 'translation',
      provider: 'GoogleFree',
      source_text: 'Hello world',
      translated_text: 'Witaj świecie',
      source_lang: 'en',
      target_lang: 'pl',
    },
    {
      id: 'h2',
      timestamp: '2026-11-08 10:01:00',
      type: 'translation',
      provider: 'DeepL',
      source_text: 'Second line',
      translated_text: 'Druga linia',
      source_lang: 'en',
      target_lang: 'pl',
    },
  ];

  const formatted = formatHistoryAsTxt(dummy);
  assert.ok(formatted.includes('#1 [2026-11-08 10:00:00] [GoogleFree]'));
  assert.ok(formatted.includes('ORIGINAL:\nHello world'));
  assert.ok(formatted.includes('TRANSLATION:\nWitaj świecie'));
  assert.ok(formatted.includes('#2 [2026-11-08 10:01:00] [DeepL]'));
  assert.ok(formatted.includes('========================================'));
});

test('exportHistoryTxtFile triggers download for non-empty items', () => {
  const origDocument = globalWithDoc.document;
  const mockAnchor: MockAnchor = {
    href: '',
    download: '',
    click: () => {},
  };

  try {
    globalWithDoc.document = {
      createElement: () => mockAnchor,
      body: {
        appendChild: () => {},
        removeChild: () => {},
      },
    };
    URL.revokeObjectURL = () => {};

    const dummy: HistoryItem[] = [
      {
        id: 'h1',
        timestamp: '2026-11-08',
        type: 'ocr',
        provider: 'GoogleFree',
        source_text: 'Test',
        translated_text: 'Test',
      },
    ];

    exportHistoryTxtFile(dummy, 'ocr-selected');
    assert.ok(mockAnchor.download.startsWith('ocr-selected-'));
    assert.ok(mockAnchor.download.endsWith('.txt'));
  } finally {
    globalWithDoc.document = origDocument;
  }
});

test('takeSelectedInputFile returns first file and clears input value even when empty', () => {
  const emptyEvent = { target: { files: [], value: 'stale.json' } };
  assert.equal(takeSelectedInputFile(emptyEvent), null);
  assert.equal(emptyEvent.target.value, '');

  const fakeFile = { name: 'profile.json' } as File;
  const filledEvent = {
    target: { files: [fakeFile], value: 'C:\\fakepath\\profile.json' },
  };
  assert.equal(takeSelectedInputFile(filledEvent), fakeFile);
  assert.equal(filledEvent.target.value, '');
});

test('readTextUploadFile reads selected file content, forwards optional encoding, and resets input value', () => {
  const emptyEvent = { target: { files: [], value: 'keep.json' } };
  const emptyHandled = readTextUploadFile({
    event: emptyEvent,
    onLoaded: () => {
      throw new Error('Should not run on empty files');
    },
  });
  assert.equal(emptyHandled, false);
  assert.equal(emptyEvent.target.value, '');

  let loadedText = '';
  let loadedName = '';
  let usedEncoding: string | undefined;
  const event = {
    target: {
      files: [{ name: 'snapshot.json' } as File],
      value: 'C:\\fakepath\\snapshot.json',
    },
  };

  const handled = readTextUploadFile({
    event,
    encoding: 'utf-8',
    createReader: () => {
      const fake = {
        result: null as string | null,
        onload: null as (() => void) | null,
        readAsText(_file: File, encoding?: string) {
          usedEncoding = encoding;
          fake.result = '{"ok":true}';
          fake.onload?.();
        },
      };
      return fake;
    },
    onLoaded: (text, file) => {
      loadedText = text;
      loadedName = file.name;
    },
  });

  assert.equal(handled, true);
  assert.equal(event.target.value, '');
  assert.equal(usedEncoding, 'utf-8');
  assert.equal(loadedText, '{"ok":true}');
  assert.equal(loadedName, 'snapshot.json');
});

test('readSelectedTextFile resets input value and resolves file text asynchronously', async () => {
  const emptyEvent = { target: { files: [], value: 'empty.tmx' } };
  assert.equal(await readSelectedTextFile(emptyEvent), null);
  assert.equal(emptyEvent.target.value, '');

  const file = {
    name: 'memory.tmx',
    async text() {
      return '<tmx version="1.4" />';
    },
  };
  const event = {
    target: {
      files: [file],
      value: 'C:\\fakepath\\memory.tmx',
    },
  };

  const result = await readSelectedTextFile(event);
  assert.equal(event.target.value, '');
  assert.deepEqual(result, {
    file,
    text: '<tmx version="1.4" />',
  });
});
