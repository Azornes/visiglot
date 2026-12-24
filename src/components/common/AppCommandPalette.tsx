import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookHeadphones,
  Bot,
  Camera,
  Cpu,
  Globe,
  History as HistoryIcon,
  Info,
  Keyboard,
  Languages,
  Mic,
  Moon,
  ScrollText,
  Settings as SettingsIcon,
  Sparkles,
  Subtitles,
  Sun,
  Volume2,
} from 'lucide-react';
import { QuickJumpModal, type QuickJumpItem } from '../../shared-ui';
import {
  changeLanguage,
  normalizeLocale,
  SUPPORTED_LOCALES,
  useTranslation,
} from '../../i18n';
import type { AppTab, SettingsTabId } from '../../utils/tabHistory';
import { loadLanguagePresets, type LanguagePreset } from '../../utils/languages';
import { filterAndRankCommands, type CommandPaletteEntry } from '../../utils/commandPalette';

interface ResolvedCommand extends CommandPaletteEntry {
  icon: React.ReactNode;
  run: () => void;
}

export interface AppCommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  theme: 'light' | 'dark';
  onSelectTab: (tab: AppTab) => void;
  onNavigateSettings: (next: { settingsTab: SettingsTabId }) => void;
  onToggleTheme: () => void;
  onOpenLogs: () => void;
  onApplyLanguagePreset: (preset: LanguagePreset) => void;
}

export const AppCommandPalette: React.FC<AppCommandPaletteProps> = ({
  isOpen,
  onClose,
  theme,
  onSelectTab,
  onNavigateSettings,
  onToggleTheme,
  onOpenLogs,
  onApplyLanguagePreset,
}) => {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState('');

  const handleClose = () => {
    setQuery('');
    onClose();
  };

  const presets = useMemo(() => (isOpen ? loadLanguagePresets() : []), [isOpen]);

  const commands = useMemo<ResolvedCommand[]>(() => {
    if (!isOpen) return [];

    const navBadge = t('commandPalette.categories.navigation', { defaultValue: 'View' });
    const settingsBadge = t('commandPalette.categories.settings', { defaultValue: 'Settings' });
    const actionBadge = t('commandPalette.categories.action', { defaultValue: 'Action' });
    const presetBadge = t('commandPalette.categories.preset', { defaultValue: 'Preset' });

    const localeList = Object.values(SUPPORTED_LOCALES);
    const currentLocale = normalizeLocale(i18n.language);
    const currentLocaleIdx = localeList.findIndex((l) => l.code === currentLocale);
    const nextLocale = localeList[(currentLocaleIdx + 1) % localeList.length];

    const baseCommands: ResolvedCommand[] = [
      // Main views
      {
        id: 'nav-ocr',
        title: t('nav.ocr', { defaultValue: 'OCR & Translation' }),
        subtitle: t('commandPalette.items.ocrDesc', {
          defaultValue: 'Capture screen regions and translate HUD or manga text',
        }),
        badge: navBadge,
        icon: <Camera size={14} />,
        keywords: ['ocr', 'screen', 'capture', 'translate', 'translator', 'hud'],
        priority: 20,
        run: () => onSelectTab('ocr'),
      },
      {
        id: 'nav-subtitles',
        title: t('nav.subtitles', { defaultValue: 'Subtitles' }),
        subtitle: t('commandPalette.items.subtitlesDesc', {
          defaultValue: 'Translate SRT and ASS subtitle files in chunks',
        }),
        badge: navBadge,
        icon: <Subtitles size={14} />,
        keywords: ['subtitles', 'srt', 'ass', 'video', 'napisy'],
        priority: 19,
        run: () => onSelectTab('subtitles'),
      },
      {
        id: 'nav-audiobooks',
        title: t('nav.audiobooks', { defaultValue: 'Audiobooks' }),
        subtitle: t('commandPalette.items.audiobooksDesc', {
          defaultValue: 'Import EPUB, DOCX, TXT, or Markdown and export M4B/MP3 audiobooks',
        }),
        badge: navBadge,
        icon: <BookHeadphones size={14} />,
        keywords: ['audiobooks', 'epub', 'docx', 'm4b', 'book', 'tts', 'audiobooki'],
        priority: 19,
        run: () => onSelectTab('audiobooks'),
      },
      {
        id: 'nav-chat',
        title: t('nav.chat', { defaultValue: 'AI Assistant' }),
        subtitle: t('commandPalette.items.chatDesc', {
          defaultValue: 'Ask AI about context, idioms, and game lore',
        }),
        badge: navBadge,
        icon: <Bot size={14} />,
        keywords: ['chat', 'ai', 'assistant', 'llm', 'grok', 'chatgpt'],
        priority: 18,
        run: () => onSelectTab('chat'),
      },
      {
        id: 'nav-benchmarks',
        title: t('nav.benchmarks', { defaultValue: 'Benchmarks' }),
        subtitle: t('commandPalette.items.benchmarksDesc', {
          defaultValue: 'Test OCR & translator latency, accuracy, and A/B arena',
        }),
        badge: navBadge,
        icon: <BarChart3 size={14} />,
        keywords: ['benchmarks', 'speed', 'latency', 'ranking', 'arena', 'trends'],
        priority: 17,
        run: () => onSelectTab('benchmarks'),
      },
      {
        id: 'nav-history',
        title: t('nav.history', { defaultValue: 'History' }),
        subtitle: t('commandPalette.items.historyDesc', {
          defaultValue: 'Search, pin, tag, and export previous translations',
        }),
        badge: navBadge,
        icon: <HistoryIcon size={14} />,
        keywords: ['history', 'archive', 'favorites', 'export', 'anki', 'csv'],
        priority: 16,
        run: () => onSelectTab('history'),
      },
      {
        id: 'nav-settings',
        title: t('nav.settings', { defaultValue: 'Settings' }),
        subtitle: t('commandPalette.items.settingsDesc', {
          defaultValue: 'Configure engines, hotkeys, themes, and plugins',
        }),
        badge: navBadge,
        icon: <SettingsIcon size={14} />,
        keywords: ['settings', 'preferences', 'config', 'options'],
        priority: 15,
        run: () => onSelectTab('settings'),
      },

      // Direct Settings sections
      {
        id: 'settings-general',
        title: `${t('nav.settings')} › ${t('nav.settingsTabs.general')}`,
        subtitle: t('commandPalette.items.settingsGeneralDesc', {
          defaultValue: 'UI language, startup behavior, and profile backup/restore',
        }),
        badge: settingsBadge,
        icon: <SettingsIcon size={14} />,
        keywords: ['general', 'language', 'backup', 'export', 'import', 'profile'],
        priority: 12,
        run: () => onNavigateSettings({ settingsTab: 'general' }),
      },
      {
        id: 'settings-appearance',
        title: `${t('nav.settings')} › ${t('nav.settingsTabs.appearance')}`,
        subtitle: t('commandPalette.items.settingsAppearanceDesc', {
          defaultValue: 'Color themes, accent presets, and UI/content typography',
        }),
        badge: settingsBadge,
        icon: <Sun size={14} />,
        keywords: ['appearance', 'theme', 'colors', 'fonts', 'coral', 'dark', 'light'],
        priority: 12,
        run: () => onNavigateSettings({ settingsTab: 'appearance' }),
      },
      {
        id: 'settings-translation',
        title: `${t('nav.settings')} › ${t('nav.settingsTabs.translation')}`,
        subtitle: t('commandPalette.items.settingsTranslationDesc', {
          defaultValue: 'Translation engines, API keys, and custom RPG Glossary',
        }),
        badge: settingsBadge,
        icon: <Languages size={14} />,
        keywords: ['translation', 'glossary', 'dictionary', 'deepl', 'google', 'terms'],
        priority: 13,
        run: () => onNavigateSettings({ settingsTab: 'translation' }),
      },
      {
        id: 'settings-ocr',
        title: `${t('nav.settings')} › ${t('nav.settingsTabs.ocr')}`,
        subtitle: t('commandPalette.items.settingsOcrDesc', {
          defaultValue: 'OCR engines, PaddleOCR, WinRT, cleaning rules, and overlay',
        }),
        badge: settingsBadge,
        icon: <Camera size={14} />,
        keywords: ['ocr', 'paddle', 'winrt', 'rapidocr', 'tesseract', 'overlay', 'inpaint'],
        priority: 11,
        run: () => onNavigateSettings({ settingsTab: 'ocr' }),
      },
      {
        id: 'settings-llm',
        title: `${t('nav.settings')} › ${t('nav.settingsTabs.llm')}`,
        subtitle: t('commandPalette.items.settingsLlmDesc', {
          defaultValue: 'OpenAI, Gemini, Claude, Ollama, and custom LLM providers',
        }),
        badge: settingsBadge,
        icon: <Bot size={14} />,
        keywords: ['llm', 'ai', 'openai', 'gemini', 'claude', 'ollama', 'api'],
        priority: 11,
        run: () => onNavigateSettings({ settingsTab: 'llm' }),
      },
      {
        id: 'settings-subtitles',
        title: `${t('nav.settings')} › ${t('nav.settingsTabs.subtitles')}`,
        subtitle: t('commandPalette.items.settingsSubtitlesDesc', {
          defaultValue: 'Batch chunk size, ASS tag preservation, and FFmpeg path',
        }),
        badge: settingsBadge,
        icon: <Subtitles size={14} />,
        keywords: ['subtitles', 'srt', 'ass', 'chunk', 'ffmpeg'],
        priority: 10,
        run: () => onNavigateSettings({ settingsTab: 'subtitles' }),
      },
      {
        id: 'settings-speech',
        title: `${t('nav.settings')} › ${t('nav.settingsTabs.speech')}`,
        subtitle: t('commandPalette.items.settingsSpeechDesc', {
          defaultValue: 'Voice dictation, microphone device, and Whisper STT models',
        }),
        badge: settingsBadge,
        icon: <Mic size={14} />,
        keywords: ['speech', 'stt', 'whisper', 'microphone', 'dictation'],
        priority: 10,
        run: () => onNavigateSettings({ settingsTab: 'speech' }),
      },
      {
        id: 'settings-tts',
        title: `${t('nav.settings')} › ${t('nav.settingsTabs.tts')}`,
        subtitle: t('commandPalette.items.settingsTtsDesc', {
          defaultValue: 'Edge Neural TTS, Piper offline voices, and auto-read',
        }),
        badge: settingsBadge,
        icon: <Volume2 size={14} />,
        keywords: ['tts', 'voice', 'audio', 'edge', 'piper', 'read'],
        priority: 10,
        run: () => onNavigateSettings({ settingsTab: 'tts' }),
      },
      {
        id: 'settings-hotkeys',
        title: `${t('nav.settings')} › ${t('nav.settingsTabs.hotkeys')}`,
        subtitle: t('commandPalette.items.settingsHotkeysDesc', {
          defaultValue: 'Global capture, overlay, and dictation keyboard shortcuts',
        }),
        badge: settingsBadge,
        icon: <Keyboard size={14} />,
        keywords: ['hotkeys', 'shortcuts', 'keybinds', 'keyboard'],
        priority: 10,
        run: () => onNavigateSettings({ settingsTab: 'hotkeys' }),
      },
      {
        id: 'settings-plugins',
        title: `${t('nav.settings')} › ${t('nav.settingsTabs.plugins')}`,
        subtitle: t('commandPalette.items.settingsPluginsDesc', {
          defaultValue: 'Installed extensions, community marketplace, and custom plugins',
        }),
        badge: settingsBadge,
        icon: <Cpu size={14} />,
        keywords: ['plugins', 'marketplace', 'extensions', 'addons'],
        priority: 10,
        run: () => onNavigateSettings({ settingsTab: 'plugins' }),
      },
      {
        id: 'settings-diagnostics',
        title: `${t('nav.settings')} › ${t('nav.settingsTabs.diagnostics')}`,
        subtitle: t('commandPalette.items.settingsDiagnosticsDesc', {
          defaultValue: 'System info, GPU status, and diagnostic report export',
        }),
        badge: settingsBadge,
        icon: <Activity size={14} />,
        keywords: ['diagnostics', 'system', 'gpu', 'debug', 'logs'],
        priority: 9,
        run: () => onNavigateSettings({ settingsTab: 'diagnostics' }),
      },
      {
        id: 'settings-about',
        title: `${t('nav.settings')} › ${t('nav.settingsTabs.about')}`,
        subtitle: t('commandPalette.items.settingsAboutDesc', {
          defaultValue: 'Application version, license, shared-ui info, and project links',
        }),
        badge: settingsBadge,
        icon: <Info size={14} />,
        keywords: ['about', 'version', 'license', 'github', 'shared-ui', 'o programie'],
        priority: 8,
        run: () => onNavigateSettings({ settingsTab: 'about' }),
      },

      // Quick Actions
      {
        id: 'action-toggle-theme',
        title: t('commandPalette.items.toggleThemeTitle', {
          defaultValue: 'Toggle Light / Dark Theme',
        }),
        subtitle:
          theme === 'dark'
            ? t('commandPalette.items.switchToLight', { defaultValue: 'Switch interface to Light mode' })
            : t('commandPalette.items.switchToDark', { defaultValue: 'Switch interface to Dark mode' }),
        badge: actionBadge,
        icon: theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />,
        keywords: ['theme', 'dark', 'light', 'contrast', 'mode'],
        priority: 14,
        run: onToggleTheme,
      },
      {
        id: 'action-cycle-language',
        title: t('commandPalette.items.cycleLanguageTitle', {
          next: nextLocale.nativeName,
          defaultValue: 'Switch UI Language → {{next}}',
        }),
        subtitle: t('commandPalette.items.cycleLanguageDesc', {
          defaultValue: 'Cycle interface language (EN / PL / DE / AR)',
        }),
        badge: actionBadge,
        icon: <Globe size={14} />,
        keywords: ['language', 'locale', 'english', 'polish', 'deutsch', 'arabic', 'rtl'],
        priority: 13,
        run: () => {
          void changeLanguage(nextLocale.code);
        },
      },
      {
        id: 'action-open-logs',
        title: t('commandPalette.items.openLogsTitle', {
          defaultValue: 'Open Event Logs (Ctrl+Shift+L)',
        }),
        subtitle: t('commandPalette.items.openLogsDesc', {
          defaultValue: 'Inspect frontend and Rust backend diagnostic events',
        }),
        badge: actionBadge,
        icon: <ScrollText size={14} />,
        keywords: ['logs', 'console', 'errors', 'backend', 'diagnostics'],
        priority: 11,
        run: onOpenLogs,
      },
    ];

    const presetCommands: ResolvedCommand[] = presets.map((preset) => ({
      id: `preset-${preset.id}`,
      title: t('commandPalette.items.applyPresetTitle', {
        label: preset.label,
        defaultValue: 'Activate Preset: {{label}}',
      }),
      subtitle: `${preset.from.toUpperCase()} → ${preset.to.toUpperCase()}`,
      badge: presetBadge,
      icon: <Sparkles size={14} />,
      keywords: ['preset', 'pair', 'language', preset.from, preset.to, preset.label],
      priority: 8,
      run: () => onApplyLanguagePreset(preset),
    }));

    return [...baseCommands, ...presetCommands];
  }, [
    i18n.language,
    isOpen,
    onApplyLanguagePreset,
    onNavigateSettings,
    onOpenLogs,
    onSelectTab,
    onToggleTheme,
    presets,
    t,
    theme,
  ]);

  const rankedCommands = useMemo(
    () => filterAndRankCommands(commands, query),
    [commands, query]
  );

  const quickJumpItems = useMemo<QuickJumpItem[]>(
    () =>
      rankedCommands.map((cmd) => ({
        id: cmd.id,
        title: cmd.title,
        subtitle: cmd.subtitle,
        badge: cmd.badge,
        icon: cmd.icon,
      })),
    [rankedCommands]
  );

  const handleSelect = (item: QuickJumpItem) => {
    const target = rankedCommands.find((cmd) => cmd.id === item.id);
    if (target) {
      target.run();
    }
  };

  return (
    <QuickJumpModal
      isOpen={isOpen}
      onClose={handleClose}
      items={quickJumpItems}
      onSelect={handleSelect}
      query={query}
      onQueryChange={setQuery}
      modalTestId="command-palette-modal"
      inputTestId="command-palette-input"
      itemTestIdPrefix="command-palette-item"
      ariaLabel={t('commandPalette.ariaLabel', { defaultValue: 'Global Command Palette' })}
      placeholder={t('commandPalette.placeholder', {
        defaultValue: 'Jump to view, settings section, preset, or action...',
      })}
      emptyText={t('commandPalette.empty', {
        defaultValue: 'No matching commands found.',
      })}
      hintText={t('commandPalette.hint', {
        defaultValue: '↑↓ Navigate · Enter Run · Esc Close',
      })}
      shortcutLabel="Ctrl+Shift+P"
    />
  );
};
