import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLlmTranslatorProvider,
  RollingContextBuffer,
  ProviderFailoverChain,
} from './translationResilience.ts';

test('isLlmTranslatorProvider identifies LLM engines vs standard MT engines', () => {
  assert.equal(isLlmTranslatorProvider('OpenAI'), true);
  assert.equal(isLlmTranslatorProvider('CustomLLM'), true);
  assert.equal(isLlmTranslatorProvider('claude-3-5-sonnet'), true);
  assert.equal(isLlmTranslatorProvider('gemini-2.5-flash'), true);
  assert.equal(isLlmTranslatorProvider('hy_mt3'), true);
  assert.equal(isLlmTranslatorProvider('Hy-MT3-7B'), true);
  assert.equal(isLlmTranslatorProvider('GoogleFree'), false);
  assert.equal(isLlmTranslatorProvider('DeepL'), false);
});

test('RollingContextBuffer keeps bounded recent turns, deduplicates consecutive turns, and builds LLM prompt block', () => {
  const buf = new RollingContextBuffer(3);
  buf.push({ source: 'Hello', translated: 'Cześć', sourceLang: 'en', targetLang: 'pl' });
  buf.push({ source: 'Hello', translated: 'Cześć', sourceLang: 'en', targetLang: 'pl' }); // duplicate skipped
  buf.push({ source: 'Who are you?', translated: 'Kim jesteś?', sourceLang: 'en', targetLang: 'pl' });
  buf.push({ source: 'I am Aria.', translated: 'Jestem Aria.', sourceLang: 'en', targetLang: 'pl' });
  buf.push({ source: 'Follow me.', translated: 'Chodź za mną.', sourceLang: 'en', targetLang: 'pl' });

  assert.equal(buf.size(), 3);
  const recent = buf.getRecent('en', 'pl');
  assert.equal(recent.length, 3);
  assert.equal(recent[0].source, 'Who are you?');
  assert.equal(recent[2].source, 'Follow me.');

  const prompt = buf.buildPromptBlock('en', 'pl');
  assert.ok(prompt.includes('Previous dialogue context'));
  assert.ok(prompt.includes('"I am Aria." => "Jestem Aria."'));

  buf.clear();
  assert.equal(buf.size(), 0);
  assert.equal(buf.buildPromptBlock('en', 'pl'), '');
});

test('ProviderFailoverChain falls back on primary error, trips circuit breaker, and recovers after cooldown', async () => {
  const chain = new ProviderFailoverChain({ baseCooldownMs: 10_000, maxCooldownMs: 60_000 });
  const calls: string[] = [];

  // Attempt 1: DeepL fails, falls back to GoogleFree
  const res1 = await chain.execute({
    primaryProvider: 'DeepL',
    fallbackProviders: ['GoogleFree'],
    nowMs: 1_000,
    translateFn: async (provider) => {
      calls.push(provider);
      if (provider === 'DeepL') throw new Error('HTTP 429 quota exceeded');
      return 'Przetłumaczony tekst';
    },
  });

  assert.equal(res1.providerUsed, 'GoogleFree');
  assert.equal(res1.fellBackFrom, 'DeepL');
  assert.equal(res1.text, 'Przetłumaczony tekst');
  assert.deepEqual(calls, ['DeepL', 'GoogleFree']);
  assert.equal(chain.isCoolingDown('DeepL', 5_000), true);

  // Attempt 2 during cooldown: DeepL skipped by circuit breaker, goes directly to GoogleFree
  calls.length = 0;
  const res2 = await chain.execute({
    primaryProvider: 'DeepL',
    fallbackProviders: ['GoogleFree'],
    nowMs: 5_000,
    translateFn: async (provider) => {
      calls.push(provider);
      return 'Drugi tekst';
    },
  });
  assert.equal(res2.providerUsed, 'GoogleFree');
  assert.deepEqual(calls, ['GoogleFree']);
  assert.equal(res2.attempts.some((a) => a.provider === 'DeepL' && a.skippedByCircuitBreaker), true);

  // Attempt 3 after cooldown expires: DeepL retried and succeeds, clearing breaker
  calls.length = 0;
  const res3 = await chain.execute({
    primaryProvider: 'DeepL',
    fallbackProviders: ['GoogleFree'],
    nowMs: 15_000,
    translateFn: async (provider) => {
      calls.push(provider);
      return 'Odzyskane DeepL';
    },
  });
  assert.equal(res3.providerUsed, 'DeepL');
  assert.equal(res3.fellBackFrom, null);
  assert.deepEqual(calls, ['DeepL']);
  assert.equal(chain.isCoolingDown('DeepL', 15_000), false);
});
