import React, { Fragment } from 'react';
import {
  ArrowRightLeft,
  Clipboard,
  Gamepad2,
  Mic,
  MicOff,
  Play,
  Plus,
  Sparkles,
  Unlink,
  Zap,
} from 'lucide-react';
import type { AppSettings, HookStatus } from '../../types';
import type { LanguagePreset } from '../../utils/languages';
import { useTranslation } from '../../i18n';
import { formatShortcutForDisplay } from '../../shared-ui';
import { LanguageSelect } from '../common/LanguageSelect';
import { SearchableSelect, type SearchableSelectGroup } from '../common/SearchableSelect';
import { EngineModeHeaderControls, SelectedEnginePills } from './EnginePoolControls';
import { resolveSelectedEnginePillItems } from './enginePoolHelpers';
import type { OcrInputMode } from './OcrSourceCard';

export interface OcrProviderCardProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  inputMode: OcrInputMode;
  isLoading: boolean;
  hasOcrText: boolean;
  isRecording: boolean;
  isContinuousVadActive?: boolean;
  recordingSeconds: number;
  audioVolume: number;
  hookStatus: HookStatus;
  hideUnreadyTranslation: boolean;
  hiddenTranslationCount: number;
  onToggleHideUnreadyTranslation: () => void;
  isMultiEngine: boolean;
  onSetIsMultiEngine: (enabled: boolean) => void;
  selectedMultiProviders: string[];
  onSetSelectedMultiProviders: React.Dispatch<React.SetStateAction<string[]>>;
  translationGroups: SearchableSelectGroup[];
  languagePresets: LanguagePreset[];
  onSwapLanguages: () => void;
  onOpenPresetsModal: () => void;
  onToggleVoiceRecording: () => void;
  onDetachProcess: () => void;
  onOpenHookModal: () => void;
  onTranslateClipboardNow: () => void;
  onStart: () => void;
}

export const OcrProviderCard: React.FC<OcrProviderCardProps> = React.memo(({
  settings,
  onUpdateSettings,
  inputMode,
  isLoading,
  hasOcrText,
  isRecording,
  isContinuousVadActive = false,
  recordingSeconds,
  audioVolume,
  hookStatus,
  hideUnreadyTranslation,
  hiddenTranslationCount,
  onToggleHideUnreadyTranslation,
  isMultiEngine,
  onSetIsMultiEngine,
  selectedMultiProviders,
  onSetSelectedMultiProviders,
  translationGroups,
  languagePresets,
  onSwapLanguages,
  onOpenPresetsModal,
  onToggleVoiceRecording,
  onDetachProcess,
  onOpenHookModal,
  onTranslateClipboardNow,
  onStart,
}) => {
  const { t } = useTranslation();

  return (
    <div className="dense-card flex flex-col h-full min-w-0">
      <div className="dense-card-header">
        <div className="dense-card-title">
          <Sparkles size={15} color="var(--accent)" />
          <h3>{t('ocr.providerAndLanguagesTitle')}</h3>
        </div>

        <EngineModeHeaderControls
          hideUnready={hideUnreadyTranslation}
          hiddenCount={hiddenTranslationCount}
          onToggleHideUnready={onToggleHideUnreadyTranslation}
          readyFilterLabel={t('ocr.filterReady')}
          allFilterLabel={t('ocr.filterAll')}
          hiddenTooltip={t('ocr.hiddenTranslatorsTooltip', { count: hiddenTranslationCount })}
          showAllTooltip={t('ocr.hideUnreadyTranslatorsTooltip')}
          isMulti={isMultiEngine}
          selectedCount={selectedMultiProviders.length}
          onSetMulti={onSetIsMultiEngine}
          singleLabel={t('ocr.modeSingle')}
          multiLabel={t('ocr.modeMulti')}
          singleTooltip={t('ocr.singleTranslatorModeTooltip')}
          multiTooltip={t('ocr.multiTranslatorModeTooltip')}
          singleTestId="ocr-translation-mode-single"
          multiTestId="ocr-translation-mode-multi"
        />
      </div>

      <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-col gap-2 min-w-0">
          <div className="flex flex-col min-w-0">
            <SearchableSelect
              id="ocr-translation-provider"
              value={settings.translation.active_provider}
              onChange={(val) =>
                onUpdateSettings({
                  ...settings,
                  translation: {
                    ...settings.translation,
                    active_provider: val,
                  },
                })
              }
              isMulti={isMultiEngine}
              selectedValues={selectedMultiProviders}
              onMultiChange={(vals) => onSetSelectedMultiProviders(vals)}
              groups={translationGroups}
              placeholder={
                isMultiEngine
                  ? t('ocr.selectMultiTranslatorsPlaceholder')
                  : t('ocr.selectTranslatorPlaceholder')
              }
              searchPlaceholder={t('ocr.searchTranslatorPlaceholder')}
              variant="card-tile"
            />

            {isMultiEngine && (
              <SelectedEnginePills
                items={resolveSelectedEnginePillItems({
                  selectedIds: selectedMultiProviders,
                  groups: translationGroups,
                  fallbackLabel: (pid) => pid.replace(/^dynamic:/, ''),
                })}
                activeListLabel={t('ocr.activeListLabel')}
                removeTitle={t('ocr.removeFromTranslatorPool')}
                onRemove={(pid) =>
                  onSetSelectedMultiProviders((prev) => prev.filter((p) => p !== pid))
                }
              />
            )}
          </div>

          {/* Language Pair Selectors */}
          <div className="flex flex-col gap-1 w-full min-w-0">
            <div className="h-[16px] min-h-[16px] flex items-center justify-between gap-1.5 text-xs min-w-0 leading-none">
              <label
                htmlFor="ocr-source-lang"
                className="flex-1 min-w-0 form-label text-[10.5px] font-medium text-[var(--fg-dim)] truncate cursor-pointer mb-0 leading-none"
              >
                {t('ocr.sourceLanguageLabel')}
              </label>
              <span className="w-8 shrink-0" aria-hidden="true" />
              <label
                htmlFor="ocr-target-lang"
                className="flex-1 min-w-0 form-label text-[10.5px] font-medium text-[var(--fg-dim)] truncate cursor-pointer mb-0 leading-none"
              >
                {t('ocr.targetLanguageLabel')}
              </label>
            </div>

            <div className="flex items-center gap-1.5 w-full min-w-0">
              <div className="flex-1 min-w-0">
                <LanguageSelect
                  id="ocr-source-lang"
                  includeAuto={true}
                  value={settings.translation.source_language}
                  onChange={(code) =>
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        source_language: code,
                      },
                    })
                  }
                  className="w-full"
                  selectClassName="!h-[36px]"
                />
              </div>

              <button
                type="button"
                onClick={onSwapLanguages}
                className="w-9 h-[36px] rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--accent)]/15 hover:border-[var(--accent)] text-[var(--fg-dim)] hover:text-[var(--accent)] flex items-center justify-center transition-all cursor-pointer shrink-0 shadow-xs active:scale-95"
                title={t('tooltips.swapLanguages')}
              >
                <ArrowRightLeft size={13} />
              </button>

              <div className="flex-1 min-w-0">
                <LanguageSelect
                  id="ocr-target-lang"
                  includeAuto={false}
                  value={settings.translation.target_language}
                  onChange={(code) =>
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        target_language: code,
                      },
                    })
                  }
                  className="w-full"
                  selectClassName="!h-[36px]"
                />
              </div>
            </div>
          </div>

          {/* Quick Language Presets */}
          <div className="flex items-center gap-1 flex-wrap min-w-0 pt-0.5">
            <span className="text-[10px] text-[var(--fg-dim)] font-medium shrink-0 flex items-center gap-1">
              <Sparkles size={10} className="text-[var(--accent)]" />
              {t('ocr.presetsLabel')}
            </span>
            {languagePresets.map((preset) => {
              const isActive =
                settings.translation.source_language === preset.from &&
                settings.translation.target_language === preset.to;

              return (
                <button
                  key={preset.id || `${preset.from}-${preset.to}-${preset.label}`}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        source_language: preset.from,
                        target_language: preset.to,
                      },
                    })
                  }
                  title={`${preset.from.toUpperCase()} → ${preset.to.toUpperCase()}`}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-medium border transition-all cursor-pointer ${
                    isActive
                      ? 'bg-[var(--accent)] text-white border-[var(--accent)] shadow-xs'
                      : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] hover:border-[var(--border-strong)] hover:bg-[var(--bg)]/80'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}

            <button
              type="button"
              data-testid="ocr-open-presets-btn"
              onClick={onOpenPresetsModal}
              className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-dashed border-[var(--border)] hover:border-[var(--accent)] bg-[var(--bg)] hover:bg-[var(--accent)]/10 text-[var(--fg-dim)] hover:text-[var(--accent)] flex items-center gap-1 transition-all cursor-pointer"
              title={t('tooltips.managePresets')}
            >
              <Plus size={10} />
              <span>{t('ocr.addPreset')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Card 3 Footer: Hotkey + Primary Action Button */}
      <div className="dense-card-footer">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg-dim)] shrink-0">
          <Zap size={12} color="var(--accent)" />
          <span>{t('ocr.quickShortcutLabel')}</span>
          <div dir="ltr" className="flex items-center gap-0.5 font-mono text-[10px] text-[var(--fg)]">
            {formatShortcutForDisplay(settings.ui?.global_hotkey || 'Control+Alt+Q').map(
              (key, idx, arr) => (
                <Fragment key={idx}>
                  <kbd className="px-1 py-0.2 bg-[var(--bg)] rounded border border-[var(--border)] font-semibold shadow-2xs">
                    {key}
                  </kbd>
                  {idx < arr.length - 1 && <span className="opacity-60">+</span>}
                </Fragment>
              )
            )}
          </div>
        </div>

        {inputMode === 'voice' ? (
          <button
            type="button"
            onClick={onToggleVoiceRecording}
            disabled={isLoading}
            className={`h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 shadow-sm transition-all cursor-pointer ${
              isRecording || isContinuousVadActive
                ? 'bg-red-600 hover:bg-red-700 text-white animate-pulse'
                : 'btn-primary hover:brightness-110 active:scale-95'
            }`}
            title={t('tooltips.voiceDictation')}
          >
            {isRecording ? (
              <>
                <MicOff size={11} />
                <span>
                  {t('ocr.actionStopVoice', {
                    seconds: recordingSeconds,
                    volume: audioVolume > 0 ? `, ${audioVolume}%` : '',
                  })}
                </span>
              </>
            ) : isContinuousVadActive ? (
              <>
                <MicOff size={11} />
                <span>{t('ocr.actionStopVad')}</span>
              </>
            ) : (
              <>
                <Mic size={11} />
                <span>{t('ocr.actionVoiceDictate')}</span>
              </>
            )}
          </button>
        ) : inputMode === 'game_hook' ? (
          hookStatus.is_attached ? (
            <button
              type="button"
              onClick={onDetachProcess}
              className="h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 bg-red-600/85 hover:bg-red-600 text-white shadow-sm transition-all cursor-pointer"
              title={t('tooltips.detachGameHook')}
            >
              <Unlink size={11} />
              <span>
                {t('ocr.actionDetachGame', {
                  process: hookStatus.process_name || `PID ${hookStatus.pid}`,
                })}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenHookModal}
              className="btn-primary h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 shadow-sm transition-all hover:brightness-110 active:scale-95 cursor-pointer"
              title={t('tooltips.selectGameProcess')}
            >
              <Gamepad2 size={12} />
              <span>{t('ocr.actionAttachGame')}</span>
            </button>
          )
        ) : inputMode === 'clipboard' ? (
          <button
            type="button"
            onClick={onTranslateClipboardNow}
            disabled={isLoading}
            className="btn-primary h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 shadow-sm transition-all hover:brightness-110 active:scale-95 cursor-pointer disabled:opacity-50"
            title={t('ocr.actionTranslateClipboardTooltip')}
          >
            {isLoading ? (
              <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Clipboard size={12} />
            )}
            <span>{t('ocr.actionTranslateClipboard')}</span>
          </button>
        ) : inputMode === 'text' ? (
          <button
            type="button"
            data-testid="ocr-translate-text-btn"
            onClick={onStart}
            disabled={isLoading || !hasOcrText}
            className="btn-primary h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 shadow-sm transition-all hover:brightness-110 active:scale-95 cursor-pointer disabled:opacity-50"
            title={t('ocr.actionTranslateTextTooltip')}
          >
            {isLoading ? (
              <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Play size={11} fill="currentColor" />
            )}
            <span>{t('ocr.actionTranslateText')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onStart}
            disabled={isLoading}
            className="btn-primary h-[32px] px-3.5 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 shadow-sm transition-all hover:brightness-110 active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            title={t('tooltips.runOcrTranslate')}
          >
            {isLoading ? (
              <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Play size={11} fill="currentColor" />
            )}
            <span>{t('ocr.actionRunRecognition')}</span>
          </button>
        )}
      </div>
    </div>
  );
});
