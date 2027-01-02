import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  getPluginExecutionMethod,
  buildLlmPresetSelectGroups,
} from './executionMethod.ts';
import {
  registerDynamicTranslatorDetails,
  registerDynamicOcrDetails,
} from '../translatorDetails.ts';
import { changeLanguage, DEFAULT_LOCALE } from '../../i18n/index.ts';

before(async () => {
  await changeLanguage('en');
});

after(async () => {
  await changeLanguage(DEFAULT_LOCALE);
});

test('getPluginExecutionMethod prioritizes dynamic translator executionType and secret configSchema', () => {
  const llmWithKey = getPluginExecutionMethod('custom_llm_dyn_key', 'translator', 'dynamic', {
    id: 'custom_llm_dyn_key',
    name: 'Cloud LLM Dyn',
    version: '1.0.0',
    description: 'Cloud LLM translator',
    enabled: true,
    executionType: 'llm',
    configSchema: [{ id: 'api_key', label: 'API Key', type: 'secret' }],
  });
  assert.equal(llmWithKey.type, 'llm');
  assert.equal(llmWithKey.isAi, true);
  assert.equal(llmWithKey.isCloudApi, true);
  assert.equal(llmWithKey.isScraper, false);
  assert.equal(llmWithKey.isLocal, false);
  assert.equal(llmWithKey.aiType, 'llm');
  assert.equal(llmWithKey.badges.length, 2);
  assert.equal(llmWithKey.badges[0].type, 'api');
  assert.equal(llmWithKey.badges[1].type, 'llm');

  const llmFreeScraper = getPluginExecutionMethod('custom_llm_dyn_free', 'translator', 'dynamic', {
    id: 'custom_llm_dyn_free',
    name: 'Free AI Dyn',
    version: '1.0.0',
    description: '',
    enabled: true,
    executionType: 'llm',
    configSchema: [],
  });
  assert.equal(llmFreeScraper.type, 'llm');
  assert.equal(llmFreeScraper.isCloudApi, false);
  assert.equal(llmFreeScraper.isScraper, true);
  assert.equal(llmFreeScraper.badges[0].type, 'scraper');

  const secretInferredApi = getPluginExecutionMethod('secret_dyn_tr', 'translator', 'dynamic', {
    id: 'secret_dyn_tr',
    name: 'Secret Key Dyn',
    version: '1.0.0',
    description: 'Requires token',
    enabled: true,
    configSchema: [{ id: 'serviceKey', label: 'Key', type: 'text' }],
  });
  assert.equal(secretInferredApi.type, 'api');
  assert.equal(secretInferredApi.isCloudApi, true);
  assert.equal(secretInferredApi.isAi, false);
  assert.equal(secretInferredApi.isLocal, false);
});

test('getPluginExecutionMethod classifies registered dynamic OCR extensions', () => {
  registerDynamicOcrDetails([
    {
      id: 'dyn_api_ocr_test',
      name: 'Dyn API OCR',
      version: '1.0.0',
      description: 'Paid OCR',
      enabled: true,
      executionType: 'api',
    },
    {
      id: 'dyn_scraper_ocr_test',
      name: 'Dyn Scraper OCR',
      version: '1.0.0',
      description: 'Free OCR',
      enabled: true,
      executionType: 'scraper',
    },
  ]);

  const apiOcr = getPluginExecutionMethod('dynamic:dyn_api_ocr_test', 'ocr');
  assert.equal(apiOcr.type, 'api');
  assert.equal(apiOcr.isCloudApi, true);
  assert.equal(apiOcr.isScraper, false);

  const scraperOcr = getPluginExecutionMethod('dyn_scraper_ocr_test', 'ocr');
  assert.equal(scraperOcr.type, 'scraper');
  assert.equal(scraperOcr.isScraper, true);
  assert.equal(scraperOcr.isCloudApi, false);

  // Explicit dynamic translator registration fallback lookup
  registerDynamicTranslatorDetails([
    {
      id: 'dyn_registered_api_tr',
      name: 'Reg API',
      version: '1.0.0',
      description: 'Registered API translator',
      enabled: true,
      executionType: 'api',
    },
  ]);
  assert.equal(getPluginExecutionMethod('plugin:dyn_registered_api_tr', 'translator').type, 'api');
});

test('getPluginExecutionMethod classifies tools, VLM, hybrid LLM, and cloud LLM aliases', () => {
  const hooker = getPluginExecutionMethod('game_text_hooker', 'tools');
  assert.equal(hooker.type, 'local');
  assert.equal(hooker.isLocal, true);
  assert.equal(hooker.badges.length, 2);

  const cactus = getPluginExecutionMethod('cactus_vlm', 'ocr');
  assert.equal(cactus.type, 'llm');
  assert.equal(cactus.isLocal, true);
  assert.equal(cactus.isAi, true);
  assert.equal(cactus.aiType, 'vlm');

  for (const id of ['custom_llm', 'hy_mt3', 'my_ollama_bridge', 'lmstudio_local']) {
    const meta = getPluginExecutionMethod(id, 'translator');
    assert.equal(meta.type, 'llm', id);
    assert.equal(meta.isLocal, true, id);
    assert.equal(meta.isCloudApi, true, id);
    assert.equal(meta.aiType, 'llm', id);
  }

  for (const id of ['grok_translator_plugin', 'gpt_4o', 'claude_3_5', 'chatgpt_web']) {
    const meta = getPluginExecutionMethod(id, 'translator');
    assert.equal(meta.type, 'llm', id);
    assert.equal(meta.isLocal, false, id);
    assert.equal(meta.isCloudApi, true, id);
    assert.equal(meta.isAi, true, id);
  }
});

test('getPluginExecutionMethod covers OCR branches including WinRT, exe, ONNX, API, and proxy', () => {
  for (const id of ['pp_ocr', 'pp_doclayout', 'custom_onnx_reader']) {
    const meta = getPluginExecutionMethod(id, 'ocr');
    assert.equal(meta.type, 'local', id);
    assert.equal(meta.isAi, true, id);
    assert.equal(meta.aiType, 'neural', id);
  }

  assert.equal(getPluginExecutionMethod('baidu', 'ocr').type, 'api');
  assert.equal(getPluginExecutionMethod('googlevision', 'ocr').type, 'api');
  assert.equal(getPluginExecutionMethod('some_proxy_ocr', 'ocr').type, 'scraper');

  const winOcr = getPluginExecutionMethod('win_ocr', 'ocr');
  assert.equal(winOcr.type, 'local');
  assert.equal(winOcr.isAi, false);
  assert.ok(winOcr.badges.some((b) => b.text === 'WinRT'));

  const tess = getPluginExecutionMethod('tesseract', 'ocr');
  assert.equal(tess.type, 'local');
  assert.equal(tess.badges.length, 2);
});

test('getPluginExecutionMethod covers translator, speech, TTS, and tools default branches', () => {
  const deepl = getPluginExecutionMethod('deepl', 'translator');
  assert.equal(deepl.type, 'api');
  assert.equal(deepl.isCloudApi, true);

  const opus = getPluginExecutionMethod('opus_mt', 'translator');
  assert.equal(opus.type, 'local');
  assert.equal(opus.isAi, true);
  assert.equal(opus.aiType, 'neural');
  assert.equal(opus.badges.length, 2);

  const mock = getPluginExecutionMethod('mock_translator', 'translator');
  assert.equal(mock.type, 'local');
  assert.equal(mock.isAi, false);
  assert.equal(mock.aiType, undefined);
  assert.equal(mock.badges.length, 1);

  assert.equal(getPluginExecutionMethod('unknown_web_engine', 'translator').type, 'scraper');

  const whistle = getPluginExecutionMethod('whistle_stt', 'speech');
  assert.equal(whistle.type, 'local');
  assert.equal(whistle.aiType, 'neural');

  const webSpeechStt = getPluginExecutionMethod('WebSpeech', 'speech');
  assert.equal(webSpeechStt.type, 'local');
  assert.equal(webSpeechStt.isLocal, true);
  assert.equal(webSpeechStt.isCloudApi, false);
  assert.equal(webSpeechStt.isAi, false);
  assert.ok(!webSpeechStt.badges.some((b) => b.text === 'AI Whisper'));

  const edgeStt = getPluginExecutionMethod('Edge', 'speech');
  assert.equal(edgeStt.type, 'local');
  assert.equal(edgeStt.isLocal, true);
  assert.equal(edgeStt.isCloudApi, false);
  assert.equal(edgeStt.isAi, true);
  assert.equal(edgeStt.aiType, 'neural');
  assert.ok(!edgeStt.badges.some((b) => b.text === 'AI Whisper'));

  const offlineStt = getPluginExecutionMethod('offline_asr', 'speech');
  assert.equal(offlineStt.type, 'local');

  const groqStt = getPluginExecutionMethod('groq_whisper', 'speech');
  assert.equal(groqStt.type, 'api');
  assert.equal(groqStt.isCloudApi, true);
  assert.equal(groqStt.isAi, true);

  const eleven = getPluginExecutionMethod('elevenlabs_tts', 'tts');
  assert.equal(eleven.type, 'api');
  assert.equal(eleven.aiType, 'llm');

  const kyutai = getPluginExecutionMethod('kyutai_pocket', 'tts');
  assert.equal(kyutai.type, 'local');
  assert.equal(kyutai.aiType, 'neural');

  const kokoro = getPluginExecutionMethod('kokoro_http', 'tts');
  assert.equal(kokoro.type, 'api');
  assert.equal(kokoro.isLocal, true);
  assert.equal(kokoro.isCloudApi, true);

  const sysTts = getPluginExecutionMethod('web_speech', 'tts');
  assert.equal(sysTts.type, 'local');
  assert.equal(sysTts.isAi, false);

  const unknownTool = getPluginExecutionMethod('helper_util', 'tools');
  assert.equal(unknownTool.type, 'local');
  assert.equal(unknownTool.isLocal, true);
  assert.equal(unknownTool.badges.length, 1);
});

test('buildLlmPresetSelectGroups returns expected groups, options, and honors includeCustom', () => {
  const full = buildLlmPresetSelectGroups();
  assert.equal(full.length, 3);
  assert.deepEqual(
    full[0].options.map((o) => o.value),
    ['openai', 'groq', 'deepseek', 'openrouter']
  );
  assert.deepEqual(
    full[1].options.map((o) => o.value),
    ['ollama', 'lm_studio']
  );
  assert.deepEqual(
    full[2].options.map((o) => o.value),
    ['custom']
  );

  for (const group of full) {
    assert.ok(group.label.length > 0);
    for (const opt of group.options) {
      assert.ok(opt.label.length > 0);
      assert.ok(opt.description && opt.description.length > 0);
      assert.ok(opt.iconId);
      assert.ok(opt.keywords && opt.keywords.length > 0);
    }
  }

  const noCustom = buildLlmPresetSelectGroups({ includeCustom: false });
  assert.equal(noCustom.length, 2);
  assert.ok(!noCustom.flatMap((g) => g.options).some((o) => o.value === 'custom'));
});
