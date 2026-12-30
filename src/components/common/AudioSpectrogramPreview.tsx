import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../api/tauri';
import { useTranslation } from '../../i18n';

export interface AudioSpectrogramPreviewProps {
  path: string;
  height?: number;
}

/**
 * Lightweight Canvas spectrogram strip fed by pure-Rust `rustfft` frames.
 */
export const AudioSpectrogramPreview: React.FC<AudioSpectrogramPreviewProps> = ({
  path,
  height = 36,
}) => {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failedPath, setFailedPath] = useState<string | null>(null);

  useEffect(() => {
    const token = { cancelled: false };
    void api
      .getAudioSpectrumFrames(path, 72, 24)
      .then((res) => {
        if (token.cancelled || !canvasRef.current || !res || !Array.isArray(res.data)) return;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        canvas.width = res.frames;
        canvas.height = res.bins;
        const accent = getComputedStyle(document.documentElement)
          .getPropertyValue('--accent')
          .trim();
        ctx.clearRect(0, 0, res.frames, res.bins);
        for (let f = 0; f < res.frames; f++) {
          for (let b = 0; b < res.bins; b++) {
            const v = res.data[f * res.bins + b] ?? 0;
            if (v < 8) continue;
            ctx.globalAlpha = Math.max(0.08, v / 255);
            ctx.fillStyle = accent || '#d97757';
            ctx.fillRect(f, res.bins - 1 - b, 1, 1);
          }
        }
        ctx.globalAlpha = 1;
      })
      .catch(() => {
        if (!token.cancelled) setFailedPath(path);
      });
    return () => {
      token.cancelled = true;
    };
  }, [path]);

  if (failedPath === path) return null;

  return (
    <canvas
      ref={canvasRef}
      style={{ height }}
      className="w-full rounded border border-[var(--border)] bg-[var(--bg)]/80"
      aria-label={t('audiobooks.spectrumPreviewAria', {
        defaultValue: 'Audio spectrum preview',
      })}
    />
  );
};
