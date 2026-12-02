import test from 'node:test';
import assert from 'node:assert/strict';
import {
  downloadTextFile,
  readSelectedTextFile,
  readTextUploadFile,
  takeSelectedInputFile,
} from './download.ts';

interface MockAnchor {
  href: string;
  download: string;
  click: () => void;
}

interface MockDocument {
  createElement: (tag: string) => MockAnchor;
  body: {
    appendChild: (el: MockAnchor) => void;
    removeChild: (el: MockAnchor) => void;
  };
}

const globalWithDoc = globalThis as unknown as { document?: Document | MockDocument };

test('downloadTextFile creates blob, triggers anchor click and cleans up resources', () => {
  let createdElementTag = '';
  let appended = false;
  let clicked = false;
  let removed = false;
  let revokedUrl = '';

  const mockAnchor: MockAnchor = {
    href: '',
    download: '',
    click: () => {
      clicked = true;
    },
  };

  const origDocument = globalWithDoc.document;
  const origRevoke = URL.revokeObjectURL;

  try {
    globalWithDoc.document = {
      createElement: (tag: string) => {
        createdElementTag = tag;
        return mockAnchor;
      },
      body: {
        appendChild: (el: MockAnchor) => {
          if (el === mockAnchor) appended = true;
        },
        removeChild: (el: MockAnchor) => {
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
    globalWithDoc.document = origDocument;
    URL.revokeObjectURL = origRevoke;
  }
});

test('takeSelectedInputFile returns first file and clears input value even when empty', () => {
  const emptyEvent = { target: { files: [], value: 'stale.json' } };
  assert.equal(takeSelectedInputFile(emptyEvent), null);
  assert.equal(emptyEvent.target.value, '');

  const fakeFile = { name: 'profile.json' } as File;
  const filledEvent = {
    target: { files: [fakeFile], value: 'C:\\fakepath\\profile.json' },
  };
  assert.equal(takeSelectedInputFile(filledEvent), fakeFile);
  assert.equal(filledEvent.target.value, '');
});

test('readTextUploadFile reads selected file content, forwards optional encoding, and resets input value', () => {
  const emptyEvent = { target: { files: [], value: 'keep.json' } };
  const emptyHandled = readTextUploadFile({
    event: emptyEvent,
    onLoaded: () => {
      throw new Error('Should not run on empty files');
    },
  });
  assert.equal(emptyHandled, false);
  assert.equal(emptyEvent.target.value, '');

  let loadedText = '';
  let loadedName = '';
  let usedEncoding: string | undefined;
  const event = {
    target: {
      files: [{ name: 'snapshot.json' } as File],
      value: 'C:\\fakepath\\snapshot.json',
    },
  };

  const handled = readTextUploadFile({
    event,
    encoding: 'utf-8',
    createReader: () => {
      const fake = {
        result: null as string | null,
        onload: null as (() => void) | null,
        readAsText(_file: File, encoding?: string) {
          usedEncoding = encoding;
          fake.result = '{"ok":true}';
          fake.onload?.();
        },
      };
      return fake;
    },
    onLoaded: (text, file) => {
      loadedText = text;
      loadedName = file.name;
    },
  });

  assert.equal(handled, true);
  assert.equal(event.target.value, '');
  assert.equal(usedEncoding, 'utf-8');
  assert.equal(loadedText, '{"ok":true}');
  assert.equal(loadedName, 'snapshot.json');
});

test('readSelectedTextFile resets input value and resolves file text asynchronously', async () => {
  const emptyEvent = { target: { files: [], value: 'empty.tmx' } };
  assert.equal(await readSelectedTextFile(emptyEvent), null);
  assert.equal(emptyEvent.target.value, '');

  const file = {
    name: 'memory.tmx',
    async text() {
      return '<tmx version="1.4" />';
    },
  };
  const event = {
    target: {
      files: [file],
      value: 'C:\\fakepath\\memory.tmx',
    },
  };

  const result = await readSelectedTextFile(event);
  assert.equal(event.target.value, '');
  assert.deepEqual(result, {
    file,
    text: '<tmx version="1.4" />',
  });
});
