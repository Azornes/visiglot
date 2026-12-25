import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exportPronunciationRulesJson,
  exportPronunciationRulesPls,
  mergePronunciationRules,
  parsePronunciationRulesImport,
} from './pronunciationLexicon.ts';

test('pronunciationLexicon round-trips JSON and W3C PLS XML safely', () => {
  const rules = [
    { id: '1', term: 'C++', spoken: 'C plus plus', is_regex: false, case_sensitive: false, enabled: true },
    { id: '2', term: 'AT&T', spoken: 'ej ti end ti', is_regex: false, case_sensitive: true, enabled: true },
    { id: '3', term: '\\bAI\\b', spoken: 'ej aj', is_regex: true, case_sensitive: true, enabled: true },
    { id: '4', term: 'disabled', spoken: 'nope', is_regex: false, case_sensitive: false, enabled: false },
  ];

  const json = exportPronunciationRulesJson(rules);
  const fromJson = parsePronunciationRulesImport(json);
  assert.equal(fromJson.length, 4);
  assert.equal(fromJson[0].term, 'C++');
  assert.equal(fromJson[2].is_regex, true);
  assert.equal(fromJson[3].enabled, false);

  const pls = exportPronunciationRulesPls(rules, 'pl-PL');
  assert.ok(pls.includes('<grapheme>AT&amp;T</grapheme>'));
  assert.ok(!pls.includes('disabled'));
  assert.ok(!pls.includes('\\bAI\\b'));

  const fromPls = parsePronunciationRulesImport(pls);
  assert.equal(fromPls.length, 2);
  assert.equal(fromPls[0].term, 'C++');
  assert.equal(fromPls[1].term, 'AT&T');

  const merged = mergePronunciationRules(rules, [
    ...fromPls,
    { id: '5', term: 'Visiglot', spoken: 'Wiziglot', is_regex: false, case_sensitive: false, enabled: true },
  ]);
  assert.equal(merged.length, 5);
  assert.equal(merged[4].term, 'Visiglot');
});

test('parsePronunciationRulesImport ignores invalid payloads cleanly', () => {
  assert.deepEqual(parsePronunciationRulesImport(''), []);
  assert.deepEqual(parsePronunciationRulesImport('{broken json'), []);
});
