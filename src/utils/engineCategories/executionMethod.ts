import type { DynamicExtensionInfo } from '../../types/index.ts';
import type { SearchableSelectGroup } from '../../components/common/SearchableSelect.tsx';
import { getRegisteredDynamicTranslator, getRegisteredDynamicOcr } from '../translatorDetails.ts';
import { stripPluginPrefixes } from '../pluginSchemas.ts';
import { engineT as t } from './shared.ts';

// ---------------------------------------------------------------------------
// Plugin Execution Method (Lokalny, Klucz API, Web Scraper, AI / LLM)
// ---------------------------------------------------------------------------

export type PluginExecutionMethod = 'local' | 'api' | 'scraper' | 'llm';

export interface PluginBadge {
  text: string;
  type: 'local' | 'api' | 'scraper' | 'llm' | 'neural' | 'dll' | 'dynamic' | 'default';
  tooltip?: string;
  badgeClass?: string;
}

export interface PluginMethodMeta {
  type: PluginExecutionMethod;
  label: string;
  tooltip: string;
  badgeClass: string;
  isLocal: boolean;
  isAi: boolean;
  isCloudApi: boolean;
  isScraper: boolean;
  aiType?: 'vlm' | 'llm' | 'neural';
  badges: PluginBadge[];
}

export function getPluginExecutionMethod(
  id: string,
  category: 'ocr' | 'translator' | 'speech' | 'tts' | 'tools',
  _type?: 'native' | 'dynamic',
  extensionInfo?: DynamicExtensionInfo
): PluginMethodMeta {
  const cleanId = stripPluginPrefixes(id).toLowerCase();
  const ext =
    extensionInfo ||
    (category === 'ocr'
      ? getRegisteredDynamicOcr(cleanId)
      : getRegisteredDynamicTranslator(cleanId));

  if (ext && category === 'translator') {
    if (ext.executionType === 'llm') {
      const hasKey = Boolean(
        ext.configSchema?.some((f) => f.type === 'secret' || f.id.toLowerCase().includes('key'))
      );
      return {
        type: 'llm',
        label: hasKey ? t('engineMeta.exec.llmApiLabel') : t('engineMeta.exec.llmScraperLabel'),
        tooltip: ext.description || t('engineMeta.categories.llmDesc'),
        badgeClass: 'plugin-badge-llm',
        isLocal: false,
        isAi: true,
        isCloudApi: hasKey,
        isScraper: !hasKey,
        aiType: 'llm',
        badges: [
          hasKey
            ? {
                text: t('engineMeta.badges.apiKey'),
                type: 'api',
                tooltip: t('engineMeta.exec.cloudApiTooltip'),
              }
            : {
                text: t('engineMeta.badges.webScraper'),
                type: 'scraper',
                tooltip: t('engineMeta.exec.freeAiChatTooltip'),
              },
          {
            text: t('engineMeta.badges.aiLlm'),
            type: 'llm',
            tooltip: t('engineMeta.exec.llmBadgeTooltip'),
          },
        ],
      };
    }

    if (
      ext.executionType === 'api' ||
      ext.configSchema?.some((f) => f.type === 'secret' || f.id.toLowerCase().includes('key'))
    ) {
      return {
        type: 'api',
        label: t('engineMeta.badges.apiKey'),
        tooltip: ext.description || t('engineMeta.exec.cloudApiReqTooltip'),
        badgeClass: 'plugin-badge-api',
        isLocal: false,
        isAi: false,
        isCloudApi: true,
        isScraper: false,
        badges: [
          {
            text: t('engineMeta.badges.apiKey'),
            type: 'api',
            tooltip: t('engineMeta.exec.requiresApiKeyShort'),
          },
        ],
      };
    }
  }

  // 0. Tools / Utilities (Text Hooker)
  if (cleanId === 'text_hooker' || cleanId.includes('texthook') || cleanId.includes('hooker')) {
    return {
      type: 'local',
      label: t('engineMeta.exec.win32HookLabel'),
      tooltip: t('engineMeta.exec.win32HookTooltip'),
      badgeClass: 'plugin-badge-local',
      isLocal: true,
      isAi: false,
      isCloudApi: false,
      isScraper: false,
      badges: [
        {
          text: t('engineMeta.badges.local'),
          type: 'local',
          tooltip: t('engineMeta.exec.win32HookBadge'),
        },
        {
          text: t('engineMeta.badges.tool'),
          type: 'local',
          tooltip: t('engineMeta.exec.gameHookBadge'),
        },
      ],
    };
  }

  // 1. Mirage OCR / Cactus VLM (Vision-Language Model)
  if (cleanId.includes('mirage') || cleanId.includes('cactus')) {
    return {
      type: 'llm',
      label: t('engineMeta.exec.localVlmLabel'),
      tooltip: t('engineMeta.exec.localVlmTooltip'),
      badgeClass: 'plugin-badge-llm',
      isLocal: true,
      isAi: true,
      isCloudApi: false,
      isScraper: false,
      aiType: 'vlm',
      badges: [
        {
          text: t('engineMeta.badges.local'),
          type: 'local',
          tooltip: t('engineMeta.exec.offlineNoNetwork'),
        },
        {
          text: t('engineMeta.badges.aiVlm'),
          type: 'llm',
          tooltip: t('engineMeta.exec.cactusVlmBadge'),
        },
      ],
    };
  }

  // 2. LLM / AI models
  if (
    cleanId === 'custom_llm_translator' ||
    cleanId === 'custom_llm' ||
    cleanId === 'customllm' ||
    cleanId === 'hy_mt3' ||
    cleanId.includes('ollama') ||
    cleanId.includes('lmstudio')
  ) {
    return {
      type: 'llm',
      label: t('engineMeta.exec.llmHybridLabel'),
      tooltip: t('engineMeta.exec.llmHybridTooltip'),
      badgeClass: 'plugin-badge-llm',
      isLocal: true,
      isAi: true,
      isCloudApi: true,
      isScraper: false,
      aiType: 'llm',
      badges: [
        {
          text: t('engineMeta.badges.localOrApi'),
          type: 'local',
          tooltip: t('engineMeta.exec.ollamaOrOpenai'),
        },
        {
          text: t('engineMeta.badges.aiLlm'),
          type: 'llm',
          tooltip: t('engineMeta.exec.llmBadgeTooltip'),
        },
      ],
    };
  }

  if (
    cleanId === 'grok_translator' ||
    cleanId === 'grok_translator_plugin' ||
    cleanId === 'grok' ||
    cleanId === 'gemini' ||
    cleanId.includes('gpt') ||
    cleanId.includes('claude') ||
    cleanId.includes('chatgpt')
  ) {
    return {
      type: 'llm',
      label: t('engineMeta.exec.llmApiLabel'),
      tooltip: t('engineMeta.exec.cloudAiTooltip'),
      badgeClass: 'plugin-badge-llm',
      isLocal: false,
      isAi: true,
      isCloudApi: true,
      isScraper: false,
      aiType: 'llm',
      badges: [
        {
          text: t('engineMeta.badges.apiKey'),
          type: 'api',
          tooltip: t('engineMeta.exec.cloudApiTooltip'),
        },
        {
          text: t('engineMeta.badges.aiLlm'),
          type: 'llm',
          tooltip: t('engineMeta.exec.llmBadgeTooltip'),
        },
      ],
    };
  }

  // 3. OCR category
  if (category === 'ocr') {
    if (ext) {
      const hasKey = Boolean(
        ext.configSchema?.some((f) => f.type === 'secret' || f.id.toLowerCase().includes('key'))
      );
      if (ext.executionType === 'api' || hasKey) {
        return {
          type: 'api',
          label: t('engineMeta.badges.apiKey'),
          tooltip: ext.description || t('engineMeta.exec.cloudApiReqTooltip'),
          badgeClass: 'plugin-badge-api',
          isLocal: false,
          isAi: false,
          isCloudApi: true,
          isScraper: false,
          badges: [
            {
              text: t('engineMeta.badges.apiKey'),
              type: 'api',
              tooltip: t('engineMeta.exec.cloudApiTooltip'),
            },
          ],
        };
      }
      return {
        type: 'scraper',
        label: t('engineMeta.badges.webScraper'),
        tooltip: ext.description || t('engineMeta.exec.webScraperTooltip'),
        badgeClass: 'plugin-badge-scraper',
        isLocal: false,
        isAi: false,
        isCloudApi: false,
        isScraper: true,
        badges: [
          {
            text: t('engineMeta.badges.webScraper'),
            type: 'scraper',
            tooltip: t('engineMeta.exec.freeWebShort'),
          },
        ],
      };
    }

    if (
      cleanId === 'pp_ocrv6' ||
      cleanId === 'pp_ocr' ||
      cleanId === 'ppocr' ||
      cleanId === 'rapid_ocr' ||
      cleanId === 'rapid' ||
      cleanId === 'pp_doclayout' ||
      cleanId.includes('onnx')
    ) {
      return {
        type: 'local',
        label: t('engineMeta.exec.localNeuralLabel'),
        tooltip: t('engineMeta.exec.paddleOnnxTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          {
            text: t('engineMeta.badges.local'),
            type: 'local',
            tooltip: t('engineMeta.exec.offlineOnDevice'),
          },
          {
            text: t('engineMeta.badges.neuralOnnx'),
            type: 'neural',
            tooltip: t('engineMeta.exec.deepOnnxBadge'),
          },
        ],
      };
    }

    if (
      cleanId === 'baidu_ocr' ||
      cleanId === 'baidu' ||
      cleanId === 'google_vision_ocr' ||
      cleanId === 'google_vision' ||
      cleanId === 'googlevision'
    ) {
      return {
        type: 'api',
        label: t('engineMeta.badges.apiKey'),
        tooltip: t('engineMeta.exec.cloudApiReqTooltip'),
        badgeClass: 'plugin-badge-api',
        isLocal: false,
        isAi: false,
        isCloudApi: true,
        isScraper: false,
        badges: [
          {
            text: t('engineMeta.badges.apiKey'),
            type: 'api',
            tooltip: t('engineMeta.exec.cloudApiTooltip'),
          },
        ],
      };
    }

    if (cleanId.includes('free') || cleanId.includes('proxy')) {
      return {
        type: 'scraper',
        label: t('engineMeta.badges.webScraper'),
        tooltip: t('engineMeta.exec.webScraperTooltip'),
        badgeClass: 'plugin-badge-scraper',
        isLocal: false,
        isAi: false,
        isCloudApi: false,
        isScraper: true,
        badges: [
          {
            text: t('engineMeta.badges.webScraper'),
            type: 'scraper',
            tooltip: t('engineMeta.exec.freeWebShort'),
          },
        ],
      };
    }

    const isWindows =
      cleanId.includes('windows') || cleanId.includes('win_ocr') || cleanId.includes('winocr');
    const isExe = cleanId.includes('tesseract') || cleanId.includes('capture2text');
    return {
      type: 'local',
      label: t('engineMeta.badges.local'),
      tooltip: t('engineMeta.exec.localOcrTooltip'),
      badgeClass: 'plugin-badge-local',
      isLocal: true,
      isAi: false,
      isCloudApi: false,
      isScraper: false,
      badges: [
        {
          text: t('engineMeta.badges.local'),
          type: 'local',
          tooltip: t('engineMeta.exec.offlineOnDevice'),
        },
        ...(isWindows
          ? [{ text: 'WinRT', type: 'default' as const, tooltip: t('engineMeta.exec.winrtBadge') }]
          : []),
        ...(isExe
          ? [
              {
                text: t('engineMeta.badges.exeFile'),
                type: 'default' as const,
                tooltip: t('engineMeta.exec.exeBadge'),
              },
            ]
          : []),
      ],
    };
  }

  // 4. Translator category
  if (category === 'translator') {
    if (cleanId === 'deepl_translator' || cleanId === 'deepl' || cleanId.includes('api_key')) {
      return {
        type: 'api',
        label: t('engineMeta.badges.apiKey'),
        tooltip: t('engineMeta.exec.cloudApiReqTooltip'),
        badgeClass: 'plugin-badge-api',
        isLocal: false,
        isAi: false,
        isCloudApi: true,
        isScraper: false,
        badges: [
          {
            text: t('engineMeta.badges.apiKey'),
            type: 'api',
            tooltip: t('engineMeta.exec.requiresApiKeyShort'),
          },
        ],
      };
    }

    if (
      cleanId.includes('opus') ||
      cleanId.includes('marian') ||
      cleanId.includes('bergamot') ||
      cleanId === 'echo_translator' ||
      cleanId === 'example-template' ||
      cleanId.includes('template') ||
      cleanId.includes('mock')
    ) {
      const isNeural = cleanId.includes('opus') || cleanId.includes('marian');
      return {
        type: 'local',
        label: isNeural ? t('engineMeta.exec.localNeuralLabel') : t('engineMeta.badges.local'),
        tooltip: isNeural
          ? t('engineMeta.exec.marianTooltip')
          : t('engineMeta.exec.templateTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: isNeural,
        isCloudApi: false,
        isScraper: false,
        aiType: isNeural ? 'neural' : undefined,
        badges: [
          {
            text: t('engineMeta.badges.local'),
            type: 'local',
            tooltip: t('engineMeta.exec.offlineShort'),
          },
          ...(isNeural
            ? [
                {
                  text: t('engineMeta.badges.neural'),
                  type: 'neural' as const,
                  tooltip: 'Helsinki-NLP Marian',
                },
              ]
            : []),
        ],
      };
    }

    return {
      type: 'scraper',
      label: t('engineMeta.badges.webScraper'),
      tooltip: t('engineMeta.exec.webScraperTooltip'),
      badgeClass: 'plugin-badge-scraper',
      isLocal: false,
      isAi: false,
      isCloudApi: false,
      isScraper: true,
      badges: [
        {
          text: t('engineMeta.badges.webScraper'),
          type: 'scraper',
          tooltip: t('engineMeta.exec.freeWebShort'),
        },
      ],
    };
  }

  // 5. Speech STT category
  if (category === 'speech') {
    if (
      cleanId === 'webspeech' ||
      cleanId === 'web_speech' ||
      cleanId.includes('webspeech') ||
      cleanId.includes('web_speech') ||
      cleanId.includes('browser')
    ) {
      return {
        type: 'local',
        label: t('engineMeta.exec.localBuiltinLabel'),
        tooltip: t('engineMeta.exec.localBuiltinTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: false,
        isCloudApi: false,
        isScraper: false,
        badges: [
          {
            text: t('engineMeta.badges.local'),
            type: 'local',
            tooltip: t('engineMeta.exec.offlineOnDevice'),
          },
          {
            text: t('engineMeta.badges.system'),
            type: 'default',
            tooltip: t('engineMeta.exec.systemWindowsBadge'),
          },
        ],
      };
    }

    if (cleanId.includes('edge')) {
      return {
        type: 'local',
        label: t('engineMeta.exec.localNeuralLabel'),
        tooltip: t('engineMeta.exec.localWhisperTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          {
            text: t('engineMeta.badges.local'),
            type: 'local',
            tooltip: t('engineMeta.exec.offlineOnDevice'),
          },
          {
            text: t('engineMeta.badges.neural'),
            type: 'neural',
            tooltip: t('engineMeta.exec.localWhisperTooltip'),
          },
        ],
      };
    }

    if (
      cleanId.includes('whistle') ||
      cleanId.includes('local') ||
      cleanId.includes('offline') ||
      cleanId.includes('device')
    ) {
      return {
        type: 'local',
        label: t('engineMeta.exec.localWhisperLabel'),
        tooltip: t('engineMeta.exec.localWhisperTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          {
            text: t('engineMeta.badges.local'),
            type: 'local',
            tooltip: t('engineMeta.exec.offlineOnDevice'),
          },
          {
            text: 'AI Whisper',
            type: 'neural',
            tooltip: t('engineMeta.exec.whisperBadge'),
          },
        ],
      };
    }

    return {
      type: 'api',
      label: t('engineMeta.exec.cloudWhisperLabel'),
      tooltip: t('engineMeta.exec.cloudWhisperTooltip'),
      badgeClass: 'plugin-badge-api',
      isLocal: false,
      isAi: true,
      isCloudApi: true,
      isScraper: false,
      aiType: 'neural',
      badges: [
        {
          text: t('engineMeta.badges.apiKey'),
          type: 'api',
          tooltip: t('engineMeta.exec.cloudApiTooltip'),
        },
        {
          text: 'AI Whisper',
          type: 'llm',
          tooltip: t('engineMeta.exec.whisperCloudBadge'),
        },
      ],
    };
  }

  // 6. TTS category
  if (category === 'tts') {
    if (cleanId === 'openai' || cleanId.includes('openai') || cleanId.includes('elevenlabs')) {
      return {
        type: 'api',
        label: t('engineMeta.exec.cloudTtsLabel'),
        tooltip: t('engineMeta.exec.cloudTtsTooltip'),
        badgeClass: 'plugin-badge-api',
        isLocal: false,
        isAi: true,
        isCloudApi: true,
        isScraper: false,
        aiType: 'llm',
        badges: [
          {
            text: t('engineMeta.badges.apiKey'),
            type: 'api',
            tooltip: t('engineMeta.exec.cloudApiTooltip'),
          },
          {
            text: 'AI Speech',
            type: 'llm',
            tooltip: t('engineMeta.exec.openaiTtsBadge'),
          },
        ],
      };
    }

    if (cleanId === 'piper_tts' || cleanId === 'piper') {
      return {
        type: 'local',
        label: t('engineMeta.exec.localVitsLabel'),
        tooltip: t('engineMeta.exec.localVitsTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          {
            text: t('engineMeta.badges.local'),
            type: 'local',
            tooltip: t('engineMeta.exec.offlineShort'),
          },
          {
            text: t('engineMeta.badges.neuralVits'),
            type: 'neural',
            tooltip: t('engineMeta.exec.vitsBadge'),
          },
        ],
      };
    }

    if (cleanId === 'pocket_tts' || cleanId === 'pocket' || cleanId.includes('kyutai')) {
      return {
        type: 'local',
        label: t('engineMeta.exec.localKyutaiLabel'),
        tooltip: t('engineMeta.exec.localKyutaiTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          {
            text: t('engineMeta.badges.local'),
            type: 'local',
            tooltip: t('engineMeta.exec.offlineShort'),
          },
          {
            text: t('engineMeta.badges.neuralKyutai'),
            type: 'neural',
            tooltip: t('engineMeta.exec.kyutaiBadge'),
          },
        ],
      };
    }

    if (cleanId === 'custom_http' || cleanId.includes('kokoro')) {
      return {
        type: 'api',
        label: t('engineMeta.exec.httpKokoroLabel'),
        tooltip: t('engineMeta.exec.httpKokoroTooltip'),
        badgeClass: 'plugin-badge-api',
        isLocal: true,
        isAi: true,
        isCloudApi: true,
        isScraper: false,
        aiType: 'neural',
        badges: [
          {
            text: t('engineMeta.badges.httpServer'),
            type: 'api',
            tooltip: t('engineMeta.exec.httpServerBadge'),
          },
          {
            text: 'AI Kokoro',
            type: 'neural',
            tooltip: t('engineMeta.exec.kokoroBadge'),
          },
        ],
      };
    }

    return {
      type: 'local',
      label: t('engineMeta.exec.localBuiltinLabel'),
      tooltip: t('engineMeta.exec.localBuiltinTooltip'),
      badgeClass: 'plugin-badge-local',
      isLocal: true,
      isAi: false,
      isCloudApi: false,
      isScraper: false,
      badges: [
        {
          text: t('engineMeta.badges.local'),
          type: 'local',
          tooltip: t('engineMeta.exec.offlineOnDevice'),
        },
        {
          text: t('engineMeta.badges.system'),
          type: 'default',
          tooltip: t('engineMeta.exec.systemWindowsBadge'),
        },
      ],
    };
  }

  return {
    type: 'local',
    label: t('engineMeta.badges.local'),
    tooltip: t('engineMeta.exec.localModuleTooltip'),
    badgeClass: 'plugin-badge-local',
    isLocal: true,
    isAi: false,
    isCloudApi: false,
    isScraper: false,
    badges: [{ text: t('engineMeta.badges.local'), type: 'local' }],
  };
}

export interface BuildLlmPresetGroupsOptions {
  includeCustom?: boolean;
  locale?: string;
}

export function buildLlmPresetSelectGroups(
  options: BuildLlmPresetGroupsOptions = {}
): SearchableSelectGroup[] {
  const { includeCustom = true } = options;

  const groups: SearchableSelectGroup[] = [
    {
      label: t('engineMeta.groups.cloudLlmProviders'),
      iconId: 'openai',
      options: [
        {
          value: 'openai',
          label: t('engineMeta.options.llmOpenaiLabel'),
          description: t('engineMeta.options.llmOpenaiDesc'),
          badge: t('engineBadges.cloudApi'),
          badgeType: 'api',
          badges: [
            { text: t('engineMeta.badges.apiKey'), type: 'api' },
            { text: 'GPT-4o', type: 'ai' },
          ],
          iconId: 'openai',
          keywords: ['openai', 'chatgpt', 'gpt', 'gpt-4o', 'gpt-4o-mini', 'cloud', 'chmura', 'api'],
        },
        {
          value: 'groq',
          label: t('engineMeta.options.llmGroqLabel'),
          description: t('engineMeta.options.llmGroqDesc'),
          badge: t('engineBadges.ultraFast'),
          badgeType: 'neural',
          badges: [
            { text: t('engineBadges.ultraFast'), type: 'neural' },
            { text: 'LPU CHIP', type: 'api' },
          ],
          iconId: 'groq',
          keywords: ['groq', 'lpu', 'fast', 'szybki', 'llama', 'whisper', 'chmura', 'api'],
        },
        {
          value: 'deepseek',
          label: t('engineMeta.options.llmDeepseekLabel'),
          description: t('engineMeta.options.llmDeepseekDesc'),
          badge: t('engineMeta.badges.economical'),
          badgeType: 'free',
          badges: [
            { text: t('engineMeta.badges.economical'), type: 'free' },
            { text: 'R1 / V3', type: 'ai' },
          ],
          iconId: 'deepseek',
          keywords: ['deepseek', 'r1', 'v3', 'tani', 'ekonomiczny', 'reasoning', 'chmura', 'api'],
        },
        {
          value: 'openrouter',
          label: t('engineMeta.options.llmOpenrouterLabel'),
          description: t('engineMeta.options.llmOpenrouterDesc'),
          badge: t('engineMeta.badges.aggregator'),
          badgeType: 'api',
          badges: [
            { text: t('engineMeta.badges.aggregator'), type: 'api' },
            { text: 'CLAUDE / GEMINI', type: 'ai' },
          ],
          iconId: 'openrouter',
          keywords: ['openrouter', 'agregator', 'claude', 'gemini', 'anthropic', 'mistral', 'chmura', 'api'],
        },
      ],
    },
    {
      label: t('engineLabels.localAiEngines'),
      iconId: 'ollama',
      options: [
        {
          value: 'ollama',
          label: t('engineMeta.options.llmOllamaLabel'),
          description: t('engineMeta.options.llmOllamaDesc'),
          badge: 'OFFLINE',
          badgeType: 'offline',
          badges: [
            { text: 'OFFLINE', type: 'offline' },
            { text: t('engineBadges.fullPrivacy'), type: 'free' },
          ],
          iconId: 'ollama',
          keywords: ['ollama', 'lokalny', 'offline', 'llama', 'qwen', 'localhost', '11434', 'prywatny'],
        },
        {
          value: 'lm_studio',
          label: t('engineMeta.options.llmLmStudioLabel'),
          description: t('engineMeta.options.llmLmStudioDesc'),
          badge: 'OFFLINE',
          badgeType: 'offline',
          badges: [
            { text: 'OFFLINE', type: 'offline' },
            { text: 'GGUF / GPU', type: 'default' },
          ],
          iconId: 'lm_studio',
          keywords: ['lm_studio', 'lmstudio', 'lokalny', 'offline', 'gguf', 'gpu', 'localhost', '1234'],
        },
      ],
    },
  ];

  if (includeCustom) {
    groups.push({
      label: t('engineLabels.customEndpointGroup'),
      iconId: 'tools',
      options: [
        {
          value: 'custom',
          label: t('engineLabels.customEndpointOption'),
          description: t('engineMeta.options.llmCustomDesc'),
          badge: 'CUSTOM',
          badgeType: 'default',
          badges: [
            { text: 'CUSTOM', type: 'default' },
            { text: 'OPENAI COMPAT', type: 'neural' },
          ],
          iconId: 'tools',
          keywords: ['custom', 'wlasny', 'reczna', 'endpoint', 'vllm', 'localai', 'litellm', 'proxy'],
        },
      ],
    });
  }

  return groups;
}
