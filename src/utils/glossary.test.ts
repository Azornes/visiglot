import test from 'node:test';
import assert from 'node:assert/strict';
import type { GlossaryEntry } from '../types/index.ts';
import {
  filterActiveGlossaryEntries,
  buildGlossaryPromptInstruction,
  applyGlossaryPostProcess,
  parseGlossaryTextImport,
  formatGlossaryAsTsv,
  sanitizeGlossaryEntries,
} from './glossary.ts';

const SAMPLE_ENTRIES: GlossaryEntry[] = [
  {
    id: 'g1',
    source: 'Spirit Qi',
    target: 'Duchowe Qi',
    source_lang: 'en',
    target_lang: 'pl',
    case_sensitive: false,
    is_regex: false,
    enabled: true,
    notes: 'Cultivation term',
  },
  {
    id: 'g2',
    source: 'Qi',
    target: 'Energia Qi',
    source_lang: 'en',
    target_lang: 'pl',
    case_sensitive: true,
    is_regex: false,
    enabled: true,
  },
  {
    id: 'g3',
    source: 'HP\\s*(\\d+)',
    target: 'PŻ $1',
    case_sensitive: false,
    is_regex: true,
    enabled: true,
  },
  {
    id: 'g4',
    source: 'DisabledTerm',
    target: 'Ignoruj',
    enabled: false,
  },
  {
    id: 'g5',
    source: 'Feuerball',
    target: 'Kula ognia',
    source_lang: 'de',
    target_lang: 'pl',
    enabled: true,
  },
];

test('filterActiveGlossaryEntries filters disabled entries, respects language pair, and sorts longest first', () => {
  const filtered = filterActiveGlossaryEntries(SAMPLE_ENTRIES, {
    sourceLang: 'English',
    targetLang: 'Polish',
  });
  assert.deepEqual(
    filtered.map((e) => e.id),
    ['g1', 'g2', 'g3']
  );
});

test('buildGlossaryPromptInstruction generates prompt block and filters by source text when provided', () => {
  const prompt = buildGlossaryPromptInstruction(
    SAMPLE_ENTRIES,
    { sourceLang: 'en', targetLang: 'pl' },
    'The disciple absorbs Spirit Qi rapidly.'
  );
  assert.ok(prompt.includes('"Spirit Qi" => "Duchowe Qi" (Cultivation term)'));
  assert.ok(!prompt.includes('Feuerball'));
  assert.ok(!prompt.includes('DisabledTerm'));
});

test('applyGlossaryPostProcess replaces literal terms prioritizing longer phrases and skips invalid regexes', () => {
  const entries: GlossaryEntry[] = [
    ...SAMPLE_ENTRIES,
    { id: 'bad', source: '[unclosed(', target: 'X', is_regex: true, enabled: true },
  ];
  const res = applyGlossaryPostProcess('Player gained Spirit Qi and 50 Qi.', entries, {
    sourceLang: 'en',
    targetLang: 'pl',
  });
  assert.equal(res.text, 'Player gained Duchowe Qi and 50 Energia Qi.');
  assert.equal(res.appliedCount, 2);
  assert.deepEqual(res.matchedIds, ['g1', 'g2']);
});

test('parseGlossaryTextImport and formatGlossaryAsTsv round-trip cleanly', () => {
  const raw = '# comment\nsource\ttarget\nVisiglot\tVisiglot Studio\t\t\tBrand\nMana => Mana Points';
  const parsed = parseGlossaryTextImport(raw);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].source, 'Visiglot');
  assert.equal(parsed[0].target, 'Visiglot Studio');
  assert.equal(parsed[1].source, 'Mana');
  assert.equal(parsed[1].target, 'Mana Points');

  const tsv = formatGlossaryAsTsv(parsed);
  assert.ok(tsv.startsWith('source\ttarget\tsource_lang\ttarget_lang\tnotes'));
  assert.ok(tsv.includes('Visiglot\tVisiglot Studio\t\t\tBrand'));
});

test('sanitizeGlossaryEntries rejects malformed payloads and keeps valid entries', () => {
  const out = sanitizeGlossaryEntries([
    null,
    { source: '', target: 'x' },
    { source: 'Sword', target: 'Miecz', enabled: true },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].source, 'Sword');
  assert.equal(out[0].target, 'Miecz');
});
