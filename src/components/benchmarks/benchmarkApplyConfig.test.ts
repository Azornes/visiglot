import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppSettings } from '../../types/index.ts';
import {
  applyComboBenchmarkSelection,
  applyOcrBenchmarkSelection,
  applyTranslatorBenchmarkSelection,
  resolveActiveOcrExecutionProfile,
  resolveBenchmarkOcrSelection,
} from './benchmarkApplyConfig.ts';

function makeSettings(): AppSettings {
  return {
    ocr: {
      active_engine: 'windows_ocr',
      windows_local: true,
      one_ocr: true,
      google_free: false,
      tesseract: false,
      rapid_ocr: false,
      mirage_ocr: false,
      pp_ocrv6: false,
      pp_ocrv6_tier: 'small',
      pp_ocrv6_device: 'dml',
      rapid_ocr_device: 'cpu',
      pp_doclayout: false,
      pp_doclayout_device: 'dml',
      baidu: false,
      capture2text: false,
    },
    translation: {
      active_provider: 'GoogleFree',
    },
  } as unknown as AppSettings;
}

test('resolveBenchmarkOcrSelection normalizes pp_ocrv6 tiers and google_vision_free alias', () => {
  assert.deepEqual(resolveBenchmarkOcrSelection('pp_ocrv6:tiny', 'medium'), {
    activeOcr: 'pp_ocrv6',
    ppocrTier: 'tiny',
  });
  assert.deepEqual(resolveBenchmarkOcrSelection('pp_ocrv6:medium', 'small'), {
    activeOcr: 'pp_ocrv6',
    ppocrTier: 'medium',
  });
  assert.deepEqual(resolveBenchmarkOcrSelection('pp_ocrv6', 'tiny'), {
    activeOcr: 'pp_ocrv6',
    ppocrTier: 'small',
  });
  assert.deepEqual(resolveBenchmarkOcrSelection('google_vision_free', 'medium'), {
    activeOcr: 'google_free',
    ppocrTier: 'medium',
  });
  assert.deepEqual(resolveBenchmarkOcrSelection('rapid_ocr', 'tiny'), {
    activeOcr: 'rapid_ocr',
    ppocrTier: 'tiny',
  });
});

test('applyOcrBenchmarkSelection activates target OCR flag and clears others immutably', () => {
  const initial = makeSettings();
  const next = applyOcrBenchmarkSelection(initial, 'pp_ocrv6:medium');

  assert.equal(initial.ocr.active_engine, 'windows_ocr');
  assert.equal(initial.ocr.windows_local, true);

  assert.equal(next.ocr.active_engine, 'pp_ocrv6');
  assert.equal(next.ocr.pp_ocrv6_tier, 'medium');
  assert.equal(next.ocr.pp_ocrv6, true);
  assert.equal(next.ocr.windows_local, false);
  assert.equal(next.ocr.one_ocr, false);
  assert.equal(next.ocr.rapid_ocr, false);
  assert.equal(next.ocr.google_free, false);
  assert.equal(next.ocr.tesseract, false);
  assert.equal(next.ocr.mirage_ocr, false);
  assert.equal(next.ocr.pp_doclayout, false);
  assert.equal(next.ocr.baidu, false);
  assert.equal(next.ocr.capture2text, false);
});

test('applyOcrBenchmarkSelection activates pp_doclayout and clears all other OCR flags', () => {
  const initial = makeSettings();
  initial.ocr.tesseract = true;
  initial.ocr.baidu = true;
  const next = applyOcrBenchmarkSelection(initial, 'pp_doclayout');

  assert.equal(next.ocr.active_engine, 'pp_doclayout');
  assert.equal(next.ocr.pp_doclayout, true);
  assert.equal(next.ocr.windows_local, false);
  assert.equal(next.ocr.tesseract, false);
  assert.equal(next.ocr.baidu, false);
  assert.equal(next.ocr.pp_ocrv6, false);
});

test('applyComboBenchmarkSelection updates both OCR engine and translator provider', () => {
  const initial = makeSettings();
  const next = applyComboBenchmarkSelection(initial, 'google_vision_free', 'DeepL');

  assert.equal(next.ocr.active_engine, 'google_free');
  assert.equal(next.ocr.google_free, true);
  assert.equal(next.ocr.windows_local, false);
  assert.equal(next.translation.active_provider, 'DeepL');
  assert.equal(initial.translation.active_provider, 'GoogleFree');
});

test('applyTranslatorBenchmarkSelection updates only active_provider', () => {
  const initial = makeSettings();
  const next = applyTranslatorBenchmarkSelection(initial, 'BingFree');

  assert.equal(next.translation.active_provider, 'BingFree');
  assert.equal(next.ocr.active_engine, 'windows_ocr');
});

test('resolveActiveOcrExecutionProfile resolves device and tier per engine family', () => {
  const { ocr } = makeSettings();
  assert.deepEqual(resolveActiveOcrExecutionProfile(ocr, 'pp_ocrv6:tiny'), {
    device: 'dml',
    tier: 'tiny',
    langMode: 'scene-aware (auto/eng)',
  });
  assert.deepEqual(resolveActiveOcrExecutionProfile(ocr, 'pp_doclayout'), {
    device: 'dml',
    langMode: 'layout-23-classes',
  });
  assert.deepEqual(resolveActiveOcrExecutionProfile(ocr, 'ocr_space'), {
    device: 'cloud',
    langMode: 'scene-aware (auto/eng)',
  });
});
