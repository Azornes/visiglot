import { useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { TFunction } from 'i18next';
import type { AppSettings, HistoryItem } from '../../../types';
import type { BackupExportOptions, BackupFeedbackState } from '../tabs/GeneralSettingsTab';
import { api } from '../../../api/tauri';
import { logger } from '../../../services/logger';
import { soundEffects } from '../../../shared-ui';
import { downloadTextFile } from '../../../utils/download';
import { saveLanguagePresets, type LanguagePreset } from '../../../utils/languages';
import { loadGameProfiles, saveGameProfiles, upsertGameProfile } from '../../../utils/gameProfiles';
import { translationMemory } from '../../../utils/translationMemory';
import { serializeSettingsBackup, parseAndMergeSettingsBackup } from '../../../utils/settingsBackup';
import { applyThemeToDom } from '../../../utils/themeEngine';

interface UseSettingsBackupParams {
  formData: AppSettings;
  setFormData: Dispatch<SetStateAction<AppSettings>>;
  history?: HistoryItem[];
  languagePresets: LanguagePreset[];
  setLanguagePresets: Dispatch<SetStateAction<LanguagePreset[]>>;
  onUpdateSettings: (settings: AppSettings) => void;
  onImportHistoryItems?: (items: HistoryItem[]) => void;
  onSyncUiRef: (ui: AppSettings['ui']) => void;
  t: TFunction;
}

export function useSettingsBackup({
  formData,
  setFormData,
  history,
  languagePresets,
  setLanguagePresets,
  onUpdateSettings,
  onImportHistoryItems,
  onSyncUiRef,
  t,
}: UseSettingsBackupParams) {
  const handleExportProfile = useCallback(
    (options: BackupExportOptions): BackupFeedbackState => {
      try {
        const gameProfiles = options.includeGameProfiles ? loadGameProfiles() : undefined;
        const tmEntries = options.includeTranslationMemory
          ? translationMemory.exportEntries()
          : undefined;
        const historyItems = options.includeHistory && history ? history : undefined;

        const result = serializeSettingsBackup(formData, {
          includeSecrets: options.includeSecrets,
          languagePresets,
          gameProfiles,
          translationMemory: tmEntries,
          history: historyItems,
        });
        const dateTag = new Date().toISOString().slice(0, 10);
        const suffix = options.includeSecrets ? 'with-secrets' : 'safe';
        downloadTextFile(
          result.json,
          `visiglot-backup-${dateTag}-${suffix}.json`,
          'application/json'
        );
        soundEffects.playSuccessChime();
        logger.info(
          'Settings',
          `Exported v2 profile backup (redactedSecrets=${result.redactedSecrets}, profiles=${gameProfiles?.length ?? 0}, tm=${tmEntries?.length ?? 0}, history=${historyItems?.length ?? 0})`
        );
        return {
          type: 'success',
          message: options.includeSecrets
            ? t('settings.backupExportSuccessWithSecrets')
            : t('settings.backupExportSuccessRedacted', { count: result.redactedCount }),
        };
      } catch (err) {
        soundEffects.playErrorTone();
        logger.error('Settings', 'Failed to export profile backup', err);
        return {
          type: 'error',
          message: t('settings.backupExportError', { error: String(err) }),
        };
      }
    },
    [formData, history, languagePresets, t]
  );

  const handleImportProfileJson = useCallback(
    async (rawJson: string): Promise<BackupFeedbackState> => {
      try {
        const parsed = parseAndMergeSettingsBackup(rawJson, formData, {
          preserveExistingSecrets: true,
        });

        await api.saveSettings(parsed.settings);
        setFormData(parsed.settings);
        onUpdateSettings(parsed.settings);

        if (parsed.settings.ui) {
          applyThemeToDom(parsed.settings.ui);
          onSyncUiRef(parsed.settings.ui);
          const zoomVal = parseFloat(parsed.settings.ui.scaling || '100%');
          document.documentElement.style.zoom =
            !isNaN(zoomVal) && zoomVal >= 50 && zoomVal <= 250 ? `${zoomVal / 100}` : '1';
        }

        if (parsed.languagePresets && parsed.languagePresets.length > 0) {
          saveLanguagePresets(parsed.languagePresets);
          setLanguagePresets(parsed.languagePresets);
        }

        let importedProfilesCount = 0;
        if (parsed.gameProfiles && parsed.gameProfiles.length > 0) {
          let mergedProfiles = loadGameProfiles();
          for (const prof of parsed.gameProfiles) {
            mergedProfiles = upsertGameProfile(mergedProfiles, prof);
          }
          saveGameProfiles(mergedProfiles);
          importedProfilesCount = parsed.gameProfiles.length;
        }

        let importedTmCount = 0;
        if (parsed.translationMemory && parsed.translationMemory.length > 0) {
          importedTmCount = translationMemory.importEntries(parsed.translationMemory);
        }

        let importedHistoryCount = 0;
        if (parsed.history && parsed.history.length > 0 && onImportHistoryItems) {
          onImportHistoryItems(parsed.history);
          importedHistoryCount = parsed.history.length;
        }

        soundEffects.playSuccessChime();
        logger.info(
          'Settings',
          `Imported profile backup v${parsed.schemaVersion} (sections=${parsed.importedSections.join(',')}, profiles=${importedProfilesCount}, tm=${importedTmCount}, history=${importedHistoryCount}, preservedSecrets=${parsed.preservedSecretsCount})`
        );
        return {
          type: 'success',
          message:
            importedProfilesCount > 0 || importedTmCount > 0 || importedHistoryCount > 0
              ? t('settings.backupImportSuccessV2', {
                  sections: parsed.importedSections.length,
                  profiles: importedProfilesCount,
                  tm: importedTmCount,
                  history: importedHistoryCount,
                  secrets: parsed.preservedSecretsCount,
                })
              : t('settings.backupImportSuccess', {
                  sections: parsed.importedSections.length,
                  presets: parsed.languagePresets?.length ?? 0,
                  secrets: parsed.preservedSecretsCount,
                }),
        };
      } catch (err) {
        soundEffects.playErrorTone();
        const code = err instanceof Error ? err.message : String(err);
        logger.error('Settings', 'Failed to import profile backup', err);
        if (code === 'INVALID_JSON') {
          return { type: 'error', message: t('settings.backupImportErrorInvalidJson') };
        }
        if (
          code === 'INVALID_BACKUP_FORMAT' ||
          code === 'UNRECOGNIZED_BACKUP_PAYLOAD' ||
          code === 'EMPTY_BACKUP_PAYLOAD'
        ) {
          return { type: 'error', message: t('settings.backupImportErrorInvalidFormat') };
        }
        return {
          type: 'error',
          message: t('settings.backupImportErrorGeneric', { error: code }),
        };
      }
    },
    [formData, onImportHistoryItems, onSyncUiRef, onUpdateSettings, setFormData, setLanguagePresets, t]
  );

  return {
    handleExportProfile,
    handleImportProfileJson,
  };
}
