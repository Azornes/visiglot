import test from 'node:test';
import assert from 'node:assert/strict';
import type { HistoryItem } from '../types/index.ts';
import {
  normalizeHistoryTag,
  collectAllHistoryTags,
  formatHistoryAsAnkiTsv,
  formatHistoryAsCsv,
  formatHistoryAsMarkdown,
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
