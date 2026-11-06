import React, { useEffect, useState, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Copy, Check, Volume2, X, Sparkles, RotateCw, ArrowRightLeft } from 'lucide-react';
import { AppLogo } from '../common/AppLogo';
import { api } from '../../api/tauri';
import type { AppSettings, DynamicTranslatorInfo } from '../../types';
import {
  getLanguageDisplayName,
  normalizeLanguageCode,
  SUPPORTED_APP_LANGUAGES,
} from '../../utils/languages';

interface QuickTranslatePopupProps {
  settings: AppSettings;
}

interface QuickTranslatePayload {
  text: string;
}

export const QuickTranslatePopup: React.FC<QuickTranslatePopupProps> = ({ settings }) => {
  const [sourceText, setSourceText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [activeProvider, setActiveProvider] = useState(settings.translation.active_provider || 'GoogleFree');
  const [dynamicTranslators, setDynamicTranslators] = useState<DynamicTranslatorInfo[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedSource, setCopiedSource] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  const translate = async (text: string, providerName: string) => {
    if (!text.trim()) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.translateText(
        text,
        settings.translation.source_language,
        settings.translation.target_language,
        providerName
      );
      setTranslatedText(res);
      if (settings.translation.results_to_clipboard) {
        navigator.clipboard.writeText(res).catch(() => {});
      }
    } catch (err: unknown) {
      setError(String(err));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    listen<QuickTranslatePayload>('quick-translate-request', (event) => {
      const text = event.payload.text;
      if (text && text.trim()) {
        setSourceText(text);
        translate(text, activeProvider);
      }
    }).then((un) => {
      unlisten = un;
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        api.hideQuickPopup().catch(() => {});
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      if (unlisten) unlisten();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeProvider, settings]);

  const speak = (text: string) => {
    if (!text.trim()) return;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      window.speechSynthesis.speak(utterance);
    }
  };

  const copy = () => {
    if (!translatedText.trim()) return;
    navigator.clipboard.writeText(translatedText).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const copySource = () => {
    if (!sourceText.trim()) return;
    navigator.clipboard.writeText(sourceText).then(() => {
      setCopiedSource(true);
      setTimeout(() => setCopiedSource(false), 1500);
    });
  };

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
      console.error('Failed to replace in active window:', e);
    }
  };

  // Compact language direction badge
  const normSrc = normalizeLanguageCode(settings.translation.source_language);
  const normTgt = normalizeLanguageCode(settings.translation.target_language);
  const srcFound = SUPPORTED_APP_LANGUAGES.find((l) => l.code === normSrc);
  const tgtFound = SUPPORTED_APP_LANGUAGES.find((l) => l.code === normTgt);
  const srcLabel = normSrc === 'auto' ? 'Auto' : (srcFound ? `${srcFound.flagEmoji} ${srcFound.code.toUpperCase()}` : (settings.translation.source_language || '').toUpperCase());
  const tgtLabel = tgtFound ? `${tgtFound.flagEmoji} ${tgtFound.code.toUpperCase()}` : (settings.translation.target_language || '').toUpperCase();
  const fullLanguageTitle = `${getLanguageDisplayName(settings.translation.source_language)} → ${getLanguageDisplayName(settings.translation.target_language)}`;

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
            Szybkie Tłumaczenie
          </span>
          <div
            className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--chip-bg)] border border-[var(--border)] text-[var(--fg-dim)] flex items-center gap-1 shadow-xs shrink-0"
            title={fullLanguageTitle}
          >
            <span>{srcLabel} &rarr; {tgtLabel}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 ml-2">
          <select
            value={activeProvider}
            onChange={(e) => {
              const prov = e.target.value;
              setActiveProvider(prov);
              if (sourceText) translate(sourceText, prov);
            }}
            className="text-[11px] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] border border-[var(--border)] hover:border-[var(--border-strong)] focus:border-[var(--accent)] rounded-md px-2 py-0.5 outline-none cursor-pointer transition-colors"
            title="Dostawca tłumaczenia"
          >
            <optgroup label="Wbudowane">
              <option value="GoogleFree">Google Free</option>
              <option value="DeepL">DeepL</option>
              <option value="OpenAI">OpenAI (LLM)</option>
            </optgroup>
            {dynamicTranslators.length > 0 ? (
              <optgroup label="Wtyczki dynamiczne">
                {dynamicTranslators
                  .filter((d) => d.enabled && !d.id.toLowerCase().includes('template'))
                  .map((d) => (
                    <option key={d.id} value={`dynamic:${d.id}`}>
                      {d.name}
                    </option>
                  ))}
              </optgroup>
            ) : (
              <optgroup label="Wtyczki dynamiczne">
                <option value="dynamic:bing">Bing</option>
                <option value="dynamic:reverso">Reverso</option>
                <option value="dynamic:cambridge">Cambridge</option>
                <option value="dynamic:duckduckgo">DuckDuckGo</option>
              </optgroup>
            )}
          </select>

          <button
            type="button"
            onClick={close}
            className="p-1 rounded-md text-[var(--fg-dim)] hover:text-[var(--fg-heading)] hover:bg-[var(--panel-hover)] transition-colors cursor-pointer"
            title="Zamknij (Esc)"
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
                Oryginał
              </span>
              <span className="font-mono text-[9px] opacity-60">
                ({sourceText.length} zn.)
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={copySource}
                className="p-1 rounded hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer"
                title="Kopiuj tekst źródłowy"
              >
                {copiedSource ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
              </button>
              <button
                type="button"
                onClick={() => speak(sourceText)}
                className="p-1 rounded hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer"
                title="Odsłuchaj oryginał (TTS)"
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
          <span>Oczekiwanie na zaznaczony tekst ({settings.ui?.selection_hotkey || 'Control+Alt+T'})...</span>
        </div>
      )}

      {/* Translated text area */}
      <div className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded-lg p-2.5 overflow-hidden flex flex-col relative shadow-inner min-h-[80px]">
        <div className="flex items-center justify-between text-[10px] text-[var(--fg-dim)] pb-1 mb-1 border-b border-[var(--border)]/50 shrink-0">
          <div className="flex items-center gap-1.5 font-medium">
            <span className="uppercase tracking-wider font-semibold text-[9px] text-[var(--accent)]">
              Tłumaczenie
            </span>
            {translatedText && (
              <span className="font-mono text-[9px] opacity-60">
                ({translatedText.length} zn.)
              </span>
            )}
          </div>
          {isLoading && (
            <span className="text-[10px] text-[var(--accent)] font-medium animate-pulse flex items-center gap-1">
              <Sparkles size={10} /> Przetwarzanie...
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto pr-1">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center h-full text-xs text-[var(--accent)] gap-2 py-4">
              <Sparkles size={16} className="animate-pulse" />
              <span className="text-[11.5px] text-[var(--fg-dim)]">Tłumaczenie tekstu...</span>
            </div>
          ) : error ? (
            <div className="text-xs text-rose-300 p-2 bg-rose-500/10 border border-rose-500/20 rounded-md">
              {error}
            </div>
          ) : (
            <p className="text-[13px] leading-relaxed text-[var(--fg-heading)] whitespace-pre-wrap select-text font-normal break-words selection:bg-[var(--accent)]/30">
              {translatedText || (
                <span className="text-[var(--fg-dim)] italic text-xs">
                  {sourceText ? 'Brak wyniku tłumaczenia' : 'Wynik pojawi się tutaj'}
                </span>
              )}
            </p>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-[var(--border)] shrink-0">
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--fg-dim)] select-none">
          <kbd className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)] shadow-xs">
            Esc
          </kbd>
          <span>aby zamknąć</span>
        </div>

        <div className="flex items-center gap-1.5">
          {sourceText && (
            <button
              type="button"
              onClick={() => translate(sourceText, activeProvider)}
              disabled={isLoading}
              className="p-1.5 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] disabled:opacity-40 transition-colors cursor-pointer"
              title="Przetłumacz ponownie"
            >
              <RotateCw size={12} className={isLoading ? 'animate-spin text-[var(--accent)]' : ''} />
            </button>
          )}

          <button
            type="button"
            onClick={() => speak(translatedText)}
            disabled={!translatedText.trim() || isLoading}
            className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] disabled:opacity-40 transition-colors cursor-pointer font-medium"
            title="Odsłuchaj tłumaczenie (TTS)"
          >
            <Volume2 size={12} className="text-[var(--fg-dim)]" />
            <span>TTS</span>
          </button>

          <button
            type="button"
            onClick={replaceInTargetWindow}
            disabled={!translatedText.trim() || isLoading}
            className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] hover:text-[var(--accent)] disabled:opacity-40 transition-colors cursor-pointer font-medium"
            title="Zastąp zaznaczony tekst w oknie docelowym (wkleja przez Ctrl+V)"
          >
            <ArrowRightLeft size={12} className="text-[var(--accent)]" />
            <span>Zastąp</span>
          </button>

          <button
            type="button"
            onClick={copy}
            disabled={!translatedText.trim()}
            className={`flex items-center gap-1.5 text-[11px] px-3 py-1 rounded-md font-semibold shadow-sm transition-all cursor-pointer ${
              copied
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white'
            } disabled:opacity-40 active:scale-95`}
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            <span>{copied ? 'Skopiowano' : 'Kopiuj'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
