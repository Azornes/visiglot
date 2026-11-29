import React, { useRef, useState } from 'react';
import { CheckCircle2, Download, ShieldAlert, Upload, XCircle } from 'lucide-react';
import { useTranslation } from '../../../i18n';
import {
  LanguageSettingsSection,
  SettingRow,
  SettingSection,
} from '../../../shared-ui';
import type { SupportedLocale } from '../../../shared-ui';
import type { AppSettings } from '../../../types';
import { ModelFoldersControl } from '../ModelFoldersControl';

export interface BackupFeedbackState {
  type: 'success' | 'error';
  message: string;
}

export interface BackupExportOptions {
  includeSecrets: boolean;
  includeGameProfiles: boolean;
  includeTranslationMemory: boolean;
  includeHistory: boolean;
}

export interface GeneralSettingsTabProps {
  selectedLang: SupportedLocale;
  onLanguageChange: (lang: SupportedLocale) => void;
  globalModelsDir: string;
  onGlobalModelsDirChange: (dir: string) => void;
  extraModelsDirs: string[];
  onExtraModelsDirsChange: (dirs: string[]) => void;
  huggingfaceCacheDir: string;
  onHuggingfaceCacheDirChange: (dir: string) => void;
  uiSettings?: AppSettings['ui'];
  onUpdateUiSetting?: <K extends keyof AppSettings['ui']>(
    field: K,
    value: AppSettings['ui'][K]
  ) => void;
  onExportProfile?: (options: BackupExportOptions) => BackupFeedbackState;
  onImportProfileJson?: (rawJson: string) => Promise<BackupFeedbackState>;
}

export const GeneralSettingsTab: React.FC<GeneralSettingsTabProps> = ({
  selectedLang,
  onLanguageChange,
  globalModelsDir,
  onGlobalModelsDirChange,
  extraModelsDirs,
  onExtraModelsDirsChange,
  huggingfaceCacheDir,
  onHuggingfaceCacheDirChange,
  uiSettings,
  onUpdateUiSetting,
  onExportProfile,
  onImportProfileJson,
}) => {
  const { t } = useTranslation();
  const [includeSecretsInExport, setIncludeSecretsInExport] = useState(false);
  const [includeGameProfiles, setIncludeGameProfiles] = useState(true);
  const [includeTranslationMemory, setIncludeTranslationMemory] = useState(true);
  const [includeHistory, setIncludeHistory] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState<BackupFeedbackState | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExportClick = () => {
    if (!onExportProfile) return;
    const result = onExportProfile({
      includeSecrets: includeSecretsInExport,
      includeGameProfiles,
      includeTranslationMemory,
      includeHistory,
    });
    setBackupFeedback(result);
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportProfileJson) return;
    setIsImporting(true);
    try {
      const rawJson = await file.text();
      const result = await onImportProfileJson(rawJson);
      setBackupFeedback(result);
    } catch (err) {
      setBackupFeedback({
        type: 'error',
        message: t('settings.backupImportErrorGeneric', { error: String(err) }),
      });
    } finally {
      setIsImporting(false);
    }
  };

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
            <label className="switch">
              <input
                type="checkbox"
                className="switch-input"
                checked={Boolean(uiSettings?.autostart_enabled)}
                onChange={(e) => onUpdateUiSetting?.('autostart_enabled', e.target.checked)}
              />
              <span className="switch-track" />
            </label>
          }
        />

        <SettingRow
          label={t('settings.startMinimized', { defaultValue: 'Start minimized in tray' })}
          description={t('settings.startMinimizedDesc', {
            defaultValue: 'Launch directly into the system tray without showing the main window on startup',
          })}
          control={
            <label className="switch">
              <input
                type="checkbox"
                className="switch-input"
                checked={Boolean(uiSettings?.start_minimized)}
                onChange={(e) => onUpdateUiSetting?.('start_minimized', e.target.checked)}
              />
              <span className="switch-track" />
            </label>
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
                checked={Boolean(uiSettings?.default_full_window)}
                onChange={(e) => onUpdateUiSetting?.('default_full_window', e.target.checked)}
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
                checked={uiSettings?.minimize_to_tray ?? true}
                onChange={(e) => onUpdateUiSetting?.('minimize_to_tray', e.target.checked)}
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
                checked={uiSettings?.confirm_before_exit ?? true}
                onChange={(e) => onUpdateUiSetting?.('confirm_before_exit', e.target.checked)}
              />
              <span className="switch-track" />
            </label>
          }
        />
      </SettingSection>

      <SettingSection
        title={t('settings.modelsStorageSection', { defaultValue: 'AI Models & Local Storage' })}
      >
        <ModelFoldersControl
          globalModelsDir={globalModelsDir}
          extraModelsDirs={extraModelsDirs}
          huggingfaceCacheDir={huggingfaceCacheDir}
          onGlobalModelsDirChange={onGlobalModelsDirChange}
          onExtraModelsDirsChange={onExtraModelsDirsChange}
          onHuggingfaceCacheDirChange={onHuggingfaceCacheDirChange}
        />
      </SettingSection>

      {onExportProfile && onImportProfileJson && (
        <SettingSection title={t('settings.backupSectionTitle')}>
          <SettingRow
            label={t('settings.backupScopeLabel')}
            description={t('settings.backupScopeDesc')}
            control={
              <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--fg)]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="settings-backup-include-profiles"
                    checked={includeGameProfiles}
                    onChange={(e) => setIncludeGameProfiles(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>{t('settings.backupScopeGameProfiles')}</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="settings-backup-include-tm"
                    checked={includeTranslationMemory}
                    onChange={(e) => setIncludeTranslationMemory(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>{t('settings.backupScopeTm')}</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="settings-backup-include-history"
                    checked={includeHistory}
                    onChange={(e) => setIncludeHistory(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>{t('settings.backupScopeHistory')}</span>
                </label>
              </div>
            }
          />

          <SettingRow
            label={t('settings.backupIncludeSecretsLabel')}
            description={t('settings.backupIncludeSecretsDesc')}
            control={
              <label className="switch">
                <input
                  type="checkbox"
                  data-testid="settings-backup-include-secrets"
                  className="switch-input"
                  checked={includeSecretsInExport}
                  onChange={(e) => setIncludeSecretsInExport(e.target.checked)}
                />
                <span className="switch-track" />
              </label>
            }
          />

          <SettingRow
            label={t('settings.backupTransferLabel')}
            description={t('settings.backupTransferDesc')}
            control={
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  data-testid="settings-export-profile-btn"
                  onClick={handleExportClick}
                  className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Download size={13} />
                  <span>{t('settings.backupExportBtn')}</span>
                </button>
                <button
                  type="button"
                  data-testid="settings-import-profile-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isImporting}
                  className="btn-primary !py-1.5 !px-3 text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload size={13} />
                  <span>
                    {isImporting ? t('settings.backupImportingBtn') : t('settings.backupImportBtn')}
                  </span>
                </button>
                <input
                  ref={fileInputRef}
                  data-testid="settings-import-profile-input"
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={handleImportFileChange}
                />
              </div>
            }
          />

          {includeSecretsInExport && (
            <div className="px-4 py-2.5 border-t border-[var(--border)]/35 bg-amber-500/10 text-amber-300 text-[11px] flex items-center gap-2">
              <ShieldAlert size={14} className="shrink-0" />
              <span>{t('settings.backupSecretsWarning')}</span>
            </div>
          )}

          {backupFeedback && (
            <div
              data-testid="settings-backup-feedback"
              className={`px-4 py-3 border-t border-[var(--border)]/35 text-xs flex items-center gap-2 ${
                backupFeedback.type === 'success'
                  ? 'bg-emerald-500/10 text-emerald-300'
                  : 'bg-rose-500/10 text-rose-300'
              }`}
            >
              {backupFeedback.type === 'success' ? (
                <CheckCircle2 size={14} className="shrink-0" />
              ) : (
                <XCircle size={14} className="shrink-0" />
              )}
              <span>{backupFeedback.message}</span>
            </div>
          )}
        </SettingSection>
      )}
    </div>
  );
};
