import test from 'node:test';
import assert from 'node:assert/strict';
import type { CudaGpuInfo } from '../../types';
import {
  buildModelCenterStatusSummary,
  filterSelectableCudaGpus,
  getPluginBadgeClassName,
} from './settingsSharedHelpers.ts';

test('getPluginBadgeClassName resolves tone classes and optional modifiers', () => {
  assert.match(getPluginBadgeClassName('success'), /bg-emerald-500\/15/);
  assert.match(getPluginBadgeClassName('warning'), /bg-amber-500\/15/);
  assert.match(getPluginBadgeClassName('info'), /bg-sky-500\/15/);
  assert.match(getPluginBadgeClassName('blue'), /bg-blue-500\/15/);
  assert.match(getPluginBadgeClassName('purple'), /bg-purple-500\/15/);
  assert.match(getPluginBadgeClassName('accent'), /var\(--accent\)/);
  assert.match(getPluginBadgeClassName('success', 'font-mono truncate'), /font-mono truncate/);
});

test('filterSelectableCudaGpus keeps only selectable GPUs with non-null cudaIndex', () => {
  const input: CudaGpuInfo[] = [
    { name: 'RTX 4090', cudaIndex: 0, selectable: true, backend: 'cuda' } as CudaGpuInfo,
    { name: 'Integrated', cudaIndex: null, selectable: true, backend: 'vulkan' } as unknown as CudaGpuInfo,
    { name: 'Disabled GPU', cudaIndex: 1, selectable: false, backend: 'cuda' } as CudaGpuInfo,
  ];
  const filtered = filterSelectableCudaGpus(input);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].name, 'RTX 4090');
  assert.equal(filtered[0].cudaIndex, 0);
});

test('buildModelCenterStatusSummary handles loading, missing binary/weights, ready, and HTTP override states', () => {
  const t = (key: string, opts?: Record<string, unknown>) =>
    opts ? `${key}:${JSON.stringify(opts)}` : key;

  const loading = buildModelCenterStatusSummary({
    descriptor: { runtimeLabel: 'Audio.cpp' },
    modelRef: 'whisper-small',
    runtimeInstalled: false,
    modelDownloaded: false,
    isLoading: true,
    t,
  });
  assert.equal(loading.tone, 'neutral');
  assert.equal(loading.isReady, false);
  assert.equal(loading.statusTitle, 'settings.runtimeCheckingStatus');

  const missingRuntime = buildModelCenterStatusSummary({
    descriptor: { runtimeLabel: 'Audio.cpp' },
    modelRef: 'whisper-small',
    runtimeInstalled: false,
    modelDownloaded: false,
    isLoading: false,
    t,
  });
  assert.equal(missingRuntime.tone, 'warning');
  assert.match(missingRuntime.statusTitle, /settings\.runtimeBinaryMissingTitle/);

  const missingWeights = buildModelCenterStatusSummary({
    descriptor: { runtimeLabel: 'Audio.cpp' },
    modelRef: 'whisper-small',
    runtimeInstalled: true,
    modelDownloaded: false,
    isLoading: false,
    t,
  });
  assert.equal(missingWeights.tone, 'warning');
  assert.match(missingWeights.statusTitle, /settings\.runtimeWeightsMissingTitle/);

  const ready = buildModelCenterStatusSummary({
    descriptor: { runtimeLabel: 'Audio.cpp' },
    modelRef: 'whisper-small',
    runtimeInstalled: true,
    modelDownloaded: true,
    isLoading: false,
    t,
  });
  assert.equal(ready.tone, 'ready');
  assert.equal(ready.isReady, true);
  assert.match(ready.statusTitle, /settings\.runtimeModelCenterReadyTitle/);

  const httpOverride = buildModelCenterStatusSummary({
    descriptor: { runtimeLabel: 'Fish Speech' },
    modelRef: 'fish-1.5',
    runtimeInstalled: false,
    modelDownloaded: false,
    isLoading: false,
    readyOverride: {
      title: 'Fish HTTP',
      description: 'http://127.0.0.1:8080',
    },
    t,
  });
  assert.equal(httpOverride.tone, 'ready');
  assert.equal(httpOverride.isReady, true);
  assert.equal(httpOverride.statusTitle, 'Fish HTTP');
  assert.equal(httpOverride.statusDesc, 'http://127.0.0.1:8080');
});
