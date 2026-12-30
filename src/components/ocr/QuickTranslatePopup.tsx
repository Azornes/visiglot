import React, { useCallback, useEffect, useState, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  Volume2,
  X,
  Sparkles,
  RotateCw,
  ArrowRightLeft,
  ArrowRight,
  BookMarked,
  Check,
} from 'lucide-react';
import { AppLogo } from '../common/AppLogo';
import { LocaleFlagIcon } from '../../shared-ui';
import { api } from '../../api/tauri';
import { logger } from '../../services/logger';
import { writeTextToClipboard } from '../../shared-ui';
import { CopyButton } from '../../shared-ui';
import { speakText } from '../../utils/speech';
import { applyGlossaryUpsertToSettings } from '../../utils/glossary';
import { buildQuickTranslatorOptions } from '../../utils/engineCategories';
import { executeConfiguredTranslation } from '../../utils/translationTextPipeline';
import type { AppSettings, DynamicExtensionInfo } from '../../types';
import {
  getLanguageDisplayName,
  normalizeLanguageCode,
  SUPPORTED_APP_LANGUAGES,
} from '../../utils/languages';
import { useTranslation } from '../../i18n';

interface QuickTranslatePopupProps {
  settings: AppSettings;
}

interface QuickTranslatePayload {
  text: string;
}

export const QuickTranslatePopup: React.FC<QuickTranslatePopupProps> = ({ settings }) => {
  const { t } = useTranslation();
  const [sourceText, setSourceText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [activeProvider, setActiveProvider] = useState(settings.translation.active_provider || 'GoogleFree');
  const [dynamicTranslators, setDynamicTranslators] = useState<DynamicExtensionInfo[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showGlossaryForm, setShowGlossaryForm] = useState(false);
  const [glossarySource, setGlossarySource] = useState('');
  const [glossaryTarget, setGlossaryTarget] = useState('');
  const [glossarySaved, setGlossarySaved] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Synchronize active theme from settings onto root HTML elements
  useEffect(() => {
    const theme = settings.ui?.theme || 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    document.body.setAttribute('data-theme', theme);
  }, [settings.ui?.theme]);

  // Load available dynamic translator plugins
  useEffect(() => {
    api.getDynamicTranslators().then(setDynamicTranslators).catch(() => {});
  }, []);

  const translate = useCallback(
    async (text: string, providerName: string) => {
      if (!text.trim()) return;
      setIsLoading(true);
      setError(null);
      try {
        const res = await executeConfiguredTranslation({
          text,
          sourceLang: settings.translation.source_language,
          targetLang: settings.translation.target_language,
          provider: providerName,
          glossaryEnabled: Boolean(settings.translation.glossary_enabled),
          glossaryEntries: settings.translation.glossary_entries,
          cleanupEnabled: Boolean(settings.translation.cleanup_rules_enabled),
          cleanupRules: settings.translation.cleanup_rules,
          translateFn: api.translateText,
        });
        setTranslatedText(res);
        if (settings.translation.results_to_clipboard) {
          void writeTextToClipboard(res);
        }
      } catch (err: unknown) {
        setError(String(err));
      } finally {
        setIsLoading(false);
      }
    },
    [
      settings.translation.source_language,
      settings.translation.target_language,
      settings.translation.results_to_clipboard,
      settings.translation.glossary_enabled,
      settings.translation.glossary_entries,
      settings.translation.cleanup_rules_enabled,
      settings.translation.cleanup_rules,
    ]
  );

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    listen<QuickTranslatePayload>('quick-translate-request', (event) => {
      const text = event.payload.text;
      if (text && text.trim()) {
        setSourceText(text);
        void translate(text, activeProvider);
      }
    }).then((un) => {
      unlisten = un;
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, [activeProvider, translate]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showGlossaryForm) {
          setShowGlossaryForm(false);
          return;
        }
        api.hideQuickPopup().catch(() => {});
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showGlossaryForm]);

  const close = () => {
    api.hideQuickPopup().catch(() => {});
  };

  const replaceInTargetWindow = async () => {
    if (!translatedText.trim()) return;
    try {
      await api.hideQuickPopup();
      await new Promise((r) => setTimeout(r, 80));
      await api.pasteTextToActiveWindow(translatedText);
    } catch (e) {
      logger.error('QuickPopup', 'Failed to replace in active window', e);
    }
  };

  const openGlossaryQuickAdd = () => {
    setGlossarySource(sourceText.trim().slice(0, 120));
    setGlossaryTarget(translatedText.trim().slice(0, 120));
    setShowGlossaryForm((prev) => !prev);
  };

  const handleSaveGlossaryTerm = async () => {
    if (!glossarySource.trim() || !glossaryTarget.trim()) return;
    try {
      const latestSettings = await api.getSettings();
      const result = applyGlossaryUpsertToSettings(latestSettings, {
        source: glossarySource.trim(),
        target: glossaryTarget.trim(),
      });
      if (!result) return;
      await api.saveSettings(result.settings);
      setShowGlossaryForm(false);
      setGlossarySaved(true);
      setTimeout(() => setGlossarySaved(false), 1800);
    } catch (err) {
      logger.error('QuickPopup', 'Failed to save glossary entry', err);
    }
  };

  // Compact language direction badge
  const normSrc = normalizeLanguageCode(settings.translation.source_language);
  const normTgt = normalizeLanguageCode(settings.translation.target_language);
  const srcFound = SUPPORTED_APP_LANGUAGES.find((l) => l.code === normSrc);
  const tgtFound = SUPPORTED_APP_LANGUAGES.find((l) => l.code === normTgt);
  const srcLabel = normSrc === 'auto' ? 'Auto' : (srcFound ? srcFound.code.toUpperCase() : (settings.translation.source_language || '').toUpperCase());
  const tgtLabel = tgtFound ? tgtFound.code.toUpperCase() : (settings.translation.target_language || '').toUpperCase();
  const fullLanguageTitle = `${getLanguageDisplayName(settings.translation.source_language)} → ${getLanguageDisplayName(settings.translation.target_language)}`;
  const quickTranslators = buildQuickTranslatorOptions(dynamicTranslators, {
    openAiLabel: 'OpenAI (LLM)',
  });

  return (
    <div
      ref={containerRef}
      data-theme={settings.ui?.theme || 'dark'}
      className="w-full h-full flex flex-col p-3 box-border select-none overflow-hidden"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--panel) 96%, transparent)',
        backdropFilter: 'blur(20px)',
        border: '1px solid var(--border-strong)',
        borderRadius: '14px',
        color: 'var(--fg)',
        boxShadow: 'var(--shadow-lg), 0 16px 40px -8px rgba(0, 0, 0, 0.65)',
      }}
    >
      {/* Draggable Header */}
      <div
        data-tauri-drag-region
        className="flex items-center justify-between pb-2 mb-2 border-b border-[var(--border)] cursor-move select-none shrink-0"
      >
        <div data-tauri-drag-region className="flex items-center gap-2 pointer-events-none min-w-0">
          <div className="w-5 h-5 rounded-md flex items-center justify-center shrink-0">
            <AppLogo size={18} />
          </div>
          <span className="font-semibold text-xs text-[var(--fg-heading)] tracking-tight truncate">
            {t('quickPopup.title', { defaultValue: 'Quick Translate' })}
          </span>
          <div
            className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--chip-bg)] border border-[var(--border)] text-[var(--fg-dim)] flex items-center gap-1.5 shadow-xs shrink-0"
            title={fullLanguageTitle}
          >
            <LocaleFlagIcon code={normSrc} size={12} variant="circle" />
            <span>{srcLabel}</span>
            <ArrowRight size={10} className="shrink-0 text-[var(--fg-dim)]" />
            <LocaleFlagIcon code={normTgt} size={12} variant="circle" />
            <span>{tgtLabel}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 ms-2">
          <select
            value={activeProvider}
            onChange={(e) => {
              const prov = e.target.value;
              setActiveProvider(prov);
              if (sourceText) translate(sourceText, prov);
            }}
            className="text-[11px] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] border border-[var(--border)] hover:border-[var(--border-strong)] focus:border-[var(--accent)] rounded-md px-2 py-0.5 outline-none cursor-pointer transition-colors"
            title={t('quickPopup.providerTitle', { defaultValue: 'Translation provider' })}
          >
            <optgroup label={t('quickPopup.builtInGroup', { defaultValue: 'Built-in' })}>
              {quickTranslators.builtIn.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
            {quickTranslators.dynamic.length > 0 && (
              <optgroup label={t('quickPopup.dynamicPluginsGroup', { defaultValue: 'Dynamic plugins' })}>
                {quickTranslators.dynamic.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <button
            type="button"
            onClick={close}
            className="p-1 rounded-md text-[var(--fg-dim)] hover:text-[var(--fg-heading)] hover:bg-[var(--panel-hover)] transition-colors cursor-pointer"
            title={t('quickPopup.closeEsc', { defaultValue: 'Close (Esc)' })}
            aria-label={t('quickPopup.closeEsc', { defaultValue: 'Close (Esc)' })}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Source preview */}
      {sourceText ? (
        <div className="mb-2 bg-[var(--bg-card)] border border-[var(--border)] rounded-lg p-2 flex flex-col gap-1 shrink-0">
          <div className="flex items-center justify-between text-[10px] text-[var(--fg-dim)]">
            <div className="flex items-center gap-1.5 font-medium">
              <span className="uppercase tracking-wider font-semibold text-[9px] text-[var(--fg-dim)] opacity-80">
                {t('quickPopup.originalLabel', { defaultValue: 'Original' })}
              </span>
              <span className="font-mono text-[9px] opacity-60">
                ({t('quickPopup.charCount', { count: sourceText.length, defaultValue: '{{count}} chars' })})
              </span>
            </div>
            <div className="flex items-center gap-1">
              <CopyButton
                text={sourceText}
                size={11}
                disabled={!sourceText.trim()}
                className="p-1 rounded hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer"
                title={t('quickPopup.copySource', { defaultValue: 'Copy source text' })}
              />
              <button
                type="button"
                onClick={() => speakText(sourceText, settings.translation.source_language, settings.tts)}
                className="p-1 rounded hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer"
                title={t('quickPopup.listenOriginal', { defaultValue: 'Listen to original (TTS)' })}
                aria-label={t('quickPopup.listenOriginal', { defaultValue: 'Listen to original (TTS)' })}
              >
                <Volume2 size={11} />
              </button>
            </div>
          </div>
          <p
            className="text-[11.5px] leading-relaxed text-[var(--fg-dim)] max-h-[50px] overflow-y-auto whitespace-pre-wrap select-text font-normal break-words"
            title={sourceText}
          >
            {sourceText}
          </p>
        </div>
      ) : (
        <div className="mb-2 bg-[var(--bg-card)]/50 border border-dashed border-[var(--border)] rounded-lg py-2.5 px-3 text-[11px] text-[var(--fg-dim)] flex items-center justify-center gap-2 select-none shrink-0">
          <Sparkles size={13} className="text-[var(--accent)] shrink-0" />
          <span>
            {t('quickPopup.waitingSelection', {
              hotkey: settings.ui?.selection_hotkey || 'Control+Alt+T',
              defaultValue: 'Waiting for selected text ({{hotkey}})...',
            })}
          </span>
        </div>
      )}

      {/* Translated text area */}
      <div className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded-lg p-2.5 overflow-hidden flex flex-col relative shadow-inner min-h-[80px]">
        <div className="flex items-center justify-between text-[10px] text-[var(--fg-dim)] pb-1 mb-1 border-b border-[var(--border)]/50 shrink-0">
          <div className="flex items-center gap-1.5 font-medium">
            <span className="uppercase tracking-wider font-semibold text-[9px] text-[var(--accent)]">
              {t('quickPopup.translationLabel', { defaultValue: 'Translation' })}
            </span>
            {translatedText && (
              <span className="font-mono text-[9px] opacity-60">
                ({t('quickPopup.charCount', { count: translatedText.length, defaultValue: '{{count}} chars' })})
              </span>
            )}
          </div>
          {isLoading && (
            <span className="text-[10px] text-[var(--accent)] font-medium animate-pulse flex items-center gap-1">
              <Sparkles size={10} /> {t('quickPopup.processing', { defaultValue: 'Processing...' })}
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto pe-1">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center h-full text-xs text-[var(--accent)] gap-2 py-4">
              <Sparkles size={16} className="animate-pulse" />
              <span className="text-[11.5px] text-[var(--fg-dim)]">
                {t('quickPopup.translatingText', { defaultValue: 'Translating text...' })}
              </span>
            </div>
          ) : error ? (
            <div className="text-xs text-rose-300 p-2 bg-rose-500/10 border border-rose-500/20 rounded-md">
              {error}
            </div>
          ) : (
            <p className="text-[13px] leading-relaxed text-[var(--fg-heading)] whitespace-pre-wrap select-text font-normal break-words selection:bg-[var(--accent)]/30">
              {translatedText || (
                <span className="text-[var(--fg-dim)] italic text-xs">
                  {sourceText
                    ? t('quickPopup.noResult', { defaultValue: 'No translation result' })
                    : t('quickPopup.resultPlaceholder', { defaultValue: 'Result will appear here' })}
                </span>
              )}
            </p>
          )}
        </div>
      </div>

      {showGlossaryForm && (
        <div className="mt-2 p-2 rounded-lg bg-[var(--bg-card)] border border-[var(--accent)]/40 flex flex-col gap-1.5 shrink-0">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={glossarySource}
              onChange={(e) => setGlossarySource(e.target.value)}
              placeholder={t('quickGlossary.sourcePlaceholder')}
              className="flex-1 min-w-0 px-2 py-1 text-[11px] rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] outline-none focus:border-[var(--accent)]"
            />
            <ArrowRight size={11} className="text-[var(--fg-dim)] shrink-0" />
            <input
              type="text"
              value={glossaryTarget}
              onChange={(e) => setGlossaryTarget(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSaveGlossaryTerm();
              }}
              placeholder={t('quickGlossary.targetPlaceholder')}
              className="flex-1 min-w-0 px-2 py-1 text-[11px] rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={() => void handleSaveGlossaryTerm()}
              disabled={!glossarySource.trim() || !glossaryTarget.trim()}
              className="px-2 py-1 rounded bg-[var(--accent)] text-white text-[11px] font-medium cursor-pointer disabled:opacity-40"
            >
              {t('common.save')}
            </button>
          </div>
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-[var(--border)] shrink-0">
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--fg-dim)] select-none">
          <kbd className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)] shadow-xs">
            Esc
          </kbd>
          <span>{t('quickPopup.toClose', { defaultValue: 'to close' })}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {sourceText && (
            <button
              type="button"
              onClick={() => translate(sourceText, activeProvider)}
              disabled={isLoading}
              className="p-1.5 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] disabled:opacity-40 transition-colors cursor-pointer"
              title={t('quickPopup.retranslate', { defaultValue: 'Retranslate' })}
            >
              <RotateCw size={12} className={isLoading ? 'animate-spin text-[var(--accent)]' : ''} />
            </button>
          )}

          <button
            type="button"
            onClick={openGlossaryQuickAdd}
            disabled={!sourceText.trim() || !translatedText.trim() || isLoading}
            className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] hover:text-[var(--accent)] disabled:opacity-40 transition-colors cursor-pointer font-medium"
            title={t('quickPopup.addGlossaryTooltip', { defaultValue: 'Add term pair to Glossary' })}
          >
            {glossarySaved ? (
              <Check size={12} className="text-emerald-400" />
            ) : (
              <BookMarked size={12} className="text-[var(--accent)]" />
            )}
            <span>{glossarySaved ? t('common.saved') : t('quickPopup.addGlossaryBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => speakText(translatedText, settings.translation.target_language, settings.tts)}
            disabled={!translatedText.trim() || isLoading}
            className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] disabled:opacity-40 transition-colors cursor-pointer font-medium"
            title={t('quickPopup.listenTranslation', { defaultValue: 'Listen to translation (TTS)' })}
          >
            <Volume2 size={12} className="text-[var(--fg-dim)]" />
            <span>TTS</span>
          </button>

          <button
            type="button"
            onClick={replaceInTargetWindow}
            disabled={!translatedText.trim() || isLoading}
            className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] hover:text-[var(--accent)] disabled:opacity-40 transition-colors cursor-pointer font-medium"
            title={t('quickPopup.replaceInTargetTitle', { defaultValue: 'Replace selected text in target window' })}
          >
            <ArrowRightLeft size={12} className="text-[var(--accent)]" />
            <span>{t('quickPopup.replace', { defaultValue: 'Replace' })}</span>
          </button>

          <CopyButton
            text={translatedText}
            size={12}
            disabled={!translatedText.trim()}
            label={t('common.copy', { defaultValue: 'Copy' })}
            copiedLabel={t('common.copied', { defaultValue: 'Copied' })}
            className="flex items-center gap-1.5 text-[11px] px-3 py-1 rounded-md font-semibold shadow-sm transition-all cursor-pointer bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white disabled:opacity-40 active:scale-95"
          />
        </div>
      </div>
    </div>
  );
};
