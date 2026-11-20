import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appLocalesDir = path.resolve(__dirname, '../src/i18n/locales');
const sharedLocalesDir = path.resolve(__dirname, '../src/shared-ui/locales');

const SOURCE_LOCALE = 'en';
const TARGET_LOCALES = ['pl', 'de', 'ar'];

function loadJson(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.error(`Failed to read/parse ${filePath}:`, err.message);
    process.exit(1);
  }
}

function deepMerge(base, override) {
  const result = { ...base };
  for (const [key, value] of Object.entries(override || {})) {
    const baseValue = result[key];
    if (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      baseValue !== null &&
      typeof baseValue === 'object' &&
      !Array.isArray(baseValue)
    ) {
      result[key] = deepMerge(baseValue, value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

function extractKeyPaths(obj, prefix = '') {
  const result = new Map();
  for (const [key, value] of Object.entries(obj)) {
    const currentPath = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const nested = extractKeyPaths(value, currentPath);
      for (const [k, v] of nested.entries()) {
        result.set(k, v);
      }
    } else {
      result.set(currentPath, String(value));
    }
  }
  return result;
}

function extractInterpolationParams(text) {
  const matches = text.match(/\{\{([^}]+)\}\}/g) || [];
  return new Set(matches.map(m => m.slice(2, -2).trim()));
}

function loadMergedLocale(locale) {
  const sharedJson = loadJson(path.join(sharedLocalesDir, `${locale}.json`));
  const appJson = loadJson(path.join(appLocalesDir, `${locale}.json`));
  return deepMerge(sharedJson, appJson);
}

console.log('🌐 Starting i18n Translation Quality Verification (shared-ui + app merged)...');

const sourceSharedJson = loadJson(path.join(sharedLocalesDir, `${SOURCE_LOCALE}.json`));
const sourceAppJson = loadJson(path.join(appLocalesDir, `${SOURCE_LOCALE}.json`));
const sourceSharedKeys = extractKeyPaths(sourceSharedJson);
const sourceAppKeys = extractKeyPaths(sourceAppJson);
const overlappingSourceKeys = Array.from(sourceAppKeys.keys()).filter((k) => sourceSharedKeys.has(k));
if (overlappingSourceKeys.length > 0) {
  console.warn(
    `⚠️ App ${SOURCE_LOCALE}.json overrides ${overlappingSourceKeys.length} shared-ui key(s): ${overlappingSourceKeys.join(', ')}`
  );
}

const sourceJson = loadMergedLocale(SOURCE_LOCALE);
const sourceKeys = extractKeyPaths(sourceJson);

console.log(`✓ Source locale (${SOURCE_LOCALE}) merged with ${sourceKeys.size} translation keys.`);

let totalErrors = 0;

const POLISH_DIACRITICS_RE = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;
const EN_DIACRITIC_ALLOWLIST = new Set([
  'settings.languageNamePl',
]);

// 1. Validate source locale (en) leaf integrity
let sourceEmptyCount = 0;
let sourceLeakCount = 0;
for (const [key, val] of sourceAppKeys.entries()) {
  if (!val || !val.trim()) {
    console.error(`  ❌ Empty value in ${SOURCE_LOCALE} at "${key}"`);
    sourceEmptyCount++;
    totalErrors++;
  } else if (POLISH_DIACRITICS_RE.test(val) && !EN_DIACRITIC_ALLOWLIST.has(key)) {
    console.error(`  ❌ Polish diacritic leak in ${SOURCE_LOCALE} at "${key}": ${val}`);
    sourceLeakCount++;
    totalErrors++;
  }
}
if (sourceEmptyCount === 0 && sourceLeakCount === 0) {
  console.log(`  ✓ Source locale (${SOURCE_LOCALE}) has no empty values or Polish leaks`);
}

for (const targetLocale of TARGET_LOCALES) {
  const sharedFile = path.join(sharedLocalesDir, `${targetLocale}.json`);
  const appFile = path.join(appLocalesDir, `${targetLocale}.json`);
  if (!fs.existsSync(sharedFile) || !fs.existsSync(appFile)) {
    console.error(`❌ Target locale file missing for ${targetLocale}`);
    totalErrors++;
    continue;
  }

  const targetJson = loadMergedLocale(targetLocale);
  const targetKeys = extractKeyPaths(targetJson);

  console.log(`\nChecking merged locale: ${targetLocale} (${targetKeys.size} keys)...`);

  const missingKeys = [];
  for (const [sourcePath] of sourceKeys.entries()) {
    const isPluralSource = sourcePath.endsWith('_one') || sourcePath.endsWith('_other');
    if (isPluralSource) {
      const basePath = sourcePath.replace(/_(one|other)$/, '');
      const hasAnyPlural = Array.from(targetKeys.keys()).some(k => k.startsWith(`${basePath}_`));
      if (!hasAnyPlural) {
        missingKeys.push(sourcePath);
      }
      continue;
    }

    if (!targetKeys.has(sourcePath)) {
      missingKeys.push(sourcePath);
    }
  }

  if (missingKeys.length > 0) {
    console.error(`  ❌ Missing ${missingKeys.length} keys in ${targetLocale}:`);
    for (const k of missingKeys.slice(0, 10)) {
      console.error(`     - ${k}`);
    }
    if (missingKeys.length > 10) {
      console.error(`     ... and ${missingKeys.length - 10} more`);
    }
    totalErrors += missingKeys.length;
  } else {
    console.log(`  ✓ All source keys present in ${targetLocale}`);
  }

  const obsoleteKeys = [];
  for (const targetPath of targetKeys.keys()) {
    const isPluralTarget = /_(zero|one|two|few|many|other)$/.test(targetPath);
    if (isPluralTarget) {
      const basePath = targetPath.replace(/_(zero|one|two|few|many|other)$/, '');
      const sourceHasPlural = sourceKeys.has(`${basePath}_one`) || sourceKeys.has(`${basePath}_other`);
      if (!sourceHasPlural) {
        obsoleteKeys.push(targetPath);
      }
      continue;
    }

    if (!sourceKeys.has(targetPath)) {
      obsoleteKeys.push(targetPath);
    }
  }

  if (obsoleteKeys.length > 0) {
    console.error(`  ❌ Extraneous keys in ${targetLocale} not in source (${obsoleteKeys.length}):`);
    for (const k of obsoleteKeys.slice(0, 10)) {
      console.error(`     - ${k}`);
    }
    totalErrors += obsoleteKeys.length;
  } else {
    console.log(`  ✓ No extraneous keys in ${targetLocale}`);
  }

  let emptyCount = 0;
  let paramMismatchCount = 0;
  for (const [key, sourceVal] of sourceKeys.entries()) {
    const targetVal = targetKeys.get(key);
    if (targetVal === undefined) continue;
    if (!targetVal.trim()) {
      console.error(`  ❌ Empty value in ${targetLocale} at "${key}"`);
      emptyCount++;
      totalErrors++;
      continue;
    }

    const sourceParams = extractInterpolationParams(sourceVal);
    const targetParams = extractInterpolationParams(targetVal);

    for (const p of sourceParams) {
      if (!targetParams.has(p)) {
        console.error(`  ❌ Placeholder mismatch in ${targetLocale} at "${key}": missing {{${p}}}`);
        paramMismatchCount++;
        totalErrors++;
      }
    }
    for (const p of targetParams) {
      if (!sourceParams.has(p)) {
        console.error(`  ❌ Placeholder mismatch in ${targetLocale} at "${key}": unexpected {{${p}}}`);
        paramMismatchCount++;
        totalErrors++;
      }
    }
  }

  if (emptyCount === 0) {
    console.log(`  ✓ No empty values in ${targetLocale}`);
  }
  if (paramMismatchCount === 0) {
    console.log(`  ✓ All interpolation parameters match in ${targetLocale}`);
  }
}

// 2. Scan React components & App.tsx for hardcoded Polish diacritics outside comments
const srcRoot = path.resolve(__dirname, '../src');
const scanTargets = [
  path.join(srcRoot, 'App.tsx'),
  path.join(srcRoot, 'components'),
  path.join(srcRoot, 'utils', 'translatorDetails.ts'),
  path.join(srcRoot, 'utils', 'pluginSchemas.ts'),
  path.join(srcRoot, 'utils', 'engineCategories.ts'),
  path.join(srcRoot, 'services', 'bundledDynamicMeta.ts'),
];

const UI_DIACRITIC_ALLOWLIST = new Set([
  'Polski',
  'Język polski',
]);

function stripCommentsPreserveLines(source) {
  // Replace block comments (/* ... */) and JSX comments ({/* ... */}) while preserving newline count
  let cleaned = source.replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, (m) => m.replace(/[^\n]/g, ' '));
  cleaned = cleaned.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  // Strip // line comments (avoiding protocol URLs like http:// or https://)
  return cleaned
    .split('\n')
    .map((line) => line.replace(/(^|[^:])\/\/.*$/, '$1'))
    .join('\n');
}

function collectSourceFiles(entry, out = []) {
  if (!fs.existsSync(entry)) return out;
  const stat = fs.statSync(entry);
  if (stat.isFile()) {
    if (/\.(ts|tsx)$/.test(entry) && !entry.includes('.test.')) out.push(entry);
    return out;
  }
  for (const child of fs.readdirSync(entry, { withFileTypes: true })) {
    if (child.name === 'node_modules' || child.name === 'shared-ui') continue;
    collectSourceFiles(path.join(entry, child.name), out);
  }
  return out;
}

const uiFiles = scanTargets.flatMap((t) => collectSourceFiles(t));
let uiLeakCount = 0;
console.log(`\nScanning ${uiFiles.length} UI source files for hardcoded Polish diacritics...`);
for (const filePath of uiFiles) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const stripped = stripCommentsPreserveLines(raw);
  const lines = stripped.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!POLISH_DIACRITICS_RE.test(line)) continue;
    let remaining = line;
    for (const allowed of UI_DIACRITIC_ALLOWLIST) {
      remaining = remaining.split(allowed).join('');
    }
    if (POLISH_DIACRITICS_RE.test(remaining)) {
      const rel = path.relative(path.resolve(__dirname, '..'), filePath);
      console.error(`  ❌ Hardcoded Polish diacritic in UI source at ${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
      uiLeakCount++;
      totalErrors++;
    }
  }
}
if (uiLeakCount === 0) {
  console.log(`  ✓ Zero hardcoded Polish diacritics found across ${uiFiles.length} UI source files`);
}

// 2b. Scan benchmark lab services for hardcoded Polish diacritics in UI-facing metadata properties
const benchmarkMetaFiles = [
  path.join(srcRoot, 'services', 'benchmarkAdvanced.ts'),
  path.join(srcRoot, 'services', 'benchmarkCatalogData.ts'),
  path.join(srcRoot, 'services', 'benchmarkCredibility.ts'),
  path.join(srcRoot, 'services', 'benchmarkExtendedLabs.ts'),
].filter((p) => fs.existsSync(p));

const BENCHMARK_META_PROP_RE =
  /\b(?:title|categoryLabel|description|defaultTitle|defaultDescription|label|badgeText|focusRule|keyMetrics|notes|confidenceNote|rationale)\s*:/;
let benchmarkMetaLeakCount = 0;
console.log(
  `\nScanning ${benchmarkMetaFiles.length} benchmark service files for hardcoded Polish UI metadata...`
);
for (const filePath of benchmarkMetaFiles) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const stripped = stripCommentsPreserveLines(raw);
  const lines = stripped.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!BENCHMARK_META_PROP_RE.test(line)) continue;
    if (!POLISH_DIACRITICS_RE.test(line)) continue;
    const rel = path.relative(path.resolve(__dirname, '..'), filePath);
    console.error(
      `  ❌ Hardcoded Polish metadata in benchmark service at ${rel}:${i + 1}: ${line.trim().slice(0, 120)}`
    );
    benchmarkMetaLeakCount++;
    totalErrors++;
  }
}
if (benchmarkMetaLeakCount === 0) {
  console.log(
    `  ✓ Zero hardcoded Polish UI metadata found across ${benchmarkMetaFiles.length} benchmark service files`
  );
}

// 3. Verify every static t('namespace.key') and bt('namespace.key') referenced in app source exists in merged en.json
const allAppFiles = collectSourceFiles(srcRoot);
const staticKeyRe = /\bb?t\(\s*['"]([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_-]+)+)['"]/g;
const missingCodeKeys = new Map();
for (const filePath of allAppFiles) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const stripped = stripCommentsPreserveLines(raw);
  let match;
  while ((match = staticKeyRe.exec(stripped)) !== null) {
    const key = match[1];
    if (!sourceKeys.has(key)) {
      const rel = path.relative(path.resolve(__dirname, '..'), filePath);
      if (!missingCodeKeys.has(key)) missingCodeKeys.set(key, rel);
    }
  }
}
console.log(`\nChecking static t()/bt() key coverage across ${allAppFiles.length} app source files...`);
if (missingCodeKeys.size > 0) {
  console.error(`  ❌ Found ${missingCodeKeys.size} static t()/bt() key(s) missing from merged en.json:`);
  for (const [k, rel] of missingCodeKeys.entries()) {
    console.error(`     - ${k} (referenced in ${rel})`);
  }
  totalErrors += missingCodeKeys.size;
} else {
  console.log(`  ✓ 100% of static t()/bt() keys referenced in source exist in all 4 locales`);
}

if (totalErrors > 0) {
  console.error(`\n❌ i18n Quality Check FAILED with ${totalErrors} issue(s).`);
  process.exit(1);
} else {
  console.log('\n✅ All i18n translation resources and UI source guards passed verification successfully!');
  process.exit(0);
}
