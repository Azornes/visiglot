import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  FileJson,
  Loader2,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Users,
  Wand2,
} from 'lucide-react';
import { Modal, useClipboard } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import {
  applyAudiobookAiProposals,
  buildAudiobookAiPrompt,
  buildAudiobookPassivePacket,
  buildCharacterRosterPrompt,
  buildPersonaSampleText,
  buildRosterExportPacket,
  buildSlidingWindowCharacterBatches,
  mergeCharacterRoster,
  parseAudiobookAiProposals,
  parseCharacterRosterResponse,
  parseRosterImportPacket,
  type AudiobookAiMode,
  type AudiobookAiProposalItem,
  type AudiobookOptimizeStrictness,
} from '../../services/audiobookAi';
import type {
  AppSettings,
  AudiobookChapter,
  AudiobookCharacterEntry,
  AudiobookSegment,
  VoiceProfile,
} from '../../types';

export interface AudiobookAiModalProps {
  isOpen: boolean;
  chapter: AudiobookChapter;
  allChapters?: AudiobookChapter[];
  language: string;
  settings: AppSettings;
  characterRoster?: AudiobookCharacterEntry[];
  seriesId?: string | null;
  onChangeSeriesId?: (seriesId: string | null) => void;
  onUpdateCharacterRoster?: (nextRoster: AudiobookCharacterEntry[]) => void;
  onSaveVoiceProfile?: (profile: VoiceProfile) => Promise<void>;
  onBatchCastRosterAllChapters?: () => number;
  onClose: () => void;
  onApplySegments: (nextSegments: AudiobookSegment[]) => void;
}

export const AudiobookAiModal: React.FC<AudiobookAiModalProps> = ({
  isOpen,
  chapter,
  allChapters,
  language,
  settings,
  characterRoster = [],
  seriesId = null,
  onChangeSeriesId,
  onUpdateCharacterRoster,
  onSaveVoiceProfile,
  onBatchCastRosterAllChapters,
  onClose,
  onApplySegments,
}) => {
  const { t } = useTranslation();
  const { copy, isCopied } = useClipboard();

  const [mode, setMode] = useState<AudiobookAiMode>('cleanup');
  const [strictness, setStrictness] = useState<AudiobookOptimizeStrictness>('guarded');
  const [isRunning, setIsRunning] = useState(false);
  const [isExtractingRoster, setIsExtractingRoster] = useState(false);
  const [rosterProgress, setRosterProgress] = useState<{ current: number; total: number } | null>(null);
  const cancelRosterRef = useRef(false);
  const [generatingPersonaId, setGeneratingPersonaId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [proposals, setProposals] = useState<AudiobookAiProposalItem[]>([]);
  const [passiveJson, setPassiveJson] = useState('');
  const [rosterImportJson, setRosterImportJson] = useState('');
  const [castNote, setCastNote] = useState<string | null>(null);
  const [savedSeries, setSavedSeries] = useState<import('../../types').AudiobookSeriesRoster[]>([]);
  const [seriesNameDraft, setSeriesNameDraft] = useState('');

  React.useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void api
      .listAudiobookSeries()
      .then((list) => {
        if (!cancelled) setSavedSeries(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const handleSaveToSeries = async () => {
    const cleanName = seriesNameDraft.trim() || savedSeries.find((s) => s.id === seriesId)?.name || '';
    if (!cleanName) return;
    setError(null);
    try {
      const saved = await api.saveAudiobookSeries({
        id: savedSeries.find((s) => s.id === seriesId && s.name === cleanName)?.id ?? '',
        name: cleanName,
        characters: characterRoster,
      });
      setSavedSeries((prev) => [saved, ...prev.filter((s) => s.id !== saved.id)]);
      onChangeSeriesId?.(saved.id);
      setSeriesNameDraft('');
      setCastNote(
        t('audiobooks.ai.seriesSaved', {
          name: saved.name,
          count: saved.characters.length,
          defaultValue: 'Saved {{count}} characters to series "{{name}}".',
        })
      );
    } catch (err) {
      setError(String(err));
    }
  };

  const handleLoadSeries = (targetId: string) => {
    const found = savedSeries.find((s) => s.id === targetId);
    if (!found || !onUpdateCharacterRoster) return;
    const merged = mergeCharacterRoster(characterRoster, found.characters);
    onUpdateCharacterRoster(merged);
    onChangeSeriesId?.(found.id);
    setCastNote(
      t('audiobooks.ai.seriesLoaded', {
        name: found.name,
        count: found.characters.length,
        defaultValue: 'Merged {{count}} characters from series "{{name}}".',
      })
    );
  };

  const handleDeleteSeries = async (targetId: string) => {
    try {
      await api.deleteAudiobookSeries(targetId);
      setSavedSeries((prev) => prev.filter((s) => s.id !== targetId));
      if (seriesId === targetId) onChangeSeriesId?.(null);
    } catch (err) {
      setError(String(err));
    }
  };

  const voiceProfiles = settings.tts.voice_profiles ?? [];

  const runRosterExtraction = async (wholeBook = false) => {
    if (!onUpdateCharacterRoster) return;
    setError(null);
    setCastNote(null);
    setIsExtractingRoster(true);
    try {
      const sourceSegments = wholeBook && allChapters?.length
        ? allChapters.flatMap((c) => c.segments)
        : chapter.segments;
      const windows = wholeBook
        ? buildSlidingWindowCharacterBatches(sourceSegments, 10_000, 2, 12)
        : [sourceSegments];
      let nextRoster = characterRoster;
      let discovered = 0;
      cancelRosterRef.current = false;
      setRosterProgress(windows.length > 1 ? { current: 0, total: windows.length } : null);

      for (let i = 0; i < windows.length; i++) {
        if (cancelRosterRef.current) break;
        const batch = windows[i];
        if (windows.length > 1) {
          setRosterProgress({ current: i + 1, total: windows.length });
        }
        const prompt = buildCharacterRosterPrompt(batch, language, nextRoster);
        const res = await api.evaluateLlmJudge(prompt, settings.llm);
        const extracted = parseCharacterRosterResponse(res.content, voiceProfiles);
        if (extracted.length > 0) {
          discovered += extracted.length;
          nextRoster = mergeCharacterRoster(nextRoster, extracted);
        }
      }
      if (cancelRosterRef.current) {
        onUpdateCharacterRoster(nextRoster);
        setCastNote(
          t('audiobooks.ai.scanCancelled', {
            count: nextRoster.length,
            defaultValue: 'Scan cancelled ({{count}} characters kept in roster).',
          })
        );
      } else if (discovered === 0) {
        setError(
          t('audiobooks.ai.noRosterFound', {
            defaultValue: 'No characters were extracted from this chapter.',
          })
        );
      } else {
        onUpdateCharacterRoster(nextRoster);
        if (wholeBook && windows.length > 1) {
          setCastNote(
            t('audiobooks.ai.fullBookScanDone', {
              windows: windows.length,
              count: nextRoster.length,
              defaultValue: 'Scanned {{windows}} overlapping windows ({{count}} characters in roster).',
            })
          );
        }
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setIsExtractingRoster(false);
      setRosterProgress(null);
      cancelRosterRef.current = false;
    }
  };

  const runPersonaGeneration = async (character: AudiobookCharacterEntry) => {
    if (!onUpdateCharacterRoster || !onSaveVoiceProfile) return;
    const styleDesc = (character.description || character.defaultStylePrompt || '').trim();
    if (!styleDesc) {
      setError(
        t('audiobooks.ai.personaNeedsDesc', {
          defaultValue: 'Add a short voice description or style cue before generating a persona.',
        })
      );
      return;
    }
    setError(null);
    setCastNote(null);
    setGeneratingPersonaId(character.id);
    try {
      const sampleText = buildPersonaSampleText(character.name, language);
      const tempSeg: AudiobookSegment = {
        id: `persona-${character.id}`,
        index: 0,
        text: sampleText,
        spokenTextOverride: sampleText,
        speaker: character.name,
        stylePrompt: styleDesc,
        pauseAfterMs: 0,
        audioQualityIssues: [],
        status: 'pending',
        takes: [],
      };
      const generated = await api.generateAudiobookSegmentAudio({
        projectId: `persona-studio`,
        chapterId: `personas`,
        segment: tempSeg,
        language,
        voice: 'default',
        model: 'qwen3-tts-1.7b-voicedesign',
        backend: 'audiocpp',
        cleanTextForSpeech: true,
        normalizePolishText: language.toLowerCase().startsWith('pl'),
        trimAudioSilence: true,
        forceRegenerate: true,
        speakerSettings: null,
        ttsOptions: {
          stylePrompt: styleDesc,
        },
        pronunciationRules: [],
      });
      if (!generated.audioFile) {
        throw new Error('Persona generation did not return an audio file.');
      }
      const profileId = `persona-${character.id}-${Date.now().toString(36)}`;
      const profile: VoiceProfile = {
        id: profileId,
        name: `${character.name} (Persona)`,
        provider: 'audiocpp',
        voice_name: 'default',
        model: 'qwen3-tts-1.7b-voicedesign',
        reference_audio_path: generated.audioFile,
        reference_text: sampleText,
        style_prompt: styleDesc,
        is_ai_generated: true,
        consent_holder: 'AI-generated VoiceDesign persona',
        consent_granted_at: new Date().toISOString(),
        consent_notes: `Generated from description: ${styleDesc}`,
      };
      await onSaveVoiceProfile(profile);
      onUpdateCharacterRoster(
        characterRoster.map((c) =>
          c.id === character.id ? { ...c, voiceProfileId: profileId } : c
        )
      );
      setCastNote(
        t('audiobooks.ai.personaGenerated', {
          name: character.name,
          defaultValue: 'Generated and linked VoiceDesign persona for {{name}}.',
        })
      );
    } catch (err) {
      setError(String(err));
    } finally {
      setGeneratingPersonaId(null);
    }
  };

  const handleCopyRoster = () => {
    const packet = buildRosterExportPacket(characterRoster);
    void copy(JSON.stringify(packet, null, 2), 'ab-roster-packet');
  };

  const handleImportRoster = () => {
    if (!onUpdateCharacterRoster) return;
    setError(null);
    try {
      const imported = parseRosterImportPacket(rosterImportJson, voiceProfiles);
      if (imported.length === 0) {
        setError(
          t('audiobooks.ai.noRosterFound', {
            defaultValue: 'No characters found in the pasted roster JSON.',
          })
        );
      } else {
        onUpdateCharacterRoster(mergeCharacterRoster(characterRoster, imported));
        setRosterImportJson('');
      }
    } catch (err) {
      setError(String(err));
    }
  };

  const runLlm = async () => {
    setError(null);
    setProposals([]);
    setIsRunning(true);
    try {
      const prompt = buildAudiobookAiPrompt(
        mode,
        chapter.segments,
        language,
        strictness,
        characterRoster
      );
      const res = await api.evaluateLlmJudge(prompt, settings.llm);
      const parsed = parseAudiobookAiProposals(
        mode,
        res.content,
        chapter.segments,
        voiceProfiles,
        characterRoster
      );
      if (parsed.length === 0) {
        setError(
          t('audiobooks.ai.noChanges', {
            defaultValue: 'No usable changes were proposed by the LLM.',
          })
        );
      } else {
        setProposals(parsed);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setIsRunning(false);
    }
  };

  const handleCopyPacket = () => {
    const packet = buildAudiobookPassivePacket(
      mode,
      chapter.id,
      chapter.title,
      language,
      chapter.segments
    );
    void copy(JSON.stringify(packet, null, 2), 'ab-dispatch-packet');
  };

  const handleParsePassive = () => {
    setError(null);
    try {
      const parsed = parseAudiobookAiProposals(
        mode,
        passiveJson,
        chapter.segments,
        voiceProfiles,
        characterRoster
      );
      if (parsed.length === 0) {
        setError(
          t('audiobooks.ai.noChanges', {
            defaultValue: 'No usable changes were found in the pasted JSON.',
          })
        );
      } else {
        setProposals(parsed);
      }
    } catch (err) {
      setError(String(err));
    }
  };

  const handleApply = () => {
    const updated = applyAudiobookAiProposals(mode, chapter.segments, proposals);
    onApplySegments(updated);
    setProposals([]);
    onClose();
  };

  const modes: Array<{ id: AudiobookAiMode; icon: React.ReactNode; label: string }> = [
    {
      id: 'cleanup',
      icon: <Wand2 size={13} />,
      label: t('audiobooks.ai.tabCleanup', { defaultValue: 'Clean Text' }),
    },
    {
      id: 'tts_optimize',
      icon: <Sparkles size={13} />,
      label: t('audiobooks.ai.tabOptimize', { defaultValue: 'TTS Optimize' }),
    },
    {
      id: 'speakers',
      icon: <Users size={13} />,
      label: t('audiobooks.ai.tabSpeakers', { defaultValue: 'Cast Speakers' }),
    },
  ];

  const acceptedCount = proposals.filter((p) => p.accepted).length;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('audiobooks.ai.modalTitle', { defaultValue: 'AI Tools & Passive Dispatch' })}
      subtitle={chapter.title}
      icon={<Wand2 size={16} className="text-[var(--accent)]" />}
      maxWidth="max-w-3xl"
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--control-bg)] p-0.5">
            {modes.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMode(m.id);
                  setProposals([]);
                  setError(null);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 cursor-pointer ${
                  mode === m.id
                    ? 'bg-[var(--accent)] text-[var(--accent-fg,#fff)]'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg-heading)]'
                }`}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            ))}
          </div>

          {mode === 'tts_optimize' && (
            <select
              value={strictness}
              onChange={(e) => setStrictness(e.target.value as AudiobookOptimizeStrictness)}
              className="h-7 px-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[11px]"
            >
              <option value="guarded">
                {t('audiobooks.ai.guardedMode', { defaultValue: 'Guarded (numbers/abbrev only)' })}
              </option>
              <option value="flexible">
                {t('audiobooks.ai.flexibleMode', { defaultValue: 'Flexible (natural cadence)' })}
              </option>
            </select>
          )}
        </div>

        {/* Pass 1: Persistent Character Roster (with alias merging & cross-volume export/import) */}
        {mode === 'speakers' && onUpdateCharacterRoster && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/45 p-2.5 flex flex-col gap-2 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('audiobooks.ai.rosterTitle', {
                  count: characterRoster.length,
                  defaultValue: 'Pass 1 · Character Roster ({{count}})',
                })}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={isExtractingRoster || chapter.segments.length === 0}
                  data-testid="audiobook-roster-extract-btn"
                  onClick={() => void runRosterExtraction(false)}
                  className="h-6 px-2 rounded border border-[var(--accent)]/60 bg-[var(--accent)]/12 text-[var(--accent)] font-medium flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                >
                  {isExtractingRoster ? (
                    <Loader2 size={11} className="animate-spin" />
                  ) : (
                    <Users size={11} />
                  )}
                  <span>
                    {t('audiobooks.ai.extractRoster', { defaultValue: 'Extract characters' })}
                  </span>
                </button>
                {isExtractingRoster && rosterProgress && (
                  <button
                    type="button"
                    data-testid="audiobook-roster-cancel-scan-btn"
                    onClick={() => {
                      cancelRosterRef.current = true;
                    }}
                    className="h-6 px-2 rounded border border-[var(--c-errored)]/60 bg-[var(--c-errored)]/10 text-[var(--c-errored)] font-medium flex items-center gap-1 cursor-pointer tabular-nums"
                  >
                    <Square size={10} />
                    <span>
                      {rosterProgress.current}/{rosterProgress.total} · {t('common.cancel', { defaultValue: 'Cancel' })}
                    </span>
                  </button>
                )}
                {allChapters && allChapters.length > 1 && (
                  <button
                    type="button"
                    disabled={isExtractingRoster}
                    data-testid="audiobook-roster-scan-book-btn"
                    onClick={() => void runRosterExtraction(true)}
                    className="h-6 px-2 rounded border border-[var(--accent)]/60 bg-[var(--accent)]/12 text-[var(--accent)] font-medium flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                  >
                    <Sparkles size={11} />
                    <span>
                      {t('audiobooks.ai.scanWholeBook', { defaultValue: 'Scan book' })}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    onUpdateCharacterRoster([
                      ...characterRoster,
                      {
                        id: `char-${Date.now().toString(36)}`,
                        name: t('audiobooks.ai.newCharacterName', { defaultValue: 'Character' }),
                        aliases: [],
                        voiceProfileId: null,
                        description: '',
                        defaultStylePrompt: null,
                      },
                    ])
                  }
                  className="h-6 px-2 rounded border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[var(--fg)] flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={11} />
                  <span>{t('audiobooks.ai.addCharacter', { defaultValue: 'Add' })}</span>
                </button>
                {characterRoster.length > 0 && onBatchCastRosterAllChapters && (
                  <button
                    type="button"
                    data-testid="audiobook-roster-batch-cast-btn"
                    onClick={() => {
                      const updated = onBatchCastRosterAllChapters();
                      setCastNote(
                        t('audiobooks.ai.batchCastDone', {
                          count: updated,
                          defaultValue: 'Assigned roster voices across book ({{count}} segments updated).',
                        })
                      );
                    }}
                    className="h-6 px-2 rounded border border-[var(--accent)]/60 bg-[var(--accent)]/12 text-[var(--accent)] font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Users size={11} />
                    <span>{t('audiobooks.ai.batchCastBookBtn', { defaultValue: 'Cast whole book' })}</span>
                  </button>
                )}
                {characterRoster.length > 0 && (
                  <button
                    type="button"
                    onClick={handleCopyRoster}
                    className="h-6 px-2 rounded border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[var(--fg)] flex items-center gap-1 cursor-pointer"
                  >
                    {isCopied('ab-roster-packet') ? <Check size={11} /> : <Copy size={11} />}
                    <span>{t('audiobooks.ai.exportRoster', { defaultValue: 'Copy JSON' })}</span>
                  </button>
                )}
              </div>
            </div>

            {castNote && (
              <div className="text-[10.5px] text-[var(--c-working)]">{castNote}</div>
            )}

            {characterRoster.length > 0 && (
              <div className="max-h-40 overflow-y-auto flex flex-col gap-1.5 pe-0.5">
                {characterRoster.map((ch) => (
                  <div
                    key={ch.id}
                    className="rounded border border-[var(--border)] bg-[var(--bg)] p-1.5 grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center"
                  >
                    <input
                      type="text"
                      value={ch.name}
                      onChange={(e) =>
                        onUpdateCharacterRoster(
                          characterRoster.map((item) =>
                            item.id === ch.id ? { ...item, name: e.target.value } : item
                          )
                        )
                      }
                      placeholder={t('audiobooks.ai.characterNamePlaceholder', {
                        defaultValue: 'Canonical name',
                      })}
                      className="sm:col-span-3 h-6 px-1.5 rounded border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)]"
                    />
                    <input
                      type="text"
                      value={(ch.aliases ?? []).join(', ')}
                      onChange={(e) =>
                        onUpdateCharacterRoster(
                          characterRoster.map((item) =>
                            item.id === ch.id
                              ? {
                                  ...item,
                                  aliases: e.target.value
                                    .split(',')
                                    .map((a) => a.trim())
                                    .filter(Boolean),
                                }
                              : item
                          )
                        )
                      }
                      placeholder={t('audiobooks.ai.aliasesPlaceholder', {
                        defaultValue: 'Aliases (comma-separated)',
                      })}
                      className="sm:col-span-3 h-6 px-1.5 rounded border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)]"
                    />
                    <select
                      value={ch.voiceProfileId ?? ''}
                      onChange={(e) =>
                        onUpdateCharacterRoster(
                          characterRoster.map((item) =>
                            item.id === ch.id
                              ? { ...item, voiceProfileId: e.target.value || null }
                              : item
                          )
                        )
                      }
                      className="sm:col-span-3 h-6 px-1.5 rounded border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)]"
                    >
                      <option value="">
                        {t('audiobooks.inheritVoice', { defaultValue: 'Inherit voice' })}
                      </option>
                      {voiceProfiles.map((vp) => (
                        <option key={vp.id} value={vp.id}>
                          {vp.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={ch.defaultStylePrompt ?? ''}
                      onChange={(e) =>
                        onUpdateCharacterRoster(
                          characterRoster.map((item) =>
                            item.id === ch.id
                              ? { ...item, defaultStylePrompt: e.target.value || null }
                              : item
                          )
                        )
                      }
                      placeholder={t('audiobooks.ai.styleCuePlaceholder', {
                        defaultValue: 'Tone/style',
                      })}
                      className="sm:col-span-2 h-6 px-1.5 rounded border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)]"
                    />
                    <div className="sm:col-span-1 flex items-center justify-end gap-1">
                      {onSaveVoiceProfile && (
                        <button
                          type="button"
                          disabled={generatingPersonaId !== null}
                          onClick={() => void runPersonaGeneration(ch)}
                          title={t('audiobooks.ai.generatePersonaTooltip', {
                            defaultValue: 'Generate VoiceDesign persona sample and save as Voice Profile',
                          })}
                          className="h-6 w-6 rounded border border-[var(--accent)]/50 bg-[var(--accent)]/10 hover:bg-[var(--accent)]/20 text-[var(--accent)] flex items-center justify-center disabled:opacity-45 cursor-pointer"
                        >
                          {generatingPersonaId === ch.id ? (
                            <Loader2 size={10} className="animate-spin" />
                          ) : (
                            <Wand2 size={10} />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCharacterRoster(
                            characterRoster.filter((item) => item.id !== ch.id)
                          )
                        }
                        className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--c-errored)] flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border)]/60">
              <span className="text-[10px] font-medium text-[var(--fg-dim)]">
                {t('audiobooks.ai.seriesLibraryLabel', { defaultValue: 'Series:' })}
              </span>
              <select
                value={seriesId ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val) handleLoadSeries(val);
                  else onChangeSeriesId?.(null);
                }}
                data-testid="audiobook-series-select"
                className="h-6 px-1.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[10.5px] text-[var(--fg)]"
              >
                <option value="">
                  {t('audiobooks.ai.seriesNoneOption', { defaultValue: '— Select saved series —' })}
                </option>
                {savedSeries.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.characters.length})
                  </option>
                ))}
              </select>
              {seriesId && (
                <button
                  type="button"
                  onClick={() => void handleDeleteSeries(seriesId)}
                  title={t('audiobooks.ai.seriesDeleteBtn', { defaultValue: 'Delete saved series' })}
                  className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--c-errored)] flex items-center justify-center cursor-pointer"
                >
                  <Trash2 size={10} />
                </button>
              )}
              <input
                type="text"
                value={seriesNameDraft}
                onChange={(e) => setSeriesNameDraft(e.target.value)}
                placeholder={t('audiobooks.ai.seriesNamePlaceholder', {
                  defaultValue: 'Series name...',
                })}
                data-testid="audiobook-series-name-input"
                className="flex-1 min-w-[120px] h-6 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[10.5px] text-[var(--fg)]"
              />
              <button
                type="button"
                disabled={!seriesNameDraft.trim() && !seriesId}
                onClick={() => void handleSaveToSeries()}
                data-testid="audiobook-series-save-btn"
                className="h-6 px-2.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[10.5px] text-[var(--fg)] disabled:opacity-45 cursor-pointer"
              >
                {t('audiobooks.ai.seriesSaveBtn', { defaultValue: 'Save to series' })}
              </button>
            </div>

            <details className="text-[10.5px]">
              <summary className="cursor-pointer text-[var(--fg-dim)] hover:text-[var(--fg)]">
                {t('audiobooks.ai.importRosterLabel', {
                  defaultValue: 'Import roster JSON from another volume/series',
                })}
              </summary>
              <div className="pt-1.5 flex gap-1.5">
                <input
                  type="text"
                  value={rosterImportJson}
                  onChange={(e) => setRosterImportJson(e.target.value)}
                  placeholder='{"schema":"visiglot.audiobook.roster.v1","characters":[...]}'
                  className="flex-1 h-6 px-2 rounded border border-[var(--border)] bg-[var(--bg)] font-mono text-[10.5px] text-[var(--fg)]"
                />
                <button
                  type="button"
                  disabled={!rosterImportJson.trim()}
                  onClick={handleImportRoster}
                  className="h-6 px-2.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[var(--fg)] disabled:opacity-45 cursor-pointer"
                >
                  {t('audiobooks.ai.importRosterBtn', { defaultValue: 'Merge' })}
                </button>
              </div>
            </details>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isRunning || chapter.segments.length === 0}
            data-testid="audiobook-ai-run-btn"
            onClick={() => void runLlm()}
            className="h-8 px-3.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] text-[11.5px] font-semibold flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
          >
            {isRunning ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            <span>{t('audiobooks.ai.runWithLlm', { defaultValue: 'Run with configured LLM' })}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyPacket}
            className="h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[11.5px] flex items-center gap-1.5 cursor-pointer"
          >
            {isCopied('ab-dispatch-packet') ? <Check size={12} /> : <Copy size={12} />}
            <span>{t('audiobooks.ai.copyDispatchPacket', { defaultValue: 'Copy JSON packet' })}</span>
          </button>
        </div>

        {/* Passive dispatch import area for external agents */}
        <details className="rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40 px-2.5 py-2 text-[11px]">
          <summary className="cursor-pointer font-medium text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center gap-1.5">
            <FileJson size={12} />
            <span>
              {t('audiobooks.ai.passiveImportLabel', {
                defaultValue: 'Paste JSON result from external AI agent (passive dispatch)',
              })}
            </span>
          </summary>
          <div className="pt-2 flex flex-col gap-2">
            <textarea
              value={passiveJson}
              onChange={(e) => setPassiveJson(e.target.value)}
              rows={4}
              placeholder='[{"id":"seg-...","text":"..."}]'
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 font-mono text-[11px] text-[var(--fg)]"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!passiveJson.trim()}
                onClick={handleParsePassive}
                className="h-7 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[11px] disabled:opacity-45 cursor-pointer"
              >
                {t('audiobooks.ai.loadProposals', { defaultValue: 'Preview JSON proposals' })}
              </button>
            </div>
          </div>
        </details>

        {error && (
          <div className="rounded-lg border border-[var(--c-errored)]/60 bg-[var(--c-errored)]/10 px-3 py-2 text-[11.5px] text-[var(--c-errored)]">
            {error}
          </div>
        )}

        {proposals.length > 0 && (
          <div className="max-h-[300px] overflow-y-auto flex flex-col gap-2 pe-1">
            {proposals.map((p) => (
              <label
                key={p.segmentId}
                className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 flex items-start gap-2 text-[11px] cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={p.accepted}
                  onChange={(e) =>
                    setProposals((prev) =>
                      prev.map((item) =>
                        item.segmentId === p.segmentId
                          ? { ...item, accepted: e.target.checked }
                          : item
                      )
                    )
                  }
                  className="mt-0.5 accent-[var(--accent)]"
                />
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="text-[var(--fg-dim)] line-through opacity-75">{p.originalText}</div>
                  {p.proposedText && (
                    <div className="text-[var(--fg)] font-medium">{p.proposedText}</div>
                  )}
                  {p.speaker && (
                    <div className="text-[var(--accent)] font-semibold flex flex-wrap items-center gap-1.5">
                      <span>
                        {p.speaker}
                        {p.suggestedVoiceProfileId
                          ? ` → ${voiceProfiles.find((vp) => vp.id === p.suggestedVoiceProfileId)?.name ?? p.suggestedVoiceProfileId}`
                          : ''}
                      </span>
                      {p.proposedStylePrompt && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)] font-normal">
                          [{p.proposedStylePrompt}]
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </label>
            ))}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[12px] cursor-pointer"
          >
            {t('audiobooks.cancel', { defaultValue: 'Cancel' })}
          </button>
          <button
            type="button"
            disabled={acceptedCount === 0}
            onClick={handleApply}
            className="h-8 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] text-[12px] font-semibold disabled:opacity-45 cursor-pointer"
          >
            {t('audiobooks.ai.applyProposals', {
              count: acceptedCount,
              defaultValue: 'Apply ({{count}})',
            })}
          </button>
        </div>
      </div>
    </Modal>
  );
};
