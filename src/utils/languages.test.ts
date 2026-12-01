import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeLanguageCode,
  normalizeOptionalLanguageCode,
  getLanguageDisplayName,
  formatLanguagePairLabel,
  toBcp47LanguageTag,
} from './languages.ts';

test('normalizeLanguageCode normalizes ISO codes, Polish/English names, ISO-3 codes, and defaults empty to pl', () => {
  assert.equal(normalizeLanguageCode(undefined), 'pl');
  assert.equal(normalizeLanguageCode(''), 'pl');
  assert.equal(normalizeLanguageCode('  Auto Detect '), 'auto');
  assert.equal(normalizeLanguageCode('wykryj'), 'auto');
  assert.equal(normalizeLanguageCode('Polish'), 'pl');
  assert.equal(normalizeLanguageCode('polski'), 'pl');
  assert.equal(normalizeLanguageCode('pl-PL'), 'pl');
  assert.equal(normalizeLanguageCode('English'), 'en');
  assert.equal(normalizeLanguageCode('en-US'), 'en');
  assert.equal(normalizeLanguageCode('Mandarin'), 'zh');
  assert.equal(normalizeLanguageCode('zh-CN'), 'zh');
  assert.equal(normalizeLanguageCode('jpn'), 'ja');
  assert.equal(normalizeLanguageCode('Deutsch'), 'de');
  assert.equal(normalizeLanguageCode('deu'), 'de');
  assert.equal(normalizeLanguageCode('pt-BR'), 'pt');
  assert.equal(normalizeLanguageCode('ces'), 'cs');
  assert.equal(normalizeLanguageCode('unknown-lang'), 'unknown-lang');
});

test('normalizeOptionalLanguageCode returns empty string for wildcards/empty and strips regional subtags', () => {
  assert.equal(normalizeOptionalLanguageCode(undefined), '');
  assert.equal(normalizeOptionalLanguageCode(''), '');
  assert.equal(normalizeOptionalLanguageCode('   '), '');
  assert.equal(normalizeOptionalLanguageCode('auto'), '');
  assert.equal(normalizeOptionalLanguageCode('AUTO'), '');
  assert.equal(normalizeOptionalLanguageCode('any'), '');
  assert.equal(normalizeOptionalLanguageCode('*'), '');
  assert.equal(normalizeOptionalLanguageCode('wykryj'), '');
  assert.equal(normalizeOptionalLanguageCode('Auto Detect'), '');
  assert.equal(normalizeOptionalLanguageCode('English'), 'en');
  assert.equal(normalizeOptionalLanguageCode('en_US'), 'en');
  assert.equal(normalizeOptionalLanguageCode('pl-PL'), 'pl');
  assert.equal(normalizeOptionalLanguageCode('pl_PL'), 'pl');
  assert.equal(normalizeOptionalLanguageCode('Deutsch'), 'de');
  assert.equal(normalizeOptionalLanguageCode('de-DE'), 'de');
  assert.equal(normalizeOptionalLanguageCode('de_AT'), 'de');
  assert.equal(normalizeOptionalLanguageCode('ja-JP'), 'ja');
  assert.equal(normalizeOptionalLanguageCode('zh_CN'), 'zh');
  assert.equal(normalizeOptionalLanguageCode('Czech'), 'cs');
  assert.equal(normalizeOptionalLanguageCode('xx-YY'), 'xx');
});

test('getLanguageDisplayName returns localized display name or Auto Detect', () => {
  assert.equal(getLanguageDisplayName('auto'), 'Auto Detect');
  assert.equal(getLanguageDisplayName('en'), 'Angielski');
  assert.equal(getLanguageDisplayName('pl'), 'Polski');
});

test('formatLanguagePairLabel formats short language pair labels', () => {
  assert.equal(formatLanguagePairLabel('auto', 'pl'), 'Auto → PL');
  assert.equal(formatLanguagePairLabel('zh', 'en'), 'Chiński → EN');
});

test('toBcp47LanguageTag maps canonical codes, regional tags, and auto fallback', () => {
  assert.equal(toBcp47LanguageTag('pl'), 'pl-PL');
  assert.equal(toBcp47LanguageTag('Polish'), 'pl-PL');
  assert.equal(toBcp47LanguageTag('zh'), 'zh-CN');
  assert.equal(toBcp47LanguageTag('en_gb'), 'en-GB');
  assert.equal(toBcp47LanguageTag('auto'), 'auto');
  assert.equal(toBcp47LanguageTag('auto', 'pl-PL'), 'pl-PL');
  assert.equal(toBcp47LanguageTag('', 'pl-PL'), 'pl-PL');
});
