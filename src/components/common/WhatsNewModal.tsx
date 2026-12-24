import React from 'react';
import { CheckCircle2, Sparkles } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { Modal } from '../../shared-ui';

export interface WhatsNewModalProps {
  isOpen: boolean;
  appVersion: string;
  onClose: () => void;
}

const HIGHLIGHT_KEYS = [
  'whatsNew.itemTranscribe06',
  'whatsNew.itemGrades',
  'whatsNew.itemJobQueue',
  'whatsNew.itemOverlayNotices',
  'whatsNew.itemPasteOptions',
  'whatsNew.itemPortableCli',
  'whatsNew.itemSqliteHistory',
] as const;

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({
  isOpen,
  appVersion,
  onClose,
}) => {
  const { t } = useTranslation();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('whatsNew.title', { version: appVersion })}
      subtitle={t('whatsNew.subtitle')}
      icon={<Sparkles size={16} className="text-[var(--accent)]" />}
      maxWidth="34rem"
    >
      <div data-testid="whats-new-modal" className="flex flex-col gap-3">
        <ul className="space-y-2.5">
          {HIGHLIGHT_KEYS.map((key) => (
            <li key={key} className="flex items-start gap-2.5 text-xs text-[var(--fg)]">
              <CheckCircle2
                size={14}
                className="shrink-0 mt-0.5"
                style={{ color: 'var(--c-working)' }}
              />
              <span className="leading-relaxed">{t(key)}</span>
            </li>
          ))}
        </ul>

        <div className="flex justify-end pt-2 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={onClose}
            className="btn-primary text-xs cursor-pointer"
          >
            {t('whatsNew.closeBtn')}
          </button>
        </div>
      </div>
    </Modal>
  );
};
