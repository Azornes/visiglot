import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTextCleanupRules,
  BUILT_IN_CLEANUP_PRESETS,
  computeCleanupRulesFingerprint,
  createTextCleanupRule,
  validateCleanupPattern,
} from './textCleanupRules.ts';

test('validateCleanupPattern validates plain text and regex syntax safely', () => {
  assert.equal(validateCleanupPattern('', false).valid, false);
  assert.equal(validateCleanupPattern('[LB]', false).valid, true);
  assert.equal(validateCleanupPattern('<color=[^>]+>', true).valid, true);
  const bad = validateCleanupPattern('[unclosed(', true);
  assert.equal(bad.valid, false);
  assert.ok(bad.error && bad.error.length > 0);
});

test('applyTextCleanupRules executes pre and post rules independently in order', () => {
  const rules = [
    createTextCleanupRule({
      name: 'Strip rich tags',
      stage: 'pre',
      pattern: '<\\/?color[^>]*>',
      replacement: '',
      is_regex: true,
      case_sensitive: false,
    }),
    createTextCleanupRule({
      name: 'Strip button',
      stage: 'pre',
      pattern: '[LB] ',
      replacement: '',
      is_regex: false,
      case_sensitive: false,
    }),
    createTextCleanupRule({
      name: 'Fix post punctuation',
      stage: 'post',
      pattern: '!!+',
      replacement: '!',
      is_regex: true,
      case_sensitive: false,
    }),
  ];

  const pre = applyTextCleanupRules('<color=#ff0000>[lb] Critical Hit!!</color>', rules, 'pre', true);
  assert.equal(pre.text, 'Critical Hit!!');
  assert.equal(pre.appliedCount, 2);

  const post = applyTextCleanupRules('Trafienie krytyczne!!!', rules, 'post', true);
  assert.equal(post.text, 'Trafienie krytyczne!');
  assert.equal(post.appliedCount, 1);

  // Disabled master toggle returns original text unchanged
  const off = applyTextCleanupRules('<color=#fff>Hi</color>', rules, 'pre', false);
  assert.equal(off.text, '<color=#fff>Hi</color>');
  assert.equal(off.appliedCount, 0);
});

test('applyTextCleanupRules safely skips invalid regex rules and respects case sensitivity', () => {
  const rules = [
    createTextCleanupRule({
      stage: 'pre',
      pattern: '([broken',
      replacement: '',
      is_regex: true,
    }),
    createTextCleanupRule({
      stage: 'pre',
      pattern: 'HP',
      replacement: 'Health',
      is_regex: false,
      case_sensitive: true,
    }),
  ];

  const res = applyTextCleanupRules('hp and HP restored', rules, 'pre', true);
  assert.equal(res.text, 'hp and Health restored');
  assert.equal(res.appliedCount, 1);
});

test('built-in presets are all valid regex rules and fingerprint changes when rules toggle', () => {
  for (const preset of BUILT_IN_CLEANUP_PRESETS) {
    assert.equal(validateCleanupPattern(preset.pattern, preset.is_regex).valid, true);
  }

  const rule = createTextCleanupRule({
    stage: 'pre',
    pattern: '[A]',
    replacement: '',
    is_regex: false,
  });
  const fpOff = computeCleanupRulesFingerprint(false, [rule]);
  const fpOn = computeCleanupRulesFingerprint(true, [rule]);
  assert.equal(fpOff, 'cleanup:off');
  assert.notEqual(fpOff, fpOn);
});
