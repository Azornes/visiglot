import React from 'react';
import { Layers, Eye, EyeOff, Crop, ShieldCheck } from 'lucide-react';
import { useTranslation } from '../../../i18n';
import type { AppSettings } from '../../../types';
import { SearchableSelect, type SearchableSelectGroup } from '../../common/SearchableSelect';
import { EngineIcon } from '../../common/EngineIcons';
import { getOcrDisplayName, canonicalizeOcrId } from '../../../utils/engineCategories';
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

export const MiddleCardOcr: React.FC<MiddleCardOcrProps> = ({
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

        <div className="flex items-center gap-1.5">
          {/* Filter Button: Only Configured / All */}
          <button
            type="button"
            onClick={toggleHideUnreadyOcr}
            className={`px-1.5 py-0.5 rounded text-[11px] font-medium border flex items-center gap-1 transition-all cursor-pointer ${
              hideUnreadyOcr
                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35 shadow-xs'
                : 'bg-[var(--bg)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]'
            }`}
            title={
              hideUnreadyOcr
                ? `Ukryto ${hiddenCount} nieskonfigurowanych silników OCR. Kliknij, aby pokazać wszystkie.`
                : 'Ukryj silniki OCR wymagające konfiguracji (brak pliku exe lub klucza API)'
            }
          >
            {hideUnreadyOcr ? <EyeOff size={11} /> : <Eye size={11} />}
            <span>{hideUnreadyOcr ? 'Gotowe' : 'Wszystkie'}</span>
            {hideUnreadyOcr && hiddenCount > 0 && (
              <span className="px-1 py-0 rounded-full bg-emerald-500/25 text-emerald-300 text-[9px] font-bold">
                -{hiddenCount}
              </span>
            )}
          </button>

          {/* Segmented Mode Switch: Single vs Multi-Engine */}
          <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[11px]">
            <button
              type="button"
              onClick={() => handleToggleMultiOcr(false)}
              className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 font-medium ${
                !isMultiOcr
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
              title={t('tooltips.singleOcrMode')}
            >
              <span>Single</span>
            </button>
            <button
              type="button"
              onClick={() => handleToggleMultiOcr(true)}
              className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 font-medium ${
                isMultiOcr
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
              title={t('tooltips.multiOcrMode')}
            >
              <span>Multi</span>
              {isMultiOcr && (
                <span className="px-1 py-0 rounded-full bg-white/20 text-[9px]">
                  {selectedMultiOcrEngines.length}
                </span>
              )}
            </button>
          </div>
        </div>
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
                  ocr: {
                    ...settings.ocr,
                    selected_multi_engines: clamped,
                    windows_local: clamped.includes('windows_ocr'),
                    google_free: clamped.includes('google_free'),
                    tesseract: clamped.includes('tesseract'),
                    rapid_ocr: clamped.includes('rapid_ocr'),
                    mirage_ocr: clamped.includes('mirage_ocr'),
                    baidu: clamped.includes('baidu'),
                    capture2text: clamped.includes('capture2text'),
                  },
                });
              }}
              groups={ocrGroups}
              placeholder={isMultiOcr ? 'Wybierz silniki do równoległego OCR...' : 'Wybierz silnik OCR...'}
              searchPlaceholder="Szukaj silnika OCR (Windows, Google, Rapid, Mirage)..."
              variant="card-tile"
            />

            {/* Multi-Engine Selected Quick Pills */}
            {isMultiOcr && selectedMultiOcrEngines.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 mt-1.5">
                <span className="text-[10px] text-[var(--fg-dim)] font-medium mr-0.5">Aktywne:</span>
                {selectedMultiOcrEngines.map((oid) => {
                  const allOpts = ocrGroups.flatMap((g) => g.options);
                  const opt = allOpts.find((o) => o.value === oid || canonicalizeOcrId(o.value) === canonicalizeOcrId(oid));
                  const name = opt?.label || getOcrDisplayName(oid);
                  return (
                    <span
                      key={oid}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[10.5px] font-medium text-[var(--fg-heading)]"
                    >
                      <EngineIcon id={opt?.iconId || oid} size={11} />
                      <span className="truncate max-w-[120px]">{name}</span>
                      {selectedMultiOcrEngines.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleMultiOcrEngine(oid);
                          }}
                          className="text-[var(--fg-dim)] hover:text-red-400 cursor-pointer ml-0.5 text-xs leading-none font-bold"
                          title="Usuń z puli silników OCR"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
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
                <span className="truncate text-[11px]">Wymaga Google reCAPTCHA</span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    logger.info('reCAPTCHA', 'Otwieranie okna mini-resolvera Google reCAPTCHA...');
                    await api.openGoogleCaptchaResolver('online');
                    setStatusMessage('Otwarto lekki Mini-Resolver reCAPTCHA.');
                    onShowToast?.('Otwarto lekki Mini-Resolver reCAPTCHA. Rozwiąż captcha w oknie.', 'info');
                  } catch (err: unknown) {
                    const msg = err instanceof Error ? err.message : String(err);
                    logger.error('reCAPTCHA', `Błąd otwierania resolvera reCAPTCHA: ${msg}`, err);
                    setStatusMessage(`Błąd reCAPTCHA: ${msg}`);
                    onShowToast?.(`Błąd resolvera reCAPTCHA: ${msg}`, 'error', err);
                  }
                }}
                className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 transition-all cursor-pointer shrink-0"
                title="Rozwiąż reCAPTCHA w osobnym oknie"
              >
                Rozwiąż reCAPTCHA
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Card Footer: Obszar ROI */}
      <div className="dense-card-footer">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] shrink-0">
          <Crop size={13} color="var(--accent)" />
          <span>Obszar ROI:</span>
        </div>
        <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10.5px]">
          {(
            [
              { mode: 'off', label: 'Zaznacz', title: 'Zaznacz celownikiem nowy obszar za każdym razem' },
              { mode: 'on', label: 'Zapisz nowy', title: 'Zaznacz celownikiem i zapamiętaj jako domyślny obszar' },
              { mode: 'saved', label: 'Użyj zapisany', title: 'Błyskawiczny OCR z ostatnio zapisanego obszaru ekranu' },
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
};
