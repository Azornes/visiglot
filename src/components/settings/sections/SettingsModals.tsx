import { Suspense } from 'react';
import type { AppSettings } from '../../../types';
import type { LanguagePreset } from '../../../utils/languages';
import { api } from '../../../api/tauri';
import { LogViewerModal } from '../../../shared-ui';
import {
  LanguagePresetsModal,
  OnboardingModal,
  ScaffoldPluginModal,
  VISIGLOT_APP_VERSION,
  WhatsNewModal,
} from './settingsTabLoaders';

export interface SettingsModalsProps {
  formData: AppSettings;
  languagePresets: LanguagePreset[];
  showLanguagePresetsModal: boolean;
  onCloseLanguagePresetsModal: () => void;
  onSelectLanguagePreset: (preset: LanguagePreset) => void;
  showScaffoldModal: boolean;
  onCloseScaffoldModal: () => void;
  onScaffoldSuccess: () => void;
  isPluginLogViewerOpen: boolean;
  pluginLogsFilter: string;
  onClosePluginLogViewer: () => void;
  showOnboardingModal: boolean;
  onCloseOnboardingModal: () => void;
  onApplySettingsPatch: (patch: Partial<AppSettings>) => Promise<void>;
  showWhatsNewModal: boolean;
  onCloseWhatsNewModal: () => void;
}

export function SettingsModals({
  formData,
  languagePresets,
  showLanguagePresetsModal,
  onCloseLanguagePresetsModal,
  onSelectLanguagePreset,
  showScaffoldModal,
  onCloseScaffoldModal,
  onScaffoldSuccess,
  isPluginLogViewerOpen,
  pluginLogsFilter,
  onClosePluginLogViewer,
  showOnboardingModal,
  onCloseOnboardingModal,
  onApplySettingsPatch,
  showWhatsNewModal,
  onCloseWhatsNewModal,
}: SettingsModalsProps) {
  return (
    <>
      {showLanguagePresetsModal && (
        <Suspense fallback={null}>
          <LanguagePresetsModal
            isOpen={showLanguagePresetsModal}
            onClose={onCloseLanguagePresetsModal}
            currentFrom={formData.translation.source_language}
            currentTo={formData.translation.target_language}
            presets={languagePresets}
            onSelectPreset={onSelectLanguagePreset}
          />
        </Suspense>
      )}

      {showScaffoldModal && (
        <Suspense fallback={null}>
          <ScaffoldPluginModal
            isOpen={showScaffoldModal}
            onClose={onCloseScaffoldModal}
            onSuccess={onScaffoldSuccess}
          />
        </Suspense>
      )}

      {isPluginLogViewerOpen && (
        <LogViewerModal
          isOpen={isPluginLogViewerOpen}
          onClose={onClosePluginLogViewer}
          initialSearchQuery={pluginLogsFilter}
          exportFilePrefix="visiglot"
          onLoadDiagnostics={() => api.getSystemDiagnostics()}
          onLoadBackendLogs={() => api.getRecentBackendLogs(500)}
          onOpenLogsFolder={async () => {
            await api.openLogsFolder();
          }}
        />
      )}

      {showOnboardingModal && (
        <Suspense fallback={null}>
          <OnboardingModal
            isOpen={showOnboardingModal}
            settings={formData}
            onSavePatch={onApplySettingsPatch}
            onClose={onCloseOnboardingModal}
          />
        </Suspense>
      )}

      {showWhatsNewModal && (
        <Suspense fallback={null}>
          <WhatsNewModal
            isOpen={showWhatsNewModal}
            appVersion={VISIGLOT_APP_VERSION}
            onClose={onCloseWhatsNewModal}
          />
        </Suspense>
      )}
    </>
  );
}
