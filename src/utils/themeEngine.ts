import type { UiSettings } from '../types';

export type ThemePresetId = 'chatgpt' | 'visiglot' | 'oled' | 'paper' | 'midnight' | 'nord';

export interface ThemePreset {
  id: ThemePresetId;
  name: string;
  theme: 'dark' | 'light';
  accent: string;
  bg: string;
  fg: string;
  fontFamily?: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  { id: 'chatgpt', name: 'ChatGPT', theme: 'dark', accent: '#3b82f6', bg: '#181818', fg: '#ffffff' },
  { id: 'visiglot', name: 'Visiglot', theme: 'dark', accent: '#d97757', bg: '#191918', fg: '#faf9f5' },
  { id: 'oled', name: 'OLED Pure Black', theme: 'dark', accent: '#3b82f6', bg: '#000000', fg: '#ffffff' },
  { id: 'paper', name: 'Papierowy Jasny', theme: 'light', accent: '#c96442', bg: '#faf9f5', fg: '#1f1e1b' },
  { id: 'midnight', name: 'Nocny Granat', theme: 'dark', accent: '#60a5fa', bg: '#0f172a', fg: '#f8fafc' },
  { id: 'nord', name: 'Nord Arktyczny', theme: 'dark', accent: '#88c0d0', bg: '#2e3440', fg: '#eceff4' },
];

export const ACCENT_PRESETS = [
  { label: 'Domyślny (Błękitny)', value: '#3b82f6' },
  { label: 'Koralowy (Visiglot)', value: '#d97757' },
  { label: 'Szmaragdowy', value: '#10b981' },
  { label: 'Fioletowy', value: '#8b5cf6' },
  { label: 'Bursztynowy', value: '#f59e0b' },
  { label: 'Karminowy', value: '#ef4444' },
  { label: 'Różowy', value: '#ec4899' },
  { label: 'Cyjan', value: '#06b6d4' },
];

export const BG_PRESETS = [
  { label: '#181818 (Ciemny grafit)', value: '#181818' },
  { label: '#191918 (Ciepły węgiel)', value: '#191918' },
  { label: '#111111 (Czysty węgiel)', value: '#111111' },
  { label: '#000000 (OLED Czerń)', value: '#000000' },
  { label: '#0f172a (Nocny granat)', value: '#0f172a' },
  { label: '#2e3440 (Nord)', value: '#2e3440' },
  { label: '#faf9f5 (Papier jasny)', value: '#faf9f5' },
  { label: '#ffffff (Czysta biel)', value: '#ffffff' },
];

export const FG_PRESETS = [
  { label: '#FFFFFF (Czysta biel)', value: '#ffffff' },
  { label: '#FAF9F5 (Kość słoniowa)', value: '#faf9f5' },
  { label: '#E2E8F0 (Chłodna biel)', value: '#e2e8f0' },
  { label: '#1F1E1B (Ciemny grafit)', value: '#1f1e1b' },
];

export const UI_FONTS = [
  { label: 'System', value: 'system' },
  { label: 'Inter', value: 'inter' },
  { label: 'Segoe UI', value: 'segoe' },
  { label: 'Roboto', value: 'roboto' },
  { label: 'Roboto Condensed', value: 'roboto_condensed' },
  { label: 'Poppins', value: 'poppins' },
  { label: 'Fira Sans', value: 'fira_sans' },
];

export const FONT_STYLES = [
  { label: 'Lekki', value: 'light', weight: 300 },
  { label: 'Normalny', value: 'normal', weight: 400 },
  { label: 'Średni', value: 'medium', weight: 500 },
  { label: 'Półgruby', value: 'semibold', weight: 600 },
  { label: 'Pogrubiony', value: 'bold', weight: 700 },
];

export const CONTENT_FONTS = [
  { label: 'Taka sama jak czcionka interfejsu', value: 'same_as_ui' },
  { label: 'System', value: 'system' },
  { label: 'Inter', value: 'inter' },
  { label: 'Roboto', value: 'roboto' },
  { label: 'Georgia', value: 'georgia' },
  { label: 'Merriweather', value: 'merriweather' },
];

export const CODE_FONTS = [
  { label: 'System', value: 'system' },
  { label: 'Cascadia Code', value: 'cascadia' },
  { label: 'Consolas', value: 'consolas' },
  { label: 'Fira Code', value: 'fira_code' },
  { label: 'JetBrains Mono', value: 'jetbrains_mono' },
];

export const FONT_FAMILY_MAP: Record<string, string> = {
  system: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  inter: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
  segoe: "'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif",
  roboto: "'Roboto', -apple-system, sans-serif",
  roboto_condensed: "'Roboto Condensed', -apple-system, sans-serif",
  poppins: "'Poppins', sans-serif",
  fira_sans: "'Fira Sans', sans-serif",
};

export const CONTENT_FONT_MAP: Record<string, string> = {
  same_as_ui: 'inherit',
  system: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  inter: "'Inter', sans-serif",
  roboto: "'Roboto', sans-serif",
  georgia: "Georgia, 'Times New Roman', serif",
  merriweather: "'Merriweather', Georgia, serif",
};

export const CODE_FONT_MAP: Record<string, string> = {
  system: "ui-monospace, 'Cascadia Code', 'Consolas', monospace",
  cascadia: "'Cascadia Code', Consolas, monospace",
  consolas: "'Consolas', 'Courier New', monospace",
  fira_code: "'Fira Code', Consolas, monospace",
  jetbrains_mono: "'JetBrains Mono', Consolas, monospace",
};

export const FONT_WEIGHT_MAP: Record<string, number> = {
  light: 300,
  normal: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
};

/**
 * Applies all ChatGPT-style visual appearance settings directly to the DOM and CSS variables,
 * ensuring instant live updates across the whole application.
 */
export function applyThemeToDom(ui: Partial<UiSettings> = {}) {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  const body = document.body;

  // 1. Theme mode (dark, light, or system)
  let effectiveTheme: 'dark' | 'light' = 'dark';
  if (ui.theme === 'light') {
    effectiveTheme = 'light';
  } else if (ui.theme === 'dark') {
    effectiveTheme = 'dark';
  } else {
    // system
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    effectiveTheme = prefersDark ? 'dark' : 'light';
  }

  root.setAttribute('data-theme', effectiveTheme);
  body.setAttribute('data-theme', effectiveTheme);

  // 2. Colors: Accent, Bg, Fg
  const defaultAccent = effectiveTheme === 'dark' ? '#3b82f6' : '#2563eb';
  const defaultBg = effectiveTheme === 'dark' ? '#181818' : '#faf9f5';
  const defaultFg = effectiveTheme === 'dark' ? '#ffffff' : '#1f1e1b';

  const accent = ui.accent_color || defaultAccent;
  const bg = ui.bg_color || defaultBg;
  const fg = ui.fg_color || defaultFg;

  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-hover', accent);
  root.style.setProperty('--bg', bg);
  root.style.setProperty('--fg-heading', fg);

  // Adjust card and sidebar backgrounds in line with custom background
  if (effectiveTheme === 'dark') {
    // For custom dark backgrounds, make sidebar/card slightly elevated
    root.style.setProperty('--settings-sidebar-bg', bg);
    root.style.setProperty('--topbar-bg', bg);
  } else {
    root.style.setProperty('--settings-sidebar-bg', bg);
    root.style.setProperty('--topbar-bg', bg);
  }

  // 3. UI Font & Sizes
  const uiFontSize = ui.ui_font_size ?? 14;
  const codeFontSize = ui.code_font_size ?? 12;

  root.style.setProperty('--ui-font-size', `${uiFontSize}px`);
  root.style.setProperty('--code-font-size', `${codeFontSize}px`);

  // UI Font family and style
  const uiFontKey = ui.font_family || 'system';
  const uiFontFamily = FONT_FAMILY_MAP[uiFontKey] || FONT_FAMILY_MAP.system;
  root.style.setProperty('--ui-font-family', uiFontFamily);

  const uiWeightKey = ui.ui_font_style || 'normal';
  const uiWeight = FONT_WEIGHT_MAP[uiWeightKey] || 400;
  root.style.setProperty('--ui-font-weight', `${uiWeight}`);

  // Content font family and style
  const contentFontKey = ui.content_font || 'same_as_ui';
  const contentFontFamily = CONTENT_FONT_MAP[contentFontKey] || 'inherit';
  root.style.setProperty('--content-font-family', contentFontFamily);

  const contentWeightKey = ui.content_font_style || 'normal';
  const contentWeight = FONT_WEIGHT_MAP[contentWeightKey] || 400;
  root.style.setProperty('--content-font-weight', `${contentWeight}`);

  // Code font family and style
  const codeFontKey = ui.code_font || 'system';
  const codeFontFamily = CODE_FONT_MAP[codeFontKey] || CODE_FONT_MAP.system;
  root.style.setProperty('--code-font-family', codeFontFamily);

  const codeWeightKey = ui.code_font_style || 'normal';
  const codeWeight = FONT_WEIGHT_MAP[codeWeightKey] || 400;
  root.style.setProperty('--code-font-weight', `${codeWeight}`);

  // 4. Motion (Reduce motion: system | enabled | disabled)
  const motion = ui.reduce_motion || 'system';
  let shouldReduceMotion = false;
  if (motion === 'enabled') {
    shouldReduceMotion = true;
  } else if (motion === 'system') {
    shouldReduceMotion = Boolean(
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }
  if (shouldReduceMotion) {
    root.setAttribute('data-reduce-motion', 'true');
  } else {
    root.removeAttribute('data-reduce-motion');
  }

  // 5. Translucent sidebar
  if (ui.translucent_sidebar !== false) {
    root.setAttribute('data-translucent-sidebar', 'true');
  } else {
    root.removeAttribute('data-translucent-sidebar');
  }

  // 6. Contrast (0 - 100, default: 60)
  const contrast = ui.contrast ?? 60;
  root.style.setProperty('--contrast-level', `${contrast}`);
  const contrastRatio = contrast / 60;
  root.style.setProperty('--contrast-ratio', `${contrastRatio.toFixed(2)}`);

  // 7. Pointer Cursors
  if (ui.use_pointer_cursors) {
    root.setAttribute('data-pointer-cursors', 'true');
    body.setAttribute('data-pointer-cursors', 'true');
  } else {
    root.removeAttribute('data-pointer-cursors');
    body.removeAttribute('data-pointer-cursors');
  }

  // 8. Diff markers
  const diffMarkers = ui.diff_markers || 'color';
  root.setAttribute('data-diff-markers', diffMarkers);

  // Sync essential attributes to localStorage for instant hydration on page refresh
  try {
    localStorage.setItem('ocr_theme', ui.theme || 'dark');
    if (ui.theme_preset) localStorage.setItem('ocr_theme_preset', ui.theme_preset);
    if (accent) localStorage.setItem('ocr_accent', accent);
    if (bg) localStorage.setItem('ocr_bg', bg);
    if (fg) localStorage.setItem('ocr_fg', fg);
    if (ui.font_family) localStorage.setItem('ocr_font_family', ui.font_family);
    localStorage.setItem('ocr_ui_font_size', `${uiFontSize}`);
    localStorage.setItem('ocr_code_font_size', `${codeFontSize}`);
    localStorage.setItem('ocr_reduce_motion', motion);
    localStorage.setItem('ocr_translucent_sidebar', ui.translucent_sidebar !== false ? 'true' : 'false');
    localStorage.setItem('ocr_contrast', `${contrast}`);
    localStorage.setItem('ocr_use_pointer_cursors', ui.use_pointer_cursors ? 'true' : 'false');
    localStorage.setItem('ocr_diff_markers', diffMarkers);
  } catch {}
}

/**
 * Export theme configuration as a downloadable JSON file
 */
export function exportThemeConfig(ui: Partial<UiSettings>) {
  const exportData = {
    theme: ui.theme || 'dark',
    theme_preset: ui.theme_preset || 'chatgpt',
    accent_color: ui.accent_color || '#3b82f6',
    bg_color: ui.bg_color || '#181818',
    fg_color: ui.fg_color || '#ffffff',
    font_family: ui.font_family || 'system',
    ui_font_size: ui.ui_font_size ?? 14,
    code_font_size: ui.code_font_size ?? 12,
    reduce_motion: ui.reduce_motion || 'system',
    separate_light_dark: ui.separate_light_dark ?? false,
    ui_font_style: ui.ui_font_style || 'normal',
    content_font: ui.content_font || 'same_as_ui',
    content_font_style: ui.content_font_style || 'normal',
    code_font: ui.code_font || 'system',
    code_font_style: ui.code_font_style || 'normal',
    translucent_sidebar: ui.translucent_sidebar !== false,
    contrast: ui.contrast ?? 60,
    diff_markers: ui.diff_markers || 'color',
    use_pointer_cursors: ui.use_pointer_cursors ?? false,
  };

  const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `visiglot-theme-${ui.theme_preset || 'custom'}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
