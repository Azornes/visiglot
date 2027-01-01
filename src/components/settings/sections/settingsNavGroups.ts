import {
  Activity,
  Bot,
  Camera,
  Cpu,
  HardDrive,
  Info,
  Keyboard,
  Languages,
  Mic,
  Settings,
  Subtitles,
  Sun,
  Volume2,
} from 'lucide-react';
import type { TFunction } from 'i18next';
import type { SettingsNavGroup } from '../../../shared-ui';
import type { SettingsTabId } from '../../../utils/tabHistory';

export interface BuildSettingsNavGroupsParams {
  t: TFunction;
  enabledOcrCount: number;
  dynamicTranslatorsCount: number;
  speechBadge: string | null;
  ttsBadge: string | null;
  llmProviderPreset?: string;
  nativePluginsCount: number;
}

const LLM_PRESET_BADGE_LABELS: Record<string, string> = {
  openai: 'OpenAI',
  groq: 'Groq',
  deepseek: 'DeepSeek',
  openrouter: 'OpenRouter',
  ollama: 'Ollama',
  lm_studio: 'LM Studio',
  custom: 'Custom',
};

function formatLlmPresetBadge(preset?: string): string {
  const key = (preset || '').trim().toLowerCase();
  if (!key) return 'AI';
  return LLM_PRESET_BADGE_LABELS[key] || preset!;
}

export function buildSettingsNavGroups({
  t,
  enabledOcrCount,
  dynamicTranslatorsCount,
  speechBadge,
  ttsBadge,
  llmProviderPreset,
  nativePluginsCount,
}: BuildSettingsNavGroupsParams): SettingsNavGroup<SettingsTabId>[] {
  return [
    {
      group: t('settings.groupApp', { defaultValue: 'Application' }),
      items: [
        {
          id: 'general' as const,
          label: t('nav.settingsTabs.general', { defaultValue: 'General' }),
          icon: Settings,
          badge: null,
          keywords: ['general', 'language', 'start', 'autostart', 'tray', 'backup', 'export', 'import'],
        },
        {
          id: 'appearance' as const,
          label: t('nav.settingsTabs.appearance', { defaultValue: 'Appearance' }),
          icon: Sun,
          badge: null,
          keywords: ['appearance', 'theme', 'color', 'accent', 'font', 'dark', 'light'],
        },
        {
          id: 'hotkeys' as const,
          label: t('nav.settingsTabs.hotkeys', { defaultValue: 'Keyboard shortcuts' }),
          icon: Keyboard,
          badge: 'Windows',
          keywords: ['hotkeys', 'shortcuts', 'keys', 'global', 'hook'],
        },
      ],
    },
    {
      group: t('settings.groupWorkflow', { defaultValue: 'Features & Workflow' }),
      items: [
        {
          id: 'ocr' as const,
          label: t('nav.settingsTabs.ocr', { defaultValue: 'OCR Recognition' }),
          icon: Camera,
          badge: enabledOcrCount > 0 ? enabledOcrCount : null,
          keywords: ['ocr', 'text', 'recognition', 'tesseract', 'baidu', 'google', 'capture2text', 'regex', 'test'],
        },
        {
          id: 'translation' as const,
          label: t('nav.settingsTabs.translation', { defaultValue: 'Translation' }),
          icon: Languages,
          badge: dynamicTranslatorsCount > 0 ? `+${dynamicTranslatorsCount}` : null,
          keywords: ['translate', 'translation', 'deepl', 'google', 'clipboard', 'language', 'presets', 'glossary'],
        },
        {
          id: 'speech' as const,
          label: t('nav.settingsTabs.speech', { defaultValue: 'Speech (STT)' }),
          icon: Mic,
          badge: speechBadge,
          keywords: ['speech', 'stt', 'transcription', 'microphone', 'whisper', 'groq', 'audio', 'edge'],
        },
        {
          id: 'tts' as const,
          label: t('nav.settingsTabs.tts', { defaultValue: 'Speech Synthesis (TTS)' }),
          icon: Volume2,
          badge:
            ttsBadge === 'System'
              ? t('settings.badgeSystem', { defaultValue: 'System' })
              : ttsBadge,
          keywords: ['tts', 'synthesis', 'voice', 'audio', 'sound', 'piper', 'pocket', 'web speech', 'openai'],
        },
        {
          id: 'subtitles' as const,
          label: t('nav.settingsTabs.subtitles', { defaultValue: 'Subtitles' }),
          icon: Subtitles,
          badge: null,
          keywords: ['subtitles', 'srt', 'ass', 'chunking', 'prompt', 'dual'],
        },
      ],
    },
    {
      group: t('settings.groupAiAndModels', { defaultValue: 'AI Models, Hardware & Plugins' }),
      items: [
        {
          id: 'llm' as const,
          label: t('nav.settingsTabs.llm', { defaultValue: 'LLM & AI Models' }),
          icon: Bot,
          badge: formatLlmPresetBadge(llmProviderPreset),
          keywords: ['llm', 'ai', 'openai', 'ollama', 'groq', 'vision', 'audio', 'tts', 'lm studio', 'prompt'],
        },
        {
          id: 'models' as const,
          label: t('nav.settingsTabs.models', { defaultValue: 'Model Center' }),
          icon: HardDrive,
          badge: null,
          keywords: ['models', 'model center', 'vram', 'cuda', 'ffmpeg', 'transcribe.cpp', 'audiocpp', 'drama3', 'whisper', 'qwen', 'cache'],
        },
        {
          id: 'plugins' as const,
          label: t('nav.settingsTabs.plugins', { defaultValue: 'Plugins & Extensions' }),
          icon: Cpu,
          badge: nativePluginsCount || null,
          keywords: ['plugins', 'dll', 'extensions', 'scripts', 'quickjs', 'marketplace'],
        },
      ],
    },
    {
      group: t('settings.groupSystem', { defaultValue: 'System' }),
      items: [
        {
          id: 'diagnostics' as const,
          label: t('nav.settingsTabs.diagnostics', { defaultValue: 'Diagnostics & Logs' }),
          icon: Activity,
          badge: null,
          keywords: ['logs', 'diagnostics', 'errors', 'reset'],
        },
        {
          id: 'about' as const,
          label: t('nav.settingsTabs.about', { defaultValue: 'About' }),
          icon: Info,
          badge: null,
          keywords: ['about', 'version', 'license', 'github', 'shared-ui', 'author'],
        },
      ],
    },
  ];
}
