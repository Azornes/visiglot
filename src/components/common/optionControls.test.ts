import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('RadioOptionGrid and SegmentedToggle render expected active markup and variants', async () => {
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const [{ RadioOptionGrid }, { SegmentedToggle }] = await Promise.all([
      vite.ssrLoadModule('/src/components/common/RadioOptionGrid.tsx'),
      vite.ssrLoadModule('/src/components/common/SegmentedToggle.tsx'),
    ]);

    const radioHtml = renderToStaticMarkup(
      React.createElement(RadioOptionGrid, {
        value: 'auto',
        options: [
          { value: 'auto', title: 'Automatic (Ctrl+C)', description: 'Translate immediately after copying' },
          { value: 'hotkey', title: 'Hotkey only', description: 'Waits for shortcut trigger' },
        ],
        onChange: () => {},
      })
    );

    assert.match(radioHtml, /grid grid-cols-2 gap-1\.5/);
    assert.match(radioHtml, /aria-pressed="true"/);
    assert.match(radioHtml, /aria-pressed="false"/);
    assert.match(radioHtml, /Automatic \(Ctrl\+C\)/);
    assert.match(radioHtml, /Hotkey only/);

    const smHtml = renderToStaticMarkup(
      React.createElement(SegmentedToggle, {
        value: 'cpu',
        className: 'shrink-0',
        options: [
          { value: 'cpu', label: 'CPU', title: 'Run on CPU' },
          { value: 'gpu', label: 'GPU', title: 'Run on GPU' },
        ],
        onChange: () => {},
      })
    );
    assert.match(smHtml, /text-\[10\.5px\] shrink-0/);
    assert.match(smHtml, /px-2 py-0\.5/);
    assert.match(smHtml, /title="Run on CPU"/);
    assert.match(smHtml, /aria-pressed="true"/);

    const xsHtml = renderToStaticMarkup(
      React.createElement(SegmentedToggle, {
        value: 100,
        size: 'xs',
        options: [
          { value: 50, label: '50ms' },
          { value: 100, label: '100ms' },
          { value: 250, label: '250ms' },
        ],
        onChange: () => {},
      })
    );
    assert.match(xsHtml, /text-\[10px\]/);
    assert.match(xsHtml, /px-1\.5 py-0\.5/);
    assert.match(xsHtml, /100ms/);
  } finally {
    await vite.close();
  }
});
