import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractImageFilesFromTransfer,
  isSupportedImageFile,
  isSupportedImagePath,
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
