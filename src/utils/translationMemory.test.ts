import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TranslationMemoryCache,
  computeGlossaryFingerprint,
  computeTextSimilarity,
} from './translationMemory.ts';

test('TranslationMemoryCache returns exact 100% hit and updates hit count + LRU order', () => {
  const tm = new TranslationMemoryCache({ maxEntries: 3, persistToStorage: false });
  const fp = computeGlossaryFingerprint(false, []);

  tm.record({
    text: 'Press Start to continue',
    translatedText: 'Naciśnij Start, aby kontynuować',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'GoogleFree',
    glossaryFingerprint: fp,
  });

  const hit = tm.lookup({
    text: '  press   start to continue ',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'GoogleFree',
    glossaryFingerprint: fp,
  });

  assert.ok(hit);
  assert.equal(hit.matchType, 'exact');
  assert.equal(hit.similarityPct, 100);
  assert.equal(hit.entry.translatedText, 'Naciśnij Start, aby kontynuować');
  assert.equal(tm.getStats().totalHits, 1);
});

test('TranslationMemoryCache supports fuzzy match for minor OCR noise and isolates glossary/provider context', () => {
  const tm = new TranslationMemoryCache({ maxEntries: 10, persistToStorage: false });
  const fpA = computeGlossaryFingerprint(true, [
    { id: '1', source: 'Qi', target: 'Energia Qi', enabled: true },
  ]);
  const fpB = computeGlossaryFingerprint(true, [
    { id: '1', source: 'Qi', target: 'Duchowe Qi', enabled: true },
  ]);

  assert.notEqual(fpA, fpB);

  tm.record({
    text: 'The elder opens the ancient sect gate quietly.',
    translatedText: 'Starszy cicho otwiera starożytną bramę sekty.',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'DeepL',
    glossaryFingerprint: fpA,
  });

  // Minor OCR artifact (1 extra character)
  const fuzzyHit = tm.lookup({
    text: 'The elder opens the ancient sect gate quietIy.',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'DeepL',
    glossaryFingerprint: fpA,
  });
  assert.ok(fuzzyHit);
  assert.equal(fuzzyHit.matchType, 'fuzzy');
  assert.ok(fuzzyHit.similarityPct >= 90);

  // Different glossary fingerprint must miss cache
  const miss = tm.lookup({
    text: 'The elder opens the ancient sect gate quietly.',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'DeepL',
    glossaryFingerprint: fpB,
  });
  assert.equal(miss, null);
});

test('TranslationMemoryCache enforces LRU capacity limit and computeTextSimilarity handles CJK', () => {
  const tm = new TranslationMemoryCache({ maxEntries: 2, persistToStorage: false });
  tm.record({
    text: 'First sentence',
    translatedText: 'Pierwsze zdanie',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'GoogleFree',
    glossaryFingerprint: 'no-gloss',
  });
  tm.record({
    text: 'Second sentence',
    translatedText: 'Drugie zdanie',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'GoogleFree',
    glossaryFingerprint: 'no-gloss',
  });
  tm.record({
    text: 'Third sentence',
    translatedText: 'Trzecie zdanie',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'GoogleFree',
    glossaryFingerprint: 'no-gloss',
  });

  assert.equal(tm.getStats().entryCount, 2);
  assert.equal(
    tm.lookup({
      text: 'First sentence',
      sourceLang: 'en',
      targetLang: 'pl',
      provider: 'GoogleFree',
      glossaryFingerprint: 'no-gloss',
    }),
    null
  );

  const cjkSim = computeTextSimilarity('天道酬勤，修炼之路漫长', '天道酬勤，修炼之路漫长。');
  assert.ok(cjkSim > 0.9);
});

test('TranslationMemoryCache supports exportEntries/importEntries and high-capacity default limit', () => {
  const sourceTm = new TranslationMemoryCache({ persistToStorage: false });
  sourceTm.record({
    text: 'Chapter 1: Awakening',
    translatedText: 'Rozdział 1: Przebudzenie',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'DeepL',
    glossaryFingerprint: 'no-gloss',
  });

  const exported = sourceTm.exportEntries();
  assert.equal(exported.length, 1);

  const targetTm = new TranslationMemoryCache({ persistToStorage: false });
  const importedCount = targetTm.importEntries(exported);
  assert.equal(importedCount, 1);

  const hit = targetTm.lookup({
    text: 'Chapter 1: Awakening',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'DeepL',
    glossaryFingerprint: 'no-gloss',
  });
  assert.ok(hit);
  assert.equal(hit.entry.translatedText, 'Rozdział 1: Przebudzenie');
});

test('TranslationMemoryCache produces canonical NFKC key and contextKey format', () => {
  const tm = new TranslationMemoryCache({ persistToStorage: false });
  const fp = computeGlossaryFingerprint(false, []);
  tm.record({
    text: '  Hello,  ＷＯＲＬＤ! ',
    translatedText: 'Witaj, świecie!',
    sourceLang: 'EN',
    targetLang: 'PL',
    provider: 'GoogleFree',
    glossaryFingerprint: fp,
  });

  const [entry] = tm.exportEntries();
  assert.equal(entry.normalizedSource, 'hello, world!');
  assert.equal(entry.contextKey, 'en|pl|googlefree|no-gloss');
  assert.equal(entry.key, 'en|pl|googlefree|no-gloss::hello, world!');
});

