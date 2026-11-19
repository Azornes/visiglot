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
  upsertGlossaryEntry,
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

test('upsertGlossaryEntry prepends new terms, updates existing case-insensitively, and rejects blanks', () => {
  assert.equal(upsertGlossaryEntry(SAMPLE_ENTRIES, { source: '   ', target: 'X' }), null);
  assert.equal(upsertGlossaryEntry(SAMPLE_ENTRIES, { source: 'X', target: '' }), null);

  const inserted = upsertGlossaryEntry(SAMPLE_ENTRIES, {
    source: '  Elden Ring ',
    target: '  Elden Ring  ',
    source_lang: 'auto',
    target_lang: 'Polish',
    notes: 'Proper noun',
  });
  assert.ok(inserted);
  assert.equal(inserted.updated, false);
  assert.equal(inserted.entries.length, SAMPLE_ENTRIES.length + 1);
  assert.equal(inserted.entries[0].source, 'Elden Ring');
  assert.equal(inserted.entries[0].source_lang, '');
  assert.equal(inserted.entries[0].target_lang, 'pl');
  assert.equal(inserted.entries[0].enabled, true);

  const updated = upsertGlossaryEntry(inserted.entries, {
    source: 'spirit qi',
    target: 'Esencja Qi',
    source_lang: 'English',
    target_lang: 'pl',
  });
  assert.ok(updated);
  assert.equal(updated.updated, true);
  assert.equal(updated.entries.length, inserted.entries.length);
  const g1 = updated.entries.find((e) => e.id === 'g1');
  assert.ok(g1);
  assert.equal(g1.target, 'Esencja Qi');
  assert.equal(g1.notes, 'Cultivation term');
});
