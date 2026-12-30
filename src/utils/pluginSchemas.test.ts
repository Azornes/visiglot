import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAllPluginDescriptors,
  normalizePluginId,
  arePluginIdsEquivalent,
  getPluginDescriptor,
  getPluginDisplayMeta,
  getPluginFieldValue,
  setPluginFieldValue,
  resolvePluginModelId,
  resolvePluginModelState,
  getOcrModelConfig,
  resetPluginConfig,
  validatePluginField,
  exportPluginConfigs,
  parsePluginConfigsBackup,
} from './pluginSchemas.ts';
import type { AppSettings } from '../types/index.ts';

const baseSettings = {
  ocr: {
    pp_ocrv6_tier: 'small',
    pp_doclayout_model_path: '',
    mirage_model_path: '',
    mirage_dll_path: '',
  },
  translation: {
    opus_models_dir: '',
  },
  speech: {
    whistle_models_dir: '',
    whistle_model_path: '',
    whistle_dll_path: '',
  },
  tts: {
    piper_voice: 'pl_PL-gosia-medium',
    pocket_tier: '18.2m',
    openai_voice: 'alloy',
    custom_model: 'kokoro',
  },
  plugin_configs: {},
} as unknown as AppSettings;

test('all plugins with modelRequirement have canDownload enabled', () => {
  for (const [id, desc] of Object.entries(getAllPluginDescriptors())) {
    const req = desc.capabilities?.modelRequirement;
    if (req) {
      assert.equal(
        req.canDownload,
        true,
        `Plugin ${id} should allow downloading weights from GUI (canDownload: true)`
      );
    }
  }
});

test('resolvePluginModelId resolves static and dynamic model IDs', () => {
  assert.equal(
    resolvePluginModelId('pp_doclayout', getPluginDescriptor('pp_doclayout'), baseSettings),
    'pp_doclayout_s'
  );
  assert.equal(
    resolvePluginModelId('mirage_ocr', getPluginDescriptor('mirage_ocr'), baseSettings),
    'mirage'
  );
  assert.equal(
    resolvePluginModelId('whistle_stt', getPluginDescriptor('whistle_stt'), baseSettings),
    'whistle'
  );
  assert.equal(
    resolvePluginModelId('opus_mt_translator', getPluginDescriptor('opus_mt_translator'), baseSettings),
    'pl-en'
  );
  assert.equal(
    resolvePluginModelId('piper_tts', getPluginDescriptor('piper_tts'), baseSettings),
    'pl_PL-gosia-medium'
  );
  assert.equal(
    resolvePluginModelId('pocket_tts', getPluginDescriptor('pocket_tts'), baseSettings),
    '18.2m'
  );
});

test('pp_ocrv6 legacy base tier normalizes to medium', () => {
  const legacySettings = {
    ...baseSettings,
    ocr: { ...baseSettings.ocr, pp_ocrv6_tier: 'base' },
  } as unknown as AppSettings;
  assert.equal(getPluginFieldValue('pp_ocrv6', 'tier', legacySettings), 'medium');
  assert.equal(
    resolvePluginModelId('pp_ocrv6', getPluginDescriptor('pp_ocrv6'), legacySettings),
    'medium'
  );
});

test('setPluginFieldValue synchronizes pp_doclayout and opus_mt_translator fields', () => {
  const withDoc = setPluginFieldValue(
    'pp_doclayout',
    'model_path',
    'D:\\models\\pp_doclayout_s.onnx',
    baseSettings
  );
  assert.equal(withDoc.ocr.pp_doclayout_model_path, 'D:\\models\\pp_doclayout_s.onnx');

  const withOneOcr = setPluginFieldValue(
    'one_ocr',
    'models_dir',
    'D:\\models\\one_ocr',
    baseSettings
  );
  assert.equal(withOneOcr.ocr.one_ocr_models_dir, 'D:\\models\\one_ocr');
  assert.equal(getPluginFieldValue('one_ocr', 'models_dir', withOneOcr), 'D:\\models\\one_ocr');
  assert.equal(normalizePluginId('windows_oneocr'), 'one_ocr');

  const withOpus = setPluginFieldValue('opus_mt_translator', 'pair', 'ja-en', baseSettings);
  assert.equal(
    resolvePluginModelId('opus_mt_translator', getPluginDescriptor('opus_mt_translator'), withOpus),
    'ja-en'
  );
});

test('speech and tts inline plugin fields synchronize with legacy AppSettings fields', () => {
  const withWhisper = setPluginFieldValue('custom_whisper', 'model', 'faster-whisper-small', baseSettings);
  assert.equal(withWhisper.speech.custom_model, 'faster-whisper-small');
  assert.equal(getPluginFieldValue('custom_whisper', 'model', withWhisper), 'faster-whisper-small');

  const withOpenAiTts = setPluginFieldValue('openai_tts', 'voice', 'nova', baseSettings);
  assert.equal(withOpenAiTts.tts.openai_voice, 'nova');
  assert.equal(getPluginFieldValue('openai_tts', 'voice', withOpenAiTts), 'nova');

  const withKokoro = setPluginFieldValue('custom_http_tts', 'model', 'kokoro-v1', baseSettings);
  assert.equal(withKokoro.tts.custom_model, 'kokoro-v1');
  assert.equal(getPluginFieldValue('custom_http_tts', 'model', withKokoro), 'kokoro-v1');
});

test('getPluginDisplayMeta resolves friendly headers, titles, and fallbacks', () => {
  const pp = getPluginDisplayMeta('pp_ocrv6');
  assert.equal(pp.headerTitle, 'PP-OCRv6');
  assert.equal(pp.title, 'PP-OCRv6 (PaddleOCR)');
  assert.ok(pp.description.length > 0);

  const custom = getPluginDisplayMeta('dynamic_my_plugin', 'My Custom Engine', 'Custom description');
  assert.equal(custom.headerTitle, 'My Custom Engine');
  assert.equal(custom.title, 'My Custom Engine');
  assert.equal(custom.description, 'Custom description');
});

test('tesseract_ocr and capture2text_ocr define binary tool modelRequirement and sync executable_path', () => {
  const tessDesc = getPluginDescriptor('tesseract_ocr');
  assert.equal(tessDesc.capabilities?.modelRequirement?.engine, 'tesseract_ocr');
  assert.equal(tessDesc.capabilities?.modelRequirement?.modelId, 'tesseract');
  assert.equal(tessDesc.capabilities?.modelRequirement?.isBinaryTool, true);
  assert.equal(
    tessDesc.capabilities?.modelRequirement?.downloadLabelKey,
    'settings.downloadInstallerExe'
  );
  assert.equal(resolvePluginModelId('tesseract_ocr', tessDesc, baseSettings), 'tesseract');

  const c2tDesc = getPluginDescriptor('capture2text_ocr');
  assert.equal(c2tDesc.capabilities?.modelRequirement?.engine, 'capture2text_ocr');
  assert.equal(c2tDesc.capabilities?.modelRequirement?.modelId, 'capture2text');
  assert.equal(c2tDesc.capabilities?.modelRequirement?.isBinaryTool, true);
  assert.equal(
    c2tDesc.capabilities?.modelRequirement?.downloadLabelKey,
    'settings.downloadArchiveZip'
  );
  assert.equal(resolvePluginModelId('capture2text_ocr', c2tDesc, baseSettings), 'capture2text');

  const withTess = setPluginFieldValue(
    'tesseract_ocr',
    'executable_path',
    'D:\\models\\tesseract\\tesseract.exe',
    baseSettings
  );
  assert.equal(withTess.ocr.tesseract_exe_path, 'D:\\models\\tesseract\\tesseract.exe');

  const withC2t = setPluginFieldValue(
    'capture2text_ocr',
    'executable_path',
    'D:\\models\\capture2text\\Capture2Text_CLI.exe',
    baseSettings
  );
  assert.equal(withC2t.ocr.capture2text_exe_path, 'D:\\models\\capture2text\\Capture2Text_CLI.exe');
});

test('getOcrModelConfig resolves model and tier options for OCR engines', () => {
  // PP-OCRv6 has 3 model tiers: tiny, small, medium
  const ppOcrCfg = getOcrModelConfig('pp_ocrv6', baseSettings);
  assert.ok(ppOcrCfg);
  assert.equal(ppOcrCfg.engineId, 'pp_ocrv6');
  assert.equal(ppOcrCfg.fieldId, 'tier');
  assert.equal(ppOcrCfg.currentValue, 'small');
  assert.equal(ppOcrCfg.options.length, 3);
  assert.deepEqual(
    ppOcrCfg.options.map((o) => o.value),
    ['tiny', 'small', 'medium']
  );
  assert.equal(ppOcrCfg.canDownload, true);
  assert.equal(ppOcrCfg.deviceFieldId, 'device');

  // Updating tier changes currentValue
  const updated = setPluginFieldValue('pp_ocrv6', 'tier', 'medium', baseSettings);
  const updatedCfg = getOcrModelConfig('pp_ocrv6', updated);
  assert.ok(updatedCfg);
  assert.equal(updatedCfg.currentValue, 'medium');

  // Engines without model settings return null
  assert.equal(getOcrModelConfig('windows_ocr', baseSettings), null);
  assert.equal(getOcrModelConfig('google_free', baseSettings), null);
  assert.equal(getOcrModelConfig('baidu_ocr', baseSettings), null);

  // PP-DocLayout has model config
  const docLayoutCfg = getOcrModelConfig('pp_doclayout', baseSettings);
  assert.ok(docLayoutCfg);
  assert.equal(docLayoutCfg.currentValue, 'pp_doclayout_s');
  assert.equal(docLayoutCfg.deviceFieldId, 'device');
});

test('normalizePluginId separates dynamic baidu translator from baidu_ocr', () => {
  assert.equal(normalizePluginId('baidu'), 'baidu_ocr');
  assert.equal(normalizePluginId('baidu', 'ocr'), 'baidu_ocr');
  assert.equal(normalizePluginId('baidu', 'translator'), 'baidu');
  assert.equal(normalizePluginId('dynamic:baidu'), 'baidu');

  const withBaiduTranslator = setPluginFieldValue('dynamic:baidu', 'app_id', 'app-123', baseSettings);
  assert.equal(getPluginFieldValue('dynamic:baidu', 'app_id', withBaiduTranslator), 'app-123');
  assert.equal(withBaiduTranslator.ocr.baidu_app_id ?? '', '');
});

test('whistle_stt and grok_translator_plugin share canonical descriptors and settings roundtrip', () => {
  assert.equal(normalizePluginId('whistle_stt'), 'whistle_speech');

  const whistleDesc = getPluginDescriptor('whistle_stt');
  assert.ok(whistleDesc);
  assert.equal(whistleDesc.capabilities?.modelRequirement?.engine, 'whistle_stt');

  const updatedWhistle = setPluginFieldValue('whistle_stt', 'models_dir', 'C:\\Models\\Whistle', baseSettings);
  assert.equal(getPluginFieldValue('whistle_stt', 'models_dir', updatedWhistle), 'C:\\Models\\Whistle');
  assert.equal(getPluginFieldValue('whistle_speech', 'models_dir', updatedWhistle), 'C:\\Models\\Whistle');

  const grokPluginDesc = getPluginDescriptor('grok_translator_plugin');
  assert.ok(grokPluginDesc);
  assert.equal(grokPluginDesc.schema[0]?.id, 'chrome_path');
  assert.equal(grokPluginDesc.capabilities?.isScraper, true);

  const grokMeta = getPluginDisplayMeta('grok_translator_plugin');
  assert.equal(grokMeta?.headerTitle, 'Grok Web Scraper');

  const updatedGrok = setPluginFieldValue('grok_translator_plugin', 'chrome_path', 'C:\\Chrome\\chrome.exe', baseSettings);
  assert.equal(getPluginFieldValue('grok_translator', 'chrome_path', updatedGrok), 'C:\\Chrome\\chrome.exe');
  assert.equal(getPluginFieldValue('grok_translator_plugin', 'chrome_path', updatedGrok), 'C:\\Chrome\\chrome.exe');
});

test('ocr_space descriptor, normalization, and plugin_configs roundtrip', () => {
  assert.equal(normalizePluginId('ocr_space'), 'ocr_space');
  assert.equal(normalizePluginId('dynamic:ocr_space'), 'ocr_space');
  assert.equal(normalizePluginId('ocrspace'), 'ocr_space');

  const desc = getPluginDescriptor('ocr_space');
  assert.ok(desc);
  assert.equal(desc.schema.length, 1);
  assert.equal(desc.schema[0]?.id, 'api_key');
  assert.equal(desc.capabilities?.isCloudApi, true);

  const meta = getPluginDisplayMeta('ocr_space');
  assert.equal(meta?.headerTitle, 'OCR.space');

  const withKey = setPluginFieldValue('ocr_space', 'api_key', 'my_personal_ocr_key', baseSettings);
  assert.equal(getPluginFieldValue('ocr_space', 'api_key', withKey), 'my_personal_ocr_key');
  assert.equal(getPluginFieldValue('dynamic:ocr_space', 'api_key', withKey), 'my_personal_ocr_key');
});

test('pluginSchemas dynamically localizes field labels and display metadata across EN/PL/DE/AR', async () => {
  const { changeLanguage, DEFAULT_LOCALE } = await import('../i18n/index.ts');
  const polishDiacriticsRe = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;
  try {
    await changeLanguage('en');
    const enDeepl = getPluginDescriptor('deepl_translator');
    assert.equal(enDeepl.schema[0]?.label, 'DeepL API Key (Auth Key)');
    assert.equal(polishDiacriticsRe.test(enDeepl.description || ''), false);
    assert.equal(getPluginDisplayMeta('disabled').headerTitle, 'Disabled');

    await changeLanguage('pl');
    assert.equal(getPluginDescriptor('deepl_translator').schema[0]?.label, 'Klucz DeepL API (Auth Key)');
    assert.equal(getPluginDisplayMeta('disabled').headerTitle, 'Wyłączone');

    await changeLanguage('de');
    assert.equal(getPluginDescriptor('deepl_translator').schema[0]?.label, 'DeepL-API-Key (Auth Key)');
    assert.equal(getPluginDisplayMeta('disabled').headerTitle, 'Deaktiviert');

    await changeLanguage('ar');
    assert.notEqual(getPluginDisplayMeta('disabled').headerTitle, 'Disabled');
  } finally {
    await changeLanguage(DEFAULT_LOCALE);
  }
});

test('exportPluginConfigs downloads valid JSON backup and cleans up DOM/blob resources', async () => {
  const globalWithDoc = globalThis as unknown as { document?: unknown };
  const origDocument = globalWithDoc.document;
  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;

  let capturedBlob: Blob | null = null;
  let appended = false;
  let clicked = false;
  let removed = false;
  let revokedUrl = '';
  const mockAnchor = {
    href: '',
    download: '',
    click: () => {
      clicked = true;
    },
  };

  try {
    globalWithDoc.document = {
      createElement: () => mockAnchor,
      body: {
        appendChild: () => {
          appended = true;
        },
        removeChild: () => {
          removed = true;
        },
      },
    };
    URL.createObjectURL = (blob: Blob | MediaSource) => {
      capturedBlob = blob as Blob;
      return 'blob:plugin-config-test';
    };
    URL.revokeObjectURL = (url: string) => {
      revokedUrl = url;
    };

    const settingsWithConfigs = {
      ...baseSettings,
      plugin_configs: { ocr_space: { api_key: 'demo_key' } },
    } as unknown as AppSettings;

    exportPluginConfigs(settingsWithConfigs);

    assert.equal(appended, true);
    assert.equal(clicked, true);
    assert.equal(removed, true);
    assert.equal(revokedUrl, 'blob:plugin-config-test');
    assert.match(mockAnchor.download, /^visiglot-plugin-configs-\d{4}-\d{2}-\d{2}\.json$/);
    assert.ok(capturedBlob);
    const parsed = parsePluginConfigsBackup(await (capturedBlob as Blob).text());
    assert.deepEqual(parsed, { ocr_space: { api_key: 'demo_key' } });
  } finally {
    globalWithDoc.document = origDocument;
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  }
});

test('normalizePluginId maps legacy speech provider names to canonical descriptor IDs', () => {
  assert.equal(normalizePluginId('GroqWhisper', 'speech'), 'groq_whisper');
  assert.equal(normalizePluginId('OpenAIWhisper', 'speech'), 'openai_whisper');
  assert.equal(normalizePluginId('CustomWhisper', 'speech'), 'custom_whisper');
  assert.equal(normalizePluginId('ChromeWebSpeech', 'speech'), 'chrome_speech');
  assert.equal(normalizePluginId('WebSpeech', 'speech'), 'chrome_speech');

  const groqDesc = getPluginDescriptor('GroqWhisper');
  assert.ok(groqDesc.schema.length > 0);
  assert.equal(groqDesc.schema[0]?.id, 'api_key');
});

test('resolvePluginModelState resolves statusKey, missing model, missing binary tool, and downloading state', () => {
  const missingPp = resolvePluginModelState({
    pluginId: 'pp_ocrv6',
    formData: baseSettings,
    modelStatuses: {
      'pp_ocrv6:small': {
        engine: 'pp_ocrv6',
        model_id: 'small',
        installed: false,
        destination_dir: 'models/pp_ocrv6',
        files: [],
        total_size_bytes: 0,
        has_binary: true,
      },
    },
    modelDownloading: {
      'pp_ocrv6:small': true,
    },
  });
  assert.equal(missingPp.cleanId, 'pp_ocrv6');
  assert.equal(missingPp.modelId, 'small');
  assert.equal(missingPp.statusKey, 'pp_ocrv6:small');
  assert.equal(missingPp.isModelMissing, true);
  assert.equal(missingPp.isDownloading, true);

  const missingTessBinary = resolvePluginModelState({
    pluginId: 'tesseract',
    formData: baseSettings,
    modelStatuses: {
      'tesseract_ocr:tesseract': {
        engine: 'tesseract_ocr',
        model_id: 'tesseract',
        installed: true,
        destination_dir: 'models/tesseract',
        files: [],
        total_size_bytes: 0,
        has_binary: false,
      },
    },
  });
  assert.equal(missingTessBinary.cleanId, 'tesseract_ocr');
  assert.equal(missingTessBinary.statusKey, 'tesseract_ocr:tesseract');
  assert.equal(missingTessBinary.isModelMissing, true);
  assert.equal(missingTessBinary.isDownloading, false);

  const dynTranslator = resolvePluginModelState({
    pluginId: 'baidu',
    kind: 'translator',
    alreadyNormalized: true,
    formData: baseSettings,
  });
  assert.equal(dynTranslator.cleanId, 'baidu');
  assert.equal(dynTranslator.statusKey, '');
  assert.equal(dynTranslator.isModelMissing, false);
});

test('normalizePluginId resolves TTS aliases and translator google_free without breaking OCR google_free', () => {
  assert.equal(normalizePluginId('openai', 'tts'), 'openai_tts');
  assert.equal(normalizePluginId('plugin:openai', 'tts'), 'openai_tts');
  assert.equal(normalizePluginId('custom_http', 'tts'), 'custom_http_tts');
  assert.equal(normalizePluginId('piper', 'tts'), 'piper_tts');
  assert.equal(normalizePluginId('pocket', 'tts'), 'pocket_tts');
  assert.equal(normalizePluginId('openai'), 'openai');
  assert.equal(normalizePluginId('custom_http'), 'custom_http');

  assert.equal(normalizePluginId('GoogleFree', 'translator'), 'google_free_translator');
  assert.equal(normalizePluginId('google_free', 'translator'), 'google_free_translator');
  assert.equal(normalizePluginId('google_free'), 'google_free');
  assert.equal(normalizePluginId('google_free', 'ocr'), 'google_free');
});

test('arePluginIdsEquivalent compares legacy UI names, native plugin IDs, and prefixed IDs', () => {
  assert.equal(arePluginIdsEquivalent('GoogleFree', 'google_free_translator', 'translator'), true);
  assert.equal(arePluginIdsEquivalent('plugin:deepl_translator', 'DeepL', 'translator'), true);
  assert.equal(arePluginIdsEquivalent('Grok', 'grok_translator_plugin', 'translator'), true);
  assert.equal(arePluginIdsEquivalent('GroqWhisper', 'plugin:groq_whisper', 'speech'), true);
  assert.equal(arePluginIdsEquivalent('OpenAIWhisper', 'openai_whisper', 'speech'), true);
  assert.equal(arePluginIdsEquivalent('CustomWhisper', 'custom_whisper', 'speech'), true);
  assert.equal(arePluginIdsEquivalent('openai', 'openai_tts', 'tts'), true);
  assert.equal(arePluginIdsEquivalent('plugin:custom_http', 'custom_http_tts', 'tts'), true);

  assert.equal(arePluginIdsEquivalent('DeepL', 'GoogleFree', 'translator'), false);
  assert.equal(arePluginIdsEquivalent('', 'openai_tts', 'tts'), false);
});

test('getPluginFieldValue and setPluginFieldValue cover all legacy field bindings, defaults, and fallbacks', () => {
  const emptySettings = {
    ocr: {},
    translation: {},
    llm: { api_key: 'shared-llm-key' },
    speech: {},
    tts: {},
    plugin_configs: {},
  } as unknown as AppSettings;

  // Defaults & read-only constants
  assert.equal(getPluginFieldValue('custom_llm_translator', 'api_url', emptySettings), 'https://api.openai.com/v1');
  assert.equal(getPluginFieldValue('custom_llm_translator', 'model', emptySettings), 'gpt-4o-mini');
  assert.equal(getPluginFieldValue('custom_llm_translator', 'api_key', emptySettings), 'shared-llm-key');
  assert.equal(getPluginFieldValue('openai_whisper', 'api_key', emptySettings), 'shared-llm-key');
  assert.equal(getPluginFieldValue('custom_whisper', 'api_key', emptySettings), '');
  assert.equal(getPluginFieldValue('openai_tts', 'api_key', emptySettings), 'shared-llm-key');
  assert.equal(getPluginFieldValue('mirage_ocr', 'tier', emptySettings), 'mirage');
  assert.equal(getPluginFieldValue('rapid_ocr', 'tier', emptySettings), 'ppocrv6-small');
  assert.equal(getPluginFieldValue('pp_doclayout', 'tier', emptySettings), 'pp_doclayout_s');
  assert.equal(getPluginFieldValue('opus_mt_translator', 'pair', emptySettings), 'pl-en');
  assert.equal(getPluginFieldValue('pp_ocrv6', 'tier', emptySettings), 'small');
  assert.equal(getPluginFieldValue('pp_ocrv6', 'device', emptySettings), 'cpu');
  assert.equal(getPluginFieldValue('rapid_ocr', 'device', emptySettings), 'cpu');
  assert.equal(getPluginFieldValue('pp_doclayout', 'device', emptySettings), 'cpu');
  assert.equal(getPluginFieldValue('opus_mt_translator', 'device', emptySettings), 'cpu');
  assert.equal(getPluginFieldValue('custom_whisper', 'model', emptySettings), 'whisper-large-v3');
  assert.equal(getPluginFieldValue('piper_tts', 'voice', emptySettings), 'pl_PL-gosia-medium');
  assert.equal(getPluginFieldValue('pocket_tts', 'tier', emptySettings), '18.2m');
  assert.equal(getPluginFieldValue('openai_tts', 'voice', emptySettings), 'alloy');
  assert.equal(getPluginFieldValue('custom_http_tts', 'model', emptySettings), 'kokoro');
  assert.equal(getPluginFieldValue('unknown_plugin', 'missing_field', emptySettings), '');

  // Roundtrip across all remaining synced fields
  const cases: Array<{
    pluginId: string;
    fieldId: string;
    value: string;
    section: 'ocr' | 'translation' | 'speech' | 'tts';
    legacyKey: string;
  }> = [
    { pluginId: 'deepl_translator', fieldId: 'api_key', value: 'dl-key', section: 'translation', legacyKey: 'deepl_api_key' },
    { pluginId: 'custom_llm_translator', fieldId: 'api_url', value: 'http://localhost:11434/v1', section: 'translation', legacyKey: 'openai_api_url' },
    { pluginId: 'custom_llm_translator', fieldId: 'model', value: 'llama3.2', section: 'translation', legacyKey: 'openai_model' },
    { pluginId: 'custom_llm_translator', fieldId: 'api_key', value: 'tr-key', section: 'translation', legacyKey: 'openai_api_key' },
    { pluginId: 'grok_translator', fieldId: 'profile_dir', value: 'C:\\grok-prof', section: 'translation', legacyKey: 'grok_profile_dir' },
    { pluginId: 'mirage_ocr', fieldId: 'model_path', value: 'C:\\mirage.cact', section: 'ocr', legacyKey: 'mirage_model_path' },
    { pluginId: 'mirage_ocr', fieldId: 'dll_path', value: 'C:\\libcactus.dll', section: 'ocr', legacyKey: 'mirage_dll_path' },
    { pluginId: 'pp_ocrv6', fieldId: 'models_dir', value: 'C:\\pp_models', section: 'ocr', legacyKey: 'pp_ocrv6_models_dir' },
    { pluginId: 'pp_ocrv6', fieldId: 'device', value: 'cuda', section: 'ocr', legacyKey: 'pp_ocrv6_device' },
    { pluginId: 'rapid_ocr', fieldId: 'models_dir', value: 'C:\\rapid', section: 'ocr', legacyKey: 'rapid_ocr_models_dir' },
    { pluginId: 'rapid_ocr', fieldId: 'device', value: 'gpu', section: 'ocr', legacyKey: 'rapid_ocr_device' },
    { pluginId: 'pp_doclayout', fieldId: 'device', value: 'gpu', section: 'ocr', legacyKey: 'pp_doclayout_device' },
    { pluginId: 'one_ocr', fieldId: 'dll_path', value: 'C:\\oneocr.dll', section: 'ocr', legacyKey: 'one_ocr_dll_path' },
    { pluginId: 'one_ocr', fieldId: 'model_path', value: 'C:\\oneocr.onemodel', section: 'ocr', legacyKey: 'one_ocr_model_path' },
    { pluginId: 'baidu_ocr', fieldId: 'app_id', value: 'bd-app', section: 'ocr', legacyKey: 'baidu_app_id' },
    { pluginId: 'baidu_ocr', fieldId: 'api_key', value: 'bd-key', section: 'ocr', legacyKey: 'baidu_api_key' },
    { pluginId: 'baidu_ocr', fieldId: 'secret_key', value: 'bd-sec', section: 'ocr', legacyKey: 'baidu_secret_key' },
    { pluginId: 'google_vision_ocr', fieldId: 'creds_path', value: 'C:\\gvis.json', section: 'ocr', legacyKey: 'google_vision_creds_path' },
    { pluginId: 'groq_whisper', fieldId: 'api_key', value: 'gq-key', section: 'speech', legacyKey: 'groq_api_key' },
    { pluginId: 'openai_whisper', fieldId: 'api_key', value: 'oa-stt-key', section: 'speech', legacyKey: 'openai_api_key' },
    { pluginId: 'custom_whisper', fieldId: 'endpoint', value: 'http://127.0.0.1:8000', section: 'speech', legacyKey: 'custom_endpoint' },
    { pluginId: 'custom_whisper', fieldId: 'api_key', value: 'cw-key', section: 'speech', legacyKey: 'openai_api_key' },
    { pluginId: 'whistle_speech', fieldId: 'model_path', value: 'C:\\whistle.cact', section: 'speech', legacyKey: 'whistle_model_path' },
    { pluginId: 'whistle_speech', fieldId: 'dll_path', value: 'C:\\cactus.dll', section: 'speech', legacyKey: 'whistle_dll_path' },
    { pluginId: 'piper_tts', fieldId: 'voice', value: 'en_US-lessac-medium', section: 'tts', legacyKey: 'piper_voice' },
    { pluginId: 'piper_tts', fieldId: 'models_dir', value: 'C:\\piper', section: 'tts', legacyKey: 'piper_models_dir' },
    { pluginId: 'pocket_tts', fieldId: 'tier', value: '7.8m', section: 'tts', legacyKey: 'pocket_tier' },
    { pluginId: 'pocket_tts', fieldId: 'models_dir', value: 'C:\\pocket', section: 'tts', legacyKey: 'pocket_models_dir' },
    { pluginId: 'opus_mt_translator', fieldId: 'models_dir', value: 'C:\\opus', section: 'translation', legacyKey: 'opus_models_dir' },
    { pluginId: 'opus_mt_translator', fieldId: 'device', value: 'gpu', section: 'translation', legacyKey: 'opus_device' },
    { pluginId: 'openai_tts', fieldId: 'api_key', value: 'oa-tts-key', section: 'tts', legacyKey: 'openai_api_key' },
    { pluginId: 'custom_http_tts', fieldId: 'endpoint', value: 'http://127.0.0.1:8880', section: 'tts', legacyKey: 'custom_endpoint' },
  ];

  for (const c of cases) {
    const next = setPluginFieldValue(c.pluginId, c.fieldId, c.value, emptySettings);
    assert.equal(getPluginFieldValue(c.pluginId, c.fieldId, next), c.value, `${c.pluginId}.${c.fieldId}`);
    assert.equal(
      (next[c.section] as unknown as Record<string, unknown>)[c.legacyKey],
      c.value,
      `legacy ${c.section}.${c.legacyKey}`
    );
  }

  // pp_ocrv6 base -> medium normalization on both plugin_configs and setPluginFieldValue
  const withBaseTier = setPluginFieldValue('pp_ocrv6', 'tier', 'base', emptySettings);
  assert.equal(withBaseTier.ocr.pp_ocrv6_tier, 'medium');
  assert.equal(
    getPluginFieldValue('pp_ocrv6', 'tier', {
      ...emptySettings,
      plugin_configs: { pp_ocrv6: { tier: 'base' } },
    } as unknown as AppSettings),
    'medium'
  );
});

test('validatePluginField validates required, urlProtocol, exe, min/max, 0, and NaN', () => {
  assert.equal(validatePluginField({ id: 'k', label: 'K', type: 'secret', required: true }, '   '), 'plugin.valRequired');
  assert.equal(validatePluginField({ id: 'u', label: 'U', type: 'text', urlProtocol: true }, 'ftp://bad'), 'plugin.valUrl');
  assert.equal(validatePluginField({ id: 'u', label: 'U', type: 'text', urlProtocol: true }, 'https://api.example.com'), null);
  assert.equal(
    validatePluginField({ id: 'p', label: 'P', type: 'file_path', fileFilter: { name: 'EXE', extensions: ['exe'] } }, 'C:\\x.txt'),
    'plugin.valExe'
  );
  assert.equal(
    validatePluginField({ id: 'p', label: 'P', type: 'file_path', fileFilter: { name: 'EXE', extensions: ['exe'] } }, 'C:\\x.exe'),
    null
  );
  assert.equal(validatePluginField({ id: 'n', label: 'N', type: 'number', min: 1, max: 10 }, 0), 'plugin.valMin:{"min":1}');
  assert.equal(validatePluginField({ id: 'n', label: 'N', type: 'number', min: 0, max: 10 }, 0), null);
  assert.equal(validatePluginField({ id: 'n', label: 'N', type: 'number', min: 0, max: 10 }, 11), 'plugin.valMax:{"max":10}');
  assert.equal(validatePluginField({ id: 'n', label: 'N', type: 'number', min: 1, max: 10 }, ''), null);
  assert.ok(validatePluginField({ id: 'n', label: 'N', type: 'number', min: 1, max: 10 }, 'abc'));
});

test('resetPluginConfig restores defaults and parsePluginConfigsBackup rejects JSON arrays', () => {
  const dirty = setPluginFieldValue('custom_llm_translator', 'api_url', 'http://bad.local', baseSettings);
  const reset = resetPluginConfig('custom_llm_translator', dirty);
  assert.equal(getPluginFieldValue('custom_llm_translator', 'api_url', reset), 'https://api.openai.com/v1');
  assert.equal(parsePluginConfigsBackup('[{}]'), null);
  assert.equal(parsePluginConfigsBackup('[]'), null);
  assert.deepEqual(parsePluginConfigsBackup('{"deepl_translator":{"api_key":"abc"}}'), {
    deepl_translator: { api_key: 'abc' },
  });
});


