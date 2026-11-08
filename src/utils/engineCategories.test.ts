import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeOcrId,
  areOcrIdsEquivalent,
  getOcrDisplayName,
  buildTranslationSelectGroups,
  cleanPluginName,
} from './engineCategories.ts';

test('canonicalizeOcrId normalizes windows ocr aliases', () => {
  assert.equal(canonicalizeOcrId('windows_ocr'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('windows_local'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('windows'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('WINDOWS'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('plugin:windows_ocr'), 'windows_ocr');
});

test('canonicalizeOcrId normalizes other known engines', () => {
  assert.equal(canonicalizeOcrId('google_free'), 'google_free');
  assert.equal(canonicalizeOcrId('google_vision_free'), 'google_free');
  assert.equal(canonicalizeOcrId('dynamic:google_vision_free'), 'google_free');

  assert.equal(canonicalizeOcrId('tesseract'), 'tesseract');
  assert.equal(canonicalizeOcrId('tesseract_ocr'), 'tesseract');
  assert.equal(canonicalizeOcrId('plugin:tesseract_ocr'), 'tesseract');

  assert.equal(canonicalizeOcrId('rapid_ocr'), 'rapid_ocr');
  assert.equal(canonicalizeOcrId('rapid'), 'rapid_ocr');

  assert.equal(canonicalizeOcrId('baidu'), 'baidu');
  assert.equal(canonicalizeOcrId('baidu_ocr'), 'baidu');

  assert.equal(canonicalizeOcrId('capture2text'), 'capture2text');
  assert.equal(canonicalizeOcrId('capture2text_ocr'), 'capture2text');

  assert.equal(canonicalizeOcrId('google_api'), 'google_vision_ocr');
  assert.equal(canonicalizeOcrId('google_vision'), 'google_vision_ocr');
  assert.equal(canonicalizeOcrId('google_vision_ocr'), 'google_vision_ocr');
});

test('areOcrIdsEquivalent matches different alias pairs', () => {
  assert.equal(areOcrIdsEquivalent('windows_ocr', 'windows_local'), true);
  assert.equal(areOcrIdsEquivalent('windows', 'plugin:windows_ocr'), true);
  assert.equal(areOcrIdsEquivalent('tesseract', 'tesseract_ocr'), true);
  assert.equal(areOcrIdsEquivalent('rapid', 'rapid_ocr'), true);
  assert.equal(areOcrIdsEquivalent('windows_ocr', 'tesseract'), false);
});

test('getOcrDisplayName returns unified display name for aliases', () => {
  assert.equal(getOcrDisplayName('windows_local'), 'Windows OCR');
  assert.equal(getOcrDisplayName('windows_ocr'), 'Windows OCR');
  assert.equal(getOcrDisplayName('tesseract_ocr'), 'Tesseract');
  assert.equal(getOcrDisplayName('rapid'), 'RapidOCR');
});

test('cleanPluginName strips .dll and .rs suffixes', () => {
  assert.equal(cleanPluginName('Grok Translator (.dll)'), 'Grok Translator');
  assert.equal(cleanPluginName('Custom STT (.rs)'), 'Custom STT');
  assert.equal(cleanPluginName('Standard Plugin'), 'Standard Plugin');
});

test('buildTranslationSelectGroups builds default groups with standard engines', () => {
  const groups = buildTranslationSelectGroups();
  assert.equal(groups.length, 4);
  assert.equal(groups[0].label, 'Darmowe Silniki Web (Bez Klucza API)');
  assert.equal(groups[1].label, 'Oficjalne API (Wymaga Własnego Klucza)');
  assert.equal(groups[2].label, 'Sztuczna Inteligencja (LLM & Offline)');
  assert.equal(groups[3].label, 'Inne Opcje');

  // Verify default options
  const webOptions = groups[0].options.map((o) => o.value);
  assert.ok(webOptions.includes('GoogleFree'));

  const apiOptions = groups[1].options.map((o) => o.value);
  assert.ok(apiOptions.includes('DeepL'));
  assert.ok(apiOptions.includes('Grok'));

  const llmOptions = groups[2].options.map((o) => o.value);
  assert.ok(llmOptions.includes('GrokWeb'));
  assert.ok(llmOptions.includes('CustomLLM'));
  assert.ok(llmOptions.includes('Multi'));
});

test('buildTranslationSelectGroups handles disabled option flag and external plugins', () => {
  const withoutDisabled = buildTranslationSelectGroups({ includeDisabledOption: false });
  assert.equal(withoutDisabled.length, 3);
  assert.ok(!withoutDisabled.some((g) => g.label === 'Inne Opcje'));

  const withPlugins = buildTranslationSelectGroups({
    nativePlugins: [
      {
        id: 'google_free_translator',
        name: 'Google Free (.dll)',
        file_name: 'google_free.dll',
        path: 'plugins/google_free.dll',
        has_ocr: false,
        has_translator: true,
        has_speech: false,
      },
      {
        id: 'community_deepseek',
        name: 'DeepSeek (.dll)',
        file_name: 'deepseek.dll',
        path: 'plugins/deepseek.dll',
        has_ocr: false,
        has_translator: true,
        has_speech: false,
      },
    ],
  });

  // Builtin plugin should give .DLL badge to GoogleFree
  const googleOption = withPlugins[0].options.find((o) => o.value === 'GoogleFree');
  assert.equal(googleOption?.badge, '.DLL');

  // External plugin should add a 5th group
  const externalGroup = withPlugins.find((g) => g.label === 'Zewnętrzne Wtyczki C-ABI (.dll)');
  assert.ok(externalGroup);
  assert.equal(externalGroup?.options[0].value, 'plugin:community_deepseek');
  assert.equal(externalGroup?.options[0].label, 'DeepSeek');
});
