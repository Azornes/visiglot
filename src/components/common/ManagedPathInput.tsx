import React from 'react';
import { Loader2, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PathInput, type PathInputProps } from '../../shared-ui';
import { useManagedFileDrop } from '../../hooks/useManagedFileDrop.ts';
import type { ManagedFileCategory } from '../../utils/managedFileDrop.ts';

export interface ManagedPathInputProps extends Omit<PathInputProps, 'mode' | 'disableDrop' | 'onPathDrop'> {
  /** Target managed subfolder (`voices`, `sounds`, or `model`). */
  category: ManagedFileCategory;
  /** Optional engine id when `category === 'model'`. */
  engineId?: string;
  /** Allowed file extensions for dropped files (defaults to `filters[0].extensions`). */
  allowedExtensions?: readonly string[];
  /** Drop priority in Tauri's native drag-drop coordinator (default 20). */
  dropPriority?: number;
}

/**
 * File path input that automatically copies dropped files into the appropriate
 * managed application folder and populates the field with the copied file path.
 */
export const ManagedPathInput: React.FC<ManagedPathInputProps> = ({
  category,
  engineId,
  allowedExtensions,
  dropPriority = 20,
  value,
  onChange,
  filters,
  disabled = false,
  readOnly = false,
  className = '',
  inputClassName = '',
  ...rest
}) => {
  const { t } = useTranslation();
  const effectiveExtensions = allowedExtensions ?? filters?.[0]?.extensions;

  const { dropRef, isDragOver, isImporting, dropError, clearDropError, dragProps } =
    useManagedFileDrop({
      category,
      engineId,
      allowedExtensions: effectiveExtensions,
      disabled,
      readOnly,
      priority: dropPriority,
      onImported: onChange,
    });

  return (
    <div
      ref={dropRef}
      {...dragProps}
      data-drag-over={isDragOver ? 'true' : undefined}
      className={`space-y-1 ${className}`.trim()}
    >
      <div
        className={`rounded transition-all ${
          isDragOver ? 'ring-2 ring-[var(--accent)]/40 bg-[var(--accent)]/10' : ''
        }`.trim()}
      >
        <PathInput
          {...rest}
          mode="file"
          filters={filters}
          value={value}
          onChange={(next) => {
            clearDropError();
            onChange(next);
          }}
          disabled={disabled || isImporting}
          readOnly={readOnly}
          disableDrop
          inputClassName={`${inputClassName} ${
            isDragOver ? '!border-[var(--accent)]' : ''
          }`.trim()}
        />
      </div>

      {isImporting && (
        <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--accent)]">
          <Loader2 size={11} className="animate-spin shrink-0" />
          <span>{t('settings.copyingDroppedFile')}</span>
        </div>
      )}

      {!isImporting && isDragOver && (
        <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--accent)]">
          <Upload size={11} className="shrink-0" />
          <span>{t('settings.dropFileToCopyHint')}</span>
        </div>
      )}

      {dropError && (
        <div role="alert" className="text-[10.5px] text-[var(--c-errored)]">
          {dropError}
        </div>
      )}
    </div>
  );
};
