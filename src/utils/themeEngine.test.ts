import test from 'node:test';
import assert from 'node:assert/strict';
import {
  THEME_PRESETS,
  ACCENT_PRESETS,
  BG_PRESETS,
  FG_PRESETS,
  UI_FONTS,
  FONT_STYLES,
  CONTENT_FONTS,
  CODE_FONTS,
  FONT_FAMILY_MAP,
  CONTENT_FONT_MAP,
  CODE_FONT_MAP,
  FONT_WEIGHT_MAP,
  applyThemeToDom,
} from './themeEngine.ts';

test('THEME_PRESETS contains all ChatGPT and Visiglot presets', () => {
  const ids = THEME_PRESETS.map((p) => p.id);
  assert.ok(ids.includes('chatgpt'));
  assert.ok(ids.includes('visiglot'));
  assert.ok(ids.includes('oled'));
  assert.ok(ids.includes('paper'));
  assert.ok(ids.includes('midnight'));
  assert.ok(ids.includes('nord'));

  const visiglot = THEME_PRESETS.find((p) => p.id === 'visiglot');
  assert.equal(visiglot?.theme, 'dark');
  assert.equal(visiglot?.bg, '#191918');
  assert.equal(visiglot?.topbarBg, '#2c2c2a');
  assert.equal(visiglot?.settingsSidebarBg, '#222220');
  assert.equal(visiglot?.accent, '#d97757');
  assert.equal(visiglot?.fgHeading, '#faf9f5');

  const chatgpt = THEME_PRESETS.find((p) => p.id === 'chatgpt');
  assert.equal(chatgpt?.theme, 'dark');
  assert.equal(chatgpt?.accent, '#3b82f6');
  assert.equal(chatgpt?.fgHeading, '#ffffff');
});

test('ACCENT_PRESETS and color presets are properly structured', () => {
  assert.ok(ACCENT_PRESETS.length >= 6);
  assert.ok(BG_PRESETS.length >= 6);
  assert.ok(FG_PRESETS.length >= 3);
  assert.ok(UI_FONTS.length >= 5);
  assert.ok(FONT_STYLES.length >= 4);
  assert.ok(CONTENT_FONTS.length >= 4);
  assert.ok(CODE_FONTS.length >= 4);
});

test('Font family and font weight mappings exist', () => {
  assert.ok(FONT_FAMILY_MAP.system);
  assert.ok(FONT_FAMILY_MAP.inter);
  assert.ok(CONTENT_FONT_MAP.same_as_ui);
  assert.ok(CODE_FONT_MAP.system);
  assert.equal(FONT_WEIGHT_MAP.normal, 400);
  assert.equal(FONT_WEIGHT_MAP.bold, 700);
});

test('applyThemeToDom safely executes in mock DOM environment', () => {
  const mockStyle: Record<string, string> = {};
  const mockAttributes: Record<string, string> = {};

  const fakeElement = {
    style: {
      setProperty: (k: string, v: string) => {
        mockStyle[k] = v;
      },
      getPropertyValue: (k: string) => mockStyle[k] || '',
    },
    setAttribute: (k: string, v: string) => {
      mockAttributes[k] = v;
    },
    removeAttribute: (k: string) => {
      delete mockAttributes[k];
    },
  };

  const fakeStorage: Record<string, string> = {};

  const originalDoc = (globalThis as unknown as { document?: unknown }).document;
  const originalWindow = (globalThis as unknown as { window?: unknown }).window;
  const originalLocalStorage = (globalThis as unknown as { localStorage?: unknown }).localStorage;

  try {
    (globalThis as unknown as { document: unknown }).document = {
      documentElement: fakeElement,
      body: fakeElement,
    };
    (globalThis as unknown as { window: unknown }).window = {
      matchMedia: () => ({ matches: false }),
    };
    (globalThis as unknown as { localStorage: unknown }).localStorage = {
      setItem: (k: string, v: string) => {
        fakeStorage[k] = v;
      },
      getItem: (k: string) => fakeStorage[k] || null,
    };

    applyThemeToDom({
      theme: 'dark',
      theme_preset: 'chatgpt',
      accent_color: '#3b82f6',
      bg_color: '#181818',
      fg_color: '#ffffff',
      ui_font_size: 15,
      code_font_size: 13,
      reduce_motion: 'enabled',
      translucent_sidebar: true,
      contrast: 70,
      diff_markers: 'signs',
      use_pointer_cursors: true,
    });

    assert.equal(mockAttributes['data-theme'], 'dark');
    assert.equal(mockAttributes['data-reduce-motion'], 'true');
    assert.equal(mockAttributes['data-translucent-sidebar'], 'true');
    assert.equal(mockAttributes['data-pointer-cursors'], 'true');
    assert.equal(mockAttributes['data-diff-markers'], 'signs');

    assert.equal(mockStyle['--accent'], '#3b82f6');
    assert.equal(mockStyle['--bg'], '#181818');
    assert.equal(mockStyle['--fg-heading'], '#ffffff');
    assert.equal(mockStyle['--ui-font-size'], '15px');
    assert.equal(mockStyle['--code-font-size'], '13px');
    assert.equal(mockStyle['--contrast-level'], '70');

    assert.equal(fakeStorage['ocr_theme'], 'dark');
    assert.equal(fakeStorage['ocr_theme_preset'], 'chatgpt');
    assert.equal(fakeStorage['ocr_accent'], '#3b82f6');
    assert.equal(fakeStorage['ocr_bg'], '#181818');
    assert.equal(fakeStorage['ocr_ui_font_size'], '15');
    assert.equal(fakeStorage['ocr_code_font_size'], '13');
  } finally {
    (globalThis as unknown as { document: unknown }).document = originalDoc;
    (globalThis as unknown as { window: unknown }).window = originalWindow;
    (globalThis as unknown as { localStorage: unknown }).localStorage = originalLocalStorage;
  }
});
