import { useState } from 'react';
import { Download, Sliders, Check, FolderOpen } from 'lucide-react';
import { save } from '@tauri-apps/plugin-dialog';
import { Modal } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import { logger } from '../../services/logger';
import {
  normalizeSecondaryAlphaPercent,
  normalizeSecondaryScalePercent,
} from '../../services/subtitleOperations';
import type { SubtitleSettings } from '../../types';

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
        <div className="settings-card" style={{ padding: '14px' }}>
          <div className="flex items-center gap-2 font-semibold text-[var(--fg-heading)] mb-3">
            <Sliders size={15} color="var(--accent)" />
            {t('subtitles.dualStylingTitle', { defaultValue: 'Bilingual subtitle styling settings:' })}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-[var(--fg)]">
              <span>{t('subtitles.secondaryPosition', { defaultValue: 'Secondary subtitle position (original):' })}</span>
              <select
                value={secondaryOnTop ? 'top' : 'bottom'}
                onChange={(e) => setSecondaryOnTop(e.target.value === 'top')}
                className="sort-select"
                style={{ padding: '4px 24px 4px 10px', fontSize: '11.5px' }}
              >
                <option value="top">{t('subtitles.positionTop', { defaultValue: 'Top of screen' })}</option>
                <option value="bottom">{t('subtitles.positionBottom', { defaultValue: 'Bottom of screen (below translation)' })}</option>
              </select>
            </div>

            <div>
              <div className="flex justify-between text-[var(--fg-dim)] mb-1">
                <span>{t('subtitles.secondaryScale', { defaultValue: 'Secondary subtitle size scale:' })}</span>
                <span className="font-mono text-[var(--accent)] font-semibold">{secondaryScale}%</span>
              </div>
              <input
                type="range"
                min="40"
                max="120"
                value={secondaryScale}
                onChange={(e) => setSecondaryScale(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            <div>
              <div className="flex justify-between text-[var(--fg-dim)] mb-1">
                <span>{t('subtitles.secondaryAlpha', { defaultValue: 'Secondary subtitle transparency (Alpha):' })}</span>
                <span className="font-mono text-[var(--accent)] font-semibold">{secondaryAlpha}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="90"
                value={secondaryAlpha}
                onChange={(e) => setSecondaryAlpha(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            <div>
              <div className="flex justify-between text-[var(--fg-dim)] mb-1">
                <span>{t('subtitles.lineCharLimit', { defaultValue: 'Line character limit (word wrap):' })}</span>
                <span className="font-mono text-[var(--accent)] font-semibold">{lineCharLimit} {t('subtitles.charsUnit', { defaultValue: 'chars' })}</span>
              </div>
              <input
                type="range"
                min="20"
                max="80"
                value={lineCharLimit}
                onChange={(e) => setLineCharLimit(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
