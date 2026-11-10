import React, { useState } from 'react';
import { Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import type { AppSettings, PluginDescriptor, ModelStatus, ModelDownloadProgress } from '../../types';
import { PathInput } from './PathInput';
import { ModelStatusCard } from './ModelStatusCard';
import { getPluginFieldValue } from '../../utils/pluginSchemas';
import { useTranslation } from '../../i18n';

export interface PluginConfigRendererProps {
  pluginId: string;
  descriptor: PluginDescriptor;
  formData: AppSettings;
  onUpdateField: (fieldId: string, val: string | number | boolean) => void;
  modelStatus?: ModelStatus | null;
  modelProgress?: ModelDownloadProgress | null;
  onDownloadModel?: (engine: string, modelId: string) => void;
  onOpenModelsFolder?: (engine?: string) => void;
  footer?: React.ReactNode;
}

export const PluginConfigRenderer: React.FC<PluginConfigRendererProps> = ({
  pluginId,
  descriptor,
  formData,
  onUpdateField,
  modelStatus,
  modelProgress,
  onDownloadModel,
  onOpenModelsFolder,
  footer,
}) => {
  const { t } = useTranslation();
  const [showSecretMap, setShowSecretMap] = useState<Record<string, boolean>>({});

  const toggleShowSecret = (fieldId: string) => {
    setShowSecretMap((prev) => ({ ...prev, [fieldId]: !prev[fieldId] }));
  };

  const req = descriptor.capabilities?.modelRequirement;
  let resolvedModelId = req?.modelId || '';
  if (req?.modelId === 'dynamic_tier') {
    resolvedModelId = String(getPluginFieldValue(pluginId, 'tier', formData) || 'small');
  } else if (req?.modelId === 'dynamic_voice') {
    resolvedModelId = String(getPluginFieldValue(pluginId, 'voice', formData) || 'pl_PL-gosia-medium');
  }

  const hasSchemaFields = descriptor.schema && descriptor.schema.length > 0;
  const isZeroConfig = !hasSchemaFields && !req;

  if (isZeroConfig) {
    return (
      <div className="p-4 flex items-center gap-3">
        <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
        <div>
          <div className="font-medium text-[var(--fg-heading)]">{t('plugin.zeroConfigTitle')}</div>
          <p className="text-[11.5px] text-[var(--fg-dim)] mt-0.5 leading-relaxed">
            {t('plugin.zeroConfigDesc')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="divide-y divide-[var(--border)]/35 text-xs">
      {/* 1. Model Status Card if plugin requires local weights */}
      {req && (
        <div className="p-4 space-y-3">
          <ModelStatusCard
            engine={req.engine}
            modelId={resolvedModelId}
            title={req.title}
            description={req.description}
            canDownload={req.canDownload ?? true}
            status={modelStatus}
            progress={modelProgress}
            onDownload={
              onDownloadModel ? () => onDownloadModel(req.engine, resolvedModelId) : undefined
            }
            onOpenFolder={
              onOpenModelsFolder ? () => onOpenModelsFolder(req.engine) : undefined
            }
            modelsDir={
              descriptor.schema.some((f) => f.id === 'models_dir')
                ? String(getPluginFieldValue(pluginId, 'models_dir', formData) || '')
                : undefined
            }
            onModelsDirChange={
              descriptor.schema.some((f) => f.id === 'models_dir')
                ? (val) => onUpdateField('models_dir', val)
                : undefined
            }
          />
        </div>
      )}

      {/* 2. Schema Fields */}
      {descriptor.schema
        .filter((field) => field.id !== 'models_dir') // models_dir is embedded inside ModelStatusCard when present
        .map((field) => {
          const val = getPluginFieldValue(pluginId, field.id, formData);
          const showSecret = showSecretMap[field.id] || false;

          return (
            <div key={field.id} className="p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="font-medium text-[var(--fg-heading)] flex items-center gap-1.5">
                  <span>{field.label}</span>
                  {field.required && (
                    <span className="text-[10px] text-amber-400 font-normal">
                      ({t('common.required') || 'Wymagane'})
                    </span>
                  )}
                </label>
              </div>

              {/* Field types */}
              {field.type === 'text' && (
                <input
                  type="text"
                  value={String(val || '')}
                  onChange={(e) => onUpdateField(field.id, e.target.value)}
                  placeholder={field.placeholder}
                  className="form-input text-xs w-full font-mono bg-[var(--control-bg)] border border-[var(--border)] rounded px-2.5 py-1.5 focus:border-[var(--accent)]"
                />
              )}

              {field.type === 'secret' && (
                <div className="relative">
                  <input
                    type={showSecret ? 'text' : 'password'}
                    value={String(val || '')}
                    onChange={(e) => onUpdateField(field.id, e.target.value)}
                    placeholder={field.placeholder}
                    className="form-input text-xs w-full pr-8 font-mono bg-[var(--control-bg)] border border-[var(--border)] rounded px-2.5 py-1.5 focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => toggleShowSecret(field.id)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-1 cursor-pointer transition-colors"
                    title={showSecret ? 'Ukryj' : 'Pokaż'}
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
                />
              )}

              {field.type === 'directory_path' && (
                <PathInput
                  value={String(val || '')}
                  onChange={(newPath) => onUpdateField(field.id, newPath)}
                  mode="directory"
                  placeholder={field.placeholder}
                  dialogTitle={field.label}
                />
              )}

              {field.type === 'select' && field.options && (
                <select
                  value={String(val || field.defaultValue || '')}
                  onChange={(e) => onUpdateField(field.id, e.target.value)}
                  className="form-select text-xs w-full bg-[var(--control-bg)] border border-[var(--border)] rounded px-2.5 py-1.5 focus:border-[var(--accent)] font-medium text-[var(--fg)]"
                >
                  {field.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}

              {field.type === 'boolean' && (
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) => onUpdateField(field.id, e.target.checked)}
                  />
                  <span className="slider round" />
                </label>
              )}

              {field.type === 'number' && (
                <input
                  type="number"
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  value={Number(val || field.defaultValue || 0)}
                  onChange={(e) => onUpdateField(field.id, Number(e.target.value))}
                  className="form-input text-xs w-full max-w-[140px] font-mono bg-[var(--control-bg)] border border-[var(--border)] rounded px-2.5 py-1.5 focus:border-[var(--accent)]"
                />
              )}

              {/* Field Hint */}
              {field.hint && (
                <p className="text-[11px] text-[var(--fg-dim)] leading-relaxed">
                  {field.hint}
                </p>
              )}
            </div>
          );
        })}

      {/* 3. Optional Custom Footer */}
      {footer}
    </div>
  );
};
