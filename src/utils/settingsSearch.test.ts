import test from 'node:test';
import assert from 'node:assert/strict';
import { rankQuickSearchItems } from '../shared-ui/utils/quickSearch.ts';
import { SETTINGS_SEARCH_INDEX, type SearchableSettingsTabId } from './settingsSearch.ts';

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

function runSettingsQuickSearch(query: string) {
  const items = SETTINGS_SEARCH_INDEX.map((entry) => ({
    id: entry.id,
    targetId: entry.tab as SearchableSettingsTabId,
    title: t(entry.titleKey),
    description: t(entry.descriptionKey),
    keywords: entry.keywords,
  }));
  return rankQuickSearchItems(query, items);
}

test('SETTINGS_SEARCH_INDEX returns empty list for blank query via rankQuickSearchItems', () => {
  assert.deepEqual(runSettingsQuickSearch('   '), []);
});

test('SETTINGS_SEARCH_INDEX ranks exact/title matches highest and supports multilingual keywords', () => {
  const glossaryMatches = runSettingsQuickSearch('glosariusz');
  assert.equal(glossaryMatches[0]?.item.id, 'translation-glossary');
  assert.equal(glossaryMatches[0]?.item.targetId, 'translation');

  const backupMatches = runSettingsQuickSearch('backup json');
  assert.equal(backupMatches[0]?.item.id, 'general-backup');
  assert.equal(backupMatches[0]?.item.targetId, 'general');

  const diacriticFree = runSettingsQuickSearch('skroty');
  assert.equal(diacriticFree[0]?.item.targetId, 'hotkeys');

  const polishStrokeTranslation = runSettingsQuickSearch('tlumaczenia');
  assert.equal(polishStrokeTranslation[0]?.item.id, 'translation-provider');
  assert.equal(polishStrokeTranslation[0]?.item.targetId, 'translation');

  const polishStrokeGlossary = runSettingsQuickSearch('slownik');
  assert.equal(polishStrokeGlossary[0]?.item.id, 'translation-glossary');
});
