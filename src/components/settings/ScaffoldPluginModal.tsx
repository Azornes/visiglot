import React, { useState } from 'react';
import { Code2, Languages, Camera, AlertCircle, Check } from 'lucide-react';
import { Modal } from '../../shared-ui';
import { api } from '../../api/tauri';
import { soundEffects } from '../../shared-ui';
import { useTranslation } from '../../i18n';

export interface ScaffoldPluginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (path: string) => void;
}

export const ScaffoldPluginModal: React.FC<ScaffoldPluginModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { t } = useTranslation();
  const [category, setCategory] = useState<'translator' | 'ocr'>('translator');
  const [pluginId, setPluginId] = useState('');
  const [pluginName, setPluginName] = useState('');
  const [author, setAuthor] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cleanId = pluginId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cleanId) {
      setError(t('plugin.pluginIdHint', { defaultValue: 'Identifier cannot be empty' }));
      return;
    }
    if (!pluginName.trim()) {
      setError(t('plugin.pluginName', { defaultValue: 'Name cannot be empty' }));
      return;
    }

    setIsCreating(true);
    setError(null);

    try {
      const createdPath = await api.scaffoldDynamicExtension(
        category,
        cleanId,
        pluginName.trim(),
        author.trim() || undefined
      );

      soundEffects.playSuccessChime();
      onSuccess(createdPath);
      onClose();
    } catch (err: unknown) {
      setError(String(err));
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <Code2 size={18} className="text-[var(--accent)]" />
          <span>{t('plugin.newPlugin')}</span>
        </div>
      }
      subtitle={t('plugin.newPluginDesc')}
      maxWidth={520}
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
        {error && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-400 flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* 1. Category Selector */}
        <div>
          <label className="font-medium text-[var(--fg-heading)] block mb-1.5">
            {t('plugin.pluginCategory')}
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setCategory('translator')}
              className={`p-3 rounded-xl border text-left cursor-pointer transition-all flex items-start gap-2.5 ${
                category === 'translator'
                  ? 'bg-[var(--accent)]/10 border-[var(--accent)] shadow-xs'
                  : 'bg-[var(--control-bg)] border-[var(--border)] hover:bg-[var(--panel-hover)]'
              }`}
            >
              <Languages
                size={16}
                className={category === 'translator' ? 'text-[var(--accent)]' : 'text-[var(--fg-dim)]'}
              />
              <div>
                <div className="font-semibold text-[var(--fg-heading)]">
                  {t('plugin.categoryTranslator', { defaultValue: 'Translator' })}
                </div>
                <div className="text-[10.5px] text-[var(--fg-dim)] mt-0.5">
                  extensions/translators/
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCategory('ocr')}
              className={`p-3 rounded-xl border text-left cursor-pointer transition-all flex items-start gap-2.5 ${
                category === 'ocr'
                  ? 'bg-[var(--accent)]/10 border-[var(--accent)] shadow-xs'
                  : 'bg-[var(--control-bg)] border-[var(--border)] hover:bg-[var(--panel-hover)]'
              }`}
            >
              <Camera
                size={16}
                className={category === 'ocr' ? 'text-[var(--accent)]' : 'text-[var(--fg-dim)]'}
              />
              <div>
                <div className="font-semibold text-[var(--fg-heading)]">
                  {t('plugin.categoryOcrEngine', { defaultValue: 'OCR Engine' })}
                </div>
                <div className="text-[10.5px] text-[var(--fg-dim)] mt-0.5">
                  extensions/ocr/
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* 2. Plugin ID */}
        <div>
          <label className="font-medium text-[var(--fg-heading)] block mb-1">
            {t('plugin.pluginId')}
          </label>
          <input
            type="text"
            value={pluginId}
            onChange={(e) => setPluginId(e.target.value)}
            placeholder={t('plugin.pluginIdPlaceholder', { defaultValue: 'e.g. my_custom_translator' })}
            className="form-input text-xs w-full font-mono bg-[var(--control-bg)] border border-[var(--border)] rounded px-3 py-2 focus:border-[var(--accent)]"
            required
          />
          <p className="text-[10.5px] text-[var(--fg-dim)] mt-1">
            {t('plugin.pluginIdHint')}
          </p>
        </div>

        {/* 3. Plugin Display Name */}
        <div>
          <label className="font-medium text-[var(--fg-heading)] block mb-1">
            {t('plugin.pluginName')}
          </label>
          <input
            type="text"
            value={pluginName}
            onChange={(e) => setPluginName(e.target.value)}
            placeholder={t('plugin.pluginNamePlaceholder', { defaultValue: 'e.g. My Custom Translator' })}
            className="form-input text-xs w-full bg-[var(--control-bg)] border border-[var(--border)] rounded px-3 py-2 focus:border-[var(--accent)]"
            required
          />
        </div>

        {/* 4. Author */}
        <div>
          <label className="font-medium text-[var(--fg-heading)] block mb-1">
            {t('plugin.pluginAuthor')}
          </label>
          <input
            type="text"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder={t('plugin.pluginAuthorPlaceholder', { defaultValue: 'Plugin author...' })}
            className="form-input text-xs w-full bg-[var(--control-bg)] border border-[var(--border)] rounded px-3 py-2 focus:border-[var(--accent)]"
          />
        </div>

        {/* Modal Actions */}
        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[var(--border)]/40 mt-4">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary !py-2 !px-4 text-xs cursor-pointer"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={isCreating}
            className="btn-primary !py-2 !px-4 text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            {isCreating ? (
              <span>{t('plugin.creatingPlugin')}</span>
            ) : (
              <>
                <Check size={13} />
                <span>{t('plugin.createPlugin')}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
};
