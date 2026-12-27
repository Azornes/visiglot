import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { validateExtensionsRoot } from './check-extensions.mjs';

function makeTempExtensionsRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'visiglot-ext-check-'));
  fs.mkdirSync(path.join(root, 'ocr'), { recursive: true });
  fs.mkdirSync(path.join(root, 'translators'), { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function writeExtension(root, category, dirName, manifestContent, providerContent) {
  const dir = path.join(root, category, dirName);
  fs.mkdirSync(dir, { recursive: true });
  if (manifestContent !== null) {
    const raw =
      typeof manifestContent === 'string'
        ? manifestContent
        : JSON.stringify(manifestContent, null, 2);
    fs.writeFileSync(path.join(dir, 'manifest.json'), raw, 'utf8');
  }
  if (providerContent !== null) {
    fs.writeFileSync(path.join(dir, 'provider.js'), providerContent, 'utf8');
  }
}

test('passes for valid OCR and translator extensions including direct default functions', (t) => {
  const root = makeTempExtensionsRoot(t);
  writeExtension(
    root,
    'ocr',
    'demo_ocr',
    {
      id: 'demo_ocr',
      name: 'Demo OCR',
      version: '1.0.0',
      description: 'Valid OCR extension',
      enabled: true,
      priority: 80,
      config_schema: [
        {
          id: 'api_key',
          label: 'API Key',
          type: 'secret',
          required: false,
        },
      ],
    },
    'export default { async recognize(img, lang, ctx) { return img + lang; } };',
  );
  writeExtension(
    root,
    'ocr',
    'alt_ocr',
    {
      id: 'alt_ocr',
      name: 'Alt OCR',
    },
    'export default { ocr: async (img) => ({ text: img }) };',
  );
  writeExtension(
    root,
    'translators',
    'demo_tr',
    {
      id: 'demo_tr',
      name: 'Demo Translator',
      version: '1.2.0',
      description: 'Valid translator',
      enabled: true,
      priority: 100,
      configSchema: [
        {
          id: 'mode',
          label: 'Mode',
          type: 'select',
          options: [{ value: 'fast', label: 'Fast' }],
        },
      ],
    },
    'export default { async translate(text) { return text; } };',
  );
  writeExtension(
    root,
    'translators',
    'fn_tr',
    {
      id: 'fn_tr',
      name: 'Direct Function Translator',
    },
    'export default async function (text) { return `echo: ${text}`; }',
  );
  writeExtension(
    root,
    'translators',
    'ident_tr',
    {
      id: 'ident_tr',
      name: 'Identifier Export Translator',
    },
    'const provider = { translate: (t) => t }; export default provider;',
  );

  const res = validateExtensionsRoot(root);
  assert.equal(res.ok, true, res.errors.join('\n'));
  assert.equal(res.counts.ocr, 2);
  assert.equal(res.counts.translators, 3);
  assert.equal(res.errors.length, 0);
});

test('flags missing required manifest fields and invalid field types', (t) => {
  const root = makeTempExtensionsRoot(t);
  writeExtension(
    root,
    'translators',
    'missing_fields',
    {
      version: '1.0.0',
      enabled: 'yes',
      priority: 1.5,
      configSchema: [{ id: '', label: 'Bad', type: 'unknown' }],
    },
    'export default { translate(t) { return t; } };',
  );

  const res = validateExtensionsRoot(root);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('"id" is required')));
  assert.ok(res.errors.some((e) => e.includes('"name" is required')));
  assert.ok(res.errors.some((e) => e.includes('"enabled" must be a boolean')));
  assert.ok(res.errors.some((e) => e.includes('"priority" must be a 32-bit integer')));
  assert.ok(res.errors.some((e) => e.includes('configSchema[0].id')));
  assert.ok(res.errors.some((e) => e.includes('configSchema[0].type')));
});

test('flags duplicate configSchema/config_schema alias fields', (t) => {
  const root = makeTempExtensionsRoot(t);
  writeExtension(
    root,
    'ocr',
    'dup_alias',
    {
      id: 'dup_alias',
      name: 'Dup Alias',
      configSchema: [],
      config_schema: [],
    },
    'export default { recognize() { return ""; } };',
  );

  const res = validateExtensionsRoot(root);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('duplicate alias fields')));
});

test('flags invalid JSON in manifest.json', (t) => {
  const root = makeTempExtensionsRoot(t);
  writeExtension(
    root,
    'translators',
    'bad_json',
    '{ "id": "bad_json", ',
    'export default { translate(t) { return t; } };',
  );

  const res = validateExtensionsRoot(root);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('invalid JSON in manifest.json')));
});

test('flags duplicate IDs within the same category case-insensitively', (t) => {
  const root = makeTempExtensionsRoot(t);
  writeExtension(
    root,
    'translators',
    'first',
    { id: 'MyEngine', name: 'First' },
    'export default { translate(t) { return t; } };',
  );
  writeExtension(
    root,
    'translators',
    'second',
    { id: 'myengine', name: 'Second' },
    'export default { translate(t) { return t; } };',
  );

  const res = validateExtensionsRoot(root);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('duplicate extension id')));
});

test('flags missing or empty provider.js', (t) => {
  const root = makeTempExtensionsRoot(t);
  writeExtension(root, 'ocr', 'missing_js', { id: 'missing_js', name: 'Missing JS' }, null);
  writeExtension(root, 'ocr', 'empty_js', { id: 'empty_js', name: 'Empty JS' }, '   \n  ');

  const res = validateExtensionsRoot(root);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('missing_js: missing provider.js')));
  assert.ok(res.errors.some((e) => e.includes('empty_js: provider.js is empty')));
});

test('flags syntax errors in provider.js', (t) => {
  const root = makeTempExtensionsRoot(t);
  writeExtension(
    root,
    'translators',
    'syntax_err',
    { id: 'syntax_err', name: 'Syntax Error' },
    'export default { translate(t) { return (t; } };',
  );

  const res = validateExtensionsRoot(root);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('syntax error in provider.js')));
});

test('flags missing required entrypoint methods and missing export default', (t) => {
  const root = makeTempExtensionsRoot(t);
  writeExtension(
    root,
    'ocr',
    'wrong_method',
    { id: 'wrong_method', name: 'Wrong Method' },
    'export default { translate(t) { return t; } };',
  );
  writeExtension(
    root,
    'translators',
    'no_default',
    { id: 'no_default', name: 'No Default' },
    'export const translate = (t) => t;',
  );
  writeExtension(
    root,
    'translators',
    'wrong_tr_method',
    { id: 'wrong_tr_method', name: 'Wrong Translator Method' },
    'export default { async run(t) { return t; } };',
  );

  const res = validateExtensionsRoot(root);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('ocr/wrong_method')));
  assert.ok(res.errors.some((e) => e.includes('must contain an "export default" entrypoint')));
  assert.ok(res.errors.some((e) => e.includes('translators/wrong_tr_method')));
});
