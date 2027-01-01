import type { Dispatch, ReactNode, SetStateAction } from 'react';
import {
  Bell,
  Camera,
  Download,
  Info,
  Keyboard,
  Loader2,
  Mic,
  RefreshCw,
  RotateCw,
  Sparkles,
  Square,
} from 'lucide-react';
import type { TFunction } from 'i18next';
import type { SupportedLocale } from '../../../i18n';
import type {
  AppSettings,
  DynamicExtensionInfo,
  ModelDownloadProgress,
  ModelStatus,
  NativePluginInfo,
  PluginTestResult,
  PluginUpdateInfo,
  SystemFontFamily,
} from '../../../types';
import type { AudioInputDevice, EdgeModelStatus } from '../../../utils/audioRecorder';
import type { SearchableSelectGroup } from '../../common/SearchableSelect';
import type { LanguagePreset } from '../../../utils/languages';
import type { SettingsSectionKey } from '../../../utils/settings';
import type { PluginSubTabId, SettingsTabId } from '../../../utils/tabHistory';
import type { UnifiedPluginItem } from '../settingsPluginMetadata';
import type { TestFeedbackState } from '../engineTestHelpers';
import type { RenderActiveEngineCardArgs } from '../settingsSharedHelpers';
import type {
  BackupExportOptions,
  BackupFeedbackState,
} from '../tabs/GeneralSettingsTab';
import type { PluginsSettingsTabProps } from '../tabs/PluginsSettingsTab';
import type { SettingsUpdateCheckState } from '../hooks/useSettingsUpdater';
import {
  AboutSettingsSection,
  AppearanceSettingsSection,
  DiagnosticsSettingsSection,
  HotkeysSettingsSection,
  KeepAliveTabPanel,
  SHARED_UI_METADATA,
  SettingRow,
  SettingSection,
  Switch,
  soundEffects,
} from '../../../shared-ui';
import { AppLogo } from '../../common/AppLogo';
import { api } from '../../../api/tauri';
import { logger } from '../../../services/logger';
import {
  GeneralSettingsTab,
  LlmSettingsTab,
  ModelCenterTab,
  OcrSettingsTab,
  PluginsSettingsTab,
  SpeechSettingsTab,
  SubtitlesSettingsTab,
  TranslationSettingsTab,
  TtsSettingsTab,
  VISIGLOT_APP_VERSION,
} from './settingsTabLoaders';

interface HandyHotkeyFeedback {
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface SettingsTabRendererProps {
  t: TFunction;
  formData: AppSettings;
  setFormData: Dispatch<SetStateAction<AppSettings>>;
  onUpdateSettings: (settings: AppSettings) => void;
  visitedSettingsTabs: ReadonlySet<SettingsTabId>;
  renderedSettingsTab: SettingsTabId;
  tabFallback: ReactNode;
  tabSubTabs: Partial<Record<SettingsTabId, string>>;
  setTabSubTabs: Dispatch<SetStateAction<Partial<Record<SettingsTabId, string>>>>;
  selectedLang: SupportedLocale;
  handleLanguageChange: (newLocale: string) => Promise<void>;
  systemFontFamilies: SystemFontFamily[];
  handleAppearanceUiChange: (nextUi: AppSettings['ui']) => void;
  updateSetting: <S extends SettingsSectionKey, K extends keyof AppSettings[S]>(
    section: S,
    key: K,
    value: AppSettings[S][K]
  ) => void;
  updateSection: <S extends SettingsSectionKey>(section: S, patch: Partial<AppSettings[S]>) => void;
  navigateSettingsView: (next: {
    settingsTab?: SettingsTabId;
    pluginSubTab?: PluginSubTabId;
    selectedPluginKey?: string | null;
    selectedPluginName?: string | null;
  }) => void;
  navigateToPluginSettings: (pluginIdOrQuery: string) => void;
  handleExportProfile: (options: BackupExportOptions) => BackupFeedbackState;
  handleImportProfileJson: (rawJson: string) => Promise<BackupFeedbackState>;
  isCapturingHandyHotkey: 'primary' | 'post_process' | null;
  handyHotkeyFeedback: HandyHotkeyFeedback | null;
  handleCaptureHandyHotkey: (target?: 'primary' | 'post_process') => Promise<void>;
  ocrSelectGroups: SearchableSelectGroup[];
  speechSelectGroups: SearchableSelectGroup[];
  ttsSelectGroups: SearchableSelectGroup[];
  llmPresetSelectGroups: SearchableSelectGroup[];
  dynamicOcrEngines: DynamicExtensionInfo[];
  dynamicTranslators: DynamicExtensionInfo[];
  nativeTranslatorPlugins: NativePluginInfo[];
  languagePresets: LanguagePreset[];
  normalizedTranslationProvider: string;
  modelStatuses: Record<string, ModelStatus | null>;
  modelDownloading: Record<string, boolean>;
  modelProgresses: Record<string, ModelDownloadProgress | null>;
  modelDownloadFeedback: Record<
    string,
    { type: 'success' | 'error'; title: string; message: string } | null
  >;
  testFilterInput: string;
  testFilterOutput: string;
  setTestFilterInput: (value: string) => void;
  renderActiveEngineCard: (args: RenderActiveEngineCardArgs) => ReactNode;
  handleDownloadModel: (engine: string, modelId: string) => void;
  onOpenLanguagePresets: () => void;
  fetchingModels: boolean;
  llmTesting: boolean;
  llmTestResult: {
    success: boolean;
    latency_ms: number;
    reply: string;
    error?: string | null;
  } | null;
  availableModels: string[];
  handleSwitchLlmProvider: (newPreset: string) => void;
  handleResetLlmProvider: (preset?: string) => void;
  handleFetchLlmModels: () => Promise<void>;
  handleTestLlmConnection: () => Promise<void>;
  audioDevices: AudioInputDevice[];
  isLoadingDevices: boolean;
  refreshAudioDevices: () => void;
  edgeModelStatus: EdgeModelStatus | null;
  isCheckingEdgeModel: boolean;
  isInstallingEdgeModel: boolean;
  edgeModelFeedback: string | null;
  handleCheckEdgeModel: () => void;
  handleInstallEdgeModel: () => void;
  isTestingMic: boolean;
  micVolume: number;
  handleToggleMicTest: () => void;
  isTestingStt: boolean;
  sttTestSeconds: number;
  handleToggleSttTest: () => void;
  sttFeedback: TestFeedbackState | null;
  systemVoices: SpeechSynthesisVoice[];
  refreshSystemVoices: () => void;
  allPluginItems: UnifiedPluginItem[];
  ttsTestText: string;
  setTtsTestText: (value: string) => void;
  isTestingTts: boolean;
  handleToggleTtsTest: () => void;
  ttsFeedback: TestFeedbackState | null;
  pluginSubTab: PluginSubTabId;
  activePluginDetail: UnifiedPluginItem | null;
  pluginUpdates: PluginUpdateInfo[];
  isCheckingUpdates: boolean;
  updatingPluginId: string | null;
  testingPluginId: string | null;
  pluginTestResults: Record<string, PluginTestResult>;
  setPluginTestResults: Dispatch<SetStateAction<Record<string, PluginTestResult>>>;
  isTestingAll: boolean;
  isReloadingNative: boolean;
  isReloadingPlugins: boolean;
  isReloadingOcr: boolean;
  pluginsAlertMessage: string | null;
  getPluginReadiness: PluginsSettingsTabProps['getPluginReadiness'];
  getMethodIcon: PluginsSettingsTabProps['getMethodIcon'];
  handleReloadNativePlugins: () => void;
  handleReloadPlugins: () => void;
  handleReloadOcr: () => void;
  handleCheckPluginUpdates: () => void;
  handleUpdateSinglePlugin: PluginsSettingsTabProps['onUpdateSinglePlugin'];
  handleTestPluginHealth: PluginsSettingsTabProps['onTestPluginHealth'];
  handleTestAllPlugins: () => void;
  handleExportBundle: PluginsSettingsTabProps['onExportBundle'];
  onOpenPluginLogs: (pluginId: string) => void;
  onOpenScaffoldModal: () => void;
  onOpenLogViewer?: () => void;
  handleReset: () => void;
  onOpenOnboardingModal: () => void;
  onOpenWhatsNewModal: () => void;
  updateCheckState: SettingsUpdateCheckState;
  handleCheckAppUpdate: () => Promise<void>;
  handleInstallAppUpdate: () => Promise<void>;
  handleDownloadAppUpdate: () => Promise<void>;
  handleRestartToApplyUpdate: () => Promise<void>;
  handleApplySettingsPatch: (patch: Partial<AppSettings>) => Promise<void>;
}

export function SettingsTabRenderer({
  t,
  formData,
  setFormData,
  onUpdateSettings,
  visitedSettingsTabs,
  renderedSettingsTab,
  tabFallback,
  tabSubTabs,
  setTabSubTabs,
  selectedLang,
  handleLanguageChange,
  systemFontFamilies,
  handleAppearanceUiChange,
  updateSetting,
  updateSection,
  navigateSettingsView,
  navigateToPluginSettings,
  handleExportProfile,
  handleImportProfileJson,
  isCapturingHandyHotkey,
  handyHotkeyFeedback,
  handleCaptureHandyHotkey,
  ocrSelectGroups,
  speechSelectGroups,
  ttsSelectGroups,
  llmPresetSelectGroups,
  dynamicOcrEngines,
  dynamicTranslators,
  nativeTranslatorPlugins,
  languagePresets,
  normalizedTranslationProvider,
  modelStatuses,
  modelDownloading,
  modelProgresses,
  modelDownloadFeedback,
  testFilterInput,
  testFilterOutput,
  setTestFilterInput,
  renderActiveEngineCard,
  handleDownloadModel,
  onOpenLanguagePresets,
  fetchingModels,
  llmTesting,
  llmTestResult,
  availableModels,
  handleSwitchLlmProvider,
  handleResetLlmProvider,
  handleFetchLlmModels,
  handleTestLlmConnection,
  audioDevices,
  isLoadingDevices,
  refreshAudioDevices,
  edgeModelStatus,
  isCheckingEdgeModel,
  isInstallingEdgeModel,
  edgeModelFeedback,
  handleCheckEdgeModel,
  handleInstallEdgeModel,
  isTestingMic,
  micVolume,
  handleToggleMicTest,
  isTestingStt,
  sttTestSeconds,
  handleToggleSttTest,
  sttFeedback,
  systemVoices,
  refreshSystemVoices,
  allPluginItems,
  ttsTestText,
  setTtsTestText,
  isTestingTts,
  handleToggleTtsTest,
  ttsFeedback,
  pluginSubTab,
  activePluginDetail,
  pluginUpdates,
  isCheckingUpdates,
  updatingPluginId,
  testingPluginId,
  pluginTestResults,
  setPluginTestResults,
  isTestingAll,
  isReloadingNative,
  isReloadingPlugins,
  isReloadingOcr,
  pluginsAlertMessage,
  getPluginReadiness,
  getMethodIcon,
  handleReloadNativePlugins,
  handleReloadPlugins,
  handleReloadOcr,
  handleCheckPluginUpdates,
  handleUpdateSinglePlugin,
  handleTestPluginHealth,
  handleTestAllPlugins,
  handleExportBundle,
  onOpenPluginLogs,
  onOpenScaffoldModal,
  onOpenLogViewer,
  handleReset,
  onOpenOnboardingModal,
  onOpenWhatsNewModal,
  updateCheckState,
  handleCheckAppUpdate,
  handleInstallAppUpdate,
  handleDownloadAppUpdate,
  handleRestartToApplyUpdate,
  handleApplySettingsPatch,
}: SettingsTabRendererProps) {
  return (
    <>
      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('general')}
        active={renderedSettingsTab === 'general'}
        fallback={tabFallback}
      >
        <GeneralSettingsTab
          selectedLang={selectedLang}
          onLanguageChange={handleLanguageChange}
          uiSettings={formData.ui}
          onUpdateUiSetting={(field, val) => updateSetting('ui', field, val)}
          onOpenModelCenter={() => navigateSettingsView({ settingsTab: 'models' })}
          onExportProfile={handleExportProfile}
          onImportProfileJson={handleImportProfileJson}
        />
      </KeepAliveTabPanel>

      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('appearance')}
        active={renderedSettingsTab === 'appearance'}
        useSuspense={false}
      >
        <AppearanceSettingsSection
          ui={formData.ui}
          onChange={handleAppearanceUiChange}
          systemFontFamilies={systemFontFamilies}
          defaultPresetId="coral"
          extraAdvancedCards={
            <div className="chatgpt-card">
              <div className="chatgpt-setting-row">
                <div>
                  <div className="text-sm font-medium text-[var(--fg-heading)]">
                    {t('settings.audioCuesTitle')}
                  </div>
                  <div className="text-xs text-[var(--fg-dim)] mt-0.5">
                    {t('settings.audioCuesDesc')}
                  </div>
                </div>
                <Switch
                  checked={formData.ui.sound_cues_enabled ?? true}
                  ariaLabel={t('settings.audioCuesTitle')}
                  onChange={(checked) => updateSetting('ui', 'sound_cues_enabled', checked)}
                />
              </div>

              {(formData.ui.sound_cues_enabled ?? true) && (
                <div className="px-4 py-2.5 flex items-center gap-2 flex-wrap border-t border-[var(--border)]/35 bg-[var(--control-bg)]/20">
                  <span className="text-[11px] text-[var(--fg-dim)] mr-1">
                    {t('settings.audioCuesTestLabel')}
                  </span>
                  <button
                    type="button"
                    onClick={() => soundEffects.playShutterSound()}
                    className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Camera size={13} className="shrink-0" />
                    <span>{t('settings.audioCueShutter')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => soundEffects.playSuccessChime()}
                    className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Bell size={13} className="shrink-0" />
                    <span>{t('settings.audioCueSuccess')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => soundEffects.playRecordStart()}
                    className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Mic size={13} className="shrink-0" />
                    <span>{t('settings.audioCueDictationStart')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => soundEffects.playRecordStop()}
                    className="px-2.5 py-1 text-xs rounded-md bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Square size={13} className="shrink-0" />
                    <span>{t('settings.audioCueDictationStop')}</span>
                  </button>
                </div>
              )}
            </div>
          }
        />
      </KeepAliveTabPanel>

      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('hotkeys')}
        active={renderedSettingsTab === 'hotkeys'}
        useSuspense={false}
      >
        <HotkeysSettingsSection
          subtitle={t('settings.hotkeysSubtitle')}
          sectionTitle={t('settings.hotkeysSectionTitle')}
          bindings={[
            {
              id: 'global_hotkey',
              label: t('settings.hotkeyOcrLabel'),
              description: t('settings.hotkeyOcrDesc'),
              tooltipText: t('tooltips.hotkeyOcr'),
              value: formData.ui.global_hotkey || 'Control+Alt+Q',
              defaultValue: 'Control+Alt+Q',
              onChange: (val) => updateSetting('ui', 'global_hotkey', val),
            },
            {
              id: 'selection_hotkey',
              label: t('settings.hotkeySelectionLabel'),
              description: t('settings.hotkeySelectionDesc'),
              tooltipText: t('tooltips.hotkeySelection'),
              value: formData.ui.selection_hotkey || 'Control+Alt+T',
              defaultValue: 'Control+Alt+T',
              onChange: (val) => updateSetting('ui', 'selection_hotkey', val),
            },
            {
              id: 'replace_hotkey',
              label: t('settings.hotkeyReplaceLabel'),
              description: t('settings.hotkeyReplaceDesc'),
              tooltipText: t('tooltips.hotkeyReplace'),
              value: formData.ui.replace_hotkey || 'Control+Alt+R',
              defaultValue: 'Control+Alt+R',
              onChange: (val) => updateSetting('ui', 'replace_hotkey', val),
            },
            {
              id: 'dictation_hotkey',
              label: t('settings.hotkeyDictationLabel'),
              description: t('settings.hotkeyDictationDesc'),
              tooltipText: t('tooltips.hotkeyDictation'),
              value: formData.ui.dictation_hotkey || 'Control+Alt+D',
              defaultValue: 'Control+Alt+D',
              onChange: (val) => updateSetting('ui', 'dictation_hotkey', val),
            },
            {
              id: 'dictation_post_process_hotkey',
              label: t('settings.hotkeyDictationLlmLabel'),
              description: t('settings.hotkeyDictationLlmDesc'),
              tooltipText: t('settings.hotkeyDictationLlmDesc'),
              value: formData.ui.dictation_post_process_hotkey || '',
              defaultValue: '',
              onChange: (val) => updateSetting('ui', 'dictation_post_process_hotkey', val),
            },
            {
              id: 'repaste_last_hotkey',
              label: t('settings.hotkeyRepasteLabel'),
              description: t('settings.hotkeyRepasteDesc'),
              tooltipText: t('tooltips.hotkeyRepaste'),
              value: formData.ui.repaste_last_hotkey || '',
              defaultValue: '',
              onChange: (val) => updateSetting('ui', 'repaste_last_hotkey', val),
            },
          ]}
          onResetAll={() => {
            updateSection('ui', {
              global_hotkey: 'Control+Alt+Q',
              selection_hotkey: 'Control+Alt+T',
              replace_hotkey: 'Control+Alt+R',
              dictation_hotkey: 'Control+Alt+D',
              dictation_post_process_hotkey: '',
              repaste_last_hotkey: '',
            });
          }}
        />
        <div className="mt-4">
          <SettingSection title={t('settings.hotkeyHandyCaptureTitle')}>
            <SettingRow
              label={t('settings.hotkeyDictationLabel')}
              description={t('settings.hotkeyHandyCaptureDesc')}
              control={
                <div className="flex flex-col items-end gap-1.5">
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      data-testid="capture-handy-hotkey-btn"
                      disabled={isCapturingHandyHotkey !== null}
                      onClick={() => void handleCaptureHandyHotkey('primary')}
                      className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Keyboard size={13} className="text-[var(--accent)]" />
                      <span>
                        {isCapturingHandyHotkey === 'primary'
                          ? t('settings.hotkeyHandyCaptureListening')
                          : t('settings.hotkeyHandyCaptureBtn')}
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="capture-handy-llm-hotkey-btn"
                      disabled={isCapturingHandyHotkey !== null}
                      onClick={() => void handleCaptureHandyHotkey('post_process')}
                      className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Sparkles size={13} className="text-[var(--accent)]" />
                      <span>
                        {isCapturingHandyHotkey === 'post_process'
                          ? t('settings.hotkeyHandyCaptureListening')
                          : t('settings.hotkeyHandyCaptureLlmBtn')}
                      </span>
                    </button>
                  </div>
                  {handyHotkeyFeedback && (
                    <span
                      className="text-[11px]"
                      style={{
                        color:
                          handyHotkeyFeedback.type === 'error'
                            ? 'var(--c-errored)'
                            : handyHotkeyFeedback.type === 'success'
                              ? 'var(--c-working)'
                              : 'var(--fg-dim)',
                      }}
                    >
                      {handyHotkeyFeedback.message}
                    </span>
                  )}
                </div>
              }
            />
          </SettingSection>
        </div>
      </KeepAliveTabPanel>

      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('ocr')}
        active={renderedSettingsTab === 'ocr'}
        fallback={tabFallback}
      >
        <OcrSettingsTab
          formData={formData}
          ocrSelectGroups={ocrSelectGroups}
          dynamicOcrEngines={dynamicOcrEngines}
          modelStatuses={modelStatuses}
          modelDownloading={modelDownloading}
          testFilterInput={testFilterInput}
          testFilterOutput={testFilterOutput}
          onTestFilterInputChange={setTestFilterInput}
          updateSetting={updateSetting}
          renderActiveEngineCard={renderActiveEngineCard}
          onNavigateToPluginSettings={navigateToPluginSettings}
          onDownloadModel={handleDownloadModel}
          activeSubTab={tabSubTabs.ocr as 'engine' | 'behavior' | undefined}
          onSubTabChange={(sub) => setTabSubTabs((prev) => ({ ...prev, ocr: sub }))}
        />
      </KeepAliveTabPanel>

      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('translation')}
        active={renderedSettingsTab === 'translation'}
        fallback={tabFallback}
      >
        <TranslationSettingsTab
          formData={formData}
          dynamicTranslators={dynamicTranslators}
          nativeTranslatorPlugins={nativeTranslatorPlugins}
          languagePresets={languagePresets}
          normalizedTranslationProvider={normalizedTranslationProvider}
          modelStatuses={modelStatuses}
          modelDownloading={modelDownloading}
          updateSetting={updateSetting}
          updateSection={updateSection}
          onOpenLanguagePresets={onOpenLanguagePresets}
          renderActiveEngineCard={renderActiveEngineCard}
          onNavigateToLlm={() => navigateSettingsView({ settingsTab: 'llm' })}
          onNavigateToPluginSettings={navigateToPluginSettings}
          onNavigateToInstalledPlugins={() =>
            navigateSettingsView({
              settingsTab: 'plugins',
              pluginSubTab: 'installed',
              selectedPluginKey: null,
              selectedPluginName: null,
            })
          }
          onDownloadModel={handleDownloadModel}
          activeSubTab={tabSubTabs.translation as 'engine' | 'behavior' | undefined}
          onSubTabChange={(sub) => setTabSubTabs((prev) => ({ ...prev, translation: sub }))}
        />
      </KeepAliveTabPanel>

      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('llm')}
        active={renderedSettingsTab === 'llm'}
        fallback={tabFallback}
      >
        <LlmSettingsTab
          formData={formData}
          llmPresetSelectGroups={llmPresetSelectGroups}
          fetchingModels={fetchingModels}
          llmTesting={llmTesting}
          llmTestResult={llmTestResult}
          availableModels={availableModels}
          updateSetting={updateSetting}
          updateSection={updateSection}
          onSwitchLlmProvider={handleSwitchLlmProvider}
          onResetLlmProvider={handleResetLlmProvider}
          onFetchLlmModels={handleFetchLlmModels}
          onTestLlmConnection={handleTestLlmConnection}
          activeSubTab={tabSubTabs.llm as 'provider' | 'roles' | undefined}
          onSubTabChange={(sub) => setTabSubTabs((prev) => ({ ...prev, llm: sub }))}
        />
      </KeepAliveTabPanel>

      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('speech')}
        active={renderedSettingsTab === 'speech'}
        fallback={tabFallback}
      >
        <SpeechSettingsTab
          formData={formData}
          speechSelectGroups={speechSelectGroups}
          audioDevices={audioDevices}
          isLoadingDevices={isLoadingDevices}
          onRefreshAudioDevices={refreshAudioDevices}
          edgeModelStatus={edgeModelStatus}
          isCheckingEdgeModel={isCheckingEdgeModel}
          isInstallingEdgeModel={isInstallingEdgeModel}
          edgeModelFeedback={edgeModelFeedback}
          onCheckEdgeModel={handleCheckEdgeModel}
          onInstallEdgeModel={handleInstallEdgeModel}
          isTestingMic={isTestingMic}
          micVolume={micVolume}
          onToggleMicTest={handleToggleMicTest}
          isTestingStt={isTestingStt}
          sttTestSeconds={sttTestSeconds}
          onToggleSttTest={handleToggleSttTest}
          sttFeedback={sttFeedback}
          updateSetting={updateSetting}
          renderActiveEngineCard={renderActiveEngineCard}
          onNavigateToPluginSettings={navigateToPluginSettings}
          onOpenModelCenter={() => navigateSettingsView({ settingsTab: 'models' })}
          activeSubTab={tabSubTabs.speech as 'engine' | 'behavior' | 'runtime' | undefined}
          onSubTabChange={(sub) => setTabSubTabs((prev) => ({ ...prev, speech: sub }))}
        />
      </KeepAliveTabPanel>

      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('tts')}
        active={renderedSettingsTab === 'tts'}
        fallback={tabFallback}
      >
        <TtsSettingsTab
          formData={formData}
          ttsSelectGroups={ttsSelectGroups}
          systemVoices={systemVoices}
          onRefreshSystemVoices={refreshSystemVoices}
          allPluginItems={allPluginItems}
          modelStatuses={modelStatuses}
          ttsTestText={ttsTestText}
          onTtsTestTextChange={setTtsTestText}
          isTestingTts={isTestingTts}
          onToggleTtsTest={handleToggleTtsTest}
          ttsFeedback={ttsFeedback}
          updateSetting={updateSetting}
          renderActiveEngineCard={renderActiveEngineCard}
          onNavigateToPluginSettings={navigateToPluginSettings}
          onOpenModelCenter={() => navigateSettingsView({ settingsTab: 'models' })}
          onUpdateTtsSection={(patch) => updateSection('tts', patch)}
          activeSubTab={tabSubTabs.tts as 'engine' | 'voice' | 'runtime' | undefined}
          onSubTabChange={(sub) => setTabSubTabs((prev) => ({ ...prev, tts: sub }))}
        />
      </KeepAliveTabPanel>

      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('models')}
        active={renderedSettingsTab === 'models'}
        fallback={tabFallback}
      >
        <ModelCenterTab
          globalModelsDir={formData.global_models_dir || ''}
          extraModelsDirs={formData.extra_models_dirs || []}
          huggingfaceCacheDir={formData.huggingface_cache_dir || ''}
          onUpdateStoragePaths={async (patch) => {
            const next = { ...formData, ...patch };
            setFormData(next);
            onUpdateSettings(next);
            await api.saveSettings(next).catch((err) => {
              logger.error('Settings', 'Failed to persist model storage paths', err);
            });
          }}
        />
      </KeepAliveTabPanel>

      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('subtitles')}
        active={renderedSettingsTab === 'subtitles'}
        fallback={tabFallback}
      >
        <SubtitlesSettingsTab
          subtitles={formData.subtitles}
          translation={formData.translation}
          dynamicTranslators={dynamicTranslators}
          onUpdateSubtitleSetting={(key, value) => updateSetting('subtitles', key, value)}
        />
      </KeepAliveTabPanel>

      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('plugins')}
        active={renderedSettingsTab === 'plugins'}
        fallback={tabFallback}
      >
        <PluginsSettingsTab
          formData={formData}
          onUpdateSettingsImmediate={(updated) => {
            setFormData(updated);
            onUpdateSettings(updated);
          }}
          onUpdateSettingsPersist={(updated) => {
            setFormData(updated);
            onUpdateSettings(updated);
            api
              .saveSettings(updated)
              .catch((err) => logger.error('Settings', 'Failed to persist settings', err));
          }}
          pluginSubTab={pluginSubTab}
          allPluginItems={allPluginItems}
          activePluginDetail={activePluginDetail}
          pluginUpdates={pluginUpdates}
          isCheckingUpdates={isCheckingUpdates}
          updatingPluginId={updatingPluginId}
          testingPluginId={testingPluginId}
          pluginTestResults={pluginTestResults}
          onClearPluginTestResult={(pluginId) => {
            setPluginTestResults((prev) => {
              const next = { ...prev };
              delete next[pluginId];
              return next;
            });
          }}
          isTestingAll={isTestingAll}
          isReloadingNative={isReloadingNative}
          isReloadingPlugins={isReloadingPlugins}
          isReloadingOcr={isReloadingOcr}
          alertMessage={pluginsAlertMessage}
          modelStatuses={modelStatuses}
          modelDownloading={modelDownloading}
          modelProgresses={modelProgresses}
          modelDownloadFeedback={modelDownloadFeedback}
          getPluginReadiness={getPluginReadiness}
          getMethodIcon={getMethodIcon}
          onNavigateSettingsView={navigateSettingsView}
          onReloadNativePlugins={handleReloadNativePlugins}
          onReloadPlugins={handleReloadPlugins}
          onReloadOcr={handleReloadOcr}
          onCheckPluginUpdates={handleCheckPluginUpdates}
          onUpdateSinglePlugin={handleUpdateSinglePlugin}
          onTestPluginHealth={handleTestPluginHealth}
          onTestAllPlugins={handleTestAllPlugins}
          onExportBundle={handleExportBundle}
          onDownloadModel={handleDownloadModel}
          onOpenPluginLogs={onOpenPluginLogs}
          onOpenScaffoldModal={onOpenScaffoldModal}
        />
      </KeepAliveTabPanel>

      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('diagnostics')}
        active={renderedSettingsTab === 'diagnostics'}
        useSuspense={false}
      >
        <DiagnosticsSettingsSection
          onOpenLogViewer={onOpenLogViewer}
          onOpenLogsFolder={() => api.openLogsFolder()}
          onLoadDiagnostics={() => api.getSystemDiagnostics()}
          onResetToDefaults={handleReset}
          logsTooltipText={t('tooltips.logsDiagnostics')}
          appName="Visiglot Desktop"
          appVersion={VISIGLOT_APP_VERSION}
          environmentLabel={`Visiglot v${VISIGLOT_APP_VERSION} (Tauri 2 + Rust)`}
        />
      </KeepAliveTabPanel>

      <KeepAliveTabPanel
        mounted={visitedSettingsTabs.has('about')}
        active={renderedSettingsTab === 'about'}
        useSuspense={false}
      >
        <AboutSettingsSection
          appName="Visiglot"
          appVersion={VISIGLOT_APP_VERSION}
          showVersionBadgeInRow={false}
          logo={<AppLogo className="w-8 h-8" />}
          subtitle={t('settings.aboutSubtitle')}
          description={t('settings.aboutDescription')}
          author="Azornes"
          license="MIT"
          enableResourceVersionCheck={true}
          links={[
            {
              label: t('settings.aboutRepoLabel'),
              description: t('settings.aboutRepoDesc'),
              href: 'https://github.com/Azornes/visiglot',
              version: VISIGLOT_APP_VERSION,
              license: 'MIT',
              isPrimaryApp: true,
              versionCheck: {
                rawManifestUrls: [
                  'https://raw.githubusercontent.com/Azornes/visiglot/master/src-tauri/tauri.conf.json',
                ],
                releaseUrl: 'https://github.com/Azornes/visiglot/releases',
              },
            },
            {
              label: t('settings.aboutSharedUiLabel'),
              description: t('settings.aboutSharedUiDesc'),
              href: SHARED_UI_METADATA.repositoryUrl,
              version: SHARED_UI_METADATA.version,
              license: SHARED_UI_METADATA.license,
              versionCheck: {
                rawManifestUrls: [
                  'https://raw.githubusercontent.com/Azornes/shared-ui/main/package.json',
                ],
                releaseUrl: `${SHARED_UI_METADATA.repositoryUrl}/tags`,
              },
            },
            {
              label: t('settings.aboutIssuesLabel'),
              description: t('settings.aboutIssuesDesc'),
              href: 'https://github.com/Azornes/visiglot/issues',
            },
          ]}
        />
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="about-setup-wizard-btn"
            onClick={onOpenOnboardingModal}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer"
          >
            <Sparkles size={14} className="text-[var(--accent)]" />
            <span>{t('settings.aboutSetupWizardBtn')}</span>
          </button>
          <button
            type="button"
            data-testid="about-whats-new-btn"
            onClick={onOpenWhatsNewModal}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer"
          >
            <Info size={14} className="text-[var(--accent)]" />
            <span>{t('settings.aboutWhatsNewBtn')}</span>
          </button>
          <button
            type="button"
            data-testid="about-check-update-btn"
            disabled={updateCheckState.busy || updateCheckState.installing}
            onClick={() => {
              void handleCheckAppUpdate();
            }}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              size={14}
              className={`text-[var(--accent)] ${updateCheckState.busy ? 'animate-spin' : ''}`}
            />
            <span>
              {updateCheckState.busy
                ? t('settings.aboutCheckingUpdate')
                : t('settings.aboutCheckUpdateBtn')}
            </span>
          </button>
          {updateCheckState.info?.status === 'available' &&
            updateCheckState.liveState?.phase !== 'ready' &&
            updateCheckState.liveState?.phase !== 'downloading' &&
            updateCheckState.liveState?.phase !== 'preparing' && (
              <button
                type="button"
                data-testid="about-install-update-btn"
                disabled={updateCheckState.installing}
                onClick={() => {
                  void handleInstallAppUpdate();
                }}
                className="btn-primary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer disabled:opacity-60"
              >
                <Download size={14} />
                <span>
                  {t('settings.aboutInstallUpdateBtn', {
                    version: updateCheckState.info.latest_version ?? '',
                  })}
                </span>
              </button>
            )}
          {updateCheckState.liveState?.phase === 'available' &&
            !updateCheckState.info &&
            updateCheckState.liveState.engine === 'velopack' && (
              <button
                type="button"
                data-testid="about-download-update-btn"
                disabled={updateCheckState.installing}
                onClick={() => {
                  void handleDownloadAppUpdate();
                }}
                className="btn-primary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer disabled:opacity-60"
              >
                <Download size={14} />
                <span>{t('updater.downloadBtn')}</span>
              </button>
            )}
          {updateCheckState.liveState?.phase === 'ready' && (
            <button
              type="button"
              data-testid="about-restart-update-btn"
              disabled={updateCheckState.installing}
              onClick={() => {
                void handleRestartToApplyUpdate();
              }}
              className="btn-primary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 cursor-pointer disabled:opacity-60"
            >
              {updateCheckState.installing ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <RotateCw size={14} />
              )}
              <span>{t('updater.restartBtn')}</span>
            </button>
          )}
        </div>
        {(updateCheckState.info ||
          updateCheckState.error ||
          updateCheckState.liveState?.phase === 'downloading' ||
          updateCheckState.liveState?.phase === 'preparing' ||
          updateCheckState.liveState?.phase === 'ready') && (
          <div
            data-testid="about-update-status"
            role={updateCheckState.error ? 'alert' : 'status'}
            className={`mt-2 text-xs ${
              updateCheckState.error
                ? 'text-[var(--c-errored)]'
                : updateCheckState.info?.status === 'available' ||
                    updateCheckState.liveState?.phase === 'ready' ||
                    updateCheckState.liveState?.phase === 'downloading' ||
                    updateCheckState.liveState?.phase === 'preparing'
                  ? 'text-[var(--c-working)]'
                  : 'text-[var(--fg-dim)]'
            }`}
          >
            {(() => {
              const live = updateCheckState.liveState;
              const liveVer = (
                live?.latest_version ??
                updateCheckState.info?.latest_version ??
                updateCheckState.info?.current_version ??
                ''
              ).replace(/^v/i, '');
              if (updateCheckState.error) {
                return t('settings.aboutUpdateError', { error: updateCheckState.error });
              }
              if (live?.phase === 'downloading') {
                return t('updater.phaseDownloading', {
                  version: liveVer,
                  percent: Math.round(live.progress ?? 0),
                });
              }
              if (live?.phase === 'preparing') {
                return t('updater.phasePreparing', { version: liveVer });
              }
              if (live?.phase === 'ready') {
                return t('updater.phaseReady', { version: liveVer });
              }
              if (updateCheckState.info?.status === 'available') {
                return t('settings.aboutUpdateAvailable', {
                  version: updateCheckState.info.latest_version ?? '',
                });
              }
              if (updateCheckState.info?.status === 'up_to_date') {
                return t('settings.aboutUpdateUpToDate', {
                  version: updateCheckState.info.current_version,
                });
              }
              return t('settings.aboutUpdateUnconfigured');
            })()}
          </div>
        )}

        <div className="mt-6">
          <SettingSection title={t('updater.sectionTitle')}>
            <SettingRow
              label={t('updater.engineLabel')}
              description={(() => {
                const st = updateCheckState.liveState;
                if (!st) return t('updater.phaseIdle');
                const ver = (st.latest_version ?? st.current_version).replace(/^v/i, '');
                switch (st.phase) {
                  case 'checking':
                    return t('updater.phaseChecking');
                  case 'up_to_date':
                    return t('updater.phaseUpToDate', { version: ver });
                  case 'available':
                    return t('updater.phaseAvailable', { version: ver });
                  case 'downloading':
                    return t('updater.phaseDownloading', {
                      version: ver,
                      percent: Math.round(st.progress ?? 0),
                    });
                  case 'preparing':
                    return t('updater.phasePreparing', { version: ver });
                  case 'ready':
                    return t('updater.phaseReady', { version: ver });
                  case 'failed':
                    return t('updater.phaseFailed', { error: st.error ?? '' });
                  case 'not_installed':
                    return t('updater.notInstalledNote');
                  default:
                    return t('updater.phaseIdle');
                }
              })()}
              control={
                <span className="pill calm text-[11px] px-2.5 py-1 rounded font-mono font-medium">
                  {updateCheckState.liveState?.engine === 'velopack'
                    ? updateCheckState.liveState.is_portable
                      ? t('updater.engineVelopackPortable')
                      : t('updater.engineVelopack')
                    : updateCheckState.liveState?.engine === 'tauri'
                      ? t('updater.engineTauri')
                      : t('updater.engineNone')}
                </span>
              }
            />
            {(updateCheckState.liveState?.phase === 'downloading' ||
              updateCheckState.liveState?.phase === 'preparing') && (
              <div className="px-4 pb-3">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--control-bg)]">
                  {updateCheckState.liveState.phase === 'preparing' ? (
                    <div className="h-full w-1/2 rounded-full bg-[var(--accent)] animate-pulse" />
                  ) : (
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200 ease-out"
                      style={{
                        width: `${Math.max(4, Math.min(100, Math.round(updateCheckState.liveState.progress ?? 0)))}%`,
                      }}
                    />
                  )}
                </div>
              </div>
            )}
            <SettingRow
              label={t('updater.autoCheckLabel')}
              description={t('updater.autoCheckDesc')}
              control={
                <Switch
                  checked={formData.ui.auto_check_updates ?? true}
                  onChange={(checked) => {
                    void handleApplySettingsPatch({
                      ui: { ...formData.ui, auto_check_updates: checked },
                    }).catch((err) => logger.error('Updater', 'Failed to save auto_check_updates', err));
                  }}
                  ariaLabel={t('updater.autoCheckLabel')}
                />
              }
            />
            <SettingRow
              label={t('updater.autoDownloadLabel')}
              description={t('updater.autoDownloadDesc')}
              control={
                <Switch
                  checked={formData.ui.auto_download_updates ?? true}
                  onChange={(checked) => {
                    void handleApplySettingsPatch({
                      ui: { ...formData.ui, auto_download_updates: checked },
                    }).catch((err) => logger.error('Updater', 'Failed to save auto_download_updates', err));
                  }}
                  ariaLabel={t('updater.autoDownloadLabel')}
                />
              }
            />
            <SettingRow
              label={t('updater.channelLabel')}
              description={t('updater.channelDesc')}
              control={
                <select
                  aria-label={t('updater.channelLabel')}
                  value={formData.ui.update_channel ?? 'stable'}
                  onChange={(e) => {
                    const nextChannel = e.target.value === 'beta' ? 'beta' : 'stable';
                    void handleApplySettingsPatch({
                      ui: { ...formData.ui, update_channel: nextChannel },
                    }).catch((err) => logger.error('Updater', 'Failed to save update_channel', err));
                  }}
                  className="input-control text-xs px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)]"
                >
                  <option value="stable">{t('updater.channelStable')}</option>
                  <option value="beta">{t('updater.channelBeta')}</option>
                </select>
              }
            />
          </SettingSection>
        </div>
      </KeepAliveTabPanel>
    </>
  );
}
