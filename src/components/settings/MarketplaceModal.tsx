import React from 'react';
import { Modal } from '../../shared-ui';
import { MarketplaceView } from './MarketplaceView';

export interface MarketplaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPluginInstalledOrUpdated: () => void;
}

export const MarketplaceModal: React.FC<MarketplaceModalProps> = ({
  isOpen,
  onClose,
  onPluginInstalledOrUpdated,
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title=""
      maxWidth="max-w-5xl"
    >
      <MarketplaceView onPluginInstalledOrUpdated={onPluginInstalledOrUpdated} />
    </Modal>
  );
};
