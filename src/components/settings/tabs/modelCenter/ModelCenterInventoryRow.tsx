import React, { useState } from 'react';
import {
  ChevronRight,
  Download,
  FolderOpen,
  Loader2,
  Play,
  Square,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { TFunction } from 'i18next';
import { ProgressBar } from '../../../../shared-ui';
import { api } from '../../../../api/tauri';
import { logger } from '../../../../services/logger';
import {
  computeDownloadFraction,
  computeModelGrade,
  computeModelSpeedLevel,
  formatDownloadEta,
  formatModelBytes,
  getBackendRuntimeRequirement,
  getDisplayMetricsForItem,
  parseModelRowTitle,
  resolveModelLicenseTier,
  type HardwareTier,
  type QuantRecommendationOptions,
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
  activeHfJob: ActiveDownloadState | undefined;
  hardwareTier: HardwareTier;
  quantOptions?: QuantRecommendationOptions;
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
  onStartHfDownload: (item: RuntimeModelInventoryItem) => void;
  onLoadOrUnloadModel: (item: RuntimeModelInventoryItem) => void;
  onRequestDelete: (item: RuntimeModelInventoryItem) => void;
  onRequestDeleteHf: (item: RuntimeModelInventoryItem) => void;
  gridTemplate?: string;
  showQualityCol?: boolean;
  showSpeedCol?: boolean;
  showQuantCol?: boolean;
  showHfDetailsInline?: boolean;
}

export const ModelCenterInventoryRow: React.FC<ModelCenterInventoryRowProps> = ({
  t,
  item,
  catalogMeta,
  activeJob,
  activeHfJob,
  hardwareTier,
  quantOptions,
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
  onStartHfDownload,
  onLoadOrUnloadModel,
  onRequestDelete,
  onRequestDeleteHf,
  gridTemplate,
  showQualityCol = false,
  showSpeedCol = false,
  showQuantCol = false,
  showHfDetailsInline = false,
}) => {
  const [detailsOpen, setDetailsOpen] = useState(false);

  const itemKey = `${item.backend}::${item.configuredReference}`;
  const hfJobKey = `${itemKey}::hf`;
  const prog = activeJob?.job?.progressPayload;
  const fraction = prog ? computeDownloadFraction(prog) : null;
  const hfProg = activeHfJob?.job?.progressPayload;
  const hfFraction = hfProg ? computeDownloadFraction(hfProg) : null;
  const canDeleteHfCache = Boolean(
    item.hfCacheDownloaded &&
      item.hfCacheLocation &&
      item.hfCacheLocation.toLowerCase().includes('models--')
  );
  const hfEstimatedSizeBytes =
    typeof catalogMeta?.modelCapabilities?.hfEstimatedSizeBytes === 'number'
      ? catalogMeta.modelCapabilities.hfEstimatedSizeBytes
      : null;
  const hfCompanionRepos = catalogMeta?.modelCapabilities?.hfCompanionRepos ?? [];
  const getDriveLabel = (filePath?: string | null): string | null => {
    if (!filePath) return null;
    const match = filePath.replace(/^\\\\\?\\/, '').match(/^([A-Za-z]:)/);
    return match ? match[1].toUpperCase() : null;
  };
  const handleRevealPath = (filePath: string) => {
    void api.revealModelLocation(filePath).catch((err) => {
      logger.error('ModelCenterInventoryRow', 'Failed opening model location', err);
    });
  };
  const renderHfTrainingRow = (inline: boolean) => {
    if (!item.hfCacheRepoId) return null;
    return (
      <div
        className={`space-y-1.5 ${
          inline ? '' : 'pt-1.5 border-t border-[var(--border)]/60'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="text-[var(--fg-dim)]">
              {t('modelCenter.hfSafetensorsRowLabel')}:
            </span>
            <code
              className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg)] truncate max-w-[300px]"
              title={item.hfCacheLocation || item.hfCacheRepoId}
            >
              {item.hfCacheRepoId}
            </code>
            {item.hfCacheDownloaded ? (
              <>
                {getDriveLabel(item.hfCacheLocation) && (
                  <span className="text-[10px] px-1 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-mono shrink-0">
                    {getDriveLabel(item.hfCacheLocation)}
                  </span>
                )}
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded-full font-medium tabular-nums"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--c-processing) 15%, transparent)',
                    color: 'var(--c-processing)',
                  }}
                >
                  {formatModelBytes(item.hfCacheSizeBytes)}
                </span>
                {item.hfCacheLocation && (
                  <button
                    type="button"
                    onClick={() => handleRevealPath(item.hfCacheLocation!)}
                    title={t('modelCenter.openLocationBtn')}
                    aria-label={t('modelCenter.openLocationBtn')}
                    className="p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--accent)] hover:bg-[var(--panel-hover)] cursor-pointer shrink-0"
                  >
                    <FolderOpen size={11} />
                  </button>
                )}
              </>
            ) : (
              hfEstimatedSizeBytes != null && (
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--control-bg)] text-[var(--fg-dim)] font-medium tabular-nums"
                  title={t('modelCenter.hfEstimatedSizeHint')}
                >
                  ~{formatModelBytes(hfEstimatedSizeBytes)}
                </span>
              )
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {activeHfJob ? (
              <button
                type="button"
                onClick={() => onCancelDownload(hfJobKey, activeHfJob.jobId)}
                className="btn-secondary inline-flex items-center gap-1 text-[10px] !py-1 !px-2 text-[var(--c-errored)]"
              >
                <X size={11} />
                {t('modelCenter.cancel')}
              </button>
            ) : item.hfCacheDownloaded ? (
              canDeleteHfCache && (
                <button
                  type="button"
                  onClick={() => onRequestDeleteHf(item)}
                  disabled={actionBusyKey === `del-hf-${itemKey}`}
                  className="btn-secondary inline-flex items-center gap-1 text-[10px] !py-1 !px-2 text-[var(--c-errored)]"
                >
                  <Trash2 size={11} />
                  {t('modelCenter.deleteHfAction')}
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => onStartHfDownload(item)}
                disabled={actionBusyKey === `dl-${hfJobKey}`}
                className="btn-secondary inline-flex items-center gap-1 text-[10px] !py-1 !px-2"
                title={t('modelCenter.downloadHfHint')}
              >
                {actionBusyKey === `dl-${hfJobKey}` ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : (
                  <Download size={11} />
                )}
                {t('modelCenter.downloadHfAction')}
              </button>
            )}
          </div>
        </div>
        {hfCompanionRepos.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--fg-dim)]">
            <span>{t('modelCenter.hfCompanionsLabel')}:</span>
            {hfCompanionRepos.map((comp) => (
              <span
                key={comp.repoId}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg)] font-mono"
              >
                <span>{comp.repoId}</span>
                {typeof comp.estimatedSizeBytes === 'number' && (
                  <span className="text-[var(--fg-dim)] tabular-nums">
                    · ~{formatModelBytes(comp.estimatedSizeBytes)}
                  </span>
                )}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };
  const parsedTitle = parseModelRowTitle(item.displayName);
  const isDramaRow =
    item.backend === 'audiocpp' &&
    item.configuredReference.toLowerCase() === 'drama-3';
  const missingRuntimeHint = t('modelCenter.runtimeMissingHintNamed', {
    runtime: getRequiredRuntimeShortName(getBackendRuntimeRequirement(item.backend)),
  });
  const {
    rowQuants,
    recQuant,
    chosenQuant,
    chosenQuantObj,
    displayDiskBytes,
    displayVramGb,
    displaySpeed,
  } = getDisplayMetricsForItem(item, catalogMeta, hardwareTier, selectedQuant, quantOptions);

  const grade = computeModelGrade(catalogMeta, preferredLanguages);
  const speedLevel = computeModelSpeedLevel(displaySpeed);
  const pick = catalogPicks.get(itemKey);
  const licenseTier = catalogMeta?.license ? resolveModelLicenseTier(catalogMeta) : 'unknown';

  const subtitle = isDramaRow && !item.downloaded
    ? t('modelCenter.dramaDownloadNote')
    : parsedTitle.tagline || catalogMeta?.description || null;

  const gradeColor = grade
    ? grade.letter === 'A' || grade.letter === 'B'
      ? 'var(--c-working)'
      : grade.letter === 'C'
        ? 'var(--c-processing)'
        : 'var(--c-errored)'
    : null;

  const pickColor =
    pick === 'accurate'
      ? 'var(--c-working)'
      : pick === 'fastest'
        ? 'var(--c-new)'
        : 'var(--accent)';

  const licenseStyle =
    licenseTier === 'commercial-safe'
      ? {
          backgroundColor: 'color-mix(in srgb, var(--c-working) 14%, transparent)',
          color: 'var(--c-working)',
        }
      : licenseTier === 'non-commercial'
        ? {
            backgroundColor: 'color-mix(in srgb, var(--c-errored) 15%, transparent)',
            color: 'var(--c-errored)',
          }
        : licenseTier === 'conditional'
          ? {
              backgroundColor: 'color-mix(in srgb, var(--c-new) 15%, transparent)',
              color: 'var(--c-new)',
            }
          : undefined;

  const licenseTitle =
    licenseTier === 'commercial-safe'
      ? t('modelCenter.licenseSafe', { defaultValue: 'Commercial-safe license' })
      : licenseTier === 'non-commercial'
        ? t('modelCenter.licenseNonCommercial', {
            defaultValue: 'Non-commercial / research weights only',
          })
        : licenseTier === 'conditional'
          ? t('modelCenter.licenseConditional', {
              defaultValue: 'Conditional / review license terms',
            })
          : undefined;

  const renderGradeBadge = () =>
    grade && gradeColor ? (
      <span
        className="inline-flex items-center justify-center text-[10px] px-1.5 py-0.5 rounded font-semibold tabular-nums whitespace-nowrap"
        style={{
          backgroundColor: `color-mix(in srgb, ${gradeColor} 15%, transparent)`,
          color: gradeColor,
        }}
        title={`WER/CER: ${grade.error.toFixed(1)}% (${preferredLanguages.join(', ')})`}
      >
        {grade.letter} · {grade.error.toFixed(1)}%
      </span>
    ) : (
      <span className="text-[11px] text-[var(--fg-dim)]/50">—</span>
    );

  const renderSpeedMeter = () =>
    speedLevel && displaySpeed ? (
      <span
        className="inline-flex items-center justify-center gap-0.5 text-[10px] text-[var(--fg-dim)] tabular-nums whitespace-nowrap"
        title={`${displaySpeed.toFixed(1)}× RT (${hardwareTier === 'cpu' ? 'CPU' : 'GPU'})`}
      >
        {Array.from({ length: 4 }).map((_, barIdx) => (
          <span
            key={barIdx}
            className="w-[2px] rounded-full"
            style={{
              height: `${5 + barIdx * 2}px`,
              backgroundColor:
                barIdx < speedLevel ? 'var(--accent)' : 'var(--border-strong)',
            }}
          />
        ))}
        <span className="ms-0.5 text-[var(--fg)]">{Math.round(displaySpeed)}×</span>
      </span>
    ) : (
      <span className="text-[11px] text-[var(--fg-dim)]/50">—</span>
    );

  const renderQuantCell = () => {
    if (!item.downloaded && rowQuants.length > 1) {
      const selectedTitle = chosenQuantObj
        ? `${chosenQuantObj.quant} · ${formatModelBytes(chosenQuantObj.sizeBytes)}${
            chosenQuantObj.quant === recQuant ? ' ★' : ''
          }`
        : t('modelCenter.quantSelectLabel');
      return (
        <select
          value={chosenQuant}
          onChange={(e) => onSelectQuant(itemKey, e.target.value)}
          aria-label={t('modelCenter.quantSelectLabel')}
          title={selectedTitle}
          data-testid="model-center-quant-select"
          className="form-input text-[10px] font-mono !py-0.5 !px-1.5 h-[26px] w-full max-w-[92px] cursor-pointer"
        >
          {rowQuants.map((q) => (
            <option key={q.quant} value={q.quant}>
              {q.quant}
              {q.quant === recQuant ? ' ★' : ''}
            </option>
          ))}
        </select>
      );
    }
    const staticQuant = item.installedQuant || (rowQuants.length === 1 ? rowQuants[0].quant : '');
    if (staticQuant) {
      return (
        <span
          className={`inline-flex items-center justify-center text-[10px] px-1.5 py-0.5 rounded font-mono whitespace-nowrap ${
            item.installedQuant
              ? 'bg-[var(--accent)]/12 text-[var(--accent)]'
              : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
          }`}
        >
          {staticQuant}
        </span>
      );
    }
    return <span className="text-[11px] text-[var(--fg-dim)]/50">—</span>;
  };

  const renderActions = () => (
    <div className="flex items-center justify-end w-full gap-1 shrink-0">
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
            className="btn-secondary hover:!border-[var(--accent)] hover:!text-[var(--accent)] inline-flex items-center justify-center w-7 h-7 !p-0"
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
              className={`btn-secondary ${
                item.runtimeAvailable
                  ? 'hover:!border-[var(--accent)] hover:!text-[var(--accent)]'
                  : 'opacity-80'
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
  );

  const normalizedPrefs = new Set(
    preferredLanguages.map((l) => l.trim().toLowerCase().split(/[-_]/)[0]).filter(Boolean)
  );
  const accuracyEntries = catalogMeta?.accuracy
    ? Object.entries(catalogMeta.accuracy)
        .filter(([, val]) => typeof val === 'number' && Number.isFinite(val))
        .sort(([langA, errA], [langB, errB]) => {
          const prefA = normalizedPrefs.has(langA.toLowerCase()) ? 0 : 1;
          const prefB = normalizedPrefs.has(langB.toLowerCase()) ? 0 : 1;
          if (prefA !== prefB) return prefA - prefB;
          return errA - errB;
        })
    : [];

  return (
    <div
      className={`px-3.5 py-2 border-s-2 transition-colors hover:bg-[var(--panel-hover)]/45 ${
        item.loaded
          ? 'border-s-[var(--c-working)] bg-[var(--c-working)]/6'
          : item.downloaded
            ? 'border-s-[var(--accent)] bg-[var(--accent)]/5'
            : item.hfCacheDownloaded
              ? 'border-s-[var(--c-processing)] bg-[var(--c-processing)]/4'
              : 'border-s-transparent'
      }`}
    >
      <div
        className="flex flex-col gap-1.5 @[720px]:grid @[720px]:items-center @[720px]:gap-x-3 @[720px]:gap-y-0"
        style={gridTemplate ? { gridTemplateColumns: gridTemplate } : undefined}
      >
        {/* MODEL column */}
        <div className="min-w-0 flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setDetailsOpen((prev) => !prev)}
                aria-expanded={detailsOpen}
                aria-label={
                  detailsOpen ? t('modelCenter.detailsHide') : t('modelCenter.detailsShow')
                }
                title={
                  detailsOpen ? t('modelCenter.detailsHide') : t('modelCenter.detailsShow')
                }
                className="flex items-center gap-1 min-w-0 shrink-0 max-w-full text-start cursor-pointer group/title"
              >
                <ChevronRight
                  size={13}
                  className={`shrink-0 text-[var(--fg-dim)] group-hover/title:text-[var(--fg)] transition-transform duration-150 ${
                    detailsOpen ? 'rotate-90 text-[var(--accent)]' : 'rtl:rotate-180'
                  }`}
                />
                <span className="text-xs font-semibold text-[var(--fg-heading)] truncate group-hover/title:text-[var(--accent)] transition-colors">
                  {parsedTitle.name}
                </span>
              </button>

              <div className="flex items-center gap-1 min-w-0 flex-wrap">
                {catalogMeta?.recommended && (
                  <span
                    className="inline-flex items-center text-[var(--accent)]"
                    title={t('modelCenter.recommended')}
                    aria-label={t('modelCenter.recommended')}
                  >
                    <Star size={11} className="fill-current" />
                  </span>
                )}
                {(item.loaded || item.downloaded) && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium whitespace-nowrap leading-none ${
                      item.loaded
                        ? 'bg-[var(--c-working)]/15 text-[var(--c-working)]'
                        : 'bg-[var(--accent)]/15 text-[var(--accent)]'
                    }`}
                  >
                    {item.loaded
                      ? t('modelCenter.statusLoaded')
                      : item.modelRevision === 'gguf'
                        ? t('modelCenter.statusDownloadedGguf')
                        : t('modelCenter.statusDownloaded')}
                  </span>
                )}
                {item.hfCacheDownloaded && (!item.downloaded || item.modelRevision === 'gguf') && (
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded-full font-medium whitespace-nowrap leading-none"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--c-processing) 15%, transparent)',
                      color: 'var(--c-processing)',
                    }}
                    title={t('modelCenter.statusHfCacheHint', {
                      size: formatModelBytes(item.hfCacheSizeBytes),
                      repo: item.hfCacheRepoId || item.configuredReference,
                    })}
                  >
                    {t('modelCenter.statusHfCache')}
                  </span>
                )}
                {pick && (
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap leading-none"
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
                )}
                {catalogMeta?.streaming && (
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap leading-none"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--c-processing) 15%, transparent)',
                      color: 'var(--c-processing)',
                    }}
                  >
                    {t('modelCenter.streamingBadge')}
                  </span>
                )}
                {catalogMeta?.modelCapabilities && (() => {
                  const caps = catalogMeta.modelCapabilities;
                  return (
                    <>
                      {caps.voiceCloning && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-medium whitespace-nowrap leading-none"
                          title={caps.notes || undefined}
                        >
                          {t('modelCenter.capBadge.clone')}
                        </span>
                      )}
                      {caps.voiceDesign && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-medium whitespace-nowrap leading-none">
                          {t('modelCenter.capBadge.voiceDesign')}
                        </span>
                      )}
                      {caps.presetOnly && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-medium whitespace-nowrap leading-none">
                          {t('modelCenter.capBadge.presetOnly')}
                        </span>
                      )}
                      {(caps.loraRuntime === 'session' || caps.loraRuntime === 'per_request') && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap leading-none"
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
                          className="text-[10px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap leading-none"
                          style={{
                            backgroundColor: 'color-mix(in srgb, var(--c-working) 14%, transparent)',
                            color: 'var(--c-working)',
                          }}
                          title={
                            caps.trainingVramGb
                              ? t('modelCenter.capBadge.trainableVramTitle', {
                                  vram: caps.trainingVramGb,
                                })
                              : t('modelCenter.capBadge.trainableTitle')
                          }
                        >
                          {t('modelCenter.capBadge.trainable')}
                        </span>
                      )}
                      {caps.polishNative && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg)] font-semibold whitespace-nowrap leading-none"
                          title={t('modelCenter.capBadge.polishNativeTitle')}
                        >
                          PL
                        </span>
                      )}
                    </>
                  );
                })()}
                {catalogMeta?.license &&
                  (licenseTier === 'non-commercial' || licenseTier === 'conditional') && (
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap leading-none max-w-[180px] truncate"
                      style={licenseStyle}
                      title={`${catalogMeta.license} — ${licenseTitle}`}
                    >
                      {catalogMeta.license}
                    </span>
                  )}
              </div>
            </div>

            {/* Compact actions on narrow containers */}
            <div className="@[720px]:hidden">{renderActions()}</div>
          </div>

          {subtitle && (
            <p
              dir="ltr"
              className="text-[11px] text-[var(--fg-dim)] truncate ps-[17px] leading-snug text-start"
              title={catalogMeta?.description || subtitle}
            >
              {subtitle}
            </p>
          )}
        </div>

        {/* Wide container aligned columns */}
        {showQualityCol && (
          <div className="hidden @[720px]:flex justify-center">{renderGradeBadge()}</div>
        )}
        {showSpeedCol && (
          <div className="hidden @[720px]:flex justify-center">{renderSpeedMeter()}</div>
        )}
        {showQuantCol && (
          <div className="hidden @[720px]:flex justify-center min-w-0">
            {renderQuantCell()}
          </div>
        )}
        <div
          className="hidden @[720px]:flex flex-col items-end leading-tight tabular-nums"
          title={`${t('modelCenter.colDisk')}: ${formatModelBytes(displayDiskBytes)} · VRAM: ${
            displayVramGb != null ? `~${displayVramGb} GB` : '—'
          }${
            item.hfCacheDownloaded && item.hfCacheSizeBytes != null
              ? ` · ${t('modelCenter.hfCacheLabel')}: ${formatModelBytes(item.hfCacheSizeBytes)}`
              : ''
          }`}
        >
          <span className="text-[11px] font-medium text-[var(--fg)]">
            <bdi dir="ltr">{formatModelBytes(displayDiskBytes)}</bdi>
          </span>
          <span className="text-[10px] text-[var(--fg-dim)]">
            <bdi dir="ltr">{displayVramGb != null ? `~${displayVramGb} GB` : '—'}</bdi>
          </span>
        </div>
        <div className="hidden @[720px]:flex justify-center">{renderActions()}</div>

        {/* Narrow container compact metadata strip */}
        <div className="flex @[720px]:hidden flex-wrap items-center justify-between gap-2 ps-[17px]">
          <div className="flex flex-wrap items-center gap-2">
            {showQualityCol && grade && renderGradeBadge()}
            {showSpeedCol && speedLevel && renderSpeedMeter()}
            {showQuantCol && <div className="w-[88px]">{renderQuantCell()}</div>}
          </div>
          <div className="flex items-center gap-2 text-[11px] text-[var(--fg-dim)] tabular-nums">
            <span className="font-medium text-[var(--fg)]">
              <bdi dir="ltr">{formatModelBytes(displayDiskBytes)}</bdi>
            </span>
            {displayVramGb != null && (
              <span>
                <bdi dir="ltr">~{displayVramGb} GB VRAM</bdi>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Expandable details drawer */}
      {detailsOpen && (
        <div className="mt-2 ms-[17px] p-2.5 rounded-md border border-[var(--border)]/70 bg-[var(--panel)]/65 text-[11px] space-y-2">
          {catalogMeta?.description && (
            <p dir="ltr" className="text-[var(--fg)] leading-relaxed text-start">
              {catalogMeta.description}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[var(--fg-dim)]">
            <span className="inline-flex items-center gap-1.5">
              <span>{t('modelCenter.referenceLabel')}:</span>
              <code className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg)]">
                {item.configuredReference}
              </code>
            </span>
            {catalogMeta?.license && (
              <span className="inline-flex items-center gap-1.5">
                <span>{t('modelCenter.licenseLabel')}:</span>
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-medium"
                  style={licenseStyle}
                  title={licenseTitle}
                >
                  {catalogMeta.license}
                </span>
              </span>
            )}
            {chosenQuantObj?.filename && (
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <span>{t('modelCenter.colQuant')}:</span>
                <code className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg)] truncate max-w-[260px]">
                  {chosenQuantObj.filename} ({formatModelBytes(chosenQuantObj.sizeBytes)})
                </code>
              </span>
            )}
            {item.downloaded && item.location && (
              <span className="inline-flex items-center gap-1.5 min-w-0">
                {getDriveLabel(item.location) && (
                  <span className="text-[10px] px-1 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-mono shrink-0">
                    {getDriveLabel(item.location)}
                  </span>
                )}
                <code
                  className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg)] truncate max-w-[320px]"
                  title={item.location}
                >
                  {item.location}
                </code>
                <button
                  type="button"
                  onClick={() => handleRevealPath(item.location!)}
                  title={t('modelCenter.openLocationBtn')}
                  aria-label={t('modelCenter.openLocationBtn')}
                  className="p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--accent)] hover:bg-[var(--panel-hover)] cursor-pointer shrink-0"
                >
                  <FolderOpen size={11} />
                </button>
              </span>
            )}
            {item.hfCacheDownloaded && item.hfCacheLocation && (
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <span>{t('modelCenter.hfCacheLabel')}:</span>
                <code
                  className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg)] truncate max-w-[320px]"
                  title={item.hfCacheLocation}
                >
                  {item.hfCacheRepoId || item.configuredReference} ({formatModelBytes(item.hfCacheSizeBytes)})
                </code>
              </span>
            )}
            {catalogMeta?.languages && catalogMeta.languages.length > 0 && (
              <span
                className="inline-flex items-center gap-1.5"
                title={catalogMeta.languages.join(', ')}
              >
                <span>{t('modelCenter.languagesLabel')}:</span>
                <span className="text-[var(--fg)] tabular-nums">
                  {catalogMeta.languages.length > 10
                    ? `${catalogMeta.languages.slice(0, 10).join(', ')} +${
                        catalogMeta.languages.length - 10
                      }`
                    : catalogMeta.languages.join(', ')}
                </span>
              </span>
            )}
          </div>
          {accuracyEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[var(--fg-dim)] me-1">
                {t('modelCenter.werBreakdownLabel')}:
              </span>
              {accuracyEntries.slice(0, 10).map(([lang, err]) => (
                <span
                  key={lang}
                  className={`text-[10px] px-1.5 py-0.5 rounded tabular-nums ${
                    normalizedPrefs.has(lang.toLowerCase())
                      ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-semibold'
                      : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                  }`}
                >
                  {lang.toUpperCase()}: {err.toFixed(1)}%
                </span>
              ))}
              {accuracyEntries.length > 10 && (
                <span className="text-[10px] text-[var(--fg-dim)]">
                  +{accuracyEntries.length - 10}
                </span>
              )}
            </div>
          )}
          {renderHfTrainingRow(false)}
          {catalogMeta?.modelCapabilities?.notes && (
            <p className="text-[var(--fg-dim)] italic">
              {catalogMeta.modelCapabilities.notes}
            </p>
          )}
        </div>
      )}

      {!detailsOpen && showHfDetailsInline && item.hfCacheRepoId && (
        <div className="mt-2 ms-[17px] p-2 rounded-md border border-[var(--border)]/70 bg-[var(--panel)]/65 text-[11px]">
          {renderHfTrainingRow(true)}
        </div>
      )}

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

      {activeHfJob && (
        <div className="mt-2 space-y-1">
          <div className="flex flex-wrap justify-between gap-2 text-[11px] text-[var(--fg-dim)]">
            <span className="truncate">
              {t('modelCenter.statusHfCache')}: {hfProg?.currentFile || item.hfCacheRepoId || item.configuredReference}
            </span>
            <span>
              {hfFraction !== null
                ? `${Math.round(hfFraction * 100)}%`
                : t('modelCenter.preparing')}
              {hfProg ? ` · ${formatModelBytes(hfProg.downloadedBytes)}` : ''}
              {hfProg?.totalBytes ? ` / ${formatModelBytes(hfProg.totalBytes)}` : ''}
              {hfProg?.etaSeconds ? ` · ETA ${formatDownloadEta(hfProg.etaSeconds)}` : ''}
            </span>
          </div>
          <ProgressBar variant="bar" percent={hfFraction !== null ? hfFraction * 100 : 12} />
        </div>
      )}
    </div>
  );
};
