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

if (totalErrors > 0) {
  console.error(`\n❌ i18n Quality Check FAILED with ${totalErrors} issue(s).`);
  process.exit(1);
} else {
  console.log('\n✅ All i18n translation resources passed verification successfully!');
  process.exit(0);
}
