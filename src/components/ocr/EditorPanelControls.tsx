import React from 'react';
import { Check, Copy, Layers, Trash2, Volume2 } from 'lucide-react';
import { CopyButton } from '../../shared-ui';
import { useTranslation } from '../../i18n';

export interface EditorPanelControlsProps {
  isMulti: boolean;
  onToggleMulti: () => void;
  multiTestId: string;
  multiButtonExtraClassName?: string;
  fontSize: 'sm' | 'base' | 'lg';
  onChangeFontSize: React.Dispatch<React.SetStateAction<'sm' | 'base' | 'lg'>>;
  isMono: boolean;
  onToggleMono: () => void;
  text: string;
  onSpeak: () => void;
  onClear: () => void;
  clearDisabled: boolean;
  clearTitle: string;
  beforeActionControls?: React.ReactNode;
  betweenCopyAndClearControls?: React.ReactNode;
}

/**
 * Shared header toolbar controls for OCR and Translation text panels (mode switch, typography, TTS, copy, clear).
 */
export const EditorPanelControls: React.FC<EditorPanelControlsProps> = ({
  isMulti,
  onToggleMulti,
  multiTestId,
  multiButtonExtraClassName = '',
  fontSize,
  onChangeFontSize,
  isMono,
  onToggleMono,
  text,
  onSpeak,
  onClear,
  clearDisabled,
  clearTitle,
  beforeActionControls,
  betweenCopyAndClearControls,
}) => {
  const { t } = useTranslation();
  const hasText = Boolean(text.trim());

  return (
    <>
      {/* Multi-Engine Toggle Button */}
      <button
        type="button"
        data-testid={multiTestId}
        onClick={onToggleMulti}
        className={`font-toggle-btn flex items-center gap-1 px-1.5 py-0.5 text-xs ${multiButtonExtraClassName} ${isMulti ? 'active' : ''}`}
        style={isMulti ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : undefined}
        title={t('tooltips.toggleMultiEngine')}
      >
        <Layers size={12} className="shrink-0" />
        <span>{isMulti ? t('ocr.modeMultiEngine') : t('ocr.modeSingle')}</span>
      </button>

      <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />

      {/* Typography controls */}
      <button
        type="button"
        dir="ltr"
        onClick={() => onChangeFontSize((f) => (f === 'lg' ? 'base' : 'sm'))}
        disabled={fontSize === 'sm'}
        className="font-toggle-btn px-1.5 py-0.5 text-xs"
        title={t('tooltips.decreaseFontSize')}
      >
        A⁻
      </button>
      <button
        type="button"
        dir="ltr"
        onClick={() => onChangeFontSize((f) => (f === 'sm' ? 'base' : 'lg'))}
        disabled={fontSize === 'lg'}
        className="font-toggle-btn px-1.5 py-0.5 text-xs"
        title={t('tooltips.increaseFontSize')}
      >
        A⁺
      </button>
      <button
        type="button"
        onClick={onToggleMono}
        className={`font-toggle-btn px-1.5 py-0.5 text-xs ${isMono ? 'active' : ''}`}
        title={isMono ? t('tooltips.fontSans') : t('tooltips.fontMono')}
      >
        {isMono ? 'Mono' : 'Sans'}
      </button>

      <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />

      {beforeActionControls}

      <button
        type="button"
        onClick={onSpeak}
        disabled={!hasText}
        className="icon-btn icon-btn-sm icon-btn-info"
        title={t('tooltips.readAloud')}
      >
        <Volume2 size={12} />
      </button>

      <CopyButton
        text={text}
        disabled={!hasText}
        size={12}
        className="icon-btn icon-btn-sm icon-btn-success"
        title={t('tooltips.copyToClipboard')}
      >
        {(copied) =>
          copied ? (
            <span className="copied-badge">
              <Check size={10} /> {t('common.copied')}
            </span>
          ) : (
            <Copy size={12} />
          )
        }
      </CopyButton>

      {betweenCopyAndClearControls}

      <button
        type="button"
        onClick={onClear}
        disabled={clearDisabled}
        className="icon-btn icon-btn-sm icon-btn-danger"
        title={clearTitle}
      >
        <Trash2 size={12} />
      </button>
    </>
  );
};
