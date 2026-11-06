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
  Layers,
  Film,
  Hash,
  ArrowUpDown,
  Languages,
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
import { GoToLineDialog } from './GoToLineDialog';
import { ShiftLinesDialog } from './ShiftLinesDialog';
import { VideoExtractDialog } from './VideoExtractDialog';
import { LanguageSelect } from '../common/LanguageSelect';

interface SubtitleViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
}

export const SubtitleView = ({
  settings,
  onUpdateSettings,
}: SubtitleViewProps) => {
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

  // Go to Line, Shift Lines, and Video Extract Dialog States
  const [showGoToLine, setShowGoToLine] = useState(false);
  const [showShiftLines, setShowShiftLines] = useState(false);
  const [showVideoExtract, setShowVideoExtract] = useState(false);
  const [extractVideoPath, setExtractVideoPath] = useState<string | null>(null);

  // Queue State
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isQueueProcessing] = useState(false);
  const [showQueuePanel, setShowQueuePanel] = useState(false);

  // Global keydown for Ctrl+G (Go to line)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setShowGoToLine(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Auto-save interval (e.g. every 5 minutes)
  useEffect(() => {
    if (!project) return;
    const interval = (settings.subtitles.auto_save_interval_mins || 5) * 60 * 1000;
    const timer = setInterval(() => {
      api.saveProgress(project);
    }, interval);
    return () => clearInterval(timer);
  }, [project, settings.subtitles.auto_save_interval_mins]);

  const handleGoToLine = (lineNumber: number) => {
    if (!project) return;
    const targetIdx = lineNumber - 1;
    if (targetIdx >= 0 && targetIdx < project.entries.length) {
      const entryId = project.entries[targetIdx].index;
      setSelectedIndices([entryId]);
      setStatusMessage(`Przejście do wiersza #${lineNumber}`);

      setTimeout(() => {
        const row = document.getElementById(`sub-row-${entryId}`);
        if (row) {
          row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 60);
    }
  };

  const handleApplyShift = (startIndex: number, direction: 'down' | 'up') => {
    if (!project) return;
    const updatedEntries = [...project.entries];

    if (direction === 'down') {
      for (let i = updatedEntries.length - 1; i > startIndex; i--) {
        updatedEntries[i].translated_text = updatedEntries[i - 1].translated_text;
        updatedEntries[i].is_translated = Boolean(updatedEntries[i].translated_text);
        updatedEntries[i].is_edited = true;
      }
      if (startIndex < updatedEntries.length) {
        updatedEntries[startIndex].translated_text = '';
        updatedEntries[startIndex].is_translated = false;
        updatedEntries[startIndex].is_edited = true;
      }
    } else {
      for (let i = startIndex; i < updatedEntries.length - 1; i++) {
        updatedEntries[i].translated_text = updatedEntries[i + 1].translated_text;
        updatedEntries[i].is_translated = Boolean(updatedEntries[i].translated_text);
        updatedEntries[i].is_edited = true;
      }
      if (updatedEntries.length > 0) {
        const last = updatedEntries.length - 1;
        updatedEntries[last].translated_text = '';
        updatedEntries[last].is_translated = false;
        updatedEntries[last].is_edited = true;
      }
    }

    setProject({ ...project, entries: updatedEntries });
    setStatusMessage(
      `Przesunięto wiersze (${direction === 'down' ? '+1 w dół' : '-1 w górę'}) od wiersza #${startIndex + 1}`
    );
  };

  // Open Subtitle File
  const handleOpenFile = async (customPath?: string) => {
    let filePath = customPath;
    if (!filePath) {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: 'Napisy i Kontenery Wideo',
            extensions: ['srt', 'ass', 'ssa', 'mkv', 'mp4', 'webm', 'avi'],
          },
        ],
      });
      if (typeof selected === 'string') {
        filePath = selected;
      }
    }

    if (!filePath) return;

    const lower = filePath.toLowerCase();
    if (lower.endsWith('.mkv') || lower.endsWith('.mp4') || lower.endsWith('.webm') || lower.endsWith('.avi')) {
      setExtractVideoPath(filePath);
      setShowVideoExtract(true);
      return;
    }

    try {
      setStatusMessage(`Wczytywanie pliku: ${filePath}...`);
      const hasProgress = await api.checkProgress(filePath);
      if (hasProgress) {
        setShowResumePrompt(filePath);
        return;
      }

      await loadProjectDirect(filePath);
    } catch (err: unknown) {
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
        setStatusMessage(`Wznowiono stan projektu (${loaded.entries.length} napisów)`);
      } catch (err: unknown) {
        setStatusMessage(`Błąd wznawiania: ${err}, ładowanie bezpośrednie...`);
        await loadProjectDirect(path);
      }
    } else {
      await loadProjectDirect(path);
    }
  };

  const handleSelectIndex = (index: number, isMulti: boolean, isRange: boolean) => {
    if (isRange && selectedIndices.length > 0) {
      const last = selectedIndices[selectedIndices.length - 1];
      const start = Math.min(last, index);
      const end = Math.max(last, index);
      const range: number[] = [];
      for (let i = start; i <= end; i++) range.push(i);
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

  const handleEditCell = (index: number, field: 'original' | 'translated', value: string) => {
    if (!project) return;
    const updatedEntries = project.entries.map((e) => {
      if (e.index === index) {
        const copy = { ...e };
        if (field === 'original') copy.original_text = value;
        if (field === 'translated') {
          copy.translated_text = value;
          copy.is_translated = true;
          copy.is_edited = true;
        }
        return copy;
      }
      return e;
    });

    const updatedProject = { ...project, entries: updatedEntries };
    setProject(updatedProject);
    api.saveProgress(updatedProject);
  };

  const handleShiftTranslationsUp = (indices: number[]) => {
    if (!project || indices.length === 0) return;
    const sorted = [...indices].sort((a, b) => a - b);
    const minIdx = sorted[0];
    if (minIdx <= 1) return; // Cannot shift above 1

    const updated = [...project.entries];
    for (let i = 0; i < sorted.length; i++) {
      const currIdx = sorted[i] - 1; // 0-based
      const targetIdx = currIdx - 1;
      updated[targetIdx].translated_text = updated[currIdx].translated_text;
      updated[targetIdx].is_translated = updated[currIdx].is_translated;
      updated[currIdx].translated_text = '';
      updated[currIdx].is_translated = false;
    }

    const updatedProject = { ...project, entries: updated };
    setProject(updatedProject);
    setSelectedIndices(sorted.map((idx) => idx - 1));
    api.saveProgress(updatedProject);
    setStatusMessage('Przesunięto tłumaczenia o 1 wiersz w górę');
  };

  const handleShiftTranslationsDown = (indices: number[]) => {
    if (!project || indices.length === 0) return;
    const sorted = [...indices].sort((a, b) => b - a); // reverse order for down shift
    const maxIdx = sorted[0];
    if (maxIdx >= project.entries.length) return; // Cannot shift below max

    const updated = [...project.entries];
    for (let i = 0; i < sorted.length; i++) {
      const currIdx = sorted[i] - 1; // 0-based
      const targetIdx = currIdx + 1;
      updated[targetIdx].translated_text = updated[currIdx].translated_text;
      updated[targetIdx].is_translated = updated[currIdx].is_translated;
      updated[currIdx].translated_text = '';
      updated[currIdx].is_translated = false;
    }

    const updatedProject = { ...project, entries: updated };
    setProject(updatedProject);
    setSelectedIndices(sorted.map((idx) => idx + 1));
    api.saveProgress(updatedProject);
    setStatusMessage('Przesunięto tłumaczenia o 1 wiersz w dół');
  };

  const handleDeleteTranslations = (indices: number[]) => {
    if (!project) return;
    const updated = project.entries.map((e) => {
      if (indices.includes(e.index)) {
        return { ...e, translated_text: '', is_translated: false, is_edited: false };
      }
      return e;
    });

    const updatedProject = { ...project, entries: updated };
    setProject(updatedProject);
    api.saveProgress(updatedProject);
    setStatusMessage(`Wyczyszczono tłumaczenie dla ${indices.length} wierszy`);
  };

  const handleDeleteEntries = (indices: number[]) => {
    if (!project) return;
    const filtered = project.entries.filter((e) => !indices.includes(e.index));
    const reindexed = filtered.map((e, i) => ({ ...e, index: i + 1 }));

    const updatedProject = { ...project, entries: reindexed };
    setProject(updatedProject);
    setSelectedIndices(reindexed.length > 0 ? [1] : []);
    api.saveProgress(updatedProject);
    setStatusMessage(`Usunięto całkowicie ${indices.length} napisów`);
  };

  const handleBulkPaste = (pastedLines: string[]) => {
    if (!project || selectedIndices.length === 0) return;
    const startIdx = selectedIndices[0] - 1; // 0-based

    const updated = [...project.entries];
    let appliedCount = 0;
    for (let i = 0; i < pastedLines.length && startIdx + i < updated.length; i++) {
      updated[startIdx + i].translated_text = pastedLines[i];
      updated[startIdx + i].is_translated = true;
      updated[startIdx + i].is_edited = true;
      appliedCount++;
    }

    const updatedProject = { ...project, entries: updated };
    setProject(updatedProject);
    api.saveProgress(updatedProject);
    setShowBulkPaste(false);
    setStatusMessage(`Wklejono pomyślnie ${appliedCount} przetłumaczonych linii`);
  };

  const handleFind = (query: string, matchCase: boolean, direction: 'forward' | 'backward') => {
    if (!project || !query) return;
    const current = selectedIndices.length > 0 ? selectedIndices[0] - 1 : 0;
    const len = project.entries.length;

    let foundIdx = -1;
    if (direction === 'forward') {
      for (let i = 1; i <= len; i++) {
        const checkIdx = (current + i) % len;
        const entry = project.entries[checkIdx];
        const matchOrig = matchCase
          ? entry.original_text.includes(query)
          : entry.original_text.toLowerCase().includes(query.toLowerCase());
        const matchTrans = matchCase
          ? entry.translated_text.includes(query)
          : entry.translated_text.toLowerCase().includes(query.toLowerCase());
        if (matchOrig || matchTrans) {
          foundIdx = checkIdx;
          break;
        }
      }
    } else {
      for (let i = 1; i <= len; i++) {
        const checkIdx = (current - i + len) % len;
        const entry = project.entries[checkIdx];
        const matchOrig = matchCase
          ? entry.original_text.includes(query)
          : entry.original_text.toLowerCase().includes(query.toLowerCase());
        const matchTrans = matchCase
          ? entry.translated_text.includes(query)
          : entry.translated_text.toLowerCase().includes(query.toLowerCase());
        if (matchOrig || matchTrans) {
          foundIdx = checkIdx;
          break;
        }
      }
    }

    if (foundIdx !== -1) {
      setSelectedIndices([project.entries[foundIdx].index]);
      setStatusMessage(`Znaleziono w wierszu #${project.entries[foundIdx].index}`);
    } else {
      setStatusMessage(`Nie znaleziono frazy: "${query}"`);
    }
  };

  const translateSingleChunk = async (chunk: SubtitleEntry[]): Promise<boolean> => {
    setActiveTranslatingIndices(chunk.map((e) => e.index));
    try {
      const res = await api.translateSubtitleChunk(
        chunk,
        settings.translation.source_language,
        settings.translation.target_language,
        settings.subtitles.prompt_profile,
        settings.subtitles.custom_prompt
      );

      if (res.success && res.translations.length === chunk.length) {
        applyChunkTranslations(chunk, res.translations);
        return true;
      } else {
        setShowManualInput({
          chunk,
          rawResponse: res.raw_response,
          errorMessage: res.error_message || 'Niezgodność liczby zwróconych linii',
        });
        return false;
      }
    } catch (err: unknown) {
      setShowManualInput({
        chunk,
        rawResponse: '',
        errorMessage: `Błąd połączenia / API: ${err}`,
      });
      return false;
    } finally {
      setActiveTranslatingIndices([]);
    }
  };

  const applyChunkTranslations = (chunk: SubtitleEntry[], translations: string[]) => {
    if (!project) return;
    const chunkIndices = chunk.map((e) => e.index);
    const transMap = new Map<number, string>();
    chunk.forEach((entry, i) => {
      transMap.set(entry.index, translations[i] || '');
    });

    const updated = project.entries.map((e) => {
      if (chunkIndices.includes(e.index)) {
        const text = transMap.get(e.index) || '';
        return {
          ...e,
          translated_text: text,
          is_translated: text.trim().length > 0,
        };
      }
      return e;
    });

    const updatedProject = { ...project, entries: updated };
    setProject(updatedProject);
    api.saveProgress(updatedProject);
  };

  const handleTranslateSelected = async () => {
    if (!project || selectedIndices.length === 0 || isTranslating) return;
    setIsTranslating(true);
    stopRequestedRef.current = false;

    const chunk = project.entries.filter((e) => selectedIndices.includes(e.index));
    setStatusMessage(`Tłumaczenie zaznaczonych ${chunk.length} linii...`);
    await translateSingleChunk(chunk);
    setIsTranslating(false);
  };

  const handleTranslateAll = async (autoSaveAfter: boolean = false) => {
    if (!project || isTranslating) return;
    setIsTranslating(true);
    stopRequestedRef.current = false;

    const chunkSize = settings.subtitles.default_chunk_size || 50;
    const untranslated = project.entries.filter((e) => !e.is_translated);

    setStatusMessage(`Rozpoczynanie tłumaczenia ${untranslated.length} pozostałych linii...`);

    for (let i = 0; i < untranslated.length; i += chunkSize) {
      if (stopRequestedRef.current) break;
      const chunk = untranslated.slice(i, i + chunkSize);
      setStatusMessage(`Tłumaczenie paczki ${i + 1} - ${Math.min(i + chunkSize, untranslated.length)} z ${untranslated.length}...`);

      const ok = await translateSingleChunk(chunk);
      if (!ok) break;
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

  const handleExport = async (options: {
    outputPath: string;
    useTranslated: boolean;
    mergeDual: boolean;
    secondaryOnTop: boolean;
    secondaryScale: number;
    secondaryAlpha: number;
    lineCharLimit: number;
  }) => {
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
    } catch (e: unknown) {
      setStatusMessage(`Błąd eksportu: ${e}`);
    }
  };

  const translatedCount = project
    ? project.entries.filter((e) => e.is_translated).length
    : 0;
  const totalCount = project ? project.entries.length : 0;
  const progressPct = totalCount > 0 ? (translatedCount / totalCount) * 100 : 0;

  return (
    <div className="flex flex-col h-full overflow-hidden p-3 gap-2.5">
      {/* Dialogs */}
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

      {/* Go to Line Dialog */}
      <GoToLineDialog
        isOpen={showGoToLine}
        onClose={() => setShowGoToLine(false)}
        maxLine={project ? project.entries.length : 1}
        onGoToLine={handleGoToLine}
      />

      {/* Shift Lines Dialog (editsub.py functionality) */}
      {project && (
        <ShiftLinesDialog
          isOpen={showShiftLines}
          onClose={() => setShowShiftLines(false)}
          entries={project.entries}
          selectedIndex={selectedIndices.length > 0 ? selectedIndices[0] - 1 : 0}
          onApplyShift={handleApplyShift}
        />
      )}

      {/* Video Extract Dialog (FFmpeg MKV/MP4 Subtitle Stream Extractor) */}
      <VideoExtractDialog
        isOpen={showVideoExtract}
        onClose={() => setShowVideoExtract(false)}
        initialVideoPath={extractVideoPath}
        onSubtitlesExtracted={async (extractedPath) => {
          await loadProjectDirect(extractedPath);
        }}
      />

      {/* Resume Progress Dialog */}
      {showResumePrompt && (
        <div className="modal-overlay">
          <div className="modal-card" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <h3>
                <HelpCircle size={18} color="var(--accent)" />
                Znaleziono zapisany postęp
              </h3>
            </div>
            <div className="modal-body text-xs">
              <p>
                Dla tego pliku istnieje zapisany stan w pliku <span className="font-mono text-[var(--accent)]">.progress.json</span>. Czy chcesz wznowić tłumaczenie od zapisanego momentu?
              </p>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                onClick={() => handleResumeProgress(false)}
                className="btn-secondary"
              >
                Rozpocznij od nowa
              </button>
              <button
                type="button"
                onClick={() => handleResumeProgress(true)}
                className="btn-primary"
              >
                Wznów postęp
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Project Status & Top Control Panel (Agent Monitor Style) */}
      <div className="settings-card">
        <div className="settings-card-header flex flex-wrap items-center justify-between gap-2.5" style={{ padding: '7px 12px' }}>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleOpenFile()}
              className="btn-primary"
            >
              <FolderOpen size={14} />
              <span>Otwórz Plik Napisów</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setExtractVideoPath(null);
                setShowVideoExtract(true);
              }}
              className="btn-secondary flex items-center gap-1.5"
              title="Wyodrębnij ścieżkę napisów z pliku MKV/MP4 za pomocą FFmpeg"
            >
              <Film size={14} color="var(--accent)" />
              <span>Wideo (FFmpeg)</span>
            </button>

            <span className="pill calm max-w-sm truncate" title={project ? project.source_file : undefined}>
              {project ? project.source_file.split('\\').pop() : 'Brak wczytanego pliku'}
            </span>
          </div>

          {/* Progress bar */}
          {project && (
            <div className="flex items-center gap-2.5 flex-1 max-w-md">
              <div className="flex-1 bg-[var(--control-bg)] rounded-full h-2.5 overflow-hidden border border-[var(--border)]">
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${progressPct}%`,
                    background: 'linear-gradient(90deg, var(--c-working) 0%, var(--accent) 100%)',
                  }}
                />
              </div>
              <span className="text-xs font-mono text-[var(--fg-dim)] shrink-0 tabular-nums">
                {translatedCount}/{totalCount} ({progressPct.toFixed(1)}%)
              </span>
            </div>
          )}

          {/* Quick Tools */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowGoToLine(true)}
              disabled={!project}
              className="icon-btn"
              title="Skocz do wiersza (Ctrl+G)"
            >
              <Hash size={14} />
            </button>
            <button
              type="button"
              onClick={() => setShowShiftLines(true)}
              disabled={!project}
              className="icon-btn"
              title="Korekta przesunięcia wierszy (Shift ±1)"
            >
              <ArrowUpDown size={14} />
            </button>
            <button
              type="button"
              onClick={() => setShowFindDialog(true)}
              disabled={!project}
              className="icon-btn"
              title="Szukaj w napisach (Ctrl+F)"
            >
              <Search size={14} />
            </button>
            <button
              type="button"
              onClick={() => setShowBulkPaste(true)}
              disabled={!project}
              className="icon-btn"
              title="Wklej masowo tłumaczenia (Ctrl+Shift+V)"
            >
              <ClipboardPaste size={14} />
            </button>
            <button
              type="button"
              onClick={() => setShowQueuePanel(!showQueuePanel)}
              className={`filter-chip ${showQueuePanel ? 'active' : ''}`}
            >
              <Layers size={13} />
              <span>Kolejka ({queue.length})</span>
            </button>
          </div>
        </div>

        {/* Action Controls & Settings Bar */}
        {project && (
          <div className="px-3 py-1.5 border-t border-[var(--border)] bg-[var(--bg)] flex flex-wrap items-center justify-between gap-2.5 rounded-b-lg">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTranslateSelected}
                disabled={isTranslating}
                className="btn-secondary"
                style={{ padding: '6px 12px', fontSize: '12px' }}
              >
                <Play size={13} color="var(--c-working)" />
                <span>Przetłumacz zaznaczone</span>
              </button>

              <button
                type="button"
                onClick={() => handleTranslateAll(false)}
                disabled={isTranslating}
                className="btn-primary"
                style={{ padding: '6px 14px', fontSize: '12px' }}
              >
                <Play size={13} fill="currentColor" />
                <span>Przetłumacz pozostałe</span>
              </button>

              {isTranslating && (
                <button
                  type="button"
                  onClick={handleStopTranslation}
                  className="btn-secondary"
                  style={{ color: 'var(--c-errored)', borderColor: 'var(--c-errored)' }}
                >
                  <Square size={13} fill="currentColor" />
                  <span>Zatrzymaj</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => project && api.saveProgress(project)}
                className="btn-secondary"
                style={{ padding: '6px 12px', fontSize: '12px' }}
              >
                <Save size={13} />
                <span>Zapisz postęp</span>
              </button>

              <button
                type="button"
                onClick={() => setShowExportDialog(true)}
                className="btn-secondary"
                style={{ padding: '6px 12px', fontSize: '12px', color: 'var(--c-new)' }}
              >
                <Download size={13} />
                <span>Eksportuj napisy</span>
              </button>
            </div>

            {/* Language Pair, Prompt Profile & Chunk Size Selectors */}
            <div className="flex items-center flex-wrap gap-2.5 text-xs">
              <div className="flex items-center gap-1.5 bg-[var(--control-bg)] px-2 py-1 rounded-lg border border-[var(--border)]">
                <Languages size={13} className="text-[var(--accent)] shrink-0" />
                <span className="text-[var(--fg-dim)] text-[11px] font-medium">Język:</span>
                <LanguageSelect
                  value={settings.translation.source_language}
                  onChange={(val) =>
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        source_language: val,
                      },
                    })
                  }
                  includeAuto
                  className="!py-0.5 !px-2 !pr-6 !text-[11.5px] !h-6"
                />
                <span className="text-[var(--fg-dim)] font-bold">&rarr;</span>
                <LanguageSelect
                  value={settings.translation.target_language}
                  onChange={(val) =>
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        target_language: val,
                      },
                    })
                  }
                  className="!py-0.5 !px-2 !pr-6 !text-[11.5px] !h-6"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[var(--fg-dim)]">Profil Promptu:</span>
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
                  className="sort-select"
                  style={{ padding: '4px 24px 4px 10px', fontSize: '11.5px' }}
                >
                  <option value="general">Standardowy (General)</option>
                  <option value="english_polish">Angielski &rarr; Polski</option>
                  <option value="chinese_cultivation">Chiński (Donghua / Kultywacja)</option>
                  <option value="custom">Niestandardowy</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[var(--fg-dim)]">Paczka:</span>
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
                  className="form-input text-center font-mono"
                  style={{ width: '56px', padding: '3px 6px', fontSize: '11.5px' }}
                />
                <span className="text-[var(--fg-dim)]">linii</span>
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
        <div className="flex-1 bg-[var(--bg)] border-2 border-dashed border-[var(--border)] rounded-xl flex flex-col items-center justify-center p-6 text-center gap-2.5">
          <div className="stat-icon-wrap" style={{ width: '44px', height: '44px' }}>
            <FileText size={22} color="var(--accent)" />
          </div>
          <h3 className="font-semibold text-[var(--fg-heading)] text-base">Nie wczytano żadnego pliku napisów</h3>
          <p className="text-xs text-[var(--fg-dim)] max-w-sm">
            Kliknij poniższy przycisk lub przeciągnij plik napisów (.srt, .ass, .ssa) albo plik wideo (.mkv, .mp4), aby rozpocząć edycję i tłumaczenie.
          </p>
          <button
            type="button"
            onClick={() => handleOpenFile()}
            className="btn-primary mt-2"
          >
            <FolderOpen size={16} />
            <span>Wybierz plik z dysku</span>
          </button>
        </div>
      )}

      {/* Bottom Status Line */}
      <div className="text-xs text-[var(--fg-dim)] px-1 flex items-center justify-between">
        <span className="flex items-center gap-2">
          <span className="dot-indicator dot-working" />
          <span>Status:</span>
          <strong className="text-[var(--fg-heading)] font-medium">{statusMessage}</strong>
        </span>
        {project && (
          <span className="text-[var(--fg-dim)] text-[11px]">
            Podwójny klik = edycja | Prawy przycisk myszy = menu przesunięcia (Shift Up/Down)
          </span>
        )}
      </div>
    </div>
  );
};
