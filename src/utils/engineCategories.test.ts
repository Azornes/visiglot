import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeOcrId,
  areOcrIdsEquivalent,
  getOcrDisplayName,
  buildTranslationSelectGroups,
  cleanPluginName,
  getPluginExecutionMethod,
} from './engineCategories.ts';
import { getTranslatorInfo } from './translatorDetails.ts';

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
  assert.equal(canonicalizeOcrId('mirage'), 'mirage_ocr');
  assert.equal(canonicalizeOcrId('mirage_ocr'), 'mirage_ocr');
  assert.equal(canonicalizeOcrId('cactus_mirage'), 'mirage_ocr');
});

test('areOcrIdsEquivalent matches different alias pairs', () => {
  assert.equal(areOcrIdsEquivalent('windows_ocr', 'windows_local'), true);
  assert.equal(areOcrIdsEquivalent('windows', 'plugin:windows_ocr'), true);
  assert.equal(areOcrIdsEquivalent('tesseract', 'tesseract_ocr'), true);
  assert.equal(areOcrIdsEquivalent('rapid', 'rapid_ocr'), true);
  assert.equal(areOcrIdsEquivalent('mirage', 'plugin:mirage_ocr'), true);
  assert.equal(areOcrIdsEquivalent('windows_ocr', 'tesseract'), false);
});

test('getOcrDisplayName returns unified display name for aliases', () => {
  assert.equal(getOcrDisplayName('windows_local'), 'Windows OCR');
  assert.equal(getOcrDisplayName('windows_ocr'), 'Windows OCR');
  assert.equal(getOcrDisplayName('tesseract_ocr'), 'Tesseract');
  assert.equal(getOcrDisplayName('rapid'), 'RapidOCR');
  assert.equal(getOcrDisplayName('mirage_ocr'), 'Mirage OCR (Cactus)');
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

test('buildTranslationSelectGroups filters unready providers when hideUnready is true', () => {
  // When hideUnready is true and no DeepL API key is provided, DeepL should not be included
  const groupsWithoutKey = buildTranslationSelectGroups({
    hideUnready: true,
    deeplApiKey: '',
    openaiApiKey: '',
  });

  const apiGroupWithoutKey = groupsWithoutKey.find(
    (g) => g.label === 'Oficjalne API (Wymaga Własnego Klucza)'
  );
  // Without apiKeyDynamic or ready official APIs, group should either not exist or not have DeepL
  assert.ok(
    !apiGroupWithoutKey || !apiGroupWithoutKey.options.some((o) => o.value === 'DeepL'),
    'DeepL should be hidden when hideUnready is true and deeplApiKey is empty'
  );

  // When deeplApiKey is provided, DeepL should appear
  const groupsWithKey = buildTranslationSelectGroups({
    hideUnready: true,
    deeplApiKey: 'valid-test-key',
  });
  const apiGroupWithKey = groupsWithKey.find(
    (g) => g.label === 'Oficjalne API (Wymaga Własnego Klucza)'
  );
  assert.ok(apiGroupWithKey, 'API group should be present when key is provided');
  assert.ok(
    apiGroupWithKey.options.some((o) => o.value === 'DeepL'),
    'DeepL should be present when deeplApiKey is provided'
  );

  // When CustomLLM is pointing to localhost, it should be ready without an API key
  const groupsWithLocalLlm = buildTranslationSelectGroups({
    hideUnready: true,
    openaiApiKey: '',
    openaiApiUrl: 'http://localhost:11434/v1',
  });
  const llmGroupLocal = groupsWithLocalLlm.find(
    (g) => g.label === 'Sztuczna Inteligencja (LLM & Offline)'
  );
  assert.ok(
    llmGroupLocal?.options.some((o) => o.value === 'CustomLLM'),
    'Local Ollama/LM Studio CustomLLM should remain ready without an API key'
  );
});

test('getPluginExecutionMethod accurately classifies OCR engines', () => {
  // Local offline OCR
  assert.equal(getPluginExecutionMethod('windows_ocr', 'ocr').type, 'local');
  assert.equal(getPluginExecutionMethod('tesseract_ocr', 'ocr').type, 'local');
  assert.equal(getPluginExecutionMethod('rapid_ocr', 'ocr').type, 'local');
  assert.equal(getPluginExecutionMethod('capture2text_ocr', 'ocr').type, 'local');
  assert.equal(getPluginExecutionMethod('text_hooker', 'ocr').type, 'local');
  assert.equal(getPluginExecutionMethod('example-template', 'ocr').type, 'local');

  // Cloud API OCR
  assert.equal(getPluginExecutionMethod('baidu_ocr', 'ocr').type, 'api');
  assert.equal(getPluginExecutionMethod('google_vision_ocr', 'ocr').type, 'api');

  // Web scrapers / free proxy OCR
  assert.equal(getPluginExecutionMethod('google_vision_free', 'ocr').type, 'scraper');
  assert.equal(getPluginExecutionMethod('ocr_space', 'ocr').type, 'scraper');
});

test('getPluginExecutionMethod accurately classifies translator engines', () => {
  // Scrapers
  assert.equal(getPluginExecutionMethod('google_free_translator', 'translator').type, 'scraper');
  assert.equal(getPluginExecutionMethod('bing', 'translator').type, 'scraper');
  assert.equal(getPluginExecutionMethod('yandex', 'translator').type, 'scraper');
  assert.equal(getPluginExecutionMethod('reverso', 'translator').type, 'scraper');

  // Cloud API
  assert.equal(getPluginExecutionMethod('deepl_translator', 'translator').type, 'api');
  assert.equal(getPluginExecutionMethod('grok_translator', 'translator').type, 'api');
  assert.equal(getPluginExecutionMethod('gemini', 'translator').type, 'api');
  assert.equal(getPluginExecutionMethod('itranslate', 'translator').type, 'api');

  // AI / LLM
  assert.equal(getPluginExecutionMethod('custom_llm_translator', 'translator').type, 'llm');
  assert.equal(getPluginExecutionMethod('duckduckgo', 'translator').type, 'llm');

  // Local / echo
  assert.equal(getPluginExecutionMethod('echo_translator', 'translator').type, 'local');
});

test('getPluginExecutionMethod accurately classifies speech engines', () => {
  assert.equal(getPluginExecutionMethod('groq_whisper', 'speech').type, 'api');
  assert.equal(getPluginExecutionMethod('openai_whisper', 'speech').type, 'api');
  assert.equal(getPluginExecutionMethod('custom_whisper', 'speech').type, 'api');
  assert.equal(getPluginExecutionMethod('edge_speech', 'speech').type, 'local');
});

test('getTranslatorInfo returns rich details and supported languages', () => {
  const google = getTranslatorInfo('GoogleFree');
  assert.equal(google.name, 'Google Translate');
  assert.equal(google.supportsAutoDetect, true);
  assert.ok(google.languagesCount.includes('130+'));
  assert.ok(google.supportedLanguages.some((l) => l.code === 'pl'));
  assert.ok(google.supportedLanguages.some((l) => l.code === 'en'));
  assert.ok(google.highlights.length >= 2);

  const deepl = getTranslatorInfo('DeepL');
  assert.equal(deepl.name, 'DeepL API');
  assert.equal(deepl.requiresApiKey, true);
  assert.ok(deepl.supportedLanguages.some((l) => l.code === 'pl'));

  const papago = getTranslatorInfo('papago');
  assert.equal(papago.name, 'Naver Papago');
  assert.ok(papago.specializationBadge?.includes('Japoński'));
  assert.ok(papago.supportedLanguages.some((l) => l.code === 'ja'));
  assert.ok(papago.supportedLanguages.some((l) => l.code === 'ko'));

  const transmart = getTranslatorInfo('transmart');
  assert.equal(transmart.name, 'Tencent TranSmart');
  assert.ok(transmart.specializationBadge?.includes('Donghua'));

  const customLlm = getTranslatorInfo('CustomLLM');
  assert.ok(customLlm.name.includes('LLM'));
  assert.ok(customLlm.highlights.some((h) => h.includes('Ollama')));

  const disabled = getTranslatorInfo('Disabled');
  assert.equal(disabled.category, 'disabled');
  assert.equal(disabled.supportedLanguages.length, 0);
});

test('buildTranslationSelectGroups populates infoData for every option', () => {
  const groups = buildTranslationSelectGroups();
  for (const group of groups) {
    for (const option of group.options) {
      assert.ok(option.infoData, `Option ${option.value} in group ${group.label} must have infoData`);
      assert.ok(option.infoData.name, `Option ${option.value} must have a valid infoData.name`);
      assert.ok(option.infoData.languagesCount, `Option ${option.value} must have a valid languagesCount`);
    }
  }
});
