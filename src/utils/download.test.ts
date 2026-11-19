import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadTextFile, formatHistoryAsTxt, exportHistoryTxtFile } from './download.ts';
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
