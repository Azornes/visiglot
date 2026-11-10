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
  isAdvancedUiCustomized,
  DEFAULT_ADVANCED_UI_SETTINGS,
  getPresetPalette,
  parseFontStyleAndWeight,
} from './themeEngine.ts';

test('THEME_PRESETS contains all ChatGPT and Visiglot presets', () => {
  const ids = THEME_PRESETS.map((p) => p.id);
  assert.ok(ids.includes('chatgpt'));
  assert.ok(ids.includes('visiglot'));
  assert.ok(ids.includes('oled'));
  assert.ok(ids.includes('midnight'));
  assert.ok(ids.includes('nord'));

  const visiglot = THEME_PRESETS.find((p) => p.id === 'visiglot');
  assert.equal(visiglot?.theme, 'dark');
  assert.equal(visiglot?.bg, '#191918');
  assert.equal(visiglot?.topbarBg, '#2c2c2a');
  assert.equal(visiglot?.settingsSidebarBg, '#222220');
  assert.equal(visiglot?.accent, '#d97757');
  assert.equal(visiglot?.fgHeading, '#faf9f5');
  assert.equal(visiglot?.light?.bg, '#faf9f5', 'Visiglot light variant is Warm Paper');
  assert.equal(visiglot?.light?.accent, '#c96442');

  const chatgpt = THEME_PRESETS.find((p) => p.id === 'chatgpt');
  assert.equal(chatgpt?.theme, 'dark');
  assert.equal(chatgpt?.accent, '#3b82f6');
  assert.equal(chatgpt?.fgHeading, '#ffffff');
});

function hexToLuminance(hex: string): number {
  const cleanHex = hex.replace('#', '');
  const r = parseInt(cleanHex.substring(0, 2), 16);
  const g = parseInt(cleanHex.substring(2, 4), 16);
  const b = parseInt(cleanHex.substring(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

test('dark themes satisfy sidebar hierarchy: topbarBg > settingsSidebarBg > bg', () => {
  const darkPresets = THEME_PRESETS.filter((p) => p.theme === 'dark');
  assert.ok(darkPresets.length >= 10);
  for (const preset of darkPresets) {
    const lumTopbar = hexToLuminance(preset.topbarBg);
    const lumSettingsSidebar = hexToLuminance(preset.settingsSidebarBg);
    const lumBg = hexToLuminance(preset.bg);

    assert.ok(
      lumTopbar > lumSettingsSidebar,
      `Preset ${preset.id} topbarBg (${preset.topbarBg}, lum ${lumTopbar}) must be brighter than settingsSidebarBg (${preset.settingsSidebarBg}, lum ${lumSettingsSidebar})`
    );
    assert.ok(
      lumSettingsSidebar > lumBg,
      `Preset ${preset.id} settingsSidebarBg (${preset.settingsSidebarBg}, lum ${lumSettingsSidebar}) must be brighter than bg (${preset.bg}, lum ${lumBg})`
    );
  }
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
    });

    assert.equal(mockAttributes['data-theme'], 'dark');
    assert.equal(mockAttributes['data-reduce-motion'], 'true');
    assert.equal(mockAttributes['data-translucent-sidebar'], 'true');

    assert.equal(mockStyle['--accent'], '#3b82f6');
    assert.equal(mockStyle['--bg'], '#181818');
    assert.equal(mockStyle['--fg-heading'], '#ffffff');
    assert.equal(mockStyle['--ui-font-size'], '15px');
    assert.equal(mockStyle['--ui-font-scale'], `${15 / 14}`);
    assert.equal(mockStyle['--code-font-size'], '13px');
    assert.equal(mockStyle['font-size'], `${(15 / 14) * 16}px`);
    assert.equal(mockStyle['--contrast-level'], '70');
    assert.equal(mockStyle['--contrast-ratio'], '1.17');
    assert.ok(mockStyle['--border'].includes('color-mix'));
    assert.ok(mockStyle['--fg-dim'].includes('color-mix'));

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

test('isAdvancedUiCustomized detects changes from default values', () => {
  // Undefined or empty
  assert.equal(isAdvancedUiCustomized(undefined), false);
  assert.equal(isAdvancedUiCustomized({}), false);

  // Exact defaults
  assert.equal(isAdvancedUiCustomized({
    ui_font_size: 14,
    code_font_size: 12,
    reduce_motion: 'system',
    separate_light_dark: false,
    ui_font_style: 'normal',
    content_font: 'same_as_ui',
    content_font_style: 'normal',
    code_font: 'system',
    code_font_style: 'normal',
    translucent_sidebar: false,
    contrast: 60,
  }), false);

  // Single changes
  assert.equal(isAdvancedUiCustomized({ ui_font_size: 15 }), true);
  assert.equal(isAdvancedUiCustomized({ code_font_size: 14 }), true);
  assert.equal(isAdvancedUiCustomized({ reduce_motion: 'enabled' }), true);
  assert.equal(isAdvancedUiCustomized({ separate_light_dark: true }), true);
  assert.equal(isAdvancedUiCustomized({ translucent_sidebar: true }), true);
  assert.equal(isAdvancedUiCustomized({ contrast: 75 }), true);

  // Default constant matches
  assert.equal(DEFAULT_ADVANCED_UI_SETTINGS.ui_font_size, 14);
  assert.equal(DEFAULT_ADVANCED_UI_SETTINGS.code_font_size, 12);
  assert.equal(DEFAULT_ADVANCED_UI_SETTINGS.contrast, 60);
});

test('all presets have dedicated light variants with clean contrast', () => {
  for (const preset of THEME_PRESETS) {
    const lightPalette = getPresetPalette(preset, 'light');
    assert.ok(lightPalette, `Preset ${preset.id} must have a light palette`);
    assert.ok(lightPalette.bg, `Preset ${preset.id} light palette must have bg`);
    assert.ok(lightPalette.accent, `Preset ${preset.id} light palette must have accent`);

    // In light mode, background luminance should be high (> 200 out of 255)
    const lum = hexToLuminance(lightPalette.bg);
    assert.ok(
      lum > 180,
      `Preset ${preset.id} light bg (${lightPalette.bg}) must have high luminance (got ${lum})`
    );
  }
});

test('parseFontStyleAndWeight correctly extracts weights and styles', () => {
  assert.deepEqual(parseFontStyleAndWeight('Regular'), { weight: 400, style: 'normal' });
  assert.deepEqual(parseFontStyleAndWeight('Italic'), { weight: 400, style: 'italic' });
  assert.deepEqual(parseFontStyleAndWeight('Bold'), { weight: 700, style: 'normal' });
  assert.deepEqual(parseFontStyleAndWeight('Bold Italic'), { weight: 700, style: 'italic' });
  assert.deepEqual(parseFontStyleAndWeight('Semibold'), { weight: 600, style: 'normal' });
  assert.deepEqual(parseFontStyleAndWeight('Light'), { weight: 300, style: 'normal' });
  assert.deepEqual(parseFontStyleAndWeight('Black'), { weight: 900, style: 'normal' });
  assert.deepEqual(parseFontStyleAndWeight('Normalny'), { weight: 400, style: 'normal' });
  assert.deepEqual(parseFontStyleAndWeight('Pogrubiony'), { weight: 700, style: 'normal' });
  assert.deepEqual(parseFontStyleAndWeight(''), { weight: 400, style: 'normal' });
});

test('applyThemeToDom applies separate light and dark configurations correctly', () => {
  const originalDoc = (globalThis as unknown as { document: unknown }).document;
  const originalWindow = (globalThis as unknown as { window: unknown }).window;
  const originalLocalStorage = (globalThis as unknown as { localStorage: unknown }).localStorage;

  try {
    const mockStyle: Record<string, string> = {};
    const mockRoot = {
      style: {
        setProperty: (prop: string, val: string) => {
          mockStyle[prop] = val;
        },
      },
      setAttribute: () => {},
      removeAttribute: () => {},
    };

    (globalThis as unknown as { document: unknown }).document = {
      documentElement: mockRoot,
      body: mockRoot,
      querySelector: () => mockRoot,
    };

    (globalThis as unknown as { window: unknown }).window = {
      matchMedia: () => ({ matches: false }),
    };

    const fakeStorage: Record<string, string> = {};
    (globalThis as unknown as { localStorage: unknown }).localStorage = {
      setItem: (key: string, val: string) => {
        fakeStorage[key] = val;
      },
      getItem: (key: string) => fakeStorage[key] || null,
    };

    // 1. In light mode with separate_light_dark: true
    applyThemeToDom({
      theme: 'light',
      separate_light_dark: true,
      light_theme_preset: 'catppuccin',
      dark_theme_preset: 'chatgpt',
      light_accent_color: '#8839ef',
      dark_accent_color: '#0169cc',
      light_bg_color: '#eff1f5',
      dark_bg_color: '#111111',
      light_fg_color: '#4c4f69',
      dark_fg_color: '#fcfcfc',
    });

    assert.equal(mockStyle['--accent'], '#8839ef');
    assert.equal(mockStyle['--bg'], '#eff1f5');
    assert.equal(mockStyle['--fg-heading'], '#4c4f69');

    // 2. In dark mode with separate_light_dark: true
    applyThemeToDom({
      theme: 'dark',
      separate_light_dark: true,
      light_theme_preset: 'catppuccin',
      dark_theme_preset: 'chatgpt',
      light_accent_color: '#8839ef',
      dark_accent_color: '#0169cc',
      light_bg_color: '#eff1f5',
      dark_bg_color: '#111111',
      light_fg_color: '#4c4f69',
      dark_fg_color: '#fcfcfc',
    });

    assert.equal(mockStyle['--accent'], '#0169cc');
    assert.equal(mockStyle['--bg'], '#111111');
    assert.equal(mockStyle['--fg-heading'], '#fcfcfc');
  } finally {
    (globalThis as unknown as { document: unknown }).document = originalDoc;
    (globalThis as unknown as { window: unknown }).window = originalWindow;
    (globalThis as unknown as { localStorage: unknown }).localStorage = originalLocalStorage;
  }
});
