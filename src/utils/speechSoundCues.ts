import { api } from '../api/tauri';
import { soundEffects } from '../shared-ui';
import type { AppSettings, SoundTheme } from '../types';

const customCueDataUrlCache = new Map<string, string>();
let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedCtx) {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioContextClass) {
      sharedCtx = new AudioContextClass();
    }
  }
  if (sharedCtx && sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function resolveCueVolume(settings?: AppSettings): number {
  const raw = settings?.speech?.audio_feedback_volume;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1.0;
  return Math.max(0, Math.min(1, raw));
}

function playToneSequence(
  notes: Array<{ freq: number; endFreq?: number; duration: number; delay: number; type?: OscillatorType; gain: number }>,
  volume: number = 1.0
): boolean {
  if (volume <= 0.005) return true;
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    const base = ctx.currentTime;
    for (const note of notes) {
      const start = base + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type ?? 'sine';
      osc.frequency.setValueAtTime(note.freq, start);
      if (note.endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(note.endFreq, start + note.duration);
      }
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(
        Math.max(0.001, note.gain * volume),
        start + Math.min(0.015, note.duration * 0.25)
      );
      gain.gain.exponentialRampToValueAtTime(0.001, start + note.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + note.duration + 0.01);
    }
    return true;
  } catch {
    return false;
  }
}

async function playCustomAudioFile(filePath?: string, volume: number = 0.85): Promise<boolean> {
  const trimmed = filePath?.trim();
  if (!trimmed || typeof Audio === 'undefined') return false;
  if (volume <= 0.005) return true;
  try {
    let dataUrl = customCueDataUrlCache.get(trimmed);
    if (!dataUrl) {
      dataUrl = await api.readAudioCueDataUrl(trimmed);
      if (customCueDataUrlCache.size > 16) {
        customCueDataUrlCache.clear();
      }
      customCueDataUrlCache.set(trimmed, dataUrl);
    }
    const audio = new Audio(dataUrl);
    audio.volume = Math.max(0, Math.min(1, volume));
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

function resolveSoundTheme(settings?: AppSettings): SoundTheme {
  return settings?.speech?.sound_theme || 'builtin';
}

function areCuesEnabled(settings?: AppSettings): boolean {
  return settings?.ui?.sound_cues_enabled ?? soundEffects.isEnabled();
}

async function tryPlayNativeCue(kind: 'start' | 'stop' | 'success' | 'error'): Promise<boolean> {
  try {
    return await api.playNativeSoundCue(kind);
  } catch {
    return false;
  }
}

export async function playDictationStartCue(settings?: AppSettings): Promise<void> {
  if (!areCuesEnabled(settings)) return;
  const volume = resolveCueVolume(settings);
  if (volume <= 0.005) return;
  if (await tryPlayNativeCue('start')) return;
  const theme = resolveSoundTheme(settings);
  if (theme === 'custom') {
    const played = await playCustomAudioFile(settings?.speech?.sound_custom_start_path, volume * 0.85);
    if (played) return;
  }
  if (theme === 'soft') {
    const ok = playToneSequence(
      [
        { freq: 392, duration: 0.09, delay: 0, type: 'sine', gain: 0.08 },
        { freq: 523.25, duration: 0.13, delay: 0.07, type: 'sine', gain: 0.09 },
      ],
      volume
    );
    if (ok) return;
  }
  if (theme === 'mechanical') {
    const ok = playToneSequence(
      [
        { freq: 1400, endFreq: 700, duration: 0.03, delay: 0, type: 'triangle', gain: 0.14 },
        { freq: 980, endFreq: 1220, duration: 0.045, delay: 0.035, type: 'triangle', gain: 0.12 },
      ],
      volume
    );
    if (ok) return;
  }
  soundEffects.playRecordStart();
}

export async function playDictationStopCue(settings?: AppSettings): Promise<void> {
  if (!areCuesEnabled(settings)) return;
  const volume = resolveCueVolume(settings);
  if (volume <= 0.005) return;
  if (await tryPlayNativeCue('stop')) return;
  const theme = resolveSoundTheme(settings);
  if (theme === 'custom') {
    const played = await playCustomAudioFile(settings?.speech?.sound_custom_stop_path, volume * 0.85);
    if (played) return;
  }
  if (theme === 'soft') {
    const ok = playToneSequence(
      [
        { freq: 440, duration: 0.08, delay: 0, type: 'sine', gain: 0.08 },
        { freq: 329.63, duration: 0.12, delay: 0.065, type: 'sine', gain: 0.07 },
      ],
      volume
    );
    if (ok) return;
  }
  if (theme === 'mechanical') {
    const ok = playToneSequence(
      [
        { freq: 950, endFreq: 480, duration: 0.04, delay: 0, type: 'triangle', gain: 0.12 },
        { freq: 620, endFreq: 360, duration: 0.05, delay: 0.04, type: 'triangle', gain: 0.1 },
      ],
      volume
    );
    if (ok) return;
  }
  soundEffects.playRecordStop();
}

export function playDictationSuccessCue(settings?: AppSettings): void {
  if (!areCuesEnabled(settings)) return;
  const volume = resolveCueVolume(settings);
  if (volume <= 0.005) return;
  void tryPlayNativeCue('success').then((played) => {
    if (played) return;
    const theme = resolveSoundTheme(settings);
    if (theme === 'soft') {
      if (
        playToneSequence(
          [
            { freq: 523.25, duration: 0.08, delay: 0, type: 'sine', gain: 0.08 },
            { freq: 659.25, duration: 0.14, delay: 0.07, type: 'sine', gain: 0.08 },
          ],
          volume
        )
      ) {
        return;
      }
    }
    soundEffects.playSuccessChime();
  });
}

export function invalidateCustomSoundCueCache(filePath?: string): void {
  if (filePath) {
    customCueDataUrlCache.delete(filePath.trim());
  } else {
    customCueDataUrlCache.clear();
  }
}
