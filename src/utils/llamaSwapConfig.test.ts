import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLlamaSwapYaml } from './llamaSwapConfig.ts';

test('buildLlamaSwapYaml outputs loopback-only exclusive GPU group config', () => {
  const yaml = buildLlamaSwapYaml({
    llmModelName: 'qwen3-30b-a3b',
    idleUnloadSec: 180,
    audiocppPort: 8091,
  });
  assert.ok(yaml.includes('127.0.0.1:8091'));
  assert.ok(yaml.includes('globalTTL: 180'));
  assert.ok(yaml.includes('qwen3-30b-a3b'));
  assert.ok(yaml.includes('swap: true'));
  assert.ok(yaml.includes('exclusive: true'));
  assert.ok(!yaml.includes('0.0.0.0'));
});
