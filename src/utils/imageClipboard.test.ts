import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractImageFilesFromTransfer,
  isSupportedImageFile,
  isSupportedImagePath,
  readImageFileAsDataUrl,
  readImageFileWithDimensions,
  stripDataUrlPrefix,
} from './imageClipboard.ts';

test('isSupportedImageFile validates MIME types and filename extensions', () => {
  assert.equal(isSupportedImageFile({ name: 'clip.png', type: 'image/png' }), true);
  assert.equal(isSupportedImageFile({ name: 'manga.WEBP', type: '' }), true);
  assert.equal(isSupportedImageFile({ name: 'photo.jpg', type: 'image/jpeg' }), true);
  assert.equal(isSupportedImageFile({ name: 'subtitles.srt', type: 'text/plain' }), false);
  assert.equal(isSupportedImageFile({ name: 'script.js', type: 'application/javascript' }), false);
  assert.equal(isSupportedImageFile(null), false);
});

test('extractImageFilesFromTransfer reads image files from items or files fallback', () => {
  const pngFile = { name: 'screenshot.png', type: 'image/png' } as unknown as File;
  const txtFile = { name: 'notes.txt', type: 'text/plain' } as unknown as File;

  const fromItems = extractImageFilesFromTransfer({
    items: [
      { kind: 'string', type: 'text/plain', getAsFile: () => null },
      { kind: 'file', type: 'image/png', getAsFile: () => pngFile },
      { kind: 'file', type: 'text/plain', getAsFile: () => txtFile },
    ],
  });
  assert.equal(fromItems.length, 1);
  assert.equal(fromItems[0].name, 'screenshot.png');

  const fromFiles = extractImageFilesFromTransfer({
    files: [txtFile, pngFile],
  });
  assert.equal(fromFiles.length, 1);
  assert.equal(fromFiles[0].name, 'screenshot.png');
});

test('stripDataUrlPrefix removes data URI prefix cleanly', () => {
  assert.equal(stripDataUrlPrefix('data:image/png;base64,AAAA=='), 'AAAA==');
  assert.equal(stripDataUrlPrefix('RAWBASE64'), 'RAWBASE64');
  assert.equal(stripDataUrlPrefix(''), '');
});

test('isSupportedImagePath checks supported image file extensions case-insensitively', () => {
  assert.equal(isSupportedImagePath('C:\\Users\\test\\shot.PNG'), true);
  assert.equal(isSupportedImagePath('/tmp/comic/page01.webp'), true);
  assert.equal(isSupportedImagePath('C:\\audio\\clip.mp3'), false);
  assert.equal(isSupportedImagePath('  '), false);
});

test('readImageFileAsDataUrl reads Blob via FileReader and rejects on reader error', async () => {
  const originalFileReader = globalThis.FileReader;
  try {
    class MockSuccessReader {
      result: string | ArrayBuffer | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      error: Error | null = null;
      readAsDataURL() {
        this.result = 'data:image/png;base64,ZmFrZQ==';
        this.onload?.();
      }
    }
    globalThis.FileReader = MockSuccessReader as unknown as typeof FileReader;
    const ok = await readImageFileAsDataUrl(new Blob(['fake'], { type: 'image/png' }));
    assert.equal(ok, 'data:image/png;base64,ZmFrZQ==');

    class MockErrorReader {
      result: string | ArrayBuffer | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      error = new Error('Read failed');
      readAsDataURL() {
        this.onerror?.();
      }
    }
    globalThis.FileReader = MockErrorReader as unknown as typeof FileReader;
    await assert.rejects(() => readImageFileAsDataUrl(new Blob(['bad'])), /Read failed/);
  } finally {
    globalThis.FileReader = originalFileReader;
  }
});

test('readImageFileWithDimensions resolves natural dimensions and falls back to 0x0 on decode error', async () => {
  const originalFileReader = globalThis.FileReader;
  const originalImage = globalThis.Image;
  try {
    class MockSuccessReader {
      result: string | ArrayBuffer | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        this.result = 'data:image/png;base64,ZmFrZQ==';
        this.onload?.();
      }
    }
    globalThis.FileReader = MockSuccessReader as unknown as typeof FileReader;

    // 1. Without global Image
    (globalThis as unknown as { Image: typeof Image | undefined }).Image = undefined;
    const noImg = await readImageFileWithDimensions(new Blob(['a'], { type: 'image/png' }));
    assert.deepEqual(noImg, { dataUrl: 'data:image/png;base64,ZmFrZQ==', width: 0, height: 0 });

    // 2. With Image onload
    class MockImageOk {
      naturalWidth = 1280;
      naturalHeight = 720;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        this.onload?.();
      }
    }
    globalThis.Image = MockImageOk as unknown as typeof Image;
    const withDims = await readImageFileWithDimensions(new Blob(['a'], { type: 'image/png' }));
    assert.deepEqual(withDims, {
      dataUrl: 'data:image/png;base64,ZmFrZQ==',
      width: 1280,
      height: 720,
    });

    // 3. With Image onerror fallback
    class MockImageErr {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        this.onerror?.();
      }
    }
    globalThis.Image = MockImageErr as unknown as typeof Image;
    const errDims = await readImageFileWithDimensions(new Blob(['a'], { type: 'image/png' }));
    assert.deepEqual(errDims, {
      dataUrl: 'data:image/png;base64,ZmFrZQ==',
      width: 0,
      height: 0,
    });
  } finally {
    globalThis.FileReader = originalFileReader;
    globalThis.Image = originalImage;
  }
});
