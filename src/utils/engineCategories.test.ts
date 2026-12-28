import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeOcrId,
  areOcrIdsEquivalent,
  getOcrDisplayName,
  buildTranslationSelectGroups,
  buildSpeechSelectGroups,
  buildOcrSelectGroups,
  buildTtsSelectGroups,
  buildLlmPresetSelectGroups,
  cleanPluginName,
  getPluginExecutionMethod,
  isLocalLlmEndpoint,
  isTranslationProviderReady,
  buildQuickTranslatorOptions,
  createPluginDisabledChecker,
  hasNativePlugin,
  filterExternalNativePlugins,
  buildExternalNativePluginOptions,
} from './engineCategories.ts';
import { getTranslatorInfo, normalizeTranslatorId, registerDynamicTranslatorDetails, registerDynamicOcrDetails } from './translatorDetails.ts';
import { changeLanguage, DEFAULT_LOCALE } from '../i18n/index.ts';

before(async () => {
  await changeLanguage('en');
});

after(async () => {
  await changeLanguage(DEFAULT_LOCALE);
});

// Bootstrap dynamic extensions for unit tests
registerDynamicOcrDetails([
  {
    id: 'ocr_space',
    name: 'OCR.space',
    executionType: 'scraper',
    version: '1.0.0',
    description: 'OCR.space Web Engine',
    enabled: true,
  },
]);

registerDynamicTranslatorDetails([
  { id: 'itranslate', name: 'iTranslate', executionType: 'api', version: '1.0.0', description: 'iTranslate API' },
  {
    id: 'gemini',
    name: 'Google Gemini',
    executionType: 'llm',
    version: '1.0.0',
    description: 'Google Gemini API',
    configSchema: [{ id: 'api_key', label: 'Key', type: 'secret' }],
  },
  { id: 'ai_free_scraper_mock', name: 'Free AI Scraper Mock', executionType: 'llm', version: '1.0.0', description: 'AI Scraper Mock' },
  {
    id: 'papago',
    name: 'Naver Papago',
    version: '1.0.0',
    description: 'Naver Papago neural translator',
    specialization: 'Król Japoński / Koreański',
    supportedLanguages: ['ko', 'ja', 'zh', 'en', 'pl', 'es', 'fr', 'vi', 'th', 'id', 'ru', 'de', 'it'],
  },
  {
    id: 'transmart',
    name: 'Tencent TranSmart',
    version: '1.0.0',
    description: 'Tencent TranSmart translator',
    specialization: 'Donghua & Xianxia Master',
    supportedLanguages: ['zh', 'en', 'pl', 'ja', 'ko'],
  },
]);

test('canonicalizeOcrId normalizes windows ocr aliases', () => {
  assert.equal(canonicalizeOcrId('windows_ocr'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('windows_local'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('windows'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('WINDOWS'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('plugin:windows_ocr'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('one_ocr'), 'one_ocr');
  assert.equal(canonicalizeOcrId('oneocr'), 'one_ocr');
  assert.equal(canonicalizeOcrId('windows_oneocr'), 'one_ocr');
  assert.equal(canonicalizeOcrId('plugin:one_ocr'), 'one_ocr');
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
  assert.equal(canonicalizeOcrId('cactus'), 'mirage_ocr');
  assert.equal(canonicalizeOcrId('cactus_mirage'), 'mirage_ocr');
  assert.equal(canonicalizeOcrId('snipping_ocr'), 'one_ocr');
  assert.equal(canonicalizeOcrId('pp_ocrv6:tiny'), 'pp_ocrv6:tiny');
  assert.equal(canonicalizeOcrId('pp_ocrv6:base'), 'pp_ocrv6:medium');
  assert.equal(canonicalizeOcrId('pp_ocrv6:server'), 'pp_ocrv6:medium');
  assert.equal(canonicalizeOcrId('pp_ocrv6:medium'), 'pp_ocrv6:medium');
  assert.equal(canonicalizeOcrId('pp_ocrv6_tiny'), 'pp_ocrv6:tiny');
  assert.equal(canonicalizeOcrId('pp_ocrv6_small'), 'pp_ocrv6:small');
  assert.equal(canonicalizeOcrId('pp_ocrv6_medium'), 'pp_ocrv6:medium');
  assert.equal(canonicalizeOcrId('ppocrv6'), 'pp_ocrv6');
  assert.equal(canonicalizeOcrId('pp_doclayout'), 'pp_doclayout');
  assert.equal(canonicalizeOcrId('doclayout'), 'pp_doclayout');
  assert.equal(canonicalizeOcrId('ocr_space'), 'ocr_space');
  assert.equal(canonicalizeOcrId('dynamic:ocr_space'), 'ocr_space');
  assert.equal(canonicalizeOcrId('ocrspace'), 'ocr_space');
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
  assert.equal(getOcrDisplayName('pp_ocrv6:tiny'), 'PP-OCRv6 Tiny (Ultra-fast)');
  assert.equal(getOcrDisplayName('pp_ocrv6:medium'), 'PP-OCRv6 Medium (Server)');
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
  assert.equal(groups[0].label, 'Other Options');
  assert.equal(groups[1].label, 'Free Web Engines (No API Key)');
  assert.equal(groups[2].label, 'Official API (Requires Own Key)');
  assert.equal(groups[3].label, 'Artificial Intelligence (LLM) & Offline');

  // Verify default options
  const disabledOptions = groups[0].options.map((o) => o.value);
  assert.ok(disabledOptions.includes('Disabled'));

  const disabledOpt = groups[0].options.find((o) => o.value === 'Disabled');
  assert.equal(disabledOpt?.readiness?.status, 'disabled');

  const webOptions = groups[1].options.map((o) => o.value);
  assert.ok(webOptions.includes('GoogleFree'));

  const googleOpt = groups[1].options.find((o) => o.value === 'GoogleFree');
  assert.equal(googleOpt?.readiness?.status, 'ready');
  assert.equal(googleOpt?.readiness?.dotColor, 'bg-emerald-500');

  const deeplOpt = groups[2].options.find((o) => o.value === 'DeepL');
  assert.equal(deeplOpt?.readiness?.status, 'needs_config');
  assert.equal(deeplOpt?.readiness?.dotColor, 'bg-amber-400');

  const apiOptions = groups[2].options.map((o) => o.value);
  assert.ok(apiOptions.includes('DeepL'));
  assert.ok(apiOptions.includes('Grok'));

  const grokApiOpt = groups[2].options.find((o) => o.value === 'Grok');
  assert.equal(grokApiOpt?.iconId, 'grok');

  const llmOptions = groups[3].options.map((o) => o.value);
  assert.ok(llmOptions.includes('GrokWeb'));
  assert.ok(llmOptions.includes('CustomLLM'));
  assert.ok(llmOptions.includes('Multi'));

  const grokWebOpt = groups[3].options.find((o) => o.value === 'GrokWeb');
  assert.equal(grokWebOpt?.iconId, 'grok');
});

test('buildTranslationSelectGroups handles disabled option flag and external plugins', () => {
  const withoutDisabled = buildTranslationSelectGroups({ includeDisabledOption: false });
  assert.equal(withoutDisabled.length, 3);
  assert.ok(!withoutDisabled.some((g) => g.label === 'Other Options'));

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
  const webGroup = withPlugins.find((g) => g.label === 'Free Web Engines (No API Key)');
  const googleOption = webGroup?.options.find((o) => o.value === 'GoogleFree');
  assert.equal(googleOption?.badge, '.DLL');

  // External plugin should add a 5th group and preserve plugin:<id> iconId for brand matching
  const externalGroup = withPlugins.find((g) => g.label === 'External C-ABI Plugins (.dll)');
  assert.ok(externalGroup);
  assert.equal(externalGroup?.options[0].value, 'plugin:community_deepseek');
  assert.equal(externalGroup?.options[0].label, 'DeepSeek');
  assert.equal(externalGroup?.options[0].iconId, 'plugin:community_deepseek');
});

test('buildTranslationSelectGroups filters unready providers when hideUnready is true', () => {
  // When hideUnready is true and no DeepL API key is provided, DeepL should not be included
  const groupsWithoutKey = buildTranslationSelectGroups({
    hideUnready: true,
    deeplApiKey: '',
    openaiApiKey: '',
  });

  const apiGroupWithoutKey = groupsWithoutKey.find(
    (g) => g.label === 'Official API (Requires Own Key)'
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
    (g) => g.label === 'Official API (Requires Own Key)'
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
    (g) => g.label.includes('LLM')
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
  assert.equal(getPluginExecutionMethod('capture2text_ocr', 'ocr').type, 'local');
  assert.equal(getPluginExecutionMethod('text_hooker', 'ocr').type, 'local');
  assert.equal(getPluginExecutionMethod('example-template', 'ocr').type, 'local');

  // Local Neural ONNX OCR
  const rapid = getPluginExecutionMethod('rapid_ocr', 'ocr');
  assert.equal(rapid.type, 'local');
  assert.equal(rapid.isLocal, true);
  assert.equal(rapid.isAi, true);
  assert.equal(rapid.aiType, 'neural');

  const ppOcr = getPluginExecutionMethod('pp_ocrv6', 'ocr');
  assert.equal(ppOcr.type, 'local');
  assert.equal(ppOcr.isLocal, true);
  assert.equal(ppOcr.isAi, true);
  assert.equal(ppOcr.aiType, 'neural');

  // Mirage OCR (Cactus VLM - 100% Local AI Vision-Language Model)
  const mirage = getPluginExecutionMethod('mirage_ocr', 'ocr');
  assert.equal(mirage.type, 'llm');
  assert.equal(mirage.isLocal, true);
  assert.equal(mirage.isAi, true);
  assert.equal(mirage.aiType, 'vlm');
  assert.ok(mirage.badges.some((b) => b.text === 'Local'));
  assert.ok(mirage.badges.some((b) => b.text === 'AI / VLM'));

  // Cloud API OCR
  const baidu = getPluginExecutionMethod('baidu_ocr', 'ocr');
  assert.equal(baidu.type, 'api');
  assert.equal(baidu.isLocal, false);
  assert.equal(baidu.isCloudApi, true);

  const gVision = getPluginExecutionMethod('google_vision_ocr', 'ocr');
  assert.equal(gVision.type, 'api');
  assert.equal(gVision.isLocal, false);
  assert.equal(gVision.isCloudApi, true);
  assert.equal(gVision.isAi, false);

  // Web scrapers / free proxy OCR
  assert.equal(getPluginExecutionMethod('google_vision_free', 'ocr').type, 'scraper');
  assert.equal(getPluginExecutionMethod('ocr_space', 'ocr').type, 'scraper');
});

test('getPluginExecutionMethod accurately classifies translator engines', () => {
  // Scrapers
  assert.equal(getPluginExecutionMethod('google_free_translator', 'translator').type, 'scraper');
  assert.equal(getPluginExecutionMethod('bing', 'translator').type, 'scraper');
  assert.equal(getPluginExecutionMethod('yandex', 'translator').type, 'scraper');
  assert.equal(getPluginExecutionMethod('mymemory', 'translator').type, 'scraper');

  // Cloud API
  const deepl = getPluginExecutionMethod('deepl_translator', 'translator');
  assert.equal(deepl.type, 'api');
  assert.equal(deepl.isCloudApi, true);
  assert.equal(deepl.isLocal, false);

  const gemini = getPluginExecutionMethod('gemini', 'translator');
  assert.equal(gemini.type, 'llm');
  assert.equal(gemini.isCloudApi, true);
  assert.equal(gemini.isAi, true);

  assert.equal(getPluginExecutionMethod('itranslate', 'translator').type, 'api');

  // AI / LLM
  const grok = getPluginExecutionMethod('grok_translator', 'translator');
  assert.equal(grok.type, 'llm');
  assert.equal(grok.isAi, true);
  assert.equal(grok.isCloudApi, true);
  assert.equal(grok.isLocal, false);

  const customLlm = getPluginExecutionMethod('custom_llm_translator', 'translator');
  assert.equal(customLlm.type, 'llm');
  assert.equal(customLlm.isAi, true);
  assert.equal(customLlm.isLocal, true);
  assert.equal(customLlm.isCloudApi, true);

  const aiScraper = getPluginExecutionMethod('ai_free_scraper_mock', 'translator');
  assert.equal(aiScraper.type, 'llm');
  assert.equal(aiScraper.isAi, true);
  assert.equal(aiScraper.isScraper, true);

  // Local / echo
  assert.equal(getPluginExecutionMethod('echo_translator', 'translator').type, 'local');
});

test('getPluginExecutionMethod accurately classifies speech engines', () => {
  const groq = getPluginExecutionMethod('groq_whisper', 'speech');
  assert.equal(groq.type, 'api');
  assert.equal(groq.isCloudApi, true);
  assert.equal(groq.isAi, true);

  const openaiWhisper = getPluginExecutionMethod('openai_whisper', 'speech');
  assert.equal(openaiWhisper.type, 'api');
  assert.equal(openaiWhisper.isCloudApi, true);
  assert.equal(openaiWhisper.isAi, true);

  const customWhisper = getPluginExecutionMethod('custom_whisper', 'speech');
  assert.equal(customWhisper.type, 'api');
  assert.equal(customWhisper.isCloudApi, true);
  assert.equal(customWhisper.isAi, true);

  const edge = getPluginExecutionMethod('edge_speech', 'speech');
  assert.equal(edge.type, 'local');
  assert.equal(edge.isLocal, true);
});

test('getPluginExecutionMethod accurately classifies tts engines', () => {
  const piper = getPluginExecutionMethod('piper_tts', 'tts');
  assert.equal(piper.type, 'local');
  assert.equal(piper.isLocal, true);
  assert.equal(piper.isAi, true);
  assert.equal(piper.aiType, 'neural');
  assert.ok(piper.badges.some((b) => b.text === 'Local'));
  assert.ok(piper.badges.some((b) => b.text === 'Neural VITS'));

  const pocket = getPluginExecutionMethod('pocket_tts', 'tts');
  assert.equal(pocket.type, 'local');
  assert.equal(pocket.isLocal, true);
  assert.equal(pocket.isAi, true);
  assert.equal(pocket.aiType, 'neural');

  const webSpeech = getPluginExecutionMethod('web_speech', 'tts');
  assert.equal(webSpeech.type, 'local');
  assert.equal(webSpeech.isLocal, true);

  const openaiTts = getPluginExecutionMethod('openai', 'tts');
  assert.equal(openaiTts.type, 'api');
  assert.equal(openaiTts.isCloudApi, true);
  assert.equal(openaiTts.isAi, true);
});

test('getTranslatorInfo returns rich details and supported languages', () => {
  registerDynamicTranslatorDetails([
    {
      id: 'papago',
      name: 'Naver Papago',
      version: '1.0.0',
      description: 'Naver Papago neural translator',
      specialization: 'Król Japoński / Koreański',
      supportedLanguages: ['ko', 'ja', 'zh', 'en', 'pl', 'es', 'fr', 'vi', 'th', 'id', 'ru', 'de', 'it'],
    },
    {
      id: 'transmart',
      name: 'Tencent TranSmart',
      version: '1.0.0',
      description: 'Tencent TranSmart translator',
      specialization: 'Donghua & Xianxia Master',
      supportedLanguages: ['zh', 'en', 'pl', 'ja', 'ko'],
    },
  ]);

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

test('getTranslatorInfo extracts rich metadata from dynamic extension manifest', () => {
  const dynamicExt = {
    id: 'my_custom_service',
    name: 'Mój Custom Silnik',
    version: '2.1.0',
    description: 'Niezależny scraper zoptymalizowany pod gry RPG',
    author: 'Tester',
    enabled: true,
    priority: 80,
    specialization: 'Specjalizacja RPG',
    highlights: ['Zaleta A', 'Zaleta B'],
    proTip: 'Najlepiej działa z grami tekstowymi.',
    bestFor: ['Dialogi RPG'],
    weaknesses: ['Wymaga sieci'],
    supportedLanguages: ['en', 'pl'],
    path: '/path/to/ext',
  };

  const info = getTranslatorInfo('my_custom_service', dynamicExt);
  assert.equal(info.name, 'Mój Custom Silnik');
  assert.equal(info.specializationBadge, 'Specjalizacja RPG');
  assert.deepEqual(info.highlights, ['Zaleta A', 'Zaleta B']);
  assert.equal(info.proTip, 'Najlepiej działa z grami tekstowymi.');
  assert.equal(info.supportedLanguages.length, 2);
  assert.equal(info.badge, 'JS v2.1.0');
});

test('buildSpeechSelectGroups builds default groups with standard engines', () => {
  const groups = buildSpeechSelectGroups();
  assert.ok(groups.length >= 2);

  const cloudGroup = groups.find((g) => g.label.includes('Cloud'));
  assert.ok(cloudGroup, 'Cloud group must be present');
  assert.ok(cloudGroup.options.some((o) => o.value === 'groq_whisper'));
  assert.ok(cloudGroup.options.some((o) => o.value === 'openai_whisper'));
  assert.ok(cloudGroup.options.some((o) => o.value === 'custom_whisper'));

  const localGroup = groups.find((g) => g.label.includes('Local'));
  assert.ok(localGroup, 'Local group must be present');
  assert.ok(localGroup.options.some((o) => o.value === 'whisper'));
  assert.ok(localGroup.options.some((o) => o.value === 'parakeet'));
  assert.ok(localGroup.options.some((o) => o.value === 'cohere-transcribe'));
  assert.ok(localGroup.options.some((o) => o.value === 'canary'));
  assert.ok(localGroup.options.some((o) => o.value === 'nemotron-asr'));
  assert.ok(localGroup.options.some((o) => o.value === 'voxtral'));
  assert.ok(!localGroup.options.some((o) => o.value === 'local_gguf'));
  assert.ok(localGroup.options.some((o) => o.value === 'ChromeSpeech'));
  assert.ok(localGroup.options.some((o) => o.value === 'Edge'));
  assert.ok(localGroup.options.some((o) => o.value === 'WebSpeech'));

  // Verify iconIds are set for official company logos
  const groqOpt = cloudGroup.options.find((o) => o.value === 'groq_whisper');
  assert.equal(groqOpt?.iconId, 'groq_whisper');
  const openaiOpt = cloudGroup.options.find((o) => o.value === 'openai_whisper');
  assert.equal(openaiOpt?.iconId, 'openai_whisper');
  const chromeOpt = localGroup.options.find((o) => o.value === 'ChromeSpeech');
  assert.equal(chromeOpt?.iconId, 'ChromeSpeech');
  const edgeOpt = localGroup.options.find((o) => o.value === 'Edge');
  assert.equal(edgeOpt?.iconId, 'Edge');
  const webSpeechOpt = localGroup.options.find((o) => o.value === 'WebSpeech');
  assert.equal(webSpeechOpt?.iconId, 'WebSpeech');
});

test('buildSpeechSelectGroups respects disabledPlugins and hideUnready', () => {
  const disabledGroups = buildSpeechSelectGroups({
    disabledPlugins: ['groq_whisper'],
  });
  const cloudGroup = disabledGroups.find((g) => g.label.includes('Cloud'));
  assert.ok(!cloudGroup?.options.some((o) => o.value === 'groq_whisper'));
  assert.ok(cloudGroup?.options.some((o) => o.value === 'openai_whisper'));

  const unreadyGroups = buildSpeechSelectGroups({
    hideUnready: true,
    groqApiKey: '',
    openaiApiKey: '',
  });
  const unreadyCloud = unreadyGroups.find((g) => g.label.includes('Cloud'));
  assert.ok(!unreadyCloud?.options.some((o) => o.value === 'groq_whisper'));
  assert.ok(!unreadyCloud?.options.some((o) => o.value === 'openai_whisper'));
  // Custom whisper remains ready as local endpoint
  assert.ok(unreadyCloud?.options.some((o) => o.value === 'custom_whisper'));

  const readyGroups = buildSpeechSelectGroups({
    hideUnready: true,
    groqApiKey: 'gsk_123',
    openaiApiKey: 'sk_123',
  });
  const readyCloud = readyGroups.find((g) => g.label.includes('Cloud'));
  assert.ok(readyCloud?.options.some((o) => o.value === 'groq_whisper'));
  assert.ok(readyCloud?.options.some((o) => o.value === 'openai_whisper'));
});

test('buildSpeechSelectGroups includes external native speech plugins', () => {
  const groups = buildSpeechSelectGroups({
    nativePlugins: [
      {
        id: 'whistle_stt',
        name: 'Whistle STT (.dll)',
        file_name: 'whistle_stt.dll',
        path: 'plugins/whistle_stt.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: true,
      },
    ],
  });

  const pluginGroup = groups.find((g) => g.label.includes('Plugins'));
  assert.ok(pluginGroup, 'Plugin group must be present for external plugins');
  const whistleOpt = pluginGroup.options.find((o) => o.value === 'whistle_stt');
  assert.ok(whistleOpt);
  assert.equal(whistleOpt.iconId, 'whistle_stt');
  assert.equal(whistleOpt.label, 'Whistle Whisper STT (Local 100% Offline)');
});

test('buildOcrSelectGroups builds standard OCR groups', () => {
  const groups = buildOcrSelectGroups();
  assert.ok(groups.length >= 3);
  assert.ok(groups.some((g) => g.label.includes('Local')));
  assert.ok(groups.some((g) => g.label.includes('Free Web')));
  assert.ok(groups.some((g) => g.label.includes('Official Cloud API')));

  const localGroup = groups.find((g) => g.label.includes('Local'));
  const localValues = localGroup?.options.map((o) => o.value);
  assert.ok(localValues?.includes('windows_ocr'));
  assert.ok(localValues?.includes('one_ocr'));
  assert.ok(localValues?.includes('rapid_ocr'));
  assert.ok(localValues?.includes('pp_ocrv6'));
  assert.ok(localValues?.includes('mirage_ocr'));

  const webGroup = groups.find((g) => g.label.includes('Free Web'));
  assert.ok(webGroup?.options.some((o) => o.value === 'google_free'));
});

test('buildOcrSelectGroups filters unready OCR engines when hideUnready is true', () => {
  const groups = buildOcrSelectGroups({
    hideUnready: true,
    tesseractExePath: '',
    capture2textExePath: '',
    baiduApiKey: '',
    googleVisionCredsPath: '',
  });

  const localGroup = groups.find((g) => g.label.includes('Local'));
  assert.ok(!localGroup?.options.some((o) => o.value === 'tesseract'));
  assert.ok(!localGroup?.options.some((o) => o.value === 'capture2text'));

  const apiGroup = groups.find((g) => g.label.includes('Official Cloud API'));
  assert.ok(!apiGroup || apiGroup.options.length === 0);

  const configuredGroups = buildOcrSelectGroups({
    hideUnready: true,
    tesseractExePath: 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
    baiduApiKey: 'test_key',
    baiduSecretKey: 'test_secret',
  });

  const configuredLocal = configuredGroups.find((g) => g.label.includes('Local'));
  assert.ok(configuredLocal?.options.some((o) => o.value === 'tesseract'));

  const configuredApi = configuredGroups.find((g) => g.label.includes('Official Cloud API'));
  assert.ok(configuredApi?.options.some((o) => o.value === 'baidu'));
});

test('buildOcrSelectGroups hides Windows-only OCR engines when includeWindowsOnly is false', () => {
  const groups = buildOcrSelectGroups({
    includeWindowsOnly: false,
    capture2textExePath: '/usr/bin/capture2text',
  });
  const allValues = groups.flatMap((g) => g.options.map((o) => o.value));
  assert.ok(!allValues.includes('windows_ocr'));
  assert.ok(!allValues.includes('one_ocr'));
  assert.ok(!allValues.includes('capture2text'));
  assert.ok(allValues.includes('rapid_ocr'));
  assert.ok(allValues.includes('pp_ocrv6'));
  assert.ok(allValues.includes('tesseract'));
});

test('buildOcrSelectGroups handles external native OCR plugins and filters internal utilities like captcha_resolver', () => {
  const groups = buildOcrSelectGroups({
    nativePlugins: [
      {
        id: 'captcha_resolver',
        name: 'captcha_resolver (.dll)',
        file_name: 'captcha_resolver.dll',
        path: 'plugins/captcha_resolver.dll',
        has_ocr: true,
        has_translator: false,
        has_speech: false,
      },
      {
        id: 'custom_onnx_ocr',
        name: 'custom_onnx_ocr (.dll)',
        file_name: 'custom_onnx_ocr.dll',
        path: 'plugins/custom_onnx_ocr.dll',
        has_ocr: true,
        has_translator: false,
        has_speech: false,
      },
    ],
    dynamicOcrEngines: [
      {
        id: 'ocr_space',
        name: 'OCR.space Web Engine',
        description: 'Free web OCR engine',
        version: '1.0.0',
        enabled: true,
        author: 'Community',
      },
    ],
  });

  // Internal helper plugin captcha_resolver must NOT be included as a selectable OCR engine
  const allOcrValues = groups.flatMap((g) => g.options.map((o) => o.value));
  assert.ok(!allOcrValues.includes('captcha_resolver'), 'captcha_resolver must not be selectable as OCR engine');

  // Legitimate external OCR plugin should be included in native plugins group
  const pluginGroup = groups.find((g) => g.label.includes('Native OCR Plugins'));
  assert.ok(pluginGroup);
  const onnxOpt = pluginGroup?.options.find((o) => o.value === 'custom_onnx_ocr');
  assert.ok(onnxOpt);
  assert.equal(onnxOpt.label, 'custom_onnx_ocr');
  assert.equal(onnxOpt.badge, '.DLL');

  const webGroup = groups.find((g) => g.label.includes('Free Web Engines'));
  const ocrSpaceOpt = webGroup?.options.find((o) => o.value === 'ocr_space');
  assert.ok(ocrSpaceOpt);
  assert.equal(ocrSpaceOpt.badge, 'JS v1.0.0');
});

test('buildTtsSelectGroups builds standard offline and cloud TTS engine groups', () => {
  const groups = buildTtsSelectGroups();
  assert.equal(groups.length, 2);
  assert.equal(groups[0].label, 'Local Speech Synthesis Engines (100% Offline)');
  assert.equal(groups[0].iconId, 'web_speech_tts');
  assert.equal(groups[1].label, 'Cloud & Server TTS Engines (API)');
  assert.equal(groups[1].iconId, 'openai');

  const localVals = groups[0].options.map((o) => o.value);
  assert.ok(localVals.includes('web_speech'));
  assert.ok(localVals.includes('piper_tts'));
  assert.ok(localVals.includes('pocket_tts'));

  const webSpeechOpt = groups[0].options.find((o) => o.value === 'web_speech');
  assert.equal(webSpeechOpt?.iconId, 'web_speech_tts');
  assert.equal(webSpeechOpt?.badge, 'BUILT-IN');

  const fishOpt = groups[0].options.find((o) => o.value === 'fish-speech');
  assert.equal(fishOpt?.iconId, 'fish-speech');

  const speechGroups = buildSpeechSelectGroups();
  const qwenAsrOpt = speechGroups
    .flatMap((g) => g.options)
    .find((o) => o.value === 'qwen3-asr');
  assert.equal(qwenAsrOpt?.iconId, 'qwen3-asr');

  const cloudVals = groups[1].options.map((o) => o.value);
  assert.ok(cloudVals.includes('openai'));
  assert.ok(cloudVals.includes('custom_http'));

  const openaiOpt = groups[1].options.find((o) => o.value === 'openai');
  assert.equal(openaiOpt?.badge, 'CLOUD API');

  const customHttpOpt = groups[1].options.find((o) => o.value === 'custom_http');
  assert.equal(customHttpOpt?.badge, 'HTTP SERVER');
});

test('buildTtsSelectGroups respects hideUnready, disabledPlugins and native TTS plugins', () => {
  // When hideUnready is true and no API key is provided, openai is hidden
  const unreadyGroups = buildTtsSelectGroups({ hideUnready: true, openaiApiKey: '' });
  const cloudGroup = unreadyGroups.find((g) => g.label.includes('Cloud'));
  assert.ok(!cloudGroup?.options.some((o) => o.value === 'openai'));
  assert.ok(cloudGroup?.options.some((o) => o.value === 'custom_http'));

  // When disabledPlugins contains pocket_tts, pocket is hidden
  const disabledGroups = buildTtsSelectGroups({ disabledPlugins: ['pocket_tts'] });
  const localGroup = disabledGroups.find((g) => g.label.includes('Local'));
  assert.ok(!localGroup?.options.some((o) => o.value === 'pocket_tts'));
  assert.ok(localGroup?.options.some((o) => o.value === 'piper_tts'));

  // When external TTS plugin is supplied, it appears under native plugins group
  const withPluginGroups = buildTtsSelectGroups({
    nativePlugins: [
      {
        id: 'mimic3_tts',
        name: 'Mimic3 Neural TTS (.dll)',
        file_name: 'mimic3_tts.dll',
        path: 'plugins/mimic3_tts.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: false,
        has_tts: true,
      },
    ],
  });
  const pluginGroup = withPluginGroups.find((g) => g.label.includes('Native Text-to-Speech Plugins'));
  assert.ok(pluginGroup);
  const mimicOpt = pluginGroup?.options.find((o) => o.value === 'mimic3_tts');
  assert.ok(mimicOpt);
  assert.equal(mimicOpt.label, 'Mimic3 Neural TTS');
  assert.equal(mimicOpt.badge, '.DLL');
});

test('buildLlmPresetSelectGroups builds cloud, local, and custom preset groups', () => {
  const groups = buildLlmPresetSelectGroups();
  assert.equal(groups.length, 3);
  assert.ok(groups[0].label.includes('Cloud'));
  assert.ok(groups[1].label.includes('Local'));
  assert.ok(groups[2].label.includes('Custom'));

  const cloudValues = groups[0].options.map((o) => o.value);
  assert.ok(cloudValues.includes('openai'));
  assert.ok(cloudValues.includes('groq'));
  assert.ok(cloudValues.includes('deepseek'));
  assert.ok(cloudValues.includes('openrouter'));

  const localValues = groups[1].options.map((o) => o.value);
  assert.ok(localValues.includes('ollama'));
  assert.ok(localValues.includes('lm_studio'));

  const customValues = groups[2].options.map((o) => o.value);
  assert.ok(customValues.includes('custom'));

  // Without custom group
  const noCustomGroups = buildLlmPresetSelectGroups({ includeCustom: false });
  assert.equal(noCustomGroups.length, 2);
  assert.ok(!noCustomGroups.some((g) => g.options.some((o) => o.value === 'custom')));
});

test('normalizeTranslatorId and getTranslatorInfo resolve aliases consistently', () => {
  assert.equal(normalizeTranslatorId('dynamic:DeepL'), 'deepl');
  assert.equal(normalizeTranslatorId('plugin:GoogleFree'), 'googlefree');

  const googleFreeInfo = getTranslatorInfo('GoogleFree');
  const googleInfo = getTranslatorInfo('google');
  assert.equal(googleFreeInfo.name, 'Google Translate');
  assert.equal(googleInfo.name, 'Google Translate');
  assert.equal(googleFreeInfo.category, googleInfo.category);
  assert.equal(googleFreeInfo.description, googleInfo.description);
  assert.deepEqual(googleFreeInfo.highlights, googleInfo.highlights);
});

test('engineCategories and translatorDetails dynamically switch across EN, PL, DE, and AR', async () => {
  const polishDiacriticsRe = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;
  try {
    await changeLanguage('en');
    const enGoogle = getTranslatorInfo('GoogleFree');
    assert.equal(polishDiacriticsRe.test(enGoogle.description), false);
    assert.equal(polishDiacriticsRe.test(enGoogle.languagesCount), false);
    const enGroups = buildTranslationSelectGroups();
    assert.equal(polishDiacriticsRe.test(enGroups[1].label), false);
    assert.equal(polishDiacriticsRe.test(enGroups[1].options[0].readiness?.title || ''), false);

    await changeLanguage('pl');
    assert.equal(buildTranslationSelectGroups()[0].label, 'Inne Opcje');
    assert.ok(getTranslatorInfo('GoogleFree').languagesCount.includes('języków'));

    await changeLanguage('de');
    assert.equal(buildTranslationSelectGroups()[0].label, 'Weitere Optionen');
    assert.ok(getTranslatorInfo('GoogleFree').languagesCount.includes('Sprachen'));

    await changeLanguage('ar');
    assert.notEqual(buildTranslationSelectGroups()[0].label, 'Other Options');
    assert.ok(getTranslatorInfo('GoogleFree').languagesCount.length > 0);
  } finally {
    await changeLanguage(DEFAULT_LOCALE);
  }
});

test('isLocalLlmEndpoint identifies localhost, loopback, 0.0.0.0 and local Ollama/LM Studio ports', () => {
  assert.equal(isLocalLlmEndpoint('http://localhost:11434/v1'), true);
  assert.equal(isLocalLlmEndpoint('HTTP://LOCALHOST:8080/v1'), true);
  assert.equal(isLocalLlmEndpoint('http://127.0.0.1:8080/v1'), true);
  assert.equal(isLocalLlmEndpoint('http://0.0.0.0:11434/v1'), true);
  assert.equal(isLocalLlmEndpoint('http://192.168.1.25:1234/v1'), true);
  assert.equal(isLocalLlmEndpoint('http://my-ollama:11434/v1'), true);
  assert.equal(isLocalLlmEndpoint('https://api.openai.com/v1'), false);
  assert.equal(isLocalLlmEndpoint(''), false);
  assert.equal(isLocalLlmEndpoint(undefined), false);
});

test('isTranslationProviderReady checks API keys, local LLM endpoints, and disabled plugins consistently', () => {
  assert.equal(isTranslationProviderReady('GoogleFree', { hideUnready: true }), true);
  assert.equal(
    isTranslationProviderReady('GoogleFree', { disabledPlugins: ['google_free_translator'] }),
    false
  );
  assert.equal(
    isTranslationProviderReady('plugin:deepl_translator', { hideUnready: true, deeplApiKey: '' }),
    false
  );
  assert.equal(
    isTranslationProviderReady('DeepL', { hideUnready: true, deeplApiKey: 'deepl-key' }),
    true
  );
  assert.equal(
    isTranslationProviderReady('CustomLLM', {
      hideUnready: true,
      openaiApiUrl: 'http://localhost:11434/v1',
      openaiApiKey: '',
    }),
    true
  );
  assert.equal(
    isTranslationProviderReady('plugin:custom_llm_translator', {
      hideUnready: true,
      openaiApiUrl: 'https://api.openai.com/v1',
      openaiApiKey: '',
      llmApiKey: '',
    }),
    false
  );
  assert.equal(
    isTranslationProviderReady('CustomLLM', {
      hideUnready: true,
      openaiApiUrl: 'https://api.openai.com/v1',
      llmApiKey: 'llm-fallback-key',
    }),
    true
  );
  assert.equal(isTranslationProviderReady('Grok', { hideUnready: true }), false);
  assert.equal(isTranslationProviderReady('Grok', { hideUnready: false }), true);
  assert.equal(isTranslationProviderReady('GrokWeb', { hideUnready: true }), true);
  assert.equal(
    isTranslationProviderReady('dynamic:my_ext', { disabledPlugins: ['my_ext'] }),
    false
  );
});

test('buildQuickTranslatorOptions builds built-in translators and enabled non-template dynamic plugins', () => {
  const result = buildQuickTranslatorOptions(
    [
      { id: 'papago', name: 'Papago', enabled: true, version: '1.0', has_ocr: false, has_translator: true, path: 'papago.js' },
      { id: 'disabled_ext', name: 'Disabled', enabled: false, version: '1.0', has_ocr: false, has_translator: true, path: 'd.js' },
      { id: 'example-template', name: 'Template', enabled: true, version: '1.0', has_ocr: false, has_translator: true, path: 't.js' },
    ],
    { openAiLabel: 'OpenAI (LLM)' }
  );

  assert.deepEqual(result.builtIn, [
    { id: 'GoogleFree', label: 'Google Free' },
    { id: 'DeepL', label: 'DeepL' },
    { id: 'OpenAI', label: 'OpenAI (LLM)' },
  ]);
  assert.deepEqual(result.dynamic, [{ id: 'dynamic:papago', label: 'Papago' }]);
});

test('select group builders handle domain-suffixed disabledPlugins consistently across all 4 domains', () => {
  const transGroups = buildTranslationSelectGroups({
    disabledPlugins: ['custom_ext_translator'],
    nativePlugins: [
      {
        id: 'custom_ext',
        name: 'Custom Ext (.dll)',
        file_name: 'custom_ext.dll',
        path: 'plugins/custom_ext.dll',
        has_ocr: false,
        has_translator: true,
        has_speech: false,
      },
    ],
  });
  assert.equal(transGroups.some((g) => g.options.some((o) => o.value === 'plugin:custom_ext')), false);

  const ocrGroups = buildOcrSelectGroups({
    disabledPlugins: ['custom_ocr_ext_ocr'],
    nativePlugins: [
      {
        id: 'custom_ocr_ext',
        name: 'Custom OCR (.dll)',
        file_name: 'custom_ocr_ext.dll',
        path: 'plugins/custom_ocr_ext.dll',
        has_ocr: true,
        has_translator: false,
        has_speech: false,
      },
    ],
  });
  assert.equal(ocrGroups.some((g) => g.options.some((o) => o.value === 'custom_ocr_ext')), false);

  const speechGroups = buildSpeechSelectGroups({
    disabledPlugins: ['custom_stt_speech'],
    nativePlugins: [
      {
        id: 'custom_stt',
        name: 'Custom STT (.dll)',
        file_name: 'custom_stt.dll',
        path: 'plugins/custom_stt.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: true,
      },
    ],
  });
  assert.equal(speechGroups.some((g) => g.options.some((o) => o.value === 'custom_stt')), false);

  const ttsGroups = buildTtsSelectGroups({
    disabledPlugins: ['custom_tts_ext_tts'],
    nativePlugins: [
      {
        id: 'custom_tts_ext',
        name: 'Custom TTS (.dll)',
        file_name: 'custom_tts_ext.dll',
        path: 'plugins/custom_tts_ext.dll',
        has_ocr: false,
        has_translator: false,
        has_speech: false,
        has_tts: true,
      },
    ],
  });
  assert.equal(ttsGroups.some((g) => g.options.some((o) => o.value === 'custom_tts_ext')), false);
});

test('createPluginDisabledChecker, hasNativePlugin, and filter/buildExternalNativePluginOptions work consistently', () => {
  const isDisabledOcr = createPluginDisabledChecker(['foo', 'bar_ocr'], 'ocr');
  assert.equal(isDisabledOcr('foo'), true);
  assert.equal(isDisabledOcr('bar'), true);
  assert.equal(isDisabledOcr('baz'), false);

  const nativePlugins = [
    {
      id: 'windows_ocr',
      name: 'Windows OCR',
      file_name: 'win.dll',
      path: 'plugins/win.dll',
      has_ocr: true,
      has_translator: false,
      has_speech: false,
    },
    {
      id: 'grok_translator_v2',
      name: 'Grok v2',
      file_name: 'grok.dll',
      path: 'plugins/grok.dll',
      has_ocr: false,
      has_translator: true,
      has_speech: false,
    },
    {
      id: 'community_ocr',
      name: 'Community OCR (.dll)',
      file_name: 'community_ocr.dll',
      path: 'plugins/community_ocr.dll',
      has_ocr: true,
      has_translator: false,
      has_speech: false,
    },
  ];

  assert.equal(hasNativePlugin(nativePlugins, 'windows_ocr'), true);
  assert.equal(hasNativePlugin(nativePlugins, ['missing', 'windows_ocr']), true);
  assert.equal(hasNativePlugin(nativePlugins, 'grok_translator', true), true);
  assert.equal(hasNativePlugin(nativePlugins, 'missing'), false);

  const filtered = filterExternalNativePlugins(
    nativePlugins,
    'has_ocr',
    new Set(['windows_ocr']),
    isDisabledOcr
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'community_ocr');

  const mapped = buildExternalNativePluginOptions(filtered, {
    getDescription: (p) => `Native ${p.file_name}`,
    roleKeyword: 'ocr',
  });
  assert.equal(mapped[0].value, 'community_ocr');
  assert.equal(mapped[0].label, 'Community OCR');
  assert.equal(mapped[0].badge, '.DLL');
  assert.equal(mapped[0].description, 'Native community_ocr.dll');
});
