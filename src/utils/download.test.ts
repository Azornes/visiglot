import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadTextFile } from './download.ts';

test('downloadTextFile creates blob, triggers anchor click and cleans up resources', () => {
  let createdElementTag = '';
  let appended = false;
  let clicked = false;
  let removed = false;
  let revokedUrl = '';

  const mockAnchor: any = {
    href: '',
    download: '',
    click: () => {
      clicked = true;
    },
  };

  const origDocument = (globalThis as any).document;
  const origRevoke = URL.revokeObjectURL;

  try {
    (globalThis as any).document = {
      createElement: (tag: string) => {
        createdElementTag = tag;
        return mockAnchor;
      },
      body: {
        appendChild: (el: any) => {
          if (el === mockAnchor) appended = true;
        },
        removeChild: (el: any) => {
          if (el === mockAnchor) removed = true;
        },
      },
    };

    URL.revokeObjectURL = (url: string) => {
      revokedUrl = url;
    };

    downloadTextFile('Test content', 'test-file.txt', 'text/plain');

    assert.equal(createdElementTag, 'a');
    assert.equal(mockAnchor.download, 'test-file.txt');
    assert.ok(mockAnchor.href.startsWith('blob:'));
    assert.equal(appended, true);
    assert.equal(clicked, true);
    assert.equal(removed, true);
    assert.equal(revokedUrl, mockAnchor.href);
  } finally {
    (globalThis as any).document = origDocument;
    URL.revokeObjectURL = origRevoke;
  }
});
