import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  Clock,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../api/tauri';
import { useTranslation } from '../../i18n';
import type {
  AudiobookChapter,
  AudiobookProject,
  AudiobookProjectSummary,
  VoiceProfile,
} from '../../types';
import { formatAudiobookChapterTitle, formatAudiobookDuration, isSegmentReady } from '../../services/audiobookHelpers';

export interface AudiobookChaptersSidebarProps {
  mode: 'chapters' | 'library';
  project: AudiobookProject | null;
  library: AudiobookProjectSummary[];
  activeChapterId: string | null;
  voiceProfiles: VoiceProfile[];
  onSelectProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onSelectChapter: (chapterId: string) => void;
  onAddChapter: () => void;
  onToggleChapterIncluded: (chapterId: string, included: boolean) => void;
  onRenameChapter: (chapterId: string, title: string) => void;
  onMoveChapter: (chapterId: string, direction: -1 | 1) => void;
  onDeleteChapter: (chapterId: string) => void;
  onUpdateChapterVoice: (chapterId: string, voiceProfileId: string | null) => void;
  onUpdateChapterPause: (chapterId: string, pauseMs: number) => void;
}

export const AudiobookChaptersSidebar: React.FC<AudiobookChaptersSidebarProps> = ({
  mode,
  project,
  library,
  activeChapterId,
  voiceProfiles,
  onSelectProject,
  onDeleteProject,
  onSelectChapter,
  onAddChapter,
  onToggleChapterIncluded,
  onRenameChapter,
  onMoveChapter,
  onDeleteChapter,
  onUpdateChapterVoice,
  onUpdateChapterPause,
}) => {
  const { t } = useTranslation();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [coverUrls, setCoverUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    const missing = library.filter(
      (item) => item.coverPath && !(item.coverPath in coverUrls)
    );
    if (missing.length === 0) return;
    let active = true;
    for (const item of missing) {
      const path = item.coverPath!;
      void api
        .readAudiobookCoverDataUrl(path)
        .then((url) => {
          if (active) setCoverUrls((prev) => ({ ...prev, [path]: url }));
        })
        .catch(() => {
          if (active) setCoverUrls((prev) => ({ ...prev, [path]: '' }));
        });
    }
    return () => {
      active = false;
    };
  }, [coverUrls, library]);

  const commitRename = (chapterId: string) => {
    const trimmed = draftTitle.trim();
    if (trimmed) {
      onRenameChapter(chapterId, trimmed);
    }
    setEditingId(null);
    setDraftTitle('');
  };

  if (mode === 'library') {
    return (
      <aside className="w-[270px] shrink-0 border-e border-[var(--border)] bg-[var(--panel)] flex flex-col min-h-0">
        <div className="px-3 py-2 border-b border-[var(--border)] flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-dim)]">
            {t('audiobooks.libraryCount', {
              count: library.length,
              defaultValue: 'Library ({{count}})',
            })}
          </span>
        </div>
        <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1.5">
          {library.length === 0 ? (
            <div className="text-[11px] text-[var(--fg-dim)] text-center py-6 px-2">
              {t('audiobooks.libraryEmpty', {
                defaultValue: 'No saved audiobooks yet. Import a book or paste text to start.',
              })}
            </div>
          ) : (
            library.map((item) => {
              const isActive = project?.id === item.id;
              const pct =
                item.segmentCount > 0
                  ? Math.round((item.completedSegments / item.segmentCount) * 100)
                  : 0;
              return (
                <div
                  key={item.id}
                  onClick={() => onSelectProject(item.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') onSelectProject(item.id);
                  }}
                  className={`group rounded-lg border p-2.5 flex flex-col gap-1.5 transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                      : 'border-[var(--border)] bg-[var(--card-bg,var(--control-bg))] hover:border-[var(--border-strong)] hover:bg-[var(--panel-hover)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    {item.coverPath && coverUrls[item.coverPath] ? (
                      <img
                        src={coverUrls[item.coverPath]}
                        alt={item.title}
                        className="w-10 h-10 rounded-md object-cover border border-[var(--border)] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-md bg-[var(--control-bg)] border border-[var(--border)] flex items-center justify-center shrink-0">
                        <BookOpen size={15} className="text-[var(--fg-dim)] opacity-70" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-semibold text-[var(--fg-heading)] truncate">
                        {item.title}
                      </div>
                      {item.author && (
                        <div className="text-[10.5px] text-[var(--fg-dim)] truncate">
                          {item.author}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteProject(item.id);
                      }}
                      title={t('audiobooks.deleteProject', { defaultValue: 'Delete project' })}
                      className="p-1 rounded text-[var(--fg-dim)] hover:text-[var(--c-errored)] opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[var(--fg-dim)]">
                    <span className="uppercase px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                      {item.sourceFormat}
                    </span>
                    <span className="tabular-nums">
                      {item.completedSegments}/{item.segmentCount} ({pct}%)
                    </span>
                    <span className="tabular-nums">
                      {formatAudiobookDuration(item.totalDurationSeconds)}
                    </span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-[var(--border)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    );
  }

  const chapters: AudiobookChapter[] = project?.chapters ?? [];
  const activeChapter = chapters.find((ch) => ch.id === activeChapterId) ?? null;

  return (
    <aside className="w-[270px] shrink-0 border-e border-[var(--border)] bg-[var(--panel)] flex flex-col min-h-0">
      <div className="px-3 py-2 border-b border-[var(--border)] flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-dim)]">
          {t('audiobooks.chaptersCount', {
            count: chapters.length,
            defaultValue: 'Chapters ({{count}})',
          })}
        </span>
        <button
          type="button"
          onClick={onAddChapter}
          disabled={!project}
          className="h-6 px-2 rounded bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] text-[10.5px] flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <Plus size={11} />
          <span>{t('audiobooks.addChapter', { defaultValue: 'Add' })}</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1.5">
        {chapters.map((ch, idx) => {
          const isSelected = ch.id === activeChapterId;
          const readyCount = ch.segments.filter(isSegmentReady).length;
          const durSec = ch.segments.reduce(
            (sum, s) => sum + (isSegmentReady(s) ? (s.audioDuration || 0) : 0),
            0
          );
          const isEditing = editingId === ch.id;

          return (
            <div
              key={ch.id}
              onClick={() => onSelectChapter(ch.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (!isEditing && (e.key === 'Enter' || e.key === ' ')) onSelectChapter(ch.id);
              }}
              className={`group rounded-lg border p-2 flex flex-col gap-1.5 transition-colors cursor-pointer ${
                isSelected
                  ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                  : 'border-[var(--border)] bg-[var(--card-bg,var(--control-bg))] hover:border-[var(--border-strong)] hover:bg-[var(--panel-hover)]'
              } ${!ch.included ? 'opacity-55' : ''}`}
            >
              <div className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={ch.included}
                  onChange={(e) => onToggleChapterIncluded(ch.id, e.target.checked)}
                  onClick={(e) => e.stopPropagation()}
                  aria-label={t('audiobooks.includeChapter', { defaultValue: 'Include chapter in export' })}
                  className="accent-[var(--accent)] shrink-0 cursor-pointer"
                />
                {isEditing ? (
                  <div
                    className="flex items-center gap-1 flex-1 min-w-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(ch.id);
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      autoFocus
                      className="flex-1 min-w-0 px-1.5 py-0.5 rounded border border-[var(--accent)] bg-[var(--bg)] text-[var(--fg)] text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => commitRename(ch.id)}
                      className="p-0.5 text-[var(--c-working)] cursor-pointer"
                    >
                      <Check size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="p-0.5 text-[var(--fg-dim)] cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : (
                  <span className="flex-1 min-w-0 truncate text-[12px] font-medium text-[var(--fg-heading)] flex items-center gap-1">
                    <BookOpen size={11} className="shrink-0 text-[var(--fg-dim)]" />
                    <span className="truncate">
                      {formatAudiobookChapterTitle(
                        ch.title,
                        t('audiobooks.chapterDefaultName', { defaultValue: 'Chapter' })
                      )}
                    </span>
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between text-[10px] text-[var(--fg-dim)]">
                <span className="tabular-nums">
                  {readyCount}/{ch.segments.length}
                  {durSec > 0 ? ` · ${formatAudiobookDuration(durSec)}` : ''}
                </span>
                <div
                  className={`flex items-center gap-0.5 transition-opacity ${
                    isSelected
                      ? 'opacity-100'
                      : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                  }`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onMoveChapter(ch.id, -1)}
                    className="p-0.5 rounded hover:bg-[var(--panel-hover)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    title={t('audiobooks.moveUp', { defaultValue: 'Move up' })}
                  >
                    <ArrowUp size={11} />
                  </button>
                  <button
                    type="button"
                    disabled={idx === chapters.length - 1}
                    onClick={() => onMoveChapter(ch.id, 1)}
                    className="p-0.5 rounded hover:bg-[var(--panel-hover)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    title={t('audiobooks.moveDown', { defaultValue: 'Move down' })}
                  >
                    <ArrowDown size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(ch.id);
                      setDraftTitle(ch.title);
                    }}
                    className="p-0.5 rounded hover:bg-[var(--panel-hover)] cursor-pointer"
                    title={t('audiobooks.renameChapter', { defaultValue: 'Rename chapter' })}
                  >
                    <Pencil size={11} />
                  </button>
                  <button
                    type="button"
                    disabled={chapters.length <= 1}
                    onClick={() => onDeleteChapter(ch.id)}
                    className="p-0.5 rounded hover:bg-[var(--panel-hover)] hover:text-[var(--c-errored)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    title={t('audiobooks.deleteChapter', { defaultValue: 'Delete chapter' })}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>

              {ch.segments.length > 0 && (() => {
                const chPct = Math.round((readyCount / ch.segments.length) * 100);
                const chDone = readyCount >= ch.segments.length;
                return (
                  <div className="h-1 w-full rounded-full bg-[var(--border)]/70 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${
                        chDone ? 'bg-[var(--c-working)]' : 'bg-[var(--accent)]'
                      }`}
                      style={{
                        width: `${chPct}%`,
                        minWidth: readyCount > 0 ? '3px' : undefined,
                      }}
                    />
                  </div>
                );
              })()}
            </div>
          );
        })}
      </div>

      {/* Selected chapter quick settings footer */}
      {activeChapter && (
        <div className="border-t border-[var(--border)] p-2.5 pb-4 flex flex-col gap-2 bg-[var(--control-bg)]/50">
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-dim)]">
              {t('audiobooks.chapterSettings', { defaultValue: 'Chapter settings' })}
            </span>
            <span className="text-[11px] font-semibold text-[var(--fg-heading)] leading-snug break-words">
              {formatAudiobookChapterTitle(
                activeChapter.title,
                t('audiobooks.chapterDefaultName', { defaultValue: 'Chapter' })
              )}
            </span>
          </div>
          <label className="flex items-center justify-between gap-2 text-[11px] text-[var(--fg)]">
            <span className="flex items-center gap-1 text-[var(--fg-dim)] shrink-0">
              <Clock size={11} />
              <span>{t('audiobooks.chapterPauseMs', { defaultValue: 'Pause after (ms)' })}</span>
            </span>
            <input
              type="number"
              min={0}
              max={15000}
              step={100}
              value={activeChapter.pauseAfterMs}
              onChange={(e) =>
                onUpdateChapterPause(
                  activeChapter.id,
                  Math.max(0, Math.min(15000, Number(e.target.value) || 0))
                )
              }
              className="w-20 px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[11px] text-end tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
            <span>{t('audiobooks.chapterVoiceOverride', { defaultValue: 'Chapter voice profile' })}</span>
            <select
              value={activeChapter.voiceProfileId || ''}
              onChange={(e) =>
                onUpdateChapterVoice(activeChapter.id, e.target.value || null)
              }
              className="w-full h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[11px]"
            >
              <option value="">
                {t('audiobooks.useProjectDefaultVoice', { defaultValue: 'Project default' })}
              </option>
              {voiceProfiles.map((vp) => (
                <option key={vp.id} value={vp.id}>
                  {vp.name} ({vp.voice_name})
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </aside>
  );
};
