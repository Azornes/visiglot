import React, { useEffect, useState } from 'react';
import { BookmarkPlus, Check, Cpu, FolderOpen, Plus, RotateCcw, Sliders, Trash2 } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { useTranslation } from '../../../i18n';
import { api } from '../../../api/tauri';
import { CollapsibleCard, SettingRow, SettingSection, Switch } from '../../../shared-ui';
import {
  applyModelProfileToTtsSettings,
  applyQualityPresetToTtsSettings,
  applyTtsEnginePresetToTtsSettings,
  AUDIOCPP_VOICE_PRESETS,
  createModelProfileFromTts,
  DOTS_LANGUAGE_CHOICES,
  resetActiveTtsBackendSettings,
  TTS_ENGINE_PRESETS,
  type DubbingQualityPreset,
  type TtsEnginePresetId,
} from '../../../utils/dubbingSettings';
import type { CudaGpuInfo, ModelProfile, TtsSettings } from '../../../types';

interface TtsAdvancedRuntimeSectionProps {
  tts: TtsSettings;
  updateField: <F extends keyof TtsSettings>(field: F, value: TtsSettings[F]) => void;
  applyPatch: (patch: Partial<TtsSettings>) => void;
}

export const TtsAdvancedRuntimeSection: React.FC<TtsAdvancedRuntimeSectionProps> = ({
  tts,
  updateField,
  applyPatch,
}) => {
  const { t } = useTranslation();
  const [newModelProfileName, setNewModelProfileName] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [selectedEnginePreset, setSelectedEnginePreset] = useState<TtsEnginePresetId>('audiocpp-native');
  const [cudaGpus, setCudaGpus] = useState<CudaGpuInfo[]>([]);
  const [audiocppModels, setAudiocppModels] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    void api
      .listCudaGpus()
      .then((gpus) => {
        if (active && Array.isArray(gpus)) setCudaGpus(gpus);
      })
      .catch(() => {});
    void api
      .listAudioCppModels()
      .then((models) => {
        if (active && Array.isArray(models)) setAudiocppModels(models);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const modelProfiles: ModelProfile[] = tts.model_profiles ?? [];
  const extraRefs = tts.fish_extra_references ?? [];
  const activeProvider = (tts.active_provider || '').toLowerCase();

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
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={selectedEnginePreset}
              onChange={(e) => setSelectedEnginePreset(e.target.value as TtsEnginePresetId)}
              className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fg)] w-52"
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
              className="btn-secondary !py-1.5 !px-2.5 text-xs"
            >
              {t('common.apply')}
            </button>
            <button
              type="button"
              onClick={() => applyPatch(resetActiveTtsBackendSettings(tts))}
              className="btn-secondary !py-1.5 !px-2 text-xs inline-flex items-center gap-1"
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
            className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fg)] w-48"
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
          />
        }
      />

      <SettingRow
        label={t('settings.ttsTorchCompileLabel')}
        description={t('settings.ttsTorchCompileDesc')}
        control={
          <Switch
            checked={tts.use_torch_compile ?? false}
            onChange={(val) => updateField('use_torch_compile', val)}
          />
        }
      />

      <SettingRow
        label={t('settings.ttsPreferAudiocppLabel')}
        description={t('settings.ttsPreferAudiocppDesc')}
        control={
          <Switch
            checked={tts.prefer_audiocpp ?? true}
            onChange={(val) => updateField('prefer_audiocpp', val)}
          />
        }
      />

      {(tts.use_gpu ?? true) && (
        <SettingRow
          label={t('settings.runtimeGpuDeviceLabel')}
          description={t('settings.runtimeGpuDeviceDesc')}
          control={
            <select
              value={tts.gpu_device === null || tts.gpu_device === undefined ? '' : String(tts.gpu_device)}
              onChange={(e) =>
                updateField('gpu_device', e.target.value === '' ? null : Number(e.target.value))
              }
              className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fg)] w-52"
            >
              <option value="">{t('settings.runtimeGpuAutoOption')}</option>
              {cudaGpus
                .filter((g) => g.selectable && g.cudaIndex != null)
                .map((gpu) => (
                  <option key={String(gpu.cudaIndex)} value={String(gpu.cudaIndex)}>
                    GPU #{gpu.cudaIndex}: {gpu.name}
                  </option>
                ))}
            </select>
          }
        />
      )}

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
      <div className="p-4 border-t border-[var(--border)]/40 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-[var(--fg-heading)]">
              {t('settings.ttsModelProfilesTitle')}
            </div>
            <div className="text-[11px] text-[var(--fg-dim)]">
              {t('settings.ttsModelProfilesDesc')}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newModelProfileName}
              onChange={(e) => setNewModelProfileName(e.target.value)}
              placeholder={t('settings.ttsModelProfilePlaceholder')}
              className="form-input text-xs w-44"
            />
            <button
              type="button"
              onClick={handleSaveModelProfile}
              disabled={!newModelProfileName.trim()}
              className="btn-secondary inline-flex items-center gap-1 text-xs px-2.5 py-1 disabled:opacity-50"
            >
              <BookmarkPlus size={12} />
              <span>{t('settings.ttsSaveModelProfileBtn')}</span>
            </button>
          </div>
        </div>

        {modelProfiles.length > 0 && (
          <div className="space-y-1.5">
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
      </div>

      {/* Contextual Per-Engine Detailed Controls */}
      <div className="p-4 border-t border-[var(--border)]/40">
        <CollapsibleCard
          title={t('settings.ttsPerEngineParamsTitle')}
          icon={<Sliders size={14} className="text-[var(--accent)]" />}
          isCollapsed={!advancedOpen}
          onToggleCollapse={() => setAdvancedOpen((prev) => !prev)}
        >
          <p className="text-[11px] text-[var(--fg-dim)] pt-1">
            {t('settings.ttsPerEngineParamsDesc')}
          </p>
          <div className="space-y-4 text-xs pt-2">
            {/* Shared Sampling Controls */}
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

            {/* Gemini languageCode override */}
            {(activeProvider.includes('gemini') || activeProvider === '') && (
              <label className="block space-y-1 max-w-xs">
                <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
                  Gemini TTS Language Code (BCP-47)
                </span>
                <input
                  type="text"
                  value={tts.gemini_language_code ?? ''}
                  onChange={(e) => updateField('gemini_language_code', e.target.value)}
                  placeholder="pl-PL / en-US"
                  className="form-input text-xs w-full font-mono"
                />
              </label>
            )}

            {/* dots.tts Parameters */}
            <div className="p-3 rounded-lg bg-[var(--panel)] border border-[var(--border)] space-y-2.5">
              <div className="font-semibold text-[var(--fg-heading)]">dots.tts</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fg-dim)]">Language</span>
                  <select
                    value={tts.dots_language ?? ''}
                    onChange={(e) => updateField('dots_language', e.target.value)}
                    className="form-select text-xs w-full bg-[var(--control-bg)] border border-[var(--border)] rounded px-2 py-1"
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
                    className="form-select text-xs w-full bg-[var(--control-bg)] border border-[var(--border)] rounded px-2 py-1"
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

            {/* Fish Speech S2 Pro Parameters */}
            <div className="p-3 rounded-lg bg-[var(--panel)] border border-[var(--border)] space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-[var(--fg-heading)]">Fish Speech S2 Pro</div>
                <label className="inline-flex items-center gap-2 text-[11px] cursor-pointer">
                  <span>{t('settings.ttsFishUseLocalLabel')}</span>
                  <Switch
                    checked={tts.fish_use_local ?? true}
                    onChange={(v) => updateField('fish_use_local', v)}
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {!(tts.fish_use_local ?? true) && (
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
                    className="form-select text-xs w-full bg-[var(--control-bg)] border border-[var(--border)] rounded px-2 py-1"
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
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={ref.audio_path}
                      onChange={(e) =>
                        updateField(
                          'fish_extra_references',
                          extraRefs.map((item, i) =>
                            i === idx ? { ...item, audio_path: e.target.value } : item
                          )
                        )
                      }
                      placeholder="audio.wav"
                      className="form-input text-[11px] flex-1 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => handleBrowseExtraRef(idx)}
                      className="btn-secondary !py-1 !px-1.5"
                    >
                      <FolderOpen size={12} />
                    </button>
                    <input
                      type="text"
                      value={ref.prompt_text}
                      onChange={(e) =>
                        updateField(
                          'fish_extra_references',
                          extraRefs.map((item, i) =>
                            i === idx ? { ...item, prompt_text: e.target.value } : item
                          )
                        )
                      }
                      placeholder={t('settings.ttsReferenceTextPlaceholder')}
                      className="form-input text-[11px] flex-1"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateField(
                          'fish_extra_references',
                          extraRefs.filter((_, i) => i !== idx)
                        )
                      }
                      className="p-1 text-[var(--c-errored)] hover:bg-[var(--panel-hover)] rounded cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* VoxCPM 2 Parameters */}
            <div className="p-3 rounded-lg bg-[var(--panel)] border border-[var(--border)] space-y-2.5">
              <div className="font-semibold text-[var(--fg-heading)]">VoxCPM 2</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fg-dim)]">Cloning Mode</span>
                  <select
                    value={tts.voxcpm_cloning_mode ?? 'continuation'}
                    onChange={(e) => updateField('voxcpm_cloning_mode', e.target.value)}
                    className="form-select text-xs w-full bg-[var(--control-bg)] border border-[var(--border)] rounded px-2 py-1"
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

            {/* audio.cpp (Drama 3 / GGUF) Parameters & Voice Description Presets */}
            <div className="p-3 rounded-lg bg-[var(--panel)] border border-[var(--border)] space-y-2.5">
              <div className="flex items-center gap-2 font-semibold text-[var(--fg-heading)]">
                <Cpu size={13} className="text-[var(--accent)]" />
                <span>audio.cpp (Drama 3 GGUF)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fg-dim)]">
                    {t('settings.ttsAudiocppGgufModelLabel')}
                  </span>
                  <select
                    value={audiocppModels.includes(tts.model || '') ? tts.model || '' : ''}
                    onChange={(e) => {
                      if (e.target.value) updateField('model', e.target.value);
                    }}
                    className="form-select text-xs w-full bg-[var(--control-bg)] border border-[var(--border)] rounded px-2 py-1"
                  >
                    <option value="">{t('settings.ttsAudiocppAutoModelOption')}</option>
                    {audiocppModels.map((modelPath) => (
                      <option key={modelPath} value={modelPath}>
                        {modelPath.split(/[/\\]/).pop() || modelPath}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fg-dim)]">Backend</span>
                  <select
                    value={tts.audiocpp_backend ?? 'cuda'}
                    onChange={(e) => updateField('audiocpp_backend', e.target.value)}
                    className="form-select text-xs w-full bg-[var(--control-bg)] border border-[var(--border)] rounded px-2 py-1"
                  >
                    <option value="cuda">CUDA</option>
                    <option value="vulkan">Vulkan</option>
                    <option value="cpu">CPU</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fg-dim)]">
                    {t('settings.ttsCpuExpertLayersTitle')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={tts.cpu_expert_layers ?? 0}
                    onChange={(e) =>
                      updateField('cpu_expert_layers', Math.max(0, Number(e.target.value) || 0))
                    }
                    className="form-input text-xs w-full font-mono"
                  />
                </label>
              </div>
              <div className="space-y-1">
                <div className="text-[11px] text-[var(--fg-dim)]">
                  {t('settings.ttsAudiocppQuickPresetsLabel')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {AUDIOCPP_VOICE_PRESETS.map((preset) => (
                    <button
                      key={preset.prompt}
                      type="button"
                      onClick={() => updateField('style_prompt', preset.prompt)}
                      className={`px-2 py-1 rounded text-[11px] border cursor-pointer transition-colors ${
                        (tts.style_prompt || '').trim() === preset.prompt
                          ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-medium'
                          : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                      }`}
                    >
                      {t(preset.labelKey, { defaultValue: preset.defaultLabel })}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </CollapsibleCard>
      </div>
    </SettingSection>
  );
};
