import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppSettings, GlossaryEntry } from '../types/index.ts';
import {
  filterActiveGlossaryEntries,
  buildGlossaryPromptInstruction,
  applyGlossaryPostProcess,
  applyGlossaryPreProcess,
  restoreGlossaryPlaceholders,
  findGlossaryViolations,
  parseGlossaryTextImport,
  formatGlossaryAsTsv,
  formatGlossaryAsCsv,
  formatGlossaryAsJson,
  parseGlossaryCsv,
  parseGlossaryAutoImport,
  previewGlossaryImport,
  mergeGlossaryImport,
  sanitizeGlossaryEntries,
  createGlossaryEntry,
  upsertGlossaryEntry,
  applyGlossaryUpsertToSettings,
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

test('formatGlossaryAsCsv and parseGlossaryCsv round-trip RFC 4180 quoted commas, quotes, and flags', () => {
  const entries: GlossaryEntry[] = [
    {
      id: 'c1',
      source: 'Blade, "Eternal"',
      target: 'Ostrze, "Wieczne"',
      source_lang: 'en',
      target_lang: 'pl',
      case_sensitive: true,
      is_regex: false,
      enabled: true,
      notes: 'Boss drop, act 2',
    },
  ];
  const csv = formatGlossaryAsCsv(entries);
  const parsed = parseGlossaryCsv(csv);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].source, 'Blade, "Eternal"');
  assert.equal(parsed[0].target, 'Ostrze, "Wieczne"');
  assert.equal(parsed[0].case_sensitive, true);
  assert.equal(parsed[0].is_regex, false);
  assert.equal(parsed[0].enabled, true);
  assert.equal(parsed[0].notes, 'Boss drop, act 2');
});

test('formatGlossaryAsJson and parseGlossaryAutoImport handle JSON, CSV, and invalid JSON safely', () => {
  const json = formatGlossaryAsJson(SAMPLE_ENTRIES.slice(0, 2));
  const resJson = parseGlossaryAutoImport(json);
  assert.equal(resJson.format, 'json');
  assert.equal(resJson.error, undefined);
  assert.equal(resJson.entries.length, 2);
  assert.equal(resJson.entries[0].source, 'Spirit Qi');

  const resBad = parseGlossaryAutoImport('{not valid json');
  assert.equal(resBad.format, 'json');
  assert.equal(resBad.error, 'invalid_json');
  assert.equal(resBad.entries.length, 0);

  const resCsv = parseGlossaryAutoImport('source,target,notes\nMana,Mana,Resource');
  assert.equal(resCsv.format, 'csv');
  assert.equal(resCsv.entries.length, 1);
  assert.equal(resCsv.entries[0].source, 'Mana');
  assert.equal(resCsv.entries[0].source_lang, '');
  assert.equal(resCsv.entries[0].target_lang, '');
  assert.equal(resCsv.entries[0].notes, 'Resource');

  // Verify skip-merge deduplicates CSV 3-col imports against plain text "=>" rules
  const conflicting = parseGlossaryAutoImport('Mana => Mana PL');
  const skipped = mergeGlossaryImport(resCsv.entries, conflicting.entries, 'skip');
  assert.equal(skipped.length, 1);
  assert.equal(skipped[0].target, 'Mana');
});

test('previewGlossaryImport and mergeGlossaryImport classify new, updated, and identical entries and honor overwrite/skip', () => {
  const incoming: GlossaryEntry[] = [
    {
      id: 'i1',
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
      id: 'i2',
      source: 'Qi',
      target: 'Moc Qi',
      source_lang: 'en',
      target_lang: 'pl',
      case_sensitive: true,
      is_regex: false,
      enabled: true,
    },
    {
      id: 'i3',
      source: 'Void Crystal',
      target: 'Kryształ Pustki',
      source_lang: 'en',
      target_lang: 'pl',
      case_sensitive: false,
      is_regex: false,
      enabled: true,
    },
  ];

  const preview = previewGlossaryImport(SAMPLE_ENTRIES, incoming);
  assert.equal(preview.newCount, 1);
  assert.equal(preview.updatedCount, 1);
  assert.equal(preview.identicalCount, 1);

  const mergedOverwrite = mergeGlossaryImport(SAMPLE_ENTRIES, incoming, 'overwrite');
  assert.equal(mergedOverwrite.length, SAMPLE_ENTRIES.length + 1);
  assert.equal(mergedOverwrite.find((e) => e.source === 'Qi')?.target, 'Moc Qi');
  assert.equal(mergedOverwrite[0].source, 'Void Crystal');

  const mergedSkip = mergeGlossaryImport(SAMPLE_ENTRIES, incoming, 'skip');
  assert.equal(mergedSkip.length, SAMPLE_ENTRIES.length + 1);
  assert.equal(mergedSkip.find((e) => e.source === 'Qi')?.target, 'Energia Qi');
});

test('applyGlossaryPreProcess and restoreGlossaryPlaceholders shield terms through machine translators with whitespace tolerance', () => {
  const pre = applyGlossaryPreProcess('Absorb Spirit Qi and gain HP 120.', SAMPLE_ENTRIES, {
    sourceLang: 'en',
    targetLang: 'pl',
  });
  assert.equal(pre.appliedCount, 2);
  assert.equal(pre.shieldedText, 'Absorb [[VG0]] and gain [[VG1]].');

  // Simulate machine translator adding spaces inside brackets
  const simulatedMtOutput = 'Wchłoń [[ VG 0 ]] i zdobądź [[VG1]].';
  const restored = restoreGlossaryPlaceholders(simulatedMtOutput, pre.tokenMap);
  assert.equal(restored, 'Wchłoń Duchowe Qi i zdobądź PŻ 120.');
});

test('findGlossaryViolations flags missing target glossary terms when source terms appear', () => {
  const violations = findGlossaryViolations(
    'The disciple channels Spirit Qi.',
    'Uczeń kieruje energią duchową.',
    SAMPLE_ENTRIES,
    { sourceLang: 'en', targetLang: 'pl' }
  );
  assert.equal(violations.length, 1);
  assert.equal(violations[0].source, 'Spirit Qi');
  assert.equal(violations[0].expectedTarget, 'Duchowe Qi');

  const clean = findGlossaryViolations(
    'The disciple channels Spirit Qi.',
    'Uczeń kieruje Duchowe Qi.',
    SAMPLE_ENTRIES,
    { sourceLang: 'en', targetLang: 'pl' }
  );
  assert.equal(clean.length, 0);
});

test('glossary language normalization handles Deutsch, BCP-47/underscore subtags, and wildcards (auto/any/*)', () => {
  const deMatches = filterActiveGlossaryEntries(SAMPLE_ENTRIES, {
    sourceLang: 'Deutsch',
    targetLang: 'pl_PL',
  });
  assert.deepEqual(
    deMatches.map((e) => e.id),
    ['g5', 'g3']
  );

  const deRegionMatches = filterActiveGlossaryEntries(SAMPLE_ENTRIES, {
    sourceLang: 'de-DE',
    targetLang: 'Polish',
  });
  assert.deepEqual(
    deRegionMatches.map((e) => e.id),
    ['g5', 'g3']
  );

  const wildcardMatches = filterActiveGlossaryEntries(SAMPLE_ENTRIES, {
    sourceLang: 'any',
    targetLang: '*',
  });
  assert.deepEqual(
    wildcardMatches.map((e) => e.id),
    ['g1', 'g5', 'g2', 'g3']
  );

  const upserted = upsertGlossaryEntry(SAMPLE_ENTRIES, {
    source: 'Feuerball',
    target: 'Ognista Kula',
    source_lang: 'de_AT',
    target_lang: 'pl-PL',
  });
  assert.ok(upserted);
  assert.equal(upserted.updated, true);
  assert.equal(upserted.entry.source_lang, 'de');
  assert.equal(upserted.entry.target_lang, 'pl');

  const wildcardUpsert = upsertGlossaryEntry(SAMPLE_ENTRIES, {
    source: 'GlobalTerm',
    target: 'Termin',
    source_lang: '*',
    target_lang: 'any',
  });
  assert.ok(wildcardUpsert);
  assert.equal(wildcardUpsert.entry.source_lang, '');
  assert.equal(wildcardUpsert.entry.target_lang, '');

  const preview = previewGlossaryImport(SAMPLE_ENTRIES, [
    {
      id: 'imp-de',
      source: 'Feuerball',
      target: 'Kula ognia',
      source_lang: 'de-DE',
      target_lang: 'Polish',
      enabled: true,
    },
  ]);
  assert.equal(preview.identicalCount, 1);
  assert.equal(preview.newCount, 0);
});

test('applyGlossaryUpsertToSettings enables glossary and immutably updates glossary_entries', () => {
  const mockSettings = {
    translation: {
      glossary_enabled: false,
      glossary_entries: SAMPLE_ENTRIES,
      source_language: 'en',
      target_language: 'pl',
    },
  } as unknown as AppSettings;

  const invalid = applyGlossaryUpsertToSettings(mockSettings, { source: '   ', target: 'x' });
  assert.equal(invalid, null);

  const added = applyGlossaryUpsertToSettings(mockSettings, {
    source: 'Mana Core',
    target: 'Rdzeń Many',
    source_lang: 'en',
    target_lang: 'pl',
  });
  assert.ok(added);
  assert.equal(added.updated, false);
  assert.equal(added.settings.translation.glossary_enabled, true);
  assert.equal(added.settings.translation.glossary_entries.length, SAMPLE_ENTRIES.length + 1);
  assert.equal(mockSettings.translation.glossary_enabled, false);
  assert.equal(mockSettings.translation.glossary_entries.length, SAMPLE_ENTRIES.length);
});

test('glossary entry builders generate unique non-empty IDs across batch imports and upserts', () => {
  const importedText = parseGlossaryTextImport('Alpha => Alfa\nBeta => Beta PL\nGamma => Gamma PL');
  assert.equal(importedText.length, 3);
  const textIds = new Set(importedText.map((e) => e.id));
  assert.equal(textIds.size, 3);
  for (const id of textIds) {
    assert.ok(id.startsWith('gloss-'));
  }

  const importedCsv = parseGlossaryCsv('source,target,notes\nOne,Jeden,N1\nTwo,Dwa,N2');
  assert.equal(importedCsv.length, 2);
  const csvIds = new Set(importedCsv.map((e) => e.id));
  assert.equal(csvIds.size, 2);
  for (const id of csvIds) {
    assert.ok(id.startsWith('gloss-csv-'));
  }

  const first = upsertGlossaryEntry([], { source: 'TermA', target: 'TlumA' });
  const second = upsertGlossaryEntry(first?.entries, { source: 'TermB', target: 'TlumB' });
  assert.ok(first && second);
  assert.notEqual(first.entry.id, second.entry.id);
  assert.ok(first.entry.id.startsWith('gloss-'));
  assert.ok(second.entry.id.startsWith('gloss-'));
});

test('createGlossaryEntry normalizes fields, respects options, and returns null on blanks', () => {
  assert.equal(createGlossaryEntry({ source: '  ', target: 'Cel' }), null);
  assert.equal(createGlossaryEntry({ source: 'Src', target: '  ' }), null);

  const built = createGlossaryEntry({
    source: '  Mana Potion  ',
    target: '  Mikstura Many  ',
    source_lang: 'English',
    target_lang: 'auto',
    case_sensitive: true,
    is_regex: false,
    notes: '   ',
    omitEmptyNotes: true,
  });
  assert.ok(built);
  assert.ok(built.id.startsWith('gloss-'));
  assert.equal(built.source, 'Mana Potion');
  assert.equal(built.target, 'Mikstura Many');
  assert.equal(built.source_lang, 'en');
  assert.equal(built.target_lang, '');
  assert.equal(built.case_sensitive, true);
  assert.equal(built.is_regex, false);
  assert.equal(built.enabled, true);
  assert.equal(built.notes, undefined);

  const explicit = createGlossaryEntry({
    id: 'custom-id',
    source: 'HP',
    target: 'PŻ',
    enabled: false,
    notes: '  stat  ',
  });
  assert.ok(explicit);
  assert.equal(explicit.id, 'custom-id');
  assert.equal(explicit.enabled, false);
  assert.equal(explicit.notes, 'stat');
});

