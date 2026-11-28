import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCatalogFallbackItems,
  buildDefaultInventoryRequests,
  computeDownloadFraction,
  filterInventoryItems,
  formatDownloadEta,
  formatModelBytes,
  summarizeModelInventory,
} from './modelCenter.ts';
import type { RuntimeModelInventoryItem } from '../types/index.ts';

test('modelCenter — formatters handle bytes and ETA cleanly', () => {
  assert.equal(formatModelBytes(null), '—');
  assert.equal(formatModelBytes(512), '512 B');
  assert.equal(formatModelBytes(1024 * 1024 * 5), '5.0 MB');
  assert.equal(formatDownloadEta(95), '1m 35s');
  assert.equal(formatDownloadEta(3665), '1h 01m');
});

test('modelCenter — computeDownloadFraction clamps explicit and byte ratios', () => {
  assert.equal(computeDownloadFraction({ downloadedBytes: 50, totalBytes: 100, progress: null }), 0.5);
  assert.equal(computeDownloadFraction({ downloadedBytes: 120, totalBytes: 100, progress: 1.5 }), 1);
  assert.equal(computeDownloadFraction({ downloadedBytes: 0, totalBytes: null, progress: null }), null);
});

test('modelCenter — buildCatalogFallbackItems loads shared catalog entries', () => {
  const catalog = buildCatalogFallbackItems();
  assert.ok(catalog.length >= 10);
  const requests = buildDefaultInventoryRequests(catalog);
  assert.equal(requests.length, catalog.length);
  assert.ok(catalog.some((c) => c.backend === 'whisper' && c.capabilities.includes('transcribe')));
  assert.ok(catalog.some((c) => c.backend === 'fish-speech' && c.capabilities.includes('synthesize')));
});

test('modelCenter — filterInventoryItems and summarizeModelInventory aggregate accurately', () => {
  const sample: RuntimeModelInventoryItem[] = [
    {
      backend: 'whisper',
      displayName: 'Whisper Base',
      package: 'faster-whisper',
      capabilities: ['transcribe'],
      runtimeAvailable: true,
      cuda: true,
      estimatedSizeBytes: 150_000_000,
      estimatedVramGb: 1.0,
      cudaRecommended: true,
      configuredReference: 'base',
      resolvedReference: null,
      downloaded: true,
      sizeBytes: 150_000_000,
      loaded: true,
      loadedCount: 1,
      canDownload: true,
      canDelete: true,
      status: 'loaded',
    },
    {
      backend: 'dots-tts',
      displayName: 'dots.tts MF',
      package: 'dots-tts',
      capabilities: ['synthesize'],
      runtimeAvailable: false,
      cuda: true,
      estimatedSizeBytes: 2_500_000_000,
      estimatedVramGb: 4.5,
      cudaRecommended: true,
      configuredReference: 'dots-studio/dots.tts-mf',
      resolvedReference: null,
      downloaded: false,
      sizeBytes: null,
      loaded: false,
      loadedCount: 0,
      canDownload: true,
      canDelete: false,
      status: 'not-downloaded',
    },
  ];

  assert.equal(filterInventoryItems(sample, 'asr', '').length, 1);
  assert.equal(filterInventoryItems(sample, 'tts', 'dots').length, 1);
  assert.equal(filterInventoryItems(sample, 'installed', '').length, 1);

  const summary = summarizeModelInventory(sample);
  assert.equal(summary.totalCount, 2);
  assert.equal(summary.installedCount, 1);
  assert.equal(summary.loadedCount, 1);
  assert.equal(summary.totalDiskBytes, 150_000_000);
  assert.equal(summary.estimatedVramGb, 1.0);
});
