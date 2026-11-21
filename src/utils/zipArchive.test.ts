import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildComicArchiveFilename,
  computeCrc32,
  createZipArchive,
  dataUrlToUint8Array,
  sanitizeArchiveEntryName,
} from './zipArchive.ts';

test('computeCrc32 matches standard IEEE 802.3 test vector', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(computeCrc32(bytes), 0xcbf43926);
});

test('dataUrlToUint8Array decodes base64 PNG data URLs accurately', () => {
  // Base64 for ASCII "HELLO"
  const decoded = dataUrlToUint8Array('data:image/png;base64,SEVMTE8=');
  assert.equal(new TextDecoder().decode(decoded), 'HELLO');
});

test('buildComicArchiveFilename zero-pads page index and sanitizes unsafe characters', () => {
  assert.equal(buildComicArchiveFilename(0, 'chapter 1: panel?.jpg'), '001_chapter 1_ panel_.png');
  assert.equal(buildComicArchiveFilename(11, 'page_12.webp', 'png'), '012_page_12.png');
  assert.equal(sanitizeArchiveEntryName('..\\evil/path.png'), './evil/path.png');
});

test('createZipArchive produces valid local headers, central directory, and EOCD signatures', () => {
  const payloadA = new TextEncoder().encode('Page 1 translated');
  const payloadB = new TextEncoder().encode('Strona 2 — 漫画');
  const archive = createZipArchive([
    { name: '001_page.txt', data: payloadA, modifiedAt: new Date('2026-01-15T12:30:00Z') },
    { name: '002_żółć.txt', data: payloadB, modifiedAt: new Date('2026-01-15T12:30:00Z') },
  ]);

  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);

  // Local file header #1 starts at offset 0
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint16(6, true) & 0x0800, 0x0800); // UTF-8 flag
  assert.equal(view.getUint32(14, true), computeCrc32(payloadA));
  assert.equal(view.getUint32(18, true), payloadA.length);

  // EOCD record occupies final 22 bytes
  const eocdOffset = archive.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 8, true), 2);
  assert.equal(view.getUint16(eocdOffset + 10, true), 2);

  // Central directory starts at offset pointed by EOCD
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  assert.equal(view.getUint32(cdOffset, true), 0x02014b50);
});
