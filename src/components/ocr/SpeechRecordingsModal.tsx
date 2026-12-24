import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Copy,
  FileAudio,
  History,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { open as openFileDialog } from '@tauri-apps/plugin-dialog';
import { formatDate, useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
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
  NativePluginInfo,
  SpeechRecordingEntry,
  SpeechTranscriptionJob,
} from '../../types';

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
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeAudioId, setActiveAudioId] = useState<string | null>(null);
  const [audioDataUrls, setAudioDataUrls] = useState<Record<string, string>>({});
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const [retranscribingId, setRetranscribingId] = useState<string | null>(null);
  const [jobs, setJobs] = useState<SpeechTranscriptionJob[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [selectedProviderOverride, setSelectedProviderOverride] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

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
    };
  }, [open, onShowToast, t]);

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
    const q = searchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (item) =>
        item.text.toLowerCase().includes(q) ||
        item.provider.toLowerCase().includes(q) ||
        item.language.toLowerCase().includes(q) ||
        (item.source_file || '').toLowerCase().includes(q)
    );
  }, [entries, searchQuery]);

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

  const handleTranscribeFilePath = async (filePath: string) => {
    const trimmed = filePath.trim();
    if (!trimmed) return;
    try {
      const job = await api.enqueueSpeechFileJob(
        trimmed,
        settings.speech?.language || 'auto',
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

  const handleDelete = async (id: string) => {
    try {
      await api.deleteSpeechRecording(id);
      setEntries((prev) => prev.filter((it) => it.id !== id));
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
          {/* Top toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('ocr.recordingsModal.searchPlaceholder')}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] text-[12px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)]"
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
              <button
                type="button"
                onClick={() => setShowClearConfirm(true)}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] hover:border-[var(--c-errored)] text-[11.5px] text-[var(--c-errored)] flex items-center gap-1 cursor-pointer"
              >
                <Trash2 size={12} />
                <span>{t('ocr.recordingsModal.clearAll')}</span>
              </button>
            )}
          </div>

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
            <div className="flex flex-col gap-2 max-h-[58vh] overflow-y-auto pr-1">
              {filteredEntries.map((entry) => {
                const isPlaying = activeAudioId === entry.id && Boolean(audioDataUrls[entry.id]);
                const isLoadingAudio = loadingAudioId === entry.id;
                const isRetranscribing = retranscribingId === entry.id;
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
                            className="px-2 py-1 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white flex items-center gap-1 cursor-pointer"
                          >
                            <span>{t('ocr.recordingsModal.insertEditor')}</span>
                          </button>
                        )}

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
