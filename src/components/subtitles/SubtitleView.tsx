import { useState, useEffect, useRef } from 'react';
import {
  FileText,
  FolderOpen,
  Play,
  Square,
  Save,
  Download,
  Search,
  ClipboardPaste,
  HelpCircle,
} from 'lucide-react';
import type {
  AppSettings,
  QueueItem,
  SubtitleEntry,
  SubtitleProject,
} from '../../types';
import { api } from '../../api/tauri';
import { open } from '@tauri-apps/plugin-dialog';
import { SubtitleTableView } from './SubtitleTableView';
import { ManualInputDialog } from './ManualInputDialog';
import { BulkPasteDialog } from './BulkPasteDialog';
import { FindDialog } from './FindDialog';
import { DualSubSettingsDialog } from './DualSubSettingsDialog';
import { QueuePanel } from './QueuePanel';

interface SubtitleViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
}

export const SubtitleView: React.FC<SubtitleViewProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const [project, setProject] = useState<SubtitleProject | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [activeTranslatingIndices, setActiveTranslatingIndices] = useState<number[]>([]);

  const [isTranslating, setIsTranslating] = useState(false);
  const stopRequestedRef = useRef(false);

  const [statusMessage, setStatusMessage] = useState('Otwórz plik .srt lub .ass, aby rozpocząć');

  // Dialog States
  const [showManualInput, setShowManualInput] = useState<{
    chunk: SubtitleEntry[];
    rawResponse: string;
    errorMessage: string;
  } | null>(null);

  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [showFindDialog, setShowFindDialog] = useState(false);
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [showResumePrompt, setShowResumePrompt] = useState<string | null>(null);

  // Queue State
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isQueueProcessing] = useState(false);
  const [showQueuePanel, setShowQueuePanel] = useState(false);

  // Auto-save interval (e.g. every 5 minutes)
  useEffect(() => {
    if (!project) return;
    const interval = (settings.subtitles.auto_save_interval_mins || 5) * 60 * 1000;
    const timer = setInterval(() => {
      api.saveProgress(project);
    }, interval);
    return () => clearInterval(timer);
  }, [project, settings.subtitles.auto_save_interval_mins]);

  // Open Subtitle File
  const handleOpenFile = async (customPath?: string) => {
    let filePath = customPath;
    if (!filePath) {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: 'Subtitles & Video',
            extensions: ['srt', 'ass', 'ssa', 'mkv', 'mp4'],
          },
        ],
      });
      if (typeof selected === 'string') {
        filePath = selected;
      }
    }

    if (!filePath) return;

    try {
      setStatusMessage(`Wczytywanie pliku: ${filePath}...`);
      const hasProgress = await api.checkProgress(filePath);
      if (hasProgress) {
        setShowResumePrompt(filePath);
        return;
      }

      await loadProjectDirect(filePath);
    } catch (err: any) {
      setStatusMessage(`Błąd ładowania pliku: ${err}`);
    }
  };

  const loadProjectDirect = async (filePath: string) => {
    const loaded = await api.loadSubtitles(filePath);
    setProject(loaded);
    setSelectedIndices(loaded.entries.length > 0 ? [loaded.entries[0].index] : []);
    setStatusMessage(`Załadowano pomyślnie ${loaded.entries.length} napisów`);
  };

  const handleResumeProgress = async (resume: boolean) => {
    if (!showResumePrompt) return;
    const path = showResumePrompt;
    setShowResumePrompt(null);

    if (resume) {
      try {
        const loaded = await api.loadProgress(path);
        setProject(loaded);
        setSelectedIndices(loaded.entries.length > 0 ? [loaded.entries[0].index] : []);
        setStatusMessage(`Wznowiono postęp z pliku .progress.json (${loaded.entries.length} napisów)`);
      } catch (e) {
        await loadProjectDirect(path);
      }
    } else {
      await loadProjectDirect(path);
    }
  };

  // Selection Handler
  const handleSelectIndex = (index: number, isMulti: boolean, isRange: boolean) => {
    if (!project) return;

    if (isRange && selectedIndices.length > 0) {
      const lastIndex = selectedIndices[selectedIndices.length - 1];
      const start = Math.min(lastIndex, index);
      const end = Math.max(lastIndex, index);
      const range = project.entries
        .filter((e) => e.index >= start && e.index <= end)
        .map((e) => e.index);
      setSelectedIndices(range);
    } else if (isMulti) {
      if (selectedIndices.includes(index)) {
        setSelectedIndices(selectedIndices.filter((i) => i !== index));
      } else {
        setSelectedIndices([...selectedIndices, index]);
      }
    } else {
      setSelectedIndices([index]);
    }
  };

  // In-Place Cell Edit
  const handleEditCell = (index: number, field: 'original' | 'translated', value: string) => {
    if (!project) return;
    const updated = project.entries.map((entry) => {
      if (entry.index === index) {
        const copy = { ...entry };
        if (field === 'original') {
          copy.original_text = value;
        } else {
          copy.translated_text = value;
          copy.is_edited = true;
          copy.is_translated = true;
        }
        return copy;
      }
      return entry;
    });

    const newProj = { ...project, entries: updated };
    setProject(newProj);
    api.saveProgress(newProj);
  };

  // Context Menu Operations
  const handleShiftTranslationsUp = (indices: number[]) => {
    if (!project || indices.length === 0) return;
    const minIdx = Math.min(...indices);
    if (minIdx <= 1) return; // Cannot shift above line 1

    const updated = [...project.entries];
    // Find all entries sorted by index
    const sortedSelected = indices.slice().sort((a, b) => a - b);

    for (const idx of sortedSelected) {
      const curPos = updated.findIndex((e) => e.index === idx);
      const prevPos = updated.findIndex((e) => e.index === idx - 1);
      if (curPos !== -1 && prevPos !== -1) {
        updated[prevPos].translated_text = updated[curPos].translated_text;
        updated[prevPos].is_translated = updated[curPos].is_translated;
        updated[prevPos].is_edited = true;

        updated[curPos].translated_text = '';
        updated[curPos].is_translated = false;
        updated[curPos].is_edited = false;
      }
    }

    const newProj = { ...project, entries: updated };
    setProject(newProj);
    setSelectedIndices(indices.map((i) => i - 1));
    api.saveProgress(newProj);
  };

  const handleShiftTranslationsDown = (indices: number[]) => {
    if (!project || indices.length === 0) return;
    const maxIdx = Math.max(...indices);
    if (maxIdx >= project.entries.length) return; // Cannot shift past the end

    const updated = [...project.entries];
    const sortedSelected = indices.slice().sort((a, b) => b - a); // reverse order

    for (const idx of sortedSelected) {
      const curPos = updated.findIndex((e) => e.index === idx);
      const nextPos = updated.findIndex((e) => e.index === idx + 1);
      if (curPos !== -1 && nextPos !== -1) {
        updated[nextPos].translated_text = updated[curPos].translated_text;
        updated[nextPos].is_translated = updated[curPos].is_translated;
        updated[nextPos].is_edited = true;

        updated[curPos].translated_text = '';
        updated[curPos].is_translated = false;
        updated[curPos].is_edited = false;
      }
    }

    const newProj = { ...project, entries: updated };
    setProject(newProj);
    setSelectedIndices(indices.map((i) => i + 1));
    api.saveProgress(newProj);
  };

  const handleDeleteTranslations = (indices: number[]) => {
    if (!project) return;
    const updated = project.entries.map((e) => {
      if (indices.includes(e.index)) {
        const copy = { ...e };
        copy.translated_text = '';
        copy.is_translated = false;
        copy.is_edited = false;
        return copy;
      }
      return e;
    });

    const newProj = { ...project, entries: updated };
    setProject(newProj);
    api.saveProgress(newProj);
  };

  const handleDeleteEntries = (indices: number[]) => {
    if (!project) return;
    const filtered = project.entries.filter((e) => !indices.includes(e.index));
    // Re-index
    filtered.forEach((e, idx) => {
      e.index = idx + 1;
    });

    const newProj = { ...project, entries: filtered };
    setProject(newProj);
    setSelectedIndices(filtered.length > 0 ? [filtered[0].index] : []);
    api.saveProgress(newProj);
  };

  // Bulk Paste Callback
  const handleBulkPaste = (lines: string[]) => {
    if (!project) return;
    const startIdx = selectedIndices.length > 0 ? selectedIndices[0] : 1;
    const startPos = project.entries.findIndex((e) => e.index === startIdx);
    if (startPos === -1) return;

    const updated = [...project.entries];
    for (let i = 0; i < lines.length; i++) {
      const targetPos = startPos + i;
      if (targetPos < updated.length) {
        updated[targetPos].translated_text = lines[i];
        updated[targetPos].is_edited = true;
        updated[targetPos].is_translated = true;
      }
    }

    const newProj = { ...project, entries: updated };
    setProject(newProj);
    api.saveProgress(newProj);
    setStatusMessage(`Wklejono masowo ${lines.length} przetłumaczonych linii`);
  };

  // Find in Subtitles
  const handleFind = (text: string, matchCase: boolean, inTranslated: boolean, direction: 'next' | 'prev') => {
    if (!project) return;
    const current = selectedIndices.length > 0 ? selectedIndices[0] : 1;

    const searchStr = matchCase ? text : text.toLowerCase();

    const matches: number[] = [];
    project.entries.forEach((e) => {
      const orig = matchCase ? e.original_text : e.original_text.toLowerCase();
      const trans = matchCase ? e.translated_text : e.translated_text.toLowerCase();
      if (orig.includes(searchStr) || (inTranslated && trans.includes(searchStr))) {
        matches.push(e.index);
      }
    });

    if (matches.length === 0) {
      setStatusMessage(`Nie znaleziono: "${text}"`);
      return;
    }

    if (direction === 'next') {
      const nextMatch = matches.find((m) => m > current) || matches[0];
      setSelectedIndices([nextMatch]);
    } else {
      const prevMatches = matches.filter((m) => m < current);
      const prevMatch = prevMatches.length > 0 ? prevMatches[prevMatches.length - 1] : matches[matches.length - 1];
      setSelectedIndices([prevMatch]);
    }
  };

  // Translate Chunk Single
  const translateSingleChunk = async (chunkEntries: SubtitleEntry[]): Promise<boolean> => {
    if (!project || chunkEntries.length === 0) return true;

    setActiveTranslatingIndices(chunkEntries.map((c) => c.index));
    try {
      const resp = await api.translateSubtitleChunk(
        chunkEntries,
        settings.translation.source_language,
        project.target_language || settings.translation.target_language,
        settings.subtitles.prompt_profile,
        settings.subtitles.custom_prompt
      );

      if (resp.success) {
        // Apply translations
        applyChunkTranslations(chunkEntries, resp.translations);
        setActiveTranslatingIndices([]);
        return true;
      } else {
        // Validation mismatch: prompt user with ManualInputDialog
        setActiveTranslatingIndices([]);
        return new Promise<boolean>((resolve) => {
          setShowManualInput({
            chunk: chunkEntries,
            rawResponse: resp.raw_response,
            errorMessage: resp.error_message,
          });

          // Handled via modal callback
          resolve(false);
        });
      }
    } catch (err: any) {
      setStatusMessage(`Błąd tłumacza: ${err}`);
      setActiveTranslatingIndices([]);
      return false;
    }
  };

  const applyChunkTranslations = (chunkEntries: SubtitleEntry[], translations: string[]) => {
    if (!project) return;
    const updated = [...project.entries];

    chunkEntries.forEach((chunkItem, i) => {
      if (i < translations.length) {
        const pos = updated.findIndex((e) => e.index === chunkItem.index);
        if (pos !== -1 && !updated[pos].is_edited) {
          updated[pos].translated_text = translations[i];
          updated[pos].is_translated = true;
          updated[pos].is_edited = false;
        }
      }
    });

    const newProj = { ...project, entries: updated };
    setProject(newProj);
    api.saveProgress(newProj);
  };

  // Translate Selected Chunk
  const handleTranslateSelected = async () => {
    if (!project || isTranslating) return;
    const startIdx = selectedIndices.length > 0 ? selectedIndices[0] : 1;
    const startPos = project.entries.findIndex((e) => e.index === startIdx);
    if (startPos === -1) return;

    const chunkSize = settings.subtitles.default_chunk_size || 50;
    const chunk = project.entries.slice(startPos, startPos + chunkSize);

    setIsTranslating(true);
    setStatusMessage(`Tłumaczenie paczki ${chunk.length} linii od #${startIdx}...`);
    await translateSingleChunk(chunk);
    setIsTranslating(false);
    setStatusMessage('Ukończono tłumaczenie wybranej paczki');
  };

  // Translate All Remaining Loop
  const handleTranslateAll = async (autoSaveAfter = false) => {
    if (!project || isTranslating) return;

    setIsTranslating(true);
    stopRequestedRef.current = false;

    const chunkSize = settings.subtitles.default_chunk_size || 50;
    let hasMore = true;

    while (hasMore && !stopRequestedRef.current) {
      // Find next untranslated entries
      const remaining = project.entries.filter((e) => !e.is_translated && !e.is_edited);
      if (remaining.length === 0) {
        setStatusMessage('Wszystkie napisy zostały przetłumaczone!');
        break;
      }

      const chunk = remaining.slice(0, chunkSize);
      setStatusMessage(`Tłumaczenie paczki ${chunk.length} linii (pozostało ${remaining.length})...`);

      const ok = await translateSingleChunk(chunk);
      if (!ok) {
        // Paused for manual edit or error
        break;
      }
    }

    setIsTranslating(false);
    if (autoSaveAfter && !stopRequestedRef.current) {
      setShowExportDialog(true);
    }
  };

  const handleStopTranslation = () => {
    stopRequestedRef.current = true;
    setIsTranslating(false);
    setActiveTranslatingIndices([]);
    setStatusMessage('Zatrzymano proces tłumaczenia');
  };

  // Manual Input Modal Callbacks
  const handleManualInputSubmit = (translations: string[]) => {
    if (showManualInput) {
      applyChunkTranslations(showManualInput.chunk, translations);
      setShowManualInput(null);
      setStatusMessage('Zastosowano poprawione tłumaczenie');
    }
  };

  const handleManualInputSkip = () => {
    setShowManualInput(null);
    setStatusMessage('Pominięto paczkę');
  };

  // Export Subtitles Callback
  const handleExport = async (options: any) => {
    if (!project) return;
    try {
      await api.exportSubtitles({
        outputPath: options.outputPath,
        project,
        useTranslated: options.useTranslated,
        mergeDual: options.mergeDual,
        secondaryOnTop: options.secondaryOnTop,
        secondaryScale: options.secondaryScale,
        secondaryAlpha: options.secondaryAlpha,
        lineCharLimit: options.lineCharLimit,
      });
      setStatusMessage(`Wyeksportowano napisy do: ${options.outputPath}`);
    } catch (e: any) {
      setStatusMessage(`Błąd eksportu: ${e}`);
    }
  };

  // Progress Calculations
  const translatedCount = project
    ? project.entries.filter((e) => e.is_translated).length
    : 0;
  const totalCount = project ? project.entries.length : 0;
  const progressPct = totalCount > 0 ? (translatedCount / totalCount) * 100 : 0;

  return (
    <div className="flex flex-col h-full overflow-hidden p-5 gap-4">
      {/* Modals & Dialogs */}
      {showManualInput && (
        <ManualInputDialog
          chunk={showManualInput.chunk}
          rawResponse={showManualInput.rawResponse}
          errorMessage={showManualInput.errorMessage}
          onSubmit={handleManualInputSubmit}
          onSkip={handleManualInputSkip}
          onCancel={() => setShowManualInput(null)}
        />
      )}

      {showBulkPaste && (
        <BulkPasteDialog
          startIndex={selectedIndices.length > 0 ? selectedIndices[0] - 1 : 0}
          totalSubtitles={project ? project.entries.length : 0}
          onSubmit={handleBulkPaste}
          onClose={() => setShowBulkPaste(false)}
        />
      )}

      {showFindDialog && (
        <FindDialog
          onFind={handleFind}
          onClose={() => setShowFindDialog(false)}
        />
      )}

      {showExportDialog && project && (
        <DualSubSettingsDialog
          initialSettings={settings.subtitles}
          suggestedFileName={project.source_file.replace(/\.[^.]+$/, '_PL.ass')}
          onExport={handleExport}
          onClose={() => setShowExportDialog(false)}
        />
      )}

      {/* Resume Progress Dialog */}
      {showResumePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 max-w-md shadow-2xl flex flex-col gap-4">
            <h3 className="font-bold text-white text-base flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-blue-400" />
              Znaleziono zapisany postęp
            </h3>
            <p className="text-xs text-slate-300">
              Dla tego pliku istnieje zapisany stan w pliku <span className="font-mono text-orange-400">.progress.json</span>. Czy chcesz wznowić tłumaczenie od zapisanego momentu?
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => handleResumeProgress(false)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium"
              >
                Rozpocznij od nowa
              </button>
              <button
                onClick={() => handleResumeProgress(true)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold shadow"
              >
                Wznów postęp
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Project Status & Top Control Panel */}
      <div className="bg-slate-800/80 backdrop-blur rounded-xl p-4 border border-slate-700 shadow-sm flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => handleOpenFile()}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow transition"
            >
              <FolderOpen className="w-4 h-4" />
              Otwórz Plik Napisów
            </button>

            <span className="text-xs text-slate-400 font-mono truncate max-w-sm">
              {project ? project.source_file.split('\\').pop() : 'Brak wczytanego pliku'}
            </span>
          </div>

          {/* Progress bar */}
          {project && (
            <div className="flex items-center gap-4 flex-1 max-w-md">
              <div className="flex-1 bg-slate-900 rounded-full h-2.5 overflow-hidden border border-slate-700">
                <div
                  className="bg-gradient-to-r from-blue-500 to-emerald-400 h-full transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="text-xs font-mono text-slate-300 shrink-0">
                {translatedCount}/{totalCount} ({progressPct.toFixed(1)}%)
              </span>
            </div>
          )}

          {/* Quick Tools */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setShowFindDialog(true)}
              disabled={!project}
              className="p-2 hover:bg-slate-700 text-slate-300 rounded-lg text-xs flex items-center gap-1.5 transition disabled:opacity-40"
              title="Szukaj (Ctrl+F)"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              onClick={() => setShowBulkPaste(true)}
              disabled={!project}
              className="p-2 hover:bg-slate-700 text-slate-300 rounded-lg text-xs flex items-center gap-1.5 transition disabled:opacity-40"
              title="Wklej masowo (Ctrl+Shift+V)"
            >
              <ClipboardPaste className="w-4 h-4" />
            </button>
            <button
              onClick={() => setShowQueuePanel(!showQueuePanel)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
                showQueuePanel ? 'bg-orange-600 text-white' : 'bg-slate-700 hover:bg-slate-600 text-slate-200'
              }`}
            >
              Kolejka ({queue.length})
            </button>
          </div>
        </div>

        {/* Action Controls & Settings */}
        {project && (
          <div className="pt-3 border-t border-slate-700/60 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                onClick={handleTranslateSelected}
                disabled={isTranslating}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow transition"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Przetłumacz zaznaczone
              </button>

              <button
                onClick={() => handleTranslateAll(false)}
                disabled={isTranslating}
                className="px-3.5 py-1.5 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 disabled:opacity-40 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow transition"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Przetłumacz wszystkie pozostałe
              </button>

              {isTranslating && (
                <button
                  onClick={handleStopTranslation}
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow transition"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Zatrzymaj
                </button>
              )}

              <button
                onClick={() => project && api.saveProgress(project)}
                className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-lg text-xs font-medium flex items-center gap-1.5 transition"
              >
                <Save className="w-3.5 h-3.5" />
                Zapisz postęp
              </button>

              <button
                onClick={() => setShowExportDialog(true)}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow transition"
              >
                <Download className="w-3.5 h-3.5" />
                Eksportuj napisy
              </button>
            </div>

            {/* Prompt Profile & Settings */}
            <div className="flex items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">Profil Promptu:</span>
                <select
                  value={settings.subtitles.prompt_profile}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      subtitles: {
                        ...settings.subtitles,
                        prompt_profile: e.target.value,
                      },
                    })
                  }
                  className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-slate-200 focus:outline-none"
                >
                  <option value="general">Standardowy (General)</option>
                  <option value="english_polish">Angielski → Polski</option>
                  <option value="chinese_cultivation">Chiński (Donghua / Kultywacja)</option>
                  <option value="custom">Niestandardowy</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">Paczka:</span>
                <input
                  type="number"
                  min="10"
                  max="300"
                  value={settings.subtitles.default_chunk_size}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      subtitles: {
                        ...settings.subtitles,
                        default_chunk_size: Number(e.target.value),
                      },
                    })
                  }
                  className="w-16 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-center font-mono text-slate-200"
                />
                <span className="text-slate-400">linii</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Optional Queue Drawer */}
      {showQueuePanel && (
        <QueuePanel
          queue={queue}
          isProcessing={isQueueProcessing}
          onStartQueue={() => {}}
          onRemoveItem={(id) => setQueue(queue.filter((q) => q.id !== id))}
          onClearQueue={() => setQueue([])}
          onAddFiles={(paths) => {
            const newItems: QueueItem[] = paths.map((p) => ({
              id: Math.random().toString(),
              filePath: p,
              fileName: p.split('\\').pop() || p,
              status: 'pending',
              progress: 0,
              totalLines: 0,
              translatedLines: 0,
            }));
            setQueue([...queue, ...newItems]);
          }}
        />
      )}

      {/* Main Table Area */}
      {project ? (
        <SubtitleTableView
          entries={project.entries}
          selectedIndices={selectedIndices}
          activeTranslatingIndices={activeTranslatingIndices}
          onSelectIndex={handleSelectIndex}
          onEditCell={handleEditCell}
          onShiftTranslationsUp={handleShiftTranslationsUp}
          onShiftTranslationsDown={handleShiftTranslationsDown}
          onDeleteTranslations={handleDeleteTranslations}
          onDeleteEntries={handleDeleteEntries}
        />
      ) : (
        <div className="flex-1 bg-slate-900/60 border-2 border-dashed border-slate-800 rounded-2xl flex flex-col items-center justify-center p-8 text-center gap-3">
          <FileText className="w-12 h-12 text-slate-600" />
          <h3 className="font-semibold text-slate-300 text-base">Nie wczytano żadnego pliku napisów</h3>
          <p className="text-xs text-slate-500 max-w-sm">
            Kliknij poniższy przycisk lub przeciągnij plik napisów (.srt, .ass, .ssa) albo plik wideo (.mkv, .mp4), aby rozpocząć edycję i tłumaczenie.
          </p>
          <button
            onClick={() => handleOpenFile()}
            className="mt-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg shadow-blue-600/20 transition"
          >
            <FolderOpen className="w-4 h-4" />
            Wybierz plik z dysku
          </button>
        </div>
      )}

      {/* Bottom Status Line */}
      <div className="text-xs text-slate-400 px-1 flex items-center justify-between">
        <span>Status: <strong className="text-slate-200">{statusMessage}</strong></span>
        {project && (
          <span className="text-slate-500 text-[11px]">
            Podwójny klik = edycja komórki | Prawy przycisk myszy = menu przesunięcia (Shift Up/Down)
          </span>
        )}
      </div>
    </div>
  );
};
