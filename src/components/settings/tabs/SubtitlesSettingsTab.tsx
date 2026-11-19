import React from 'react';
import { useTranslation } from '../../../i18n';
import { SettingRow, SettingSection } from '../../../shared-ui';
import type { AppSettings, DynamicExtensionInfo } from '../../../types';
import { SubtitlesTestSection } from '../EngineTestSections';

export interface SubtitlesSettingsTabProps {
  subtitles: AppSettings['subtitles'];
  translation: AppSettings['translation'];
  dynamicTranslators: DynamicExtensionInfo[];
  onUpdateSubtitleSetting: <K extends keyof AppSettings['subtitles']>(
    key: K,
    value: AppSettings['subtitles'][K]
  ) => void;
}

export const SubtitlesSettingsTab: React.FC<SubtitlesSettingsTabProps> = ({
  subtitles,
  translation,
  dynamicTranslators,
  onUpdateSubtitleSetting,
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
          Napisy filmowe
        </h2>
        <p className="text-xs text-[var(--fg-dim)] mt-1">
          Zaawansowane opcje paczkowania (chunking), profile promptów LLM oraz napisy dwujęzyczne (Dual-Subs).
        </p>
      </div>

      <SettingSection title="Parametry paczek (Chunking)">
        <SettingRow
          label="Domyślny rozmiar paczki (linie)"
          description="Liczba linii napisów wysyłanych jednorazowo w pojedynczym zapytaniu do LLM"
          tooltipText={t('tooltips.subtitlesBatchConfig')}
          control={
            <input
              type="number"
              min={5}
              max={100}
              value={subtitles.default_chunk_size}
              onChange={(e) =>
                onUpdateSubtitleSetting('default_chunk_size', parseInt(e.target.value, 10) || 30)
              }
              className="form-input text-xs w-28 text-center"
            />
          }
        />

        <SettingRow
          label="Interwał auto-zapisu (minuty)"
          description="Częstotliwość automatycznego zapisywania postępów tłumaczenia (.progress.json)"
          control={
            <input
              type="number"
              min={1}
              max={30}
              value={subtitles.auto_save_interval_mins}
              onChange={(e) =>
                onUpdateSubtitleSetting('auto_save_interval_mins', parseInt(e.target.value, 10) || 5)
              }
              className="form-input text-xs w-28 text-center"
            />
          }
        />

        <SettingRow
          label="Limit znaków w linii"
          description="Maksymalna długość pojedynczego wersu napisów przed zawinięciem"
          control={
            <input
              type="number"
              min={20}
              max={120}
              value={subtitles.line_char_limit}
              onChange={(e) =>
                onUpdateSubtitleSetting('line_char_limit', parseInt(e.target.value, 10) || 45)
              }
              className="form-input text-xs w-28 text-center"
            />
          }
        />
      </SettingSection>

      <SettingSection title="Profile promptów tłumaczeniowych">
        <SettingRow
          label="Aktywny profil promptu"
          description="Styl i instrukcje kontekstowe dla modelu LLM"
          tooltipText={t('tooltips.promptProfile')}
          control={
            <select
              value={subtitles.prompt_profile}
              onChange={(e) => onUpdateSubtitleSetting('prompt_profile', e.target.value)}
              className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-3 py-1.5 text-xs text-[var(--fg)] outline-none cursor-pointer"
            >
              <option value="general">Ogólny (General)</option>
              <option value="english_polish">Angielski &rarr; Polski (Naturalny dubbing)</option>
              <option value="chinese_cultivation">Donghua / Xianxia (Terminologia kultywacji)</option>
              <option value="custom">Własny prompt</option>
            </select>
          }
        />

        <div className="p-4 border-t border-[var(--border)]/35 bg-[var(--control-bg)]/15">
          <label className="text-[11px] text-[var(--fg-dim)] block mb-1.5 font-medium">
            Dostosuj instrukcję systemową (Prompt):
          </label>
          <textarea
            rows={4}
            value={subtitles.custom_prompt || ''}
            onChange={(e) => onUpdateSubtitleSetting('custom_prompt', e.target.value)}
            placeholder="Wpisz własny prompt systemowy dla modelu..."
            className="form-input text-xs w-full font-mono resize-y"
          />
        </div>
      </SettingSection>

      <SubtitlesTestSection
        promptProfile={subtitles.prompt_profile || 'general'}
        customPrompt={subtitles.custom_prompt}
        activeProvider={translation.active_provider || 'GoogleFree'}
        sourceLanguage={translation.source_language || 'auto'}
        targetLanguage={translation.target_language || 'Polish'}
        dynamicTranslators={dynamicTranslators}
      />

      <SettingSection title="Domyślne ustawienia napisów dwujęzycznych (Dual Subs)">
        <SettingRow
          label="Łączenie napisów dwujęzycznych"
          description="Domyślnie generuj plik z napisami dwujęzycznymi (oryginał + tłumaczenie)"
          control={
            <label className="switch">
              <input
                type="checkbox"
                className="switch-input"
                checked={subtitles.merge_dual_subs}
                onChange={(e) => onUpdateSubtitleSetting('merge_dual_subs', e.target.checked)}
              />
              <span className="switch-track" />
            </label>
          }
        />

        <SettingRow
          label="Pozycja napisów podrzędnych (oryginału)"
          description="Gdzie umieścić oryginalny tekst względem tłumaczenia"
          control={
            <select
              value={subtitles.secondary_on_top ? 'top' : 'bottom'}
              onChange={(e) => onUpdateSubtitleSetting('secondary_on_top', e.target.value === 'top')}
              className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-3 py-1.5 text-xs text-[var(--fg)] outline-none cursor-pointer"
            >
              <option value="top">Na górze (oryginał nad tłumaczeniem)</option>
              <option value="bottom">Na dole (oryginał pod tłumaczeniem)</option>
            </select>
          }
        />

        <SettingRow
          label="Skala wielkości czcionki podrzędnej"
          description="Mnożnik rozmiaru czcionki dla drugiego języka"
          control={
            <input
              type="number"
              step={0.05}
              min={0.4}
              max={1.2}
              value={subtitles.secondary_scale}
              onChange={(e) =>
                onUpdateSubtitleSetting('secondary_scale', parseFloat(e.target.value) || 0.8)
              }
              className="form-input text-xs w-28 text-center"
            />
          }
        />

        <SettingRow
          label="Przezroczystość (Alfa) tekstu podrzędnego"
          description="Współczynnik krycia napisów oryginalnych (0.0 = przezroczysty, 1.0 = pełny)"
          control={
            <input
              type="number"
              step={0.05}
              min={0.1}
              max={1.0}
              value={subtitles.secondary_alpha}
              onChange={(e) =>
                onUpdateSubtitleSetting('secondary_alpha', parseFloat(e.target.value) || 0.85)
              }
              className="form-input text-xs w-28 text-center"
            />
          }
        />
      </SettingSection>
    </div>
  );
};
