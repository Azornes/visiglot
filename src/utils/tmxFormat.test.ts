import test from 'node:test';
import assert from 'node:assert/strict';
import {
  serializeTranslationMemoryToTmx,
  parseTmxToTranslationMemory,
} from './tmxFormat.ts';
import {
  TranslationMemoryCache,
  computeGlossaryFingerprint,
  type TranslationMemoryEntry,
} from './translationMemory.ts';

test('TMX round-trip preserves XML special characters, languages, provider, and hit counts', () => {
  const sample: TranslationMemoryEntry[] = [
    {
      key: 'en|pl|googlefree|no-gloss::press <e> & "hold" to open \'chest\'',
      contextKey: 'en|pl|googlefree|no-gloss',
      sourceText: 'Press <E> & "hold" to open \'Chest\'',
      normalizedSource: 'press <e> & "hold" to open \'chest\'',
      translatedText: 'Naciśnij <E> i "przytrzymaj", aby otworzyć \'Skrzynię\'',
      sourceLang: 'en',
      targetLang: 'pl',
      provider: 'GoogleFree',
      updatedAt: 2000,
      hits: 7,
    },
    {
      key: 'ja|en|deepl|no-gloss::炎の剣',
      contextKey: 'ja|en|deepl|no-gloss',
      sourceText: '炎の剣',
      normalizedSource: '炎の剣',
      translatedText: 'Flame Sword',
      sourceLang: 'ja',
      targetLang: 'en',
      provider: 'DeepL',
      updatedAt: 2000,
      hits: 3,
    },
  ];

  const xml = serializeTranslationMemoryToTmx(sample);
  assert.ok(xml.includes('<tmx version="1.4">'));
  assert.ok(xml.includes('&lt;E&gt; &amp; &quot;hold&quot;'));

  const parsed = parseTmxToTranslationMemory(xml);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].sourceText, sample[0].sourceText);
  assert.equal(parsed[0].translatedText, sample[0].translatedText);
  assert.equal(parsed[0].provider, 'GoogleFree');
  assert.equal(parsed[0].hits, 7);
  assert.equal(parsed[1].sourceText, '炎の剣');
  assert.equal(parsed[1].translatedText, 'Flame Sword');
  assert.equal(parsed[1].sourceLang, 'ja');
  assert.equal(parsed[1].targetLang, 'en');
});

test('parseTmxToTranslationMemory handles third-party TMX with inline formatting tags and ignores incomplete TUs', () => {
  const externalTmx = `<?xml version="1.0"?>
<tmx version="1.4">
  <body>
    <tu>
      <tuv lang="en-US"><seg>Hello <ph id="1"/>world!</seg></tuv>
      <tuv lang="pl-PL"><seg>Witaj świecie!</seg></tuv>
    </tu>
    <tu>
      <tuv xml:lang="en"><seg>Only one side</seg></tuv>
    </tu>
  </body>
</tmx>`;

  const parsed = parseTmxToTranslationMemory(externalTmx, 'ImportedTMX');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].sourceText, 'Hello world!');
  assert.equal(parsed[0].translatedText, 'Witaj świecie!');
  assert.equal(parsed[0].provider, 'ImportedTMX');
});

test('TMX entries parsed by parseTmxToTranslationMemory match TranslationMemoryCache.lookup()', () => {
  const sourceTm = new TranslationMemoryCache({ persistToStorage: false });
  const fp = computeGlossaryFingerprint(false, []);
  sourceTm.record({
    text: 'Press <E> & "hold", please!',
    translatedText: 'Naciśnij <E> i "przytrzymaj", proszę!',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'GoogleFree',
    glossaryFingerprint: fp,
  });

  const xml = serializeTranslationMemoryToTmx(sourceTm.exportEntries());
  const parsed = parseTmxToTranslationMemory(xml);
  assert.equal(parsed.length, 1);

  const targetTm = new TranslationMemoryCache({ persistToStorage: false });
  assert.equal(targetTm.importEntries(parsed), 1);

  const hit = targetTm.lookup({
    text: 'Press <E> & "hold", please!',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'GoogleFree',
    glossaryFingerprint: fp,
  });
  assert.ok(hit, 'Expected exact lookup hit for imported TMX entry');
  assert.equal(hit.matchType, 'exact');
  assert.equal(hit.entry.translatedText, 'Naciśnij <E> i "przytrzymaj", proszę!');
});

