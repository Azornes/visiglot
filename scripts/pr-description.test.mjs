import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MARKER,
  SCREENSHOTS_LABEL,
  applyGate,
  evaluatePr,
  getVisibleFiles,
  isOutsideAuthor,
} from './pr-description.mjs';

const basePr = (overrides = {}) => ({
  number: 42,
  node_id: 'PR_kwDOtest',
  state: 'open',
  draft: false,
  author_association: 'FIRST_TIME_CONTRIBUTOR',
  user: { login: 'alice', type: 'User' },
  labels: [],
  body: [
    '## Summary (human-written)',
    'Fixes button alignment in compact view.',
    '## Verification',
    'Verified: npm test && npm run lint && npm run build on Windows 11',
    'Not verified: macOS build',
    '## AI Assistance',
    '- [x] No AI was used in this PR.',
  ].join('\n'),
  ...overrides,
});

test('isOutsideAuthor distinguishes bots, maintainers, and external contributors', () => {
  assert.equal(isOutsideAuthor(basePr()), true);
  assert.equal(isOutsideAuthor(basePr({ author_association: 'NONE' })), true);
  assert.equal(isOutsideAuthor(basePr({ author_association: 'OWNER' })), false);
  assert.equal(isOutsideAuthor(basePr({ author_association: 'COLLABORATOR' })), false);
  assert.equal(isOutsideAuthor(basePr({ user: { login: 'dependabot[bot]', type: 'Bot' }, author_association: 'NONE' })), false);
});

test('getVisibleFiles ignores unit tests under src/components', () => {
  const visible = getVisibleFiles([
    'src/components/ocr/OcrView.tsx',
    'src/components/ocr/ocrTaskQueue.test.ts',
    'src-tauri/src/main.rs',
    'src/i18n/locales/pl.json',
  ]);
  assert.deepEqual(visible, ['src/components/ocr/OcrView.tsx', 'src/i18n/locales/pl.json']);
});

test('evaluatePr skips bots and catches missing Verified/Not verified lines', () => {
  const botRes = evaluatePr(basePr({ user: { login: 'dependabot[bot]', type: 'Bot' } }), ['src/App.tsx']);
  assert.equal(botRes[0].rule, 'bot-skip');

  const missing = evaluatePr(basePr({ body: '<!-- Verified: fake comment -->\nHello' }), ['README.md']);
  const rules = missing.map((r) => r.rule);
  assert.ok(rules.includes('pr-verified'));
  assert.ok(rules.includes('pr-not-verified'));
  assert.ok(rules.includes('pr-ai-disclosure'));
});

test('evaluatePr requires screenshots or explicit reason for visible changes', () => {
  const fail = evaluatePr(basePr(), ['src/components/ocr/OcrView.tsx']);
  assert.ok(fail.some((r) => r.rule === 'pr-screenshots' && r.level === 'error'));

  const passImage = evaluatePr(
    basePr({
      body: `${basePr().body}\n\n![After](https://github.com/user-attachments/assets/abc-123)`,
    }),
    ['src/components/ocr/OcrView.tsx'],
  );
  assert.ok(!passImage.some((r) => r.rule === 'pr-screenshots'));

  const passNone = evaluatePr(
    basePr({ body: `${basePr().body}\n\nScreenshots: none (refactored internal helper only)` }),
    ['src/components/ocr/OcrView.tsx'],
  );
  assert.ok(!passNone.some((r) => r.rule === 'pr-screenshots'));
});

test('evaluatePr catches local paths, secrets, and invalid changelog fragments', () => {
  const fakeToken = `github_pat_${'x'.repeat(24)}`;
  const res = evaluatePr(
    basePr({ body: `${basePr().body}\nTested from C:\\Users\\Alice\\Visiglot with ${fakeToken}` }),
    ['changes/bad.md'],
    () => '### Bogus\n\n- nope\n',
  );
  const rules = res.map((r) => r.rule);
  assert.ok(rules.includes('pr-private-path'));
  assert.ok(rules.includes('pr-secret'));
  assert.ok(rules.includes('pr-changelog-fragment'));
});

test('applyGate drafts, labels, and comments once on missing screenshots then clears on pass', async () => {
  const calls = [];
  const fakeGh = {
    apply: true,
    comments: async () => [],
    createComment: async (_n, body) => calls.push(['comment', body]),
    editComment: async (_id, body) => calls.push(['edit', body]),
    ensureScreenshotsLabel: async () => calls.push(['ensureLabel']),
    addLabel: async () => calls.push(['addLabel']),
    removeLabel: async () => calls.push(['removeLabel']),
    convertToDraft: async () => calls.push(['draft']),
  };

  const pr = basePr();
  const files = ['src/components/ocr/OcrView.tsx'];
  await applyGate(fakeGh, pr, files, evaluatePr(pr, files), true);
  assert.deepEqual(
    calls.map((c) => c[0]),
    ['comment', 'ensureLabel', 'addLabel', 'draft'],
  );
  assert.ok(calls[0][1].includes(MARKER));

  const passCalls = [];
  const passGh = {
    ...fakeGh,
    comments: async () => [{ id: 7, user: { login: 'github-actions[bot]' }, body: calls[0][1] }],
    editComment: async (_id, body) => passCalls.push(['edit', body]),
    removeLabel: async () => passCalls.push(['removeLabel']),
  };
  const updatedPr = basePr({
    labels: [{ name: SCREENSHOTS_LABEL }],
    body: `${basePr().body}\nScreenshots: none (ARIA label only)`,
  });
  await applyGate(passGh, updatedPr, files, evaluatePr(updatedPr, files), true);
  assert.deepEqual(
    passCalls.map((c) => c[0]),
    ['removeLabel', 'edit'],
  );
});
