import test from 'node:test';
import assert from 'node:assert/strict';
import { bytesToBase64, encodePcm16MonoWavBuffer } from './wavCodec.ts';

test('encodePcm16MonoWavBuffer encodes Float32 samples with clamping and valid 44-byte RIFF header', () => {
  const samples = new Float32Array([-2.0, -0.5, 0, 0.5, 2.0]);
  const buffer = encodePcm16MonoWavBuffer(samples, 16000);
  const view = new DataView(buffer);

  assert.equal(buffer.byteLength, 44 + 5 * 2);
  assert.equal(Buffer.from(buffer, 0, 4).toString('ascii'), 'RIFF');
  assert.equal(view.getUint32(4, true), 36 + 10);
  assert.equal(Buffer.from(buffer, 8, 4).toString('ascii'), 'WAVE');
  assert.equal(Buffer.from(buffer, 12, 4).toString('ascii'), 'fmt ');
  assert.equal(view.getUint32(16, true), 16);
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint32(28, true), 32000);
  assert.equal(view.getUint16(32, true), 2);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(Buffer.from(buffer, 36, 4).toString('ascii'), 'data');
  assert.equal(view.getUint32(40, true), 10);

  assert.equal(view.getInt16(44, true), -32768);
  assert.equal(view.getInt16(46, true), -16384);
  assert.equal(view.getInt16(48, true), 0);
  assert.equal(view.getInt16(50, true), 16383);
  assert.equal(view.getInt16(52, true), 32767);
});

test('encodePcm16MonoWavBuffer writes Int16 samples verbatim and bytesToBase64 round-trips', () => {
  const samples = new Int16Array([-1234, 0, 12345]);
  const buffer = encodePcm16MonoWavBuffer(samples, 22050);
  const view = new DataView(buffer);

  assert.equal(view.getUint32(24, true), 22050);
  assert.equal(view.getInt16(44, true), -1234);
  assert.equal(view.getInt16(46, true), 0);
  assert.equal(view.getInt16(48, true), 12345);

  const b64 = bytesToBase64(new Uint8Array(buffer));
  assert.deepEqual(Buffer.from(b64, 'base64'), Buffer.from(buffer));
});
