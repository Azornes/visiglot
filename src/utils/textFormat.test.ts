import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeRegExp, escapeCsvCell } from './textFormat.ts';

test('escapeRegExp escapes all regex metacharacters cleanly', () => {
  const literal = 'a.b*c+d?^e$f{1}(g)|[h]\\i';
  const escaped = escapeRegExp(literal);
  const re = new RegExp(`^${escaped}$`);
  assert.equal(re.test(literal), true);
  assert.equal(re.test('axb*c+d?^e$f{1}(g)|[h]\\i'), false);
});

test('escapeCsvCell handles RFC 4180 quoting, CRLF normalization, and optional trim', () => {
  assert.equal(escapeCsvCell('plain'), 'plain');
  assert.equal(escapeCsvCell('  keep spaces  '), '  keep spaces  ');
  assert.equal(escapeCsvCell('  trimmed  ', { trim: true }), 'trimmed');
  assert.equal(escapeCsvCell('hello, "world"'), '"hello, ""world"""');
  assert.equal(escapeCsvCell('line1\r\nline2'), '"line1\nline2"');
  assert.equal(escapeCsvCell('raw\rcr'), '"raw\rcr"');
});
