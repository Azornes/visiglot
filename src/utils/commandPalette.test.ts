import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterAndRankCommands,
  normalizePaletteText,
  scoreCommandEntry,
  type CommandPaletteEntry,
} from './commandPalette.ts';

const SAMPLE_COMMANDS: CommandPaletteEntry[] = [
  {
    id: 'nav-ocr',
    title: 'OCR & Translation',
    subtitle: 'Capture screen and translate HUD text',
    badge: 'Navigation',
    keywords: ['screen', 'capture', 'camera', 'tłumacz'],
    priority: 10,
  },
  {
    id: 'nav-benchmarks',
    title: 'Benchmarks',
    subtitle: 'Compare OCR and translation engine speed and accuracy',
    badge: 'Navigation',
    keywords: ['speed', 'latency', 'ranking', 'arena'],
    priority: 8,
  },
  {
    id: 'settings-translation',
    title: 'Settings › Translation & Glossary',
    subtitle: 'Providers, API keys, and custom RPG glossary terms',
    badge: 'Settings',
    keywords: ['glossary', 'dictionary', 'deepl', 'słownik', 'glosariusz'],
    priority: 6,
  },
  {
    id: 'settings-appearance',
    title: 'Settings › Appearance',
    subtitle: 'Color themes, accents, and UI fonts',
    badge: 'Settings',
    keywords: ['theme', 'dark', 'light', 'wygląd', 'czcionka'],
    priority: 5,
  },
  {
    id: 'action-toggle-theme',
    title: 'Toggle Light / Dark Theme',
    subtitle: 'Switch interface contrast immediately',
    badge: 'Action',
    keywords: ['theme', 'dark', 'light', 'motyw'],
    priority: 4,
  },
];

test('normalizePaletteText folds Polish diacritics including ł/Ł and collapses whitespace', () => {
  assert.equal(normalizePaletteText('  Tłumaczenie   Słownik ŁÓDŹ '), 'tlumaczenie slownik lodz');
  assert.equal(normalizePaletteText('Übersetzung Straße'), 'ubersetzung straße');
});

test('filterAndRankCommands preserves original order when query is empty or whitespace', () => {
  const result = filterAndRankCommands(SAMPLE_COMMANDS, '   ');
  assert.deepEqual(
    result.map((c) => c.id),
    SAMPLE_COMMANDS.map((c) => c.id)
  );
});

test('exact title match outranks partial matches', () => {
  const result = filterAndRankCommands(SAMPLE_COMMANDS, 'Benchmarks');
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'nav-benchmarks');
  assert.ok(scoreCommandEntry(SAMPLE_COMMANDS[1], 'Benchmarks') > scoreCommandEntry(SAMPLE_COMMANDS[1], 'bench'));
});

test('supports Polish diacritic-insensitive keyword search', () => {
  const result = filterAndRankCommands(SAMPLE_COMMANDS, 'slownik');
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'settings-translation');

  const appearanceResult = filterAndRankCommands(SAMPLE_COMMANDS, 'wyglad');
  assert.equal(appearanceResult.length, 1);
  assert.equal(appearanceResult[0].id, 'settings-appearance');
});

test('supports multi-token queries spanning category, title, and keywords', () => {
  const result = filterAndRankCommands(SAMPLE_COMMANDS, 'settings glossary');
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'settings-translation');

  const themeToggle = filterAndRankCommands(SAMPLE_COMMANDS, 'dark action');
  assert.equal(themeToggle.length, 1);
  assert.equal(themeToggle[0].id, 'action-toggle-theme');
});

test('returns empty array when no command satisfies all query tokens', () => {
  const result = filterAndRankCommands(SAMPLE_COMMANDS, 'glossary nonexistent');
  assert.deepEqual(result, []);
});
