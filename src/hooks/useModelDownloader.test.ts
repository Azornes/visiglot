import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildModelStatusKey,
  createInitialDownloadProgress,
  shouldClearDownloadingFromProgress,
  shouldRefreshStatusFromProgress,
} from './useModelDownloader.ts';

test('buildModelStatusKey combines engine and modelId consistently', () => {
  assert.equal(buildModelStatusKey('pp_ocrv6', 'small'), 'pp_ocrv6:small');
  assert.equal(buildModelStatusKey('piper_tts', 'pl_PL-gosia-medium'), 'piper_tts:pl_PL-gosia-medium');
});

test('createInitialDownloadProgress seeds zeroed downloading state', () => {
  const initial = createInitialDownloadProgress('whistle_stt', 'whistle');
  assert.deepEqual(initial, {
    engine: 'whistle_stt',
    model_id: 'whistle',
    file_name: 'Inicjalizacja pobierania...',
    downloaded_bytes: 0,
    total_bytes: 0,
    percent: 0,
    status: 'downloading',
  });
});

test('progress transition helpers recognize completion and error states', () => {
  assert.equal(shouldRefreshStatusFromProgress({ status: 'completed', percent: 90 }), true);
  assert.equal(shouldRefreshStatusFromProgress({ status: 'extracting', percent: 100 }), true);
  assert.equal(shouldRefreshStatusFromProgress({ status: 'downloading', percent: 45 }), false);

  assert.equal(shouldClearDownloadingFromProgress('completed'), true);
  assert.equal(shouldClearDownloadingFromProgress('error'), true);
  assert.equal(shouldClearDownloadingFromProgress('downloading'), false);
  assert.equal(shouldClearDownloadingFromProgress('extracting'), false);
});
