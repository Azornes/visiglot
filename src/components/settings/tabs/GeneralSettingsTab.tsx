import React from 'react';
import { FolderOpen } from 'lucide-react';
import {
  LanguageSettingsSection,
  PathInput,
  SettingRow,
  SettingSection,
} from '../../../shared-ui';
import { api } from '../../../api/tauri';
import type { SupportedLocale } from '../../../shared-ui';

export interface GeneralSettingsTabProps {
  selectedLang: SupportedLocale;
  onLanguageChange: (lang: SupportedLocale) => void;
  globalModelsDir: string;
  onGlobalModelsDirChange: (dir: string) => void;
}

export const GeneralSettingsTab: React.FC<GeneralSettingsTabProps> = ({
  selectedLang,
  onLanguageChange,
  globalModelsDir,
  onGlobalModelsDirChange,
}) => {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
          Ogólne
        </h2>
        <p className="text-xs text-[var(--fg-dim)] mt-1">
          Podstawowe ustawienia języka interfejsu, uruchamiania i zachowania aplikacji.
        </p>
      </div>

      <LanguageSettingsSection
        value={selectedLang}
        onChange={onLanguageChange}
      />

      <SettingSection title="Uruchamianie i Działanie">
        <SettingRow
          label="Uruchom przy logowaniu"
          description="Uruchamiaj Visiglot automatycznie wraz ze startem systemu Windows"
          control={
            <span className="text-xs text-[var(--fg-dim)] py-1 px-2.5 bg-[var(--control-bg)] border border-[var(--border)] rounded-md font-medium">
              Otwórz ustawienia aplikacji startowych
            </span>
          }
        />

        <SettingRow
          label="Domyślny pełny widok"
          description="Otwieraj aplikację w pełnym oknie przy uruchomieniu"
          control={
            <label className="switch">
              <input
                type="checkbox"
                className="switch-input"
                defaultChecked={false}
                onChange={() => {}}
              />
              <span className="switch-track" />
            </label>
          }
        />

        <SettingRow
          label="Zasobnik systemowy (Tray)"
          description="Minimalizuj aplikację do zasobnika systemowego po kliknięciu przycisku zamknięcia"
          control={
            <label className="switch">
              <input
                type="checkbox"
                className="switch-input"
                defaultChecked={true}
                onChange={() => {}}
              />
              <span className="switch-track" />
            </label>
          }
        />

        <SettingRow
          label="Pytaj o potwierdzenie przed wyjściem"
          description="Ostrzegaj, gdy zamknięcie okna przerwałoby trwający proces OCR lub tłumaczenie napisów"
          control={
            <label className="switch">
              <input
                type="checkbox"
                className="switch-input"
                defaultChecked={true}
                onChange={() => {}}
              />
              <span className="switch-track" />
            </label>
          }
        />
      </SettingSection>

      <SettingSection title="Modele AI i Pamięć Lokalna">
        <SettingRow
          label="Główny katalog modeli (opcjonalny)"
          description="Wspólny folder dla wszystkich lokalnych wag sztucznej inteligencji (TTS, OCR, tłumaczenia). Jeśli pozostawisz puste, program używa domyślnego folderu ./models/ z fallbackiem na dane aplikacji."
          control={
            <div className="flex items-center gap-2 w-full max-w-lg">
              <PathInput
                value={globalModelsDir}
                onChange={onGlobalModelsDirChange}
                placeholder="Domyślnie: ./models/ lub AppData"
                mode="directory"
                dialogTitle="Wybierz główny folder modeli"
              />
              <button
                type="button"
                onClick={() => api.openModelsFolder()}
                className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 shrink-0"
                title="Otwórz główny folder modeli w Eksploratorze Windows"
              >
                <FolderOpen size={13} />
                <span>Otwórz</span>
              </button>
            </div>
          }
        />
      </SettingSection>
    </div>
  );
};
