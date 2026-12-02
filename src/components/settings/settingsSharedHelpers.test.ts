import test from 'node:test';
import assert from 'node:assert/strict';
import type { CudaGpuInfo } from '../../types';
import {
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
