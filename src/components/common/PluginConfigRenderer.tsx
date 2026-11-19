import React, { useState } from 'react';
import { Eye, EyeOff, AlertCircle, RotateCcw, FolderOpen } from 'lucide-react';
import type { AppSettings, PluginDescriptor, ModelStatus, ModelDownloadProgress } from '../../types';
import { PathInput } from '../../shared-ui';
import { ModelStatusCard } from './ModelStatusCard';
import { EngineStatusBanner } from './ActiveEngineConfigCard';
import {
  getPluginDisplayMeta,
  getPluginFieldValue,
  resolvePluginModelId,
  validatePluginField,
} from '../../utils/pluginSchemas';
import { useTranslation } from '../../i18n';

export interface PluginConfigRendererProps {
  pluginId: string;
  descriptor: PluginDescriptor;
  formData: AppSettings;
  onUpdateField: (fieldId: string, val: string | number | boolean) => void;
  onResetDefaults?: () => void;
  hideResetBar?: boolean;
  flat?: boolean;
  modelStatus?: ModelStatus | null;
  isDownloading?: boolean;
  modelProgress?: ModelDownloadProgress | null;
  downloadFeedback?: { type: 'success' | 'error'; title: string; message: string } | null;
  onDownloadModel?: (engine: string, modelId: string) => void;
  onOpenModelsFolder?: (engine?: string) => void;
  /** Optional contextual action buttons shown inside warning callout boxes (e.g., fallback engine switch). */
  statusActions?: React.ReactNode;
  footer?: React.ReactNode;
}

const VARIANT_SELECT_IDS = new Set(['tier', 'voice', 'pair']);

export const PluginConfigRenderer: React.FC<PluginConfigRendererProps> = ({
  pluginId,
  descriptor,
  formData,
  onUpdateField,
  onResetDefaults,
  hideResetBar = false,
  flat = true,
  modelStatus,
  isDownloading,
  modelProgress,
  downloadFeedback,
  onDownloadModel,
  onOpenModelsFolder,
  statusActions,
  footer,
}) => {
  const { t } = useTranslation();
  const [showSecretMap, setShowSecretMap] = useState<Record<string, boolean>>({});

  const toggleShowSecret = (fieldId: string) => {
    setShowSecretMap((prev) => ({ ...prev, [fieldId]: !prev[fieldId] }));
  };

  const renderValidationError = (errKey: string | null): string | null => {
    if (!errKey) return null;
    if (errKey.startsWith('plugin.valMin:')) {
      try {
        const data = JSON.parse(errKey.slice('plugin.valMin:'.length));
        return String(t('plugin.valMin', data) || `Minimum value is ${data.min}`);
      } catch {}
    }
    if (errKey.startsWith('plugin.valMax:')) {
      try {
        const data = JSON.parse(errKey.slice('plugin.valMax:'.length));
        return String(t('plugin.valMax', data) || `Maximum value is ${data.max}`);
      } catch {}
    }
    if (errKey === 'plugin.valRequired' || errKey === 'common.required') {
      return String(t('plugin.valRequired') || 'This field is required');
    }
    if (errKey === 'plugin.valUrl') {
      return String(t('plugin.valUrl') || 'URL must start with http:// or https://');
    }
    if (errKey === 'plugin.valExe') {
      return String(t('plugin.valExe') || 'Path must point to an executable (.exe)');
    }
    return String(errKey);
  };

  const req = descriptor.capabilities?.modelRequirement;
  const resolvedModelId = resolvePluginModelId(pluginId, descriptor, formData);
  const displayMeta = getPluginDisplayMeta(pluginId, descriptor.title, descriptor.description);

  const variantField = req
    ? descriptor.schema.find(
        (f) => f.type === 'select' && f.options && VARIANT_SELECT_IDS.has(f.id)
      )
    : undefined;

  const remainingFields = variantField
    ? descriptor.schema.filter((f) => f.id !== variantField.id)
    : descriptor.schema;

  const folderTargetField =
    req && onOpenModelsFolder
      ? remainingFields.find((f) => f.type === 'directory_path') ||
        remainingFields.find((f) => f.type === 'file_path' && f.id !== 'dll_path')
      : undefined;

  const hasSchemaFields = descriptor.schema && descriptor.schema.length > 0;
  const isZeroConfig = !hasSchemaFields && !req;

  if (isZeroConfig) {
    return (
      <EngineStatusBanner
        flat={flat}
        summary={{
          sectionTitle: displayMeta.title !== pluginId ? displayMeta.title : undefined,
          sectionDescription: displayMeta.description || undefined,
          title: String(t('plugin.zeroConfigTitle')),
          description: String(t('plugin.zeroConfigDesc')),
          tone: 'ready',
        }}
      />
    );
  }

  const variantControl = variantField?.options ? (
    <select
      aria-label={variantField.label}
      value={String(getPluginFieldValue(pluginId, variantField.id, formData) || variantField.defaultValue || '')}
      onChange={(e) => onUpdateField(variantField.id, e.target.value)}
      className="form-select flex-1 min-w-0 text-xs bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] rounded-md px-3 py-2 font-medium text-[var(--fg-heading)] cursor-pointer"
    >
      {variantField.options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  ) : undefined;

  const hasFieldErrors = descriptor.schema.some((field) =>
    Boolean(validatePluginField(field, getPluginFieldValue(pluginId, field.id, formData)))
  );

  return (
    <div className="divide-y divide-[var(--border)]/35 text-xs">
      {/* 0. Optional Reset Defaults Action Bar (used in standalone Plugins Detail card) */}
      {!hideResetBar && onResetDefaults && hasSchemaFields && (
        <div className="px-4 py-2.5 bg-[var(--control-bg)]/35 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--fg-dim)]">
            {displayMeta.headerTitle}
          </span>
          <button
            type="button"
            onClick={onResetDefaults}
            className="text-[11px] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] flex items-center gap-1 transition-colors cursor-pointer"
            title={String(t('plugin.resetDefaults', { defaultValue: 'Reset defaults for this plugin' }))}
          >
            <RotateCcw size={11} />
            <span>{t('plugin.resetDefaults', { defaultValue: 'Reset defaults' })}</span>
          </button>
        </div>
      )}

      {/* 1. Unified Top Status & Action Block (Model/Tool OR Config Status Callout) */}
      {req ? (
        <div>
          <ModelStatusCard
            engine={req.engine}
            modelId={resolvedModelId}
            title={req.title}
            description={req.description}
            canDownload={req.canDownload ?? true}
            isBinaryTool={req.isBinaryTool}
            downloadLabel={
              !modelStatus?.installed && req.downloadLabelKey
                ? String(t(req.downloadLabelKey))
                : undefined
            }
            variantControl={variantControl}
            showOpenFolderAction={!folderTargetField && Boolean(onOpenModelsFolder)}
            status={modelStatus}
            isDownloading={isDownloading}
            progress={modelProgress}
            flat={flat}
            onDownload={
              onDownloadModel ? () => onDownloadModel(req.engine, resolvedModelId) : undefined
            }
            onOpenFolder={
              onOpenModelsFolder ? () => onOpenModelsFolder(req.engine) : undefined
            }
          />
          {downloadFeedback && (
            <div
              className={`mx-4 mb-3.5 px-3.5 py-2.5 rounded-lg border text-xs ${
                downloadFeedback.type === 'success'
                  ? 'border-emerald-500/35 bg-emerald-500/[0.08] text-[var(--fg-heading)]'
                  : 'border-red-500/40 bg-red-500/[0.08] text-[var(--fg-heading)]'
              }`}
            >
              <div className="font-semibold mb-0.5">{downloadFeedback.title}</div>
              <div className="text-[11px] text-[var(--fg-dim)]">{downloadFeedback.message}</div>
            </div>
          )}
        </div>
      ) : (
        <EngineStatusBanner
          flat={flat}
          summary={{
            sectionTitle: displayMeta.title,
            sectionDescription: displayMeta.description || undefined,
            title: hasFieldErrors
              ? String(t('plugin.configRequiredStatus'))
              : String(t('plugin.configReadyStatus')),
            tone: hasFieldErrors ? 'warning' : 'ready',
            actions: hasFieldErrors ? statusActions : undefined,
          }}
        />
      )}

      {/* 2. Parameter Rows */}
      {remainingFields.map((field) => {
        const val = getPluginFieldValue(pluginId, field.id, formData);
        const showSecret = showSecretMap[field.id] || false;
        const errorKey = validatePluginField(field, val);
        const errorMsg = renderValidationError(errorKey);
        const hasError = Boolean(errorMsg);
        const borderClass = hasError
          ? 'border-amber-500/80 focus:border-amber-400'
          : 'border-[var(--border)] focus:border-[var(--accent)]';

        const attachOpenFolder =
          folderTargetField?.id === field.id && req && onOpenModelsFolder ? (
            <button
              type="button"
              onClick={() => onOpenModelsFolder(req.engine)}
              className="button button-secondary text-xs px-2.5 py-1.5 flex items-center gap-1.5 shrink-0 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] hover:text-[var(--fg-heading)] transition-colors cursor-pointer font-medium shadow-2xs"
              title={String(t('settings.openModelsFolder') || t('settings.openFolderShort'))}
            >
              <FolderOpen size={13} className="text-[var(--accent)]" />
              <span className="hidden sm:inline">
                {t('settings.openFolderShort') || t('settings.openModelsFolder')}
              </span>
            </button>
          ) : undefined;

        if (field.type === 'boolean') {
          return (
            <div key={field.id} className="px-4 py-3.5 flex items-center justify-between gap-4">
              <div className="min-w-0 space-y-0.5">
                <label className="text-xs font-semibold text-[var(--fg-heading)] flex items-center gap-1.5">
                  <span>{field.label}</span>
                  {field.required && (
                    <span className="text-[10px] text-amber-500 font-normal">
                      ({t('common.required', { defaultValue: 'Required' })})
                    </span>
                  )}
                </label>
                {field.hint && (
                  <p className="text-[11px] text-[var(--fg-dim)] leading-relaxed">{field.hint}</p>
                )}
              </div>
              <label className="switch shrink-0">
                <input
                  type="checkbox"
                  checked={Boolean(val)}
                  onChange={(e) => onUpdateField(field.id, e.target.checked)}
                />
                <span className="slider round" />
              </label>
            </div>
          );
        }

        return (
          <div key={field.id} className="px-4 py-3.5 space-y-2">
            <div className="space-y-0.5">
              <label className="text-xs font-semibold text-[var(--fg-heading)] flex items-center gap-1.5">
                <span>{field.label}</span>
                {field.required && (
                  <span className="text-[10px] text-amber-500 font-normal">
                    ({t('common.required', { defaultValue: 'Required' })})
                  </span>
                )}
              </label>
              {field.hint && (
                <p className="text-[11px] text-[var(--fg-dim)] leading-relaxed">{field.hint}</p>
              )}
            </div>

            {field.type === 'text' && (
              <input
                type="text"
                value={String(val || '')}
                onChange={(e) => onUpdateField(field.id, e.target.value)}
                placeholder={field.placeholder}
                className={`form-input text-xs w-full font-mono bg-[var(--control-bg)] border ${borderClass} rounded px-2.5 py-1.5`}
              />
            )}

            {field.type === 'secret' && (
              <div className="relative">
                <input
                  type={showSecret ? 'text' : 'password'}
                  value={String(val || '')}
                  onChange={(e) => onUpdateField(field.id, e.target.value)}
                  placeholder={field.placeholder}
                  className={`form-input text-xs w-full pr-8 font-mono bg-[var(--control-bg)] border ${borderClass} rounded px-2.5 py-1.5`}
                />
                <button
                  type="button"
                  onClick={() => toggleShowSecret(field.id)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-1 cursor-pointer transition-colors"
                  title={showSecret ? t('common.hide', { defaultValue: 'Hide' }) : t('common.show', { defaultValue: 'Show' })}
                >
                  {showSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </div>
            )}

            {field.type === 'file_path' && (
              <PathInput
                value={String(val || '')}
                onChange={(newPath) => onUpdateField(field.id, newPath)}
                mode="file"
                filters={field.fileFilter ? [field.fileFilter] : undefined}
                placeholder={field.placeholder}
                dialogTitle={field.label}
                extraActions={attachOpenFolder}
                className={hasError ? '!border-amber-500/80' : undefined}
              />
            )}

            {field.type === 'directory_path' && (
              <PathInput
                value={String(val || '')}
                onChange={(newPath) => onUpdateField(field.id, newPath)}
                mode="directory"
                placeholder={field.placeholder}
                dialogTitle={field.label}
                extraActions={attachOpenFolder}
                className={hasError ? '!border-amber-500/80' : undefined}
              />
            )}

            {field.type === 'select' && field.options && (
              <select
                value={String(val || field.defaultValue || '')}
                onChange={(e) => onUpdateField(field.id, e.target.value)}
                className={`form-select text-xs w-full bg-[var(--control-bg)] border ${borderClass} rounded px-2.5 py-1.5 font-medium text-[var(--fg)]`}
              >
                {field.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}

            {field.type === 'number' && (
              <input
                type="number"
                min={field.min}
                max={field.max}
                step={field.step}
                value={Number(val || field.defaultValue || 0)}
                onChange={(e) => onUpdateField(field.id, Number(e.target.value))}
                className={`form-input text-xs w-full max-w-[140px] font-mono bg-[var(--control-bg)] border ${borderClass} rounded px-2.5 py-1.5`}
              />
            )}

            {hasError && (
              <div className="flex items-center gap-1.5 text-[11px] text-amber-500 font-medium mt-1">
                <AlertCircle size={12} className="shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>
        );
      })}

      {/* 3. Optional Custom Footer */}
      {footer}
    </div>
  );
};
