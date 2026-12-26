import React, { useMemo } from 'react';
import {
  SearchableSelect as SharedSearchableSelect,
  type SearchableSelectProps as SharedSearchableSelectProps,
  type SearchableSelectOption as SharedSearchableSelectOption,
  type SearchableSelectGroup as SharedSearchableSelectGroup,
  type SearchableSelectBadge,
  type SearchableSelectBadgeType,
} from '../../shared-ui/components/SearchableSelect.tsx';
import { useTranslation } from '../../i18n';
import { EngineIcon } from './EngineIcons.tsx';
import { TranslatorInfoCard } from './TranslatorInfoCard.tsx';
import type { TranslatorEngineInfo } from '../../utils/translatorDetails.ts';

export type { SearchableSelectBadge, SearchableSelectBadgeType };
export type SearchableSelectOption = SharedSearchableSelectOption<TranslatorEngineInfo>;
export type SearchableSelectGroup = SharedSearchableSelectGroup<TranslatorEngineInfo>;
export type SearchableSelectProps = Omit<
  SharedSearchableSelectProps<TranslatorEngineInfo>,
  'renderOptionIcon' | 'renderGroupIcon' | 'renderInfoCard'
>;

const ENGINE_BADGE_KEY_MAP: Record<string, string> = {
  'DZIA\u0141A OD RAZU': 'engineBadges.readyInstant',
  'DARMOWY': 'engineBadges.free',
  'WY\u0141\u0104CZONE': 'engineBadges.disabled',
  'WY\u0141\u0104CZONY': 'engineBadges.disabled',
  'WYMAGA API KEY': 'engineBadges.needsApiKey',
  'WYMAGA MODELU': 'engineBadges.needsModel',
  'WYMAGA SERWERA': 'engineBadges.needsServer',
  'WYMAGA PAKIETU': 'engineBadges.needsPack',
  'PULA': 'engineBadges.pool',
  'WBUDOWANY': 'engineBadges.builtin',
  'LOKALNY': 'engineBadges.local',
  'Lokalny': 'engineBadges.local',
  'AI UK\u0141AD': 'engineBadges.aiLayout',
  'PLIK EXE': 'engineBadges.exeFile',
  'BRAK PLIKU': 'engineBadges.noFile',
  'CHMURA API': 'engineBadges.cloudApi',
  'BRAK KLUCZA': 'engineBadges.noKey',
  'SUPER SZYBKI': 'engineBadges.ultraFast',
  'SERWER HTTP': 'engineBadges.httpServer',
  '100% PRYWATNO\u015aCI': 'engineBadges.fullPrivacy',
};

const ENGINE_LABEL_KEY_MAP: Record<string, string> = {
  'Inne Opcje': 'engineLabels.otherOptions',
  'Darmowe Silniki Web (Bez Klucza API)': 'engineLabels.freeWebEngines',
  'Chmurowe Silniki Whisper AI (Klucz API)': 'engineLabels.cloudWhisperEngines',
  'Lokalne Silniki Syntezy Mowy (100% Offline)': 'engineLabels.localTtsEngines',
  'Chmurowe i Serwerowe Silniki TTS (API)': 'engineLabels.cloudTtsEngines',
  'Wy\u0142\u0105czone (Tylko OCR)': 'engineLabels.disabledOcrOnly',
  'Oficjalne API (Wymaga W\u0142asnego Klucza)': 'engineLabels.officialApiOwnKey',
  'Zewn\u0119trzne Wtyczki C-ABI (.dll)': 'engineLabels.externalCAbiPlugins',
  'PP-DocLayout-S (Uk\u0142ad i Dymki)': 'engineLabels.ppDocLayoutBubbles',
  'Lokalne Silniki OCR (100% Offline & Prywatno\u015b\u0107)': 'engineLabels.localOcrEngines',
  'Oficjalne API w Chmurze (W\u0142asny Klucz)': 'engineLabels.officialCloudApi',
  'Custom Whisper API (W\u0142asny Serwer)': 'engineLabels.customWhisperApi',
  'Lokalne & Przegl\u0105darkowe Silniki Mowy (Bez Klucza)': 'engineLabels.localBrowserSpeech',
  'W\u0142asny endpoint HTTP (Kokoro / Ollama)': 'engineLabels.customHttpEndpoint',
  'Lokalne Silniki AI (100% Prywatno\u015bci Offline)': 'engineLabels.localAiEngines',
  'Niestandardowe / W\u0142asny Endpoint': 'engineLabels.customEndpointGroup',
  'W\u0142asna konfiguracja (Custom Endpoint)': 'engineLabels.customEndpointOption',
};

const ENGINE_DESCRIPTION_KEY_MAP: Record<string, string> = {
  'Wy\u0142\u0105cza automatyczne t\u0142umaczenie tekstu': 'engineDescriptions.disabledAutoTranslate',
  'Szybki i darmowy endpoint webowy bez wymaganego klucza API': 'engineDescriptions.googleTranslateFree',
  'Wysoka wierno\u015b\u0107 t\u0142umacze\u0144 kontekstowych (wymaga klucza DeepL)': 'engineDescriptions.deeplContextual',
  'Zaawansowany model j\u0119zykowy x.ai': 'engineDescriptions.grokXai',
  'Automatyzacja Grok.com przez przegl\u0105dark\u0119 bez op\u0142at i bez klucza API': 'engineDescriptions.grokWebFree',
  'Ollama, LM Studio (100% Offline) oraz chmura OpenAI/Claude': 'engineDescriptions.customLlmAll',
  'Pula agreguj\u0105ca z automatycznym fallbackiem': 'engineDescriptions.poolFallback',
  'Zewn\u0119trzny modu\u0142 t\u0142umacz\u0105cy C-ABI (.dll)': 'engineDescriptions.externalCAbi',
  'Wbudowany silnik systemowy WinRT (100% offline, natychmiastowe dzia\u0142anie)': 'engineDescriptions.winrtOcr',
  'PaddlePaddle 2026 (PPLCNetV4, 50 j\u0119zyk\u00f3w, czysty Rust/ONNX z inpaintingiem)': 'engineDescriptions.paddleOcr',
  'Analiza uk\u0142adu 4.8 MB (23 klasy struktury dokumentu, dymki komiksowe, tabele)': 'engineDescriptions.docLayout',
  'Kompaktowy model wizyjny VLM Cactus (~22 MB, lokalna inferencja in-place)': 'engineDescriptions.cactusVlm',
  'Natywny silnik ONNX (PP-OCRv6 w czystym Rust z inpaintingiem tekstu)': 'engineDescriptions.nativeOnnxOcr',
  'Szybki endpoint webowy z detekcj\u0105 ramek, bez konfiguracji klucza': 'engineDescriptions.googleVisionFree',
  'Lokalny model Whistle (16.9 MB, Cactus Compute), 4.31% WER, word timestamps, bez wysy\u0142ania audio do chmury': 'engineDescriptions.whistleLocal',
  'Lokalny model Microsoft Edge pobrany na dysk, bez op\u0142at i bez wysy\u0142ania audio do sieci': 'engineDescriptions.edgeOnDevice',
  'Akcelerowana sprz\u0119towo transkrypcja w chmurze LPU Groq (~0.3s op\u00f3\u017anienia)': 'engineDescriptions.groqWhisper',
  'Oficjalny model Whisper-large w chmurze OpenAI o najwy\u017cszej precyzji': 'engineDescriptions.openaiWhisper',
  'W\u0142asny serwer zgodny z API Whisper (np. Faster-Whisper, vLLM, Ollama)': 'engineDescriptions.customWhisper',
  'Wbudowany silnik mowy Chromium, bez zewn\u0119trznych zale\u017cno\u015bci i kluczy': 'engineDescriptions.chromiumSpeech',
  'Lokalny model Microsoft Edge dzia\u0142aj\u0105cy w 100% offline na urz\u0105dzeniu': 'engineDescriptions.edgeOffline',
  'Wbudowane rozpoznawanie mowy w kontrolce systemowej WebView2': 'engineDescriptions.webview2Speech',
};

function localizeBadgeText(
  raw: string | undefined,
  t: { (key: string): string; (key: string, opts: Record<string, unknown>): string }
): string | undefined {
  if (!raw) return raw;
  const key = ENGINE_BADGE_KEY_MAP[raw];
  return key ? t(key) : raw;
}

function localizeLabelText(
  raw: string,
  t: { (key: string): string; (key: string, opts: Record<string, unknown>): string }
): string {
  const key = ENGINE_LABEL_KEY_MAP[raw];
  return key ? t(key) : raw;
}

function localizeDescriptionText(
  raw: string | undefined,
  t: { (key: string): string; (key: string, opts: Record<string, unknown>): string }
): string | undefined {
  if (!raw) return raw;
  const key = ENGINE_DESCRIPTION_KEY_MAP[raw];
  return key ? t(key) : raw;
}

function localizeOption(
  opt: SearchableSelectOption,
  t: { (key: string): string; (key: string, opts: Record<string, unknown>): string }
): SearchableSelectOption {
  const nextLabel = localizeLabelText(opt.label, t);
  const nextDescription = localizeDescriptionText(opt.description, t);
  const nextBadge = localizeBadgeText(opt.badge, t);
  const nextBadges = opt.badges?.map((b) => {
    const localized = localizeBadgeText(b.text, t);
    return localized && localized !== b.text ? { ...b, text: localized } : b;
  });
  if (
    nextLabel === opt.label &&
    nextDescription === opt.description &&
    nextBadge === opt.badge &&
    !nextBadges
  ) {
    return opt;
  }
  return {
    ...opt,
    ...(nextLabel !== opt.label ? { label: nextLabel } : {}),
    ...(nextDescription !== opt.description ? { description: nextDescription } : {}),
    ...(nextBadge !== opt.badge ? { badge: nextBadge } : {}),
    ...(nextBadges ? { badges: nextBadges } : {}),
  };
}

export const SearchableSelect: React.FC<SearchableSelectProps> = (props) => {
  const { t } = useTranslation();

  const localizedGroups = useMemo(
    () =>
      props.groups?.map((g) => ({
        ...g,
        label: localizeLabelText(g.label, t),
        options: g.options.map((opt) => localizeOption(opt, t)),
      })),
    [props.groups, t]
  );

  const localizedOptions = useMemo(
    () => props.options?.map((opt) => localizeOption(opt, t)),
    [props.options, t]
  );

  return (
    <SharedSearchableSelect<TranslatorEngineInfo>
      {...props}
      groups={localizedGroups}
      options={localizedOptions}
      renderOptionIcon={(opt, size) => <EngineIcon id={opt.iconId || opt.value} size={size} />}
      renderGroupIcon={(group, size) =>
        group.iconId ? <EngineIcon id={group.iconId} size={size} /> : null
      }
      renderInfoCard={({ info, anchorRect, menuRect, isOpen, onMouseEnter, onMouseLeave }) => (
        <TranslatorInfoCard
          info={info}
          anchorRect={anchorRect}
          menuRect={menuRect}
          isOpen={isOpen}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
        />
      )}
    />
  );
};
