import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQuickTranslatorOptions,
  buildTranslationSelectGroups,
  getTranslatorMeta,
  getTranslatorDisplayName,
  groupTranslators,
} from './translation.ts';
import { registerDynamicTranslatorDetails } from '../translatorDetails.ts';
import { changeLanguage, DEFAULT_LOCALE } from '../../i18n/index.ts';

before(async () => {
  await changeLanguage('en');
  registerDynamicTranslatorDetails([
    {
      id: 'unit_web_tr',
      name: 'Unit Web TR',
      version: '1.1.0',
      description: 'Free web scraper',
      enabled: true,
      executionType: 'scraper',
    },
    {
      id: 'unit_api_tr',
      name: 'Unit API TR',
      version: '2.0.0',
      description: 'Paid API translator',
      enabled: true,
      executionType: 'api',
      configSchema: [{ id: 'api_key', label: 'Key', type: 'secret' }],
    },
    {
      id: 'unit_llm_free_tr',
      name: 'Unit LLM Free',
      version: '3.0.0',
      description: 'Free AI translator',
      enabled: true,
      executionType: 'llm',
    },
    {
      id: 'unit_llm_paid_tr',
      name: 'Unit LLM Paid',
      version: '3.1.0',
      description: '',
      enabled: true,
      executionType: 'llm',
      configSchema: [{ id: 'token', label: 'Token', type: 'secret' }],
    },
  ]);
});

after(async () => {
  await changeLanguage(DEFAULT_LOCALE);
});

test('buildQuickTranslatorOptions returns builtins, custom OpenAI label, and enabled non-template dynamic options', () => {
  const result = buildQuickTranslatorOptions(
    [
      { id: 'bing', name: 'Bing', version: '1.0', description: '', enabled: true },
      { id: 'disabled_one', name: 'Disabled', version: '1.0', description: '', enabled: false },
      { id: 'my_template_tr', name: 'Template', version: '1.0', description: '', enabled: true },
    ],
    { openAiLabel: 'Custom GPT' }
  );

  assert.deepEqual(result.builtIn, [
    { id: 'GoogleFree', label: 'Google Free' },
    { id: 'DeepL', label: 'DeepL' },
    { id: 'OpenAI', label: 'Custom GPT' },
  ]);
  assert.deepEqual(result.dynamic, [{ id: 'dynamic:bing', label: 'Bing' }]);

  const defaults = buildQuickTranslatorOptions();
  assert.equal(defaults.builtIn[2].label, 'OpenAI');
  assert.deepEqual(defaults.dynamic, []);
});

test('getTranslatorMeta classifies disabled, offline, dynamic overrides, llm, api_key, and web_free', () => {
  assert.equal(getTranslatorMeta('plugin:Disabled').category, 'disabled');
  assert.equal(getTranslatorMeta('opus_mt').category, 'offline');
  assert.equal(getTranslatorMeta('marian_en_pl').category, 'offline');
  assert.equal(getTranslatorMeta('multi').category, 'llm');
  assert.equal(getTranslatorMeta('custom_llm').category, 'llm');
  assert.equal(getTranslatorMeta('deepl').category, 'api_key');
  assert.equal(getTranslatorMeta('grok').category, 'api_key');
  assert.equal(getTranslatorMeta('google_free').category, 'web_free');

  const freeLlm = getTranslatorMeta('unit_llm_free_tr');
  assert.equal(freeLlm.category, 'llm');

  const paidLlm = getTranslatorMeta('unit_llm_paid_tr');
  assert.equal(paidLlm.category, 'llm');
  assert.notEqual(freeLlm.badgeLabel, paidLlm.badgeLabel);

  const explicitApi = getTranslatorMeta('unregistered_id', {
    id: 'unregistered_id',
    name: 'Unregistered API',
    version: '1.0',
    description: 'Explicit secret schema',
    enabled: true,
    configSchema: [{ id: 'auth', label: 'Auth', type: 'secret' }],
  });
  assert.equal(explicitApi.category, 'api_key');
  assert.equal(explicitApi.description, 'Explicit secret schema');
});

test('getTranslatorDisplayName resolves dynamic names, built-in aliases, and unknown passthrough', () => {
  assert.equal(getTranslatorDisplayName('unit_web_tr'), 'Unit Web TR');
  assert.equal(getTranslatorDisplayName('google_free'), 'Google Translate');
  assert.equal(getTranslatorDisplayName('google'), 'Google Translate');
  assert.equal(getTranslatorDisplayName('deepl'), 'DeepL');
  assert.equal(getTranslatorDisplayName('opus_mt_translator'), 'OPUS-MT (Marian Offline)');
  assert.equal(getTranslatorDisplayName('customllm'), 'OpenAI & Custom LLM');
  assert.equal(getTranslatorDisplayName('grok'), 'Grok');
  assert.equal(getTranslatorDisplayName('multi'), 'Multi-Translators Pool');
  assert.ok(getTranslatorDisplayName('disabled').length > 0);
  assert.equal(getTranslatorDisplayName('unknown_xyz'), 'unknown_xyz');
});

test('groupTranslators skips disabled, template, and example extensions and groups by category', () => {
  const grouped = groupTranslators([
    { id: 'unit_web_tr', name: 'Unit Web TR', version: '1.1', description: '', enabled: true },
    { id: 'unit_api_tr', name: 'Unit API TR', version: '2.0', description: '', enabled: true },
    { id: 'unit_llm_free_tr', name: 'Unit LLM Free', version: '3.0', description: '', enabled: true },
    { id: 'off_tr', name: 'Off', version: '1.0', description: '', enabled: false },
    { id: 'my_template', name: 'Tpl', version: '1.0', description: '', enabled: true },
    { id: 'example_tr', name: 'Ex', version: '1.0', description: '', enabled: true },
  ]);

  assert.deepEqual(grouped.webFreeDynamic.map((d) => d.id), ['unit_web_tr']);
  assert.deepEqual(grouped.apiKeyDynamic.map((d) => d.id), ['unit_api_tr']);
  assert.deepEqual(grouped.llmDynamic.map((d) => d.id), ['unit_llm_free_tr']);
});

test('buildTranslationSelectGroups handles DLL prefix match, readiness, hideUnready, and disabledPlugins', () => {
  const groups = buildTranslationSelectGroups({
    includeDisabledOption: false,
    dynamicTranslators: [
      { id: 'unit_web_tr', name: 'Unit Web TR', version: '1.1.0', description: '', enabled: true },
      { id: 'unit_api_tr', name: 'Unit API TR', version: '2.0.0', description: '', enabled: true },
      { id: 'unit_llm_free_tr', name: 'Unit LLM Free', version: '3.0.0', description: '', enabled: true },
    ],
    nativePlugins: [
      {
        id: 'deepl_translator',
        name: 'DeepL (.dll)',
        file_name: 'deepl.dll',
        path: 'plugins/deepl.dll',
        has_ocr: false,
        has_translator: true,
        has_speech: false,
      },
      {
        id: 'grok_translator_plugin',
        name: 'Grok (.dll)',
        file_name: 'grok.dll',
        path: 'plugins/grok.dll',
        has_ocr: false,
        has_translator: true,
        has_speech: false,
      },
      {
        id: 'custom_llm_translator',
        name: 'Custom LLM (.dll)',
        file_name: 'llm.dll',
        path: 'plugins/llm.dll',
        has_ocr: false,
        has_translator: true,
        has_speech: false,
      },
      {
        id: 'ext_tr',
        name: 'Ext TR (.rs)',
        file_name: 'ext_tr.dll',
        path: 'plugins/ext_tr.dll',
        has_ocr: false,
        has_translator: true,
        has_speech: false,
      },
    ],
    deeplApiKey: 'dl_key',
    openaiApiKey: 'sk_key',
  });

  const flat = groups.flatMap((g) => g.options);
  assert.equal(flat.find((o) => o.value === 'DeepL')?.badge, '.DLL');
  assert.equal(flat.find((o) => o.value === 'DeepL')?.readiness?.status, 'ready');
  assert.equal(flat.find((o) => o.value === 'Grok')?.badge, '.DLL');
  assert.equal(flat.find((o) => o.value === 'CustomLLM')?.badge, '.DLL');
  assert.equal(flat.find((o) => o.value === 'CustomLLM')?.readiness?.status, 'ready');
  assert.equal(flat.find((o) => o.value === 'unit_web_tr')?.badge, 'JS v1.1.0');
  assert.equal(flat.find((o) => o.value === 'unit_api_tr')?.readiness?.status, 'needs_config');
  assert.equal(flat.find((o) => o.value === 'unit_llm_free_tr')?.badge, 'AI v3.0.0');
  assert.equal(flat.find((o) => o.value === 'plugin:ext_tr')?.label, 'Ext TR');

  // hideUnready hides apiKeyDynamic, Grok, DeepL, and remote CustomLLM without key
  const hidden = buildTranslationSelectGroups({
    hideUnready: true,
    disabledPlugins: ['google_free_translator', 'GrokWeb', 'ext_tr'],
    dynamicTranslators: [
      { id: 'unit_web_tr', name: 'Unit Web TR', version: '1.1.0', description: '', enabled: true },
      { id: 'unit_api_tr', name: 'Unit API TR', version: '2.0.0', description: '', enabled: true },
      { id: 'unit_llm_free_tr', name: 'Unit LLM Free', version: '3.0.0', description: '', enabled: true },
    ],
    nativePlugins: [
      {
        id: 'ext_tr',
        name: 'Ext TR',
        file_name: 'ext_tr.dll',
        path: 'plugins/ext_tr.dll',
        has_ocr: false,
        has_translator: true,
        has_speech: false,
      },
    ],
    openaiApiUrl: 'https://api.openai.com/v1',
  });
  const hiddenVals = hidden.flatMap((g) => g.options.map((o) => o.value));
  assert.ok(!hiddenVals.includes('GoogleFree'));
  assert.ok(!hiddenVals.includes('DeepL'));
  assert.ok(!hiddenVals.includes('Grok'));
  assert.ok(!hiddenVals.includes('GrokWeb'));
  assert.ok(!hiddenVals.includes('CustomLLM'));
  assert.ok(!hiddenVals.includes('unit_api_tr'));
  assert.ok(!hiddenVals.includes('plugin:ext_tr'));
  assert.ok(hiddenVals.includes('unit_web_tr'));
  assert.ok(hiddenVals.includes('unit_llm_free_tr'));
  assert.ok(hiddenVals.includes('Multi'));

  // Local LLM endpoint makes CustomLLM ready even with hideUnready and no API key
  const localReady = buildTranslationSelectGroups({
    hideUnready: true,
    openaiApiUrl: 'http://127.0.0.1:11434/v1',
  });
  const localCustom = localReady.flatMap((g) => g.options).find((o) => o.value === 'CustomLLM');
  assert.equal(localCustom?.readiness?.status, 'ready');
});
