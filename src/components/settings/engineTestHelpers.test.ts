import test from 'node:test';
import assert from 'node:assert/strict';
import {
  executeOcrBase64Test,
  executeOcrSnipTest,
  executeTranslatorSingleTest,
} from './engineTestHelpers.ts';

function makeT() {
  return (key: string, opts?: Record<string, unknown>) =>
    opts ? `${key}:${JSON.stringify(opts)}` : key;
}

test('executeOcrBase64Test handles success, empty result, and rejection', async () => {
  let okCount = 0;
  let errCount = 0;
  let synced = false;

  const okRes = await executeOcrBase64Test({
    base64: 'YWJj',
    previewImageUrl: 'data:image/png;base64,YWJj',
    lang: 'en',
    engineId: 'windows_ocr',
    engineName: 'Windows OCR',
    includeCopyText: true,
    beforeRun: async () => {
      synced = true;
    },
    deps: {
      ocrImageBase64: async () => '  Hello World  ',
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(synced, true);
  assert.equal(okCount, 1);
  assert.equal(errCount, 0);
  assert.equal(okRes.type, 'success');
  assert.equal(okRes.message, 'Hello World');
  assert.equal(okRes.copyText, 'Hello World');
  assert.equal(okRes.previewImageUrl, 'data:image/png;base64,YWJj');

  const emptyRes = await executeOcrBase64Test({
    base64: 'YWJj',
    lang: 'en',
    engineId: 'windows_ocr',
    engineName: 'Windows OCR',
    deps: {
      ocrImageBase64: async () => '   ',
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(emptyRes.type, 'error');
  assert.match(emptyRes.title, /settings\.ocrTestEmptyTitle/);
  assert.equal(errCount, 1);

  const errRes = await executeOcrBase64Test({
    base64: 'YWJj',
    lang: 'en',
    engineId: 'windows_ocr',
    engineName: 'Windows OCR',
    deps: {
      ocrImageBase64: async () => {
        throw new Error('OCR boom');
      },
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(errRes.type, 'error');
  assert.match(errRes.message, /OCR boom/);
  assert.equal(errCount, 2);
});

test('executeOcrSnipTest handles cancellation, multi-engine failure, and success', async () => {
  let okCount = 0;
  let errCount = 0;

  const cancelled = await executeOcrSnipTest({
    lang: 'en',
    engineId: 'one_ocr',
    engineName: 'OneOCR',
    deps: {
      startInteractiveSnipping: async () => null,
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(cancelled.type, 'info');
  assert.equal(okCount, 0);
  assert.equal(errCount, 0);

  const multiFail = await executeOcrSnipTest({
    lang: 'en',
    engineId: 'one_ocr',
    engineName: 'OneOCR',
    multiEngines: ['one_ocr'],
    deps: {
      startInteractiveSnipping: async () => ({
        recognized_text: '',
        image_base64: 'IMG',
        multi_results: [
          {
            engine: 'one_ocr',
            success: false,
            text: '',
            error: 'DLL missing',
            duration_ms: 42,
          },
        ],
      }),
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(multiFail.type, 'error');
  assert.equal(multiFail.message, 'DLL missing');
  assert.equal(multiFail.durationMs, 42);
  assert.equal(multiFail.previewImageUrl, 'data:image/png;base64,IMG');
  assert.equal(errCount, 1);

  const snipOk = await executeOcrSnipTest({
    lang: 'en',
    engineId: 'one_ocr',
    engineName: 'OneOCR',
    includeCopyText: true,
    deps: {
      startInteractiveSnipping: async () => ({
        recognized_text: ' Snipped text ',
        image_base64: 'IMG2',
      }),
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(snipOk.type, 'success');
  assert.equal(snipOk.message, 'Snipped text');
  assert.equal(snipOk.copyText, 'Snipped text');
  assert.equal(okCount, 1);
});

test('executeTranslatorSingleTest handles empty input, empty output, success, and errors', async () => {
  let okCount = 0;
  let errCount = 0;

  const emptyInput = await executeTranslatorSingleTest({
    sample: '   ',
    fromLang: 'en',
    toLang: 'pl',
    providerId: 'GoogleFree',
    providerName: 'Google Translate',
    deps: {
      translateText: async () => 'should not run',
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(emptyInput.type, 'error');
  assert.equal(emptyInput.title, 'settings.translationTestEmptyInputTitle');
  assert.equal(errCount, 1);

  const emptyOut = await executeTranslatorSingleTest({
    sample: 'Hello',
    fromLang: 'en',
    toLang: 'pl',
    providerId: 'GoogleFree',
    providerName: 'Google Translate',
    deps: {
      translateText: async () => '  ',
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(emptyOut.type, 'error');
  assert.match(emptyOut.title, /settings\.translationTestEmptyOutputTitle/);
  assert.equal(errCount, 2);

  const ok = await executeTranslatorSingleTest({
    sample: 'Hello',
    fromLang: 'en',
    toLang: 'pl',
    providerId: 'GoogleFree',
    providerName: 'Google Translate',
    includeCopyText: true,
    deps: {
      translateText: async () => 'Cześć',
      playSuccess: () => okCount++,
      playError: () => errCount++,
      t: makeT(),
    },
  });
  assert.equal(ok.type, 'success');
  assert.equal(ok.message, 'Cześć');
  assert.equal(ok.copyText, 'Cześć');
  assert.equal(okCount, 1);
});
