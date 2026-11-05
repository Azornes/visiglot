import React, { useEffect, useState } from 'react';
import { X, Move } from 'lucide-react';

interface GameHudOverlayProps {
  text: string;
  initialX?: number;
  initialY?: number;
  width?: number;
  height?: number;
  onClose: () => void;
}

export const GameHudOverlay: React.FC<GameHudOverlayProps> = ({
  text,
  initialX = 100,
  initialY = 100,
  width = 400,
  height = 150,
  onClose,
}) => {
  const [pos, setPos] = useState({ x: initialX, y: initialY });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });

  // Auto-dismiss after 60s like Python version
  useEffect(() => {
    const timer = setTimeout(() => {
      onClose();
    }, 60000);
    return () => clearTimeout(timer);
  }, [onClose]);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1) {
      // Middle click closes window
      onClose();
      return;
    }
    if (e.button === 0) {
      setIsDragging(true);
      setDragOffset({
        x: e.clientX - pos.x,
        y: e.clientY - pos.y,
      });
    }
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDragging) {
        setPos({
          x: e.clientX - dragOffset.x,
          y: e.clientY - dragOffset.y,
        });
      }
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, dragOffset]);

  return (
    <div
      style={{
        left: `${Math.max(10, pos.x)}px`,
        top: `${Math.max(10, pos.y)}px`,
        width: `${Math.max(200, width)}px`,
        minHeight: `${Math.max(80, height)}px`,
      }}
      className="fixed z-50 rounded-xl bg-slate-950/80 backdrop-blur-md border border-orange-500/40 shadow-2xl p-4 flex flex-col justify-between cursor-move group select-none transition-shadow hover:border-orange-400"
      onMouseDown={handleMouseDown}
      title="Przeciągaj lewym przyciskiem myszy. Kliknij środkowym przyciskiem, aby zamknąć."
    >
      <div className="flex items-center justify-between text-xs text-orange-400 font-mono mb-2 opacity-80 group-hover:opacity-100">
        <span className="flex items-center gap-1">
          <Move className="w-3.5 h-3.5" />
          Game Mode HUD (Środkowy przycisk myszy = Zamknij)
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="text-slate-400 hover:text-white p-0.5 rounded hover:bg-slate-800 transition"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div
        className="font-bold text-lg text-white leading-relaxed tracking-wide text-center"
        style={{
          textShadow:
            '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0px 2px 4px rgba(0,0,0,0.8)',
        }}
      >
        {text}
      </div>
    </div>
  );
};
