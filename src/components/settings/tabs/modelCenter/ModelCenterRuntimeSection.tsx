import React from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  Server,
  ShieldCheck,
  Square,
  Terminal,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import type { TFunction } from 'i18next';
import { CollapsibleCard, SettingSection } from '../../../../shared-ui';
import type {
  AudioCppStatusResponse,
  CudaGpuInfo,
  PythonBackendRuntimeStatus,
  PythonSetupStatus,
} from '../../../../types';

export interface ModelCenterRuntimeSectionProps {
  t: TFunction;
  ffmpegOk: boolean | null;
  cudaGpus: CudaGpuInfo[];
  runtimeStatus: PythonBackendRuntimeStatus | null;
  audiocppStatus: AudioCppStatusResponse | null;
  audiocppSetup: PythonSetupStatus | null;
  audiocppBackendChoice: 'cuda' | 'vulkan' | 'cpu';
  onAudiocppBackendChoiceChange: (choice: 'cuda' | 'vulkan' | 'cpu') => void;
  actionBusyKey: string | null;
  stats: { installedCount: number; totalCount: number };
  showRequirementsReport: boolean;
  onShowRequirementsReportChange: (show: boolean) => void;
  setupLogsCollapsed: boolean;
  onToggleSetupLogsCollapsed: () => void;
  onRefreshAll: (withSpinner?: boolean) => Promise<void>;
  onInstallTranscribeRuntime: () => Promise<void>;
  onRestartNativeBackend: () => Promise<void>;
  onStopNativeBackend: () => Promise<void>;
  onStartAudiocppSetup: (force?: boolean) => Promise<void>;
  onStopAudiocpp: () => Promise<void>;
}

export const ModelCenterRuntimeSection: React.FC<ModelCenterRuntimeSectionProps> = ({
  t,
  ffmpegOk,
  cudaGpus,
  runtimeStatus,
  audiocppStatus,
  audiocppSetup,
  audiocppBackendChoice,
  onAudiocppBackendChoiceChange,
  actionBusyKey,
  stats,
  showRequirementsReport,
  onShowRequirementsReportChange,
  setupLogsCollapsed,
  onToggleSetupLogsCollapsed,
  onRefreshAll,
  onInstallTranscribeRuntime,
  onRestartNativeBackend,
  onStopNativeBackend,
  onStartAudiocppSetup,
  onStopAudiocpp,
}) => {
  return (
    <SettingSection
      title={t('modelCenter.runtimeSectionTitle')}
      description={t('modelCenter.runtimeSectionDesc')}
    >
      <div className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border)]/50">
          <span className="text-xs text-[var(--fg-dim)]">
            {t('modelCenter.checkAllHint')}
          </span>
          <button
            type="button"
            onClick={async () => {
              await onRefreshAll(true);
              onShowRequirementsReportChange(true);
            }}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-2.5 py-1"
          >
            <ShieldCheck size={13} className="text-[var(--accent)]" />
            <span>{t('modelCenter.checkAllBtn')}</span>
          </button>
        </div>

        {showRequirementsReport && (
          <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <strong className="text-[var(--fg-heading)]">
                {t('modelCenter.checkAllSummaryTitle')}
              </strong>
              <button
                type="button"
                onClick={() => onShowRequirementsReportChange(false)}
                className="icon-btn icon-btn-sm"
                aria-label={t('common.close')}
              >
                <X size={12} />
              </button>
            </div>
            <ul className="space-y-1 text-[11px]">
              <li className="flex items-center gap-2">
                {ffmpegOk ? (
                  <CheckCircle2 size={13} className="text-[var(--c-working)]" />
                ) : (
                  <XCircle size={13} className="text-[var(--c-errored)]" />
                )}
                <span>
                  FFmpeg / FFprobe:{' '}
                  <strong>{ffmpegOk ? 'OK' : t('modelCenter.missing')}</strong>
                </span>
              </li>
              <li className="flex items-center gap-2">
                {cudaGpus.some((g) => g.selectable) ? (
                  <CheckCircle2 size={13} className="text-[var(--c-working)]" />
                ) : (
                  <XCircle size={13} className="text-[var(--c-awaiting_permission)]" />
                )}
                <span>
                  CUDA / GPU:{' '}
                  <strong>
                    {cudaGpus.find((g) => g.selectable)?.name || t('modelCenter.cpuOnly')}
                  </strong>
                </span>
              </li>
              <li className="flex items-center gap-2">
                {runtimeStatus?.adapters.some((a) => a.backend === 'whisper' && a.available) ? (
                  <CheckCircle2 size={13} className="text-[var(--c-working)]" />
                ) : (
                  <XCircle size={13} className="text-[var(--c-awaiting_permission)]" />
                )}
                <span>
                  transcribe.cpp (GGUF):{' '}
                  <strong>
                    {runtimeStatus?.adapters.some((a) => a.backend === 'whisper' && a.available)
                      ? t('modelCenter.statusInstalled')
                      : t('modelCenter.statusNotInstalled')}
                  </strong>{' '}
                  ({runtimeStatus?.adapters.filter((a) => a.available).length ?? 0}/
                  {runtimeStatus?.adapters.length ?? 0})
                </span>
              </li>
              <li className="flex items-center gap-2">
                {audiocppStatus?.installed ? (
                  <CheckCircle2 size={13} className="text-[var(--c-working)]" />
                ) : (
                  <XCircle size={13} className="text-[var(--c-awaiting_permission)]" />
                )}
                <span>
                  audio.cpp (GGUF):{' '}
                  <strong>
                    {audiocppStatus?.installed
                      ? t('modelCenter.statusInstalled')
                      : t('modelCenter.statusNotInstalled')}
                  </strong>
                </span>
              </li>
              <li className="flex items-center gap-2">
                {stats.installedCount > 0 ? (
                  <CheckCircle2 size={13} className="text-[var(--c-working)]" />
                ) : (
                  <XCircle size={13} className="text-[var(--c-awaiting_permission)]" />
                )}
                <span>
                  {t('modelCenter.inventoryTitle')}:{' '}
                  <strong>
                    {stats.installedCount}/{stats.totalCount}
                  </strong>
                </span>
              </li>
            </ul>
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* transcribe.cpp Native GGUF Worker Status */}
          <div className="p-3.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Server size={15} className="text-[var(--accent)] shrink-0" />
                  <span className="text-sm font-medium text-[var(--fg-heading)] leading-snug">
                    {t('modelCenter.transcribeRuntimeTitle')}
                  </span>
                </div>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-medium shrink-0 whitespace-nowrap ${
                    runtimeStatus?.loadedModels
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/35'
                      : runtimeStatus?.adapters.some((a) => a.backend === 'whisper' && a.available)
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'bg-[var(--c-errored)]/15 text-[var(--c-errored)] border border-[var(--c-errored)]/30'
                  }`}
                >
                  {runtimeStatus?.loadedModels
                    ? `${t('modelCenter.statusRunning')} (${runtimeStatus.pid ? `PID ${runtimeStatus.pid}` : 'GGUF'})`
                    : runtimeStatus?.adapters.some((a) => a.backend === 'whisper' && a.available)
                      ? t('modelCenter.statusStandby')
                      : t('modelCenter.statusNotInstalled')}
                </span>
              </div>

              <div className="text-xs text-[var(--fg-dim)] space-y-1">
                <div>{t('modelCenter.transcribeRuntimeDesc')}</div>
                <div className="text-[11px] text-[var(--fg-dim)]">
                  {t('modelCenter.transcribeRequiredFor')}
                </div>
                <div className="flex flex-wrap gap-3 text-[11px]">
                  <span>
                    transcribe.dll:{' '}
                    <strong>
                      {runtimeStatus?.adapters.some((a) => a.backend === 'whisper' && a.available)
                        ? 'OK'
                        : t('modelCenter.missing')}
                    </strong>
                  </span>
                  <span>
                    FFmpeg/FFprobe:{' '}
                    <strong>{ffmpegOk ? 'OK' : t('modelCenter.missing')}</strong>
                  </span>
                  <span>
                    CUDA:{' '}
                    <strong>
                      {cudaGpus.some((g) => g.selectable) ? 'OK' : t('modelCenter.cpuOnly')}
                    </strong>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!runtimeStatus?.adapters.some(
                (a) => (a.package === 'transcribe.cpp' || a.backend === 'whisper') && a.available
              ) && (
                <button
                  type="button"
                  onClick={() => void onInstallTranscribeRuntime()}
                  disabled={actionBusyKey === 'rt-install'}
                  className="btn-primary inline-flex items-center gap-1.5 text-xs h-[32px] !py-0 !px-3"
                >
                  {actionBusyKey === 'rt-install' ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Download size={12} />
                  )}
                  {actionBusyKey === 'rt-install'
                    ? t('modelCenter.setupRunning')
                    : t('modelCenter.installTranscribe')}
                </button>
              )}
              <button
                type="button"
                onClick={() => void onRestartNativeBackend()}
                disabled={actionBusyKey === 'rt-restart'}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[32px] !py-0 !px-3"
              >
                <RefreshCw size={12} />
                {t('modelCenter.restartWorker')}
              </button>
              {runtimeStatus?.running && (
                <button
                  type="button"
                  onClick={() => void onStopNativeBackend()}
                  disabled={actionBusyKey === 'rt-stop'}
                  className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[32px] !py-0 !px-3"
                >
                  <Square size={12} />
                  {t('modelCenter.stopWorker')}
                </button>
              )}
            </div>
          </div>

          {/* audio.cpp Native GGUF Server */}
          <div className="p-3.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Activity size={15} className="text-[var(--accent)] shrink-0" />
                  <span className="text-sm font-medium text-[var(--fg-heading)] leading-snug">
                    {t('modelCenter.audiocppTitle')}
                  </span>
                </div>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-medium shrink-0 whitespace-nowrap ${
                    audiocppStatus?.running
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/35'
                      : audiocppStatus?.installed
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'bg-[var(--control-bg)] text-[var(--fg)] border border-[var(--border-strong)]'
                  }`}
                >
                  {audiocppStatus?.running
                    ? t('modelCenter.statusRunning')
                    : audiocppStatus?.installed
                      ? t('modelCenter.statusInstalled')
                      : t('modelCenter.statusNotInstalled')}
                </span>
              </div>

              <div className="text-xs text-[var(--fg-dim)] space-y-1">
                <div>{t('modelCenter.audiocppDesc')}</div>
                <div className="text-[11px] text-[var(--fg-dim)]">
                  {t('modelCenter.audiocppRequiredFor')}
                </div>
                <div className="flex flex-wrap gap-3 text-[11px]">
                  <span>
                    Drama 3 GGUF: <strong>{audiocppStatus?.drama3Models.length ?? 0}</strong>
                  </span>
                  <span>
                    ASR/Align:{' '}
                    <strong>
                      {audiocppStatus?.asrModels.filter((m) => m.localReady).length ?? 0}/
                      {audiocppStatus?.asrModels.length ?? 0}
                    </strong>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={audiocppBackendChoice}
                onChange={(e) =>
                  onAudiocppBackendChoiceChange(e.target.value as 'cuda' | 'vulkan' | 'cpu')
                }
                aria-label={t('modelCenter.audiocppBackendLabel')}
                className="form-input text-xs h-[32px] !py-0 !px-2.5 w-24 cursor-pointer"
              >
                <option value="cuda">CUDA</option>
                <option value="vulkan">Vulkan</option>
                <option value="cpu">CPU</option>
              </select>
              <button
                type="button"
                onClick={() => void onStartAudiocppSetup(false)}
                disabled={Boolean(audiocppSetup?.running) || actionBusyKey === 'ac-setup'}
                className="btn-primary inline-flex items-center gap-1.5 text-xs h-[32px] !py-0 !px-3"
              >
                {audiocppSetup?.running ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Wrench size={12} />
                )}
                {audiocppStatus?.installed
                  ? t('modelCenter.updateAudiocpp')
                  : t('modelCenter.installAudiocpp')}
              </button>
              {audiocppStatus?.running && (
                <button
                  type="button"
                  onClick={() => void onStopAudiocpp()}
                  disabled={actionBusyKey === 'ac-stop'}
                  className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[32px] !py-0 !px-3"
                >
                  <Square size={12} />
                  {t('modelCenter.stopWorker')}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="px-3 py-2 rounded-lg border border-[var(--border)]/70 bg-[var(--bg)] text-[11px] text-[var(--fg-dim)]">
          {t('modelCenter.otherEnginesHint')}
        </div>

        {audiocppSetup?.log && (
          <CollapsibleCard
            title={t('modelCenter.setupLogsTitle')}
            icon={<Terminal size={14} />}
            isCollapsed={setupLogsCollapsed}
            onToggleCollapse={onToggleSetupLogsCollapsed}
          >
            <pre className="text-[11px] font-mono bg-[var(--bg)] border border-[var(--border)] rounded-lg p-3 max-h-56 overflow-auto whitespace-pre-wrap text-[var(--fg-dim)]">
              {audiocppSetup.log}
            </pre>
          </CollapsibleCard>
        )}
      </div>
    </SettingSection>
  );
};
