import React from 'react';
import { Layers, Crop, ShieldCheck } from 'lucide-react';
import { useTranslation } from '../../../i18n';
import type { AppSettings } from '../../../types';
import { SearchableSelect, type SearchableSelectGroup } from '../../common/SearchableSelect';
import { EngineModeHeaderControls, SelectedEnginePills } from '../EnginePoolControls';
import { resolveSelectedEnginePillItems } from '../enginePoolHelpers';
import { getOcrDisplayName, canonicalizeOcrId } from '../../../utils/engineCategories';
import { syncOcrSettingsForMultiEngines } from '../../../utils/settings';
import type { OcrModelConfig } from '../../../utils/pluginSchemas';
import { logger } from '../../../services/logger';
import { api } from '../../../api/tauri';

export interface MiddleCardOcrProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  activeSingleOcrEngine: string;
  setActiveSingleOcrEngine: (val: string) => void;
  isMultiOcr: boolean;
  handleToggleMultiOcr: (isMulti: boolean) => void;
  selectedMultiOcrEngines: string[];
  setSelectedMultiOcrEngines: (vals: string[]) => void;
  ocrGroups: SearchableSelectGroup[];
  hideUnreadyOcr: boolean;
  toggleHideUnreadyOcr: () => void;
  hiddenCount: number;
  ocrModelConfig: OcrModelConfig | null;
  multiModelConfigs: OcrModelConfig[];
  renderOcrModelSelector: (config: OcrModelConfig, isMultiItem: boolean) => React.ReactNode;
  activeEngineHasCaptcha: boolean;
  setStatusMessage: (msg: string) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info', details?: unknown) => void;
  toggleMultiOcrEngine: (id: string) => void;
}

export const MiddleCardOcr: React.FC<MiddleCardOcrProps> = React.memo(({
  settings,
  onUpdateSettings,
  activeSingleOcrEngine,
  setActiveSingleOcrEngine,
  isMultiOcr,
  handleToggleMultiOcr,
  selectedMultiOcrEngines,
  setSelectedMultiOcrEngines,
  ocrGroups,
  hideUnreadyOcr,
  toggleHideUnreadyOcr,
  hiddenCount,
  ocrModelConfig,
  multiModelConfigs,
  renderOcrModelSelector,
  activeEngineHasCaptcha,
  setStatusMessage,
  onShowToast,
  toggleMultiOcrEngine,
}) => {
  const { t } = useTranslation();

  return (
    <div className="dense-card flex flex-col h-full min-w-0">
      <div className="dense-card-header">
        <div className="dense-card-title">
          <Layers size={15} color="var(--accent)" />
          <h3>{t('ocr.activeEngines', 'Silniki OCR')}</h3>
        </div>

        <EngineModeHeaderControls
          hideUnready={hideUnreadyOcr}
          hiddenCount={hiddenCount}
          onToggleHideUnready={toggleHideUnreadyOcr}
          readyFilterLabel={t('ocr.filterReady')}
          allFilterLabel={t('ocr.filterAll')}
          hiddenTooltip={t('ocr.hiddenOcrEnginesTooltip', { count: hiddenCount })}
          showAllTooltip={t('ocr.hideUnreadyOcrEnginesTooltip')}
          isMulti={isMultiOcr}
          selectedCount={selectedMultiOcrEngines.length}
          onSetMulti={handleToggleMultiOcr}
          singleLabel={t('ocr.modeSingle')}
          multiLabel={t('ocr.modeMulti')}
          singleTooltip={t('tooltips.singleOcrMode')}
          multiTooltip={t('tooltips.multiOcrMode')}
          singleTestId="ocr-mode-single"
          multiTestId="ocr-mode-multi"
        />
      </div>

      <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-col gap-2 min-w-0">
          <div className="flex flex-col min-w-0">
            <SearchableSelect
              id="ocr-engine-provider"
              value={activeSingleOcrEngine}
              onChange={(val) => setActiveSingleOcrEngine(val)}
              isMulti={isMultiOcr}
              selectedValues={selectedMultiOcrEngines}
              onMultiChange={(vals) => {
                const clamped = vals.length > 6 ? vals.slice(0, 6) : vals;
                setSelectedMultiOcrEngines(clamped);
                onUpdateSettings({
                  ...settings,
                  ocr: syncOcrSettingsForMultiEngines(settings.ocr, clamped),
                });
              }}
              groups={ocrGroups}
              placeholder={
                isMultiOcr
                  ? t('ocr.selectMultiOcrPlaceholder')
                  : t('ocr.selectOcrPlaceholder')
              }
              searchPlaceholder={t('ocr.searchOcrPlaceholder')}
              variant="card-tile"
            />

            {isMultiOcr && (
              <SelectedEnginePills
                items={resolveSelectedEnginePillItems({
                  selectedIds: selectedMultiOcrEngines,
                  groups: ocrGroups,
                  matchOption: (o, oid) =>
                    o.value === oid || canonicalizeOcrId(o.value) === canonicalizeOcrId(oid),
                  fallbackLabel: getOcrDisplayName,
                })}
                activeListLabel={t('ocr.activeListLabel')}
                removeTitle={t('ocr.removeFromOcrPool')}
                onRemove={toggleMultiOcrEngine}
              />
            )}
          </div>

          {/* OCR Engine Model Selector (Direct Model Switching) */}
          {!isMultiOcr && ocrModelConfig && renderOcrModelSelector(ocrModelConfig, false)}
          {isMultiOcr && multiModelConfigs.map((cfg) => renderOcrModelSelector(cfg, true))}

          {/* Captcha Resolver action banner if active engine needs captcha */}
          {activeEngineHasCaptcha && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <ShieldCheck size={14} className="text-amber-400 shrink-0" />
                <span className="truncate text-[11px]">{t('ocr.requiresRecaptcha')}</span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    logger.info('reCAPTCHA', 'Opening Google reCAPTCHA mini-resolver...');
                    await api.openGoogleCaptchaResolver('online');
                    setStatusMessage(t('ocr.recaptchaOpenedStatus'));
                    onShowToast?.(t('ocr.recaptchaOpenedToast'), 'info');
                  } catch (err: unknown) {
                    const msg = err instanceof Error ? err.message : String(err);
                    logger.error('reCAPTCHA', `reCAPTCHA resolver error: ${msg}`, err);
                    setStatusMessage(t('ocr.recaptchaErrorStatus', { error: msg }));
                    onShowToast?.(t('ocr.recaptchaErrorToast', { error: msg }), 'error', err);
                  }
                }}
                className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 transition-all cursor-pointer shrink-0"
                title={t('ocr.solveRecaptchaTooltip')}
              >
                {t('ocr.solveRecaptchaBtn')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Card Footer: ROI Area */}
      <div className="dense-card-footer">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] shrink-0">
          <Crop size={13} color="var(--accent)" />
          <span>{t('ocr.roiAreaLabel')}</span>
        </div>
        <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10.5px]">
          {(
            [
              { mode: 'off', label: t('ocr.roiModeSelect'), title: t('ocr.roiModeSelectTooltip') },
              { mode: 'on', label: t('ocr.roiModeSaveNew'), title: t('ocr.roiModeSaveNewTooltip') },
              { mode: 'saved', label: t('ocr.roiModeUseSaved'), title: t('ocr.roiModeUseSavedTooltip') },
            ] as const
          ).map((item) => (
            <button
              key={item.mode}
              type="button"
              title={item.title}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  ocr: { ...settings.ocr, last_ocr_area_mode: item.mode },
                })
              }
              className={`px-2 py-0.5 rounded text-[10.5px] transition-all font-medium ${
                settings.ocr.last_ocr_area_mode === item.mode
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
});
