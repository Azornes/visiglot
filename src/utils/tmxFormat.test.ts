import test from 'node:test';
import assert from 'node:assert/strict';
import {
  serializeTranslationMemoryToTmx,
  parseTmxToTranslationMemory,
} from './tmxFormat.ts';
import type { TranslationMemoryEntry } from './translationMemory.ts';

test('TMX round-trip preserves XML special characters, languages, provider, and hit counts', () => {
  const sample: TranslationMemoryEntry[] = [
    {
      key: 'en|pl|googlefree||press e to open chest',
      sourceText: 'Press <E> & "hold" to open \'Chest\'',
      normalizedSource: 'press e to open chest',
      translatedText: 'Naciśnij <E> i "przytrzymaj", aby otworzyć \'Skrzynię\'',
      sourceLang: 'en',
      targetLang: 'pl',
      provider: 'GoogleFree',
      glossaryFingerprint: '',
      createdAt: 1000,
      lastUsedAt: 2000,
      hits: 7,
    },
    {
      key: 'ja|en|deepl||炎の剣',
      sourceText: '炎の剣',
      normalizedSource: '炎の剣',
      translatedText: 'Flame Sword',
      sourceLang: 'ja',
      targetLang: 'en',
      provider: 'DeepL',
      glossaryFingerprint: '',
      createdAt: 1000,
      lastUsedAt: 2000,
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
