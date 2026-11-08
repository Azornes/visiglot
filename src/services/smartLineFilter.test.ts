import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldSkipLineTranslation,
  translateUiKeyword,
  translateLineSmart,
  isPolishProseText,
  isPureHandleOrIdentifier,
  isPolishUiBreadcrumb,
  isPunctuationOrNumberOnly,
} from './smartLineFilter.ts';

test('isPolishProseText detects typical Polish prose and keywords', () => {
  assert.equal(isPolishProseText('to jest bardzo wazne'), true);
  assert.equal(isPolishProseText('sezon 2 oraz premiera w kinach'), true);
  assert.equal(isPolishProseText('the quick brown fox'), false);
});

test('isPureHandleOrIdentifier detects code paths, handles, and identifiers', () => {
  assert.equal(isPureHandleOrIdentifier('r/rust'), true);
  assert.equal(isPureHandleOrIdentifier('u/john_doe'), true);
  assert.equal(isPureHandleOrIdentifier('@antigravity'), true);
  assert.equal(isPureHandleOrIdentifier('https://github.com/tauri-apps/tauri'), true);
  assert.equal(isPureHandleOrIdentifier('src/components/ocr/OcrView.tsx'), true);
  assert.equal(isPureHandleOrIdentifier('v1.2.3'), true);
  assert.equal(isPureHandleOrIdentifier('DEPLOY_API_TOKEN'), true);
  assert.equal(isPureHandleOrIdentifier('schemaVersion'), true);
  assert.equal(isPureHandleOrIdentifier('web-server-factory'), true);
  assert.equal(isPureHandleOrIdentifier('This is a normal English sentence.'), false);
});

test('isPolishUiBreadcrumb detects search and UI navigation markers', () => {
  assert.equal(isPolishUiBreadcrumb('tłumaczenie strony'), true);
  assert.equal(isPolishUiBreadcrumb('więcej wyników'), true);
  assert.equal(isPolishUiBreadcrumb('wyświetl wszystkie'), true);
  assert.equal(isPolishUiBreadcrumb('34 tys. wyświetleń'), true);
  assert.equal(isPolishUiBreadcrumb('Random english text'), false);
});

test('isPunctuationOrNumberOnly detects timestamps, durations and non-letter lines', () => {
  assert.equal(isPunctuationOrNumberOnly('12:45:00'), true);
  assert.equal(isPunctuationOrNumberOnly('2024-05-12 14:30'), true);
  assert.equal(isPunctuationOrNumberOnly('---'), true);
  assert.equal(isPunctuationOrNumberOnly('12345'), true);
  assert.equal(isPunctuationOrNumberOnly('Hello 123'), false);
});

test('shouldSkipLineTranslation skips translation when target is Polish and text already Polish', () => {
  assert.equal(shouldSkipLineTranslation('Zażółć gęślą jaźń', 'pl'), true);
  assert.equal(shouldSkipLineTranslation('to jest roboty i pracy', 'pl'), true);
  assert.equal(shouldSkipLineTranslation('Hello world from here', 'pl'), false);
});

test('shouldSkipLineTranslation skips code handles and file paths', () => {
  assert.equal(shouldSkipLineTranslation('crates/plugins/windows_ocr', 'pl'), true);
  assert.equal(shouldSkipLineTranslation('r/AskReddit', 'pl'), true);
});

test('translateUiKeyword returns mapped developer UI terms', () => {
  assert.equal(translateUiKeyword('issues', 'pl'), 'Zgłoszenia');
  assert.equal(translateUiKeyword('pull requests', 'pl'), 'Pull requesty');
  assert.equal(translateUiKeyword('stars 42k', 'pl'), 'Gwiazdki 42k');
  assert.equal(translateUiKeyword('new issue', 'pl'), 'Nowe zgłoszenie');
  assert.equal(translateUiKeyword('unknown word here', 'pl'), null);
});

test('translateLineSmart handles bypasses, dictionary keywords and calls translator for prose', async () => {
  let callCount = 0;
  const mockTranslate = async (text: string) => {
    callCount++;
    return `[PL] ${text}`;
  };

  // 1. Skipped handle
  const resHandle = await translateLineSmart('r/gaming', 'en', 'pl', mockTranslate);
  assert.equal(resHandle, 'r/gaming');
  assert.equal(callCount, 0);

  // 2. UI Dictionary keyword
  const resKeyword = await translateLineSmart('releases', 'en', 'pl', mockTranslate);
  assert.equal(resKeyword, 'Wydania');
  assert.equal(callCount, 0);

  // 3. Handle prefix followed by text
  const resPrefix = await translateLineSmart('r/rust Welcome new developers', 'en', 'pl', mockTranslate);
  assert.equal(resPrefix, 'r/rust [PL] Welcome new developers');
  assert.equal(callCount, 1);

  // 4. Regular sentence
  const resSentence = await translateLineSmart('Click here to submit', 'en', 'pl', mockTranslate);
  assert.equal(resSentence, '[PL] Click here to submit');
  assert.equal(callCount, 2);
});
