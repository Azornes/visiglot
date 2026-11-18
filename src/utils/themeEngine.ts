import { invoke } from '@tauri-apps/api/core';
import { configureThemeEngine } from '../shared-ui/utils/themeEngine.ts';

configureThemeEngine({
  exportFilePrefix: 'visiglot',
  syncWindowTheme: (bgColor, textColor, isDark) =>
    invoke('set_window_theme_color', {
      bgColor,
      textColor: textColor ?? null,
      isDark: isDark ?? null,
    }),
});

export {
  configureThemeEngine,
  getPresetPalette,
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
  parseFontStyleAndWeight,
  applyThemeToDom,
  resolveCssColor,
  syncWindowThemeColor,
  exportThemeConfig,
  DEFAULT_ADVANCED_UI_SETTINGS,
  isAdvancedUiCustomized,
} from '../shared-ui/utils/themeEngine.ts';

export type {
  ThemeEngineConfig,
  ThemePresetId,
  ThemeColorPalette,
  ThemePreset,
} from '../shared-ui/utils/themeEngine.ts';
