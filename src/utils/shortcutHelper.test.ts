import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeShortcut,
  formatShortcutForDisplay,
  getPolishDiacriticConflict,
  isModifierKey,
  normalizeKeyFromCode,
  recordShortcutFromEvent,
} from '../shared-ui/utils/shortcutHelper.ts';

test('getPolishDiacriticConflict detects AltGr conflict characters', () => {
  assert.deepEqual(getPolishDiacriticConflict('Control+Alt+S'), {
    conflict: true,
    char: 'ś',
    key: 'S',
  });
  assert.deepEqual(getPolishDiacriticConflict('Ctrl+Alt+X'), {
    conflict: true,
    char: 'ź',
    key: 'X',
  });
  assert.deepEqual(getPolishDiacriticConflict('Control+Alt+Z'), {
    conflict: true,
    char: 'ż',
    key: 'Z',
  });
  assert.deepEqual(getPolishDiacriticConflict('Control+Alt+T'), {
    conflict: false,
  });
  assert.deepEqual(getPolishDiacriticConflict('Control+Alt+Q'), {
    conflict: false,
  });
  assert.deepEqual(getPolishDiacriticConflict('Alt+F2'), {
    conflict: false,
  });
});

test('canonicalizeShortcut orders modifiers and normalizes key names', () => {
  assert.equal(canonicalizeShortcut('Alt+Control+Q'), 'Control+Alt+Q');
  assert.equal(canonicalizeShortcut('ctrl+shift+alt+T'), 'Control+Alt+Shift+T');
  assert.equal(canonicalizeShortcut('win+alt+Control+D'), 'Control+Alt+Super+D');
  assert.equal(canonicalizeShortcut('F9'), 'F9');
});

test('formatShortcutForDisplay creates human-readable labels', () => {
  assert.deepEqual(formatShortcutForDisplay('Control+Alt+Q'), ['Ctrl', 'Alt', 'Q']);
  assert.deepEqual(formatShortcutForDisplay('Super+Shift+ArrowUp'), ['Win', 'Shift', '↑']);
  assert.deepEqual(formatShortcutForDisplay('Control+Alt+Space'), ['Ctrl', 'Alt', 'Space']);
  assert.deepEqual(formatShortcutForDisplay(''), []);
});

test('isModifierKey accurately identifies modifiers', () => {
  assert.equal(isModifierKey('Control'), true);
  assert.equal(isModifierKey('Alt'), true);
  assert.equal(isModifierKey('Shift'), true);
  assert.equal(isModifierKey('Meta'), true);
  assert.equal(isModifierKey('AltGraph'), true);
  assert.equal(isModifierKey('KeyQ'), false);
  assert.equal(isModifierKey('F4'), false);
});

test('normalizeKeyFromCode handles various keys', () => {
  assert.equal(normalizeKeyFromCode('KeyQ'), 'Q');
  assert.equal(normalizeKeyFromCode('Digit1'), '1');
  assert.equal(normalizeKeyFromCode('Numpad5'), 'Numpad5');
  assert.equal(normalizeKeyFromCode('F12'), 'F12');
  assert.equal(normalizeKeyFromCode('Space'), 'Space');
  assert.equal(normalizeKeyFromCode('ArrowRight'), 'ArrowRight');
});

test('recordShortcutFromEvent handles modifier-only keystrokes', () => {
  const result = recordShortcutFromEvent({
    key: 'Control',
    code: 'ControlLeft',
    ctrlKey: true,
    altKey: false,
    shiftKey: false,
    metaKey: false,
  });
  assert.equal(result.isModifierOnly, true);
  assert.equal(result.shortcut, null);
  assert.deepEqual(result.modifiers, ['Control']);
});

test('recordShortcutFromEvent captures full shortcut with modifiers', () => {
  const result = recordShortcutFromEvent({
    key: 'q',
    code: 'KeyQ',
    ctrlKey: true,
    altKey: true,
    shiftKey: false,
    metaKey: false,
  });
  assert.equal(result.isModifierOnly, false);
  assert.equal(result.shortcut, 'Control+Alt+Q');
  assert.equal(result.hasConflict, false);
});

test('recordShortcutFromEvent detects conflict on Polish letter', () => {
  const result = recordShortcutFromEvent({
    key: 's',
    code: 'KeyS',
    ctrlKey: true,
    altKey: true,
    shiftKey: false,
    metaKey: false,
  });
  assert.equal(result.isModifierOnly, false);
  assert.equal(result.shortcut, 'Control+Alt+S');
  assert.equal(result.hasConflict, true);
  assert.equal(result.conflictChar, 'ś');
});

test('recordShortcutFromEvent allows standalone function key', () => {
  const result = recordShortcutFromEvent({
    key: 'F8',
    code: 'F8',
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
  });
  assert.equal(result.isModifierOnly, false);
  assert.equal(result.shortcut, 'F8');
  assert.equal(result.isFunctionKey, true);
});

test('recordShortcutFromEvent rejects regular key without modifiers', () => {
  const result = recordShortcutFromEvent({
    key: 'a',
    code: 'KeyA',
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
  });
  assert.equal(result.isModifierOnly, false);
  assert.equal(result.shortcut, null);
  assert.ok(result.error);
});
