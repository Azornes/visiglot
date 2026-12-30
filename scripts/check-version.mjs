// Zero-dependency version consistency check for Visiglot.
// Ensures package.json, package-lock.json, src-tauri/Cargo.toml, crates/visiglot-launcher/Cargo.toml,
// src-tauri/tauri.conf.json, README.md badge, src/App.tsx fallback, and
// src/components/settings/sections/settingsTabLoaders.ts fallback
// all declare the exact same SemVer version string.
//
// Usage:
//   node scripts/check-version.mjs

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function extractCargoPackageVersion(tomlText) {
  const lines = String(tomlText ?? '').replace(/\r\n/g, '\n').split('\n');
  let inPackage = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      inPackage = line === '[package]';
      continue;
    }
    if (!inPackage || line.startsWith('#')) continue;
    const m = /^version\s*=\s*"([^"]+)"/.exec(line);
    if (m) return m[1];
  }
  return null;
}

function extractFallbackVersion(tsText) {
  const m =
    /(?:export\s+)?const\s+VISIGLOT_APP_VERSION\s*=[\s\S]{0,200}?:\s*'([^']+)'/.exec(
      String(tsText ?? ''),
    );
  return m ? m[1] : null;
}

function extractReadmeBadgeVersions(mdText) {
  const text = String(mdText ?? '');
  const altMatch = /alt="Version v([^"]+)"/.exec(text);
  const srcMatch = /img\.shields\.io\/badge\/v([^-"]+)-/.exec(text);
  return {
    alt: altMatch ? altMatch[1] : null,
    badge: srcMatch ? srcMatch[1] : null,
  };
}

export function checkVersionConsistency(files) {
  const readings = [];
  const add = (label, value) => readings.push({ label, value: value ?? null });

  const pkg = JSON.parse(files.packageJson);
  const expected = pkg.version ?? null;
  add('package.json', expected);

  const lock = JSON.parse(files.packageLockJson);
  add('package-lock.json (version)', lock.version ?? null);
  add('package-lock.json (packages[""].version)', lock.packages?.['']?.version ?? null);

  add('src-tauri/Cargo.toml', extractCargoPackageVersion(files.cargoToml));
  add(
    'crates/visiglot-launcher/Cargo.toml',
    extractCargoPackageVersion(files.launcherCargoToml),
  );

  const tauriConf = JSON.parse(files.tauriConfJson);
  add('src-tauri/tauri.conf.json', tauriConf.version ?? null);

  const readme = extractReadmeBadgeVersions(files.readmeMd);
  add('README.md (alt)', readme.alt);
  add('README.md (badge)', readme.badge);

  add('src/App.tsx (fallback)', extractFallbackVersion(files.appTsx));
  add(
    'src/components/settings/sections/settingsTabLoaders.ts (fallback)',
    extractFallbackVersion(files.settingsTabLoadersTs ?? files.settingsViewTsx),
  );

  const mismatches = readings.filter((r) => !expected || r.value !== expected);
  return { ok: mismatches.length === 0, expected, readings, mismatches };
}

export function readProjectVersionFiles(rootDir = process.cwd()) {
  const read = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');
  return {
    packageJson: read('package.json'),
    packageLockJson: read('package-lock.json'),
    cargoToml: read('src-tauri/Cargo.toml'),
    launcherCargoToml: read('crates/visiglot-launcher/Cargo.toml'),
    tauriConfJson: read('src-tauri/tauri.conf.json'),
    readmeMd: read('README.md'),
    appTsx: read('src/App.tsx'),
    settingsTabLoadersTs: read('src/components/settings/sections/settingsTabLoaders.ts'),
  };
}

function main() {
  const result = checkVersionConsistency(readProjectVersionFiles());
  if (!result.ok) {
    console.error(`Version consistency check FAILED (expected ${result.expected}):`);
    for (const m of result.mismatches) {
      console.error(`  - ${m.label}: found ${JSON.stringify(m.value)}`);
    }
    return 1;
  }
  console.log(
    `Version consistency check passed (${result.readings.length} locations match v${result.expected}).`,
  );
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
