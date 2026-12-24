import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  FileAudio,
  History,
  Loader2,
  Pin,
  Play,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { open as openFileDialog } from '@tauri-apps/plugin-dialog';
import { formatDate, useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import { downloadTextFile } from '../../utils/download';
import {
  ConfirmModal,
  EmptyState,
  Modal,
  ProgressBar,
  SearchableSelect,
  useClipboard,
} from '../../shared-ui';
import { buildSpeechSelectGroups } from '../../utils/engineCategories';
import type {
  AppSettings,
  DictationNotice,
  NativePluginInfo,
  SpeechRecordingEntry,
  SpeechTranscriptionJob,
  SpeakerSegment,
} from '../../types';

function formatSegmentTime(ms: number): string {
  const clamped = Math.max(0, ms);
  const mins = Math.floor(clamped / 60_000);
  const secs = Math.floor((clamped % 60_000) / 1000);
  const tenths = Math.floor((clamped % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export interface SpeechRecordingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  nativePlugins: NativePluginInfo[];
  onUseTranscript?: (text: string) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info', details?: unknown) => void;
}

function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return mins > 0 ? `${mins}m ${secs}s` : `${(ms / 1000).toFixed(1)}s`;
}

export const SpeechRecordingsModal: React.FC<SpeechRecordingsModalProps> = ({
  open,
  onClose,
  settings,
  nativePlugins,
  onUseTranscript,
  onShowToast,
}) => {
  const { t, i18n } = useTranslation();
  const { copy, isCopied } = useClipboard();

  const [entries, setEntries] = useState<SpeechRecordingEntry[]>([]);
  const [ftsState, setFtsState] = useState<{ query: string; items: SpeechRecordingEntry[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeAudioId, setActiveAudioId] = useState<string | null>(null);
  const [audioDataUrls, setAudioDataUrls] = useState<Record<string, string>>({});
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const [retranscribingId, setRetranscribingId] = useState<string | null>(null);
  const [diarizingId, setDiarizingId] = useState<string | null>(null);
  const [diarizeResults, setDiarizeResults] = useState<Record<string, SpeakerSegment[]>>({});
  const [jobs, setJobs] = useState<SpeechTranscriptionJob[]>([]);
  const [notices, setNotices] = useState<DictationNotice[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [selectedProviderOverride, setSelectedProviderOverride] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const handleTranscribeFilePathRef = useRef<(filePath: string) => Promise<void>>(async () => {});

  const effectiveProvider =
    selectedProviderOverride ?? (settings.speech?.active_provider || 'GroqWhisper');

  const loadRecordings = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listSpeechRecordings();
      setEntries(list);
    } catch (err) {
      onShowToast?.(
        t('ocr.recordingsModal.loadFailed', { error: String(err) }),
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [onShowToast, t]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    api
      .listSpeechRecordings()
      .then((list) => {
        if (!cancelled) {
          setEntries(list);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          onShowToast?.(
            t('ocr.recordingsModal.loadFailed', { error: String(err) }),
            'error'
          );
        }
      });

    api
      .listSpeechJobs()
      .then((list) => {
        if (!cancelled) setJobs(list);
      })
      .catch(() => {});

    api
      .getDictationNotices()
      .then((list) => {
        if (!cancelled && Array.isArray(list)) setNotices(list);
      })
      .catch(() => {});

    let unlistenNotices: (() => void) | null = null;
    api
      .onDictationNoticesChanged((ev) => {
        if (!cancelled && Array.isArray(ev.notices)) {
          setNotices(ev.notices);
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenNotices = fn;
      })
      .catch(() => {});

    let unlisten: (() => void) | null = null;
    api
      .onSpeechTranscriptionJob((job) => {
        if (cancelled) return;
        setJobs((prev) => {
          const exists = prev.some((j) => j.job_id === job.job_id);
          return exists ? prev.map((j) => (j.job_id === job.job_id ? job : j)) : [job, ...prev];
        });
        if (job.status.state === 'finished') {
          if (job.recording_id) {
            setRetranscribingId((cur) => (cur === job.recording_id ? null : cur));
          }
          void api
            .listSpeechRecordings()
            .then((list) => {
              if (!cancelled) setEntries(list);
            })
            .catch(() => {});
          onShowToast?.(t('ocr.recordingsModal.retranscribeSuccess'), 'success');
        } else if (job.status.state === 'failed') {
          if (job.recording_id) {
            setRetranscribingId((cur) => (cur === job.recording_id ? null : cur));
          }
          onShowToast?.(
            t('ocr.recordingsModal.retranscribeFailed', { error: job.status.error }),
            'error'
          );
        } else if (job.status.state === 'cancelled' && job.recording_id) {
          setRetranscribingId((cur) => (cur === job.recording_id ? null : cur));
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
      if (unlistenNotices) unlistenNotices();
    };
  }, [open, onShowToast, t]);

  // Native Tauri v2 drag-and-drop (WebView2 intercepts HTML5 File.path when dragDropEnabled is default)
  useEffect(() => {
    if (!open || typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;
    const state = { cancelled: false, unlisten: null as (() => void) | null };
    const AUDIO_EXT_RE = /\.(wav|mp3|m4a|flac|ogg|opus|webm|aac)$/i;

    void import('@tauri-apps/api/webviewWindow')
      .then(({ getCurrentWebviewWindow }) =>
        getCurrentWebviewWindow().onDragDropEvent((event) => {
          if (state.cancelled) return;
          const payload = event.payload;
          if (payload.type === 'enter' || payload.type === 'over') {
            setIsDragOver(true);
          } else if (payload.type === 'leave') {
            setIsDragOver(false);
          } else if (payload.type === 'drop') {
            setIsDragOver(false);
            const audioPaths = payload.paths.filter((p) => AUDIO_EXT_RE.test(p));
            for (const path of audioPaths) {
              void handleTranscribeFilePathRef.current(path);
            }
          }
        })
      )
      .then((fn) => {
        if (state.cancelled) fn();
        else state.unlisten = fn;
      })
      .catch(() => {});

    return () => {
      state.cancelled = true;
      if (state.unlisten) state.unlisten();
    };
  }, [open]);

  // Debounced SQLite FTS5 backend search
  useEffect(() => {
    if (!open) return;
    const q = searchQuery.trim();
    if (!q) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api
        .searchSpeechRecordings(q)
        .then((items) => {
          if (!cancelled && Array.isArray(items)) {
            setFtsState({ query: q, items });
          }
        })
        .catch(() => {});
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, searchQuery]);

  const speechSelectGroups = useMemo(() => {
    const nativeSpeech = nativePlugins.filter((p) => p.has_speech);
    return buildSpeechSelectGroups({
      nativePlugins: nativeSpeech,
      disabledPlugins: settings.disabled_plugins,
      groqApiKey: settings.speech?.groq_api_key,
      openaiApiKey: settings.speech?.openai_api_key,
      hideUnready: false,
      locale: i18n.language,
    });
  }, [
    nativePlugins,
    settings.disabled_plugins,
    settings.speech?.groq_api_key,
    settings.speech?.openai_api_key,
    i18n.language,
  ]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return entries;
    if (ftsState && ftsState.query === q) {
      return ftsState.items;
    }
    const lower = q.toLowerCase();
    return entries.filter(
      (item) =>
        item.text.toLowerCase().includes(lower) ||
        item.provider.toLowerCase().includes(lower) ||
        item.language.toLowerCase().includes(lower) ||
        (item.source_file || '').toLowerCase().includes(lower)
    );
  }, [entries, searchQuery, ftsState]);

  const handleTogglePlay = async (entry: SpeechRecordingEntry) => {
    if (activeAudioId === entry.id) {
      setActiveAudioId(null);
      return;
    }
    if (audioDataUrls[entry.id]) {
      setActiveAudioId(entry.id);
      return;
    }
    setLoadingAudioId(entry.id);
    try {
      const url = await api.getSpeechRecordingAudio(entry.id);
      setAudioDataUrls((prev) => ({ ...prev, [entry.id]: url }));
      setActiveAudioId(entry.id);
    } catch (err) {
      onShowToast?.(
        t('ocr.recordingsModal.audioLoadFailed', { error: String(err) }),
        'error'
      );
    } finally {
      setLoadingAudioId(null);
    }
  };

  const handleRetranscribe = async (entry: SpeechRecordingEntry) => {
    setRetranscribingId(entry.id);
    try {
      const job = await api.enqueueSpeechRetranscribeJob(
        entry.id,
        settings.speech?.language || entry.language || 'auto',
        effectiveProvider || undefined
      );
      setJobs((prev) => [job, ...prev.filter((j) => j.job_id !== job.job_id)]);
    } catch {
      // Fallback for non-Tauri browser preview environments
      try {
        const updated = await api.retranscribeSpeechRecording(entry.id, {
          providerOverride: effectiveProvider || undefined,
          langOverride: settings.speech?.language || entry.language || 'auto',
        });
        setEntries((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
        onShowToast?.(t('ocr.recordingsModal.retranscribeSuccess'), 'success');
      } catch (err) {
        onShowToast?.(
          t('ocr.recordingsModal.retranscribeFailed', { error: String(err) }),
          'error'
        );
      } finally {
        setRetranscribingId(null);
      }
    }
  };

  const handleDiarize = async (entry: SpeechRecordingEntry) => {
    if (diarizeResults[entry.id]) {
      setDiarizeResults((prev) => {
        const next = { ...prev };
        delete next[entry.id];
        return next;
      });
      return;
    }
    setDiarizingId(entry.id);
    try {
      const segments = await api.diarizeSpeechRecording(entry.id);
      setDiarizeResults((prev) => ({ ...prev, [entry.id]: segments }));
      onShowToast?.(
        segments.length > 0
          ? t('ocr.recordingsModal.diarizeSuccess', { count: segments.length })
          : t('ocr.recordingsModal.diarizeEmpty'),
        segments.length > 0 ? 'success' : 'info'
      );
    } catch (err) {
      onShowToast?.(
        t('ocr.recordingsModal.diarizeFailed', { error: String(err) }),
        'error'
      );
    } finally {
      setDiarizingId(null);
    }
  };

  const formatDiarizeTranscript = (segments: SpeakerSegment[]) =>
    segments
      .map(
        (seg) =>
          `[${t('ocr.recordingsModal.diarizeSpeakerLabel', { id: seg.speaker_id })}] ${formatSegmentTime(seg.t0_ms)} – ${formatSegmentTime(seg.t1_ms)}`
      )
      .join('\n');

  const speechLanguage = settings.speech?.language || 'auto';

  const handleTranscribeFilePath = useCallback(
    async (filePath: string) => {
      const trimmed = filePath.trim();
      if (!trimmed) return;
      try {
        const job = await api.enqueueSpeechFileJob(
          trimmed,
          speechLanguage,
          effectiveProvider || undefined
        );
        setJobs((prev) => [job, ...prev.filter((j) => j.job_id !== job.job_id)]);
        onShowToast?.(t('ocr.recordingsModal.jobQueuedToast'), 'info');
      } catch (err) {
        onShowToast?.(
          t('ocr.recordingsModal.retranscribeFailed', { error: String(err) }),
          'error'
        );
      }
    },
    [speechLanguage, effectiveProvider, onShowToast, t]
  );

  useEffect(() => {
    handleTranscribeFilePathRef.current = handleTranscribeFilePath;
  }, [handleTranscribeFilePath]);

  const handleExport = async (format: 'txt' | 'srt') => {
    try {
      const content = await api.exportSpeechRecordings(format);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const mime = format === 'srt' ? 'application/x-subrip;charset=utf-8' : 'text/plain;charset=utf-8';
      downloadTextFile(content, `visiglot-recordings-${stamp}.${format}`, mime);
      onShowToast?.(
        t('ocr.recordingsModal.exportSuccessToast', { format: format.toUpperCase() }),
        'success'
      );
    } catch (err) {
      onShowToast?.(
        t('ocr.recordingsModal.exportFailed', { error: String(err) }),
        'error'
      );
    }
  };

  const handlePickAudioFile = async () => {
    try {
      const selected = await openFileDialog({
        multiple: false,
        filters: [
          {
            name: 'Audio',
            extensions: ['wav', 'mp3', 'm4a', 'flac', 'ogg', 'opus', 'webm', 'aac'],
          },
        ],
      });
      if (typeof selected === 'string') {
        await handleTranscribeFilePath(selected);
      }
    } catch (err) {
      onShowToast?.(
        t('ocr.recordingsModal.retranscribeFailed', { error: String(err) }),
        'error'
      );
    }
  };

  const handleCancelJob = async (jobId: string) => {
    try {
      await api.cancelSpeechJob(jobId);
    } catch {
      // ignore
    }
  };

  const activeJobs = useMemo(
    () => jobs.filter((j) => j.status.state === 'queued' || j.status.state === 'running'),
    [jobs]
  );

  const handlePaste = async (entry: SpeechRecordingEntry) => {
    try {
      await api.pasteTextToActiveWindow(entry.text);
      onShowToast?.(t('ocr.recordingsModal.pastedToast'), 'success');
    } catch (err) {
      onShowToast?.(
        t('ocr.recordingsModal.pasteFailed', { error: String(err) }),
        'error'
      );
    }
  };

  const handleToggleSaved = async (entry: SpeechRecordingEntry) => {
    try {
      const nextSaved = await api.toggleSpeechRecordingSaved(entry.id);
      const sortEntries = (list: SpeechRecordingEntry[]) =>
        [...list].sort(
          (a, b) => Number(Boolean(b.saved)) - Number(Boolean(a.saved)) || b.timestamp_ms - a.timestamp_ms
        );
      setEntries((prev) =>
        sortEntries(prev.map((it) => (it.id === entry.id ? { ...it, saved: nextSaved } : it)))
      );
      setFtsState((prev) =>
        prev
          ? {
              ...prev,
              items: sortEntries(
                prev.items.map((it) => (it.id === entry.id ? { ...it, saved: nextSaved } : it))
              ),
            }
          : null
      );
    } catch (err) {
      onShowToast?.(String(err), 'error');
    }
  };

  const handleDismissNotice = async (notice: DictationNotice) => {
    try {
      await api.dismissDictationNotice(notice.source, notice.code);
      setNotices((prev) =>
        prev.filter((n) => !(n.source === notice.source && n.code === notice.code))
      );
    } catch {
      // ignore
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteSpeechRecording(id);
      setEntries((prev) => prev.filter((it) => it.id !== id));
      setFtsState((prev) =>
        prev ? { ...prev, items: prev.items.filter((it) => it.id !== id) } : null
      );
      if (activeAudioId === id) setActiveAudioId(null);
    } catch (err) {
      onShowToast?.(
        t('ocr.recordingsModal.deleteFailed', { error: String(err) }),
        'error'
      );
    }
  };

  const handleClearAll = async () => {
    setShowClearConfirm(false);
    try {
      await api.clearSpeechRecordings();
      setEntries([]);
      setFtsState(null);
      setAudioDataUrls({});
      setActiveAudioId(null);
      onShowToast?.(t('ocr.recordingsModal.clearedToast'), 'info');
    } catch (err) {
      onShowToast?.(
        t('ocr.recordingsModal.deleteFailed', { error: String(err) }),
        'error'
      );
    }
  };

  return (
    <>
      <Modal
        isOpen={open}
        onClose={onClose}
        title={t('ocr.recordingsModal.title')}
        subtitle={t('ocr.recordingsModal.subtitle')}
        icon={<History size={16} className="text-[var(--accent)]" />}
        maxWidth="48rem"
      >
        <div
          data-testid="speech-recordings-modal"
          className={`flex flex-col gap-3 rounded-lg transition-colors ${
            isDragOver ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--panel)]' : ''
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDragOver) setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            const first = e.dataTransfer.files?.[0] as (File & { path?: string }) | undefined;
            if (first?.path) {
              void handleTranscribeFilePath(first.path);
            }
          }}
        >
          {isDragOver && (
            <div className="px-3 py-1.5 rounded-lg border border-dashed border-[var(--accent)] bg-[var(--accent)]/10 text-[11px] text-[var(--fg-heading)] text-center">
              {t('ocr.recordingsModal.dropAudioHint')}
            </div>
          )}

          {/* Top toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                size={13}
                className="absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('ocr.recordingsModal.searchPlaceholder')}
                className="w-full ps-8 pe-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] text-[12px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-[var(--fg-dim)] whitespace-nowrap">
                {t('ocr.recordingsModal.retranscribeWith')}
              </span>
              <div className="min-w-[180px]">
                <SearchableSelect
                  value={effectiveProvider}
                  onChange={setSelectedProviderOverride}
                  groups={speechSelectGroups}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handlePickAudioFile()}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[11.5px] text-[var(--fg)] flex items-center gap-1 cursor-pointer"
              title={t('ocr.recordingsModal.transcribeFileTooltip')}
            >
              <Upload size={12} className="text-[var(--accent)]" />
              <span>{t('ocr.recordingsModal.transcribeFileBtn')}</span>
            </button>

            <button
              type="button"
              onClick={() => void loadRecordings()}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[11.5px] text-[var(--fg)] flex items-center gap-1 cursor-pointer"
              title={t('common.refresh')}
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              <span>{t('common.refresh')}</span>
            </button>

            {entries.length > 0 && (
              <>
                <button
                  type="button"
                  data-testid="speech-recordings-export-txt"
                  onClick={() => void handleExport('txt')}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[11.5px] text-[var(--fg)] flex items-center gap-1 cursor-pointer"
                  title={t('ocr.recordingsModal.exportTooltip', { format: 'TXT' })}
                >
                  <Download size={12} />
                  <span>{t('ocr.recordingsModal.exportTxtBtn')}</span>
                </button>
                <button
                  type="button"
                  data-testid="speech-recordings-export-srt"
                  onClick={() => void handleExport('srt')}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[11.5px] text-[var(--fg)] flex items-center gap-1 cursor-pointer"
                  title={t('ocr.recordingsModal.exportTooltip', { format: 'SRT' })}
                >
                  <Download size={12} />
                  <span>{t('ocr.recordingsModal.exportSrtBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowClearConfirm(true)}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] hover:border-[var(--c-errored)] text-[11.5px] text-[var(--c-errored)] flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={12} />
                  <span>{t('ocr.recordingsModal.clearAll')}</span>
                </button>
              </>
            )}
          </div>

          {notices.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {notices.map((n) => (
                <div
                  key={`${n.source}-${n.code}`}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-[11.5px]"
                  style={{
                    borderColor:
                      n.level === 'warning' ? 'var(--c-processing)' : 'var(--c-errored)',
                    backgroundColor:
                      n.level === 'warning'
                        ? 'color-mix(in srgb, var(--c-processing) 12%, transparent)'
                        : 'color-mix(in srgb, var(--c-errored) 12%, transparent)',
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle
                      size={13}
                      style={{
                        color: n.level === 'warning' ? 'var(--c-processing)' : 'var(--c-errored)',
                      }}
                      className="shrink-0"
                    />
                    <span className="font-medium text-[var(--fg-heading)] shrink-0">
                      {n.code}
                    </span>
                    {n.detail && (
                      <span className="text-[var(--fg-dim)] truncate">{n.detail}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDismissNotice(n)}
                    className="p-0.5 rounded hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer shrink-0"
                    title={t('common.cancel')}
                    aria-label={t('common.cancel')}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {activeJobs.length > 0 && (
            <div className="flex flex-col gap-1.5 p-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]">
              {activeJobs.map((job) => {
                const percent = job.status.state === 'running' ? job.status.percent : 0;
                return (
                  <div key={job.job_id} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-medium text-[var(--fg-heading)]">
                        {job.label} ·{' '}
                        {job.status.state === 'queued'
                          ? t('ocr.recordingsModal.jobQueued')
                          : `${percent}%`}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCancelJob(job.job_id)}
                        className="p-0.5 rounded hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--c-errored)] cursor-pointer"
                        title={t('common.cancel')}
                        aria-label={t('common.cancel')}
                      >
                        <X size={12} />
                      </button>
                    </div>
                    <ProgressBar percent={percent} variant="bar" />
                  </div>
                );
              })}
            </div>
          )}

          {/* List */}
          {loading && entries.length === 0 ? (
            <div className="py-12 flex items-center justify-center gap-2 text-[12px] text-[var(--fg-dim)]">
              <Loader2 size={16} className="animate-spin text-[var(--accent)]" />
              <span>{t('ocr.recordingsModal.loading')}</span>
            </div>
          ) : filteredEntries.length === 0 ? (
            <EmptyState
              icon={<FileAudio size={28} className="text-[var(--fg-dim)] opacity-60" />}
              title={t('ocr.recordingsModal.emptyTitle')}
              description={t('ocr.recordingsModal.emptyDesc')}
            />
          ) : (
            <div className="flex flex-col gap-2 max-h-[58vh] overflow-y-auto pe-1">
              {filteredEntries.map((entry) => {
                const isPlaying = activeAudioId === entry.id && Boolean(audioDataUrls[entry.id]);
                const isLoadingAudio = loadingAudioId === entry.id;
                const isRetranscribing = retranscribingId === entry.id;
                const isDiarizing = diarizingId === entry.id;
                const entryDiarize = diarizeResults[entry.id];
                return (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3 flex flex-col gap-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--fg-dim)]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[var(--fg-heading)]">
                          {formatDate(
                            entry.timestamp_ms,
                            {
                              year: 'numeric',
                              month: '2-digit',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            },
                            i18n.language
                          )}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                          {entry.provider}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                          {entry.language || 'auto'} · {formatDurationMs(entry.duration_ms)}
                        </span>
                        {entry.source_file && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--accent)]">
                            {entry.source_file}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {entry.wav_filename && (
                          <button
                            type="button"
                            onClick={() => void handleTogglePlay(entry)}
                            disabled={isLoadingAudio}
                            className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] flex items-center gap-1 cursor-pointer"
                            title={t('ocr.recordingsModal.playAudio')}
                          >
                            {isLoadingAudio ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : isPlaying ? (
                              <Square size={11} className="text-[var(--accent)]" />
                            ) : (
                              <Play size={11} className="text-[var(--accent)]" />
                            )}
                            <span>
                              {isPlaying
                                ? t('ocr.recordingsModal.hidePlayer')
                                : t('ocr.recordingsModal.playAudio')}
                            </span>
                          </button>
                        )}

                        {entry.wav_filename && (
                          <button
                            type="button"
                            onClick={() => void handleRetranscribe(entry)}
                            disabled={isRetranscribing}
                            className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            title={t('ocr.recordingsModal.retranscribeTooltip')}
                          >
                            <RefreshCw
                              size={11}
                              className={isRetranscribing ? 'animate-spin text-[var(--accent)]' : ''}
                            />
                            <span>{t('ocr.recordingsModal.retranscribe')}</span>
                          </button>
                        )}

                        {(entry.wav_filename || entry.source_file) && (
                          <button
                            type="button"
                            data-testid="speech-recording-diarize-btn"
                            onClick={() => void handleDiarize(entry)}
                            disabled={isDiarizing}
                            className={`px-2 py-1 rounded border bg-[var(--bg)] hover:bg-[var(--panel-hover)] flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                              entryDiarize
                                ? 'border-[var(--accent)] text-[var(--accent)]'
                                : 'border-[var(--border)] text-[var(--fg)]'
                            }`}
                            title={t('ocr.recordingsModal.diarizeTooltip')}
                          >
                            {isDiarizing ? (
                              <Loader2 size={11} className="animate-spin text-[var(--accent)]" />
                            ) : (
                              <Users size={11} className="text-[var(--accent)]" />
                            )}
                            <span>
                              {isDiarizing
                                ? t('ocr.recordingsModal.diarizeRunning')
                                : t('ocr.recordingsModal.diarizeBtn')}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void copy(entry.text, entry.id)}
                          className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] flex items-center gap-1 cursor-pointer"
                          title={t('ocr.recordingsModal.copyBtn')}
                        >
                          {isCopied(entry.id) ? (
                            <Check size={11} className="text-[var(--c-working)]" />
                          ) : (
                            <Copy size={11} />
                          )}
                          <span>
                            {isCopied(entry.id)
                              ? t('ocr.recordingsModal.copiedBtn')
                              : t('ocr.recordingsModal.copyBtn')}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handlePaste(entry)}
                          className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] flex items-center gap-1 cursor-pointer"
                          title={t('ocr.recordingsModal.pasteTooltip')}
                        >
                          <ClipboardPaste size={11} />
                          <span>{t('ocr.recordingsModal.paste')}</span>
                        </button>

                        {onUseTranscript && (
                          <button
                            type="button"
                            onClick={() => {
                              onUseTranscript(entry.text);
                              onClose();
                            }}
                            className="btn-primary !px-2 !py-1 text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <span>{t('ocr.recordingsModal.insertEditor')}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleToggleSaved(entry)}
                          className={`p-1.5 rounded border bg-[var(--bg)] hover:bg-[var(--panel-hover)] cursor-pointer ${
                            entry.saved
                              ? 'border-[var(--accent)] text-[var(--accent)]'
                              : 'border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                          }`}
                          title={
                            entry.saved
                              ? t('ocr.recordingsModal.unpinTooltip')
                              : t('ocr.recordingsModal.pinTooltip')
                          }
                          aria-label={
                            entry.saved
                              ? t('ocr.recordingsModal.unpinTooltip')
                              : t('ocr.recordingsModal.pinTooltip')
                          }
                        >
                          <Pin size={11} />
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleDelete(entry.id)}
                          className="p-1.5 rounded border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--c-errored)] text-[var(--fg-dim)] hover:text-[var(--c-errored)] cursor-pointer"
                          title={t('common.delete')}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>

                    <div className="text-[12.5px] leading-relaxed text-[var(--fg)] whitespace-pre-wrap break-words bg-[var(--bg)]/60 rounded p-2 border border-[var(--border)]/60">
                      {entry.text}
                    </div>

                    {isPlaying && audioDataUrls[entry.id] && (
                      <audio
                        controls
                        autoPlay
                        src={audioDataUrls[entry.id]}
                        className="w-full h-8"
                      />
                    )}

                    {entryDiarize && (
                      <div
                        data-testid="speech-recording-diarize-results"
                        className="rounded border border-[var(--border)] bg-[var(--control-bg)] p-2 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--fg-dim)]">
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--fg-heading)]">
                            <Users size={11} className="text-[var(--accent)]" />
                            {t('ocr.recordingsModal.diarizeBtn')}
                          </span>
                          {entryDiarize.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                void copy(formatDiarizeTranscript(entryDiarize), `diar-${entry.id}`)
                              }
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] cursor-pointer"
                            >
                              {isCopied(`diar-${entry.id}`) ? (
                                <Check size={10} className="text-[var(--c-working)]" />
                              ) : (
                                <Copy size={10} />
                              )}
                              <span>{t('ocr.recordingsModal.diarizeCopyBtn')}</span>
                            </button>
                          )}
                        </div>
                        {entryDiarize.length === 0 ? (
                          <div className="text-[11px] text-[var(--fg-dim)]">
                            {t('ocr.recordingsModal.diarizeEmpty')}
                          </div>
                        ) : (
                          <div className="flex flex-col gap-1">
                            {entryDiarize.map((seg, idx) => (
                              <div
                                key={`${seg.speaker_id}-${seg.t0_ms}-${idx}`}
                                className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums"
                              >
                                <span
                                  className={`px-1.5 py-0.5 rounded font-medium border border-[var(--border)] ${
                                    seg.speaker_id % 2 === 1
                                      ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                                      : 'bg-[var(--c-working)]/15 text-[var(--c-working)]'
                                  }`}
                                >
                                  {t('ocr.recordingsModal.diarizeSpeakerLabel', {
                                    id: seg.speaker_id,
                                  })}
                                </span>
                                <span className="text-[var(--fg)] font-mono">
                                  {formatSegmentTime(seg.t0_ms)} – {formatSegmentTime(seg.t1_ms)}
                                </span>
                                {typeof seg.confidence === 'number' && Number.isFinite(seg.confidence) && (
                                  <span className="text-[var(--fg-dim)]">
                                    {Math.round(seg.confidence * 100)}%
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmModal
        isOpen={showClearConfirm}
        onClose={() => setShowClearConfirm(false)}
        onConfirm={() => void handleClearAll()}
        title={t('ocr.recordingsModal.clearConfirmTitle')}
        description={t('ocr.recordingsModal.clearConfirmMessage')}
        confirmLabel={t('ocr.recordingsModal.clearAll')}
        variant="danger"
      />
    </>
  );
};
