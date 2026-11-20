import React from 'react';
import { HelpCircle, AlertTriangle, Eraser, Trash2 } from 'lucide-react';
import { Modal } from '../../shared-ui';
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
      <Modal
        isOpen={showClearAllConfirm}
        onClose={onCloseClearAll}
        title={t('subtitles.clearAllTranslationsConfirmTitle', { defaultValue: 'Clear all translations?' })}
        icon={<AlertTriangle size={18} color="var(--c-errored)" />}
        maxWidth="480px"
        bodyClassName="text-xs"
        footer={
          <>
            <button
              type="button"
              onClick={onCloseClearAll}
              className="btn-secondary"
            >
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </button>
            <button
              type="button"
              onClick={onConfirmClearAll}
              className="btn-primary"
              style={{ backgroundColor: 'var(--c-errored)', borderColor: 'var(--c-errored)' }}
            >
              <Eraser size={14} />
              <span>{t('subtitles.clearTranslations', { defaultValue: 'Clear translations' })}</span>
            </button>
          </>
        }
      >
        <p className="text-[var(--fg-dim)] leading-relaxed">
          {t('subtitles.clearAllTranslationsConfirmMsg', {
            defaultValue:
              'Are you sure you want to clear all translated text in this project? Original lines and timestamps will remain untouched. This action cannot be undone.',
          })}
        </p>
      </Modal>

      {/* Delete Entries Confirm Modal */}
      <Modal
        isOpen={Boolean(deleteEntriesConfirm)}
        onClose={onCloseDeleteEntries}
        title={t('subtitles.deleteEntriesConfirmTitle', { defaultValue: 'Delete selected subtitles' })}
        icon={<AlertTriangle size={18} color="var(--c-errored)" />}
        maxWidth="480px"
        bodyClassName="text-xs"
        footer={
          <>
            <button
              type="button"
              onClick={onCloseDeleteEntries}
              className="btn-secondary"
            >
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </button>
            <button
              type="button"
              onClick={onConfirmDeleteEntries}
              className="btn-primary"
              style={{ backgroundColor: 'var(--c-errored)', borderColor: 'var(--c-errored)' }}
            >
              <Trash2 size={14} />
              <span>{t('subtitles.deleteEntries', { defaultValue: 'Permanently delete selected subtitles' })}</span>
            </button>
          </>
        }
      >
        <p className="text-[var(--fg-dim)] leading-relaxed">
          {t('subtitles.deleteEntriesConfirmMsg', {
            defaultValue:
              'Are you sure you want to permanently delete {{count}} selected subtitles (including timestamps and text)? Remaining subtitles will be renumbered.',
            count: deleteEntriesConfirm?.length || 0,
          })}
        </p>
      </Modal>
    </>
  );
};
