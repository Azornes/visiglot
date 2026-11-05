import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const localesDir = path.resolve(__dirname, '../src/i18n/locales');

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

console.log('🌐 Starting i18n Translation Quality Verification...');

const sourceFile = path.join(localesDir, `${SOURCE_LOCALE}.json`);
const sourceJson = loadJson(sourceFile);
const sourceKeys = extractKeyPaths(sourceJson);

console.log(`✓ Source locale (${SOURCE_LOCALE}) loaded with ${sourceKeys.size} translation keys.`);

let totalErrors = 0;

for (const targetLocale of TARGET_LOCALES) {
  const targetFile = path.join(localesDir, `${targetLocale}.json`);
  if (!fs.existsSync(targetFile)) {
    console.error(`❌ Target locale file missing: ${targetFile}`);
    totalErrors++;
    continue;
  }

  const targetJson = loadJson(targetFile);
  const targetKeys = extractKeyPaths(targetJson);

  console.log(`\nChecking locale: ${targetLocale} (${targetKeys.size} keys)...`);

  // Check missing keys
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

  // Check obsolete / extraneous keys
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
    console.warn(`  ⚠️ Extraneous keys in ${targetLocale} not in source (${obsoleteKeys.length}):`);
    for (const k of obsoleteKeys.slice(0, 5)) {
      console.warn(`     - ${k}`);
    }
  }

  // Check interpolation variables match
  let paramMismatchCount = 0;
  for (const [key, sourceVal] of sourceKeys.entries()) {
    const targetVal = targetKeys.get(key);
    if (!targetVal) continue;

    const sourceParams = extractInterpolationParams(sourceVal);
    const targetParams = extractInterpolationParams(targetVal);

    for (const p of sourceParams) {
      if (!targetParams.has(p)) {
        console.error(`  ❌ Placeholder mismatch in ${targetLocale} at "${key}": missing {{${p}}}`);
        paramMismatchCount++;
        totalErrors++;
      }
    }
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
