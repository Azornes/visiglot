import React from 'react';
import { useTranslation } from '../../i18n';
import { SettingRow, Switch } from '../../shared-ui';
import type { CudaGpuInfo } from '../../types';
import { filterSelectableCudaGpus } from './settingsSharedHelpers';

export interface CudaRuntimeSettingsRowsProps {
  cudaGpus: readonly CudaGpuInfo[];
  useGpu: boolean;
  gpuDevice: number | null | undefined;
  autoReleaseModels: boolean;
  onUseGpuChange: (checked: boolean) => void;
  onGpuDeviceChange: (device: number | null) => void;
  onAutoReleaseChange: (checked: boolean) => void;
  childrenAfterGpuDevice?: React.ReactNode;
}

export const CudaRuntimeSettingsRows: React.FC<CudaRuntimeSettingsRowsProps> = ({
  cudaGpus,
  useGpu,
  gpuDevice,
  autoReleaseModels,
  onUseGpuChange,
  onGpuDeviceChange,
  onAutoReleaseChange,
  childrenAfterGpuDevice,
}) => {
  const { t } = useTranslation();
  const selectableGpus = filterSelectableCudaGpus(cudaGpus);

  return (
    <>
      <SettingRow
        label={t('settings.runtimeUseGpuLabel')}
        description={t('settings.runtimeUseGpuDesc')}
        control={
          <Switch
            checked={useGpu}
            onChange={onUseGpuChange}
            ariaLabel={t('settings.runtimeUseGpuLabel')}
          />
        }
      />

      {useGpu && (
        <SettingRow
          label={t('settings.runtimeGpuDeviceLabel')}
          description={t('settings.runtimeGpuDeviceDesc')}
          control={
            <select
              aria-label={t('settings.runtimeGpuDeviceLabel')}
              value={gpuDevice === null || gpuDevice === undefined ? '' : String(gpuDevice)}
              onChange={(e) =>
                onGpuDeviceChange(e.target.value === '' ? null : Number(e.target.value))
              }
              className="form-input text-xs w-full sm:w-72 cursor-pointer"
            >
              <option value="">{t('settings.runtimeGpuAutoOption')}</option>
              {selectableGpus.map((gpu) => (
                <option key={String(gpu.cudaIndex)} value={String(gpu.cudaIndex)}>
                  GPU #{gpu.cudaIndex}: {gpu.name}
                </option>
              ))}
            </select>
          }
        />
      )}

      {childrenAfterGpuDevice}

      <SettingRow
        label={t('settings.runtimeAutoReleaseLabel')}
        description={t('settings.runtimeAutoReleaseDesc')}
        control={
          <Switch
            checked={autoReleaseModels}
            onChange={onAutoReleaseChange}
            ariaLabel={t('settings.runtimeAutoReleaseLabel')}
          />
        }
      />
    </>
  );
};
