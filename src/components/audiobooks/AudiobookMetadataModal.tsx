import React, { useEffect, useMemo, useState } from 'react';
import { BookA, Brush, ImagePlus, Plus, SlidersHorizontal, Trash2, Users } from 'lucide-react';
import { Modal, Switch } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import {
  applyDetectedSpeakersAndVoices,
  detectDialogueSpeakers,
  formatFileSize,
} from '../../services/audiobookHelpers';
import type {
  AudiobookCacheCleanupResult,
  AudiobookProject,
  PronunciationRule,
  VoiceProfile,
} from '../../types';

export interface AudiobookMetadataModalProps {
  isOpen: boolean;
  project: AudiobookProject;
  voiceProfiles: VoiceProfile[];
  onClose: () => void;
  onUpdateProject: (patch: Partial<AudiobookProject>) => void;
  onUpdateMetadata: (patch: Partial<AudiobookProject['metadata']>) => void;
  onPickCover: () => void;
  onRemoveCover: () => void;
  onCleanupCache?: () => Promise<AudiobookCacheCleanupResult | null>;
}

export const AudiobookMetadataModal: React.FC<AudiobookMetadataModalProps> = ({
  isOpen,
  project,
  voiceProfiles,
  onClose,
  onUpdateProject,
  onUpdateMetadata,
  onPickCover,
  onRemoveCover,
  onCleanupCache,
}) => {
  const { t } = useTranslation();
  const [loadedCover, setLoadedCover] = useState<{ path: string; url: string } | null>(null);
  const [isCleaningCache, setIsCleaningCache] = useState(false);
  const [cleanupSummary, setCleanupSummary] = useState<AudiobookCacheCleanupResult | null>(null);
  const [speakerMap, setSpeakerMap] = useState<Record<string, string>>({});
  const [assignMsg, setAssignMsg] = useState<string | null>(null);
  const [newTerm, setNewTerm] = useState('');
  const [newSpoken, setNewSpoken] = useState('');
  const [newIsRegex, setNewIsRegex] = useState(false);
  const [newCaseSensitive, setNewCaseSensitive] = useState(false);
  const pronunciationRules = project.pronunciationRules ?? [];
  const handleAddPronunciationRule = () => {
    const term = newTerm.trim();
    if (!term) return;
    const nextRule: PronunciationRule = {
      id: `pr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      term,
      spoken: newSpoken,
      is_regex: newIsRegex,
      case_sensitive: newCaseSensitive,
      enabled: true,
    };
    onUpdateProject({ pronunciationRules: [...pronunciationRules, nextRule] });
    setNewTerm('');
    setNewSpoken('');
  };
  const detectedSpeakers = useMemo(
    () => detectDialogueSpeakers(project.chapters),
    [project.chapters]
  );
  const coverPath = project.metadata.coverPath || '';

  useEffect(() => {
    if (!isOpen || !coverPath) {
      return;
    }
    let active = true;
    void api
      .readAudiobookCoverDataUrl(coverPath)
      .then((url) => {
        if (active) setLoadedCover({ path: coverPath, url });
      })
      .catch(() => {
        if (active) setLoadedCover({ path: coverPath, url: '' });
      });
    return () => {
      active = false;
    };
  }, [isOpen, coverPath]);

  const coverDataUrl = isOpen && coverPath && loadedCover?.path === coverPath ? loadedCover.url : '';

  const meta = project.metadata;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('audiobooks.metadataModalTitle', { defaultValue: 'Audiobook Metadata & Defaults' })}
      icon={<SlidersHorizontal size={16} className="text-[var(--accent)]" />}
      maxWidth="max-w-2xl"
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row gap-4">
          {/* Cover art box */}
          <div className="flex flex-col items-center gap-2 shrink-0 w-[140px]">
            <div className="w-[140px] h-[140px] rounded-xl border border-[var(--border-strong)] bg-[var(--control-bg)] overflow-hidden flex items-center justify-center">
              {coverDataUrl ? (
                <img
                  src={coverDataUrl}
                  alt={meta.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <ImagePlus size={28} className="text-[var(--fg-dim)] opacity-60" />
              )}
            </div>
            <div className="flex items-center gap-1.5 w-full">
              <button
                type="button"
                onClick={onPickCover}
                className="flex-1 h-7 px-2 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[11px] font-medium cursor-pointer"
              >
                {t('audiobooks.pickCover', { defaultValue: 'Choose cover' })}
              </button>
              {meta.coverPath && (
                <button
                  type="button"
                  onClick={onRemoveCover}
                  className="h-7 w-7 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--c-errored)] flex items-center justify-center cursor-pointer"
                  title={t('audiobooks.removeCover', { defaultValue: 'Remove cover' })}
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          </div>

          {/* Metadata inputs */}
          <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)] sm:col-span-2">
              <span>{t('audiobooks.metaTitle', { defaultValue: 'Title' })}</span>
              <input
                type="text"
                value={meta.title}
                onChange={(e) => onUpdateMetadata({ title: e.target.value })}
                className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
              <span>{t('audiobooks.metaAuthor', { defaultValue: 'Author' })}</span>
              <input
                type="text"
                value={meta.author}
                onChange={(e) => onUpdateMetadata({ author: e.target.value })}
                className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
              <span>{t('audiobooks.metaNarrator', { defaultValue: 'Narrator' })}</span>
              <input
                type="text"
                value={meta.narrator}
                onChange={(e) => onUpdateMetadata({ narrator: e.target.value })}
                className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
              <span>{t('audiobooks.metaLanguage', { defaultValue: 'Language code' })}</span>
              <input
                type="text"
                value={meta.language}
                onChange={(e) => onUpdateMetadata({ language: e.target.value })}
                placeholder="pl / en / de"
                className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
              <span>{t('audiobooks.metaYear', { defaultValue: 'Year' })}</span>
              <input
                type="text"
                value={meta.year}
                onChange={(e) => onUpdateMetadata({ year: e.target.value })}
                className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
              <span>{t('audiobooks.metaGenre', { defaultValue: 'Genre' })}</span>
              <input
                type="text"
                value={meta.genre}
                onChange={(e) => onUpdateMetadata({ genre: e.target.value })}
                className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[12px]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
              <span>{t('audiobooks.metaPublisher', { defaultValue: 'Publisher' })}</span>
              <input
                type="text"
                value={meta.publisher}
                onChange={(e) => onUpdateMetadata({ publisher: e.target.value })}
                className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px]"
              />
            </label>
          </div>
        </div>

        <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
          <span>{t('audiobooks.metaDescription', { defaultValue: 'Description' })}</span>
          <textarea
            value={meta.description}
            rows={3}
            onChange={(e) => onUpdateMetadata({ description: e.target.value })}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)] resize-y"
          />
        </label>

        {/* Project speech defaults */}
        <div className="border-t border-[var(--border)] pt-3 flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
              <span>{t('audiobooks.defaultVoiceProfile', { defaultValue: 'Default voice profile' })}</span>
              <select
                value={project.defaultVoiceProfileId || ''}
                onChange={(e) =>
                  onUpdateProject({ defaultVoiceProfileId: e.target.value || null })
                }
                className="h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px]"
              >
                <option value="">
                  {t('audiobooks.useGlobalTts', { defaultValue: 'Global TTS settings' })}
                </option>
                {voiceProfiles.map((vp) => (
                  <option key={vp.id} value={vp.id}>
                    {vp.name} ({vp.voice_name})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
              <span>{t('audiobooks.defaultPauseMs', { defaultValue: 'Segment pause (ms)' })}</span>
              <input
                type="number"
                min={0}
                max={10000}
                step={50}
                value={project.defaultPauseMs}
                onChange={(e) =>
                  onUpdateProject({
                    defaultPauseMs: Math.max(0, Math.min(10000, Number(e.target.value) || 0)),
                  })
                }
                className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px] tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
              <span>{t('audiobooks.chapterPauseMs', { defaultValue: 'Chapter pause (ms)' })}</span>
              <input
                type="number"
                min={0}
                max={15000}
                step={100}
                value={project.chapterPauseMs}
                onChange={(e) =>
                  onUpdateProject({
                    chapterPauseMs: Math.max(0, Math.min(15000, Number(e.target.value) || 0)),
                  })
                }
                className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px] tabular-nums"
              />
            </label>
          </div>

          <div className="flex flex-col gap-2 text-[12px] text-[var(--fg)]">
            <label className="flex items-center justify-between gap-3">
              <span>{t('audiobooks.cleanSpeechText', { defaultValue: 'Clean text for speech synthesis' })}</span>
              <Switch
                checked={project.cleanTextForSpeech}
                onChange={(checked) => onUpdateProject({ cleanTextForSpeech: checked })}
              />
            </label>
            <label className="flex items-center justify-between gap-3">
              <span>{t('audiobooks.normalizePolish', { defaultValue: 'Polish numbers, dates & abbreviations normalization' })}</span>
              <Switch
                checked={project.normalizePolishText}
                onChange={(checked) => onUpdateProject({ normalizePolishText: checked })}
              />
            </label>
            <label className="flex items-center justify-between gap-3">
              <span>{t('audiobooks.trimSilence', { defaultValue: 'Trim leading & trailing silence on generated clips' })}</span>
              <Switch
                checked={project.trimAudioSilence}
                onChange={(checked) => onUpdateProject({ trimAudioSilence: checked })}
              />
            </label>
            <label className="flex items-center justify-between gap-3">
              <span>
                {t('audiobooks.remoteConcurrency', {
                  defaultValue: 'Cloud TTS parallel requests (1–4)',
                })}
              </span>
              <select
                value={project.remoteConcurrency ?? 1}
                onChange={(e) =>
                  onUpdateProject({
                    remoteConcurrency: Math.max(1, Math.min(4, Number(e.target.value) || 1)),
                  })
                }
                className="h-7 px-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[11.5px]"
              >
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n}x
                  </option>
                ))}
              </select>
            </label>
          </div>

          {detectedSpeakers.length > 0 && (
            <div className="flex flex-col gap-2 pt-2 border-t border-[var(--border)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[var(--fg-heading)] flex items-center gap-1.5">
                  <Users size={12} className="text-[var(--accent)]" />
                  <span>
                    {t('audiobooks.autoVoicesTitle', {
                      defaultValue: 'Auto-assign character voices',
                    })}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const normalized: Record<string, string | null> = {};
                    for (const item of detectedSpeakers) {
                      normalized[item.speaker] = speakerMap[item.speaker] || null;
                    }
                    const { chapters, updatedCount } = applyDetectedSpeakersAndVoices(
                      project.chapters,
                      normalized
                    );
                    onUpdateProject({ chapters });
                    setAssignMsg(
                      t('audiobooks.autoVoicesApplied', {
                        count: updatedCount,
                        defaultValue: 'Updated {{count}} dialogue segment(s).',
                      })
                    );
                  }}
                  className="h-7 px-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] text-[11px] font-medium cursor-pointer"
                >
                  {t('audiobooks.autoVoicesApply', { defaultValue: 'Apply voices' })}
                </button>
              </div>
              <div className="max-h-[140px] overflow-y-auto flex flex-col gap-1">
                {detectedSpeakers.map((item) => (
                  <div
                    key={item.speaker}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="truncate text-[var(--fg)]">
                      {item.speaker}{' '}
                      <span className="text-[var(--fg-dim)] tabular-nums">({item.count})</span>
                    </span>
                    <select
                      value={speakerMap[item.speaker] ?? ''}
                      onChange={(e) =>
                        setSpeakerMap((prev) => ({ ...prev, [item.speaker]: e.target.value }))
                      }
                      className="h-6 px-1.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[11px] max-w-[180px]"
                    >
                      <option value="">
                        {t('audiobooks.useDefaultVoice', { defaultValue: 'Default voice' })}
                      </option>
                      {voiceProfiles.map((vp) => (
                        <option key={vp.id} value={vp.id}>
                          {vp.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
              {assignMsg && (
                <span className="text-[10.5px] text-[var(--c-working)]">{assignMsg}</span>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2 pt-2 border-t border-[var(--border)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[var(--fg-heading)] flex items-center gap-1.5">
                <BookA size={12} className="text-[var(--accent)]" />
                <span>
                  {t('audiobooks.pronunciationTitle', {
                    defaultValue: 'Pronunciation dictionary (project lexicon)',
                  })}
                </span>
              </span>
              <span className="text-[10.5px] text-[var(--fg-dim)] tabular-nums">
                {pronunciationRules.length}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <input
                type="text"
                data-testid="pronunciation-term-input"
                value={newTerm}
                onChange={(e) => setNewTerm(e.target.value)}
                placeholder={t('audiobooks.pronunciationTermPlaceholder', {
                  defaultValue: 'Term or regex (e.g. C++)',
                })}
                className="flex-1 min-w-[120px] h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)]"
              />
              <input
                type="text"
                data-testid="pronunciation-spoken-input"
                value={newSpoken}
                onChange={(e) => setNewSpoken(e.target.value)}
                placeholder={t('audiobooks.pronunciationSpokenPlaceholder', {
                  defaultValue: 'Spoken form (e.g. C plus plus)',
                })}
                className="flex-1 min-w-[130px] h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)]"
              />
              <label className="inline-flex items-center gap-1 text-[10.5px] text-[var(--fg-dim)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsRegex}
                  onChange={(e) => setNewIsRegex(e.target.checked)}
                />
                <span>{t('audiobooks.pronunciationRegex', { defaultValue: 'Regex' })}</span>
              </label>
              <label className="inline-flex items-center gap-1 text-[10.5px] text-[var(--fg-dim)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newCaseSensitive}
                  onChange={(e) => setNewCaseSensitive(e.target.checked)}
                />
                <span>{t('audiobooks.pronunciationCase', { defaultValue: 'Case' })}</span>
              </label>
              <button
                type="button"
                data-testid="pronunciation-add-btn"
                disabled={!newTerm.trim()}
                onClick={handleAddPronunciationRule}
                className="h-7 px-2.5 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] font-medium flex items-center gap-1 disabled:opacity-45 cursor-pointer"
              >
                <Plus size={11} />
                <span>{t('audiobooks.addRule', { defaultValue: 'Add' })}</span>
              </button>
            </div>
            {pronunciationRules.length > 0 && (
              <div className="max-h-[130px] overflow-y-auto flex flex-col gap-1">
                {pronunciationRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center gap-2 rounded border border-[var(--border)] bg-[var(--control-bg)]/40 px-2 py-1 text-[11px]"
                  >
                    <input
                      type="checkbox"
                      checked={rule.enabled !== false}
                      onChange={(e) =>
                        onUpdateProject({
                          pronunciationRules: pronunciationRules.map((r) =>
                            r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                          ),
                        })
                      }
                    />
                    <span className="font-mono text-[var(--fg)] truncate">{rule.term}</span>
                    <span className="text-[var(--fg-dim)]">→</span>
                    <span className="text-[var(--accent)] truncate flex-1">{rule.spoken}</span>
                    {rule.is_regex && (
                      <span className="text-[9.5px] uppercase px-1 rounded border border-[var(--border)] text-[var(--fg-dim)]">
                        re
                      </span>
                    )}
                    {rule.case_sensitive && (
                      <span className="text-[9.5px] uppercase px-1 rounded border border-[var(--border)] text-[var(--fg-dim)]">
                        Aa
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProject({
                          pronunciationRules: pronunciationRules.filter((r) => r.id !== rule.id),
                        })
                      }
                      className="text-[var(--fg-dim)] hover:text-[var(--c-errored)] cursor-pointer"
                      aria-label={t('audiobooks.deleteRule', { defaultValue: 'Delete rule' })}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {onCleanupCache && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
              <div className="text-[11px] text-[var(--fg-dim)]">
                {cleanupSummary
                  ? t('audiobooks.cacheCleanupResult', {
                      deleted: cleanupSummary.deletedCount,
                      freed: formatFileSize(cleanupSummary.freedBytes),
                      defaultValue: 'Removed {{deleted}} unused files ({{freed}} freed).',
                    })
                  : t('audiobooks.cacheCleanupHint', {
                      defaultValue: 'Remove unused cached clips not referenced by segments or takes.',
                    })}
              </div>
              <button
                type="button"
                disabled={isCleaningCache}
                data-testid="audiobook-cleanup-cache-btn"
                onClick={() => {
                  setIsCleaningCache(true);
                  void onCleanupCache()
                    .then((res) => {
                      if (res) setCleanupSummary(res);
                    })
                    .finally(() => setIsCleaningCache(false));
                }}
                className="h-7 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[11px] font-medium flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                <Brush size={12} />
                <span>{t('audiobooks.cleanupCache', { defaultValue: 'Clean unused cache' })}</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] text-[12px] font-semibold cursor-pointer"
          >
            {t('audiobooks.done', { defaultValue: 'Done' })}
          </button>
        </div>
      </div>
    </Modal>
  );
};
