import assert from 'node:assert/strict';
import test from 'node:test';
import { scanPrFile } from './pr-files.mjs';

test('flags unresolved git merge conflict markers', () => {
  const start = '<'.repeat(7) + ' HEAD';
  const mid = '='.repeat(7);
  const end = '>'.repeat(7) + ' feature';
  const findings = scanPrFile('docs/note.md', [start, 'ours', mid, 'theirs', end].join('\n'));
  assert.equal(findings.some((f) => f.rule === 'conflict-marker'), true);
});

test('does not flag standalone markdown setext underline', () => {
  const findings = scanPrFile('docs/note.md', 'Title\n=======\n\nBody text\n');
  assert.equal(findings.some((f) => f.rule === 'conflict-marker'), false);
});

test('flags hardcoded tokens on added lines', () => {
  const fake = 'gh' + 'p_' + 'a1b2c3d4e5f6g7h8i9j0k1l2';
  const findings = scanPrFile('docs/example.md', `token=${fake}\n`, {
    addedLines: [{ line: 1, text: `token=${fake}` }],
  });
  assert.equal(findings.some((f) => f.rule === 'secret'), true);
});

test('flags personal local filesystem paths on added lines', () => {
  const added = [{ line: 3, text: 'See C:\\Users\\Alice\\Desktop\\notes.txt' }];
  const findings = scanPrFile('docs/example.md', 'clean\n', { addedLines: added });
  assert.equal(findings.some((f) => f.rule === 'private-path'), true);
});

test('allows placeholder local filesystem paths', () => {
  const added = [{ line: 1, text: 'See C:\\Users\\<you>\\AppData\\Local\\Visiglot' }];
  const findings = scanPrFile('docs/example.md', 'clean\n', { addedLines: added });
  assert.equal(findings.some((f) => f.rule === 'private-path'), false);
});

test('validates changelog fragments strictly', () => {
  const bad = '### Bogus\n\n- Not a real section\n';
  const findings = scanPrFile('changes/bad.md', bad);
  assert.equal(findings.some((f) => f.rule === 'changelog-fragment'), true);

  const good = '### Fixed\n\n- **Example**: fixed a typo.\n';
  const okFindings = scanPrFile('changes/good.md', good);
  assert.equal(okFindings.length, 0);
});
