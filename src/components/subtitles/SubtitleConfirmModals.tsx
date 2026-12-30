import React from 'react';
import { HelpCircle, Eraser, Trash2 } from 'lucide-react';
import { ConfirmModal, Modal } from '../../shared-ui';
import { useTranslation } from '../../i18n';

export interface SubtitleConfirmModalsProps {
  showResumePrompt: string | null;
  onResumeProgress: (resume: boolean) => void;
  showClearAllConfirm: boolean;
  onCloseClearAll: () => void;
  onConfirmClearAll: () => void;
  deleteEntriesConfirm: number[] | null;
  onCloseDeleteEntries: () => void;
  onConfirmDeleteEntries: () => void;
}

export const SubtitleConfirmModals: React.FC<SubtitleConfirmModalsProps> = ({
  showResumePrompt,
  onResumeProgress,
  showClearAllConfirm,
  onCloseClearAll,
  onConfirmClearAll,
  deleteEntriesConfirm,
  onCloseDeleteEntries,
  onConfirmDeleteEntries,
}) => {
  const { t } = useTranslation();

  return (
    <>
      {/* Resume Progress Dialog */}
      <Modal
        isOpen={Boolean(showResumePrompt)}
        onClose={() => onResumeProgress(false)}
        title={t('subtitles.resumeProgressTitle', { defaultValue: 'Saved Progress Found' })}
        icon={<HelpCircle size={18} color="var(--accent)" />}
        maxWidth="480px"
        bodyClassName="text-xs"
        footer={
          <>
            <button
              type="button"
              onClick={() => onResumeProgress(false)}
              className="btn-secondary"
            >
              {t('subtitles.startFresh', { defaultValue: 'Start fresh' })}
            </button>
            <button
              type="button"
              onClick={() => onResumeProgress(true)}
              className="btn-primary"
            >
              {t('subtitles.resumeProgressBtn', { defaultValue: 'Resume progress' })}
            </button>
          </>
        }
      >
        <p>
          {t('subtitles.resumeProgressBody', {
            defaultValue:
              'A saved state file (.progress.json) exists for this file. Would you like to resume translating from where you left off?',
          })}
        </p>
      </Modal>

      {/* Clear All Translations Modal */}
      <ConfirmModal
        isOpen={showClearAllConfirm}
        onClose={onCloseClearAll}
        onConfirm={onConfirmClearAll}
        title={t('subtitles.clearAllTranslationsConfirmTitle', { defaultValue: 'Clear all translations?' })}
        description={t('subtitles.clearAllTranslationsConfirmMsg', {
          defaultValue:
            'Are you sure you want to clear all translated text in this project? Original lines and timestamps will remain untouched. You can revert this with Undo.',
        })}
        cancelLabel={t('common.cancel', { defaultValue: 'Cancel' })}
        confirmLabel={t('subtitles.clearTranslations', { defaultValue: 'Clear translations' })}
        confirmIcon={<Eraser size={14} />}
        variant="danger"
        maxWidth="480px"
      />

      {/* Delete Entries Confirm Modal */}
      <ConfirmModal
        isOpen={Boolean(deleteEntriesConfirm)}
        onClose={onCloseDeleteEntries}
        onConfirm={onConfirmDeleteEntries}
        title={t('subtitles.deleteEntriesConfirmTitle', { defaultValue: 'Delete selected subtitles' })}
        description={t('subtitles.deleteEntriesConfirmMsg', {
          defaultValue:
            'Are you sure you want to permanently delete {{count}} selected subtitles (including timestamps and text)? Remaining subtitles will be renumbered.',
          count: deleteEntriesConfirm?.length || 0,
        })}
        cancelLabel={t('common.cancel', { defaultValue: 'Cancel' })}
        confirmLabel={t('subtitles.deleteEntries', { defaultValue: 'Permanently delete selected subtitles' })}
        confirmIcon={<Trash2 size={14} />}
        variant="danger"
        maxWidth="480px"
      />
    </>
  );
};
