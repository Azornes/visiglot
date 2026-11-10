import React from 'react';
import { Cpu, RefreshCw, Check, Gamepad2, MessageSquare } from 'lucide-react';
import type { NativePluginInfo } from '../../types';
import { useTranslation, pluralizePolish } from '../../i18n';
import { cleanPluginName as defaultCleanPluginName } from '../../utils/engineCategories';
import { CollapsibleCard } from '../common/CollapsibleCard';

interface NativePluginsCardProps {
  title: string;
  tooltipText: string;
  plugins: NativePluginInfo[];
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onReload: () => void;
  isReloading: boolean;
  reloadMsg?: string | null;
  kind: 'ocr' | 'translator' | 'speech' | 'tts';
  isSelected: (plugin: NativePluginInfo) => boolean;
  onSelect: (plugin: NativePluginInfo) => void;
  cleanPluginName?: (name: string) => string;
}

export const NativePluginsCard: React.FC<NativePluginsCardProps> = ({
  title,
  tooltipText,
  plugins,
  isCollapsed,
  onToggleCollapse,
  onReload,
  isReloading,
  reloadMsg,
  kind,
  isSelected,
  onSelect,
  cleanPluginName = defaultCleanPluginName,
}) => {
  const { t } = useTranslation();

  const getSelectLabel = () => {
    switch (kind) {
      case 'ocr':
        return 'Wybrany silnik OCR';
      case 'translator':
        return 'Wybrany tłumacz';
      case 'speech':
        return 'Wybrany silnik mowy';
      case 'tts':
        return 'Wybrany lektor TTS';
    }
  };

  const getSelectButtonLabel = () => {
    return 'Wybierz jako główny';
  };

  const getEmptyLabel = () => {
    switch (kind) {
      case 'ocr':
        return 'Brak plików OCR .dll w folderze plugins/.';
      case 'translator':
        return 'Brak plików tłumaczy .dll w folderze plugins/.';
      case 'speech':
        return 'Brak plików mowy STT .dll w folderze plugins/.';
      case 'tts':
        return 'Brak plików syntezy mowy TTS .dll w folderze plugins/.';
    }
  };

  const badge = (
    <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-medium">
      {plugins.length} {pluralizePolish(plugins.length, 'wtyczka', 'wtyczki', 'wtyczek')}
    </span>
  );

  const headerActions = (
    <>
      <span className="settings-badge" title={t('tooltips.nativeDllTitle')}>
        0 ms Zero-Copy
      </span>
      <button
        type="button"
        onClick={onReload}
        disabled={isReloading}
        className="button button-secondary text-xs px-2.5 py-1 flex items-center gap-1.5"
        title="Przeładuj pliki .dll w locie z folderu plugins/"
      >
        <RefreshCw size={12} className={isReloading ? 'animate-spin' : ''} />
        <span>Przeładuj (.dll)</span>
      </button>
    </>
  );

  return (
    <CollapsibleCard
      icon={<Cpu size={17} color="var(--accent)" />}
      title={title}
      tooltipText={tooltipText}
      badge={badge}
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      headerActions={headerActions}
    >
      {reloadMsg && (
        <div className="mb-3 text-xs p-2 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]">
          {reloadMsg}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
        {plugins.map((plugin) => {
              const selected = isSelected(plugin);

              return (
                <div
                  key={plugin.id}
                  className={`p-3 rounded-lg border transition-all flex flex-col justify-between gap-2.5 ${
                    selected
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10 shadow-xs ring-1 ring-[var(--accent)]/30'
                      : 'border-[var(--border)] bg-[var(--bg-input)]/40 hover:bg-[var(--bg-input)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-1 gap-1.5">
                      <span className="font-semibold text-xs text-[var(--fg-heading)] truncate">
                        {cleanPluginName(plugin.name)}
                      </span>
                      <span className="text-[9.5px] uppercase font-mono px-1.5 py-0.5 rounded select-badge-dll shrink-0 font-bold">
                        .DLL
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--fg-dim)] font-mono truncate" title={plugin.file_name}>
                      {plugin.file_name}
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {plugin.has_ocr && kind === 'ocr' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded select-badge-offline font-semibold">
                          OCR
                        </span>
                      )}
                      {plugin.has_text_hook && kind === 'ocr' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded select-badge-api font-semibold">
                          Text Hooker
                        </span>
                      )}
                      {kind === 'ocr' && plugin.has_ocr && (plugin.id === 'windows_ocr' || plugin.id === 'google_vision_ocr' ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 font-semibold flex items-center gap-1" title={t('tooltips.inPlaceHudSupport')}>
                          <Gamepad2 size={10} /> In-Place
                        </span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-500/15 text-zinc-400 border border-zinc-500/20 font-semibold flex items-center gap-1" title={t('tooltips.floatingHudBubble')}>
                          <MessageSquare size={10} /> Dymek
                        </span>
                      ))}
                      {kind === 'translator' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded select-badge-free font-semibold">
                          Tłumacz
                        </span>
                      )}
                      {kind === 'speech' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded select-badge-free font-semibold">
                          Głos / STT
                        </span>
                      )}
                      {kind === 'tts' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded select-badge-free font-semibold">
                          Synteza / TTS
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[var(--border)]/60 flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 font-medium text-[10px]">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      <span>{t('plugin.statusReady') || 'Gotowa'}</span>
                    </span>
                    {kind === 'ocr' ? (
                      plugin.has_ocr ? (
                        selected ? (
                          <span className="text-[var(--accent)] font-semibold text-xs flex items-center gap-1">
                            <Check size={13} className="text-[var(--accent)]" />
                            <span>{getSelectLabel()}</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSelect(plugin)}
                            className="text-xs text-[var(--accent)] hover:underline font-medium cursor-pointer"
                          >
                            {getSelectButtonLabel()}
                          </button>
                        )
                      ) : plugin.has_text_hook ? (
                        <span className="text-[11px] text-[var(--fg-dim)] italic">Dostępny w widoku OCR</span>
                      ) : null
                    ) : (
                      selected ? (
                        <span className="text-[var(--accent)] font-semibold text-xs flex items-center gap-1">
                          <Check size={13} className="text-[var(--accent)]" />
                          <span>{getSelectLabel()}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelect(plugin)}
                          className="text-xs text-[var(--accent)] hover:underline font-medium cursor-pointer"
                        >
                          {getSelectButtonLabel()}
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
            {plugins.length === 0 && (
              <div className="col-span-full py-4 text-center text-xs text-[var(--fg-dim)]">
                {getEmptyLabel()}
              </div>
            )}
      </div>
    </CollapsibleCard>
  );
};
