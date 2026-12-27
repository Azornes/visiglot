// Zero-dependency validator for Visiglot dynamic QuickJS extensions.
// Scans extensions/ocr/ and extensions/translators/, validates manifest.json against
// DynamicExtensionManifest (src-tauri/src/dynamic_extensions/manifest.rs), verifies
// unique IDs per category, checks provider.js ESM syntax, and confirms required default
// entrypoints (recognize/ocr for OCR, translate for translators, or a default function).
//
// Templates (e.g. example-template) ship as valid disabled extensions (enabled: false)
// and are validated alongside active extensions so they never rot silently.
//
// Usage:
//   node scripts/check-extensions.mjs [extensionsDir]

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const CATEGORIES = [
  { name: 'ocr', label: 'OCR', requiredMethods: ['recognize', 'ocr'] },
  { name: 'translators', label: 'translator', requiredMethods: ['translate'] },
];

const ALLOWED_CONFIG_FIELD_TYPES = new Set([
  'text',
  'secret',
  'file_path',
  'directory_path',
  'boolean',
  'select',
  'number',
]);

const I32_MIN = -2147483648;
const I32_MAX = 2147483647;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateStringOrNull(obj, keys, label, errors, { nonEmpty = false } = {}) {
  const present = keys.filter((k) => Object.prototype.hasOwnProperty.call(obj, k));
  if (present.length > 1) {
    errors.push(`${label}: duplicate alias fields (${present.join(', ')}) will fail serde parsing`);
    return;
  }
  if (present.length === 0) return;
  const key = present[0];
  const val = obj[key];
  if (val === null) return;
  if (typeof val !== 'string') {
    errors.push(`${label}: field "${key}" must be a string or null`);
  } else if (nonEmpty && val.trim().length === 0) {
    errors.push(`${label}: field "${key}" must be a non-empty string`);
  }
}

function validateStringArrayOrNull(obj, keys, label, errors, { nonEmptyItems = false } = {}) {
  const present = keys.filter((k) => Object.prototype.hasOwnProperty.call(obj, k));
  if (present.length > 1) {
    errors.push(`${label}: duplicate alias fields (${present.join(', ')}) will fail serde parsing`);
    return;
  }
  if (present.length === 0) return;
  const key = present[0];
  const val = obj[key];
  if (val === null) return;
  if (!Array.isArray(val)) {
    errors.push(`${label}: field "${key}" must be an array of strings or null`);
    return;
  }
  for (let i = 0; i < val.length; i += 1) {
    const item = val[i];
    if (typeof item !== 'string') {
      errors.push(`${label}: field "${key}[${i}]" must be a string`);
    } else if (nonEmptyItems && item.trim().length === 0) {
      errors.push(`${label}: field "${key}[${i}]" must be a non-empty string`);
    }
  }
}

function validateConfigSchema(rawSchema, keyName, label, errors) {
  if (rawSchema === null) return;
  if (!Array.isArray(rawSchema)) {
    errors.push(`${label}: field "${keyName}" must be an array`);
    return;
  }

  const seenIds = new Set();
  for (let i = 0; i < rawSchema.length; i += 1) {
    const entry = rawSchema[i];
    const entryLabel = `${label}: ${keyName}[${i}]`;
    if (!isPlainObject(entry)) {
      errors.push(`${entryLabel} must be an object`);
      continue;
    }
    if (!isNonEmptyString(entry.id)) {
      errors.push(`${entryLabel}.id must be a non-empty string`);
    } else if (seenIds.has(entry.id)) {
      errors.push(`${entryLabel}.id "${entry.id}" is duplicated within ${keyName}`);
    } else {
      seenIds.add(entry.id);
    }

    if (!isNonEmptyString(entry.label)) {
      errors.push(`${entryLabel}.label must be a non-empty string`);
    }

    if (typeof entry.type !== 'string' || !ALLOWED_CONFIG_FIELD_TYPES.has(entry.type)) {
      errors.push(
        `${entryLabel}.type must be one of ${[...ALLOWED_CONFIG_FIELD_TYPES].join(', ')}`,
      );
    }

    for (const boolField of ['required', 'urlProtocol']) {
      if (entry[boolField] !== undefined && typeof entry[boolField] !== 'boolean') {
        errors.push(`${entryLabel}.${boolField} must be a boolean`);
      }
    }

    for (const strField of ['placeholder', 'hint', 'pattern', 'validationMessage']) {
      if (entry[strField] !== undefined && typeof entry[strField] !== 'string') {
        errors.push(`${entryLabel}.${strField} must be a string`);
      }
    }

    for (const numField of ['min', 'max', 'step']) {
      if (
        entry[numField] !== undefined &&
        (typeof entry[numField] !== 'number' || !Number.isFinite(entry[numField]))
      ) {
        errors.push(`${entryLabel}.${numField} must be a finite number`);
      }
    }

    if (entry.defaultValue !== undefined) {
      const ok =
        typeof entry.defaultValue === 'string' ||
        typeof entry.defaultValue === 'boolean' ||
        (typeof entry.defaultValue === 'number' && Number.isFinite(entry.defaultValue));
      if (!ok) {
        errors.push(`${entryLabel}.defaultValue must be a string, boolean, or finite number`);
      }
    }

    if (entry.options !== undefined) {
      if (!Array.isArray(entry.options)) {
        errors.push(`${entryLabel}.options must be an array`);
      } else {
        for (let j = 0; j < entry.options.length; j += 1) {
          const opt = entry.options[j];
          if (
            !isPlainObject(opt) ||
            typeof opt.value !== 'string' ||
            !isNonEmptyString(opt.label)
          ) {
            errors.push(`${entryLabel}.options[${j}] must have string "value" and non-empty "label"`);
          } else if (opt.hint !== undefined && typeof opt.hint !== 'string') {
            errors.push(`${entryLabel}.options[${j}].hint must be a string`);
          }
        }
      }
    } else if (entry.type === 'select') {
      errors.push(`${entryLabel}.options is required for type "select"`);
    }
  }
}

function validateManifest(manifest, label, errors) {
  if (!isPlainObject(manifest)) {
    errors.push(`${label}: manifest.json must contain a JSON object`);
    return null;
  }

  // Required fields in DynamicExtensionManifest (no #[serde(default)] in manifest.rs).
  if (!isNonEmptyString(manifest.id)) {
    errors.push(`${label}: manifest.json field "id" is required and must be a non-empty string`);
  }
  if (!isNonEmptyString(manifest.name)) {
    errors.push(`${label}: manifest.json field "name" is required and must be a non-empty string`);
  }

  // Defaulted / optional fields in DynamicExtensionManifest — validated when present.
  if (Object.prototype.hasOwnProperty.call(manifest, 'version')) {
    if (!isNonEmptyString(manifest.version)) {
      errors.push(`${label}: manifest.json field "version" must be a non-empty string`);
    }
  }
  validateStringOrNull(manifest, ['description'], `${label}: manifest.json`, errors, {
    nonEmpty: true,
  });
  validateStringOrNull(manifest, ['author'], `${label}: manifest.json`, errors);

  if (Object.prototype.hasOwnProperty.call(manifest, 'enabled')) {
    if (typeof manifest.enabled !== 'boolean') {
      errors.push(`${label}: manifest.json field "enabled" must be a boolean`);
    }
  }
  if (Object.prototype.hasOwnProperty.call(manifest, 'priority')) {
    if (
      typeof manifest.priority !== 'number' ||
      !Number.isInteger(manifest.priority) ||
      manifest.priority < I32_MIN ||
      manifest.priority > I32_MAX
    ) {
      errors.push(`${label}: manifest.json field "priority" must be a 32-bit integer`);
    }
  }

  validateStringArrayOrNull(manifest, ['supportedLanguages'], `${label}: manifest.json`, errors, {
    nonEmptyItems: true,
  });

  const schemaKeys = ['configSchema', 'config_schema'].filter((k) =>
    Object.prototype.hasOwnProperty.call(manifest, k),
  );
  if (schemaKeys.length > 1) {
    errors.push(
      `${label}: manifest.json has duplicate alias fields (${schemaKeys.join(', ')}) which will fail serde parsing`,
    );
  } else if (schemaKeys.length === 1) {
    validateConfigSchema(manifest[schemaKeys[0]], schemaKeys[0], `${label}: manifest.json`, errors);
  }

  validateStringArrayOrNull(manifest, ['permissions'], `${label}: manifest.json`, errors);
  validateStringArrayOrNull(manifest, ['highlights'], `${label}: manifest.json`, errors);
  validateStringArrayOrNull(manifest, ['bestFor', 'best_for'], `${label}: manifest.json`, errors);
  validateStringArrayOrNull(manifest, ['weaknesses'], `${label}: manifest.json`, errors);
  validateStringArrayOrNull(
    manifest,
    ['recommendedUseCases', 'recommended_use_cases'],
    `${label}: manifest.json`,
    errors,
  );
  validateStringOrNull(manifest, ['specialization'], `${label}: manifest.json`, errors);
  validateStringOrNull(manifest, ['proTip', 'pro_tip'], `${label}: manifest.json`, errors);
  validateStringOrNull(
    manifest,
    ['executionType', 'execution_type'],
    `${label}: manifest.json`,
    errors,
  );
  validateStringOrNull(
    manifest,
    ['categoryLabel', 'category_label'],
    `${label}: manifest.json`,
    errors,
  );
  validateStringOrNull(manifest, ['manifestUri'], `${label}: manifest.json`, errors);
  validateStringOrNull(manifest, ['payload'], `${label}: manifest.json`, errors);
  validateStringOrNull(
    manifest,
    ['payloadUri', 'payload_uri', 'payloadURI'],
    `${label}: manifest.json`,
    errors,
  );

  if (isNonEmptyString(manifest.id) && isNonEmptyString(manifest.name)) {
    return { id: manifest.id, name: manifest.name };
  }
  return null;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'throw',
  'case',
  'in',
  'of',
  'typeof',
  'void',
  'delete',
  'new',
  'else',
  'do',
  'yield',
  'await',
]);

function isIdentStart(ch) {
  return ch === '_' || ch === '$' || (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
}

function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

/**
 * Lightweight JS lexer producing non-whitespace, non-comment tokens with start/end offsets.
 * Tracks brace depth so we can inspect `export default` and object literal keys without
 * executing plugin code or getting tripped up by comments, strings, templates, or regexes.
 */
function tokenizeJs(source) {
  const tokens = [];
  let i = 0;
  const len = source.length;
  let canStartRegex = true;

  const pushTok = (type, value, start, end) => {
    tokens.push({ type, value, start, end });
    if (type === 'ident') {
      canStartRegex = REGEX_PRECEDING_KEYWORDS.has(value);
    } else if (type === 'punct') {
      canStartRegex = !')]}'.includes(value) && value !== '++' && value !== '--';
    } else {
      canStartRegex = false;
    }
  };

  const skipTemplate = () => {
    const start = i;
    i += 1; // opening `
    while (i < len) {
      const ch = source[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '`') {
        i += 1;
        break;
      }
      if (ch === '$' && source[i + 1] === '{') {
        i += 2;
        let depth = 1;
        while (i < len && depth > 0) {
          const c = source[i];
          if (c === '/' && source[i + 1] === '/') {
            i += 2;
            while (i < len && source[i] !== '\n') i += 1;
          } else if (c === '/' && source[i + 1] === '*') {
            i += 2;
            while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
            i += 2;
          } else if (c === '"' || c === "'") {
            const quote = c;
            i += 1;
            while (i < len) {
              if (source[i] === '\\') {
                i += 2;
              } else if (source[i] === quote) {
                i += 1;
                break;
              } else {
                i += 1;
              }
            }
          } else if (c === '`') {
            skipTemplate();
          } else if (c === '{') {
            depth += 1;
            i += 1;
          } else if (c === '}') {
            depth -= 1;
            i += 1;
          } else {
            i += 1;
          }
        }
        continue;
      }
      i += 1;
    }
    pushTok('string', source.slice(start, i), start, i);
  };

  while (i < len) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\uFEFF') {
      i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const start = i;
      const quote = ch;
      i += 1;
      while (i < len) {
        if (source[i] === '\\') {
          i += 2;
        } else if (source[i] === quote) {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      pushTok('string', source.slice(start, i), start, i);
      continue;
    }
    if (ch === '`') {
      skipTemplate();
      continue;
    }
    if (ch === '/' && canStartRegex) {
      const start = i;
      i += 1;
      let inClass = false;
      while (i < len) {
        const c = source[i];
        if (c === '\\') {
          i += 2;
          continue;
        }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) {
          i += 1;
          while (i < len && isIdentPart(source[i])) i += 1;
          break;
        }
        i += 1;
      }
      pushTok('regex', source.slice(start, i), start, i);
      continue;
    }
    if (isIdentStart(ch)) {
      const start = i;
      i += 1;
      while (i < len && isIdentPart(source[i])) i += 1;
      pushTok('ident', source.slice(start, i), start, i);
      continue;
    }
    const two = source.slice(i, i + 2);
    if (two === '=>' || two === '++' || two === '--') {
      pushTok('punct', two, i, i + 2);
      i += 2;
      continue;
    }
    pushTok('punct', ch, i, i + 1);
    i += 1;
  }

  return tokens;
}

function unquoteStringToken(token) {
  if (!token || token.type !== 'string' || token.value.length < 2) return null;
  const quote = token.value[0];
  if (quote !== '"' && quote !== "'") return null;
  return token.value.slice(1, -1);
}

function collectObjectPropertyNames(tokens, openBraceIdx) {
  const names = new Set();
  let braceDepth = 1;
  let parenDepth = 0;
  let bracketDepth = 0;
  let atEntryStart = true;

  for (let i = openBraceIdx + 1; i < tokens.length && braceDepth > 0; i += 1) {
    const tok = tokens[i];
    if (tok.type === 'punct') {
      if (tok.value === '{') {
        braceDepth += 1;
        atEntryStart = false;
        continue;
      }
      if (tok.value === '}') {
        braceDepth -= 1;
        atEntryStart = false;
        continue;
      }
      if (braceDepth === 1) {
        if (tok.value === '(') parenDepth += 1;
        else if (tok.value === ')') parenDepth = Math.max(0, parenDepth - 1);
        else if (tok.value === '[') bracketDepth += 1;
        else if (tok.value === ']') bracketDepth = Math.max(0, bracketDepth - 1);
        else if (tok.value === ',' && parenDepth === 0 && bracketDepth === 0) {
          atEntryStart = true;
          continue;
        }
      }
      atEntryStart = false;
      continue;
    }

    if (braceDepth === 1 && parenDepth === 0 && bracketDepth === 0 && atEntryStart) {
      let keyIdx = i;
      if (tok.type === 'ident' && tok.value === 'async' && tokens[i + 1]) {
        keyIdx = i + 1;
      }
      const keyTok = tokens[keyIdx];
      const nextTok = tokens[keyIdx + 1];
      if (!keyTok) {
        atEntryStart = false;
        continue;
      }
      // Match method (`foo(...)`), property (`foo: ...`), or shorthand (`foo,` / `foo }`).
      const isMethod = nextTok?.type === 'punct' && nextTok.value === '(';
      const isProp = nextTok?.type === 'punct' && nextTok.value === ':';
      const isShorthand =
        nextTok?.type === 'punct' && (nextTok.value === ',' || nextTok.value === '}');

      if (keyTok.type === 'ident' && (isMethod || isProp || isShorthand)) {
        names.add(keyTok.value);
      } else if (keyTok.type === 'string' && (isMethod || isProp)) {
        const unquoted = unquoteStringToken(keyTok);
        if (unquoted !== null) names.add(unquoted);
      }
      atEntryStart = false;
    }
  }

  return names;
}

function isArrowFunctionAt(tokens, idx) {
  const tok = tokens[idx];
  if (!tok) return false;
  let pos = idx;
  if (tok.type === 'ident' && tok.value === 'async') {
    pos += 1;
  }
  const cur = tokens[pos];
  if (!cur) return false;
  if (cur.type === 'ident') {
    return tokens[pos + 1]?.type === 'punct' && tokens[pos + 1].value === '=>';
  }
  if (cur.type === 'punct' && cur.value === '(') {
    let depth = 1;
    let p = pos + 1;
    while (p < tokens.length && depth > 0) {
      if (tokens[p].type === 'punct' && tokens[p].value === '(') depth += 1;
      else if (tokens[p].type === 'punct' && tokens[p].value === ')') depth -= 1;
      p += 1;
    }
    return tokens[p]?.type === 'punct' && tokens[p].value === '=>';
  }
  return false;
}

function inspectExportTarget(tokens, idx, visited = new Set()) {
  const tok = tokens[idx];
  if (!tok) return { kind: 'none', methods: new Set() };

  if (
    (tok.type === 'ident' && tok.value === 'function') ||
    (tok.type === 'ident' &&
      tok.value === 'async' &&
      tokens[idx + 1]?.type === 'ident' &&
      tokens[idx + 1].value === 'function') ||
    isArrowFunctionAt(tokens, idx)
  ) {
    return { kind: 'function', methods: new Set() };
  }

  if (tok.type === 'punct' && tok.value === '{') {
    return { kind: 'object', methods: collectObjectPropertyNames(tokens, idx) };
  }

  if (tok.type === 'ident' && !visited.has(tok.value)) {
    const targetName = tok.value;
    visited.add(targetName);
    let depth = 0;
    for (let i = 0; i < tokens.length; i += 1) {
      const t = tokens[i];
      if (t.type === 'punct' && t.value === '{') depth += 1;
      else if (t.type === 'punct' && t.value === '}') depth = Math.max(0, depth - 1);
      if (depth !== 0) continue;

      if (
        (t.type === 'ident' &&
          t.value === 'function' &&
          tokens[i + 1]?.type === 'ident' &&
          tokens[i + 1].value === targetName) ||
        (t.type === 'ident' &&
          t.value === 'async' &&
          tokens[i + 1]?.type === 'ident' &&
          tokens[i + 1].value === 'function' &&
          tokens[i + 2]?.type === 'ident' &&
          tokens[i + 2].value === targetName)
      ) {
        return { kind: 'function', methods: new Set() };
      }

      if (
        t.type === 'ident' &&
        (t.value === 'const' || t.value === 'let' || t.value === 'var') &&
        tokens[i + 1]?.type === 'ident' &&
        tokens[i + 1].value === targetName &&
        tokens[i + 2]?.type === 'punct' &&
        tokens[i + 2].value === '='
      ) {
        return inspectExportTarget(tokens, i + 3, visited);
      }
    }
    return { kind: 'unknown', methods: new Set() };
  }

  return { kind: 'unknown', methods: new Set() };
}

function inspectDefaultExport(source) {
  const tokens = tokenizeJs(source);
  let braceDepth = 0;
  for (let i = 0; i < tokens.length - 1; i += 1) {
    const tok = tokens[i];
    if (tok.type === 'punct' && tok.value === '{') {
      braceDepth += 1;
      continue;
    }
    if (tok.type === 'punct' && tok.value === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      continue;
    }
    if (
      braceDepth === 0 &&
      tok.type === 'ident' &&
      tok.value === 'export' &&
      tokens[i + 1].type === 'ident' &&
      tokens[i + 1].value === 'default'
    ) {
      return inspectExportTarget(tokens, i + 2);
    }
  }
  return { kind: 'none', methods: new Set() };
}

/**
 * Checks ESM syntax for all provider scripts without executing module code.
 * Uses vm.SourceTextModule (in-process if enabled, otherwise a single batched Node subprocess)
 * for speed (~50ms vs ~13s spawning 33 node --check processes on Windows), falling back to
 * `node --input-type=module --check` if vm.SourceTextModule is unavailable.
 */
function checkEsmSyntaxBatch(items) {
  const failures = new Map();
  if (items.length === 0) return failures;

  if (typeof vm.SourceTextModule === 'function') {
    for (const item of items) {
      try {
        new vm.SourceTextModule(item.source, { identifier: item.label });
      } catch (err) {
        failures.set(item.label, err instanceof Error ? err.message : String(err));
      }
    }
    return failures;
  }

  const helper = `
    import fs from 'node:fs';
    import vm from 'node:vm';
    const items = JSON.parse(fs.readFileSync(0, 'utf8'));
    const out = [];
    for (const item of items) {
      try {
        new vm.SourceTextModule(item.source, { identifier: item.label });
      } catch (err) {
        out.push({ label: item.label, error: err instanceof Error ? err.message : String(err) });
      }
    }
    process.stdout.write(JSON.stringify(out));
  `;
  const batchRes = spawnSync(
    process.execPath,
    ['--no-warnings', '--experimental-vm-modules', '--input-type=module', '-e', helper],
    {
      input: JSON.stringify(items),
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  if (batchRes.status === 0 && batchRes.stdout) {
    try {
      for (const entry of JSON.parse(batchRes.stdout)) {
        failures.set(entry.label, entry.error);
      }
      return failures;
    } catch {
      // Fall through to per-file node --check fallback.
    }
  }

  for (const item of items) {
    const check = spawnSync(process.execPath, ['--input-type=module', '--check'], {
      input: item.source,
      encoding: 'utf8',
    });
    if (check.status !== 0) {
      const msg = (check.stderr || check.stdout || 'ESM syntax error').trim().split(/\r?\n/)[0];
      failures.set(item.label, msg);
    }
  }
  return failures;
}

export function validateExtensionsRoot(extensionsDir) {
  const errors = [];
  const counts = { ocr: 0, translators: 0 };
  const extensions = [];
  const syntaxQueue = [];

  if (!fs.existsSync(extensionsDir) || !fs.statSync(extensionsDir).isDirectory()) {
    errors.push(`Extensions root directory does not exist: ${extensionsDir}`);
    return { ok: false, errors, counts, extensions };
  }

  for (const category of CATEGORIES) {
    const categoryDir = path.join(extensionsDir, category.name);
    if (!fs.existsSync(categoryDir) || !fs.statSync(categoryDir).isDirectory()) {
      errors.push(`Missing extension category directory: ${category.name}/ (${categoryDir})`);
      continue;
    }

    const dirNames = fs
      .readdirSync(categoryDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    const seenIds = new Map();

    for (const dirName of dirNames) {
      const extDir = path.join(categoryDir, dirName);
      const label = `${category.name}/${dirName}`;
      counts[category.name] += 1;

      const manifestPath = path.join(extDir, 'manifest.json');
      let parsedIdentity = null;
      if (!fs.existsSync(manifestPath)) {
        errors.push(`${label}: missing manifest.json`);
      } else {
        let rawManifest;
        try {
          rawManifest = fs.readFileSync(manifestPath, 'utf8');
        } catch (err) {
          errors.push(`${label}: failed to read manifest.json (${err.message})`);
        }
        if (rawManifest !== undefined) {
          try {
            const manifest = JSON.parse(rawManifest);
            parsedIdentity = validateManifest(manifest, label, errors);
          } catch (err) {
            errors.push(`${label}: invalid JSON in manifest.json (${err.message})`);
          }
        }
      }

      if (parsedIdentity) {
        const idKey = parsedIdentity.id.toLowerCase();
        if (seenIds.has(idKey)) {
          errors.push(
            `${label}: duplicate extension id "${parsedIdentity.id}" in category "${category.name}" (already used by ${seenIds.get(idKey)})`,
          );
        } else {
          seenIds.set(idKey, label);
        }
        extensions.push({
          category: category.name,
          dirName,
          id: parsedIdentity.id,
          name: parsedIdentity.name,
        });
      }

      const providerPath = path.join(extDir, 'provider.js');
      if (!fs.existsSync(providerPath)) {
        errors.push(`${label}: missing provider.js`);
        continue;
      }

      let source;
      try {
        source = fs.readFileSync(providerPath, 'utf8');
      } catch (err) {
        errors.push(`${label}: failed to read provider.js (${err.message})`);
        continue;
      }

      if (source.trim().length === 0) {
        errors.push(`${label}: provider.js is empty`);
        continue;
      }

      syntaxQueue.push({
        label,
        source,
        requiredMethods: category.requiredMethods,
      });
    }
  }

  const syntaxFailures = checkEsmSyntaxBatch(syntaxQueue);
  for (const item of syntaxQueue) {
    const syntaxErr = syntaxFailures.get(item.label);
    if (syntaxErr) {
      errors.push(`${item.label}: syntax error in provider.js (${syntaxErr})`);
      continue;
    }

    const exported = inspectDefaultExport(item.source);
    if (exported.kind === 'none') {
      errors.push(`${item.label}: provider.js must contain an "export default" entrypoint`);
    } else if (exported.kind === 'function') {
      // Direct default function matches runtime/module_exec.rs call_exported_entrypoint().
    } else if (exported.kind === 'object') {
      const hasRequired = item.requiredMethods.some((m) => exported.methods.has(m));
      if (!hasRequired) {
        errors.push(
          `${item.label}: provider.js default export must define one of [${item.requiredMethods.join(', ')}] or export a function directly`,
        );
      }
    } else {
      errors.push(
        `${item.label}: provider.js default export must be a function or object defining one of [${item.requiredMethods.join(', ')}]`,
      );
    }
  }

  return { ok: errors.length === 0, errors, counts, extensions };
}

function main() {
  const targetDir = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.resolve(process.cwd(), 'extensions');
  const result = validateExtensionsRoot(targetDir);
  if (!result.ok) {
    console.error(`Extensions check FAILED (${result.errors.length} error(s)):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    return 1;
  }
  console.log(
    `Extensions check passed (${result.counts.ocr} OCR, ${result.counts.translators} translator extensions verified).`,
  );
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = main();
}
