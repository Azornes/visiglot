import { useState } from 'react';
import { ClipboardPaste, Check } from 'lucide-react';
import { Modal } from '../../shared-ui';
import { parseSubtitleInputBlock } from '../../services/subtitleOperations';
import { useTranslation } from '../../i18n';

interface BulkPasteDialogProps {
  startIndex: number;
  totalSubtitles: number;
  onSubmit: (translations: string[]) => void;
  onClose: () => void;
}

export const BulkPasteDialog = ({
  startIndex,
  totalSubtitles,
  onSubmit,
  onClose,
}: BulkPasteDialogProps) => {
  const { t } = useTranslation();
  const [text, setText] = useState('');

  const lines = parseSubtitleInputBlock(text, { preserveNumberedGaps: true });

  const availableSlots = totalSubtitles - startIndex;
  const countToApply = Math.min(lines.length, availableSlots);

  const handleApply = () => {
    if (lines.length > 0) {
      onSubmit(lines);
      onClose();
    }
  };

  return (
    <Modal
      onClose={onClose}
      title={t('subtitles.bulkPasteTitle', { defaultValue: 'Bulk Paste Translations' })}
      icon={<ClipboardPaste size={18} color="var(--accent)" />}
      maxWidth="640px"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-secondary">
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </button>
          <button
            type="button"
            data-testid="subtitles-bulk-paste-apply-btn"
            onClick={handleApply}
            disabled={lines.length === 0}
            className="btn-primary"
          >
            <Check size={14} />
            <span>{t('subtitles.pasteAndUpdate', { defaultValue: 'Paste & update' })}</span>
          </button>
        </>
      }
    >
      <p className="text-xs text-[var(--fg-dim)] leading-relaxed">
        {t('subtitles.bulkPasteDesc', {
          startLine: startIndex + 1,
          defaultValue:
            'Paste a block of translated text. Each line will be assigned to the next subtitle starting from row #{{startLine}}.',
        })}
      </p>

      <textarea
        data-testid="subtitles-bulk-paste-textarea"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('subtitles.bulkPastePlaceholder', {
          defaultValue: 'Paste translated lines here (one line = one subtitle)...',
        })}
        rows={12}
        className="form-input font-mono text-xs w-full leading-relaxed"
      />

      <div className="flex items-center justify-between text-xs text-[var(--fg-dim)] pt-1">
        <span>
          {t('subtitles.detectedLinesLabel', { defaultValue: 'Detected lines:' })}{' '}
          <strong className="text-[var(--fg-heading)]">{lines.length}</strong>
        </span>
        <span>
          {t('subtitles.subtitlesToUpdateLabel', { defaultValue: 'Subtitles to update:' })}{' '}
          <strong className="text-[var(--c-new)]">{countToApply}</strong>
        </span>
      </div>
    </Modal>
  );
};
