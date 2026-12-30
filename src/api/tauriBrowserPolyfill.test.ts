import test from 'node:test';
import assert from 'node:assert/strict';
import { installTauriBrowserPolyfill } from './tauriBrowserPolyfill.ts';

test('browser polyfill synthesize_speech returns valid 22050Hz mono PCM16 RIFF/WAVE payload', async () => {
  const origWindow = (globalThis as unknown as { window?: unknown }).window;
  const mockWindow: Record<string, unknown> = {};
  (globalThis as unknown as { window?: unknown }).window = mockWindow;

  try {
    installTauriBrowserPolyfill();
    const internals = mockWindow.__TAURI_INTERNALS__ as {
      invoke: (cmd: string, args?: Record<string, unknown>) => Promise<{
        audio_base64: string;
        format: string;
        sample_rate: number;
        channels: number;
        message: string | null;
      }>;
    };
    const res = await internals.invoke('synthesize_speech', { text: 'Hello world' });
    assert.equal(res.format, 'wav');
    assert.equal(res.sample_rate, 22050);
    assert.equal(res.channels, 1);
    assert.equal(res.message, null);

    const decoded = Buffer.from(res.audio_base64, 'base64');
    const view = new DataView(decoded.buffer, decoded.byteOffset, decoded.byteLength);
    const expectedDataBytes = Math.floor(22050 * Math.max(0.4, Math.min(3.0, 'Hello world'.length * 0.055))) * 2;
    assert.equal(decoded.length, 44 + expectedDataBytes);
    assert.equal(decoded.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(view.getUint32(4, true), 36 + expectedDataBytes);
    assert.equal(decoded.subarray(8, 12).toString('ascii'), 'WAVE');
    assert.equal(decoded.subarray(12, 16).toString('ascii'), 'fmt ');
    assert.equal(view.getUint32(16, true), 16);
    assert.equal(view.getUint16(20, true), 1);
    assert.equal(view.getUint16(22, true), 1);
    assert.equal(view.getUint32(24, true), 22050);
    assert.equal(view.getUint32(28, true), 44100);
    assert.equal(view.getUint16(32, true), 2);
    assert.equal(view.getUint16(34, true), 16);
    assert.equal(decoded.subarray(36, 40).toString('ascii'), 'data');
    assert.equal(view.getUint32(40, true), expectedDataBytes);
  } finally {
    if (origWindow !== undefined) {
      (globalThis as unknown as { window?: unknown }).window = origWindow;
    } else {
      delete (globalThis as { window?: unknown }).window;
    }
  }
});

test('browser polyfill translate_subtitle_chunk returns structured ChunkTranslationResponse', async () => {
  const origWindow = (globalThis as unknown as { window?: unknown }).window;
  const mockWindow: Record<string, unknown> = {};
  (globalThis as unknown as { window?: unknown }).window = mockWindow;

  try {
    installTauriBrowserPolyfill();
    const internals = mockWindow.__TAURI_INTERNALS__ as {
      invoke: (cmd: string, args?: Record<string, unknown>) => Promise<{
        success: boolean;
        translations: string[];
        error_message: string;
        raw_response: string;
        chunk_indices: number[];
      }>;
    };
    const res = await internals.invoke('translate_subtitle_chunk', {
      entries: [
        { index: 1, original_text: 'Ancient Dragon Shrine Gate' },
        { index: 2, original_text: 'Critical Strike Damage +45%' },
      ],
      fromLang: 'en',
      toLang: 'Polish',
      promptProfile: 'general',
    });
    assert.equal(res.success, true);
    assert.equal(res.error_message, '');
    assert.deepEqual(res.chunk_indices, [1, 2]);
    assert.equal(res.translations.length, 2);
    assert.ok(res.translations[0].includes('Brama'));
    assert.ok(res.translations[1].includes('Krytyczne'));
    assert.ok(res.raw_response.includes('1. '));
    assert.ok(res.raw_response.includes('2. '));
  } finally {
    if (origWindow !== undefined) {
      (globalThis as unknown as { window?: unknown }).window = origWindow;
    } else {
      delete (globalThis as { window?: unknown }).window;
    }
  }
});
