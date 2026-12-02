import test from 'node:test';
import assert from 'node:assert/strict';
import type { DynamicExtensionInfo, NativePluginInfo } from '../../types/index.ts';
import {
  buildAllUnifiedPluginItems,
  buildUnifiedPluginItem,
  getMethodBadgeClass,
  getPluginDeveloper,
  getPluginMethods,
} from './settingsPluginMetadata.ts';

test('getPluginDeveloper resolves known vendors and author overrides', () => {
  assert.equal(getPluginDeveloper('custom_id', '  Acme Team  '), 'Acme Team');
  assert.equal(getPluginDeveloper('google_vision_ocr'), 'Google LLC');
  assert.equal(getPluginDeveloper('windows_ocr'), 'Microsoft Corporation');
  assert.equal(getPluginDeveloper('one_ocr'), 'Microsoft Corporation');
  assert.equal(getPluginDeveloper('deepl_translator'), 'DeepL SE');
  assert.equal(getPluginDeveloper('grok_translator'), 'xAI Corporation');
  assert.equal(getPluginDeveloper('openai_tts'), 'OpenAI Inc.');
  assert.equal(getPluginDeveloper('groq_whisper'), 'Groq Inc.');
  assert.equal(getPluginDeveloper('custom_whisper'), 'OpenAI Whisper Community');
  assert.equal(getPluginDeveloper('tesseract_ocr'), 'Tesseract Open Source');
  assert.equal(getPluginDeveloper('rapid_ocr'), 'RapidAI / ONNX Runtime');
  assert.equal(getPluginDeveloper('capture2text_ocr'), 'Capture2Text Team');
  assert.equal(getPluginDeveloper('unknown_plugin'), 'Visiglot Plugin Team');
});

test('getPluginMethods prefers dynamic highlights/specialization and falls back by category', () => {
  assert.equal(
    getPluginMethods('dynamic', 'translator', 'bing', {
      id: 'bing',
      name: 'Bing',
      version: '1.0',
      description: '',
      author: 'Visiglot',
      enabled: true,
      highlights: ['Fast', 'Keyless'],
    }),
    'Fast, Keyless'
  );
  assert.equal(
    getPluginMethods('dynamic', 'ocr', 'ocr_space', {
      id: 'ocr_space',
      name: 'OCR.space',
      version: '1.0',
      description: '',
      author: 'Visiglot',
      enabled: true,
      specialization: 'Cloud OCR',
    }),
    'Cloud OCR'
  );
  assert.match(getPluginMethods('native', 'tts', 'piper_tts'), /VITS ONNX/);
  assert.match(getPluginMethods('native', 'ocr', 'windows_ocr'), /In-Place HUD/);
  assert.match(getPluginMethods('native', 'speech', 'groq_whisper'), /Groq LPU/);
  assert.match(getPluginMethods('native', 'translator', 'deepl_translator'), /DeepL v2/);
  assert.match(getPluginMethods('dynamic', 'translator', 'custom_js'), /QuickJS/);
});

test('getMethodBadgeClass maps execution method types to CSS classes', () => {
  assert.equal(getMethodBadgeClass('local'), 'plugin-badge-local');
  assert.equal(getMethodBadgeClass('api'), 'plugin-badge-api');
  assert.equal(getMethodBadgeClass('scraper'), 'plugin-badge-scraper');
  assert.equal(getMethodBadgeClass('llm'), 'plugin-badge-llm');
  assert.equal(getMethodBadgeClass('neural'), 'plugin-badge-neural');
  assert.equal(getMethodBadgeClass('unknown'), 'plugin-badge-local');
});

test('buildUnifiedPluginItem populates execution badges, flags, and optional schema', () => {
  const item = buildUnifiedPluginItem({
    uniqueKey: 'dynamic:trans:bing',
    id: 'bing',
    name: 'Bing Translator',
    description: 'Bing scraper',
    type: 'dynamic',
    category: 'translator',
    originBadge: 'QuickJS v1.0',
    categoryBadge: 'Translator',
    enabled: true,
    isActiveMain: false,
    developer: 'Visiglot',
    version: 'v1.0',
    fileName: 'bing.js',
    filePath: 'extensions/translators/bing.js',
    verificationStatus: 'sandbox',
    supportedMethods: 'Web scraper',
    icon: 'icon:bing',
    renderMethodIcon: (type) => `method:${type}`,
    configSchema: [{ id: 'region', label: 'Region', type: 'text' }],
  });

  assert.equal(item.uniqueKey, 'dynamic:trans:bing');
  assert.equal(item.methodBadge.icon, `method:${item.methodBadge.type}`);
  assert.ok(Array.isArray(item.badges));
  assert.equal(item.configSchema?.length, 1);
});

test('buildAllUnifiedPluginItems handles all 8 sections, deduplication, aliases, and callbacks', () => {
  const t = (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key;

  const nativeOcrPlugins: NativePluginInfo[] = [
    {
      id: 'windows_ocr',
      name: 'Windows OCR (.dll)',
      file_name: 'windows_ocr.dll',
      path: 'plugins/windows_ocr.dll',
      has_ocr: true,
      has_translator: false,
      has_speech: false,
      has_tts: false,
      has_text_hook: false,
    },
    {
      id: 'windows_ocr_dup',
      name: 'Windows OCR',
      file_name: 'windows_ocr_dup.dll',
      path: 'plugins/windows_ocr_dup.dll',
      has_ocr: true,
      has_translator: false,
      has_speech: false,
      has_tts: false,
      has_text_hook: false,
    },
  ];
  const nativeTranslatorPlugins: NativePluginInfo[] = [
    {
      id: 'deepl_translator',
      name: 'DeepL (.dll)',
      file_name: 'deepl_translator.dll',
      path: 'plugins/deepl_translator.dll',
      has_ocr: false,
      has_translator: true,
      has_speech: false,
      has_tts: false,
      has_text_hook: false,
    },
  ];
  const nativeSpeechPlugins: NativePluginInfo[] = [
    {
      id: 'groq_whisper',
      name: 'Groq Whisper (.dll)',
      file_name: 'groq_whisper.dll',
      path: 'plugins/groq_whisper.dll',
      has_ocr: false,
      has_translator: false,
      has_speech: true,
      has_tts: false,
      has_text_hook: false,
    },
  ];
  const nativeTtsPlugins: NativePluginInfo[] = [
    {
      id: 'openai_tts',
      name: 'OpenAI TTS',
      file_name: 'openai_tts.dll',
      path: 'plugins/openai_tts.dll',
      has_ocr: false,
      has_translator: false,
      has_speech: false,
      has_tts: true,
      has_text_hook: false,
    },
  ];
  const dynamicTranslators: DynamicExtensionInfo[] = [
    {
      id: 'bing',
      name: 'Bing',
      version: '1.2',
      description: '',
      author: 'Community',
      enabled: true,
    },
  ];
  const dynamicOcrEngines: DynamicExtensionInfo[] = [
    {
      id: 'ocr_space',
      name: 'OCR.space',
      version: '1.0',
      description: 'Cloud OCR',
      author: 'Community',
      enabled: false,
    },
  ];

  const selected: Array<[string, string]> = [];
  const nativeToggles: Array<[string, boolean]> = [];
  const transToggles: Array<[string, boolean]> = [];
  const ocrToggles: Array<[string, boolean]> = [];

  const items = buildAllUnifiedPluginItems({
    nativeOcrPlugins,
    nativeTranslatorPlugins,
    nativeSpeechPlugins,
    nativeTtsPlugins,
    dynamicTranslators,
    dynamicOcrEngines,
    disabledPlugins: ['deepl_translator'],
    activeTranslationProvider: 'dynamic:bing',
    activeOcrEngine: 'windows_ocr',
    activeSpeechProvider: 'WebSpeech',
    activeTtsProvider: '',
    isOcrPluginSelected: (p) => p.id === 'windows_ocr',
    isTranslatorPluginSelected: () => false,
    isSpeechPluginSelected: () => false,
    isTtsPluginSelected: () => false,
    onSelectMain: (category, value) => selected.push([category, value]),
    onToggleNative: (id, enabled) => nativeToggles.push([id, enabled]),
    onToggleTranslator: (id, enabled) => transToggles.push([id, enabled]),
    onToggleOcr: (id, enabled) => ocrToggles.push([id, enabled]),
    renderEngineIcon: (id, _name, cat) => `${cat}:${id}`,
    renderMethodIcon: (type) => `m:${type}`,
    t,
  });

  // windows_ocr_dup deduped by clean name; openai builtin deduped by openai_tts alias
  assert.equal(items.some((i) => i.id === 'windows_ocr_dup'), false);
  assert.equal(items.some((i) => i.uniqueKey === 'builtin:tts:openai'), false);
  assert.equal(items.some((i) => i.uniqueKey === 'builtin:tts:custom_http'), true);

  const openaiTts = items.find((i) => i.uniqueKey === 'native:tts:openai_tts');
  assert.equal(openaiTts?.name, 'OpenAI TTS Cloud');

  const webSpeechTts = items.find((i) => i.uniqueKey === 'builtin:tts:web_speech');
  assert.equal(webSpeechTts?.isActiveMain, true);
  assert.equal(webSpeechTts?.enabled, true);
  assert.equal(webSpeechTts?.onToggle, undefined);
  assert.equal(webSpeechTts?.icon, 'tts:web_speech_tts');

  const deepl = items.find((i) => i.uniqueKey === 'native:trans:deepl_translator');
  assert.equal(deepl?.enabled, false);
  deepl?.onToggle?.(true);

  const bing = items.find((i) => i.uniqueKey === 'dynamic:trans:bing');
  assert.equal(bing?.isActiveMain, true);
  bing?.onSelectMain?.();
  bing?.onToggle?.(false);

  const ocrSpace = items.find((i) => i.uniqueKey === 'dynamic:ocr:ocr_space');
  assert.equal(ocrSpace?.enabled, false);
  ocrSpace?.onSelectMain?.();
  ocrSpace?.onToggle?.(true);

  assert.deepEqual(selected, [
    ['translator', 'dynamic:bing'],
    ['ocr', 'dynamic:ocr_space'],
  ]);
  assert.deepEqual(nativeToggles, [['deepl_translator', true]]);
  assert.deepEqual(transToggles, [['bing', true]]);
  assert.deepEqual(ocrToggles, [['ocr_space', false]]);
});
