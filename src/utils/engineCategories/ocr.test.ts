import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_OCR_IDS,
  canonicalizeOcrId,
  areOcrIdsEquivalent,
  getOcrDisplayName,
  getOcrMeta,
  buildOcrSelectGroups,
} from './ocr.ts';
import { registerDynamicOcrDetails } from '../translatorDetails.ts';
import { changeLanguage, DEFAULT_LOCALE } from '../../i18n/index.ts';

before(async () => {
  await changeLanguage('en');
});

after(async () => {
  await changeLanguage(DEFAULT_LOCALE);
});

test('canonicalizeOcrId normalizes prefixes, case, aliases, and pp_ocrv6 tiers', () => {
  assert.equal(canonicalizeOcrId('PLUGIN:WINDOWS_LOCAL'), 'windows_ocr');
  assert.equal(canonicalizeOcrId('dynamic:google_vision_free'), 'google_free');
  assert.equal(canonicalizeOcrId('oneocr'), 'one_ocr');
  assert.equal(canonicalizeOcrId('snipping_ocr'), 'one_ocr');
  assert.equal(canonicalizeOcrId('google_api'), 'google_vision_ocr');
  assert.equal(canonicalizeOcrId('cactus_mirage'), 'mirage_ocr');
  assert.equal(canonicalizeOcrId('pp_ocrv6:tiny'), 'pp_ocrv6:tiny');
  assert.equal(canonicalizeOcrId('pp_ocrv6:base'), 'pp_ocrv6:medium');
  assert.equal(canonicalizeOcrId('pp_ocrv6:server'), 'pp_ocrv6:medium');
  assert.equal(canonicalizeOcrId('pp_ocrv6:unknown_tier'), 'pp_ocrv6:small');
  assert.equal(canonicalizeOcrId('ppocrv6'), 'pp_ocrv6');
  assert.equal(canonicalizeOcrId('custom_unknown_ocr'), 'custom_unknown_ocr');
  assert.equal(canonicalizeOcrId('  Some_Engine  '), 'some_engine');
});

test('areOcrIdsEquivalent compares canonicalized forms', () => {
  assert.equal(areOcrIdsEquivalent('windows', 'plugin:windows_local'), true);
  assert.equal(areOcrIdsEquivalent('pp_ocrv6:base', 'pp_ocrv6_medium'), true);
  assert.equal(areOcrIdsEquivalent('rapid', 'tesseract'), false);
});

test('getOcrDisplayName resolves built-in names, dynamic overrides, and unknown passthrough', () => {
  assert.equal(getOcrDisplayName('windows_local'), 'Windows OCR');
  assert.equal(getOcrDisplayName('oneocr'), 'Windows OneOCR');
  assert.equal(getOcrDisplayName('google_vision_free'), 'Google Vision Free');
  assert.equal(getOcrDisplayName('pp_ocrv6'), 'PP-OCRv6 Small (PaddlePaddle 2026)');
  assert.equal(getOcrDisplayName('pp_ocrv6:tiny'), 'PP-OCRv6 Tiny (Ultra-fast)');
  assert.equal(getOcrDisplayName('pp_ocrv6:small'), 'PP-OCRv6 Small (Balanced)');
  assert.equal(getOcrDisplayName('pp_ocrv6:medium'), 'PP-OCRv6 Medium (Server)');
  assert.equal(getOcrDisplayName('pp_doclayout'), 'PP-DocLayout-S (Layout Analysis)');
  assert.equal(getOcrDisplayName('baidu_ocr'), 'Baidu AIP');
  assert.equal(getOcrDisplayName('capture2text'), 'Capture2Text');
  assert.equal(getOcrDisplayName('google_vision_ocr'), 'Google Cloud Vision');
  assert.equal(getOcrDisplayName('mirage'), 'Mirage OCR (Cactus)');
  assert.equal(getOcrDisplayName('unknown_custom_id'), 'unknown_custom_id');

  registerDynamicOcrDetails([
    {
      id: 'unit_custom_ocr_name',
      name: 'Custom OCR Override',
      version: '1.2.0',
      description: 'Test dynamic OCR',
      enabled: true,
    },
  ]);
  assert.equal(getOcrDisplayName('unit_custom_ocr_name'), 'Custom OCR Override');
});

test('getOcrMeta classifies offline, api_key, and web_free OCR engines', () => {
  assert.equal(getOcrMeta('windows_ocr').category, 'offline');
  assert.equal(getOcrMeta('oneocr').category, 'offline');
  assert.equal(getOcrMeta('pp_ocrv6:tiny').category, 'offline');
  assert.equal(getOcrMeta('doclayout').category, 'offline');
  assert.equal(getOcrMeta('cactus').category, 'offline');

  assert.equal(getOcrMeta('baidu_ocr').category, 'api_key');
  assert.equal(getOcrMeta('google_vision').category, 'api_key');
  assert.equal(getOcrMeta('googlevision').category, 'api_key');

  assert.equal(getOcrMeta('google_free').category, 'web_free');
  assert.equal(getOcrMeta('ocr_space').category, 'web_free');

  assert.ok(BUILTIN_OCR_IDS.has('windows_ocr'));
  assert.ok(BUILTIN_OCR_IDS.has('captcha_resolver'));
  assert.ok(!BUILTIN_OCR_IDS.has('my_external_ocr'));
});

test('buildOcrSelectGroups reflects ocrAvailability readiness and hideUnready filtering', () => {
  const withUnavailable = buildOcrSelectGroups({
    ocrAvailability: {
      windows_ocr: false,
      one_ocr: false,
      pp_ocrv6: false,
      pp_doclayout: false,
      mirage_ocr: false,
      rapid_ocr: false,
    },
  });

  const localOpts = withUnavailable[0].options;
  assert.equal(localOpts.find((o) => o.value === 'windows_ocr')?.readiness?.status, 'disabled');
  assert.equal(localOpts.find((o) => o.value === 'one_ocr')?.readiness?.status, 'needs_model');
  assert.equal(localOpts.find((o) => o.value === 'pp_ocrv6')?.readiness?.status, 'needs_model');
  assert.equal(localOpts.find((o) => o.value === 'pp_doclayout')?.readiness?.status, 'needs_model');
  assert.equal(localOpts.find((o) => o.value === 'mirage_ocr')?.readiness?.status, 'needs_model');
  assert.equal(localOpts.find((o) => o.value === 'rapid_ocr')?.readiness?.status, 'needs_model');
  assert.equal(localOpts.find((o) => o.value === 'tesseract')?.readiness?.status, 'needs_config');
  assert.equal(localOpts.find((o) => o.value === 'capture2text')?.readiness?.status, 'needs_config');

  const hiddenUnready = buildOcrSelectGroups({
    hideUnready: true,
    ocrAvailability: {
      windows_ocr: false,
      one_ocr: false,
      rapid_ocr: false,
      baidu: false,
      google_vision: false,
    },
    tesseractExePath: '   ',
    capture2textExePath: '',
    baiduApiKey: 'key',
    baiduSecretKey: 'secret',
    googleVisionCredsPath: 'creds.json',
    dynamicOcrEngines: [
      { id: 'disabled_dyn', name: 'Disabled Dyn', version: '1.0', description: '', enabled: false },
      { id: 'example_dyn', name: 'Example Dyn', version: '1.0', description: '', enabled: true },
      { id: 'template_ocr', name: 'Template OCR', version: '1.0', description: '', enabled: true },
      { id: 'active_dyn', name: 'Active Dyn', version: '2.0', description: 'Live', enabled: true },
      { id: 'google_vision_free', name: 'Duplicate GVFree', version: '1.0', description: '', enabled: true },
    ],
  });

  const allValues = hiddenUnready.flatMap((g) => g.options.map((o) => o.value));
  assert.ok(!allValues.includes('windows_ocr'));
  assert.ok(!allValues.includes('one_ocr'));
  assert.ok(!allValues.includes('rapid_ocr'));
  assert.ok(!allValues.includes('tesseract'));
  assert.ok(!allValues.includes('capture2text'));
  assert.ok(!allValues.includes('baidu'));
  assert.ok(!allValues.includes('google_vision_ocr'));
  assert.ok(!allValues.includes('disabled_dyn'));
  assert.ok(!allValues.includes('example_dyn'));
  assert.ok(!allValues.includes('template_ocr'));
  assert.ok(allValues.includes('active_dyn'));
  assert.ok(!allValues.includes('google_vision_free'));
  // Cloud API group should be dropped completely when empty
  assert.equal(hiddenUnready.length, 2);
});

test('buildOcrSelectGroups handles disabledPlugins suffixes, DLL badges, and dynamic disabled badges', () => {
  const groups = buildOcrSelectGroups({
    disabledPlugins: ['windows_ocr', 'rapid_ocr_ocr', 'baidu_ocr', 'disabled_ext'],
    nativePlugins: [
      {
        id: 'one_ocr',
        name: 'OneOCR (.dll)',
        file_name: 'one_ocr.dll',
        path: 'plugins/one_ocr.dll',
        has_ocr: true,
        has_translator: false,
        has_speech: false,
      },
      {
        id: 'google_free',
        name: 'Google Free (.dll)',
        file_name: 'google_free.dll',
        path: 'plugins/google_free.dll',
        has_ocr: true,
        has_translator: false,
        has_speech: false,
      },
      {
        id: 'captcha_resolver',
        name: 'Captcha Resolver',
        file_name: 'captcha.dll',
        path: 'plugins/captcha.dll',
        has_ocr: true,
        has_translator: false,
        has_speech: false,
      },
      {
        id: 'disabled_ext',
        name: 'Disabled Ext',
        file_name: 'disabled.dll',
        path: 'plugins/disabled.dll',
        has_ocr: true,
        has_translator: false,
        has_speech: false,
      },
      {
        id: 'external_ai_ocr',
        name: 'External AI (.dll)',
        file_name: 'external_ai_ocr.dll',
        path: 'plugins/external_ai_ocr.dll',
        has_ocr: true,
        has_translator: false,
        has_speech: false,
      },
    ],
    dynamicOcrEngines: [
      {
        id: 'off_dyn',
        name: 'Off Dyn',
        version: '0.9',
        description: '',
        enabled: false,
      },
    ],
    tesseractExePath: 'C:\\tesseract.exe',
    capture2textExePath: 'C:\\c2t.exe',
    googleVisionCredsPath: 'C:\\creds.json',
  });

  const allOpts = groups.flatMap((g) => g.options);
  assert.ok(!allOpts.some((o) => o.value === 'windows_ocr'));
  assert.ok(!allOpts.some((o) => o.value === 'rapid_ocr'));
  assert.ok(!allOpts.some((o) => o.value === 'baidu'));
  assert.ok(!allOpts.some((o) => o.value === 'captcha_resolver'));
  assert.ok(!allOpts.some((o) => o.value === 'disabled_ext'));

  assert.equal(allOpts.find((o) => o.value === 'one_ocr')?.badge, '.DLL');
  assert.equal(allOpts.find((o) => o.value === 'google_free')?.badge, '.DLL');
  assert.equal(allOpts.find((o) => o.value === 'tesseract')?.readiness?.status, 'ready');
  assert.equal(allOpts.find((o) => o.value === 'capture2text')?.readiness?.status, 'ready');
  assert.equal(allOpts.find((o) => o.value === 'google_vision_ocr')?.readiness?.status, 'ready');
  assert.equal(allOpts.find((o) => o.value === 'off_dyn')?.readiness?.status, 'disabled');
  assert.equal(allOpts.find((o) => o.value === 'off_dyn')?.badgeType, 'api');
  assert.equal(allOpts.find((o) => o.value === 'external_ai_ocr')?.label, 'External AI');
});
