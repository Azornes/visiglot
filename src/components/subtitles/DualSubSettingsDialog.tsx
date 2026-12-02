import { useState } from 'react';
import { Download, Check, FolderOpen } from 'lucide-react';
import { save } from '@tauri-apps/plugin-dialog';
import { Modal } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import { logger } from '../../services/logger';
import {
  normalizeSecondaryAlphaPercent,
  normalizeSecondaryScalePercent,
} from '../../services/subtitleOperations';
import type { SubtitleSettings } from '../../types';
import { DualSubStylingFields } from './DualSubStylingFields';

interface DualSubSettingsDialogProps {
  initialSettings: SubtitleSettings;
  suggestedFileName: string;
  onExport: (options: {
    outputPath: string;
    useTranslated: boolean;
    mergeDual: boolean;
    secondaryOnTop: boolean;
    secondaryScale: number;
    secondaryAlpha: number;
    lineCharLimit: number;
  }) => void;
  onClose: () => void;
}

export const DualSubSettingsDialog = ({
  initialSettings,
  suggestedFileName,
  onExport,
  onClose,
}: DualSubSettingsDialogProps) => {
  const { t } = useTranslation();
  const [outputPath, setOutputPath] = useState(suggestedFileName);
  const [useTranslated, setUseTranslated] = useState(true);
  const [mergeDual, setMergeDual] = useState(initialSettings.merge_dual_subs);
  const [secondaryOnTop, setSecondaryOnTop] = useState(initialSettings.secondary_on_top);
  const [secondaryScale, setSecondaryScale] = useState(() =>
    normalizeSecondaryScalePercent(initialSettings.secondary_scale)
  );
  const [secondaryAlpha, setSecondaryAlpha] = useState(() =>
    normalizeSecondaryAlphaPercent(initialSettings.secondary_alpha)
  );
  const [lineCharLimit, setLineCharLimit] = useState(initialSettings.line_char_limit);

  const handleBrowseOutputPath = async () => {
    try {
      const selected = await save({
        title: t('subtitles.chooseExportPath', { defaultValue: 'Choose output file location' }),
        defaultPath: outputPath || suggestedFileName,
        filters: [
          {
            name:
              mergeDual || outputPath.endsWith('.ass')
                ? 'Advanced SubStation Alpha (*.ass)'
                : t('subtitles.subtitlesFilterLabel', { defaultValue: 'Subtitles (*.ass, *.srt, *.vtt, *.csv)' }),
            extensions: mergeDual || outputPath.endsWith('.ass') ? ['ass'] : ['ass', 'srt', 'vtt', 'csv'],
          },
        ],
      });
      if (typeof selected === 'string' && selected.trim()) {
        setOutputPath(selected.trim());
      }
    } catch (err) {
      logger.error('DualSubSettingsDialog', 'Export path selection error', err);
    }
  };

  const handleSubmit = () => {
    onExport({
      outputPath,
      useTranslated,
      mergeDual,
      secondaryOnTop,
      secondaryScale,
      secondaryAlpha,
      lineCharLimit,
    });
    onClose();
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={t('subtitles.exportModalTitle', { defaultValue: 'Subtitle Export & Bilingual Subtitles (Dual-Subs)' })}
      icon={<Download size={18} color="var(--accent)" />}
      maxWidth="560px"
      bodyClassName="text-xs"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary"
          >
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="btn-primary"
          >
            <Check size={14} />
            <span>{t('subtitles.saveAndExport', { defaultValue: 'Save & export' })}</span>
          </button>
        </>
      }
    >
      <div className="form-group">
        <label className="form-label">{t('subtitles.outputPathLabel', { defaultValue: 'Output file path:' })}</label>
        <div className="flex gap-2 items-center">
          <input
            type="text"
            value={outputPath}
            onChange={(e) => setOutputPath(e.target.value)}
            className="form-input font-mono text-xs flex-1"
          />
          <button
            type="button"
            onClick={handleBrowseOutputPath}
            className="btn-secondary flex items-center gap-1.5 shrink-0"
            style={{ padding: '6px 12px', fontSize: '11.5px' }}
            title={t('subtitles.browse', { defaultValue: 'Browse...' })}
          >
            <FolderOpen size={14} color="var(--accent)" />
            <span>{t('subtitles.browse', { defaultValue: 'Browse...' })}</span>
          </button>
        </div>
      </div>

      <div className="pt-2 border-t border-[var(--border)] flex flex-col gap-2.5">
        <label className="checkbox-tile compact">
          <input
            type="checkbox"
            checked={useTranslated}
            onChange={(e) => setUseTranslated(e.target.checked)}
          />
          <div className="checkbox-tile-content">
            <span className="tile-title">{t('subtitles.exportTranslated', { defaultValue: 'Export translated text' })}</span>
            <span className="tile-desc">{t('subtitles.exportTranslatedDesc', { defaultValue: 'When unchecked: exports subtitles with original text' })}</span>
          </div>
        </label>

        <label className="checkbox-tile compact">
          <input
            type="checkbox"
            checked={mergeDual}
            onChange={(e) => {
              setMergeDual(e.target.checked);
              if (e.target.checked && !outputPath.endsWith('.ass')) {
                setOutputPath(outputPath.replace(/\.[^.]+$/, '.ass'));
              }
            }}
          />
          <div className="checkbox-tile-content">
            <span className="tile-title text-[var(--accent)]">{t('subtitles.mergeDual', { defaultValue: 'Merge bilingual subtitles (ASS Dual-Subs)' })}</span>
            <span className="tile-desc">{t('subtitles.mergeDualDesc', { defaultValue: 'Displays both languages simultaneously with customizable styling' })}</span>
          </div>
        </label>
      </div>

      {mergeDual && (
        <DualSubStylingFields
          variant="modal"
          secondaryOnTop={secondaryOnTop}
          onChangeSecondaryOnTop={setSecondaryOnTop}
          secondaryScale={secondaryScale}
          onChangeSecondaryScale={setSecondaryScale}
          secondaryAlpha={secondaryAlpha}
          onChangeSecondaryAlpha={setSecondaryAlpha}
          lineCharLimit={{
            value: lineCharLimit,
            onChange: setLineCharLimit,
            min: 20,
            max: 80,
          }}
        />
      )}
    </Modal>
  );
};
