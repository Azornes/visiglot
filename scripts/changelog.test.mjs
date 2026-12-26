import assert from 'node:assert/strict';
import test from 'node:test';
import { formatUnreleased, isFragmentPath, parseFragment, sanitizeSlug } from './changelog.mjs';

test('isFragmentPath recognizes changelog fragments and ignores README', () => {
  assert.equal(isFragmentPath('changes/fix-ocr.md'), true);
  assert.equal(isFragmentPath('changes\\fix-ocr.md'), true);
  assert.equal(isFragmentPath('changes/README.md'), false);
  assert.equal(isFragmentPath('changes/readme.md'), false);
  assert.equal(isFragmentPath('changes/nested/file.md'), false);
  assert.equal(isFragmentPath('docs/notes.md'), false);
});

test('sanitizeSlug normalizes branch names cleanly', () => {
  assert.equal(sanitizeSlug('fix/RTL Overlay Bug!'), 'fix-rtl-overlay-bug');
  assert.equal(sanitizeSlug('   '), 'change');
  assert.equal(sanitizeSlug('feat/audio_v2.1'), 'feat-audio_v2.1');
});

test('parseFragment accepts valid single-section fragment with continuation line', () => {
  const res = parseFragment(
    '### Fixed\n\n- **Overlay wrap**: fixes clipped Arabic text\n  inside compact popups.\n',
    'changes/fix-rtl.md',
  );
  assert.equal(res.valid, true);
  assert.equal(res.section, 'Fixed');
  assert.deepEqual(res.entries, ['**Overlay wrap**: fixes clipped Arabic text inside compact popups.']);
  assert.deepEqual(res.errors, []);
});

test('parseFragment rejects invalid heading, multiple headings, and empty entries', () => {
  assert.equal(parseFragment('### Misc\n\n- Something\n').valid, false);
  assert.equal(parseFragment('### Fixed\n- One\n### Added\n- Two\n').valid, false);
  assert.equal(parseFragment('### Added\n\n- \n').valid, false);
  assert.equal(parseFragment('### Added\n\nplain text without bullet\n').valid, false);
});

test('parseFragment rejects merge conflict markers and secret-shaped tokens', () => {
  const conflict = parseFragment('### Fixed\n<<<<<<< HEAD\n- a\n=======\n- b\n>>>>>>> main\n');
  assert.equal(conflict.valid, false);
  assert.ok(conflict.errors.some((e) => e.includes('conflict')));

  const fakeToken = `ghp_${'A'.repeat(28)}`;
  const leaked = parseFragment(`### Security\n\n- rotated ${fakeToken}\n`);
  assert.equal(leaked.valid, false);
  assert.ok(leaked.errors.some((e) => e.includes('secret')));
});

test('formatUnreleased groups sections in canonical Keep a Changelog order', () => {
  const output = formatUnreleased([
    parseFragment('### Fixed\n\n- Fix B\n'),
    parseFragment('### Added\n\n- Feature A\n'),
  ]);
  assert.equal(output, '### Added\n\n- Feature A\n\n### Fixed\n\n- Fix B');
  assert.equal(formatUnreleased([]), '_No unreleased changelog fragments._');
});
