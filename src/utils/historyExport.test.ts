import test from 'node:test';
import assert from 'node:assert/strict';
import type { HistoryItem } from '../types/index.ts';
import {
  normalizeHistoryTag,
  collectAllHistoryTags,
  formatHistoryAsAnkiTsv,
  formatHistoryAsCsv,
  formatHistoryAsMarkdown,
  formatHistoryForClipboard,
  formatHistoryAsTxt,
  exportHistoryTxtFile,
} from './historyExport.ts';

const ITEMS: HistoryItem[] = [
  {
    id: '1',
    timestamp: '2026-11-18 10:00:00',
    type: 'ocr',
    source_text: 'Line 1\nLine 2',
    translated_text: 'Linia 1\nLinia 2',
    provider: 'DeepL',
    source_lang: 'en',
    target_lang: 'pl',
    is_favorite: true,
    tags: ['game', 'rpg'],
  },
  {
    id: '2',
    timestamp: '2026-11-18 10:05:00',
    type: 'translation',
    source_text: 'Say "hello", world',
    translated_text: 'Powiedz "cześć", świecie',
    provider: 'GoogleFree',
    source_lang: 'en',
    target_lang: 'pl',
    tags: ['game'],
  },
];

test('normalizeHistoryTag cleans whitespace and special characters', () => {
  assert.equal(normalizeHistoryTag('  RPG Boss!  '), 'rpg-boss');
  assert.equal(normalizeHistoryTag('Język_PL'), 'język_pl');
});

test('collectAllHistoryTags returns unique tags ordered by frequency', () => {
  assert.deepEqual(collectAllHistoryTags(ITEMS), ['game', 'rpg']);
});

test('formatHistoryAsAnkiTsv builds Anki TSV with <br> newlines and space-separated tags', () => {
  const tsv = formatHistoryAsAnkiTsv(ITEMS);
  assert.ok(tsv.startsWith('#separator:tab\n#html:true\n#tags column:3'));
  assert.ok(tsv.includes('Line 1<br>Line 2\tLinia 1<br>Linia 2\tvisiglot deepl en_pl game rpg'));
});

test('formatHistoryAsCsv escapes quotes and commas per RFC 4180', () => {
  const csv = formatHistoryAsCsv(ITEMS);
  assert.ok(csv.startsWith('Timestamp,Provider,SourceLang,TargetLang,Source,Translation,Favorite,Tags'));
  assert.ok(csv.includes('"Say ""hello"", world"'));
  assert.ok(csv.includes('true,game rpg'));
});

test('formatHistoryAsMarkdown outputs structured Markdown headings, blockquotes, and tags', () => {
  const md = formatHistoryAsMarkdown(ITEMS);
  assert.ok(md.includes('# Visiglot Translation History'));
  assert.ok(md.includes('## #1 · DeepL (en -> pl) ★'));
  assert.ok(md.includes('`#game` `#rpg`'));
  assert.ok(md.includes('> Line 1\n> Line 2'));
});

test('formatHistoryForClipboard formats entries with localized labels and optional empty fallback', () => {
  const withEmpty: HistoryItem[] = [
    ITEMS[0],
    {
      ...ITEMS[1],
      translated_text: '',
    },
  ];

  const defaultFormatted = formatHistoryForClipboard(withEmpty, {
    sourceLabel: 'Source',
    translationLabel: 'Translation',
  });
  assert.ok(defaultFormatted.includes('=== #1 | 2026-11-18 10:00:00 | DeepL ==='));
  assert.ok(defaultFormatted.includes('[Source]:\nLine 1\nLine 2'));
  assert.ok(defaultFormatted.includes('[Translation]:\nLinia 1\nLinia 2'));
  assert.ok(defaultFormatted.includes('\n----------------------------------------\n\n'));
  assert.ok(defaultFormatted.endsWith('[Translation]:\n\n'));

  const withFallback = formatHistoryForClipboard(withEmpty, {
    sourceLabel: 'Źródło',
    translationLabel: 'Tłumaczenie',
    emptyTranslation: '(brak)',
  });
  assert.ok(withFallback.includes('[Tłumaczenie]:\n(brak)\n'));
});

test('formatHistoryAsTxt formats entries with separators and index markers', () => {
  const formatted = formatHistoryAsTxt(ITEMS);
  assert.ok(formatted.includes('#1 [2026-11-18 10:00:00] [DeepL]'));
  assert.ok(formatted.includes('ORIGINAL:\nLine 1\nLine 2'));
  assert.ok(formatted.includes('TRANSLATION:\nLinia 1\nLinia 2'));
  assert.ok(formatted.includes('#2 [2026-11-18 10:05:00] [GoogleFree]'));
  assert.ok(formatted.includes('========================================'));
});

test('exportHistoryTxtFile triggers download for non-empty items and skips empty lists', () => {
  const globalWithDoc = globalThis as unknown as {
    document?: {
      createElement: (tag: string) => { href: string; download: string; click: () => void };
      body: { appendChild: () => void; removeChild: () => void };
    };
  };
  const origDocument = globalWithDoc.document;
  const origRevoke = URL.revokeObjectURL;
  let clicked = 0;
  const mockAnchor = {
    href: '',
    download: '',
    click: () => {
      clicked++;
    },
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

    exportHistoryTxtFile([], 'ocr-history');
    assert.equal(clicked, 0);

    exportHistoryTxtFile(ITEMS, 'ocr-selected');
    assert.equal(clicked, 1);
    assert.ok(mockAnchor.download.startsWith('ocr-selected-'));
    assert.ok(mockAnchor.download.endsWith('.txt'));
  } finally {
    globalWithDoc.document = origDocument;
    URL.revokeObjectURL = origRevoke;
  }
});
