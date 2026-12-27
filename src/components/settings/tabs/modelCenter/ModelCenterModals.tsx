import React from 'react';
import type { TFunction } from 'i18next';
import { ConfirmModal } from '../../../../shared-ui';
import { formatModelBytes } from '../../../../utils/modelCenter';
import type { RuntimeModelCacheSummary, RuntimeModelInventoryItem } from '../../../../types';

export interface ModelCenterModalsProps {
  t: TFunction;
  deleteTarget: RuntimeModelInventoryItem | null;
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
  return (
    <>
      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={onCloseDelete}
        onConfirm={onConfirmDelete}
        title={t('modelCenter.deleteConfirmTitle')}
        description={t('modelCenter.deleteConfirmMessage', {
          name: deleteTarget?.displayName ?? '',
        })}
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
