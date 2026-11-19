import React, { useEffect, useRef, useState } from 'react';
import type { FullScreenCaptureResult } from '../../types';
import { useTranslation } from '../../i18n';

interface ScreenSelectorModalProps {
  captureData: FullScreenCaptureResult;
  onSelect: (x1: number, y1: number, x2: number, y2: number) => void;
  onCancel: () => void;
}

export const ScreenSelectorModal: React.FC<ScreenSelectorModalProps> = ({
  captureData,
  onSelect,
  onCancel,
}) => {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);

  const [isSelecting, setIsSelecting] = useState(false);
  const [startPos, setStartPos] = useState<{ x: number; y: number } | null>(null);
  const [currentPos, setCurrentPos] = useState<{ x: number; y: number } | null>(null);

  // Load screenshot into image object
  useEffect(() => {
    const img = new Image();
    img.src = `data:image/png;base64,${captureData.image_base64}`;
    img.onload = () => {
      imageRef.current = img;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [captureData, onCancel]);

  // Redraw canvas with crosshairs or selection rectangle
  const redraw = (curX?: number, curY?: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const img = imageRef.current;
    if (!canvas || !ctx || !img) return;

    // Draw base screenshot
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const x = curX ?? currentPos?.x ?? -1;
    const y = curY ?? currentPos?.y ?? -1;

    if (x >= 0 && y >= 0) {
      // 1. Crosshair lines (white dashed)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);

      // Horizontal
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();

      // Vertical
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 2. Selection rectangle
    if (isSelecting && startPos && x >= 0 && y >= 0) {
      const left = Math.min(startPos.x, x);
      const top = Math.min(startPos.y, y);
      const width = Math.abs(x - startPos.x);
      const height = Math.abs(y - startPos.y);

      // Semi-transparent highlight
      ctx.fillStyle = 'rgba(59, 130, 246, 0.2)';
      ctx.fillRect(left, top, width, height);

      // Border (Orange/Blue with stroke)
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 2;
      ctx.strokeRect(left, top, width, height);

      // Dimension badge
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(left, top - 24 > 0 ? top - 24 : top + height + 4, 110, 20);
      ctx.fillStyle = '#ffffff';
      ctx.font = '12px system-ui';
      ctx.fillText(
        `${width} × ${height} px`,
        left + 6,
        (top - 24 > 0 ? top - 24 : top + height + 4) + 14
      );
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return; // left click only
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.round(e.clientX - rect.left);
    const y = Math.round(e.clientY - rect.top);

    setIsSelecting(true);
    setStartPos({ x, y });
    setCurrentPos({ x, y });
    redraw(x, y);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.round(e.clientX - rect.left);
    const y = Math.round(e.clientY - rect.top);

    setCurrentPos({ x, y });
    redraw(x, y);
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isSelecting || !startPos) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const endX = Math.round(e.clientX - rect.left);
    const endY = Math.round(e.clientY - rect.top);

    setIsSelecting(false);

    const x1 = Math.min(startPos.x, endX);
    const y1 = Math.min(startPos.y, endY);
    const x2 = Math.max(startPos.x, endX);
    const y2 = Math.max(startPos.y, endY);

    if (Math.abs(x2 - x1) > 5 && Math.abs(y2 - y1) > 5) {
      // Map canvas coordinates back to virtual screen coordinates
      const realX1 = captureData.bounds.x + x1;
      const realY1 = captureData.bounds.y + y1;
      const realX2 = captureData.bounds.x + x2;
      const realY2 = captureData.bounds.y + y2;

      onSelect(realX1, realY1, realX2, realY2);
    } else {
      onCancel();
    }
  };

  return (
    <div
      style={{ zoom: 1 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 overflow-hidden cursor-crosshair"
    >
      <div className="absolute top-4 left-1/2 -translate-x-1/2 z-10 bg-slate-900/90 text-white px-4 py-2 rounded-full shadow-lg border border-slate-700 text-sm flex items-center gap-3 select-none">
        <span className="font-semibold text-orange-400">
          {t('screenSelector.modeLabel', { defaultValue: 'Selection Mode:' })}
        </span>
        <span>
          {t('screenSelector.instruction', {
            defaultValue: 'Drag with the left mouse button to select an area.',
          })}
        </span>
        <button
          onClick={onCancel}
          className="ml-3 px-2 py-0.5 bg-red-600/80 hover:bg-red-600 text-white rounded text-xs transition"
        >
          {t('screenSelector.cancelEsc', { defaultValue: 'ESC / Cancel' })}
        </button>
      </div>

      <canvas
        ref={canvasRef}
        width={captureData.bounds.width}
        height={captureData.bounds.height}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        className="w-full h-full object-contain"
      />
    </div>
  );
};
