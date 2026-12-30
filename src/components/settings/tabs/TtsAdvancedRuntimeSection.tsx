import React, { useState } from 'react';
import { BookmarkPlus, Check, FolderOpen, Loader2, Plus, RotateCcw, Sliders, Trash2 } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { useTranslation } from '../../../i18n';
import { CollapsibleCard, SettingRow, SettingSection, Switch } from '../../../shared-ui';
import { useManagedFileDrop } from '../../../hooks/useManagedFileDrop';
import { AUDIO_SAMPLE_EXTENSIONS } from '../../../utils/managedFileDrop';
import {
  applyModelProfileToTtsSettings,
  applyQualityPresetToTtsSettings,
  applyTtsEnginePresetToTtsSettings,
  createModelProfileFromTts,
  DOTS_LANGUAGE_CHOICES,
  resetActiveTtsBackendSettings,
  TTS_ENGINE_PRESETS,
  type DubbingQualityPreset,
  type TtsEnginePresetId,
} from '../../../utils/dubbingSettings';
import type { ModelProfile, TtsSettings } from '../../../types';

interface TtsAdvancedRuntimeSectionProps {
  tts: TtsSettings;
  updateField: <F extends keyof TtsSettings>(field: F, value: TtsSettings[F]) => void;
  applyPatch: (patch: Partial<TtsSettings>) => void;
}

interface ExtraReferenceAudioRowProps {
  audioPath: string;
  promptText: string;
  promptPlaceholder: string;
  onChangeAudioPath: (path: string) => void;
  onChangePromptText: (text: string) => void;
  onBrowse: () => void;
  onRemove: () => void;
}

const ExtraReferenceAudioRow: React.FC<ExtraReferenceAudioRowProps> = ({
  audioPath,
  promptText,
  promptPlaceholder,
  onChangeAudioPath,
  onChangePromptText,
  onBrowse,
  onRemove,
}) => {
  const { dropRef, isDragOver, isImporting, dropError, clearDropError, dragProps } =
    useManagedFileDrop({
      category: 'voices',
      allowedExtensions: AUDIO_SAMPLE_EXTENSIONS,
      onImported: onChangeAudioPath,
    });

  return (
    <div className="space-y-0.5">
      <div
        ref={dropRef}
        {...dragProps}
        data-drag-over={isDragOver ? 'true' : undefined}
        className={`flex items-center gap-1.5 rounded transition-colors ${
          isDragOver ? 'ring-2 ring-[var(--accent)]/40 bg-[var(--accent)]/10' : ''
        }`.trim()}
      >
        <input
          type="text"
          value={audioPath}
          disabled={isImporting}
          onChange={(e) => {
            clearDropError();
            onChangeAudioPath(e.target.value);
          }}
          placeholder="audio.wav"
          className={`form-input text-[11px] flex-1 font-mono ${
            isDragOver ? '!border-[var(--accent)]' : ''
          }`.trim()}
        />
        <button
          type="button"
          onClick={onBrowse}
          disabled={isImporting}
          className="btn-secondary !py-1 !px-1.5"
        >
          {isImporting ? <Loader2 size={12} className="animate-spin" /> : <FolderOpen size={12} />}
        </button>
        <input
          type="text"
          value={promptText}
          onChange={(e) => onChangePromptText(e.target.value)}
          placeholder={promptPlaceholder}
          className="form-input text-[11px] flex-1"
        />
        <button
          type="button"
          onClick={onRemove}
          className="p-1 text-[var(--c-errored)] hover:bg-[var(--panel-hover)] rounded cursor-pointer"
        >
          <Trash2 size={12} />
        </button>
      </div>
      {dropError && (
        <div role="alert" className="text-[10px] text-[var(--c-errored)]">
          {dropError}
        </div>
      )}
    </div>
  );
};

export const TtsAdvancedRuntimeSection: React.FC<TtsAdvancedRuntimeSectionProps> = ({
  tts,
  updateField,
  applyPatch,
}) => {
  const { t } = useTranslation();
  const [newModelProfileName, setNewModelProfileName] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [showAllEngines, setShowAllEngines] = useState(false);
  const [selectedEnginePreset, setSelectedEnginePreset] = useState<TtsEnginePresetId>('audiocpp-native');

  const modelProfiles: ModelProfile[] = tts.model_profiles ?? [];
  const extraRefs = tts.fish_extra_references ?? [];
  const activeProvider = (tts.active_provider || 'web_speech').toLowerCase();
  const isDotsTts = activeProvider === 'dots-tts';
  const isFishSpeech = activeProvider === 'fish-speech';
  const isAudiocpp = activeProvider === 'audiocpp';
  const isVoxcpm = activeProvider === 'voxcpm';
  const isGeminiTts = activeProvider === 'gemini-tts';
  const hasSamplingSupport =
    isDotsTts || isFishSpeech || isAudiocpp || isVoxcpm || isGeminiTts;
  const hasAnyActiveParams =
    hasSamplingSupport || isDotsTts || isFishSpeech || isAudiocpp || isVoxcpm;

  const handleSaveModelProfile = () => {
    const trimmed = newModelProfileName.trim();
    if (!trimmed) return;
    const nextProfile = createModelProfileFromTts(trimmed, tts);
    updateField('model_profiles', [...modelProfiles, nextProfile]);
    setNewModelProfileName('');
  };

  const handleAddExtraReference = () => {
    updateField('fish_extra_references', [...extraRefs, { audio_path: '', prompt_text: '' }]);
  };

  const handleBrowseExtraRef = async (idx: number) => {
    const selected = await open({
      multiple: false,
      filters: [{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a'] }],
    });
    if (typeof selected === 'string' && selected.trim()) {
      const next = extraRefs.map((item, i) =>
        i === idx ? { ...item, audio_path: selected.trim() } : item
      );
      updateField('fish_extra_references', next);
    }
  };

  return (
    <SettingSection
      title={t('settings.ttsAdvancedDubbingSectionTitle')}
      description={t('settings.ttsAdvancedDubbingSectionDesc')}
    >
      {/* Engine Quick Preset & Reset */}
      <SettingRow
        label={t('settings.ttsEnginePresetLabel')}
        description={t('settings.ttsEnginePresetDesc')}
        control={
          <div className="w-full sm:w-96 flex flex-wrap sm:flex-nowrap items-stretch gap-1.5">
            <select
              value={selectedEnginePreset}
              onChange={(e) => setSelectedEnginePreset(e.target.value as TtsEnginePresetId)}
              className="form-input text-xs flex-1 min-w-0 h-[34px] !py-0 cursor-pointer"
            >
              {TTS_ENGINE_PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => applyPatch(applyTtsEnginePresetToTtsSettings(selectedEnginePreset))}
              className="btn-secondary h-[34px] !py-0 !px-2.5 text-xs shrink-0"
            >
              {t('common.apply')}
            </button>
            <button
              type="button"
              onClick={() => applyPatch(resetActiveTtsBackendSettings(tts))}
              className="btn-secondary h-[34px] !py-0 !px-2.5 text-xs inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
              title={t('settings.ttsResetEngineTooltip')}
            >
              <RotateCcw size={12} />
              <span>{t('settings.ttsResetEngineBtn')}</span>
            </button>
          </div>
        }
      />

      {/* Quality Preset Selector */}
      <SettingRow
        label={t('settings.ttsQualityPresetLabel')}
        description={t('settings.ttsQualityPresetDesc')}
        control={
          <select
            value={tts.quality_preset || 'balanced'}
            onChange={(e) => {
              const preset = e.target.value as DubbingQualityPreset;
              const updated = applyQualityPresetToTtsSettings(preset, tts);
              applyPatch(updated);
            }}
            className="form-input text-xs w-full sm:w-96 h-[34px] !py-0 cursor-pointer"
          >
            <option value="fast">{t('settings.ttsQualityFast')}</option>
            <option value="balanced">{t('settings.ttsQualityBalanced')}</option>
            <option value="best">{t('settings.ttsQualityBest')}</option>
            <option value="custom">{t('settings.ttsQualityCustom')}</option>
          </select>
        }
      />

      {/* Pipeline & Concurrency Toggles */}
      <SettingRow
        label={t('settings.ttsDeferPostprocessLabel')}
        description={t('settings.ttsDeferPostprocessDesc')}
        control={
          <Switch
            checked={tts.defer_postprocess ?? true}
            onChange={(val) => updateField('defer_postprocess', val)}
          />
        }
      />

      <SettingRow
        label={t('settings.ttsTrimSilenceLabel')}
        description={t('settings.ttsTrimSilenceDesc')}
        control={
          <Switch
            checked={tts.trim_audio_silence ?? false}
            onChange={(val) => updateField('trim_audio_silence', val)}
            ariaLabel={t('settings.ttsTrimSilenceLabel')}
          />
        }
      />

      <SettingRow
        label={t('settings.ttsAutoRepairAudioLabel')}
        description={t('settings.ttsAutoRepairAudioDesc')}
        control={
          <Switch
            checked={tts.auto_repair_audio ?? true}
            onChange={(val) => updateField('auto_repair_audio', val)}
            ariaLabel={t('settings.ttsAutoRepairAudioLabel')}
          />
        }
      />

      <SettingRow
        label={t('settings.ttsAutoVerifyAsrLabel')}
        description={t('settings.ttsAutoVerifyAsrDesc')}
        control={
          <Switch
            checked={tts.verify_with_whisper ?? false}
            onChange={(val) => updateField('verify_with_whisper', val)}
            ariaLabel={t('settings.ttsAutoVerifyAsrLabel')}
          />
        }
      />

      <SettingRow
        label={t('settings.ttsVerifySpeakerLabel', {
          defaultValue: 'Auto-verify speaker timbre (WeSpeaker)',
        })}
        description={t('settings.ttsVerifySpeakerDesc', {
          defaultValue:
            'Compare generated clips against the reference voice with WeSpeaker cosine similarity and retry if below threshold',
        })}
        control={
          <div className="flex items-center gap-2.5">
            <input
              type="number"
              data-testid="tts-speaker-similarity-threshold-input"
              min={0.2}
              max={0.95}
              step={0.05}
              disabled={!(tts.verify_speaker_similarity ?? false)}
              value={tts.speaker_similarity_threshold ?? 0.55}
              onChange={(e) => {
                const raw = Number(e.target.value);
                const clamped = Number.isFinite(raw) ? Math.max(0.2, Math.min(0.95, raw)) : 0.55;
                updateField('speaker_similarity_threshold', Number(clamped.toFixed(2)));
              }}
              className="form-input text-xs w-20 text-center font-mono disabled:opacity-45"
              title={t('settings.ttsVerifySpeakerThresholdTitle', {
                defaultValue: 'Minimum cosine similarity threshold (0.20 - 0.95)',
              })}
            />
            <Switch
              checked={tts.verify_speaker_similarity ?? false}
              onChange={(val) => updateField('verify_speaker_similarity', val)}
              ariaLabel={t('settings.ttsVerifySpeakerLabel', {
                defaultValue: 'Auto-verify speaker timbre (WeSpeaker)',
              })}
            />
          </div>
        }
      />

      <SettingRow
        label={t('settings.ttsRemoteConcurrencyLabel')}
        description={t('settings.ttsRemoteConcurrencyDesc')}
        control={
          <input
            type="number"
            min={1}
            max={6}
            value={tts.remote_generation_concurrency ?? 3}
            onChange={(e) =>
              updateField(
                'remote_generation_concurrency',
                Math.max(1, Math.min(6, Number(e.target.value) || 3))
              )
            }
            className="form-input text-xs w-20 text-center font-mono"
          />
        }
      />

      {/* Reusable Model Profiles */}
      <SettingRow
        label={t('settings.ttsModelProfilesTitle')}
        description={t('settings.ttsModelProfilesDesc')}
        control={
          <div className="w-full sm:w-96 flex items-stretch gap-1.5">
            <input
              type="text"
              value={newModelProfileName}
              onChange={(e) => setNewModelProfileName(e.target.value)}
              placeholder={t('settings.ttsModelProfilePlaceholder')}
              className="form-input text-xs flex-1 min-w-0 h-[34px]"
            />
            <button
              type="button"
              onClick={handleSaveModelProfile}
              disabled={!newModelProfileName.trim()}
              className="btn-secondary inline-flex items-center gap-1 text-xs !px-3 !py-0 h-[34px] shrink-0 whitespace-nowrap disabled:opacity-50"
            >
              <BookmarkPlus size={12} />
              <span>{t('settings.ttsSaveModelProfileBtn')}</span>
            </button>
          </div>
        }
      />
      {modelProfiles.length > 0 && (
        <div className="px-4 pb-3 pt-1 space-y-1.5 border-t border-[var(--border)]/35">
            {modelProfiles.map((profile) => (
              <div
                key={profile.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] text-xs"
              >
                <div className="min-w-0 truncate">
                  <span className="font-semibold text-[var(--fg-heading)]">{profile.name}</span>
                  <span className="text-[var(--fg-dim)] ms-2 font-mono">
                    [{profile.backend} · {profile.quality_preset || 'custom'}]
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => applyPatch(applyModelProfileToTtsSettings(profile, tts))}
                    className="btn-secondary !py-0.5 !px-2 text-[11px] inline-flex items-center gap-1"
                  >
                    <Check size={11} className="text-[var(--c-working)]" />
                    <span>{t('common.apply')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateField(
                        'model_profiles',
                        modelProfiles.filter((item) => item.id !== profile.id)
                      )
                    }
                    className="p-1 rounded text-[var(--c-errored)] hover:bg-[var(--panel-hover)] cursor-pointer"
                    aria-label={t('common.delete')}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Contextual Per-Engine Expert Parameters */}
      <div className="p-4 border-t border-[var(--border)]/40">
        <CollapsibleCard
          title={t('settings.ttsPerEngineParamsTitleShort')}
          icon={<Sliders size={14} className="text-[var(--accent)]" />}
          isCollapsed={!advancedOpen}
          onToggleCollapse={() => setAdvancedOpen((prev) => !prev)}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 pb-2">
            <p className="text-[11px] text-[var(--fg-dim)]">
              {t('settings.ttsPerEngineParamsDesc')}
            </p>
            <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--control-bg)] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setShowAllEngines(false)}
                className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                  !showAllEngines
                    ? 'bg-[var(--accent)] text-white font-medium'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {t('settings.ttsFilterActiveEngineOnly')}
              </button>
              <button
                type="button"
                onClick={() => setShowAllEngines(true)}
                className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                  showAllEngines
                    ? 'bg-[var(--accent)] text-white font-medium'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {t('settings.ttsFilterAllEngines')}
              </button>
            </div>
          </div>

          {!showAllEngines && !hasAnyActiveParams ? (
            <div className="p-3 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] text-[var(--fg-dim)]">
              {t('settings.ttsNoEngineSpecificParams', { engine: tts.active_provider || 'web_speech' })}
            </div>
          ) : (
            <div className="space-y-4 text-xs pt-1">
              {/* Shared Sampling Controls */}
              {(showAllEngines || hasSamplingSupport) && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fg-dim)]">Temperature</span>
                    <input
                      type="number"
                      min={0}
                      max={2}
                      step={0.05}
                      value={tts.temperature ?? 0.8}
                      onChange={(e) => updateField('temperature', Number(e.target.value) || 0.8)}
                      className="form-input text-xs w-full font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fg-dim)]">Top-P</span>
                    <input
                      type="number"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={tts.top_p ?? 0.8}
                      onChange={(e) => updateField('top_p', Number(e.target.value) || 0.8)}
                      className="form-input text-xs w-full font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fg-dim)]">Top-K (audio.cpp)</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={tts.top_k ?? 30}
                      onChange={(e) => updateField('top_k', Number(e.target.value) || 30)}
                      className="form-input text-xs w-full font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fg-dim)]">Seed</span>
                    <input
                      type="number"
                      min={0}
                      value={tts.seed ?? ''}
                      onChange={(e) =>
                        updateField('seed', e.target.value.trim() ? Number(e.target.value) : null)
                      }
                      placeholder="auto"
                      className="form-input text-xs w-full font-mono"
                    />
                  </label>
                </div>
              )}

              {/* dots.tts Parameters */}
              {(showAllEngines || isDotsTts) && (
                <div className="p-3 rounded-lg bg-[var(--panel)] border border-[var(--border)] space-y-2.5">
                  <div className="font-semibold text-[var(--fg-heading)]">dots.tts</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">Language</span>
                      <select
                        value={tts.dots_language ?? ''}
                        onChange={(e) => updateField('dots_language', e.target.value)}
                        className="form-input text-xs w-full cursor-pointer"
                      >
                        {DOTS_LANGUAGE_CHOICES.map((ch) => (
                          <option key={ch.value || 'auto'} value={ch.value}>
                            {ch.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">Steps</span>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={tts.dots_num_steps ?? 4}
                        onChange={(e) =>
                          applyPatch({
                            quality_preset: 'custom',
                            dots_num_steps: Math.max(1, Number(e.target.value) || 4),
                          })
                        }
                        className="form-input text-xs w-full font-mono"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">Guidance Scale</span>
                      <input
                        type="number"
                        min={0.1}
                        max={5}
                        step={0.1}
                        value={tts.dots_guidance_scale ?? 1.2}
                        onChange={(e) =>
                          applyPatch({
                            quality_preset: 'custom',
                            dots_guidance_scale: Number(e.target.value) || 1.2,
                          })
                        }
                        className="form-input text-xs w-full font-mono"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">Speaker Scale</span>
                      <input
                        type="number"
                        min={0.1}
                        max={3}
                        step={0.1}
                        value={tts.dots_speaker_scale ?? 1.0}
                        onChange={(e) => updateField('dots_speaker_scale', Number(e.target.value) || 1.0)}
                        className="form-input text-xs w-full font-mono"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">ODE Method</span>
                      <select
                        value={tts.dots_ode_method ?? 'euler'}
                        onChange={(e) => updateField('dots_ode_method', e.target.value)}
                        className="form-input text-xs w-full cursor-pointer"
                      >
                        <option value="euler">euler</option>
                        <option value="midpoint">midpoint</option>
                        <option value="rk4">rk4</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">Template Name</span>
                      <input
                        type="text"
                        value={tts.dots_template_name ?? 'tts'}
                        onChange={(e) => updateField('dots_template_name', e.target.value)}
                        className="form-input text-xs w-full font-mono"
                      />
                    </label>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <Switch
                      checked={tts.dots_normalize_text ?? true}
                      onChange={(v) => updateField('dots_normalize_text', v)}
                    />
                    <span>{t('settings.ttsNormalizeTextToggle')}</span>
                  </label>
                </div>
              )}

              {/* Fish Speech S2 Pro Parameters */}
              {(showAllEngines || isFishSpeech || isAudiocpp) && (
                <div className="p-3 rounded-lg bg-[var(--panel)] border border-[var(--border)] space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="font-semibold text-[var(--fg-heading)]">Fish Speech S2 Pro</div>
                    {showAllEngines && (
                      <label className="inline-flex items-center gap-2 text-[11px] cursor-pointer">
                        <span>{t('settings.ttsFishUseLocalLabel')}</span>
                        <Switch
                          checked={tts.fish_use_local ?? true}
                          onChange={(v) => updateField('fish_use_local', v)}
                        />
                      </label>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {showAllEngines && !(tts.fish_use_local ?? true) && (
                      <label className="block space-y-1 sm:col-span-2">
                        <span className="text-[11px] text-[var(--fg-dim)]">Fish Server API URL</span>
                        <input
                          type="text"
                          value={tts.fish_api_url ?? 'http://127.0.0.1:8080'}
                          onChange={(e) => updateField('fish_api_url', e.target.value)}
                          className="form-input text-xs w-full font-mono"
                        />
                      </label>
                    )}
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">Reference ID</span>
                      <input
                        type="text"
                        value={tts.fish_reference_id ?? ''}
                        onChange={(e) => updateField('fish_reference_id', e.target.value)}
                        className="form-input text-xs w-full font-mono"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">Latency</span>
                      <select
                        value={tts.fish_latency ?? 'normal'}
                        onChange={(e) => updateField('fish_latency', e.target.value)}
                        className="form-input text-xs w-full cursor-pointer"
                      >
                        <option value="normal">normal</option>
                        <option value="balanced">balanced</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">Chunk Length</span>
                      <input
                        type="number"
                        min={50}
                        max={1000}
                        value={tts.fish_chunk_length ?? 300}
                        onChange={(e) => updateField('fish_chunk_length', Number(e.target.value) || 300)}
                        className="form-input text-xs w-full font-mono"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">Max New Tokens</span>
                      <input
                        type="number"
                        min={128}
                        max={4096}
                        value={tts.fish_max_new_tokens ?? 1024}
                        onChange={(e) => updateField('fish_max_new_tokens', Number(e.target.value) || 1024)}
                        className="form-input text-xs w-full font-mono"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">Repetition Penalty</span>
                      <input
                        type="number"
                        min={0.8}
                        max={2.0}
                        step={0.05}
                        value={tts.fish_repetition_penalty ?? 1.1}
                        onChange={(e) =>
                          updateField('fish_repetition_penalty', Number(e.target.value) || 1.1)
                        }
                        className="form-input text-xs w-full font-mono"
                      />
                    </label>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <Switch
                      checked={tts.fish_use_memory_cache ?? false}
                      onChange={(v) => updateField('fish_use_memory_cache', v)}
                    />
                    <span>{t('settings.ttsFishMemoryCacheLabel')}</span>
                  </label>

                  {/* Extra multi-reference samples */}
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-[var(--fg-dim)]">
                        {t('settings.ttsExtraReferencesLabel')}
                      </span>
                      <button
                        type="button"
                        onClick={handleAddExtraReference}
                        className="btn-secondary !py-0.5 !px-2 text-[11px] inline-flex items-center gap-1"
                      >
                        <Plus size={11} />
                        <span>{t('common.add')}</span>
                      </button>
                    </div>
                    {extraRefs.map((ref, idx) => (
                      <ExtraReferenceAudioRow
                        key={idx}
                        audioPath={ref.audio_path}
                        promptText={ref.prompt_text}
                        promptPlaceholder={t('settings.ttsReferenceTextPlaceholder')}
                        onChangeAudioPath={(nextPath) =>
                          updateField(
                            'fish_extra_references',
                            extraRefs.map((item, i) =>
                              i === idx ? { ...item, audio_path: nextPath } : item
                            )
                          )
                        }
                        onChangePromptText={(nextText) =>
                          updateField(
                            'fish_extra_references',
                            extraRefs.map((item, i) =>
                              i === idx ? { ...item, prompt_text: nextText } : item
                            )
                          )
                        }
                        onBrowse={() => void handleBrowseExtraRef(idx)}
                        onRemove={() =>
                          updateField(
                            'fish_extra_references',
                            extraRefs.filter((_, i) => i !== idx)
                          )
                        }
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* VoxCPM 2 Parameters */}
              {(showAllEngines || isVoxcpm) && (
                <div className="p-3 rounded-lg bg-[var(--panel)] border border-[var(--border)] space-y-2.5">
                  <div className="font-semibold text-[var(--fg-heading)]">VoxCPM 2</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">Cloning Mode</span>
                      <select
                        value={tts.voxcpm_cloning_mode ?? 'continuation'}
                        onChange={(e) => updateField('voxcpm_cloning_mode', e.target.value)}
                        className="form-input text-xs w-full cursor-pointer"
                      >
                        <option value="continuation">continuation</option>
                        <option value="design">design</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">CFG Value</span>
                      <input
                        type="number"
                        min={0.5}
                        max={5}
                        step={0.1}
                        value={tts.voxcpm_cfg_value ?? 2.0}
                        onChange={(e) => updateField('voxcpm_cfg_value', Number(e.target.value) || 2.0)}
                        className="form-input text-xs w-full font-mono"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--fg-dim)]">Timesteps</span>
                      <input
                        type="number"
                        min={2}
                        max={50}
                        value={tts.voxcpm_inference_timesteps ?? 10}
                        onChange={(e) =>
                          updateField('voxcpm_inference_timesteps', Number(e.target.value) || 10)
                        }
                        className="form-input text-xs w-full font-mono"
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-4">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <Switch
                        checked={tts.voxcpm_denoise ?? false}
                        onChange={(v) => updateField('voxcpm_denoise', v)}
                      />
                      <span>Denoise</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <Switch
                        checked={tts.voxcpm_retry_badcase ?? true}
                        onChange={(v) => updateField('voxcpm_retry_badcase', v)}
                      />
                      <span>Retry Badcase</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <Switch
                        checked={tts.voxcpm_normalize_text ?? true}
                        onChange={(v) => updateField('voxcpm_normalize_text', v)}
                      />
                      <span>{t('settings.ttsNormalizeTextToggle')}</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}
        </CollapsibleCard>
      </div>
    </SettingSection>
  );
};
