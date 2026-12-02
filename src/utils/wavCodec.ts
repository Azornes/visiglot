function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Writes a 44-byte RIFF/WAVE PCM 16-bit mono header at the beginning of `view`.
 */
export function writePcm16MonoWavHeader(
  view: DataView,
  sampleCount: number,
  sampleRate: number
): void {
  const dataBytes = sampleCount * 2;
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);
}

/**
 * Encodes Float32 ([-1, 1]) or Int16 mono PCM samples into a 16-bit RIFF/WAVE ArrayBuffer.
 */
export function encodePcm16MonoWavBuffer(
  samples: Float32Array | Int16Array,
  sampleRate: number = 16000
): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  writePcm16MonoWavHeader(view, samples.length, sampleRate);

  if (samples instanceof Int16Array) {
    for (let i = 0; i < samples.length; i++) {
      view.setInt16(44 + i * 2, samples[i], true);
    }
  } else {
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
  }

  return buffer;
}

/**
 * Encodes raw bytes to Base64 in browser/WebView runtimes.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return typeof btoa === 'function' ? btoa(binary) : '';
}
