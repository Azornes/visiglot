import assert from 'node:assert/strict';
import test from 'node:test';
import { checkVersionConsistency } from './check-version.mjs';

function makeFixtures(overrides = {}) {
  return {
    packageJson: JSON.stringify({ name: 'visiglot', version: '3.1.2' }),
    packageLockJson: JSON.stringify({
      name: 'visiglot',
      version: '3.1.2',
      packages: { '': { name: 'visiglot', version: '3.1.2' } },
    }),
    cargoToml: '[package]\nname = "visiglot"\nversion = "3.1.2"\n\n[dependencies]\nserde = "1.0"\n',
    launcherCargoToml:
      '[package]\nname = "visiglot-launcher"\nversion = "3.1.2"\n\n[dependencies]\n',
    tauriConfJson: JSON.stringify({ productName: 'Visiglot', version: '3.1.2' }),
    readmeMd:
      '<img alt="Version v3.1.2" src="https://img.shields.io/badge/v3.1.2-0D2A4A?style=for-the-badge">',
    appTsx: "const VISIGLOT_APP_VERSION =\n  typeof __VISIGLOT_APP_VERSION__ === 'string'\n    ? __VISIGLOT_APP_VERSION__\n    : '3.1.2';",
    settingsTabLoadersTs:
      "export const VISIGLOT_APP_VERSION =\n  typeof __VISIGLOT_APP_VERSION__ === 'string'\n    ? __VISIGLOT_APP_VERSION__\n    : '3.1.2';",
    ...overrides,
  };
}

test('passes when all version locations match', () => {
  const res = checkVersionConsistency(makeFixtures());
  assert.equal(res.ok, true);
  assert.equal(res.expected, '3.1.2');
  assert.equal(res.mismatches.length, 0);
});

test('flags stale package-lock.json and settingsTabLoaders.ts fallback versions', () => {
  const res = checkVersionConsistency(
    makeFixtures({
      packageLockJson: JSON.stringify({
        name: 'visiglot',
        version: '3.1.0',
        packages: { '': { name: 'visiglot', version: '3.1.0' } },
      }),
      settingsTabLoadersTs:
        "export const VISIGLOT_APP_VERSION =\n  typeof __VISIGLOT_APP_VERSION__ === 'string'\n    ? __VISIGLOT_APP_VERSION__\n    : '3.1.0';",
    }),
  );
  assert.equal(res.ok, false);
  assert.equal(res.mismatches.length, 3);
});

test('ignores version fields outside [package] in Cargo.toml', () => {
  const res = checkVersionConsistency(
    makeFixtures({
      cargoToml:
        '[workspace]\nversion = "9.9.9"\n\n[package]\nname = "visiglot"\nversion = "3.1.2"\n',
    }),
  );
  assert.equal(res.ok, true);
});

test('flags stale visiglot-launcher Cargo.toml version', () => {
  const res = checkVersionConsistency(
    makeFixtures({
      launcherCargoToml: '[package]\nname = "visiglot-launcher"\nversion = "3.1.0"\n',
    }),
  );
  assert.equal(res.ok, false);
  assert.deepEqual(
    res.mismatches.map((m) => m.label),
    ['crates/visiglot-launcher/Cargo.toml'],
  );
});
