import type { UiSettings } from '../types';

export type ThemePresetId = 'visiglot' | 'chatgpt' | 'oled' | 'paper' | 'midnight' | 'nord';

export interface ThemePreset {
  id: ThemePresetId;
  name: string;
  theme: 'dark' | 'light';
  accent: string;
  accentHover: string;
  bg: string;
  topbarBg: string;
  settingsSidebarBg: string;
  panel: string;
  panelHover: string;
  controlBg: string;
  cardBg: string;
  border: string;
  borderStrong: string;
  fg: string;
  fgDim: string;
  fgHeading: string;
  fontFamily?: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'visiglot',
    name: 'Visiglot (Ciepły koral)',
    theme: 'dark',
    accent: '#d97757',
    accentHover: '#e28a6d',
    bg: '#191918',
    topbarBg: '#2c2c2a',
    settingsSidebarBg: '#222220',
    panel: '#30302e',
    panelHover: '#383836',
    controlBg: '#3a3935',
    cardBg: '#2c2c2a',
    border: '#3f3e3a',
    borderStrong: '#52504a',
    fg: '#e8e6dd',
    fgDim: '#a3a094',
    fgHeading: '#faf9f5',
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT (Dark Charcoal)',
    theme: 'dark',
    accent: '#3b82f6',
    accentHover: '#60a5fa',
    bg: '#212121',
    topbarBg: '#171717',
    settingsSidebarBg: '#171717',
    panel: '#2f2f2f',
    panelHover: '#383838',
    controlBg: '#2f2f2f',
    cardBg: '#262626',
    border: '#383838',
    borderStrong: '#4f4f4f',
    fg: '#ececec',
    fgDim: '#b4b4b4',
    fgHeading: '#ffffff',
  },
  {
    id: 'oled',
    name: 'OLED Pure Black',
    theme: 'dark',
    accent: '#3b82f6',
    accentHover: '#60a5fa',
    bg: '#000000',
    topbarBg: '#0e0e0e',
    settingsSidebarBg: '#090909',
    panel: '#141414',
    panelHover: '#1f1f1f',
    controlBg: '#181818',
    cardBg: '#0e0e0e',
    border: '#242424',
    borderStrong: '#383838',
    fg: '#e5e5e5',
    fgDim: '#888888',
    fgHeading: '#ffffff',
  },
  {
    id: 'paper',
    name: 'Papierowy Jasny',
    theme: 'light',
    accent: '#c96442',
    accentHover: '#d87553',
    bg: '#faf9f5',
    topbarBg: '#f6f4ed',
    settingsSidebarBg: '#eae7dd',
    panel: '#ffffff',
    panelHover: '#f3f1ea',
    controlBg: '#f0eee6',
    cardBg: '#ffffff',
    border: '#e0ddd2',
    borderStrong: '#c9c5b8',
    fg: '#3d3d3a',
    fgDim: '#75726a',
    fgHeading: '#1f1e1b',
  },
  {
    id: 'midnight',
    name: 'Nocny Granat',
    theme: 'dark',
    accent: '#60a5fa',
    accentHover: '#93c5fd',
    bg: '#0b1120',
    topbarBg: '#0f172a',
    settingsSidebarBg: '#0c1322',
    panel: '#1e293b',
    panelHover: '#334155',
    controlBg: '#1e293b',
    cardBg: '#151e2e',
    border: '#1e293b',
    borderStrong: '#334155',
    fg: '#e2e8f0',
    fgDim: '#94a3b8',
    fgHeading: '#f8fafc',
  },
  {
    id: 'nord',
    name: 'Nord Arktyczny',
    theme: 'dark',
    accent: '#88c0d0',
    accentHover: '#81a1c1',
    bg: '#242933',
    topbarBg: '#2e3440',
    settingsSidebarBg: '#292e39',
    panel: '#3b4252',
    panelHover: '#434c5e',
    controlBg: '#3b4252',
    cardBg: '#2e3440',
    border: '#3b4252',
    borderStrong: '#4c566a',
    fg: '#e5e9f0',
    fgDim: '#d8dee9',
    fgHeading: '#eceff4',
  },
];

export const ACCENT_PRESETS = [
  { label: 'Koralowy (Visiglot)', value: '#d97757' },
  { label: 'Błękitny (ChatGPT)', value: '#3b82f6' },
  { label: 'Szmaragdowy', value: '#10b981' },
  { label: 'Fioletowy', value: '#8b5cf6' },
  { label: 'Bursztynowy', value: '#f59e0b' },
  { label: 'Karminowy', value: '#ef4444' },
  { label: 'Różowy', value: '#ec4899' },
  { label: 'Cyjan', value: '#06b6d4' },
];

export const BG_PRESETS = [
  { label: '#191918 (Ciepły węgiel Visiglot)', value: '#191918' },
  { label: '#181818 (Ciemny grafit)', value: '#181818' },
  { label: '#212121 (Węgiel ChatGPT)', value: '#212121' },
  { label: '#111111 (Czysty węgiel)', value: '#111111' },
  { label: '#000000 (OLED Czerń)', value: '#000000' },
  { label: '#0b1120 (Nocny granat)', value: '#0b1120' },
  { label: '#242933 (Nord)', value: '#242933' },
  { label: '#faf9f5 (Papier jasny)', value: '#faf9f5' },
  { label: '#ffffff (Czysta biel)', value: '#ffffff' },
];

export const FG_PRESETS = [
  { label: '#FAF9F5 (Kość słoniowa Visiglot)', value: '#faf9f5' },
  { label: '#FFFFFF (Czysta biel)', value: '#ffffff' },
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
 * Applies all appearance settings directly to the DOM and CSS variables,
 * preserving distinct visual layers and contrasts across sidebar, cards, and page background.
 */
export function applyThemeToDom(ui: Partial<UiSettings> = {}) {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  const body = document.body;

  // Determine preset (defaults to Visiglot)
  const presetId = (ui.theme_preset as ThemePresetId) || 'visiglot';
  const preset = THEME_PRESETS.find((p) => p.id === presetId) || THEME_PRESETS[0];

  // 1. Theme mode (dark, light, or system)
  let effectiveTheme: 'dark' | 'light' = preset.theme;
  if (ui.theme === 'light') {
    effectiveTheme = 'light';
  } else if (ui.theme === 'dark') {
    effectiveTheme = 'dark';
  } else if (ui.theme === 'system') {
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    effectiveTheme = prefersDark ? 'dark' : 'light';
  }

  root.setAttribute('data-theme', effectiveTheme);
  body.setAttribute('data-theme', effectiveTheme);

  // 2. Accent color
  const accent = ui.accent_color || preset.accent;
  const accentHover = preset.accentHover || accent;
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-hover', accentHover);

  // 3. Foreground / Text colors
  const fg = ui.fg_color || preset.fgHeading;
  root.style.setProperty('--fg-heading', fg);
  root.style.setProperty('--fg', preset.fg);
  root.style.setProperty('--fg-dim', preset.fgDim);

  // 4. Background & Layer Depth (Sidebars, Cards, Panels)
  const bg = ui.bg_color || preset.bg;
  root.style.setProperty('--bg', bg);

  const isPresetBg = !ui.bg_color || ui.bg_color.toLowerCase() === preset.bg.toLowerCase();
  if (isPresetBg) {
    // Preserve the carefully tuned, distinct layered contrast of the preset
    root.style.setProperty('--topbar-bg', preset.topbarBg);
    root.style.setProperty('--settings-sidebar-bg', preset.settingsSidebarBg);
    root.style.setProperty('--bg-card', preset.cardBg);
    root.style.setProperty('--control-bg', preset.controlBg);
    root.style.setProperty('--panel', preset.panel);
    root.style.setProperty('--panel-hover', preset.panelHover);
    root.style.setProperty('--border', preset.border);
    root.style.setProperty('--border-strong', preset.borderStrong);
  } else {
    // For custom backgrounds, derive proportional elevated layers
    if (effectiveTheme === 'dark') {
      root.style.setProperty('--topbar-bg', `color-mix(in srgb, ${bg} 82%, white)`);
      root.style.setProperty('--settings-sidebar-bg', `color-mix(in srgb, ${bg} 92%, black)`);
      root.style.setProperty('--bg-card', `color-mix(in srgb, ${bg} 84%, white)`);
      root.style.setProperty('--control-bg', `color-mix(in srgb, ${bg} 74%, white)`);
      root.style.setProperty('--panel', `color-mix(in srgb, ${bg} 78%, white)`);
      root.style.setProperty('--panel-hover', `color-mix(in srgb, ${bg} 70%, white)`);
      root.style.setProperty('--border', `color-mix(in srgb, ${bg} 68%, white)`);
      root.style.setProperty('--border-strong', `color-mix(in srgb, ${bg} 58%, white)`);
    } else {
      root.style.setProperty('--topbar-bg', `color-mix(in srgb, ${bg} 94%, black)`);
      root.style.setProperty('--settings-sidebar-bg', `color-mix(in srgb, ${bg} 91%, black)`);
      root.style.setProperty('--bg-card', '#ffffff');
      root.style.setProperty('--control-bg', `color-mix(in srgb, ${bg} 88%, black)`);
      root.style.setProperty('--panel', '#ffffff');
      root.style.setProperty('--panel-hover', `color-mix(in srgb, ${bg} 92%, black)`);
      root.style.setProperty('--border', `color-mix(in srgb, ${bg} 82%, black)`);
      root.style.setProperty('--border-strong', `color-mix(in srgb, ${bg} 72%, black)`);
    }
  }

  // 5. UI Font & Sizes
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

  // 6. Motion (Reduce motion: system | enabled | disabled)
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

  // 7. Translucent sidebar (only active when explicitly enabled)
  if (ui.translucent_sidebar === true) {
    root.setAttribute('data-translucent-sidebar', 'true');
  } else {
    root.removeAttribute('data-translucent-sidebar');
  }

  // 8. Contrast (0 - 100, default: 60)
  const contrast = ui.contrast ?? 60;
  root.style.setProperty('--contrast-level', `${contrast}`);
  const contrastRatio = contrast / 60;
  root.style.setProperty('--contrast-ratio', `${contrastRatio.toFixed(2)}`);

  // 9. Pointer Cursors
  if (ui.use_pointer_cursors) {
    root.setAttribute('data-pointer-cursors', 'true');
    body.setAttribute('data-pointer-cursors', 'true');
  } else {
    root.removeAttribute('data-pointer-cursors');
    body.removeAttribute('data-pointer-cursors');
  }

  // 10. Diff markers
  const diffMarkers = ui.diff_markers || 'color';
  root.setAttribute('data-diff-markers', diffMarkers);

  // Sync to localStorage
  try {
    localStorage.setItem('ocr_theme', effectiveTheme);
    localStorage.setItem('ocr_theme_preset', presetId);
    if (accent) localStorage.setItem('ocr_accent', accent);
    if (bg) localStorage.setItem('ocr_bg', bg);
    if (fg) localStorage.setItem('ocr_fg', fg);
    if (ui.font_family) localStorage.setItem('ocr_font_family', ui.font_family);
    localStorage.setItem('ocr_ui_font_size', `${uiFontSize}`);
    localStorage.setItem('ocr_code_font_size', `${codeFontSize}`);
    localStorage.setItem('ocr_reduce_motion', motion);
    localStorage.setItem('ocr_translucent_sidebar', ui.translucent_sidebar === true ? 'true' : 'false');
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
    theme_preset: ui.theme_preset || 'visiglot',
    accent_color: ui.accent_color || '#d97757',
    bg_color: ui.bg_color || '#191918',
    fg_color: ui.fg_color || '#faf9f5',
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
    translucent_sidebar: ui.translucent_sidebar === true,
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
