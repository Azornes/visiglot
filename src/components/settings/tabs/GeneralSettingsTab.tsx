import React from 'react';
import { FolderOpen } from 'lucide-react';
import { useTranslation } from '../../../i18n';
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
  const { t } = useTranslation();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
          {t('nav.settingsTabs.general', { defaultValue: 'General' })}
        </h2>
        <p className="text-xs text-[var(--fg-dim)] mt-1">
          {t('settings.generalDesc', {
            defaultValue: 'Core interface language, startup, and application behavior settings.',
          })}
        </p>
      </div>

      <LanguageSettingsSection
        value={selectedLang}
        onChange={onLanguageChange}
      />

      <SettingSection
        title={t('settings.startupSection', { defaultValue: 'Startup & Behavior' })}
      >
        <SettingRow
          label={t('settings.launchAtLogin', { defaultValue: 'Launch at login' })}
          description={t('settings.launchAtLoginDesc', {
            defaultValue: 'Start Visiglot automatically when Windows starts',
          })}
          control={
            <span className="text-xs text-[var(--fg-dim)] py-1 px-2.5 bg-[var(--control-bg)] border border-[var(--border)] rounded-md font-medium">
              {t('settings.openStartupAppsBadge', {
                defaultValue: 'Open Windows Startup Apps',
              })}
            </span>
          }
        />

        <SettingRow
          label={t('settings.defaultFullView', { defaultValue: 'Default full window' })}
          description={t('settings.defaultFullViewDesc', {
            defaultValue: 'Open the application in full window mode on startup',
          })}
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
          label={t('settings.systemTray', { defaultValue: 'System tray' })}
          description={t('settings.systemTrayDesc', {
            defaultValue: 'Minimize the application to the system tray when clicking the close button',
          })}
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
          label={t('settings.confirmBeforeExit', { defaultValue: 'Confirm before exiting' })}
          description={t('settings.confirmBeforeExitDesc', {
            defaultValue:
              'Warn if closing the window would interrupt an active OCR or subtitle translation task',
          })}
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

      <SettingSection
        title={t('settings.modelsStorageSection', { defaultValue: 'AI Models & Local Storage' })}
      >
        <SettingRow
          label={t('settings.globalModelsDir', { defaultValue: 'Global models directory' })}
          description={t('settings.globalModelsDirDesc', {
            defaultValue:
              'Shared folder for all local AI weights (TTS, OCR, Translation). If left empty, uses default ./models/ with fallback to AppData.',
          })}
          control={
            <div className="flex items-center gap-2 w-full max-w-lg">
              <PathInput
                value={globalModelsDir}
                onChange={onGlobalModelsDirChange}
                placeholder={t('settings.globalModelsDirPlaceholder', {
                  defaultValue: 'Default: ./models/ or AppData',
                })}
                mode="directory"
                dialogTitle={t('settings.globalModelsDirDialogTitle', {
                  defaultValue: 'Select global models directory',
                })}
              />
              <button
                type="button"
                onClick={() => api.openModelsFolder()}
                className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 shrink-0"
                title={t('settings.openModelsFolder', { defaultValue: 'Open models folder' })}
              >
                <FolderOpen size={13} />
                <span>{t('settings.openBtn', { defaultValue: 'Open' })}</span>
              </button>
            </div>
          }
        />
      </SettingSection>
    </div>
  );
};
