import React, { useState } from 'react';
import { Play, Trash2, ListPlus, CheckCircle2, Clock, AlertCircle, Loader2 } from 'lucide-react';
import type { QueueItem } from '../../types';

interface QueuePanelProps {
  queue: QueueItem[];
  isProcessing: boolean;
  onStartQueue: () => void;
  onRemoveItem: (id: string) => void;
  onClearQueue: () => void;
  onAddFiles: (paths: string[]) => void;
}

export const QueuePanel: React.FC<QueuePanelProps> = ({
  queue,
  isProcessing,
  onStartQueue,
  onRemoveItem,
  onClearQueue,
  onAddFiles,
}) => {
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(true);
  };

  const handleDragLeave = () => {
    setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const paths: string[] = [];
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        const file = e.dataTransfer.files[i];
        // @ts-ignore - in Tauri/Electron webkitRelativePath or path is exposed
        const p = (file as any).path || file.name;
        if (p.endsWith('.srt') || p.endsWith('.ass') || p.endsWith('.ssa')) {
          paths.push(p);
        }
      }
      if (paths.length > 0) {
        onAddFiles(paths);
      }
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`bg-slate-800/80 rounded-xl border flex flex-col p-4 shadow-sm transition ${
        isDraggingOver ? 'border-orange-500 bg-orange-950/20' : 'border-slate-700'
      }`}
    >
      <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-700/60">
        <div className="flex items-center gap-2">
          <ListPlus className="w-4 h-4 text-orange-400" />
          <h4 className="font-semibold text-slate-100 text-sm">Kolejka Tłumaczeń Plików (Queue)</h4>
          <span className="text-xs bg-slate-700 text-slate-300 px-2 py-0.5 rounded-full font-mono">
            {queue.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onStartQueue}
            disabled={isProcessing || queue.length === 0}
            className="px-3 py-1 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 disabled:opacity-40 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow transition"
          >
            {isProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            Start Kolejki
          </button>
          <button
            onClick={onClearQueue}
            disabled={isProcessing || queue.length === 0}
            className="p-1 hover:bg-slate-700 text-slate-400 hover:text-red-400 rounded transition disabled:opacity-40"
            title="Wyczyść kolejkę"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {queue.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-6 text-center border-2 border-dashed border-slate-700 rounded-lg text-slate-500 text-xs gap-1">
          <span>Przeciągnij i upuść pliki napisów (.srt, .ass) tutaj</span>
          <span className="text-slate-600">lub użyj przycisku Dodaj do Kolejki</span>
        </div>
      ) : (
        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
          {queue.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between bg-slate-900/80 border border-slate-800 rounded-lg p-2.5 text-xs hover:border-slate-700 transition"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1 mr-3">
                {item.status === 'completed' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                {item.status === 'translating' && <Loader2 className="w-4 h-4 text-orange-400 animate-spin shrink-0" />}
                {item.status === 'pending' && <Clock className="w-4 h-4 text-slate-500 shrink-0" />}
                {item.status === 'error' && <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />}

                <div className="truncate flex-1">
                  <div className="text-slate-200 font-medium truncate">{item.fileName}</div>
                  <div className="text-[10px] text-slate-500 truncate">{item.filePath}</div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {item.status === 'translating' && (
                  <span className="font-mono text-orange-400 text-xs">
                    {item.translatedLines}/{item.totalLines} ({item.progress}%)
                  </span>
                )}
                {item.status === 'completed' && (
                  <span className="text-emerald-400 font-semibold text-[11px]">Ukończono</span>
                )}

                <button
                  onClick={() => onRemoveItem(item.id)}
                  disabled={isProcessing && item.status === 'translating'}
                  className="p-1 hover:bg-slate-800 text-slate-400 hover:text-red-400 rounded transition disabled:opacity-30"
                  title="Usuń z kolejki"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
