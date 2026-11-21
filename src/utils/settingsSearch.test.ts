import test from 'node:test';
import assert from 'node:assert/strict';
import { searchSettingsIndex } from './settingsSearch.ts';

const MOCK_DICT: Record<string, string> = {
  'settings.language': 'Interface Language',
  'settings.languageDesc': 'Switch display language',
  'settings.languagePresetsTitle': 'Language Presets',
  'settings.languagePresetsDesc': 'Manage quick source/target pairs',
  'settings.backupTitle': 'Backup & Restore',
  'settings.backupDesc': 'Export or import profile JSON',
  'settings.glossaryTitle': 'Glossary & Translation Memory',
  'settings.glossaryDesc': 'Custom terminology rules',
  'settings.ocrSectionTitle': 'OCR Recognition',
  'settings.ocrSearchDesc': 'Configure OCR engines and preprocessing',
};

const t = (key: string) => MOCK_DICT[key] || key;

test('searchSettingsIndex returns empty list for blank query', () => {
  assert.deepEqual(searchSettingsIndex('   ', t), []);
});

test('searchSettingsIndex ranks exact/title matches highest and supports multilingual keywords', () => {
  const glossaryMatches = searchSettingsIndex('glosariusz', t);
  assert.equal(glossaryMatches[0]?.entry.id, 'translation-glossary');
  assert.equal(glossaryMatches[0]?.entry.tab, 'translation');

  const backupMatches = searchSettingsIndex('backup json', t);
  assert.equal(backupMatches[0]?.entry.id, 'general-backup');
  assert.equal(backupMatches[0]?.entry.tab, 'general');

  const diacriticFree = searchSettingsIndex('skroty', t);
  assert.equal(diacriticFree[0]?.entry.tab, 'hotkeys');

  const polishStrokeTranslation = searchSettingsIndex('tlumaczenia', t);
  assert.equal(polishStrokeTranslation[0]?.entry.id, 'translation-provider');
  assert.equal(polishStrokeTranslation[0]?.entry.tab, 'translation');

  const polishStrokeGlossary = searchSettingsIndex('slownik', t);
  assert.equal(polishStrokeGlossary[0]?.entry.id, 'translation-glossary');
});
