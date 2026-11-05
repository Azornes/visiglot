import React, { useEffect, useState, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Copy, Check, Volume2, X, Sparkles, Move } from 'lucide-react';
import { api } from '../../api/tauri';
import type { AppSettings } from '../../types';
import { getLanguageDisplayName } from '../../utils/languages';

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
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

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

  const close = () => {
    api.hideQuickPopup().catch(() => {});
  };

  return (
    <div
      ref={containerRef}
      className="w-screen h-screen flex flex-col p-3 box-border select-none"
      style={{
        backgroundColor: 'rgba(18, 20, 29, 0.96)',
        backdropFilter: 'blur(20px)',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        borderRadius: '12px',
        color: '#f1f5f9',
        boxShadow: '0 12px 36px rgba(0, 0, 0, 0.55)',
      }}
    >
      {/* Draggable Header */}
      <div
        data-tauri-drag-region
        className="flex items-center justify-between pb-2 mb-2 border-b border-[rgba(255,255,255,0.08)] cursor-move"
      >
        <div data-tauri-drag-region className="flex items-center gap-1.5 pointer-events-none">
          <Move size={12} className="text-slate-400" />
          <Sparkles size={14} className="text-indigo-400" />
          <span className="font-semibold text-xs tracking-wide text-slate-200">Szybkie Tłumaczenie</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-300 font-mono">
            {getLanguageDisplayName(settings.translation.source_language)} &rarr; {getLanguageDisplayName(settings.translation.target_language)}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <select
            value={activeProvider}
            onChange={(e) => {
              const prov = e.target.value;
              setActiveProvider(prov);
              if (sourceText) translate(sourceText, prov);
            }}
            className="text-[11px] bg-slate-800 text-slate-200 border border-slate-700 rounded px-1.5 py-0.5 outline-none cursor-pointer"
          >
            <option value="GoogleFree">Google Free</option>
            <option value="DeepL">DeepL</option>
            <option value="OpenAI">OpenAI</option>
            <option value="dynamic:bing">Bing</option>
            <option value="dynamic:reverso">Reverso</option>
            <option value="dynamic:cambridge">Cambridge</option>
            <option value="dynamic:duckduckgo">DuckDuckGo</option>
          </select>

          <button
            type="button"
            onClick={close}
            className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
            title="Zamknij (Esc)"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Source preview */}
      <div className="text-[11px] text-slate-400 truncate mb-2 px-1 flex items-center justify-between">
        <span className="truncate max-w-[340px]" title={sourceText}>
          {sourceText || 'Oczekiwanie na zaznaczony tekst (skrót Ctrl+Alt+S)...'}
        </span>
        {sourceText && (
          <button
            type="button"
            onClick={() => speak(sourceText)}
            className="text-slate-400 hover:text-slate-200 p-0.5"
            title="Odsłuchaj oryginał"
          >
            <Volume2 size={12} />
          </button>
        )}
      </div>

      {/* Translated text area */}
      <div className="flex-1 bg-slate-900/60 rounded-lg p-2.5 overflow-auto border border-white/5 relative">
        {isLoading ? (
          <div className="flex items-center justify-center h-full text-xs text-indigo-400 animate-pulse gap-2">
            <Sparkles size={14} />
            <span>Tłumaczenie tekstu...</span>
          </div>
        ) : error ? (
          <div className="text-xs text-red-400 p-1">{error}</div>
        ) : (
          <p className="text-[13px] leading-relaxed text-slate-100 whitespace-pre-wrap select-text">
            {translatedText || 'Brak wyniku'}
          </p>
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between pt-2 mt-2 border-t border-[rgba(255,255,255,0.08)]">
        <span className="text-[10px] text-slate-500 font-mono">
          Naciśnij Esc aby zamknąć
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => speak(translatedText)}
            disabled={!translatedText.trim()}
            className="flex items-center gap-1 text-[11px] px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40"
            title="Odsłuchaj wymowę (TTS)"
          >
            <Volume2 size={12} />
            <span>TTS</span>
          </button>

          <button
            type="button"
            onClick={copy}
            disabled={!translatedText.trim()}
            className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium disabled:opacity-40 transition-colors"
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            <span>{copied ? 'Skopiowano' : 'Kopiuj'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
