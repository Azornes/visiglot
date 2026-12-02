import type { AppSettings } from '../../types/index.ts';

export type TranscriptJoinMode = 'newline' | 'space';
export type TranscriptCueMode = 'dictation-setting' | 'success-chime';
export type TranscriptAutoPasteMode = 'none' | 'setting-only' | 'hotkey-or-setting';
export type EmptyTranscriptBehavior = 'ignore' | 'error';

export interface VoiceTranscriptFinalizerDeps {
  settings: AppSettings;
  isHotkeyDictation: boolean;
  setOcrText: (updater: (prev: string) => string) => void;
  setStatusMessage: (msg: string) => void;
  runTranslation: (text: string) => Promise<void>;
  pasteText: (text: string) => Promise<void>;
  playDictationSuccessCue: (settings: AppSettings) => void;
  playSuccessChime: () => void;
  playErrorTone: () => void;
  emptyStatusMessage?: string;
  warn?: (message: string, err: unknown) => void;
}

export interface FinalizeVoiceTranscriptOptions {
  rawText: string;
  trim?: boolean;
  emptyBehavior?: EmptyTranscriptBehavior;
  joinMode: TranscriptJoinMode;
  cueMode: TranscriptCueMode;
  statusMessage?: (resolvedText: string) => string;
  autoPasteMode: TranscriptAutoPasteMode;
  pastedStatusMessage?: (resolvedText: string) => string;
}

/** Appends recognized transcript text using the requested separator strategy. */
export function appendRecognizedTranscript(
  prev: string,
  nextText: string,
  joinMode: TranscriptJoinMode
): string {
  if (joinMode === 'newline') {
    const cleanPrev = prev.trim();
    return cleanPrev ? `${cleanPrev}\n${nextText}` : nextText;
  }
  return prev ? `${prev} ${nextText}` : nextText;
}

function shouldAutoPasteTranscript(
  mode: TranscriptAutoPasteMode,
  isHotkeyDictation: boolean,
  settings: AppSettings
): boolean {
  const settingEnabled = Boolean(settings.speech?.auto_paste_active_window);
  if (mode === 'hotkey-or-setting') {
    return isHotkeyDictation || settingEnabled;
  }
  if (mode === 'setting-only') {
    return settingEnabled;
  }
  return false;
}

/** Runs the shared post-recognition pipeline: validation, cue, text append, status, translation, and optional auto-paste. */
export async function finalizeVoiceTranscript(
  deps: VoiceTranscriptFinalizerDeps,
  options: FinalizeVoiceTranscriptOptions
): Promise<boolean> {
  const resolvedText = options.trim ? options.rawText.trim() : options.rawText;
  if (!resolvedText) {
    if (options.emptyBehavior === 'error') {
      deps.playErrorTone();
      if (deps.emptyStatusMessage) {
        deps.setStatusMessage(deps.emptyStatusMessage);
      }
    }
    return false;
  }

  if (options.cueMode === 'dictation-setting') {
    deps.playDictationSuccessCue(deps.settings);
  } else {
    deps.playSuccessChime();
  }

  deps.setOcrText((prev) => appendRecognizedTranscript(prev, resolvedText, options.joinMode));

  if (options.statusMessage) {
    deps.setStatusMessage(options.statusMessage(resolvedText));
  }

  if (deps.settings.speech?.auto_translate) {
    await deps.runTranslation(resolvedText);
  }

  if (
    shouldAutoPasteTranscript(options.autoPasteMode, deps.isHotkeyDictation, deps.settings)
  ) {
    try {
      await deps.pasteText(resolvedText);
      if (options.pastedStatusMessage) {
        deps.setStatusMessage(options.pastedStatusMessage(resolvedText));
      }
    } catch (pasteErr) {
      (deps.warn ?? console.warn)('Auto-paste to active window failed:', pasteErr);
    }
  }

  return true;
}
