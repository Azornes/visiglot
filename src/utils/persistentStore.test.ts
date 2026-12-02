import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateStableId,
  searchHistoryEntries,
  loadPersistentHistory,
  scheduleSavePersistentHistory,
  clearPersistentHistory,
  loadPersistentTmEntries,
  scheduleSavePersistentTmEntries,
  clearPersistentTmEntries,
  readLocalStorageString,
  writeLocalStorageString,
  readLocalStorageBoolean,
  writeLocalStorageBoolean,
  readLocalStorageJson,
  writeLocalStorageJson,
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

test('loadPersistentTmEntries, scheduleSavePersistentTmEntries, and clearPersistentTmEntries work cleanly', async () => {
  await clearPersistentTmEntries();
  assert.equal(await loadPersistentTmEntries<{ id: string }>(), null);

  scheduleSavePersistentTmEntries([{ id: 'tm-1' }, { id: 'tm-2' }]);
  const loaded = await loadPersistentTmEntries<{ id: string }>();
  assert.deepEqual(loaded, [{ id: 'tm-1' }, { id: 'tm-2' }]);

  await clearPersistentTmEntries();
  assert.equal(await loadPersistentTmEntries<{ id: string }>(), null);
});

test('persistent history writes lightweight mirror without thumbnail_base64 to localStorage and migrates legacy data', async () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };

  try {
    await clearPersistentHistory();
    store.set(
      'ocr_translator_history',
      JSON.stringify([makeHistoryItem({ id: 'legacy-1', source_text: 'Legacy Sword' })])
    );
    const migrated = await loadPersistentHistory();
    assert.equal(migrated.length, 1);
    assert.equal(migrated[0].id, 'legacy-1');

    scheduleSavePersistentHistory([
      makeHistoryItem({ id: 'h-thumb', thumbnail_base64: 'data:image/jpeg;base64,big' }),
    ]);
    await new Promise((r) => setTimeout(r, 230));
    const mirrored = JSON.parse(store.get('visiglot_history') || '[]') as PersistentHistoryItem[];
    assert.equal(mirrored.length, 1);
    assert.equal(mirrored[0].id, 'h-thumb');
    assert.equal(mirrored[0].thumbnail_base64, undefined);

    await clearPersistentHistory();
    assert.equal(store.get('visiglot_history'), undefined);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('localStorage preference helpers handle strings, booleans (binary & boolean), JSON, and throwing storage safely', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };

  try {
    assert.equal(readLocalStorageString('missing'), null);
    assert.equal(writeLocalStorageString('k-str', 'abc'), true);
    assert.equal(readLocalStorageString('k-str'), 'abc');
    assert.equal(writeLocalStorageString('k-str', null), true);
    assert.equal(readLocalStorageString('k-str'), null);

    assert.equal(readLocalStorageBoolean('k-bin', false, 'binary'), false);
    assert.equal(writeLocalStorageBoolean('k-bin', true, 'binary'), true);
    assert.equal(store.get('k-bin'), '1');
    assert.equal(readLocalStorageBoolean('k-bin', false, 'binary'), true);
    assert.equal(writeLocalStorageBoolean('k-bin', false, 'binary'), true);
    assert.equal(store.get('k-bin'), '0');
    assert.equal(readLocalStorageBoolean('k-bin', true, 'binary'), false);

    assert.equal(readLocalStorageBoolean('k-bool', true, 'boolean'), true);
    assert.equal(writeLocalStorageBoolean('k-bool', false, 'boolean'), true);
    assert.equal(store.get('k-bool'), 'false');
    assert.equal(readLocalStorageBoolean('k-bool', true, 'boolean'), false);

    assert.equal(writeLocalStorageJson('k-json', { count: 2, tags: ['a'] }), true);
    assert.deepEqual(readLocalStorageJson('k-json'), { count: 2, tags: ['a'] });
    store.set('k-bad-json', '{invalid');
    assert.equal(readLocalStorageJson('k-bad-json'), null);

    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('quota');
        },
        removeItem: () => {
          throw new Error('quota');
        },
      },
    };
    assert.equal(readLocalStorageString('k-str'), null);
    assert.equal(writeLocalStorageString('k-str', 'x'), false);
    assert.equal(readLocalStorageBoolean('k-bin', true, 'binary'), true);
    assert.equal(writeLocalStorageJson('k-json', { a: 1 }), false);
    assert.equal(readLocalStorageJson('k-json'), null);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});
