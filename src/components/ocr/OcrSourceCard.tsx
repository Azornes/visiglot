import React from 'react';
import {
  AlertTriangle,
  Clipboard,
  Gamepad2,
  MessageSquare,
  Mic,
  Monitor,
  Radio,
  Sliders,
} from 'lucide-react';
import type { AppSettings, HookStatus } from '../../types';
import { api } from '../../api/tauri';
import { useTranslation } from '../../i18n';

export type OcrInputMode = 'screen' | 'text' | 'clipboard' | 'voice' | 'game_hook';

export interface OcrSourceCardProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  inputMode: OcrInputMode;
  onSelectInputMode: (mode: OcrInputMode) => void;
  onPrefetchInputMode?: (mode: OcrInputMode) => void;
  hookStatus: HookStatus;
  isRecording: boolean;
  isContinuousVadActive?: boolean;
  recordingSeconds: number;
  isCurrentInPlaceSupported: boolean;
  headerSlot?: React.ReactNode;
}

export const OcrSourceCard: React.FC<OcrSourceCardProps> = React.memo(({
  settings,
  onUpdateSettings,
  inputMode,
  onSelectInputMode,
  onPrefetchInputMode,
  hookStatus,
  isRecording,
  isContinuousVadActive = false,
  recordingSeconds,
  isCurrentInPlaceSupported,
  headerSlot,
}) => {
  const { t } = useTranslation();

  const modes = [
    {
      id: 'screen' as const,
      label: t('ocr.inputModeScreen'),
      desc: t('ocr.inputModeScreenDesc'),
      icon: <Monitor size={13} />,
      title: t('ocr.inputModeScreenTooltip'),
    },
    {
      id: 'game_hook' as const,
      label: t('ocr.inputModeGameHook'),
      desc: hookStatus.is_attached
        ? hookStatus.process_name || t('ocr.inputModeGameHookAttached')
        : t('ocr.inputModeGameHookDesc'),
      icon: <Gamepad2 size={13} color={hookStatus.is_attached ? '#10b981' : undefined} />,
      title: hookStatus.is_attached
        ? t('ocr.inputModeGameHookAttachedTooltip', {
            process: hookStatus.process_name || `PID ${hookStatus.pid}`,
          })
        : t('ocr.inputModeGameHookTooltip'),
    },
    {
      id: 'clipboard' as const,
      label: t('ocr.inputModeClipboard'),
      desc: t('ocr.inputModeClipboardDesc'),
      icon: <Clipboard size={13} />,
      title: t('ocr.inputModeClipboardTooltip'),
    },
    {
      id: 'voice' as const,
      label: t('ocr.inputModeVoice'),
      desc: isRecording
        ? t('ocr.inputModeVoiceRecording', { seconds: recordingSeconds })
        : isContinuousVadActive
        ? t('ocr.inputModeVoiceVad')
        : t('ocr.inputModeVoiceDesc'),
      icon: (
        <Mic
          size={13}
          color={
            isRecording
              ? 'var(--c-errored)'
              : isContinuousVadActive
              ? 'var(--c-working)'
              : undefined
          }
        />
      ),
      title: t('ocr.inputModeVoiceTooltip'),
    },
    {
      id: 'text' as const,
      label: t('ocr.inputModeText'),
      desc: t('ocr.inputModeTextDesc'),
      icon: <Radio size={13} />,
      title: t('ocr.inputModeTextTooltip'),
    },
  ];

  return (
    <div className="dense-card !overflow-visible flex flex-col h-full min-w-0">
      <div className="dense-card-header flex-wrap gap-x-2 gap-y-1">
        <div className="dense-card-title shrink-0">
          <Monitor size={15} color="var(--accent)" />
          <h3>{t('ocr.sourceAndPresentationTitle')}</h3>
        </div>
        {headerSlot && (
          <div className="flex items-center justify-end min-w-0 flex-1">
            {headerSlot}
          </div>
        )}
      </div>

      <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
        <div className="grid grid-cols-2 gap-1.5 text-xs">
          {modes.map((mode) => {
            const isSelected = inputMode === mode.id;
            const isVoiceActive = mode.id === 'voice' && (isRecording || isContinuousVadActive);

            return (
              <div
                key={mode.id}
                role="button"
                tabIndex={0}
                data-testid={`ocr-input-mode-${mode.id}`}
                onMouseEnter={() => onPrefetchInputMode?.(mode.id)}
                onFocus={() => onPrefetchInputMode?.(mode.id)}
                onClick={() => onSelectInputMode(mode.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectInputMode(mode.id);
                  }
                }}
                title={mode.title}
                className={`group relative flex items-center gap-2 p-1.5 min-h-[44px] rounded-lg border transition-all cursor-pointer select-none text-left ${
                  mode.id === 'text' ? 'col-span-2' : ''
                } ${
                  isVoiceActive
                    ? 'bg-red-500/15 border-red-500/60 ring-1 ring-red-500/40'
                    : isSelected
                    ? 'bg-[var(--accent)]/10 border-[var(--accent)] shadow-xs ring-1 ring-[var(--accent)]/40'
                    : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--bg)]/80'
                }`}
              >
                <div
                  className={`w-6 h-6 rounded flex items-center justify-center shrink-0 border shadow-xs transition-colors ${
                    isVoiceActive
                      ? 'bg-red-500 border-red-400 text-white animate-pulse'
                      : isSelected
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                      : 'bg-[var(--panel)] border-[var(--border)] text-[var(--accent)]'
                  }`}
                >
                  {mode.icon}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1 leading-tight">
                    <span className="font-semibold text-[11.5px] text-[var(--fg-heading)] truncate">
                      {mode.label}
                    </span>
                    {isVoiceActive && (
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping shrink-0" />
                    )}
                  </div>
                  <span
                    className={`text-[9.5px] block truncate mt-0.5 ${
                      isVoiceActive
                        ? 'text-red-400 font-mono font-medium'
                        : 'text-[var(--fg-dim)] opacity-80'
                    }`}
                  >
                    {mode.desc}
                  </span>
                </div>

                <div className="shrink-0 pl-0.5">
                  <div
                    className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center transition-all ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white shadow-xs'
                        : 'border-[var(--border-strong)] bg-transparent opacity-40 group-hover:opacity-70'
                    }`}
                  >
                    {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Card 1 Footer: Output Options */}
      <div className="dense-card-footer">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg-dim)] shrink-0">
          <Sliders size={12} color="var(--accent)" />
          <span>{t('ocr.outputOptionsLabel')}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Auto-copy Clipboard toggle */}
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                translation: {
                  ...settings.translation,
                  results_to_clipboard: !settings.translation.results_to_clipboard,
                },
              })
            }
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10.5px] font-medium transition-all cursor-pointer ${
              settings.translation.results_to_clipboard
                ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] shadow-2xs ring-1 ring-[var(--accent)]/30'
                : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]'
            }`}
            title={t('tooltips.autoCopyTranslation')}
          >
            <Clipboard
              size={11}
              className={settings.translation.results_to_clipboard ? 'text-[var(--accent)]' : 'opacity-60'}
            />
            <span>{t('ocr.outputClipboard')}</span>
          </button>

          {/* Game HUD toggle */}
          <div
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10.5px] font-medium transition-all ${
              settings.translation.game_mode
                ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] shadow-2xs ring-1 ring-[var(--accent)]/30'
                : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]'
            }`}
            title={t('tooltips.floatingHudOcrView')}
          >
            <button
              type="button"
              onClick={() => {
                const nextState = !settings.translation.game_mode;
                if (!nextState) {
                  api.hideGameHud().catch(() => {});
                }
                onUpdateSettings({
                  ...settings,
                  translation: {
                    ...settings.translation,
                    game_mode: nextState,
                  },
                });
              }}
              className="flex items-center gap-1.5 cursor-pointer"
            >
              <Gamepad2
                size={11}
                className={settings.translation.game_mode ? 'text-[var(--accent)]' : 'opacity-60'}
              />
              <span>{t('ocr.outputGameHud')}</span>
            </button>

            {settings.translation.game_mode && (
              <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[9px] ml-0.5">
                <button
                  type="button"
                  title={t('tooltips.inPlaceOcrRequires')}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        game_hud_mode: 'inplace',
                      },
                    });
                  }}
                  className={`px-1.5 py-0.2 rounded font-medium transition flex items-center gap-1 ${
                    (settings.translation.game_hud_mode || 'inplace') === 'inplace'
                      ? 'bg-[var(--accent)] text-white shadow-2xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  <Gamepad2 size={9} />
                  <span>{t('ocr.hudModeInPlace')}</span>
                </button>
                <button
                  type="button"
                  title={t('tooltips.floatingHudBubble')}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        game_hud_mode: 'floating',
                      },
                    });
                  }}
                  className={`px-1.5 py-0.2 rounded font-medium transition flex items-center gap-1 ${
                    settings.translation.game_hud_mode === 'floating'
                      ? 'bg-[var(--accent)] text-white shadow-2xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  <MessageSquare size={9} />
                  <span>{t('ocr.hudModeBubble')}</span>
                </button>
              </div>
            )}

            {settings.translation.game_mode &&
              (settings.translation.game_hud_mode || 'inplace') === 'inplace' &&
              !isCurrentInPlaceSupported && (
                <span
                  className="inline-flex items-center gap-0.5 text-[8.5px] text-amber-300 bg-amber-500/10 border border-amber-500/25 px-1.5 py-0.2 rounded cursor-help font-mono"
                  title={t('tooltips.ocrNoCoordsWarning')}
                >
                  <AlertTriangle size={8.5} className="text-amber-400 shrink-0" />
                  <span>{t('ocr.hudModeNoCoordsBadge')}</span>
                </span>
              )}
          </div>
        </div>
      </div>
    </div>
  );
});
