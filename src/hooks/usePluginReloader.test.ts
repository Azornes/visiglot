import test from 'node:test';
import assert from 'node:assert/strict';
import { togglePluginStatus, formatPluginReloaderError } from './usePluginReloader.ts';

test('formatPluginReloaderError uses custom formatter or neutral English fallback', () => {
  assert.equal(formatPluginReloaderError(new Error('disk offline')), 'Error: disk offline');
  assert.equal(
    formatPluginReloaderError('boom', (e) => `Fehler: ${String(e)}`),
    'Fehler: boom'
  );
  assert.ok(!formatPluginReloaderError('x').includes('Błąd'), 'Default fallback must not leak Polish');
});

test('togglePluginStatus updates target item enabled flag immutably', () => {
  const initial = [
    { id: 'plugin-a', enabled: true },
    { id: 'plugin-b', enabled: false },
    { id: 'plugin-c', enabled: true },
  ];

  const updated = togglePluginStatus(initial, 'plugin-b', true);

  assert.notEqual(updated, initial, 'Array must be a new reference');
  assert.equal(updated.find((p) => p.id === 'plugin-b')?.enabled, true);
  assert.equal(updated.find((p) => p.id === 'plugin-a')?.enabled, true);
  assert.equal(updated.find((p) => p.id === 'plugin-c')?.enabled, true);
  assert.equal(initial.find((p) => p.id === 'plugin-b')?.enabled, false, 'Initial state must not be mutated');
});

test('togglePluginStatus returns identical structure if id not found', () => {
  const initial = [
    { id: 'plugin-a', enabled: true },
  ];

  const updated = togglePluginStatus(initial, 'non-existent', false);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].enabled, true);
});
