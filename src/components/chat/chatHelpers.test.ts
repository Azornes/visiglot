import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseChatMessageSegments,
  resolveChatProvider,
  buildGlossaryEnrichedChatPrompt,
} from './chatHelpers.ts';

test('parseChatMessageSegments separates fenced code blocks, inline code, and plain text', () => {
  const input = 'Use `t("key")` here:\n```ts\nconst x = 1;\n```\nDone.';
  const segments = parseChatMessageSegments(input);
  assert.deepEqual(segments, [
    { kind: 'text', text: 'Use ' },
    { kind: 'inline-code', code: 't("key")' },
    { kind: 'text', text: ' here:\n' },
    { kind: 'code-block', lang: 'ts', code: 'const x = 1;\n' },
    { kind: 'text', text: '\nDone.' },
  ]);
});

test('resolveChatProvider preserves CustomLLM for LLM channels and channel provider otherwise', () => {
  assert.equal(resolveChatProvider('CustomLLM', 'GoogleFree'), 'CustomLLM');
  assert.equal(resolveChatProvider('Grok', 'GoogleFree'), 'Grok');
});

test('buildGlossaryEnrichedChatPrompt injects matching glossary terms only when enabled', () => {
  const entries = [
    { id: '1', source: 'Dao', target: 'Droga Dao', enabled: true },
  ];
  assert.equal(
    buildGlossaryEnrichedChatPrompt('Explain Dao', false, entries),
    'Explain Dao'
  );
  const enriched = buildGlossaryEnrichedChatPrompt('Explain Dao', true, entries);
  assert.ok(enriched.includes('"Dao" => "Droga Dao"'));
});
