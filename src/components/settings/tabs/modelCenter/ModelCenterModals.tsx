import React from 'react';
import type { TFunction } from 'i18next';
import { ConfirmModal } from '../../../../shared-ui';
import { formatModelBytes } from '../../../../utils/modelCenter';
import type { RuntimeModelCacheSummary, RuntimeModelInventoryItem } from '../../../../types';

export interface ModelCenterDeleteTarget {
  item: RuntimeModelInventoryItem;
  format: 'gguf' | 'hf';
}

export interface ModelCenterModalsProps {
  t: TFunction;
  deleteTarget: ModelCenterDeleteTarget | null;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
  confirmPruneCache: boolean;
  onClosePruneCache: () => void;
  onConfirmPruneCache: () => void;
  cacheSummary: RuntimeModelCacheSummary | null;
}

export const ModelCenterModals: React.FC<ModelCenterModalsProps> = ({
  t,
  deleteTarget,
  onCloseDelete,
  onConfirmDelete,
  confirmPruneCache,
  onClosePruneCache,
  onConfirmPruneCache,
  cacheSummary,
}) => {
  const isHfDelete = deleteTarget?.format === 'hf';
  return (
    <>
      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={onCloseDelete}
        onConfirm={onConfirmDelete}
        title={isHfDelete ? t('modelCenter.deleteHfConfirmTitle') : t('modelCenter.deleteConfirmTitle')}
        description={
          isHfDelete
            ? t('modelCenter.deleteHfConfirmMessage', {
                name: deleteTarget?.item.hfCacheRepoId || deleteTarget?.item.displayName || '',
              })
            : t('modelCenter.deleteConfirmMessage', {
                name: deleteTarget?.item.displayName ?? '',
              })
        }
        confirmLabel={t('modelCenter.deleteConfirmBtn')}
        variant="danger"
      />

      <ConfirmModal
        isOpen={confirmPruneCache}
        onClose={onClosePruneCache}
        onConfirm={onConfirmPruneCache}
        title={t('modelCenter.pruneConfirmTitle')}
        description={t('modelCenter.pruneConfirmMessage', {
          size: formatModelBytes(cacheSummary?.reclaimableBytes ?? 0),
        })}
        confirmLabel={t('modelCenter.pruneCache')}
        variant="danger"
      />
    </>
  );
};
