import test from 'node:test';
import assert from 'node:assert/strict';
import { isTauriDragRegion, isWindowsTauriRuntime } from './windowDrag.ts';

function mockEl(tagName: string, attrs: Record<string, string> = {}) {
  return {
    tagName,
    hasAttribute: (name: string) => Object.prototype.hasOwnProperty.call(attrs, name),
    getAttribute: (name: string) =>
      Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null,
  };
}

test('isTauriDragRegion matches direct bare and true drag regions', () => {
  const spacer = mockEl('DIV', { 'data-tauri-drag-region': '' });
  const header = mockEl('HEADER', { 'data-tauri-drag-region': '' });
  assert.equal(isTauriDragRegion([spacer, header]), true);

  const explicitTrue = mockEl('DIV', { 'data-tauri-drag-region': 'true' });
  assert.equal(isTauriDragRegion([explicitTrue]), true);
});

test('isTauriDragRegion blocks descendants of bare drag regions unless marked deep', () => {
  const label = mockEl('SPAN');
  const headerBare = mockEl('HEADER', { 'data-tauri-drag-region': '' });
  assert.equal(isTauriDragRegion([label, headerBare]), false);

  const headerDeep = mockEl('HEADER', { 'data-tauri-drag-region': 'deep' });
  assert.equal(isTauriDragRegion([label, headerDeep]), true);
});

test('isTauriDragRegion respects explicit false and interactive elements', () => {
  const inner = mockEl('SPAN');
  const blocked = mockEl('DIV', { 'data-tauri-drag-region': 'false' });
  const deepParent = mockEl('HEADER', { 'data-tauri-drag-region': 'deep' });
  assert.equal(isTauriDragRegion([inner, blocked, deepParent]), false);

  const btn = mockEl('BUTTON');
  assert.equal(isTauriDragRegion([btn, deepParent]), false);

  const dragBtn = mockEl('BUTTON', { 'data-tauri-drag-region': 'true' });
  assert.equal(isTauriDragRegion([dragBtn, blocked]), true);

  const roleBtn = mockEl('DIV', { role: 'button' });
  assert.equal(isTauriDragRegion([roleBtn, deepParent]), false);

  const tabItem = mockEl('DIV', { tabindex: '0' });
  assert.equal(isTauriDragRegion([tabItem, deepParent]), false);

  const nonFocusable = mockEl('DIV', { tabindex: '-1' });
  assert.equal(isTauriDragRegion([nonFocusable, deepParent]), true);

  assert.equal(isTauriDragRegion([]), false);
});

test('isWindowsTauriRuntime requires both Tauri internals and Windows platform', () => {
  assert.equal(
    isWindowsTauriRuntime({ hasTauriInternals: true, platform: 'Win32', userAgent: '' }),
    true
  );
  assert.equal(
    isWindowsTauriRuntime({
      hasTauriInternals: true,
      platform: '',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    }),
    true
  );
  assert.equal(
    isWindowsTauriRuntime({
      hasTauriInternals: false,
      platform: 'Win32',
      userAgent: 'Windows',
    }),
    false
  );
  assert.equal(
    isWindowsTauriRuntime({
      hasTauriInternals: true,
      platform: 'Linux x86_64',
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
    }),
    false
  );
  assert.equal(
    isWindowsTauriRuntime({
      hasTauriInternals: true,
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)',
    }),
    false
  );
});
