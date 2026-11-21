import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createChatThread,
  appendMessageToThread,
  searchChatThreads,
  buildExplainNuancePrompt,
  formatChatThreadAsMarkdown,
  loadPersistentChatThreads,
  scheduleSavePersistentChatThreads,
} from './chatSessions.ts';

test('createChatThread and appendMessageToThread auto-derive title on first user prompt', () => {
  const t1 = createChatThread({ channelId: 'chatgpt', provider: 'CustomLLM' });
  const updated = appendMessageToThread([t1], t1.id, {
    id: 'm1',
    sender: 'user',
    content: 'Explain the idiom 破釜沉舟 in wuxia novels',
    timestamp: '10:00:00',
  });

  assert.equal(updated[0].messages.length, 1);
  assert.ok(updated[0].title.includes('破釜沉舟'));
});

test('searchChatThreads matches across title, channel, and message body', () => {
  const t1 = appendMessageToThread(
    [createChatThread({ title: 'Wuxia Terms', channelId: 'donghua', provider: 'CustomLLM' })],
    'none',
    { id: 'x', sender: 'user', content: 'ignored', timestamp: '10:00' }
  )[0];
  const t2 = createChatThread({ title: 'Subtitle Check', channelId: 'chatgpt', provider: 'CustomLLM' });
  const threads = appendMessageToThread([t1, t2], t2.id, {
    id: 'm2',
    sender: 'assistant',
    content: 'Dragon shrine uses archaic register.',
    timestamp: '10:05',
  });

  const hits = searchChatThreads(threads, 'archaic dragon');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, t2.id);
});

test('buildExplainNuancePrompt and formatChatThreadAsMarkdown generate structured output', () => {
  const prompt = buildExplainNuancePrompt({
    id: 'req-1',
    sourceText: 'Ancient Dragon Shrine Gate',
    translatedText: 'Brama Starożytnej Świątyni Smoka',
    sourceLang: 'en',
    targetLang: 'pl',
    origin: 'ocr',
  });
  assert.ok(prompt.includes('OCR translation (en -> pl)'));
  assert.ok(prompt.includes('Ancient Dragon Shrine Gate'));
  assert.ok(prompt.includes('Brama Starożytnej Świątyni Smoka'));
  assert.ok(prompt.includes('Three alternative translations'));

  const thread = createChatThread({
    title: 'Nuance Analysis',
    channelId: 'chatgpt',
    provider: 'CustomLLM',
    initialMessages: [{ id: 'm1', sender: 'user', content: prompt, timestamp: '12:00' }],
  });
  const md = formatChatThreadAsMarkdown(thread);
  assert.ok(md.startsWith('# Nuance Analysis'));
  assert.ok(md.includes('### User (12:00)'));
});

test('persistent chat thread memory fallback round-trips cleanly', async () => {
  const thread = createChatThread({ title: 'Saved Session', channelId: 'grok', provider: 'Grok' });
  scheduleSavePersistentChatThreads([thread]);
  const loaded = await loadPersistentChatThreads();
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].title, 'Saved Session');
});
