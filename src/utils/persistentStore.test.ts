import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateStableId,
  searchHistoryEntries,
  loadPersistentHistory,
  scheduleSavePersistentHistory,
  clearPersistentHistory,
  type PersistentHistoryItem,
} from './persistentStore.ts';

function makeHistoryItem(overrides: Partial<PersistentHistoryItem> & { id: string }): PersistentHistoryItem {
  return {
    id: overrides.id,
    timestamp: overrides.timestamp ?? '2026-01-01 12:00:00',
    type: overrides.type ?? 'ocr',
    source_text: overrides.source_text ?? 'Ancient Sword',
    translated_text: overrides.translated_text ?? 'Starożytny Miecz',
    provider: overrides.provider ?? 'DeepL',
    source_lang: overrides.source_lang ?? 'en',
    target_lang: overrides.target_lang ?? 'pl',
    tags: overrides.tags,
    thumbnail_base64: overrides.thumbnail_base64,
  };
}

test('generateStableId produces unique prefixed UUID strings', () => {
  const a = generateStableId('hist');
  const b = generateStableId('hist');
  assert.ok(a.startsWith('hist-'));
  assert.ok(b.startsWith('hist-'));
  assert.notEqual(a, b);
});

test('searchHistoryEntries supports multi-token matching across source, translation, provider, and tags', () => {
  const items: PersistentHistoryItem[] = [
    makeHistoryItem({
      id: '1',
      source_text: 'Dragon Spirit Sword',
      translated_text: 'Smoczy Miecz Ducha',
      provider: 'DeepL',
      tags: ['rpg', 'boss'],
    }),
    makeHistoryItem({
      id: '2',
      source_text: 'Healing Potion',
      translated_text: 'Mikstura Leczenia',
      provider: 'GoogleFree',
      tags: ['consumable'],
    }),
  ];

  const multiToken = searchHistoryEntries(items, 'deepl boss miecz');
  assert.equal(multiToken.length, 1);
  assert.equal(multiToken[0].id, '1');

  const noMatch = searchHistoryEntries(items, 'deepl potion');
  assert.equal(noMatch.length, 0);
});

test('loadPersistentHistory and scheduleSavePersistentHistory preserve thumbnails in memory fallback cleanly', async () => {
  await clearPersistentHistory();
  const sample = [
    makeHistoryItem({
      id: 'h1',
      thumbnail_base64: 'data:image/jpeg;base64,abc123',
    }),
  ];
  scheduleSavePersistentHistory(sample);
  const loaded = await loadPersistentHistory();
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].thumbnail_base64, 'data:image/jpeg;base64,abc123');
  await clearPersistentHistory();
});
