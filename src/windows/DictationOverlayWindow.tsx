import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { useTranslation } from '../i18n';
import { api } from '../api/tauri';
import type { DictationOverlayStateEvent } from '../types';

const BAR_INDICES = [0, 1, 2, 3, 5, 7, 8, 9, 11];

export const DictationOverlayWindow: React.FC = () => {
  const { t } = useTranslation();
  const [overlayState, setOverlayState] = useState<DictationOverlayStateEvent>({
    phase: 'idle',
    label: null,
  });
  const [bands, setBands] = useState<number[]>(() => new Array(12).fill(0));
  const [streamPreview, setStreamPreview] = useState('');

  useEffect(() => {
    document.body.classList.add('bg-transparent-hud');
    const unlisteners: Array<() => void> = [];
    let cancelled = false;

    const setup = async () => {
      const u1 = await api.onDictationOverlayState((ev) => {
        setOverlayState(ev);
        if (ev.phase === 'arming' || ev.phase === 'idle') {
          setStreamPreview('');
        }
        if (ev.phase === 'idle') {
          setBands(new Array(12).fill(0));
        }
      });
      if (cancelled) {
        u1();
        return;
      }
      unlisteners.push(u1);

      const u2 = await api.onNativeRecordingReady(() => {
        setOverlayState((prev) =>
          prev.phase === 'arming' ? { ...prev, phase: 'recording' } : prev
        );
      });
      if (cancelled) {
        u2();
        return;
      }
      unlisteners.push(u2);

      const u3 = await api.onNativeMicLevel((ev) => {
        if (Array.isArray(ev.bands) && ev.bands.length >= 12) {
          setBands(ev.bands.slice(0, 12));
        } else {
          const lvl = Math.min(1, Math.max(0, ev.rms * 3.5));
          setBands(new Array(12).fill(lvl));
        }
      });
      if (cancelled) {
        u3();
        return;
      }
      unlisteners.push(u3);

      const u4 = await api.onNativeStreamText((ev) => {
        if (ev.text) {
          setStreamPreview(ev.text);
          setOverlayState((prev) =>
            prev.phase === 'recording' || prev.phase === 'arming'
              ? { ...prev, phase: 'streaming' }
              : prev
          );
        }
      });
      if (cancelled) {
        u4();
        return;
      }
      unlisteners.push(u4);
    };

    void setup();

    return () => {
      cancelled = true;
      document.body.classList.remove('bg-transparent-hud');
      for (const u of unlisteners) {
        try {
          u();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const statusText = useMemo(() => {
    if (overlayState.label) return overlayState.label;
    switch (overlayState.phase) {
      case 'arming':
        return t('ocr.dictationOverlayArming');
      case 'recording':
        return t('ocr.dictationOverlayRecording');
      case 'streaming':
        return streamPreview || t('ocr.dictationOverlayRecording');
      case 'transcribing':
        return t('ocr.dictationOverlayTranscribing');
      default:
        return '';
    }
  }, [overlayState, streamPreview, t]);

  if (overlayState.phase === 'idle') {
    return <div className="w-full h-screen bg-transparent pointer-events-none" />;
  }

  const isWorking = overlayState.phase === 'transcribing';
  const isArming = overlayState.phase === 'arming';

  return (
    <div className="w-full h-screen flex items-center justify-center bg-transparent select-none px-2">
      <div
        className="flex items-center gap-2.5 px-3.5 py-2 rounded-full border shadow-xl backdrop-blur-md transition-all duration-150"
        style={{
          backgroundColor: 'var(--panel)',
          borderColor: 'var(--border-strong)',
          color: 'var(--fg)',
        }}
      >
        {isWorking ? (
          <Loader2
            size={14}
            className="animate-spin shrink-0"
            style={{ color: 'var(--accent)' }}
          />
        ) : (
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0 animate-pulse"
            style={{
              backgroundColor: isArming ? 'var(--c-processing)' : 'var(--c-errored)',
            }}
          />
        )}

        <div className="flex items-center gap-0.5 h-5 shrink-0" aria-hidden="true">
          {BAR_INDICES.map((bandIdx, idx) => {
            const val = isWorking ? 0.25 : Math.min(1, Math.max(0.08, bands[bandIdx] ?? 0.08));
            const heightPx = Math.round(4 + val * 15);
            return (
              <span
                key={idx}
                className="w-[3px] rounded-full transition-all duration-75"
                style={{
                  height: `${heightPx}px`,
                  backgroundColor: isWorking ? 'var(--fg-dim)' : 'var(--accent)',
                  opacity: isArming ? 0.55 : 0.95,
                }}
              />
            );
          })}
        </div>

        <span
          className="text-[11px] font-medium truncate max-w-[140px]"
          style={{ color: 'var(--fg)' }}
          title={statusText}
        >
          {statusText}
        </span>

        <button
          type="button"
          onClick={() => {
            void api.cancelDictationSession().catch(() => {});
          }}
          className="p-1 rounded-full transition-colors cursor-pointer shrink-0 border"
          style={{
            backgroundColor: 'var(--control-bg)',
            borderColor: 'var(--border)',
            color: 'var(--fg-dim)',
          }}
          title={t('ocr.dictationOverlayCancelBtn')}
          aria-label={t('ocr.dictationOverlayCancelBtn')}
        >
          <X size={12} />
        </button>
      </div>
    </div>
  );
};
