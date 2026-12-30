import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Download, HardDrive, Plug, ShieldAlert, Upload, XCircle } from 'lucide-react';
import { useTranslation } from '../../../i18n';
import { api } from '../../../api/tauri';
import { logger } from '../../../services/logger';
import {
  LanguageSettingsSection,
  SettingRow,
  SettingSection,
  Switch,
} from '../../../shared-ui';
import type { SupportedLocale } from '../../../shared-ui';
import type { AppSettings, LiveMcpBridgeStatus } from '../../../types';
import { takeSelectedInputFile } from '../../../utils/download';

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
  uiSettings?: AppSettings['ui'];
  onUpdateUiSetting?: <K extends keyof AppSettings['ui']>(
    field: K,
    value: AppSettings['ui'][K]
  ) => void;
  onOpenModelCenter?: () => void;
  onExportProfile?: (options: BackupExportOptions) => BackupFeedbackState;
  onImportProfileJson?: (rawJson: string) => Promise<BackupFeedbackState>;
}

export const GeneralSettingsTab: React.FC<GeneralSettingsTabProps> = ({
  selectedLang,
  onLanguageChange,
  uiSettings,
  onUpdateUiSetting,
  onOpenModelCenter,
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
  const [mcpStatus, setMcpStatus] = useState<LiveMcpBridgeStatus>({ running: false, host: '127.0.0.1' });
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void api
      .getLiveMcpBridgeStatus()
      .then((s) => {
        if (s && typeof s.running === 'boolean') {
          setMcpStatus(s);
        }
      })
      .catch(() => {});
  }, []);

  const handleToggleMcpBridge = async () => {
    setMcpBusy(true);
    setMcpError(null);
    try {
      const next = mcpStatus.running
        ? await api.stopLiveMcpBridge()
        : await api.startLiveMcpBridge();
      setMcpStatus(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('Settings', 'Failed to toggle Live MCP bridge', err);
      setMcpError(msg);
    } finally {
      setMcpBusy(false);
    }
  };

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
    const file = takeSelectedInputFile(e);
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
            defaultValue: 'Interface language, startup options, and profile backup.',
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
            <Switch
              checked={Boolean(uiSettings?.autostart_enabled)}
              ariaLabel={t('settings.launchAtLogin', { defaultValue: 'Launch at login' })}
              onChange={(checked) => onUpdateUiSetting?.('autostart_enabled', checked)}
            />
          }
        />

        <SettingRow
          label={t('settings.startMinimized', { defaultValue: 'Start minimized in tray' })}
          description={t('settings.startMinimizedDesc', {
            defaultValue: 'Launch directly into the system tray without showing the main window on startup',
          })}
          control={
            <Switch
              checked={Boolean(uiSettings?.start_minimized)}
              ariaLabel={t('settings.startMinimized', { defaultValue: 'Start minimized in tray' })}
              onChange={(checked) => onUpdateUiSetting?.('start_minimized', checked)}
            />
          }
        />

        <SettingRow
          label={t('settings.defaultFullView', { defaultValue: 'Default full window' })}
          description={t('settings.defaultFullViewDesc', {
            defaultValue: 'Open the application in full window mode on startup',
          })}
          control={
            <Switch
              checked={Boolean(uiSettings?.default_full_window)}
              ariaLabel={t('settings.defaultFullView', { defaultValue: 'Default full window' })}
              onChange={(checked) => onUpdateUiSetting?.('default_full_window', checked)}
            />
          }
        />

        <SettingRow
          label={t('settings.systemTray', { defaultValue: 'System tray' })}
          description={t('settings.systemTrayDesc', {
            defaultValue: 'Minimize the application to the system tray when clicking the close button',
          })}
          control={
            <Switch
              checked={uiSettings?.minimize_to_tray ?? true}
              ariaLabel={t('settings.systemTray', { defaultValue: 'System tray' })}
              onChange={(checked) => onUpdateUiSetting?.('minimize_to_tray', checked)}
            />
          }
        />

        <SettingRow
          label={t('settings.confirmBeforeExit', { defaultValue: 'Confirm before exiting' })}
          description={t('settings.confirmBeforeExitDesc', {
            defaultValue:
              'Warn if closing the window would interrupt an active OCR or subtitle translation task',
          })}
          control={
            <Switch
              checked={uiSettings?.confirm_before_exit ?? true}
              ariaLabel={t('settings.confirmBeforeExit', { defaultValue: 'Confirm before exiting' })}
              onChange={(checked) => onUpdateUiSetting?.('confirm_before_exit', checked)}
            />
          }
        />

        <SettingRow
          label={t('settings.offlineModeLabel', { defaultValue: 'Offline mode (block HF downloads)' })}
          description={t('settings.offlineModeDesc', {
            defaultValue: 'Prevent runtime model downloads (mirrors HF_HUB_OFFLINE=1) for air-gapped or zero-telemetry use',
          })}
          control={
            <span data-testid="settings-offline-mode-toggle">
              <Switch
                checked={Boolean(uiSettings?.offline_mode)}
                ariaLabel={t('settings.offlineModeLabel', { defaultValue: 'Offline mode (block HF downloads)' })}
                onChange={(checked) => onUpdateUiSetting?.('offline_mode', checked)}
              />
            </span>
          }
        />

        <SettingRow
          label={t('settings.liveMcpBridgeLabel', { defaultValue: 'Live MCP bridge (127.0.0.1)' })}
          description={
            mcpStatus.running && mcpStatus.port
              ? t('settings.liveMcpBridgeRunningDesc', {
                  port: mcpStatus.port,
                  defaultValue: 'Listening on 127.0.0.1:{{port}} with bearer token in mcp-live.json',
                })
              : t('settings.liveMcpBridgeDesc', {
                  defaultValue: 'Allow scripts/visiglot-mcp.mjs to restart audio.cpp and regenerate segments in the running app',
                })
          }
          control={
            <div className="flex flex-col items-end gap-1">
              <button
                type="button"
                data-testid="settings-live-mcp-toggle-btn"
                disabled={mcpBusy}
                onClick={() => void handleToggleMcpBridge()}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs !py-1.5 !px-3 disabled:opacity-50"
              >
                <Plug size={13} />
                <span>
                  {mcpStatus.running
                    ? t('settings.liveMcpBridgeStop', { defaultValue: 'Stop bridge' })
                    : t('settings.liveMcpBridgeStart', { defaultValue: 'Start bridge' })}
                </span>
              </button>
              {mcpError && (
                <span role="alert" className="text-[11px] text-[var(--c-errored)] max-w-[260px] text-end">
                  {mcpError}
                </span>
              )}
            </div>
          }
        />

        {onOpenModelCenter && (
          <SettingRow
            label={t('settings.modelsStorageSection', { defaultValue: 'AI Models & Local Storage' })}
            description={t('settings.generalModelsStorageShortcutDesc')}
            control={
              <button
                type="button"
                onClick={onOpenModelCenter}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs !py-1.5 !px-3"
              >
                <HardDrive size={13} />
                <span>{t('settings.openModelCenterBtn')}</span>
                <ArrowRight size={12} />
              </button>
            }
          />
        )}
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
              <span data-testid="settings-backup-include-secrets" className="inline-flex">
                <Switch
                  checked={includeSecretsInExport}
                  ariaLabel={t('settings.backupIncludeSecretsLabel')}
                  onChange={setIncludeSecretsInExport}
                />
              </span>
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
