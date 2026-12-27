import { useMemo } from 'react';
import type {
  AppSettings,
  DynamicExtensionInfo,
  NativePluginInfo,
} from '../../../types';
import {
  buildSpeechSelectGroups,
  buildOcrSelectGroups,
  buildTtsSelectGroups,
  buildLlmPresetSelectGroups,
  cleanPluginName,
} from '../../../utils/engineCategories';
import { normalizePluginId } from '../../../utils/pluginSchemas';
import { resolveTranslatorProfileId } from '../../../services/benchmark/profileBuilderShared';

interface UseSettingsSelectGroupsParams {
  formData: AppSettings;
  nativePlugins: NativePluginInfo[];
  dynamicOcrEngines: DynamicExtensionInfo[];
  locale: string;
}

export function useSettingsSelectGroups({
  formData,
  nativePlugins,
  dynamicOcrEngines,
  locale,
}: UseSettingsSelectGroupsParams) {
  const normalizedSpeechProvider = (() => {
    const p = formData.speech.active_provider || '';
    const norm = normalizePluginId(p, 'speech');
    if (norm === 'groq_whisper') return 'GroqWhisper';
    if (norm === 'openai_whisper') return 'OpenAIWhisper';
    if (norm === 'custom_whisper') return 'CustomWhisper';
    return p;
  })();

  const speechBadge = useMemo(() => {
    if (!normalizedSpeechProvider) return null;
    const p = normalizedSpeechProvider.toLowerCase();
    if (p.includes('groq')) return 'Groq';
    if (p.includes('openai')) return 'OpenAI';
    if (p.includes('custom')) return 'Custom';
    const clean = normalizedSpeechProvider
      .replace(/^plugin:/i, '')
      .replace(/_?whisper/i, '')
      .trim();
    return clean ? clean : 'STT';
  }, [normalizedSpeechProvider]);

  const ttsActiveProvider = formData.tts?.active_provider;
  const ttsBadge = useMemo(() => {
    const p = (ttsActiveProvider || 'web_speech').toLowerCase();
    if (p === 'web_speech' || p === 'system') return 'System';
    if (p.includes('piper')) return 'Piper';
    if (p.includes('pocket')) return 'Pocket';
    if (p.includes('openai')) return 'OpenAI';
    if (p.includes('custom')) return 'HTTP';
    return cleanPluginName(ttsActiveProvider || '');
  }, [ttsActiveProvider]);

  const normalizedTranslationProvider = resolveTranslatorProfileId(
    formData.translation.active_provider || ''
  );

  const nativeTranslatorPlugins = useMemo(
    () => nativePlugins.filter((p) => p.has_translator),
    [nativePlugins]
  );
  const nativeOcrPlugins = useMemo(
    () => nativePlugins.filter((p) => p.has_ocr || p.has_text_hook),
    [nativePlugins]
  );
  const nativeSpeechPlugins = useMemo(
    () => nativePlugins.filter((p) => p.has_speech),
    [nativePlugins]
  );
  const nativeTtsPlugins = useMemo(
    () => nativePlugins.filter((p) => p.has_tts),
    [nativePlugins]
  );

  const speechSelectGroups = useMemo(
    () =>
      buildSpeechSelectGroups({
        nativePlugins: nativeSpeechPlugins,
        disabledPlugins: formData.disabled_plugins,
        groqApiKey: formData.speech.groq_api_key,
        openaiApiKey: formData.speech.openai_api_key,
        hideUnready: false,
        locale,
      }),
    [
      nativeSpeechPlugins,
      formData.disabled_plugins,
      formData.speech.groq_api_key,
      formData.speech.openai_api_key,
      locale,
    ]
  );

  const ocrSelectGroups = useMemo(
    () =>
      buildOcrSelectGroups({
        dynamicOcrEngines,
        nativePlugins: nativeOcrPlugins,
        disabledPlugins: formData.disabled_plugins,
        tesseractExePath: formData.ocr.tesseract_exe_path,
        capture2textExePath: formData.ocr.capture2text_exe_path,
        baiduApiKey: formData.ocr.baidu_api_key,
        baiduSecretKey: formData.ocr.baidu_secret_key,
        googleVisionCredsPath: formData.ocr.google_vision_creds_path,
        hideUnready: false,
        locale,
      }),
    [
      dynamicOcrEngines,
      nativeOcrPlugins,
      formData.disabled_plugins,
      formData.ocr.tesseract_exe_path,
      formData.ocr.capture2text_exe_path,
      formData.ocr.baidu_api_key,
      formData.ocr.baidu_secret_key,
      formData.ocr.google_vision_creds_path,
      locale,
    ]
  );

  const ttsSelectGroups = useMemo(
    () =>
      buildTtsSelectGroups({
        nativePlugins: nativeTtsPlugins,
        disabledPlugins: formData.disabled_plugins,
        openaiApiKey: formData.tts.openai_api_key || formData.llm?.api_key,
        geminiApiKey: formData.tts.gemini_api_key || formData.llm?.api_key,
        hideUnready: false,
        locale,
      } as Parameters<typeof buildTtsSelectGroups>[0]),
    [
      nativeTtsPlugins,
      formData.disabled_plugins,
      formData.tts.openai_api_key,
      formData.tts.gemini_api_key,
      formData.llm?.api_key,
      locale,
    ]
  );

  const llmPresetSelectGroups = useMemo(
    () => buildLlmPresetSelectGroups({ locale }),
    [locale]
  );

  const enabledOcrCount = [
    formData.ocr.google_free,
    formData.ocr.windows_local,
    formData.ocr.tesseract,
    formData.ocr.rapid_ocr,
    formData.ocr.baidu,
    formData.ocr.capture2text,
    formData.ocr.google_api,
    ...dynamicOcrEngines.filter((e) => e.enabled),
  ].filter(Boolean).length;

  return {
    normalizedSpeechProvider,
    speechBadge,
    ttsBadge,
    normalizedTranslationProvider,
    nativeTranslatorPlugins,
    nativeOcrPlugins,
    nativeSpeechPlugins,
    nativeTtsPlugins,
    speechSelectGroups,
    ocrSelectGroups,
    ttsSelectGroups,
    llmPresetSelectGroups,
    enabledOcrCount,
  };
}
