import React from 'react';
import { Download, Loader2, Play, Square, Star, Trash2, X } from 'lucide-react';
import type { TFunction } from 'i18next';
import { ProgressBar } from '../../../../shared-ui';
import {
  computeDownloadFraction,
  computeModelGrade,
  computeModelSpeedLevel,
  estimateVramGbFromSize,
  formatDownloadEta,
  formatModelBytes,
  formatModelRowTitle,
  getBackendRuntimeRequirement,
  recommendQuantForHardware,
  resolveModelLicenseTier,
  type HardwareTier,
} from '../../../../utils/modelCenter';
import type {
  AudioCppDownloadProgress,
  RuntimeModelCatalogItem,
  RuntimeModelInventoryItem,
} from '../../../../types';
import { getRequiredRuntimeShortName, type ActiveDownloadState } from './modelCenterHelpers';

export interface ModelCenterInventoryRowProps {
  t: TFunction;
  item: RuntimeModelInventoryItem;
  catalogMeta: RuntimeModelCatalogItem | undefined;
  activeJob: ActiveDownloadState | undefined;
  hardwareTier: HardwareTier;
  preferredLanguages: string[];
  catalogPicks: Map<string, 'recommended' | 'fastest' | 'accurate'>;
  selectedQuant: string | undefined;
  onSelectQuant: (itemKey: string, quant: string) => void;
  actionBusyKey: string | null;
  isDownloadingDrama: boolean;
  dramaProgress: AudioCppDownloadProgress | null;
  onCancelDownload: (itemKey: string, jobId: string) => void;
  onDownloadDrama3: () => void;
  onStartModelDownload: (item: RuntimeModelInventoryItem, quant?: string) => void;
  onLoadOrUnloadModel: (item: RuntimeModelInventoryItem) => void;
  onRequestDelete: (item: RuntimeModelInventoryItem) => void;
}

export const ModelCenterInventoryRow: React.FC<ModelCenterInventoryRowProps> = ({
  t,
  item,
  catalogMeta,
  activeJob,
  hardwareTier,
  preferredLanguages,
  catalogPicks,
  selectedQuant,
  onSelectQuant,
  actionBusyKey,
  isDownloadingDrama,
  dramaProgress,
  onCancelDownload,
  onDownloadDrama3,
  onStartModelDownload,
  onLoadOrUnloadModel,
  onRequestDelete,
}) => {
  const itemKey = `${item.backend}::${item.configuredReference}`;
  const prog = activeJob?.job?.progressPayload;
  const fraction = prog ? computeDownloadFraction(prog) : null;
  const rowTitle = formatModelRowTitle(item.displayName);
  const isDramaRow = item.backend === 'audiocpp';
  const missingRuntimeHint = t('modelCenter.runtimeMissingHintNamed', {
    runtime: getRequiredRuntimeShortName(getBackendRuntimeRequirement(item.backend)),
  });
  const rowQuants = item.availableQuants?.length
    ? item.availableQuants
    : (catalogMeta?.quants ?? []);
  const recQuant = recommendQuantForHardware(rowQuants, hardwareTier, catalogMeta?.defaultQuant);
  const chosenQuant = selectedQuant || item.installedQuant || recQuant || '';
  const chosenQuantObj = rowQuants.find(
    (q) => q.quant.toUpperCase() === chosenQuant.toUpperCase()
  );
  const displayDiskBytes = item.downloaded
    ? (item.sizeBytes ?? item.estimatedSizeBytes)
    : (chosenQuantObj?.sizeBytes ?? item.sizeBytes ?? item.estimatedSizeBytes);
  const displayVramGb = item.downloaded
    ? item.estimatedVramGb
    : estimateVramGbFromSize(chosenQuantObj?.sizeBytes, item.estimatedVramGb);
  const displaySpeed =
    hardwareTier === 'cpu'
      ? (catalogMeta?.perfCpu ?? catalogMeta?.perfAccel)
      : catalogMeta?.perfAccel;

  return (
    <div
      className={`px-3.5 py-2.5 transition-colors hover:bg-[var(--panel-hover)]/45 ${
        item.loaded
          ? 'bg-[var(--c-working)]/5'
          : item.downloaded
            ? 'bg-[var(--accent)]/5'
            : ''
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-[var(--fg-heading)]">
              {rowTitle}
            </span>
            {catalogMeta?.recommended && (
              <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] font-medium">
                <Star size={10} />
                {t('modelCenter.recommended')}
              </span>
            )}
            {(() => {
              const pick = catalogPicks.get(itemKey);
              if (!pick) return null;
              const pickColor =
                pick === 'accurate'
                  ? 'var(--c-working)'
                  : pick === 'fastest'
                    ? 'var(--c-new)'
                    : 'var(--accent)';
              return (
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${pickColor} 16%, transparent)`,
                    color: pickColor,
                  }}
                >
                  {pick === 'accurate'
                    ? t('modelCenter.pickAccurate')
                    : pick === 'fastest'
                      ? t('modelCenter.pickFastest')
                      : t('modelCenter.pickBestFit')}
                </span>
              );
            })()}
            {catalogMeta?.streaming && (
              <span
                className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--c-processing) 15%, transparent)',
                  color: 'var(--c-processing)',
                }}
              >
                {t('modelCenter.streamingBadge')}
              </span>
            )}
            {(() => {
              const grade = computeModelGrade(catalogMeta, preferredLanguages);
              if (!grade) return null;
              const gradeColor =
                grade.letter === 'A' || grade.letter === 'B'
                  ? 'var(--c-working)'
                  : grade.letter === 'C'
                    ? 'var(--c-processing)'
                    : 'var(--c-errored)';
              return (
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded font-semibold tabular-nums"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${gradeColor} 16%, transparent)`,
                    color: gradeColor,
                  }}
                  title={`WER/CER: ${grade.error.toFixed(1)}% (${preferredLanguages.join(', ')})`}
                >
                  {grade.letter} · {grade.error.toFixed(1)}%
                </span>
              );
            })()}
            {(() => {
              const lvl = computeModelSpeedLevel(displaySpeed);
              if (!lvl || !displaySpeed) return null;
              return (
                <span
                  className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] tabular-nums"
                  title={`${displaySpeed.toFixed(1)}× RT (${hardwareTier === 'cpu' ? 'CPU' : 'GPU'})`}
                >
                  {Array.from({ length: 4 }).map((_, barIdx) => (
                    <span
                      key={barIdx}
                      className="w-[2px] rounded-full"
                      style={{
                        height: `${5 + barIdx * 2}px`,
                        backgroundColor:
                          barIdx < lvl ? 'var(--accent)' : 'var(--border-strong)',
                      }}
                    />
                  ))}
                  <span className="ms-0.5">{Math.round(displaySpeed)}×</span>
                </span>
              );
            })()}
            {item.installedQuant && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent)]/12 text-[var(--accent)] font-mono">
                {item.installedQuant}
              </span>
            )}
            {catalogMeta?.modelCapabilities && (() => {
              const caps = catalogMeta.modelCapabilities;
              return (
                <>
                  {caps.voiceCloning && (
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-medium"
                      title={caps.notes || undefined}
                    >
                      {t('modelCenter.capBadge.clone')}
                    </span>
                  )}
                  {caps.voiceDesign && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-medium">
                      {t('modelCenter.capBadge.voiceDesign')}
                    </span>
                  )}
                  {caps.presetOnly && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-medium">
                      {t('modelCenter.capBadge.presetOnly')}
                    </span>
                  )}
                  {(caps.loraRuntime === 'session' || caps.loraRuntime === 'per_request') && (
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                        color: 'var(--accent)',
                      }}
                      title={
                        caps.loraRuntime === 'per_request'
                          ? t('modelCenter.capBadge.loraPerRequestTitle')
                          : t('modelCenter.capBadge.loraSessionTitle')
                      }
                    >
                      {caps.loraRuntime === 'per_request'
                        ? t('modelCenter.capBadge.loraLive')
                        : t('modelCenter.capBadge.lora')}
                    </span>
                  )}
                  {caps.loraTraining === 'supported' && (
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--c-working) 14%, transparent)',
                        color: 'var(--c-working)',
                      }}
                      title={
                        caps.trainingVramGb
                          ? t('modelCenter.capBadge.trainableVramTitle', { vram: caps.trainingVramGb })
                          : t('modelCenter.capBadge.trainableTitle')
                      }
                    >
                      {t('modelCenter.capBadge.trainable')}
                    </span>
                  )}
                  {caps.polishNative && (
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg)] font-semibold"
                      title={t('modelCenter.capBadge.polishNativeTitle')}
                    >
                      PL
                    </span>
                  )}
                </>
              );
            })()}
            {catalogMeta?.license &&
              (() => {
                const tier = resolveModelLicenseTier(catalogMeta);
                const tierStyle =
                  tier === 'commercial-safe'
                    ? {
                        backgroundColor:
                          'color-mix(in srgb, var(--c-working) 14%, transparent)',
                        color: 'var(--c-working)',
                      }
                    : tier === 'non-commercial'
                      ? {
                          backgroundColor:
                            'color-mix(in srgb, var(--c-errored) 15%, transparent)',
                          color: 'var(--c-errored)',
                        }
                      : tier === 'conditional'
                        ? {
                            backgroundColor:
                              'color-mix(in srgb, var(--c-new) 15%, transparent)',
                            color: 'var(--c-new)',
                          }
                        : undefined;
                const tierTitle =
                  tier === 'commercial-safe'
                    ? t('modelCenter.licenseSafe', {
                        defaultValue: 'Commercial-safe license',
                      })
                    : tier === 'non-commercial'
                      ? t('modelCenter.licenseNonCommercial', {
                          defaultValue: 'Non-commercial / research weights only',
                        })
                      : tier === 'conditional'
                        ? t('modelCenter.licenseConditional', {
                            defaultValue: 'Conditional / review license terms',
                          })
                        : undefined;
                return (
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-medium"
                    style={tierStyle}
                    title={tierTitle}
                  >
                    {catalogMeta.license}
                  </span>
                );
              })()}
          </div>
          {catalogMeta?.description && (
            <p
              className="text-[11px] text-[var(--fg-dim)] truncate"
              title={catalogMeta.description}
            >
              {catalogMeta.description}
            </p>
          )}
          {isDramaRow && !item.downloaded && (
            <p className="text-[11px] text-[var(--fg-dim)]">
              {t('modelCenter.dramaDownloadNote')}
            </p>
          )}
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-end gap-3 sm:gap-4 shrink-0">
          {!item.downloaded && rowQuants.length > 1 && (
            <select
              value={chosenQuant}
              onChange={(e) => onSelectQuant(itemKey, e.target.value)}
              aria-label={t('modelCenter.quantSelectLabel')}
              data-testid="model-center-quant-select"
              className="form-input text-[10px] font-mono !py-0.5 !px-1.5 h-[26px] cursor-pointer shrink-0"
            >
              {rowQuants.map((q) => (
                <option key={q.quant} value={q.quant}>
                  {q.quant} · {formatModelBytes(q.sizeBytes)}
                  {q.quant === recQuant ? ' ★' : ''}
                </option>
              ))}
            </select>
          )}
          <div className="flex items-center gap-3 sm:gap-4 text-[11px] text-[var(--fg-dim)] tabular-nums">
            <span className="sm:w-16 sm:text-center" title={t('modelCenter.sizeLabel')}>
              <span className="sm:hidden">{t('modelCenter.colDisk')}: </span>
              {formatModelBytes(displayDiskBytes)}
            </span>
            <span className="sm:w-16 sm:text-center" title="VRAM">
              <span className="sm:hidden">VRAM: </span>
              {displayVramGb != null ? `~${displayVramGb} GB` : '—'}
            </span>
          </div>

          <div className="sm:w-28 flex sm:justify-center shrink-0">
            <span
              className={`text-[10px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap ${
                item.loaded
                  ? 'bg-[var(--c-working)]/15 text-[var(--c-working)]'
                  : item.downloaded
                    ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                    : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
              }`}
            >
              {item.loaded
                ? t('modelCenter.statusLoaded')
                : item.downloaded
                  ? t('modelCenter.statusDownloaded')
                  : t('modelCenter.statusNotDownloaded')}
            </span>
          </div>

          <div className="sm:w-16 flex items-center justify-end sm:justify-center gap-1.5 shrink-0">
            {activeJob ? (
              <button
                type="button"
                onClick={() => onCancelDownload(itemKey, activeJob.jobId)}
                title={t('modelCenter.cancel')}
                aria-label={t('modelCenter.cancel')}
                className="btn-secondary inline-flex items-center justify-center w-7 h-7 !p-0 text-[var(--c-errored)]"
              >
                <X size={14} className="shrink-0" />
              </button>
            ) : isDramaRow ? (
              !item.downloaded && (
                <button
                  type="button"
                  onClick={onDownloadDrama3}
                  disabled={isDownloadingDrama}
                  title={
                    !item.runtimeAvailable
                      ? `${t('modelCenter.downloadDrama3')} — ${missingRuntimeHint}`
                      : t('modelCenter.downloadDrama3')
                  }
                  aria-label={t('modelCenter.downloadDrama3')}
                  className={`${
                    item.runtimeAvailable ? 'btn-primary' : 'btn-secondary'
                  } inline-flex items-center justify-center w-7 h-7 !p-0`}
                >
                  {isDownloadingDrama ? (
                    <Loader2 size={14} className="shrink-0 animate-spin" />
                  ) : (
                    <Download size={14} className="shrink-0" />
                  )}
                </button>
              )
            ) : (
              <>
                {!item.downloaded && item.canDownload && (
                  <button
                    type="button"
                    onClick={() => onStartModelDownload(item, chosenQuant || undefined)}
                    disabled={actionBusyKey === `dl-${itemKey}`}
                    title={
                      !item.runtimeAvailable
                        ? `${t('modelCenter.downloadAction')} — ${missingRuntimeHint}`
                        : t('modelCenter.downloadAction')
                    }
                    aria-label={t('modelCenter.downloadAction')}
                    className={`${
                      item.runtimeAvailable ? 'btn-primary' : 'btn-secondary'
                    } inline-flex items-center justify-center w-7 h-7 !p-0`}
                  >
                    {actionBusyKey === `dl-${itemKey}` ? (
                      <Loader2 size={14} className="shrink-0 animate-spin" />
                    ) : (
                      <Download size={14} className="shrink-0" />
                    )}
                  </button>
                )}
                {item.runtimeAvailable && (item.downloaded || item.loaded) && (
                  <button
                    type="button"
                    onClick={() => onLoadOrUnloadModel(item)}
                    disabled={actionBusyKey === `vram-${itemKey}`}
                    title={
                      item.loaded ? t('modelCenter.unloadAction') : t('modelCenter.loadAction')
                    }
                    aria-label={
                      item.loaded ? t('modelCenter.unloadAction') : t('modelCenter.loadAction')
                    }
                    className="btn-secondary inline-flex items-center justify-center w-7 h-7 !p-0"
                  >
                    {actionBusyKey === `vram-${itemKey}` ? (
                      <Loader2 size={14} className="shrink-0 animate-spin" />
                    ) : item.loaded ? (
                      <Square size={12} className="shrink-0" />
                    ) : (
                      <Play size={14} className="shrink-0" />
                    )}
                  </button>
                )}
                {item.canDelete && (
                  <button
                    type="button"
                    onClick={() => onRequestDelete(item)}
                    disabled={actionBusyKey === `del-${itemKey}`}
                    title={t('modelCenter.deleteAction')}
                    aria-label={t('modelCenter.deleteAction')}
                    className="btn-secondary inline-flex items-center justify-center w-7 h-7 !p-0 text-[var(--c-errored)]"
                  >
                    <Trash2 size={14} className="shrink-0" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {isDramaRow && isDownloadingDrama && dramaProgress && (
        <div className="mt-2 space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--fg-dim)]">
            <span className="truncate">{dramaProgress.fileName}</span>
            <span>
              {formatModelBytes(dramaProgress.downloadedBytes)}
              {dramaProgress.totalBytes
                ? ` / ${formatModelBytes(dramaProgress.totalBytes)}`
                : ''}
            </span>
          </div>
          <ProgressBar
            variant="bar"
            percent={
              dramaProgress.totalBytes && dramaProgress.totalBytes > 0
                ? (dramaProgress.downloadedBytes / dramaProgress.totalBytes) * 100
                : 15
            }
          />
        </div>
      )}

      {activeJob && (
        <div className="mt-2 space-y-1">
          <div className="flex flex-wrap justify-between gap-2 text-[11px] text-[var(--fg-dim)]">
            <span>{prog?.currentFile || item.configuredReference}</span>
            <span>
              {fraction !== null
                ? `${Math.round(fraction * 100)}%`
                : t('modelCenter.preparing')}
              {prog ? ` · ${formatModelBytes(prog.downloadedBytes)}` : ''}
              {prog?.totalBytes ? ` / ${formatModelBytes(prog.totalBytes)}` : ''}
              {prog?.etaSeconds ? ` · ETA ${formatDownloadEta(prog.etaSeconds)}` : ''}
            </span>
          </div>
          <ProgressBar variant="bar" percent={fraction !== null ? fraction * 100 : 12} />
        </div>
      )}
    </div>
  );
};
